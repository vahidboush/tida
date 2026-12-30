package main

// v2.7: گردش‌کار ابلاغ → دسترسی + تیکتینگ چت‌محور.
//
// یک ابلاغ (شماره، تاریخ، پست تازه، کد ملی شخص) با فرم دستی ثبت
// می‌شود (فقط سرپرست)؛ سرور به‌ازای هر سامانه‌ای که دسترسی‌اش عوض
// می‌شود یک تیکت برای کارشناس مسئول همان سامانه می‌سازد، OU/Office
// شخص را خودکار عوض می‌کند و تیکت‌های بازش را به راهبر تازه منصوب
// می‌کند. کارشناس کار را در خود سامانه انجام می‌دهد و در تیکت
// «تأیید» (اعمال همان اقدام خواسته‌شده) یا «قطع دسترسی» می‌زند؛
// با تأیید، تیک همان سامانه در «لیست پرسنل» رکورد شخص
// زده/برداشته می‌شود و تاریخ و مرجع ابلاغ کنارش ثبت می‌شود.
//
// SEAM-AUTO-ABLIGH-INPUT: ورودی ابلاغ امروز فرم دستی است (handleAblaghCreate).
// جایگزین آینده: همان بدنه JSON از API سامانه ابلاغ‌ها / سرور
// اتوماسیون خوانده شود — فقط همین هندلر عوض می‌شود؛ مسیریابی، ساخت
// تیکت و برگشت‌نویسی دست نمی‌خورند.
//
// SEAM-AUTO-ACCESS-EXEC: اجرای دسترسی امروز انسانی است — کارشناس در
// خود سامانه انجام می‌دهد و در تیکت تأیید می‌زند
// (handleAblaghTicketAction → ablaghApplyAccess). جایگزین آینده: به‌ازای
// هر سامانه یک آداپتور API با واسط applyAccess(systemKey, person,
// grant) که به‌جای انتظار تأیید انسانیِ «انجام شد»، خودش دسترسی را
// در سامانه هدف عوض کند؛ تأیید انسانی (تصمیم و مسئولیت) می‌ماند و
// فقط «دست» عوض می‌شود.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"
)

// ablaghAccessCatalog is the 17-item access checklist of the book
// (same order as ACCESS_CATALOG in the client). Server-side copy:
// the server must know the keys to diff an ابلاغ against a person's
// current accesses without trusting the client to name them.
var ablaghAccessCatalog = []struct {
	Key   string
	Title string
}{
	{"a01", "یوزر شبکه AD"},
	{"a02", "تراست مک‌آدرس"},
	{"a03", "ایمیل سازمانی"},
	{"a04", "اتوماسیون اداری"},
	{"a05", "سامان‌شهر"},
	{"a06", "دسترسی پرینت"},
	{"a07", "پوشه‌های اشتراکی"},
	{"a08", "VPN"},
	{"a09", "تلفن داخلی"},
	{"a10", "چهره، اثر انگشت و کارت ساعت"},
	{"a11", "سامانه‌های تخصصی واحد"},
	{"a12", "مارلیک/شهرآذین"},
	{"a13", "سبا"},
	{"a14", "املاک و مستغلات"},
	{"a15", "رمزهای مشترک واحد"},
	{"a16", "سامانه آموزش"},
	{"a17", "راهکاران"},
}

// عنوان نمایشی یک کلید دسترسی را از کاتالوگ ابلاغ برمی‌گرداند (اگر نبود، خود کلید).
// Returns the display title of an access key from the ablagh catalog (falls back to the key itself).
func ablaghAccessTitle(key string) string {
	for _, c := range ablaghAccessCatalog {
		if c.Key == key {
			return c.Title
		}
	}
	return key
}

// بررسی می‌کند کلید در کاتالوگ ۱۷ دسترسی ابلاغ هست یا نه.
// Checks whether a key exists in the 17-item ablagh access catalog.
func ablaghValidKey(key string) bool {
	for _, c := range ablaghAccessCatalog {
		if c.Key == key {
			return true
		}
	}
	return false
}

// ablaghResponsible returns the first roster entry (by id) with the
// given role whose responsibilities include the access key. Routing
// is by role/responsibility, never by personal name: when the
// responsible expert changes, the next ticket goes to the new one.
func (s *server) ablaghResponsible(key string, roleIDs ...string) *adminRosterEntry {
	ids := append([]adminRosterEntry{}, s.admin.Roster...)
	sort.Slice(ids, func(i, j int) bool { return ids[i].ID < ids[j].ID })
	for i := range ids {
		e := &ids[i]
		okRole := false
		for _, r := range roleIDs {
			if e.RoleID == r {
				okRole = true
				break
			}
		}
		if !okRole {
			continue
		}
		for _, k := range e.Responsibilities {
			if k == key {
				// Return a pointer into the live roster, not the copy.
				for j := range s.admin.Roster {
					if s.admin.Roster[j].ID == e.ID {
						return &s.admin.Roster[j]
					}
				}
			}
		}
	}
	return nil
}

// ablaghRRPick mirrors the client's ticketRRPick for راهبرs: the first
// role-op (not guest) by id whose scopes are empty (covers everywhere)
// or contain the unit. Deterministic: no rotation pointer server-side.
func (s *server) ablaghRRPick(unit string) *adminRosterEntry {
	ids := append([]adminRosterEntry{}, s.admin.Roster...)
	sort.Slice(ids, func(i, j int) bool { return ids[i].ID < ids[j].ID })
	for i := range ids {
		e := &ids[i]
		if e.RoleID != "role-op" {
			continue
		}
		if len(e.Scopes) == 0 || unit == "" {
			for j := range s.admin.Roster {
				if s.admin.Roster[j].ID == e.ID {
					return &s.admin.Roster[j]
				}
			}
		}
		for _, sc := range e.Scopes {
			if sc == unit {
				for j := range s.admin.Roster {
					if s.admin.Roster[j].ID == e.ID {
						return &s.admin.Roster[j]
					}
				}
			}
		}
	}
	return nil
}

