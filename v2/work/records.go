// records.go — v2: record-level sync + read-only organisation directory.
//
// Whole-state sync (v1) sent the entire dataset on every save; with 60
// concurrent writers that produced hundreds of whole-state 409s. Record
// sync sends only the records that changed:
//
//	GET  /api/records?since=N        -> {version, records:[{collection,id,data,version,deleted}]}
//	POST /api/records                -> {token, records:[{collection,id,data,baseVersion,deleted}]}
//	                                    -> {ok, version, applied:[...], conflicts:[{collection,id,serverVersion,serverData}]}
//
// A conflict is per-record: a stale record is refused with the server's
// current copy, while the other records in the same batch still apply.
// The client keeps whole-state POST as a fallback (old servers, or a batch
// with conflicts it cannot merge). GET /api/state and POST /api/state keep
// working exactly as in v1 and stay backed by the same SQLite store.
//
//	GET  /api/directory              -> read-only directory for the phonebook
//	                                     mini-app: [{name, unit, internalPhone,
//	                                     office, post}] — no national IDs,
//	                                     no other personal data.
//
// Security: POST /api/records requires a valid sup/op session token, like
// POST /api/state (except the first-run bootstrap). Collection names and
// record ids are validated server-side; unknown collections are rejected.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

type recordSyncItem struct {
	Collection  string          `json:"collection"`
	ID          string          `json:"id"`
	Data        json.RawMessage `json:"data"`
	BaseVersion int             `json:"baseVersion"`
	Deleted     bool            `json:"deleted"`
	Version     int             `json:"version"`
}

type recordConflict struct {
	Collection    string          `json:"collection"`
	ID            string          `json:"id"`
	ServerVersion int             `json:"serverVersion"`
	ServerData    json.RawMessage `json:"serverData"`
	ServerDeleted bool            `json:"serverDeleted"`
}

// آیا نام کالکشن معتبر است.
// Whether a collection name is valid.
func validRecordCollection(c string) bool {
	if c == "singletons" || c == "cleared" {
		return true
	}
	for _, x := range recordCollections {
		if x == c {
			return true
		}
	}
	return false
}

// اعتبارسنجی شناسه رکورد (غیرخالی، حداکثر ۲۵۶، بدون NUL).
// Validates a record ID (non-empty, max 256, no NUL).
func validRecordID(id string) bool {
	id = strings.TrimSpace(id)
	return id != "" && len(id) <= 256 && !strings.Contains(id, "\x00")
}

// recordListsRef returns the in-memory slice for a collection, plus a setter.
// recordPosIndex is a per-request id->position index over the state's
// record slices. POST /api/records used to rebuild a collection's whole
// slice for every record in the batch (O(batch x collection): ~600ms for
// a 100-record batch on a 10k-user state). The index makes each apply
// O(1) after one scan per touched collection. It is request-local (built
// under s.mu, never shared across requests) and defensive: every lookup
// verifies the record at the cached position, a delete invalidates the
// collection's index (later positions shift), and a lookup miss falls
// back to a linear scan. Duplicates cannot exist (UNIQUE(collection,id)
// in the records table), and the index keeps the FIRST position, like
// the linear scan. (v2.4.4)
type recordPosIndex struct {
	pos map[string]map[string]int
}

// شاخص تازه id→موقعیت برای اعمال رکورد.
// A fresh id->position index for record apply.
func newRecordPosIndex() *recordPosIndex {
	return &recordPosIndex{pos: map[string]map[string]int{}}
}

// ساخت شاخص روی لیست جاری کالکشن.
// Builds the index over a collection's current list.
func (x *recordPosIndex) build(coll string, cur []json.RawMessage) map[string]int {
	m := map[string]int{}
	for i, raw := range cur {
		id := recordIDOf(raw)
		if _, ok := m[id]; !ok {
			m[id] = i
		}
	}
	x.pos[coll] = m
	return m
}

// lookup returns the slice position of id in coll, or -1 when absent.
// A missing id returns -1 WITHOUT a rebuild (a batch of new records
// must not re-scan the collection per record); only a stale cached
// position (the record at that position has a different id) rebuilds.
func (x *recordPosIndex) lookup(coll string, cur []json.RawMessage, id string) int {
	if x == nil {
		return -1
	}
	m := x.pos[coll]
	if m == nil {
		m = x.build(coll, cur)
	}
	if i, ok := m[id]; ok {
		if i < len(cur) && recordIDOf(cur[i]) == id {
			return i
		}
		m = x.build(coll, cur)
		if i, ok := m[id]; ok {
			return i
		}
	}
	return -1
}

