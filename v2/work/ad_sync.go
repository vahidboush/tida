// ad_sync.go — v2.32-ADSYNC + v2.32-ADFIELDS + v2.32-ADACCESS.
//
// Automatic AD -> system sync (item 44), the per-field AD catalogue, and
// the per-role AD access control (plan §2(ب) + §2(د)):
//
//   - the server periodically (default every 6h, supervisor-configurable
//     1-24h) reads every person from AD with adListAllPersons and updates
//     the linked personnel records (sAMAccountName = nationalId), but only
//     for the fields whose BOTH ticks (show + sync) are on. The sync never
//     creates a record and never deletes/disables one; it is read-only
//     from AD, so the AD safety lock does not gate it.
//   - the AD settings section gains two per-role tables (supervisor-only):
//     the 7 AD actions and the 11 user-form fields. Enforcement is
//     server-side: the action endpoints 403 without the tick, and the
//     records/whole-state save paths silently reinject the server value
//     for a field the caller's role may not edit (the v2.17 key-lock
//     pattern — a whole-batch 403 would drop the caller's legitimate
//     edits in the same save).
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"time"
)

// ---- permission catalogues (v2.32-ADACCESS) ----

// adPermDef is one row of a per-role permission table: the key the server
// checks and the Persian label the settings UI shows. The catalogues are
// sent to the client in /api/ad/status so the tables render from this
// single source of truth.
type adPermDef struct {
	Key string `json:"key"`
	Fa  string `json:"fa"`
}

// adActionPermCatalog — the 7 AD actions a role may be granted (plan
// §2(د)). Default: all off for every non-supervisor role.
var adActionPermCatalog = []adPermDef{
	{Key: "viewSettings", Fa: "دیدن تنظیمات AD"},
	{Key: "syncNow", Fa: "زدن دکمه «همگام‌سازی اکنون»"},
	{Key: "changeInterval", Fa: "تغییر فاصله سینک"},
	{Key: "changeFields", Fa: "تغییر تیک فیلدها"},
	{Key: "fetchSingle", Fa: "واکشی تکی از AD"},
	{Key: "bulkImport", Fa: "ایمپورت گروهی"},
	{Key: "createUser", Fa: "ساخت کاربر در AD"},
}

// adFieldPermCatalog — the user-form fields a role may edit by hand
// (plan §2(د)). The 6 v2.17 key fields (nationalId, firstName, lastName,
// unit, ou, office) are NOT here: the key lock governs them. post left
// the key lock in v2.32 (it is in the operator's editable set) and is
// governed by this table instead. Default for every non-supervisor role:
// only internalPhone, post, orgTitle on.
var adFieldPermCatalog = []adPermDef{
	{Key: "internalPhone", Fa: "تلفن داخلی"},
	{Key: "post", Fa: "نقش سازمانی"},
	{Key: "orgTitle", Fa: "سمت سازمانی"},
	{Key: "status", Fa: "وضعیت"},
	{Key: "employmentType", Fa: "نوع استخدام"},
	{Key: "returnDate", Fa: "تاریخ بازگشت"},
	{Key: "note", Fa: "یادداشت"},
	{Key: "email", Fa: "ایمیل"},
	{Key: "accesses", Fa: "دسترسی‌ها"},
	{Key: "adDn", Fa: "DN در AD"},
	{Key: "adSam", Fa: "نام کاربری AD"},
	{Key: "mobile", Fa: "موبایل سازمانی"},
	{Key: "ipPhone", Fa: "تلفن وویپ"},
	{Key: "employeeID", Fa: "کد پرسنلی"},
	{Key: "displayName", Fa: "نام نمایشی"},
	{Key: "description", Fa: "توضیحات"},
	{Key: "userPrincipalName", Fa: "نام کاربری کامل"},
	{Key: "company", Fa: "شرکت/سازمان"},
	{Key: "division", Fa: "بخش"},
}