// v2.28-AD-UPDATE-TICKET: the effective unit of a person record is their
// latest registered OU/Office — the org unit (ou) first, then the stored
// unit (legacy fallback when ou is empty). The office is a building name
// in the data («ساختمان منطقه ۲») and never routes. Mirrors the client's
// personRoutingUnit (which additionally accepts an office value that
// names a known unit).
func ablaghPersonUnit(user map[string]any) string {
	if v := strings.TrimSpace(aiStr(user, "ou")); v != "" {
		return v
	}
	return aiStr(user, "unit")
}

// v2.28-AD-UPDATE-TICKET: has a departure-notice ticket already been
// minted for this person + ablagh ref? (Dedupe across the ابلاغ form and
// the AD-update drawer.)
func (s *server) transferNoticeExists(userID, ablaghRef string) bool {
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		if aiStr(m, "origin") == "transfer-notice" && aiStr(m, "requesterId") == userID && aiStr(m, "ablaghRef") == ablaghRef {
			return true
		}
	}
	return false
}

// ablaghRoute resolves (assignee, cc) for one access key, per the
// user-approved routing rules (12 Nov 2026):
//   - a08 VPN            -> راهبر (assignee) + کارشناس شبکه و سخت‌افزار (cc)
//   - a09 تلفن داخلی    -> کارشناس سخت‌افزار مسئول تلفن داخلی + راهبر (cc)
//   - a10 چهره، اثر انگشت و کارت ساعت -> کارشناس سخت‌افزار مسئول همین کار
//   - بقیه (نرم‌افزاری)  -> کارشناس نرم‌افزار مسئول همان سامانه + راهبر (cc)
//
// v2.28-AD-UPDATE-TICKET: the راهبر CC is the راهبر of the NEW unit
// (unit: destination) only. The source راهبر is no longer CC'd on every
// access ticket — that spammed him once per access; he gets a single
// departure-notice ticket instead (minted in handleAblaghCreate when the
// unit moves). The assignee is never also CC'd. When no responsible
// expert is set for a system, the ticket goes to the supervisor queue
// (assignee "" = «بدون مسئول»).
func (s *server) ablaghRoute(key, unit string) (assigneeID string, ccIDs []string) {
	rr := s.ablaghRRPick(unit)
	rrID := ""
	if rr != nil {
		rrID = rr.ID
	}
	switch key {
	case "a08": // VPN -> راهبر + کارشناس شبکه و سخت‌افزار
		if rr != nil {
			assigneeID = rr.ID
		}
		if ex := s.ablaghResponsible(key, "role-net"); ex != nil {
			ccIDs = append(ccIDs, ex.ID)
		}
	case "a09", "a10": // تلفن داخلی / چهره، اثر انگشت و کارت ساعت -> کارشناس سخت‌افزار
		if ex := s.ablaghResponsible(key, "role-net"); ex != nil {
			assigneeID = ex.ID
		}
		if key == "a09" && rr != nil {
			ccIDs = append(ccIDs, rr.ID) // راهبر هم مطلع می‌شود
		}
	default: // سامانه‌های نرم‌افزاری -> کارشناس نرم‌افزار + کپی برای راهبر
		if ex := s.ablaghResponsible(key, "role-sw"); ex != nil {
			assigneeID = ex.ID
		}
		if rr != nil {
			ccIDs = append(ccIDs, rr.ID)
		}
	}
	// v2.28-AD-UPDATE-TICKET: only the DESTINATION راهبر is CC'd here.
	// The assignee is never also listed as CC.
	for _, src := range []*adminRosterEntry{rr} {
		if src == nil || src.ID == "" || src.ID == assigneeID {
			continue
		}
		found := false
		for _, id := range ccIDs {
			if id == src.ID {
				found = true
				break
			}
		}
		if !found {
			ccIDs = append(ccIDs, src.ID)
		}
	}
	_ = rrID
	return assigneeID, ccIDs
}

// ablaghUserAccesses returns the person's current access set as a
// key -> {checked, note, ablaghDate, ablaghRef} map.
func ablaghUserAccesses(u map[string]any) map[string]map[string]any {
	out := map[string]map[string]any{}
	if arr, ok := u["accesses"].([]any); ok {
		for _, it := range arr {
			m, ok := it.(map[string]any)
			if !ok {
				continue
			}
			k := aiStr(m, "key")
			if k == "" {
				continue
			}
			out[k] = m
		}
	}
	return out
}

// ablaghSetUserAccess writes one access row back into the user map
// (creating it when missing) and returns the updated user map.
func ablaghSetUserAccess(u map[string]any, key string, checked bool, note, ablaghDate, ablaghRef, confirmedBy string) {
	arr, _ := u["accesses"].([]any)
	for i, it := range arr {
		m, ok := it.(map[string]any)
		if !ok || aiStr(m, "key") != key {
			continue
		}
		m["checked"] = checked
		if note != "" {
			m["note"] = note
		}
		m["ablaghDate"] = ablaghDate
		m["ablaghRef"] = ablaghRef
		m["confirmed"] = true
		m["confirmedBy"] = confirmedBy
		m["confirmedAt"] = aiNowISO()
		arr[i] = m
		u["accesses"] = arr
		return
	}
	m := map[string]any{
		"key": key, "title": ablaghAccessTitle(key), "checked": checked,
		"note": note, "ablaghDate": ablaghDate, "ablaghRef": ablaghRef,
		"reqAction": "", "reqRef": "", "reqDate": "", "reqTicketId": "",
		"confirmed": true, "confirmedBy": confirmedBy, "confirmedAt": aiNowISO(),
	}
	u["accesses"] = append(arr, m)
}