// ثبت موقعیت رکورد تازه در شاخص.
// Records a new record's position in the index.
func (x *recordPosIndex) noteAppend(coll, id string, pos int) {
	if x == nil {
		return
	}
	if m := x.pos[coll]; m != nil {
		if _, ok := m[id]; !ok {
			m[id] = pos
		}
	}
}

// باطل‌کردن شاخص یک کالکشن (بعد از تغییر ساختاری).
// Invalidates a collection's index (after a structural change).
func (x *recordPosIndex) invalidate(coll string) {
	if x == nil {
		return
	}
	delete(x.pos, coll)
}

// اعمال یک رکورد همگام (درج/جایگزینی/حذف درجا، v2.4.4).
// Applies one synced record (in-place insert/replace/delete, v2.4.4).
func (s *server) applyRecordToState(rec recordSyncItem, idx *recordPosIndex) bool {
	// v2.11: a users record whose nationalId already belongs to a
	// different record is skipped (server-side uniqueness — the form
	// check alone lets imports/seeds create duplicates). Deletes and
	// empty-data records still apply.
	if rec.Collection == "users" && !rec.Deleted && len(rec.Data) > 0 {
		if nid := userNationalIDOf(rec.Data); nid != "" {
			if s.findUserByNationalIDLocked(nid, rec.ID) != nil {
				return false
			}
		}
	}
	// v2.4.4: in-place apply. The old set() rebuilt the whole slice
	// (alloc + copy + recordIDOf per element) for every record in the
	// batch; this scans once (via the per-request index) and replaces /
	// appends / removes in place. Semantics are unchanged: a delete (or
	// an empty-data non-delete, as before) removes the record, a
	// present id is replaced in place, a missing id is appended.
	set := func(coll string, cur []json.RawMessage, data json.RawMessage, deleted bool, id string) []json.RawMessage {
		pos := -1
		if idx != nil {
			pos = idx.lookup(coll, cur, id)
		}
		if pos < 0 {
			for i, m := range cur {
				if recordIDOf(m) == id {
					pos = i
					break
				}
			}
		}
		if deleted || len(data) == 0 {
			if pos < 0 {
				return cur
			}
			if idx != nil {
				idx.invalidate(coll)
			}
			return append(cur[:pos], cur[pos+1:]...)
		}
		if pos >= 0 {
			cur[pos] = data
			return cur
		}
		if idx != nil {
			idx.noteAppend(coll, id, len(cur))
		}
		return append(cur, data)
	}
	switch rec.Collection {
	case "entries":
		s.state.Entries = set("entries", s.state.Entries, rec.Data, rec.Deleted, rec.ID)
	case "lessons":
		s.state.Lessons = set("lessons", s.state.Lessons, rec.Data, rec.Deleted, rec.ID)
	case "deliveries":
		s.state.Deliveries = set("deliveries", s.state.Deliveries, rec.Data, rec.Deleted, rec.ID)
	case "users":
		s.state.Users = set("users", s.state.Users, rec.Data, rec.Deleted, rec.ID)
	case "tickets":
		s.state.Tickets = set("tickets", s.state.Tickets, rec.Data, rec.Deleted, rec.ID)
	case "servers":
		s.state.Servers = set("servers", s.state.Servers, rec.Data, rec.Deleted, rec.ID)
	case "netEquip":
		s.state.NetEquip = set("netEquip", s.state.NetEquip, rec.Data, rec.Deleted, rec.ID)
	case "posts":
		s.state.Posts = set("posts", s.state.Posts, rec.Data, rec.Deleted, rec.ID)
	case "roles":
		s.state.Roles = set("roles", s.state.Roles, rec.Data, rec.Deleted, rec.ID)
	case "ticketCategories":
		s.state.TicketCategories = set("ticketCategories", s.state.TicketCategories, rec.Data, rec.Deleted, rec.ID)
	case "ticketPools":
		s.state.TicketPools = set("ticketPools", s.state.TicketPools, rec.Data, rec.Deleted, rec.ID)
	case "routingRules":
		s.state.RoutingRules = set("routingRules", s.state.RoutingRules, rec.Data, rec.Deleted, rec.ID)
	case "absences":
		s.state.Absences = set("absences", s.state.Absences, rec.Data, rec.Deleted, rec.ID)
	case "mapPositions":
		s.state.MapPositions = set("mapPositions", s.state.MapPositions, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOMAP*/
	case "sysRefLists":
		s.state.SysRefLists = set("sysRefLists", s.state.SysRefLists, rec.Data, rec.Deleted, rec.ID) /*v2.36-SYSID*/
	case "topoPrefs":
		s.state.TopoPrefs = set("topoPrefs", s.state.TopoPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.36-TOPOVIEW*/
	case "dashPrefs":
		s.state.DashPrefs = set("dashPrefs", s.state.DashPrefs, rec.Data, rec.Deleted, rec.ID) /*v2.38-DASHWIDGETS*/
	case "skinPrefs": /* v2.39-SKINS: پوسته چیدمان هر کاربر */
		s.state.SkinPrefs = set("skinPrefs", s.state.SkinPrefs, rec.Data, rec.Deleted, rec.ID)
	case "orgNamePrefs": /* v2.49-ORGNAME: نام سازمان (رکورد سراسری orgname) */
		s.state.OrgNamePrefs = set("orgNamePrefs", s.state.OrgNamePrefs, rec.Data, rec.Deleted, rec.ID)
	case "orgLogoPrefs": /* v2.50-ORGLOGO: لوگوی سازمان (رکورد سراسری orglogo) */
		s.state.OrgLogoPrefs = set("orgLogoPrefs", s.state.OrgLogoPrefs, rec.Data, rec.Deleted, rec.ID)
	case "smtpPrefs": /* v2.57-SMTP: ایمیل سازمانی (رکورد سراسری smtp، بدون رمز عبور) */
		s.state.SmtpPrefs = set("smtpPrefs", s.state.SmtpPrefs, rec.Data, rec.Deleted, rec.ID)
	case "smsPrefs": /* v2.59-SMS: پیامک سازمانی (رکورد سراسری sms، بدون کلید API) */
		s.state.SmsPrefs = set("smsPrefs", s.state.SmsPrefs, rec.Data, rec.Deleted, rec.ID)
	case "accessTypes":
		s.state.AccessTypes = set("accessTypes", s.state.AccessTypes, rec.Data, rec.Deleted, rec.ID)
	case "userStatuses":
		s.state.UserStatuses = set("userStatuses", s.state.UserStatuses, rec.Data, rec.Deleted, rec.ID)
	case "cannedReplies":
		s.state.CannedReplies = set("cannedReplies", s.state.CannedReplies, rec.Data, rec.Deleted, rec.ID)
	case "loginLog":
		s.state.LoginLog = set("loginLog", s.state.LoginLog, rec.Data, rec.Deleted, rec.ID)
	case "accessReviews":
		s.state.AccessReviews = set("accessReviews", s.state.AccessReviews, rec.Data, rec.Deleted, rec.ID)
	case "trash":
		s.state.Trash = set("trash", s.state.Trash, rec.Data, rec.Deleted, rec.ID)
	case "projects": /*v2.3: Mizito*/
		s.state.Projects = set("projects", s.state.Projects, rec.Data, rec.Deleted, rec.ID)
	case "tasks": /*v2.3: Mizito*/
		s.state.Tasks = set("tasks", s.state.Tasks, rec.Data, rec.Deleted, rec.ID)
	case "taskTemplates": /*v2.4: Mizito — task templates*/
		s.state.TaskTemplates = set("taskTemplates", s.state.TaskTemplates, rec.Data, rec.Deleted, rec.ID)
	case "ablaghs": /*v2.7: ابلاغ records*/
		s.state.Ablaghs = set("ablaghs", s.state.Ablaghs, rec.Data, rec.Deleted, rec.ID)
	case "departments": /*v2.20-DEPT: اداره‌های سازمان فناوری اطلاعات */
		s.state.Departments = set("departments", s.state.Departments, rec.Data, rec.Deleted, rec.ID)
	case "employmentTypes": /*v2.30-EMPTYPE: انواع استخدام — without this case /api/records silently dropped the whole collection (the record diff never landed; the delivery gate fail-opened on the empty list) */
		s.state.EmploymentTypes = set("employmentTypes", s.state.EmploymentTypes, rec.Data, rec.Deleted, rec.ID)
	case "singletons":
		switch rec.ID {
		case "stats":
			if !rec.Deleted {
				s.state.Stats = rec.Data
			}
		case "quizResults":
			if !rec.Deleted {
				s.state.QuizResults = rec.Data
			}
		case "bookOverrides":
			if !rec.Deleted {
				s.state.BookOverrides = rec.Data
			}
		}
	case "cleared":
		if s.state.Cleared == nil {
			s.state.Cleared = map[string]string{}
		}
		if rec.Deleted {
			delete(s.state.Cleared, rec.ID)
		} else {
			var ts string
			if err := json.Unmarshal(rec.Data, &ts); err == nil {
				s.state.Cleared[rec.ID] = ts
			}
		}
	}
	return true
}

// normNationalIDDigits normalizes a nationalId for comparison: Persian /
// Arabic-Indic digits become Latin, everything else is dropped.
// (v2.11: server-side nationalId uniqueness.)
func normNationalIDDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + (r - '۰'))
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + (r - '٠'))
		}
	}
	return b.String()
}

