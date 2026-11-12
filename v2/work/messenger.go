package main

// v2.7-MSG: پیام‌رسان گروهی و کانالی — in-app group + channel messenger.
//
// v2.7-MSG: Group + channel messenger (in-app, text-only, no private chats).
// پیام‌رسان داخل اپ، فقط متنی، بدون پیام خصوصی.
//
// A space is either a group (گروه: every member writes) or a channel
// (کانال: only members ticked «می‌تواند بنویسد» write, the rest only
// read). Members are picked with ticks from the supervisor, راهبرها and
// software / hardware-network experts (roster entries, never guests).
// The space admin is the supervisor by default and can be transferred
// to any member; the admin manages members, writers and the space name.
// (Persian: فضا یا گروه است — همه اعضا می‌نویسند — یا کانال — فقط
// تیک‌خورده‌های «می‌تواند بنویسد» می‌نویسند و بقیه فقط مشاهده می‌کنند.
// اعضا از بین سرپرست، راهبرها و کارشناس‌ها با تیک انتخاب می‌شوند؛ ادمین
// فضا سرپرست است و می‌تواند به هر عضو منتقل شود.)
//
// Persistence (ذخیره‌سازی): spaces and messages live in the State
// (MsgSpaces / MsgMessages) and persist through the standard records
// table (recordCollections), exactly like ابلاغ records — BUT they are
// never served through /api/records or /api/state: recordCollectionAllowed
// denies them and filterStateForView clears them for every role. The
// only access path is the dedicated /api/messenger/* endpoints below,
// which enforce membership on every call. That is why a non-member can
// never learn a space exists, even though the rows sit in the same table.
// (Persian: فضاها و پیام‌ها در State ذخیره می‌شوند و در جدول records
// می‌مانند، ولی هیچ‌وقت از /api/records یا /api/state بیرون نمی‌آیند؛
// تنها مسیر دسترسی اندپوینت‌های پیام‌رسان است که عضویت را چک می‌کنند.)
//
// Polling (پولینگ): the client polls GET .../messages?since=<ts> while
// the view is open; there is no push. Unread counts come from the
// space's readBy map (operator id → last-read ISO time).
//
// Supervisor self-service (اصل خودکفایی سرپرست): everything about a
// space — name, kind, members, writers, admin, closing — is editable
// from inside the app (the messenger view's «مدیریت فضا» panel, sup or
// space admin). Nothing about a space is hardcoded except the two
// policy constants below (max spaces, max text length); see REPORT-fa.md
// §24 for the hardcoded list and the reasons.

import (
	"encoding/json"
	"net/http"
	"sort"
	"strings"
)

// msgMaxSpaces caps how many active (non-closed) spaces may exist.
// v2.7-MSG: the user approved 2–3 spaces for now; the cap is a policy
// constant, not a setting — raising it is a one-line change here.
// (Persian: سقف فضاهای فعال — کاربر فعلاً ۲ تا ۳ فضا خواسته است؛
// تغییرش یک خط در همین‌جاست.)
const msgMaxSpaces = 3

// msgMaxTextLen caps one message's length (characters).
// v2.7-MSG: text-only messages; 2000 chars is far above a normal
// announcement and keeps one record small in the records table.
// (Persian: سقف طول هر پیام — پیام‌ها متنی‌اند؛ ۲۰۰۰ نویسه برای
// اطلاع‌رسانی کافی است و رکورد را کوچک نگه می‌دارد.)
const msgMaxTextLen = 2000

// msgBool reads a boolean field that may be stored as a JSON bool or
// as the string "true"/"false" (records round-trip through JSON, so
// either shape can appear). aiStr() returns "" for bools, so a plain
// aiStr(m, "closed") == "true" check would never fire — that is why
// this helper exists.
// (Persian: خواندن فیلد بولین — چون رکوردها از JSON می‌گذرند، مقدار
// ممکن است بولین یا رشته «true» باشد؛ aiStr روی بولین خالی برمی‌گرداند.)
func msgBool(m map[string]any, k string) bool {
	switch v := m[k].(type) {
	case bool:
		return v
	case string:
		return v == "true"
	}
	return false
}