// ablaghMarkAccessRequest records the supervisor's request (tick 1)
// on one access row: which end-state was asked for, by which ابلاغ,
// and which ticket carries it. The expert's confirmation (tick 2)
// is a separate flag set by ablaghSetUserAccess; a fresh request
// resets it so the two ticks always describe the latest ابلاغ.
func ablaghMarkAccessRequest(u map[string]any, key, action, ref, date, ticketID string) {
	arr, _ := u["accesses"].([]any)
	for i, it := range arr {
		m, ok := it.(map[string]any)
		if !ok || aiStr(m, "key") != key {
			continue
		}
		m["reqAction"] = action
		m["reqRef"] = ref
		m["reqDate"] = date
		m["reqTicketId"] = ticketID
		m["confirmed"] = false
		m["confirmedBy"] = ""
		m["confirmedAt"] = ""
		arr[i] = m
		u["accesses"] = arr
		return
	}
	m := map[string]any{
		"key": key, "title": ablaghAccessTitle(key), "checked": false,
		"note": "", "ablaghDate": "", "ablaghRef": "",
		"reqAction": action, "reqRef": ref, "reqDate": date, "reqTicketId": ticketID,
		"confirmed": false, "confirmedBy": "", "confirmedAt": "",
	}
	u["accesses"] = append(arr, m)
}

// ablaghReplaceRaw swaps one record (by id) inside a state list.
func ablaghReplaceRaw(list []json.RawMessage, id string, raw json.RawMessage) []json.RawMessage {
	for i, r := range list {
		if recordIDOf(r) == id {
			list[i] = raw
			return list
		}
	}
	return append(list, raw)
}

// مپ را به JSON خام تبدیل می‌کند (برای ذخیره در رکورد).
// Marshals a map to raw JSON (for storing inside a record).
func ablaghMarshal(m map[string]any) json.RawMessage {
	b, _ := json.Marshal(m)
	return json.RawMessage(b)
}

// ablaghAppendHistory appends one change-log row (same shape as the
// client's logChange) so the person's timeline shows the event even
// before any client refreshes. Caller persists afterwards.
func (s *server) ablaghAppendHistory(actor, role, action, kind, target, summary, recordID string) {
	h := map[string]any{
		"id": "H-" + fmt.Sprintf("%x", time.Now().UnixNano()), "ts": aiNowISO(),
		"actor": actor, "role": role, "action": action, "kind": kind,
		"target": target, "summary": summary,
		"meta": map[string]any{"recordId": recordID},
	}
	s.state.History = append([]json.RawMessage{ablaghMarshal(h)}, s.state.History...)
	if len(s.state.History) > 500 {
		s.state.History = s.state.History[:500]
	}
}

// ablaghCreateRequest is the POST /api/ablagh body. `accesses` is the
// desired end-state access set for the new post (the supervisor ticks
// it in the form, pre-filled from the person's current accesses and
// the new post's template); `action:"block"` revokes everything.
type ablaghCreateRequest struct {
	Token          string   `json:"token"`
	Number         string   `json:"number"`
	Date           string   `json:"date"`
	NationalID     string   `json:"nationalId"`
	FirstName      string   `json:"firstName"`
	LastName       string   `json:"lastName"`
	NewPost        string   `json:"newPost"`
	NewPostName    string   `json:"newPostName"`    // display name of the new post (for ticket text); the record stores the post id
	EmploymentType string   `json:"employmentType"` /* v2.30-EMPTYPE: the type this ابلاغ sets on the person record */
	Unit           string   `json:"unit"`
	Office         string   `json:"office"`
	OU             string   `json:"ou"`
	Action         string   `json:"action"`
	Accesses       []string `json:"accesses"`
}

// handleAblaghCreate registers an ابلاغ (supervisor only) and runs
// the whole workflow: person lookup/creation, OU/Office auto-update,
// one ticket per changed system, ticket reassignment to the new راهبر.
// v2.19-ABLGH-GATE: registering an ابلاغ needs the supervisor session, or
// an operator session whose roster entry carries the supervisor-granted
// allowAblagh permission. The token's OperatorID resolves the roster
// entry, so password, AD and Kerberos logins are all covered the same way.
// (Called with s.mu held by handleAblaghCreate, like supTokenValid was.)
func (s *server) ablaghCreateAllowed(tok, ip string) bool {
	if s.supTokenValid(tok, ip) {
		return true
	}
	if t, ok := s.adminTokenValid(tok, "session", ip); ok && t.Level == "op" {
		for _, e := range s.admin.Roster {
			if e.ID == t.OperatorID {
				return e.AllowAblagh
			}
		}
	}
	return false
}