// userNationalIDOf extracts the nationalId field of a user record.
func userNationalIDOf(raw json.RawMessage) string {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		return ""
	}
	var nid string
	_ = json.Unmarshal(m["nationalId"], &nid)
	return normNationalIDDigits(nid)
}

// resolveDeliveryNID fills a blank nationalId on a delivery record from
// the custodian's user record (by custodianId). v2.13-SERVER-FIRST (U26):
// a non-supervisor client never receives nationalIds, so a new delivery
// it creates carries a blank NID — the server knows the custodian and
// must resolve it, or the stored record has no NID and later lookups by
// nationalId miss it. A non-empty incoming NID always wins; records
// without a custodianId (or an unknown custodian) are left untouched
// (and returned byte-identical, so recVer bookkeeping is unaffected).
func resolveDeliveryNID(data json.RawMessage, users []json.RawMessage) json.RawMessage {
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		return data
	}
	nid, _ := m["nationalId"].(string)
	if strings.TrimSpace(nid) != "" {
		return data
	}
	custID, _ := m["custodianId"].(string)
	if custID == "" {
		return data
	}
	var resolved string
	for _, raw := range users {
		if recordIDOf(raw) != custID {
			continue
		}
		resolved = userNationalIDOf(raw)
		break
	}
	if resolved == "" {
		return data
	}
	m["nationalId"] = resolved
	b, err := json.Marshal(m)
	if err != nil {
		return data
	}
	return json.RawMessage(b)
}