// adDefaultFieldPerms is the default field set for every non-supervisor
// role (plan §2(د)): only internalPhone, post, orgTitle.
func adDefaultFieldPerms() map[string]bool {
	return map[string]bool{"internalPhone": true, "post": true, "orgTitle": true}
}

// adEffectiveRolePerms resolves one role's effective permission map: the
// supervisor-configured ticks, defaulting to all-off for the action
// catalogue. A nil/unknown role gets nothing.
func adEffectiveRolePerms(config map[string]map[string]bool, roleID string, catalog []adPermDef, defaults map[string]bool) map[string]bool {
	out := map[string]bool{}
	for _, d := range catalog {
		out[d.Key] = false
		if defaults != nil && defaults[d.Key] {
			out[d.Key] = true
		}
	}
	if roleID == "" {
		return out
	}
	if m, ok := config[roleID]; ok {
		for _, d := range catalog {
			if v, ok := m[d.Key]; ok {
				out[d.Key] = v
			}
		}
	}
	return out
}

// ---- AD field sync catalogue (v2.32-ADSYNC, plan §2(ب)) ----

// adSyncFieldDef is one row of the "فیلدهای AD" table: the AD attribute,
// the personnel-record field it maps to ("" = no record field —
// accountStatus is only counted in the audit), the Persian label, and
// the defaults. ShowLocked means the "باشد" tick is locked ON: the
// system depends on the field (nationalId link, name, unit, phone,
// and the two link keys).
type adSyncFieldDef struct {
	Key         string `json:"key"`
	ADAttr      string `json:"adAttr"`
	RecordField string `json:"recordField"`
	Fa          string `json:"fa"`
	ShowDefault bool   `json:"showDefault"`
	SyncDefault bool   `json:"syncDefault"`
	ShowLocked  bool   `json:"showLocked"`
	SyncNA      bool   `json:"syncNA"`      // no sync tick at all (link keys)
	DisplayOnly bool   `json:"displayOnly"` // v2.33: فقط نمایشی — همیشه از AD خوانده می‌شود، تیک سینک ندارد و دستی ویرایش نمی‌شود
}