// msgSpaceMembers reads the member roster-ids of a space record.
func msgSpaceMembers(m map[string]any) []string {
	out := []string{}
	if arr, ok := m["memberIds"].([]any); ok {
		for _, it := range arr {
			if s, ok := it.(string); ok && s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}

// msgSpaceWriters reads the writer roster-ids of a channel space.
// For a group this list is empty and every member writes.
// (Persian: نویسنده‌های کانال؛ در گروه خالی است و همه اعضا می‌نویسند.)
func msgSpaceWriters(m map[string]any) []string {
	out := []string{}
	if arr, ok := m["writerIds"].([]any); ok {
		for _, it := range arr {
			if s, ok := it.(string); ok && s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}

// msgRosterName resolves a roster id to its display name.
// (Persian: نام نمایشی یک عضو رستر از روی شناسه‌اش.)
func (s *server) msgRosterName(id string) string {
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == id {
			return s.admin.Roster[i].Name
		}
	}
	return id
}

// msgFindSpace returns the space record map for an id, or nil.
// (Persian: پیدا کردن رکورد یک فضا با شناسه‌اش؛ اگر نباشد nil.)
func (s *server) msgFindSpace(id string) map[string]any {
	for _, raw := range s.state.MsgSpaces {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == id {
			return m
		}
	}
	return nil
}

// msgIsMember reports whether an operator id is a member of the space.
// (Persian: آیا این اپراتور عضو فضاست؟)
func msgIsMember(m map[string]any, opID string) bool {
	if opID == "" {
		return false
	}
	for _, id := range msgSpaceMembers(m) {
		if id == opID {
			return true
		}
	}
	return false
}

// msgCanSee: supervisor sees every space; an operator sees only the
// spaces they are a member of. A non-member never learns the space
// exists (list omits it, detail/messages answer 404).
// (Persian: سرپرست همه فضاها را می‌بیند؛ اپراتور فقط فضاهای عضویتش را.
// غیرعضو حتی از وجود فضا هم باخبر نمی‌شود.)
func msgCanSee(m map[string]any, tok adminToken) bool {
	if tok.Level == "sup" {
		return true
	}
	return msgIsMember(m, tok.OperatorID)
}

// msgCanWrite: supervisor writes everywhere; in a group every member
// writes; in a channel only ticked writers write.
// (Persian: سرپرست همه‌جا می‌نویسد؛ در گروه همه اعضا، در کانال فقط
// تیک‌خورده‌های «می‌تواند بنویسد».)
func msgCanWrite(m map[string]any, tok adminToken) bool {
	if tok.Level == "sup" {
		return true
	}
	if !msgIsMember(m, tok.OperatorID) {
		return false
	}
	if aiStr(m, "kind") == "channel" {
		for _, id := range msgSpaceWriters(m) {
			if id == tok.OperatorID {
				return true
			}
		}
		return false
	}
	return true
}

// msgCanManage: supervisor manages every space; otherwise only the
// space admin (adminId) may manage it.
// (Persian: مدیریت فضا با سرپرست یا ادمین همان فضاست.)
func msgCanManage(m map[string]any, tok adminToken) bool {
	if tok.Level == "sup" {
		return true
	}
	return aiStr(m, "adminId") != "" && aiStr(m, "adminId") == tok.OperatorID
}

// msgValidateMembers cleans a member list: deduped, each id must be a
// roster entry with a non-guest role (role-op / role-net / role-sw /
// role-sup / role-admin). Guests never join a space.
// (Persian: اعتبارسنجی اعضای فضا — تکراری‌ها حذف می‌شوند؛ هر عضو باید
// در رستر باشد و نقش مهمان نداشته باشد.)
func (s *server) msgValidateMembers(ids []string) ([]string, string) {
	seen := map[string]bool{}
	out := []string{}
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		var e *adminRosterEntry
		for i := range s.admin.Roster {
			if s.admin.Roster[i].ID == id {
				e = &s.admin.Roster[i]
				break
			}
		}
		if e == nil {
			return nil, "unknown member: " + id
		}
		if e.RoleID == "role-guest" {
			return nil, "guests cannot join a space"
		}
		out = append(out, id)
	}
	if len(out) == 0 {
		return nil, "at least one member is required"
	}
	return out, ""
}

// msgUnread counts messages in a space that the operator has not read
// yet (newer than their readBy stamp, not written by themselves).
// (Persian: شمار پیام‌های خوانده‌نشده برای یک اپراتور.)
func (s *server) msgUnread(m map[string]any, opID string) int {
	readBy, _ := m["readBy"].(map[string]any)
	since := aiStr(readBy, opID)
	n := 0
	for _, raw := range s.state.MsgMessages {
		var mm map[string]any
		if json.Unmarshal(raw, &mm) != nil {
			continue
		}
		if aiStr(mm, "spaceId") != aiStr(m, "id") {
			continue
		}
		if aiStr(mm, "authorId") == opID {
			continue
		}
		if since != "" && aiStr(mm, "ts") <= since {
			continue
		}
		n++
	}
	return n
}

// msgSpacePublic renders one space for the list/detail responses:
// member/writer names resolved, unread count for the caller, and the
// last message as a preview. Raw member ids stay too (the client needs
// them for the manage panel).
// (Persian: شکل نمایشی یک فضا برای فهرست — نام اعضا، شمار خوانده‌نشده
// و پیش‌نمایش آخرین پیام.)
func (s *server) msgSpacePublic(m map[string]any, tok adminToken) map[string]any {
	members := msgSpaceMembers(m)
	memberNames := []map[string]any{}
	for _, id := range members {
		memberNames = append(memberNames, map[string]any{"id": id, "name": s.msgRosterName(id)})
	}
	var last map[string]any
	for _, raw := range s.state.MsgMessages {
		var mm map[string]any
		if json.Unmarshal(raw, &mm) != nil || aiStr(mm, "spaceId") != aiStr(m, "id") {
			continue
		}
		if last == nil || aiStr(mm, "ts") > aiStr(last, "ts") {
			last = mm
		}
	}
	var lastOut map[string]any
	if last != nil {
		lastOut = map[string]any{"text": aiStr(last, "text"), "ts": aiStr(last, "ts"), "authorName": aiStr(last, "authorName")}
	}
	adminName := "سرپرست"
	if aiStr(m, "adminId") != "" {
		adminName = s.msgRosterName(aiStr(m, "adminId"))
	}
	return map[string]any{
		"id": aiStr(m, "id"), "name": aiStr(m, "name"), "kind": aiStr(m, "kind"),
		"adminId": aiStr(m, "adminId"), "adminName": adminName,
		"memberIds": members, "members": memberNames,
		"writerIds": msgSpaceWriters(m), "canWrite": msgCanWrite(m, tok),
		"canManage": msgCanManage(m, tok), "unread": s.msgUnread(m, tok.OperatorID),
		"lastMessage": lastOut, "createdAt": aiStr(m, "createdAt"),
	}
}

// msgAuth resolves the caller's session token (X-KB-Token header, body
// field as fallback) into an adminToken. Every messenger endpoint goes
// through this — there is no anonymous access.
// (Persian: احراز هویت پیام‌رسان — توکن نشست از هدر، وگرنه از بدنه؛
// بدون توکن معتبر هیچ دسترسی نیست.)
func (s *server) msgAuth(r *http.Request, bodyTok string) (adminToken, bool) {
	tokStr := tokenFromRequest(r)
	if tokStr == "" {
		tokStr = bodyTok
	}
	return s.adminTokenValid(tokStr, "session", s.clientIP(r))
}

// handleMessengerSpaces serves GET/POST /api/messenger/spaces:
// GET lists the spaces the caller may see (supervisor: all active;
// operator: member spaces only), newest activity first.
// POST creates a space (supervisor only).
// (Persian: فهرست فضاها (GET) و ساخت فضای تازه (POST — فقط سرپرست).)
func (s *server) handleMessengerSpaces(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var bodyTok string
	var body map[string]any
	if r.Method == http.MethodPost {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
		bodyTok = aiStr(body, "token")
	}
	tok, ok := s.msgAuth(r, bodyTok)
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	if r.Method == http.MethodGet {
		s.mu.RLock()
		defer s.mu.RUnlock()
		out := []map[string]any{}
		for _, raw := range s.state.MsgSpaces {
			var m map[string]any
			if json.Unmarshal(raw, &m) != nil {
				continue
			}
			if msgBool(m, "closed") {
				continue
			}
			if !msgCanSee(m, tok) {
				continue
			}
			out = append(out, s.msgSpacePublic(m, tok))
		}
		sort.Slice(out, func(i, j int) bool {
			ti, tj := "", ""
			if lm, ok := out[i]["lastMessage"].(map[string]any); ok {
				ti = aiStr(lm, "ts")
			}
			if lm, ok := out[j]["lastMessage"].(map[string]any); ok {
				tj = aiStr(lm, "ts")
			}
			if ti == tj {
				return aiStr(out[i], "createdAt") > aiStr(out[j], "createdAt")
			}
			return ti > tj
		})
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "spaces": out})
		return
	}
	// POST — create (supervisor only).
	if tok.Level != "sup" {
		writeAdminErr(w, http.StatusForbidden, "only the supervisor creates a space")
		return
	}
	name := strings.TrimSpace(aiStr(body, "name"))
	kind := strings.TrimSpace(aiStr(body, "kind"))
	if name == "" || len([]rune(name)) > 60 {
		writeAdminErr(w, http.StatusBadRequest, "name required (1-60 chars)")
		return
	}
	if kind != "group" && kind != "channel" {
		writeAdminErr(w, http.StatusBadRequest, "kind must be group or channel")
		return
	}
	rawMembers, _ := body["memberIds"].([]any)
	memberStrs := []string{}
	for _, it := range rawMembers {
		if v, ok := it.(string); ok {
			memberStrs = append(memberStrs, v)
		}
	}
	members, errStr := s.msgValidateMembers(memberStrs)
	if errStr != "" {
		writeAdminErr(w, http.StatusBadRequest, errStr)
		return
	}
	writers := []string{}
	if kind == "channel" {
		rawWriters, _ := body["writerIds"].([]any)
		writerStrs := []string{}
		for _, it := range rawWriters {
			if v, ok := it.(string); ok {
				writerStrs = append(writerStrs, v)
			}
		}
		inMembers := map[string]bool{}
		for _, id := range members {
			inMembers[id] = true
		}
		seen := map[string]bool{}
		for _, id := range writerStrs {
			id = strings.TrimSpace(id)
			if id == "" || seen[id] || !inMembers[id] {
				continue
			}
			seen[id] = true
			writers = append(writers, id)
		}
		if len(writers) == 0 {
			writeAdminErr(w, http.StatusBadRequest, "a channel needs at least one writer")
			return
		}
	} else {
		writers = append([]string{}, members...)
	}
	adminID := strings.TrimSpace(aiStr(body, "adminId"))
	if adminID != "" {
		found := false
		for _, id := range members {
			if id == adminID {
				found = true
			}
		}
		if !found {
			writeAdminErr(w, http.StatusBadRequest, "admin must be a member")
			return
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	active := 0
	for _, raw := range s.state.MsgSpaces {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && !msgBool(m, "closed") {
			active++
		}
	}
	if active >= msgMaxSpaces {
		writeAdminErr(w, http.StatusBadRequest, "at most 3 active spaces")
		return
	}
	now := aiNowISO()
	space := map[string]any{
		"id": agentNewID("MS"), "name": name, "kind": kind,
		"adminId": adminID, "memberIds": members, "writerIds": writers,
		"createdAt": now, "createdBy": "sup", "closed": false,
		"readBy": map[string]any{},
	}
	s.state.MsgSpaces = append(s.state.MsgSpaces, ablaghMarshal(space))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	actor := aiActorDisplay(s.tokenActor(tokenFromRequest(r), s.clientIP(r)))
	s.audit(actor, "msg.space.create", "فضای «"+name+"» ("+kind+") ساخته شد")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "space": s.msgSpacePublic(space, tok)})
}