// findUserByNationalIDLocked returns the existing user record that holds
// this nationalId, excluding id (empty = no exclusion). Caller holds s.mu.
func (s *server) findUserByNationalIDLocked(nid, excludeID string) json.RawMessage {
	nid = normNationalIDDigits(nid)
	if nid == "" {
		return nil
	}
	for _, raw := range s.state.Users {
		if recordIDOf(raw) == excludeID {
			continue
		}
		if userNationalIDOf(raw) == nid {
			return raw
		}
	}
	return nil
}

// findRecordInState returns the current data + deleted flag for a record.
// idx (nil = linear scan) is the per-request position index, so a batch
// that checks many records in a big collection scans it once. (v2.4.4)
func (s *server) findRecordInState(coll, id string, idx *recordPosIndex) (json.RawMessage, bool) {
	lists := stateRecordLists(&s.state)
	if l, ok := lists[coll]; ok {
		if idx != nil {
			if pos := idx.lookup(coll, l, id); pos >= 0 {
				return l[pos], false
			}
			return nil, false
		}
		for _, m := range l {
			if recordIDOf(m) == id {
				return m, false
			}
		}
		return nil, false
	}
	if coll == "singletons" {
		switch id {
		case "stats":
			return s.state.Stats, false
		case "quizResults":
			return s.state.QuizResults, false
		case "bookOverrides":
			return s.state.BookOverrides, false
		}
	}
	if coll == "cleared" {
		if ts, ok := s.state.Cleared[id]; ok {
			b, _ := json.Marshal(ts)
			return b, false
		}
	}
	return nil, false
}