var adSyncFieldCatalog = []adSyncFieldDef{
	{Key: "telephoneNumber", ADAttr: "telephoneNumber", RecordField: "internalPhone", Fa: "تلفن داخلی", ShowDefault: true, SyncDefault: true, ShowLocked: true},
	{Key: "department", ADAttr: "department", RecordField: "unit", Fa: "واحد", ShowDefault: true, SyncDefault: true, ShowLocked: true},
	{Key: "physicalDeliveryOfficeName", ADAttr: "physicalDeliveryOfficeName", RecordField: "office", Fa: "محل / Office", ShowDefault: true, SyncDefault: true},
	{Key: "title", ADAttr: "title", RecordField: "orgTitle", Fa: "سمت سازمانی", ShowDefault: true, SyncDefault: true},
	{Key: "ou", ADAttr: "ou", RecordField: "ou", Fa: "OU", ShowDefault: true, SyncDefault: true},
	{Key: "givenName", ADAttr: "givenName", RecordField: "firstName", Fa: "نام", ShowDefault: true, SyncDefault: false, ShowLocked: true},
	{Key: "sn", ADAttr: "sn", RecordField: "lastName", Fa: "نام خانوادگی", ShowDefault: true, SyncDefault: false, ShowLocked: true},
	{Key: "mail", ADAttr: "mail", RecordField: "email", Fa: "ایمیل", ShowDefault: false, SyncDefault: false},
	{Key: "accountStatus", ADAttr: "userAccountControl", RecordField: "", Fa: "وضعیت حساب", ShowDefault: false, SyncDefault: false},
	{Key: "sAMAccountName", ADAttr: "sAMAccountName", RecordField: "adSam", Fa: "نام کاربری AD", ShowDefault: true, SyncDefault: false, ShowLocked: true, SyncNA: true},
	{Key: "distinguishedName", ADAttr: "distinguishedName", RecordField: "adDn", Fa: "DN", ShowDefault: true, SyncDefault: false, ShowLocked: true, SyncNA: true},
	{Key: "mobile", ADAttr: "mobile", RecordField: "mobile", Fa: "موبایل سازمانی", ShowDefault: true, SyncDefault: true},
	{Key: "ipPhone", ADAttr: "ipPhone", RecordField: "ipPhone", Fa: "تلفن وویپ (IP)", ShowDefault: false, SyncDefault: false},
	{Key: "employeeID", ADAttr: "employeeID", RecordField: "employeeID", Fa: "کد پرسنلی", ShowDefault: false, SyncDefault: false},
	{Key: "displayName", ADAttr: "displayName", RecordField: "displayName", Fa: "نام نمایشی", ShowDefault: true, SyncDefault: false},
	{Key: "description", ADAttr: "description", RecordField: "description", Fa: "توضیحات", ShowDefault: false, SyncDefault: false},
	{Key: "userPrincipalName", ADAttr: "userPrincipalName", RecordField: "userPrincipalName", Fa: "نام کاربری کامل", ShowDefault: false, SyncDefault: false},
	{Key: "manager", ADAttr: "manager", RecordField: "manager", Fa: "مدیر مستقیم", ShowDefault: false, SyncDefault: false},
	{Key: "memberOf", ADAttr: "memberOf", RecordField: "memberOf", Fa: "گروه‌های AD", ShowDefault: false, SyncDefault: false},
	{Key: "company", ADAttr: "company", RecordField: "company", Fa: "شرکت/سازمان", ShowDefault: false, SyncDefault: false},
	{Key: "division", ADAttr: "division", RecordField: "division", Fa: "بخش", ShowDefault: false, SyncDefault: false},
	{Key: "whenCreated", ADAttr: "whenCreated", RecordField: "adWhenCreated", Fa: "تاریخ ساخت حساب", ShowDefault: true, SyncDefault: false, SyncNA: true, DisplayOnly: true},
	{Key: "lastLogon", ADAttr: "lastLogon", RecordField: "adLastLogon", Fa: "آخرین ورود", ShowDefault: true, SyncDefault: false, SyncNA: true, DisplayOnly: true},
}

// adSyncDefaults fills nil FieldShow/FieldSync maps with the catalogue
// defaults and forces the locked-ON show ticks. It works on a copy: the
// caller assigns the result back when it needs the stored value changed.
// v3.07-AD-RACE: the maps are COPIED first — the value receiver shares the
// underlying maps with s.admin.AD, so filling defaults in place wrote to
// shared maps; two concurrent /api/ad/status requests (both under a shared
// RLock) crashed the server with "fatal error: concurrent map writes"
// (rig 3323 died mid-probe, 2026-12-02). No caller relies on the in-place
// write: every call site uses the returned value only.
func (a adSettings) adSyncDefaults() adSettings {
	if a.FieldShow == nil {
		a.FieldShow = map[string]bool{}
	} else {
		cp := make(map[string]bool, len(a.FieldShow))
		for k, v := range a.FieldShow {
			cp[k] = v
		}
		a.FieldShow = cp
	}
	if a.FieldSync == nil {
		a.FieldSync = map[string]bool{}
	} else {
		cp := make(map[string]bool, len(a.FieldSync))
		for k, v := range a.FieldSync {
			cp[k] = v
		}
		a.FieldSync = cp
	}
	for _, d := range adSyncFieldCatalog {
		if _, ok := a.FieldShow[d.Key]; !ok {
			a.FieldShow[d.Key] = d.ShowDefault
		}
		if d.ShowLocked {
			a.FieldShow[d.Key] = true
		}
		if _, ok := a.FieldSync[d.Key]; !ok {
			a.FieldSync[d.Key] = d.SyncDefault
		}
	}
	if a.SyncIntervalHours <= 0 || a.SyncIntervalHours > 24 {
		a.SyncIntervalHours = 6
	}
	return a
}

// ---- sync interval / enabled (read under RLock, like getRetention) ----

func (s *server) adSyncEnabled() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.admin.AD.SyncEnabled
}