func (s *server) handleAblaghCreate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req ablaghCreateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	// SEAM-AUTO-ABLIGH-INPUT: this handler is the manual-form seam.
	// A future سامانه ابلاغ‌ها / اتوماسیون API feeds the same struct
	// (number/date/person/post/unit) — swap only this decoder + the
	// caller, never the workflow below.
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	// Token comes from the X-KB-Token header (how the browser client
	// sends it); the body field is kept as a fallback for API callers.
	tok := tokenFromRequest(r)
	if tok == "" {
		tok = req.Token
	}
	if !s.ablaghCreateAllowed(tok, ip) {
		writeAdminErr(w, http.StatusUnauthorized, "not authorized")
		return
	}
	req.Number = strings.TrimSpace(req.Number)
	req.Date = strings.TrimSpace(req.Date)
	req.NationalID = agentNormNationalID(req.NationalID)
	req.FirstName = strings.TrimSpace(req.FirstName)
	req.LastName = strings.TrimSpace(req.LastName)
	req.NewPost = strings.TrimSpace(req.NewPost)
	req.NewPostName = strings.TrimSpace(req.NewPostName)
	if req.NewPostName == "" {
		req.NewPostName = req.NewPost
	}
	req.Unit = strings.TrimSpace(req.Unit)
	req.Office = strings.TrimSpace(req.Office)
	req.OU = strings.TrimSpace(req.OU)
	if req.Number == "" || len(req.Number) > 100 {
		writeAdminErr(w, http.StatusBadRequest, "number required (1-100 chars)")
		return
	}
	if req.Date == "" || len(req.Date) > 20 {
		writeAdminErr(w, http.StatusBadRequest, "date required")
		return
	}
	if !agentNationalIDRe.MatchString(req.NationalID) {
		writeAdminErr(w, http.StatusBadRequest, "nationalId must be exactly 10 digits")
		return
	}
	if req.FirstName == "" || req.LastName == "" {
		writeAdminErr(w, http.StatusBadRequest, "firstName and lastName required")
		return
	}
	if req.Action == "" {
		req.Action = "update"
	}
	if req.Action != "update" && req.Action != "block" {
		writeAdminErr(w, http.StatusBadRequest, "action must be update or block")
		return
	}
	// Unknown keys are rejected here (400); the desired end-state set is
	// built inside ablaghCreateLocked via ablaghDesiredSet.
	if req.Action == "update" {
		for _, k := range req.Accesses {
			if !ablaghValidKey(k) {
				writeAdminErr(w, http.StatusBadRequest, "unknown access key: "+k)
				return
			}
		}
	}

	res, err := s.ablaghCreateLocked(req, false)
	if err != nil {
		writeAdminErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"ok": true, "ablagh": res.Ablagh, "tickets": res.Tickets,
		"personId": res.PersonID, "createdUser": res.CreatedUser, "reassigned": res.Reassigned,
	})
}

// ablaghDesiredSet builds the desired end-state access set for an ابلاغ:
// update => exactly the requested keys; block => none (all revoked).
// Keys are validated by the caller (the handler head rejects unknown
// keys with 400; the AI tool validates via aiValidateAblaghArgs).
func ablaghDesiredSet(req ablaghCreateRequest) map[string]bool {
	desired := map[string]bool{}
	if req.Action == "update" {
		for _, k := range req.Accesses {
			desired[k] = true
		}
	}
	return desired
}

// ablaghCreateResult is the outcome of one ابلاغ workflow run.
type ablaghCreateResult struct {
	Ablagh      map[string]any
	Tickets     []map[string]any
	PersonID    string
	CreatedUser bool
	Reassigned  int
}