// هندلر خواندن رکوردهای یک کالکشن (GET /api/records).
// Handler: read a collection's records (GET /api/records).
func (s *server) handleRecordsGet(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	// v2 (CC6.1): same rule as GET /api/state — a session token once a
	// supervisor password exists; open only on a fresh server.
	if !s.readAllowed(tokenFromRequest(r), s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	since := 0
	if v := r.URL.Query().Get("since"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			since = n
		}
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	// SEC-v2: role-filtered record pull — forbidden collections (and
	// their tombstones) are omitted, the bookOverrides singleton is
	// omitted for role-sw, and national IDs are stripped from
	// users/deliveries records for any non-supervisor role. A filtered
	// client never learns the records exist, and its snapshot never
	// contains them, so it never sends them back as deletions.
	view := s.requestView(tokenFromRequest(r), s.clientIP(r))
	out := []recordSyncItem{}
	lists := stateRecordLists(&s.state)
	// v2.3 (Mizito): per-record project/task visibility needs the
	// cross-collection lists + the caller's user id (resolved by name).
	mz := mizitoCtx{projects: lists["projects"], tasks: lists["tasks"], userID: mizitoUserID(lists["users"], view.operatorName)}
	for _, coll := range recordCollections {
		if !recordCollectionAllowed(coll, "", view) {
			continue
		}
		for _, raw := range lists[coll] {
			id := recordIDOf(raw)
			ver := s.recVer[coll+"\x00"+id]
			if ver <= since {
				continue
			}
			// SEC-v2b: per-record visibility — a live record outside
			// the caller's view (a ticket assigned to someone else, a
			// server outside the scope) is delivered as a tombstone, so
			// the client drops it from its snapshot instead of keeping
			// a stale copy (e.g. after a reassignment).
			if !recordVisibleInView(coll, raw, view, mz) {
				out = append(out, recordSyncItem{Collection: coll, ID: id, Version: ver, Deleted: true})
				continue
			}
			if !view.nationalID && (coll == "users" || coll == "deliveries") {
				raw = stripNationalIDs(raw)
			}
			out = append(out, recordSyncItem{Collection: coll, ID: id, Data: raw, Version: ver})
		}
	}
	for _, id := range []string{"stats", "quizResults", "bookOverrides"} {
		if !recordCollectionAllowed("singletons", id, view) {
			continue
		}
		ver := s.recVer["singletons\x00"+id]
		if ver <= since {
			continue
		}
		var raw json.RawMessage
		switch id {
		case "stats":
			raw = s.state.Stats
		case "quizResults":
			raw = s.state.QuizResults
		case "bookOverrides":
			raw = s.state.BookOverrides
		}
		if len(raw) > 0 {
			out = append(out, recordSyncItem{Collection: "singletons", ID: id, Data: raw, Version: ver})
		}
	}
	for k, ts := range s.state.Cleared {
		if !recordCollectionAllowed("cleared", k, view) {
			continue
		}
		ver := s.recVer["cleared\x00"+k]
		if ver <= since {
			continue
		}
		b, _ := json.Marshal(ts)
		out = append(out, recordSyncItem{Collection: "cleared", ID: k, Data: b, Version: ver})
	}
	// Tombstones changed after `since`.
	for key, ver := range s.recVer {
		if !s.recDel[key] || ver <= since {
			continue
		}
		parts := strings.SplitN(key, "\x00", 2)
		if len(parts) != 2 {
			continue
		}
		if !recordCollectionAllowed(parts[0], parts[1], view) {
			continue
		}
		out = append(out, recordSyncItem{Collection: parts[0], ID: parts[1], Version: ver, Deleted: true})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Version != out[j].Version {
			return out[i].Version < out[j].Version
		}
		if out[i].Collection != out[j].Collection {
			return out[i].Collection < out[j].Collection
		}
		return out[i].ID < out[j].ID
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version, "records": out})
}

// هندلر همگام‌سازی رکوردی (POST /api/records، با نسخه و تعارض).
// Handler: record sync (POST /api/records, with versions and conflicts).
// employmentTypeCanDeliver reports whether the user with this id may
// receive assets, from the server's Users + EmploymentTypes. A missing
// user, a missing/empty type, an empty reference list, or an unknown
// type id fails OPEN (legacy records predate the tick; the client-side
// picker + hard gate are the primary enforcement for new saves).
// v2.30-EMPTYPE.
func (s *server) employmentTypeCanDeliver(userID string) bool {
	var userEmp string
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) != nil {
			continue
		}
		if aiStr(m, "id") == userID {
			userEmp = aiStr(m, "employmentType")
			break
		}
	}
	if userEmp == "" {
		return true
	}
	// Legacy names predate the id model.
	if userEmp == "رسمی" {
		userEmp = "et-rasmi"
	} else if userEmp == "شرکتی" {
		userEmp = "et-sherkati"
	}
	if len(s.state.EmploymentTypes) == 0 {
		return true
	}
	for _, raw := range s.state.EmploymentTypes {
		var t struct {
			ID         string `json:"id"`
			CanDeliver bool   `json:"canDeliver"`
		}
		if json.Unmarshal(raw, &t) != nil {
			continue
		}
		if t.ID == userEmp {
			return t.CanDeliver
		}
	}
	return true
}

// employmentTypeName resolves an employment-type id to its display name
// (falls back to the id itself for legacy/unknown values). v2.30-EMPTYPE.
func (s *server) employmentTypeName(id string) string {
	for _, raw := range s.state.EmploymentTypes {
		var t struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if json.Unmarshal(raw, &t) == nil && t.ID == id {
			return t.Name
		}
	}
	if id == "رسمی" || id == "et-rasmi" {
		return "رسمی"
	}
	if id == "شرکتی" || id == "et-sherkati" {
		return "شرکتی"
	}
	return id
}