func (s *server) adSyncIntervalH() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	n := s.admin.AD.SyncIntervalHours
	if n <= 0 || n > 24 {
		return 6
	}
	return n
}

// ---- the sync cycle (v2.32-ADSYNC) ----

// adSyncResult is one cycle's outcome, for the audit line and the
// settings "آخرین سینک" display.
type adSyncResult struct {
	Total     int            `json:"total"`     // linked records examined
	Updated   int            `json:"updated"`   // records with >= 1 field changed
	Unchanged int            `json:"unchanged"` // linked records with nothing to change
	Errors    int            `json:"errors"`    // linked records that failed to apply
	Disabled  int            `json:"disabled"`  // linked AD accounts disabled (accountStatus visibility only)
	Locked    int            `json:"locked"`    // linked AD accounts locked out
	PerField  map[string]int `json:"perField"`  // record field -> changed count
	Err       string         `json:"err"`
}

func (s *server) adSyncRunning() bool {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	return s.syncRunning
}

// adSyncTryStart claims the single-flight guard for a cycle. The ticker
// and sync-now share it, so two cycles never overlap.
func (s *server) adSyncTryStart() bool {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	if s.syncRunning {
		return false
	}
	s.syncRunning = true
	return true
}

func (s *server) adSyncDone() {
	s.syncMu.Lock()
	s.syncRunning = false
	s.syncMu.Unlock()
}

// runADSyncCycle runs one AD -> system sync. It returns (result, started):
// started is false when another cycle is already running. The LDAP read
// happens without the state lock; the apply re-reads the current records
// under the write lock, so a concurrent save cannot be clobbered.
func (s *server) runADSyncCycle() (adSyncResult, bool) {
	if !s.adSyncTryStart() {
		return adSyncResult{}, false
	}
	defer s.adSyncDone()
	return s.adSyncCycleBody(), true
}