// handleMessengerSpace serves everything under
// /api/messenger/spaces/{id}/... — one space's detail, messages,
// read marking and management. A non-member gets 404 (the space does
// not exist for them), never a hint that it does.
// (Persian: کار با یک فضا — جزئیات، پیام‌ها، خوانده‌شدن، مدیریت.
// غیرعضو 404 می‌گیرد؛ یعنی فضا برای او وجود ندارد.)
func (s *server) handleMessengerSpace(w http.ResponseWriter, r *http.Request) {
	rest := strings.TrimPrefix(r.URL.Path, "/api/messenger/spaces/")
	parts := strings.Split(rest, "/")
	if len(parts) < 1 || parts[0] == "" {
		writeAdminErr(w, http.StatusNotFound, "unknown space")
		return
	}
	spaceID := parts[0]
	action := ""
	if len(parts) > 1 {
		action = parts[1]
	}
	var body map[string]any
	if r.Method == http.MethodPost {
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeAdminErr(w, http.StatusBadRequest, "bad json")
			return
		}
	}
	tok, ok := s.msgAuth(r, aiStr(body, "token"))
	if !ok {
		writeAdminErr(w, http.StatusUnauthorized, "login required")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	space := s.msgFindSpace(spaceID)
	if space == nil || !msgCanSee(space, tok) {
		writeAdminErr(w, http.StatusNotFound, "space not found")
		return
	}
	switch action {
	case "":
		if r.Method != http.MethodGet {
			writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "space": s.msgSpacePublic(space, tok)})
	case "messages":
		if r.Method == http.MethodGet {
			s.msgListMessages(w, r, space, tok)
			return
		}
		if r.Method == http.MethodPost {
			s.msgPostMessage(w, r, space, tok, body)
			return
		}
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
	case "read":
		if r.Method != http.MethodPost {
			writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		s.msgMarkRead(w, r, space, tok)
	case "manage":
		if r.Method != http.MethodPost {
			writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		s.msgManageSpace(w, r, space, tok, body)
	default:
		writeAdminErr(w, http.StatusNotFound, "unknown action")
	}
}

// msgListMessages returns a space's messages, oldest first, optionally
// only those newer than ?since=<ISO time> (the client's poll cursor).
// (Persian: فهرست پیام‌های فضا — قدیمی‌ترین اول؛ با since فقط
// پیام‌های تازه‌تر از آن زمان برمی‌گردند — برای پولینگ کلاینت.)
func (s *server) msgListMessages(w http.ResponseWriter, r *http.Request, space map[string]any, tok adminToken) {
	since := strings.TrimSpace(r.URL.Query().Get("since"))
	out := []map[string]any{}
	for _, raw := range s.state.MsgMessages {
		var mm map[string]any
		if json.Unmarshal(raw, &mm) != nil {
			continue
		}
		if aiStr(mm, "spaceId") != aiStr(space, "id") {
			continue
		}
		if since != "" && aiStr(mm, "ts") <= since {
			continue
		}
		out = append(out, map[string]any{
			"id": aiStr(mm, "id"), "authorId": aiStr(mm, "authorId"),
			"authorName": aiStr(mm, "authorName"), "text": aiStr(mm, "text"),
			"ts": aiStr(mm, "ts"),
		})
	}
	sort.Slice(out, func(i, j int) bool { return aiStr(out[i], "ts") < aiStr(out[j], "ts") })
	if len(out) > 200 {
		out = out[len(out)-200:]
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "spaceId": aiStr(space, "id"), "messages": out})
}