// ablaghCreateLocked runs the whole ابلاغ workflow (person lookup/
// creation, OU/Office auto-update, one ticket per changed system,
// ticket reassignment to the new راهبر) under the caller's lock.
// It is shared by the supervisor form (handleAblaghCreate) and the
// command assistant's ablagh.create tool (aiExecWrite) — the engine
// is never rewritten per caller. viaAI marks assistant-driven runs
// in the audit log and timeline.
func (s *server) ablaghCreateLocked(req ablaghCreateRequest, viaAI bool) (*ablaghCreateResult, error) {
	desired := ablaghDesiredSet(req)
	actorLabel := "سرپرست"
	if viaAI {
		actorLabel = "سرپرست (دستیار فرمان)"
	}
	now := aiNowISO()
	// --- person: find or create from the ابلاغ itself. ---
	person := s.agentFindUserByNationalID(req.NationalID)
	var user map[string]any
	var userID string
	prevPost := ""
	createdUser := false
	if person.Found {
		userID = person.ID
		for _, raw := range s.state.Users {
			var m map[string]any
			if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == userID {
				user = m
				break
			}
		}
		if user == nil {
			return nil, fmt.Errorf("user record missing")
		}
		prevPost = aiStr(user, "post")
	} else {
		userID = agentNewID("U")
		// v2.30-EMPTYPE: the ابلاغ carries the person's type; an old
		// caller sends none — default to et-rasmi, explicitly unset.
		empType := req.EmploymentType
		empSet := true
		if empType == "" {
			empType = "et-rasmi"
			empSet = false
		}
		acc := []any{}
		for _, c := range ablaghAccessCatalog {
			acc = append(acc, map[string]any{"key": c.Key, "title": c.Title, "checked": false, "note": "", "ablaghDate": "", "ablaghRef": "", "reqAction": "", "reqRef": "", "reqDate": "", "reqTicketId": "", "confirmed": false, "confirmedBy": "", "confirmedAt": ""})
		}
		user = map[string]any{
			"id": userID, "nationalId": req.NationalID,
			"firstName": req.FirstName, "lastName": req.LastName,
			"unit": req.Unit, "ou": req.OU, "office": req.Office, "post": req.NewPost,
			"status": "در حال کار", "statusDate": now[:10], "returnDate": "",
			"internalPhone": "", "accesses": acc,
			"note":           "از ابلاغ " + req.Number + " ساخته شد",
			"employmentType": empType, "employmentTypeSet": empSet, /* v2.30-EMPTYPE */
		}
		s.state.Users = append(s.state.Users, ablaghMarshal(user))
		createdUser = true
	}
	fullName := strings.TrimSpace(req.FirstName + " " + req.LastName)

	// --- desired vs current: one ticket per changed system. ---
	current := ablaghUserAccesses(user)
	changed := []string{}
	for _, c := range ablaghAccessCatalog {
		cur := false
		if m, ok := current[c.Key]; ok {
			if b, ok := m["checked"].(bool); ok {
				cur = b
			}
		}
		if desired[c.Key] != cur {
			changed = append(changed, c.Key)
		}
	}
	ablaghID := agentNewID("A")
	ticketIDs := []string{}
	ticketsOut := []map[string]any{}
	actions := map[string]string{}
	// v2.28-AD-UPDATE-TICKET: the source unit is the person's CURRENT
	// unit — read here, before the OU/Office update below rewrites it.
	// It derives from the latest registered OU/Office (ablaghPersonUnit),
	// never from the stored unit field alone (it goes stale).
	prevUnit := ablaghPersonUnit(user)
	for _, key := range changed {
		action := "grant"
		if !desired[key] {
			action = "revoke"
		}
		if req.Action == "block" {
			action = "block"
		}
		actions[key] = action
		assigneeID, ccIDs := s.ablaghRoute(key, req.Unit)
		status := "open"
		if assigneeID == "" {
			status = "new"
		}
		verb := "اضافه شود"
		if action != "grant" {
			verb = "کم شود"
		}
		if action == "block" {
			verb = "مسدود شود"
		}
		desc := "ابلاغ " + req.Number + " (" + req.Date + ")\n" +
			"شخص: " + fullName + " — کد ملی " + req.NationalID + "\n" +
			"نقش سازمانی: " + s.ablaghPostName(prevPost) + " ← " + req.NewPostName + "\n" +
			"واحد/محل: " + req.Unit + " / " + req.Office + "\n" +
			"دسترسی «" + ablaghAccessTitle(key) + "» باید " + verb + ".\n" +
			"دسترسی‌های قبلی شخص در رکورد اوست؛ بعد از انجام در سامانه، «تأیید» بزن تا تیک در اپ به‌روز شود."
		if assigneeID == "" {
			desc += "\nمسئول سامانه مشخص نشده — سرپرست بررسی کند."
		}
		// v6.37-ABLAGH-CREATE-ROUTING-LOG: the per-access tickets
		// minted here and the transfer notice below were created
		// with assigneeId + history but no routingLog field at
		// all — v6.28 only fixed reassignment of existing
		// tickets. Every sister creation path (manual, resreq
		// v6.34, setup v6.32, follow-up v6.31, auto-ticket v6.29,
		// AD transfer v6.35) seeds {ts, actor, how, assigneeId},
		// so the detail drawer's routing log silently missed why
		// an ablagh ticket landed with that expert/راهبر. Now
		// both seed the same entry when an assignee is set;
		// unassigned tickets get an empty log (driver v637:
		// pre-fix routingLen 0 on both created tickets).
		routing := []any{}
		if assigneeID != "" {
			assigneeName := ""
			for _, e := range s.admin.Roster {
				if e.ID == assigneeID {
					assigneeName = e.Name
				}
			}
			routing = []any{map[string]any{"ts": now, "actor": actorLabel,
				"how": "ابلاغ " + req.Number + ": تیکت دسترسی «" + ablaghAccessTitle(key) + "» — تخصیص به «" + assigneeName + "»", "assigneeId": assigneeID}}
		}
		tid := agentNewID("T")
		t := map[string]any{
			"id": tid, "code": s.aiNextTicketCode(),
			"title": "ابلاغ " + req.Number + ": " + ablaghAccessTitle(key) + " — " + fullName,
			"desc":  desc, "type": "access", "categoryId": "tc-acc",
			"priority": "high", "status": status,
			"requesterId": userID, "assetRef": nil, "accessKey": key,
			"serverId": "", "assigneeId": assigneeID, "ccIds": ccIDs,
			"createdAt": now, "updatedAt": now,
			"firstResponseAt": "", "resolvedAt": "", "closedAt": "",
			"solution": "", "slaFirstDue": "", "slaResolveDue": "",
			"slaPausedMs": 0, "pendingSince": "", "kbIds": []any{},
			"messages": []any{}, "followUpOf": "",
			"history":    []any{map[string]any{"ts": now, "actor": actorLabel, "text": "از ابلاغ " + req.Number + " ساخته شد • اقدام: " + verb}},
			"routingLog": routing,
			"origin":     "ablagh", "ablaghId": ablaghID, "ablaghRef": req.Number,
			"ablaghDate": req.Date, "ablaghAction": action,
		}
		s.state.Tickets = append([]json.RawMessage{ablaghMarshal(t)}, s.state.Tickets...)
		ticketIDs = append(ticketIDs, tid)
		ticketsOut = append(ticketsOut, map[string]any{
			"id": tid, "code": t["code"], "accessKey": key,
			"action": action, "assigneeId": assigneeID, "ccIds": ccIDs, "status": status,
		})
	}

	// --- mark the supervisor's request (tick 1) on each changed
	// access row, and persist the person record (this also covers
	// the auto-created user, whose map was marshalled before the
	// ticket loop, so the in-memory map must be written back).
	for i, key := range changed {
		ablaghMarkAccessRequest(user, key, actions[key], req.Number, req.Date, ticketIDs[i])
	}
	s.state.Users = ablaghReplaceRaw(s.state.Users, userID, ablaghMarshal(user))

	// --- auto-update OU/Office/unit/post on the person record. ---
	ouChanged := false
	prevEmp := ""
	empChanged := false
	if !createdUser {
		if req.Unit != "" && aiStr(user, "unit") != req.Unit {
			user["unit"] = req.Unit
			ouChanged = true
		}
		if req.Office != "" && aiStr(user, "office") != req.Office {
			user["office"] = req.Office
			ouChanged = true
		}
		if req.OU != "" && aiStr(user, "ou") != req.OU {
			user["ou"] = req.OU
			ouChanged = true
		}
		if req.NewPost != "" {
			user["post"] = req.NewPost
		}
		// v2.30-EMPTYPE: the ابلاغ may also change the employment
		// type — the client warns the supervisor with the previous type.
		if req.EmploymentType != "" && aiStr(user, "employmentType") != req.EmploymentType {
			prevEmp = aiStr(user, "employmentType")
			user["employmentType"] = req.EmploymentType
			user["employmentTypeSet"] = true
			empChanged = true
		}
		s.state.Users = ablaghReplaceRaw(s.state.Users, userID, ablaghMarshal(user))
	}

	// --- reassign the person's open tickets to the new راهبر. ---
	reassigned := 0
	if ouChanged || createdUser {
		rr := s.ablaghRRPick(req.Unit)
		if rr != nil {
			for _, raw := range s.state.Tickets {
				var m map[string]any
				if json.Unmarshal(raw, &m) != nil {
					continue
				}
				if aiStr(m, "requesterId") != userID {
					continue
				}
				st := aiStr(m, "status")
				if st != "new" && st != "open" && st != "pending" {
					continue
				}
				// v2.28-AD-UPDATE-TICKET: a departure notice stays with
				// the source راهبر it was addressed to — it never moves
				// to the new راهبر like ordinary open tickets do.
				if aiStr(m, "origin") == "transfer-notice" {
					continue
				}
				// Archived/merged tickets
				// never move (same guard as the client unit-change
				// reassignment, v6.25) — this loop had none, so an
				// archived open ticket and a merged duplicate were
				// reassigned like visible ones (driver v628 pre-fix:
				// G/H moved, reassigned=3 instead of 1).
				if b, _ := m["archived"].(bool); b || aiStr(m, "mergedInto") != "" {
					continue
				}
				// Only راهبر-assigned tickets move; expert tickets stay
				// with their expert (the ابلاغ tickets above included).
				assignee := aiStr(m, "assigneeId")
				if assignee == "" || assignee == rr.ID {
					continue
				}
				isOp := false
				for _, e := range s.admin.Roster {
					if e.ID == assignee && e.RoleID == "role-op" {
						isOp = true
					}
				}
				if !isOp {
					continue
				}
				oldName := ""
				for _, e := range s.admin.Roster {
					if e.ID == assignee {
						oldName = e.Name
					}
				}
				m["assigneeId"] = rr.ID
				m["updatedAt"] = now
				hist, _ := m["history"].([]any)
				m["history"] = append([]any{map[string]any{"ts": now, "actor": "سرپرست",
					"text": "ابلاغ " + req.Number + ": واحد به «" + req.Unit + "» عوض شد؛ مسئول به «" + rr.Name + "» منتقل شد (قبلاً: " + oldName + ")"}}, hist...)
				// v6.28-ABLAGH-ROUTING-LOG: the move recorded
				// assigneeId + history but never a routingLog entry —
				// unlike its sisters take, bulkApply (v6.22), refer
				// (v6.23), client unit-change (v6.25), AI triage
				// (v6.26), detail-save and escalation, which all
				// record {ts, actor, how, assigneeId}; so the detail
				// drawer's routing log silently missed every ablagh
				// reassignment. Skipped tickets continue above and
				// get none (driver v628: pre-fix routingLen 0).
				// v6.53-ABLAGH-PREV-ASSIGNEE: the how named only unit +
				// new راهبر, never who held the ticket before (history
				// did) — unlike escalate (v6.41), bulkApply (v6.43),
				// detail-save (v6.44), unit-change (v6.46), AI triage
				// (v6.47), take (v6.49), refer (v6.50), AI assign (v6.52).
				// Append the previous assignee; old text stays prefix
				// (driver v653: pre-fix how had no قبلاً).
				routing, _ := m["routingLog"].([]any)
				m["routingLog"] = append(routing, map[string]any{"ts": now, "actor": "سرپرست",
					"how": "ابلاغ " + req.Number + ": تغییر واحد به «" + req.Unit + "» — انتقال مسئول به «" + rr.Name + "» — قبلاً: «" + oldName + "»", "assigneeId": rr.ID})
				s.state.Tickets = ablaghReplaceRaw(s.state.Tickets, aiStr(m, "id"), ablaghMarshal(m))
				reassigned++
			}
		}
	}

	// v2.28-AD-UPDATE-TICKET: the source راهبر gets exactly ONE ticket —
	// the departure notice, sent once, whose whole content is the
	// departure sentence. Minted when the person's unit actually moved
	// (a transfer, not a post-only ابلاغ). Deduped by person + ablagh
	// ref, so the same transfer processed through both the ابلاغ form
	// and the AD-update drawer still notifies only once. The per-access
	// CC to the source راهبر was removed from ablaghRoute for the same
	// reason: no spam. Placed AFTER the reassignment above (and guarded
	// there) so the notice never moves to the new راهبر.
	if !createdUser && req.Unit != "" && req.Unit != prevUnit && !s.transferNoticeExists(userID, req.Number) {
		src := s.ablaghRRPick(prevUnit)
		srcID := ""
		if src != nil {
			srcID = src.ID
		}
		dst := s.ablaghRRPick(req.Unit)
		samePerson := srcID != "" && dst != nil && srcID == dst.ID
		nobody := srcID == "" && dst == nil
		if !samePerson && !nobody {
			noticeText := fullName + " از " + prevUnit + " داره می‌ره به " + req.Unit
			status := "open"
			if srcID == "" {
				status = "new"
			}
			noticeRouting := []any{}
			if srcID != "" {
				noticeRouting = []any{map[string]any{"ts": now, "actor": actorLabel,
					"how": "اطلاع‌رسانی انتقال از «" + prevUnit + "» به «" + req.Unit + "» — تخصیص به راهبر مبدأ «" + src.Name + "»", "assigneeId": srcID}}
			}
			ntid := agentNewID("T")
			nt := map[string]any{
				"id": ntid, "code": s.aiNextTicketCode(),
				"title": "انتقال " + fullName + " از " + prevUnit + " به " + req.Unit,
				"desc":  noticeText, "type": "request", "categoryId": "tc-acc",
				"priority": "high", "status": status,
				"requesterId": userID, "assetRef": nil, "accessKey": "",
				"serverId": "", "assigneeId": srcID, "ccIds": []any{},
				"createdAt": now, "updatedAt": now,
				"firstResponseAt": "", "resolvedAt": "", "closedAt": "",
				"solution": "", "slaFirstDue": "", "slaResolveDue": "",
				"slaPausedMs": 0, "pendingSince": "", "kbIds": []any{},
				"messages": []any{}, "followUpOf": "",
				"history":    []any{map[string]any{"ts": now, "actor": actorLabel, "text": "اطلاع‌رسانی انتقال (ابلاغ " + req.Number + ")"}},
				"routingLog": noticeRouting,
				"origin":     "transfer-notice", "ablaghId": ablaghID, "ablaghRef": req.Number,
				"ablaghDate": req.Date, "ablaghAction": "",
			}
			s.state.Tickets = append([]json.RawMessage{ablaghMarshal(nt)}, s.state.Tickets...)
		}
	}

	ablagh := map[string]any{
		"id": ablaghID, "number": req.Number, "date": req.Date,
		"nationalId": req.NationalID, "firstName": req.FirstName, "lastName": req.LastName,
		"prevPost": prevPost, "newPost": req.NewPost, "newPostName": req.NewPostName,
		"prevEmploymentType": prevEmp, "employmentType": req.EmploymentType, /* v2.30-EMPTYPE */
		"unit": req.Unit, "office": req.Office, "ou": req.OU,
		"action": req.Action, "ticketIds": ticketIDs, "personId": userID,
		"createdBy": "sup", "createdAt": now,
	}
	s.state.Ablaghs = append([]json.RawMessage{ablaghMarshal(ablagh)}, s.state.Ablaghs...)
	// History rows (timeline events) are built before the single
	// persist below, so one persist writes everything.
	s.ablaghAppendHistory(actorLabel, "sup", "add", "ablagh", "ابلاغ "+req.Number+" — "+fullName,
		"ابلاغ ثبت شد • نقش سازمانی: "+s.ablaghPostName(prevPost)+" ← "+req.NewPostName+" • "+fmt.Sprint(len(ticketIDs))+" تیکت", userID)
	if ouChanged {
		s.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,
			"واحد/محل با ابلاغ "+req.Number+" عوض شد: "+req.Unit+" / "+req.Office, userID)
	}
	if empChanged { /* v2.30-EMPTYPE */
		s.ablaghAppendHistory(actorLabel, "sup", "edit", "ablagh", fullName,
			"نوع استخدام با ابلاغ "+req.Number+" عوض شد: "+s.employmentTypeName(prevEmp)+" ← "+s.employmentTypeName(req.EmploymentType), userID)
	}
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		return nil, fmt.Errorf("cannot persist: %w", err)
	}
	detail := "ابلاغ " + req.Number + " برای " + fullName + " — " + fmt.Sprint(len(ticketIDs)) + " تیکت"
	if viaAI {
		detail += " (دستیار فرمان)"
	}
	s.audit("sup", "ablagh.create", detail)
	return &ablaghCreateResult{Ablagh: ablagh, Tickets: ticketsOut, PersonID: userID, CreatedUser: createdUser, Reassigned: reassigned}, nil
}