// adSyncCycleBody is the cycle itself. The caller owns the single-flight
// claim (runADSyncCycle for the ticker, the sync-now handler for a manual
// run).
func (s *server) adSyncCycleBody() adSyncResult {
	res := adSyncResult{PerField: map[string]int{}}
	s.mu.RLock()
	st := s.admin.AD.adSyncDefaults()
	s.mu.RUnlock()
	if !st.configured() {
		res.Err = "AD not configured"
		s.finishADSync(res)
		return res
	}
	conn, err := s.adDialSecure(st)
	if err != nil {
		res.Err = "dial: " + err.Error()
		s.finishADSync(res)
		return res
	}
	defer conn.Close()
	persons, err := adListAllPersons(conn, st.BaseDN)
	if err != nil {
		res.Err = "list: " + err.Error()
		s.finishADSync(res)
		return res
	}
	bySAM := map[string]adBulkPerson{}
	for _, p := range persons {
		if p.SAM != "" {
			bySAM[strings.ToLower(p.SAM)] = p
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Re-read the config under the write lock: the supervisor may have
	// changed the ticks while the LDAP read was in flight.
	st = s.admin.AD.adSyncDefaults()
	changedAny := false
	for i, raw := range s.state.Users {
		var rec map[string]any
		if err := json.Unmarshal(raw, &rec); err != nil {
			continue
		}
		sam, _ := rec["adSam"].(string)
		if sam == "" {
			// Unlinked records are never touched by the sync.
			continue
		}
		p, ok := bySAM[strings.ToLower(sam)]
		if !ok {
			continue
		}
		res.Total++
		if p.Disabled {
			res.Disabled++
		}
		if p.Locked {
			res.Locked++
		}
		rowChanged := false
		for _, d := range adSyncFieldCatalog {
			if d.RecordField == "" {
				continue
			}
			if d.DisplayOnly {
				// v2.33: فیلد فقط‌نمایشی همیشه از AD خوانده می‌شود (دستی ویرایش نمی‌شود، پس تعارضی نیست)؛ فقط تیک «باشد» لازم است.
				if !st.FieldShow[d.Key] {
					continue
				}
			} else {
				if d.SyncNA {
					continue
				}
				if !st.FieldShow[d.Key] || !st.FieldSync[d.Key] {
					continue
				}
				// v2.33-WRITEBACK: فیلدی که در ۲۴ ساعت اخیر دستی به AD نوشته شده، سینک بازنویسی نمی‌کند — نوشتن دستی تازه‌تر برنده است.
				if wb, ok := rec["adWriteBackAt"].(map[string]any); ok {
					if ts, _ := wb[d.RecordField].(string); ts != "" {
						if tt, err := time.Parse(time.RFC3339, ts); err == nil && time.Since(tt) < 24*time.Hour {
							continue
						}
					}
				}
			}
			nv := adSyncPersonValue(p, d)
			if nv == "" {
				// An empty AD value never blanks the system field.
				continue
			}
			cur, _ := rec[d.RecordField].(string)
			if cur == nv {
				continue
			}
			rec[d.RecordField] = nv
			res.PerField[d.RecordField]++
			rowChanged = true
		}
		if !rowChanged {
			res.Unchanged++
			continue
		}
		nb, err := json.Marshal(rec)
		if err != nil {
			res.Errors++
			continue
		}
		s.state.Users[i] = nb
		res.Updated++
		changedAny = true
	}
	if changedAny {
		s.state.Version++
		if err := s.persistStateLocked(); err != nil {
			res.Errors++
			res.Err = "persist: " + err.Error()
		}
	}
	s.finishADSyncLocked(res)
	return res
}

// adSyncPersonValue reads one catalogue field off a listed AD person.
func adSyncPersonValue(p adBulkPerson, d adSyncFieldDef) string {
	switch d.Key {
	case "telephoneNumber":
		return p.Phone
	case "department":
		return p.Department
	case "physicalDeliveryOfficeName":
		return p.Office
	case "title":
		return p.Title
	case "ou":
		return p.OU
	case "givenName":
		return p.FirstName
	case "sn":
		return p.LastName
	case "mail":
		return p.Mail
	case "mobile":
		return p.Mobile
	case "ipPhone":
		return p.IpPhone
	case "employeeID":
		return p.EmployeeID
	case "displayName":
		return p.DisplayName
	case "description":
		return p.Description
	case "userPrincipalName":
		return p.UPN
	case "manager":
		return cnOfDN(p.Manager)
	case "memberOf":
		return strings.Join(p.MemberOf, "، ")
	case "company":
		return p.Company
	case "division":
		return p.Division
	case "whenCreated":
		return p.WhenCreated
	case "lastLogon":
		return p.LastLogon
	}
	return ""
}

// finishADSyncLocked records the outcome on the settings (last sync) and
// in the audit log. Caller holds s.mu (write).
func (s *server) finishADSyncLocked(res adSyncResult) {
	now := time.Now().Format(time.RFC3339)
	detail := fmt.Sprintf("updated=%d unchanged=%d total=%d errors=%d disabled=%d locked=%d", res.Updated, res.Unchanged, res.Total, res.Errors, res.Disabled, res.Locked)
	if len(res.PerField) > 0 {
		parts := []string{}
		for _, d := range adSyncFieldCatalog {
			if n := res.PerField[d.RecordField]; n > 0 {
				parts = append(parts, fmt.Sprintf("%s=%d", d.RecordField, n))
			}
		}
		if len(parts) > 0 {
			detail += " fields[" + strings.Join(parts, " ") + "]"
		}
	}
	if res.Err != "" {
		detail += " err=" + res.Err
	}
	s.admin.AD.LastSyncAt = now
	s.admin.AD.LastSyncResult = detail
	s.admin.AD.LastSyncChanged = res.Updated
	s.admin.AD.LastSyncTotal = res.Total
	_ = s.saveAdminLocked()
	s.audit("system", "ad.sync", detail)
}

// finishADSync is the no-lock variant for the early exits (dial/list
// failures happen before the write lock is taken).
func (s *server) finishADSync(res adSyncResult) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.finishADSyncLocked(res)
}

// ---- sync-now endpoint (v2.32-ADSYNC + v2.32-ADACCESS) ----

func (s *server) handleADSyncNow(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAdminErr(w, http.StatusBadRequest, "bad json")
		return
	}
	s.mu.RLock()
	_, ok := adCheckToken(w, s, req.Token, s.clientIP(r), false) // any valid session token
	if !ok {
		s.mu.RUnlock()
		return
	}
	view := s.requestView(req.Token, s.clientIP(r))
	if !view.full && !view.adPerms["syncNow"] {
		s.mu.RUnlock()
		writeAdminErr(w, http.StatusForbidden, "ad-perm-denied: this role may not run a manual AD sync")
		return
	}
	s.mu.RUnlock()
	if !s.adSyncTryStart() {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "started": false, "alreadyRunning": true})
		return
	}
	// The cycle runs in the background (it takes its own locks); the
	// client polls /api/ad/status for running=false + lastSyncAt.
	go func() {
		defer s.adSyncDone()
		_ = s.adSyncCycleBody()
	}()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "started": true})
}