// msgPostMessage appends one text message to a space. The sender's
// name is resolved server-side from the roster (never trusted from
// the client), and the timestamp is server time, so the order clients
// see is the order the server accepted.
// (Persian: فرستادن یک پیام متنی — نام فرستنده و زمان را سرور می‌زند،
// نه کلاینت؛ ترتیب پیام‌ها ترتیب پذیرش سرور است.)
func (s *server) msgPostMessage(w http.ResponseWriter, r *http.Request, space map[string]any, tok adminToken, body map[string]any) {
	if msgBool(space, "closed") {
		writeAdminErr(w, http.StatusBadRequest, "space is closed")
		return
	}
	if !msgCanWrite(space, tok) {
		writeAdminErr(w, http.StatusForbidden, "you cannot write in this space")
		return
	}
	text := strings.TrimSpace(aiStr(body, "text"))
	if text == "" {
		writeAdminErr(w, http.StatusBadRequest, "text required")
		return
	}
	if len([]rune(text)) > msgMaxTextLen {
		writeAdminErr(w, http.StatusBadRequest, "text too long (max 2000 chars)")
		return
	}
	authorName := "سرپرست"
	if tok.OperatorID != "" {
		authorName = s.msgRosterName(tok.OperatorID)
	}
	msg := map[string]any{
		"id": agentNewID("MM"), "spaceId": aiStr(space, "id"),
		"authorId": tok.OperatorID, "authorName": authorName,
		"text": text, "ts": aiNowISO(),
	}
	s.state.MsgMessages = append(s.state.MsgMessages, ablaghMarshal(msg))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "message": map[string]any{
		"id": aiStr(msg, "id"), "authorId": aiStr(msg, "authorId"),
		"authorName": authorName, "text": text, "ts": aiStr(msg, "ts"),
	}})
}