// ablaghPostName resolves a post id to its display name from the
// posts collection ("—" when there is no previous post, the id
// itself when the post is unknown).
func (s *server) ablaghPostName(id string) string {
	if strings.TrimSpace(id) == "" {
		return "—"
	}
	for _, raw := range s.state.Posts {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == id {
			if n := aiStr(m, "name"); n != "" {
				return n
			}
		}
	}
	return id
}

// handleAblaghList returns ابلاغ records the caller may see:
// supervisor sees all; an operator sees ابلاغs for people in their
// scopes (or all when their scopes are empty); a software/network
// expert sees only ابلاغs that produced a ticket assigned to them.
func (s *server) handleAblaghList(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	tok := tokenFromRequest(r)
	ip := s.clientIP(r)
	t, ok := s.adminTokenValid(tok, "session", ip)
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []map[string]any{}
	for _, raw := range s.state.Ablaghs {
		var a map[string]any
		if json.Unmarshal(raw, &a) != nil {
			continue
		}
		if t.Level == "sup" {
			out = append(out, a)
			continue
		}
		mine := false
		if t.RoleID == "role-op" {
			// راهبر: ابلاغ‌های محدوده تحت پوشش خودش.
			unit := aiStr(a, "unit")
			office := aiStr(a, "office")
			for _, e := range s.admin.Roster {
				if e.ID != t.OperatorID {
					continue
				}
				if len(e.Scopes) == 0 {
					mine = true
					break
				}
				for _, sc := range e.Scopes {
					if sc == unit || sc == office {
						mine = true
					}
				}
			}
		} else {
			// کارشناس (نرم‌افزار/شبکه): فقط ابلاغ‌هایی که تیکتشان
			// به او ارجاع شده است.
			for _, rawT := range s.state.Tickets {
				var tm map[string]any
				if json.Unmarshal(rawT, &tm) != nil {
					continue
				}
				if aiStr(tm, "ablaghId") == aiStr(a, "id") && aiStr(tm, "assigneeId") == t.OperatorID {
					mine = true
				}
			}
		}
		if mine {
			out = append(out, a)
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "ablaghs": out})
}