func (s *server) handleRecordsPost(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		Token   string           `json:"token"`
		Records []recordSyncItem `json:"records"`
		// Force (supervisor only): overwrite even on a version conflict.
		// Part of the documented conflict strategy (REPORT-fa.md):
		// normal saves never force; a supervisor may force after
		// reviewing the conflict, and the force is audit-logged.
		Force bool `json:"force"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "bad json"})
		return
	}
	if len(req.Records) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "no records"})
		return
	}
	if len(req.Records) > 500 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "too many records (max 500)"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.stateWriteAllowed(req.Token, s.clientIP(r)) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	force := false
	if req.Force {
		lvl, ok := s.tokenLevel(req.Token, s.clientIP(r))
		if !ok || lvl != "sup" {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "force requires supervisor"})
			return
		}
		force = true
		s.audit("sup", "records.force", fmt.Sprintf("%d records force-overwritten", len(req.Records)))
	}
	// SEC-v2: role check on writes. If ANY record in the batch is
	// outside the caller's role, the whole batch is refused with 403
	// and nothing is applied. Per-record conflicts would leave a
	// client-created forbidden record (e.g. a trash row from an
	// operator's delete) re-sent on every save with a conflict bar the
	// operator cannot resolve (force-restore is sup-only); a whole
	// batch 403 instead makes the client fall back to its whole-state
	// POST (v2-client.js: `if (!r.ok) return false`), which converges
	// through merge-on-write in handleStatePost. See
	// security-server-notes.md for the trade-off and the proposed
	// client-side fix.
	view := s.requestView(req.Token, s.clientIP(r))
	for _, rec := range req.Records {
		// SEC-AUDIT-C2: write gate is stricter than the read gate
		// (roles are readable by all roles, writable only by sup).
		if !recordWriteCollectionAllowed(strings.TrimSpace(rec.Collection), strings.TrimSpace(rec.ID), view) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "forbidden-collection", "collection": strings.TrimSpace(rec.Collection)})
			return
		}
	}
	// v2.4.4: one position index for the whole batch — the per-record
	// write check, the conflict lookup and the apply below all share it,
	// so a batch touching a big collection scans it once, not per record.
	idx := newRecordPosIndex()
	// SEC-v2b: per-record write check — a ticket assigned to someone
	// else, or (for role-sw) an existing server outside the caller's
	// scope, refuses the whole batch the same way, so the client falls
	// back to a whole-state POST (which merges per-record, roles.go).
	for _, rec := range req.Records {
		rec.Collection = strings.TrimSpace(rec.Collection)
		rec.ID = strings.TrimSpace(rec.ID)
		if !s.recordWriteAllowed(rec, view, idx) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "forbidden-record", "collection": rec.Collection, "id": rec.ID})
			return
		}
	}
	if s.recVer == nil {
		s.recVer = map[string]int{}
	}
	if s.recDel == nil {
		s.recDel = map[string]bool{}
	}
	// v2.9 (V27-52b/53): a filtered client's record save must not wipe
	// national IDs. GET /api/records strips them for views without
	// nationalID, the client's pull then applies the stripped copy to
	// its globals, and a save that straddles a re-login can reach here
	// with a supervisor token but the operator session's ID-less data
	// (the whole-state merge already re-injects them — roles.go
	// mergeStatePostForView — but this path did not, so one such save
	// blanked the server's nationalId and every later lookup by
	// nationalId missed the real record). Gated on the DATA, not the
	// view: a blank incoming ID is restored from the server's copy; a
	// non-empty one always wins. Records the server has never seen
	// keep the client's values.
	for i := range req.Records {
		rec := &req.Records[i]
		if rec.Deleted || (rec.Collection != "users" && rec.Collection != "deliveries") {
			continue
		}
		if srv, _ := s.findRecordInState(rec.Collection, rec.ID, idx); len(srv) > 0 {
			// v2.17-KEY-LOCK: without the grant, key identity/ابلاغ fields
			// on an existing user keep the server copy (the whole-state
			// POST enforces the same in mergeStatePostForView).
			if rec.Collection == "users" && !view.full && !view.allowKeyEdit {
				rec.Data = reinjectKeyFieldsOne(rec.Data, srv)
			}
			// v2.32-ADACCESS: the per-role field table — same reinject
			// rule on the diff path.
			if rec.Collection == "users" && !view.full {
				rec.Data = reinjectUserFieldsOne(rec.Data, srv, view.adFieldPerms)
			}
			rec.Data = reinjectNationalIDsIfBlank(rec.Data, srv)
		} else if rec.Collection == "deliveries" {
			// v2.13-SERVER-FIRST (U26/G13): a NEW delivery from a
			// non-supervisor client carries a blank nationalId (stripped
			// for their view) — resolve it from the custodianId, or the
			// stored record has no NID at all.
			rec.Data = resolveDeliveryNID(rec.Data, s.state.Users)
		}
	}
	// v2.30-EMPTYPE: delivery custodian gate — the custodian's
	// employment type must carry the delivery tick. Only a new delivery
	// or a changed custodian is judged (existing deliveries are
	// grandfathered); an unknown/empty type fails OPEN (see
	// employmentTypeCanDeliver). The client picker + hard gate are the
	// primary enforcement; this is the server-side backstop.
	for _, rec := range req.Records {
		if strings.TrimSpace(rec.Collection) != "deliveries" || rec.Deleted {
			continue
		}
		var d struct {
			CustodianID string `json:"custodianId"`
		}
		if json.Unmarshal(rec.Data, &d) != nil || d.CustodianID == "" {
			continue
		}
		if srv, _ := s.findRecordInState(rec.Collection, rec.ID, idx); len(srv) > 0 {
			var old struct {
				CustodianID string `json:"custodianId"`
			}
			if json.Unmarshal(srv, &old) == nil && old.CustodianID == d.CustodianID {
				continue // unchanged custodian — grandfathered
			}
		}
		if !s.employmentTypeCanDeliver(d.CustodianID) {
			writeJSON(w, http.StatusForbidden, map[string]any{"error": "delivery-custodian-ineligible", "collection": "deliveries", "id": rec.ID})
			return
		}
	}
	applied := []string{}
	appliedRecs := []recordSyncItem{}
	conflicts := []recordConflict{}
	changed := false
	for _, rec := range req.Records {
		rec.Collection = strings.TrimSpace(rec.Collection)
		rec.ID = strings.TrimSpace(rec.ID)
		if !validRecordCollection(rec.Collection) || !validRecordID(rec.ID) {
			conflicts = append(conflicts, recordConflict{Collection: rec.Collection, ID: rec.ID, ServerVersion: -1})
			continue
		}
		if !rec.Deleted {
			if len(rec.Data) == 0 || !json.Valid(rec.Data) {
				conflicts = append(conflicts, recordConflict{Collection: rec.Collection, ID: rec.ID, ServerVersion: -1})
				continue
			}
		}
		key := rec.Collection + "\x00" + rec.ID
		curVer := s.recVer[key]
		// baseVersion 0 means "new record, must not exist yet".
		if rec.BaseVersion != curVer && !force {
			data, deleted := s.findRecordInState(rec.Collection, rec.ID, idx)
			conflicts = append(conflicts, recordConflict{
				Collection: rec.Collection, ID: rec.ID,
				ServerVersion: curVer, ServerData: data, ServerDeleted: deleted || s.recDel[key],
			})
			continue
		}
		if !s.applyRecordToState(rec, idx) {
			// v2.11: duplicate nationalId — report the owner as the conflict.
			data := s.findUserByNationalIDLocked(userNationalIDOf(rec.Data), rec.ID)
			conflicts = append(conflicts, recordConflict{Collection: rec.Collection, ID: rec.ID, ServerVersion: curVer, ServerData: data})
			continue
		}
		applied = append(applied, rec.Collection+":"+rec.ID)
		appliedRecs = append(appliedRecs, rec)
		changed = true
	}
	if !changed {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version, "applied": applied, "conflicts": conflicts})
		return
	}
	s.state.Version++
	newVer := s.state.Version
	for _, rec := range appliedRecs {
		key := rec.Collection + "\x00" + rec.ID
		s.recVer[key] = newVer
		if rec.Deleted {
			s.recDel[key] = true
		} else {
			delete(s.recDel, key)
		}
	}
	if err := s.persistStateLocked(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "save failed"})
		return
	}
	// SEC-AUDIT-M5: successful writes are audit-logged (actor, count,
	// collections+ids) — previously only conflicts were logged, so a
	// silent data change by an operator left no server-side trace.
	s.audit(s.tokenActor(req.Token, s.clientIP(r)), "records.write", fmt.Sprintf("n=%d %s", len(applied), strings.Join(applied, ",")))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": s.state.Version, "applied": applied, "conflicts": conflicts})
}

// --- read-only directory (phonebook mini-app) ---

type directoryEntry struct {
	Name           string `json:"name"`
	Unit           string `json:"unit"`
	InternalPhone  string `json:"internalPhone"`
	Mobile         string `json:"mobile,omitempty"`         /*v2.33: موبایل سازمانی (عمومی)*/
	MobilePersonal string `json:"mobilePersonal,omitempty"` /*v2.33: موبایل شخصی (فقط با توکن)*/
	Office         string `json:"office"`
	OrgTitle       string `json:"orgTitle"` /*v2.4: B8 — سمت سازمانی*/
	Post           string `json:"post"`
}

// dirNormalizeQuery نرمال‌سازی پرس‌وجوی دفترچه تلفن: ی/ک عربی → فارسی، نیم‌فاصله حذف، اعداد فارسی/عربی → لاتین، فاصله‌های اضافه جمع می‌شوند.
// Directory query normalization: Arabic yeh/kaf -> Persian, ZWNJ dropped, Persian/Arabic digits -> Latin.
func dirNormalizeQuery(s string) string {
	r := strings.NewReplacer("ي", "ی", "ك", "ک", "‌", "").Replace(s)
	var b strings.Builder
	for _, ch := range r {
		switch {
		case ch >= '۰' && ch <= '۹':
			b.WriteRune('0' + (ch - '۰'))
		case ch >= '٠' && ch <= '٩':
			b.WriteRune('0' + (ch - '٠'))
		default:
			b.WriteRune(ch)
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

// هندلر دفترچه تلفن (فهرست پرسنل).
// Handler: phone directory (personnel list).
func (s *server) handleDirectory(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	// v2.33-DIRECTORY: جست‌وجوی سمت سرور (q) + توکن اختیاری برای موبایل شخصی.
	q := dirNormalizeQuery(r.URL.Query().Get("q"))
	tok := r.URL.Query().Get("token")
	if tok == "" {
		if ah := r.Header.Get("Authorization"); strings.HasPrefix(ah, "Bearer ") {
			tok = strings.TrimPrefix(ah, "Bearer ")
		}
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	authed := tok != "" && s.checkAllowed(tok, s.clientIP(r)) /* هر نشست معتبر: موبایل شخصی دیده می‌شود */
	// Resolve post names for display.
	postNames := map[string]string{}
	for _, raw := range s.state.Posts {
		var p struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		if err := json.Unmarshal(raw, &p); err == nil && p.ID != "" {
			postNames[p.ID] = p.Name
		}
	}
	out := []directoryEntry{}
	for _, raw := range s.state.Users {
		var u struct {
			FirstName      string `json:"firstName"`
			LastName       string `json:"lastName"`
			Name           string `json:"name"`
			Unit           string `json:"unit"`
			InternalPhone  string `json:"internalPhone"`
			Mobile         string `json:"mobile"`         /*v2.33*/
			MobilePersonal string `json:"mobilePersonal"` /*v2.33: فقط-سامانه*/
			Office         string `json:"office"`
			OrgTitle       string `json:"orgTitle"` /*v2.4: B8 — سمت سازمانی*/
			Post           string `json:"post"`
		}
		if err := json.Unmarshal(raw, &u); err != nil {
			continue
		}
		name := strings.TrimSpace(u.FirstName + " " + u.LastName)
		if name == "" {
			name = strings.TrimSpace(u.Name)
		}
		if name == "" {
			continue
		}
		post := u.Post
		if pn, ok := postNames[post]; ok {
			post = pn
		}
		mp := ""
		if authed {
			mp = u.MobilePersonal
		}
		out = append(out, directoryEntry{
			Name: name, Unit: u.Unit, InternalPhone: u.InternalPhone,
			Mobile: u.Mobile, MobilePersonal: mp,
			Office: u.Office, OrgTitle: u.OrgTitle, Post: post,
		})
	}
	// v2.33-DIRECTORY: بدون q (یا کمتر از ۳ حرف) هیچ ردیفی برنمی‌گردد؛ جست‌وجو فقط روی نام/واحد/محل/سمت است — شماره‌ها قابل جست‌وجو نیستند (بدون جست‌وجوی معکوس).
	// v2.64-PHONEBOOK: list=1 بدون q لیست پیش‌فرض می‌دهد — همه مخاطب‌ها، الفبایی، سقف ۵۰.
	listAll := r.URL.Query().Get("list") == "1"
	truncated := false
	if len([]rune(q)) < 3 && !listAll {
		out = []directoryEntry{}
	} else if listAll && len([]rune(q)) < 3 {
		sort.SliceStable(out, func(i, j int) bool { return out[i].Name < out[j].Name })
		if len(out) > 50 {
			out = out[:50]
			truncated = true
		}
	} else {
		filtered := make([]directoryEntry, 0, len(out))
		for _, e := range out {
			hay := dirNormalizeQuery(e.Name + " " + e.Unit + " " + e.Office + " " + e.OrgTitle + " " + e.Post)
			if strings.Contains(hay, q) {
				filtered = append(filtered, e)
			}
		}
		// مرتب‌سازی هوشمند: تطابق ابتدای نام اول، بعد بقیه (هر گروه الفبایی).
		sort.SliceStable(filtered, func(i, j int) bool {
			pi := strings.HasPrefix(dirNormalizeQuery(filtered[i].Name), q)
			pj := strings.HasPrefix(dirNormalizeQuery(filtered[j].Name), q)
			if pi != pj {
				return pi
			}
			return filtered[i].Name < filtered[j].Name
		})
		if len(filtered) > 50 {
			filtered = filtered[:50]
			truncated = true
		}
		out = filtered
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok": true, "count": len(out), "truncated": truncated, "minQuery": 3, "generatedAt": time.Now().Format(time.RFC3339),
		"entries": out,
	})
}