// ---- field-permission reinject (v2.32-ADACCESS) ----

// reinjectUserFieldsOne restores the server copy of every catalogue field
// the caller may not edit, on one incoming user record. It mirrors
// reinjectKeyFieldsOne (v2.17): the change is dropped silently and the
// rest of the save applies, instead of 403-ing the whole batch.
func reinjectUserFieldsOne(incoming, serverRaw json.RawMessage, allowed map[string]bool) json.RawMessage {
	var srvMap map[string]any
	if err := json.Unmarshal(serverRaw, &srvMap); err != nil {
		return incoming
	}
	var inMap map[string]any
	if err := json.Unmarshal(incoming, &inMap); err != nil {
		return incoming
	}
	changed := false
	for _, d := range adFieldPermCatalog {
		if allowed != nil && allowed[d.Key] {
			continue
		}
		// Find the incoming spelling (case-insensitive) and the server value.
		var inKey string
		var inVal any
		var inOK bool
		for k, v := range inMap {
			if strings.EqualFold(k, d.Key) {
				inKey, inVal, inOK = k, v, true
				break
			}
		}
		if !inOK {
			continue
		}
		var srvVal any
		var srvOK bool
		for k, v := range srvMap {
			if strings.EqualFold(k, d.Key) {
				srvVal, srvOK = v, true
				break
			}
		}
		if srvOK {
			if !reflect.DeepEqual(inVal, srvVal) {
				inMap[inKey] = srvVal
				changed = true
			}
		} else {
			// The server has no such field: drop the incoming value.
			delete(inMap, inKey)
			changed = true
		}
	}
	if !changed {
		return incoming
	}
	nb, err := json.Marshal(inMap)
	if err != nil {
		return incoming
	}
	return nb
}

// reinjectUserFieldsForView applies reinjectUserFieldsOne to every
// incoming user row that already exists on the server (whole-state POST
// path). New rows have no server copy and are left alone — creating a
// user is supervisor-only anyway (v2.28-NEW-USER-SUP-ONLY).
func reinjectUserFieldsForView(incoming, serverRows []json.RawMessage, allowed map[string]bool) []json.RawMessage {
	byID := map[string]json.RawMessage{}
	for _, raw := range serverRows {
		byID[recordIDOf(raw)] = raw
	}
	out := make([]json.RawMessage, len(incoming))
	for i, raw := range incoming {
		if srv, ok := byID[recordIDOf(raw)]; ok {
			out[i] = reinjectUserFieldsOne(raw, srv, allowed)
		} else {
			out[i] = raw
		}
	}
	return out
}

// boolMapsEqual reports whether two string->bool maps hold the same pairs.
func boolMapsEqual(a, b map[string]bool) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

// nestedBoolMapsEqual reports whether two role->(key->bool) maps are equal.
func nestedBoolMapsEqual(a, b map[string]map[string]bool) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		bv, ok := b[k]
		if !ok || !boolMapsEqual(v, bv) {
			return false
		}
	}
	return true
}