// msgMarkRead records that the caller has read the space up to now, so
// the unread badge clears. It never touches other operators' stamps.
// (Persian: خوانده‌شدن فضا — مهر زمان خواندن فقط برای همین اپراتور
// ثبت می‌شود و بج خوانده‌نشده‌اش صفر می‌شود.)
func (s *server) msgMarkRead(w http.ResponseWriter, r *http.Request, space map[string]any, tok adminToken) {
	if tok.OperatorID == "" {
		// The supervisor reads everything anyway; nothing to stamp.
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ok": true})
		return
	}
	readBy, _ := space["readBy"].(map[string]any)
	if readBy == nil {
		readBy = map[string]any{}
	}
	readBy[tok.OperatorID] = aiNowISO()
	space["readBy"] = readBy
	s.state.MsgSpaces = ablaghReplaceRaw(s.state.MsgSpaces, aiStr(space, "id"), ablaghMarshal(space))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true})
}

// msgManageSpace edits a space: name, kind, members, writers, admin,
// closing. Supervisor or the space admin only. Every change is
// validated as a whole first, so a bad manage call changes nothing.
// (Persian: مدیریت فضا — نام، نوع، اعضا، نویسنده‌ها، ادمین، بستن.
// فقط سرپرست یا ادمین فضا. اول همه اعتبارسنجی می‌شود بعد اعمال، تا
// درخواست خراب چیزی را نصفه عوض نکند.)
func (s *server) msgManageSpace(w http.ResponseWriter, r *http.Request, space map[string]any, tok adminToken, body map[string]any) {
	if !msgCanManage(space, tok) {
		writeAdminErr(w, http.StatusForbidden, "only the supervisor or the space admin manages it")
		return
	}
	name, hasName := body["name"]
	kind, hasKind := body["kind"]
	rawMembers, hasMembers := body["memberIds"]
	rawWriters, hasWriters := body["writerIds"]
	adminID, hasAdmin := body["adminId"]
	closed, hasClosed := body["closed"]
	newName := aiStr(space, "name")
	newKind := aiStr(space, "kind")
	newMembers := msgSpaceMembers(space)
	newWriters := msgSpaceWriters(space)
	newAdmin := aiStr(space, "adminId")
	newClosed := msgBool(space, "closed")
	if hasName {
		n, _ := name.(string)
		n = strings.TrimSpace(n)
		if n == "" || len([]rune(n)) > 60 {
			writeAdminErr(w, http.StatusBadRequest, "name required (1-60 chars)")
			return
		}
		newName = n
	}
	if hasKind {
		k, _ := kind.(string)
		k = strings.TrimSpace(k)
		if k != "group" && k != "channel" {
			writeAdminErr(w, http.StatusBadRequest, "kind must be group or channel")
			return
		}
		newKind = k
	}
	if hasMembers {
		arr, _ := rawMembers.([]any)
		strs := []string{}
		for _, it := range arr {
			if v, ok := it.(string); ok {
				strs = append(strs, v)
			}
		}
		clean, errStr := s.msgValidateMembers(strs)
		if errStr != "" {
			writeAdminErr(w, http.StatusBadRequest, errStr)
			return
		}
		newMembers = clean
	}
	if hasWriters {
		arr, _ := rawWriters.([]any)
		inMembers := map[string]bool{}
		for _, id := range newMembers {
			inMembers[id] = true
		}
		seen := map[string]bool{}
		clean := []string{}
		for _, it := range arr {
			v, _ := it.(string)
			v = strings.TrimSpace(v)
			if v == "" || seen[v] || !inMembers[v] {
				continue
			}
			seen[v] = true
			clean = append(clean, v)
		}
		newWriters = clean
	}
	if hasAdmin {
		a, _ := adminID.(string)
		newAdmin = strings.TrimSpace(a)
	}
	// The admin must stay a member; a channel must keep at least one
	// writer; a group writes through its members.
	// (Persian: ادمین باید عضو بماند؛ کانال دست‌کم یک نویسنده می‌خواهد.)
	adminIsMember := false
	for _, id := range newMembers {
		if id == newAdmin {
			adminIsMember = true
		}
	}
	if newAdmin != "" && !adminIsMember {
		writeAdminErr(w, http.StatusBadRequest, "admin must be a member")
		return
	}
	if newKind == "channel" && len(newWriters) == 0 {
		writeAdminErr(w, http.StatusBadRequest, "a channel needs at least one writer")
		return
	}
	if newKind == "group" {
		newWriters = append([]string{}, newMembers...)
	}
	if hasClosed {
		if b, ok := closed.(bool); ok {
			newClosed = b
		} else {
			writeAdminErr(w, http.StatusBadRequest, "closed must be true or false")
			return
		}
	}
	space["name"] = newName
	space["kind"] = newKind
	space["memberIds"] = newMembers
	space["writerIds"] = newWriters
	space["adminId"] = newAdmin
	space["closed"] = newClosed
	s.state.MsgSpaces = ablaghReplaceRaw(s.state.MsgSpaces, aiStr(space, "id"), ablaghMarshal(space))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		writeAdminErr(w, http.StatusInternalServerError, "cannot persist: "+err.Error())
		return
	}
	actor := aiActorDisplay(s.tokenActor(tokenFromRequest(r), s.clientIP(r)))
	s.audit(actor, "msg.space.manage", "فضای «"+newName+"» ویرایش شد")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "space": s.msgSpacePublic(space, tok)})
}