// ablaghApplyAccess applies one ابلاغ ticket's outcome to the person's
// access checklist. `grant` = the ticket's requested action (grant /
// revoke / block); `cut` = force the access off whatever was asked.
// SEAM-AUTO-ACCESS-EXEC: this is the human-execution seam — a future
// per-system API adapter replaces the "expert did it in the system
// and confirmed here" step with a real API call; the tick update,
// ابلاغ date/ref stamping and audit below stay exactly as they are.
func (s *server) ablaghApplyAccess(t map[string]any, mode, note, actor, role string) error {
	userID := aiStr(t, "requesterId")
	key := aiStr(t, "accessKey")
	action := aiStr(t, "ablaghAction")
	checked := action == "grant"
	if mode == "cut" {
		checked = false
	}
	var user map[string]any
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == userID {
			user = m
			break
		}
	}
	if user == nil {
		return fmt.Errorf("person record not found")
	}
	ablaghSetUserAccess(user, key, checked, note, aiStr(t, "ablaghDate"), aiStr(t, "ablaghRef"), actor)
	s.state.Users = ablaghReplaceRaw(s.state.Users, userID, ablaghMarshal(user))
	now := aiNowISO()
	verb := "تأیید شد"
	if mode == "cut" {
		verb = "قطع دسترسی شد"
	} else if action != "grant" {
		verb = "تأیید شد (دسترسی کم شد)"
	}
	if checked {
		verb += " • دسترسی «" + ablaghAccessTitle(key) + "» فعال شد"
	} else {
		verb += " • دسترسی «" + ablaghAccessTitle(key) + "» غیرفعال شد"
	}
	if note != "" {
		verb += " • توضیح: " + note
	}
	t["solution"] = verb
	aiSetTicketStatus(t, "resolved")
	t["updatedAt"] = now
	hist, _ := t["history"].([]any)
	t["history"] = append([]any{map[string]any{"ts": now, "actor": actor, "text": verb}}, hist...)
	s.state.Tickets = ablaghReplaceRaw(s.state.Tickets, aiStr(t, "id"), ablaghMarshal(t))
	name := strings.TrimSpace(aiStr(user, "firstName") + " " + aiStr(user, "lastName"))
	s.ablaghAppendHistory(actor, role, "edit", "ablagh", name,
		"دسترسی «"+ablaghAccessTitle(key)+"» با ابلاغ "+aiStr(t, "ablaghRef")+" "+verb, userID)
	return nil
}

// handleAblaghTicketAction serves
// POST /api/ablagh/tickets/{id}/confirm and .../cut.
// Only the ticket's assignee or a supervisor may act.
func (s *server) handleAblaghTicketAction(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	// Path: /api/ablagh/tickets/<id>/<confirm|cut>
	rest := strings.TrimPrefix(r.URL.Path, "/api/ablagh/tickets/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 || (parts[1] != "confirm" && parts[1] != "cut") {
		writeAdminErr(w, http.StatusNotFound, "unknown action")
		return
	}
	ticketID, mode := parts[0], parts[1]
	var req struct {
		Token string `json:"token"`
		Note  string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	req.Note = strings.TrimSpace(req.Note)
	if len(req.Note) > 500 {
		writeAdminErr(w, http.StatusBadRequest, "note too long (max 500 chars)")
		return
	}
	// v2.7: the note is optional for both confirm and cut (the ابلاغ box
	// labels it «توضیحات (اختیاری)») — its absence must never block the
	// tick update. When a note IS given it lands on the access row.
	ip := s.clientIP(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	// Token comes from the X-KB-Token header (how the browser client
	// sends it); the body field is kept as a fallback for API callers.
	tokStr := tokenFromRequest(r)
	if tokStr == "" {
		tokStr = req.Token
	}
	tok, ok := s.adminTokenValid(tokStr, "session", ip)
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	var t map[string]any
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == ticketID {
			t = m
			break
		}
	}
	if t == nil {
		writeAdminErr(w, http.StatusNotFound, "ticket not found")
		return
	}
	if aiStr(t, "origin") != "ablagh" {
		writeAdminErr(w, http.StatusBadRequest, "not an ابلاغ ticket")
		return
	}
	st := aiStr(t, "status")
	if st == "resolved" || st == "closed" {
		writeAdminErr(w, http.StatusBadRequest, "ticket already "+st)
		return
	}
	allowed := tok.Level == "sup" || aiStr(t, "assigneeId") == tok.OperatorID
	if !allowed {
		writeAdminErr(w, http.StatusForbidden, "only the assignee or a supervisor may confirm this ticket")
		return
	}
	actor := aiActorDisplay(s.tokenActor(req.Token, ip))
	role := "op"
	if tok.Level == "sup" {
		role = "sup"
	}
	if err := s.ablaghApplyAccess(t, mode, req.Note, actor, role); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	s.audit(actor, "ablagh.ticket."+mode, "تیکت "+aiStr(t, "code")+" ("+aiStr(t, "accessKey")+"): "+mode)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "ticket": t})
}
