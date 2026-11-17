package main

// v2.30 tests: seeded roles + employment types (items 10/11), the
// delivery custodian gate, the book gate for role-sw/guest, and the
// ablagh employment-type flow.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestRolesSeededInEmptyState (item 11): a fresh server seeds the same
// six login roles the client boots with (ROLE_SEED), with the exact
// client caps — so a fresh client and a fresh server agree.
func TestRolesSeededInEmptyState(t *testing.T) {
	s := newStoreServer(t)
	if len(s.state.Roles) != 6 {
		t.Fatalf("fresh server must seed 6 roles, got %d", len(s.state.Roles))
	}
	want := map[string][]string{
		"role-admin": {"addEdit", "delete", "manageRoster", "manageSettings", "manageServer", "export", "tickets", "servers", "reports"},
		"role-sup":   {"addEdit", "delete", "manageRoster", "manageSettings", "manageServer", "export", "tickets", "servers", "reports"},
		"role-net":   {"addEdit", "tickets", "servers"},
		"role-sw":    {"addEdit", "tickets", "servers"},
		"role-op":    {"addEdit", "tickets", "servers"},
		"role-guest": {},
	}
	for _, raw := range s.state.Roles {
		var r struct {
			ID    string   `json:"id"`
			Name  string   `json:"name"`
			Level string   `json:"level"`
			Caps  []string `json:"caps"`
		}
		if err := json.Unmarshal(raw, &r); err != nil {
			t.Fatalf("role record must parse: %v", err)
		}
		caps, ok := want[r.ID]
		if !ok {
			t.Fatalf("unexpected seeded role %q", r.ID)
		}
		if len(r.Caps) != len(caps) {
			t.Fatalf("role %s caps: want %v, got %v", r.ID, caps, r.Caps)
		}
		for i := range caps {
			if r.Caps[i] != caps[i] {
				t.Fatalf("role %s caps: want %v, got %v", r.ID, caps, r.Caps)
			}
		}
		if r.Name == "" || r.Level == "" {
			t.Fatalf("role %s must have a name and level", r.ID)
		}
	}
}

// TestEmploymentTypesSeededInEmptyState: a fresh server seeds the eleven
// employment types with the two ticks (canAblagh / canDeliver) per the
// v2.30 seed — only et-sherkati has no ابلاغ tick, only the first four
// have the delivery tick.
func TestEmploymentTypesSeededInEmptyState(t *testing.T) {
	s := newStoreServer(t)
	if len(s.state.EmploymentTypes) != 11 {
		t.Fatalf("fresh server must seed 11 employment types, got %d", len(s.state.EmploymentTypes))
	}
	want := map[string][2]bool{
		"et-rasmi":     {true, true},
		"et-peymani":   {true, true},
		"et-moayyan":   {true, true},
		"et-mostaghim": {true, true},
		"et-movaqqat":  {true, false},
		"et-sherkati":  {false, false},
		"et-roozmozd":  {true, false},
		"et-kharid":    {true, false},
		"et-projehei":  {true, false},
		"et-mamoor":    {true, false},
		"et-karvarz":   {true, false},
	}
	for _, raw := range s.state.EmploymentTypes {
		var ty struct {
			ID         string `json:"id"`
			Name       string `json:"name"`
			CanAblagh  bool   `json:"canAblagh"`
			CanDeliver bool   `json:"canDeliver"`
		}
		if err := json.Unmarshal(raw, &ty); err != nil {
			t.Fatalf("employment type record must parse: %v", err)
		}
		ticks, ok := want[ty.ID]
		if !ok {
			t.Fatalf("unexpected seeded employment type %q", ty.ID)
		}
		if ty.Name == "" {
			t.Fatalf("employment type %s must have a name", ty.ID)
		}
		if ty.CanAblagh != ticks[0] || ty.CanDeliver != ticks[1] {
			t.Fatalf("type %s ticks: want canAblagh=%v canDeliver=%v, got %v/%v", ty.ID, ticks[0], ticks[1], ty.CanAblagh, ty.CanDeliver)
		}
	}
}

// TestEmploymentTypesSupOnly: employmentTypes is a supervisor-only
// reference collection — an operator cannot write it through /api/records
// (403) or a whole-state POST (sanitized, server wins); a supervisor
// whole-state POST changing it lands.
func TestEmploymentTypesSupOnly(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": tok,
		"records": []map[string]any{{
			"collection": "employmentTypes", "id": "et-x",
			"data":        json.RawMessage(`{"id":"et-x","name":"تازه","canAblagh":true,"canDeliver":false}`),
			"baseVersion": 0,
		}},
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("op records employmentTypes: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	rec = postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, func(b map[string]any) {
		b["employmentTypes"] = []json.RawMessage{json.RawMessage(`{"id":"et-x","name":"تازه","canAblagh":true,"canDeliver":false}`)}
	}))
	if rec.Code != 200 {
		t.Fatalf("op whole-state employmentTypes change: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.EmploymentTypes) != 11 {
		t.Fatalf("server employment types changed by an op POST: %d", len(s.state.EmploymentTypes))
	}
	rec = postJSON(t, s, s.handleStatePost, echoStateBody(s, "test-sup-token", func(b map[string]any) {
		types := append([]json.RawMessage{}, s.state.EmploymentTypes...)
		types = append(types, json.RawMessage(`{"id":"et-x","name":"تازه","canAblagh":true,"canDeliver":false}`))
		b["employmentTypes"] = types
	}))
	if rec.Code != 200 {
		t.Fatalf("sup whole-state employmentTypes change: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.EmploymentTypes) != 12 {
		t.Fatalf("sup employmentTypes change did not land: %d", len(s.state.EmploymentTypes))
	}
}

// v230TestUsers seeds three users with the three representative types.
func v230TestUsers(s *server) {
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-R","nationalId":"1111111111","firstName":"رسمی","lastName":"تست","employmentType":"et-rasmi","employmentTypeSet":true}`),
		json.RawMessage(`{"id":"U-C","nationalId":"2222222222","firstName":"شرکتی","lastName":"تست","employmentType":"et-sherkati","employmentTypeSet":true}`),
		json.RawMessage(`{"id":"U-M","nationalId":"3333333333","firstName":"موقت","lastName":"تست","employmentType":"et-movaqqat","employmentTypeSet":true}`),
	}
}

// TestDeliveryCustodianGate: a delivery to a custodian whose type has no
// delivery tick is refused with 403 delivery-custodian-ineligible; a
// delivery to an eligible custodian passes; re-posting an existing
// delivery with an unchanged custodian is grandfathered even after the
// custodian's type loses the tick.
func TestDeliveryCustodianGate(t *testing.T) {
	s := newStoreServer(t)
	v230TestUsers(s)
	post := func(id, cust string, ver int) *httptest.ResponseRecorder {
		return postJSON(t, s, s.handleRecordsPost, map[string]any{
			"token": "test-sup-token",
			"records": []map[string]any{{
				"collection": "deliveries", "id": id,
				"data":        json.RawMessage(`{"id":"` + id + `","custodianId":"` + cust + `"}`),
				"baseVersion": ver,
			}},
		})
	}
	rec := post("D-1", "U-C", 0)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "delivery-custodian-ineligible") {
		t.Fatalf("corp custodian: want 403 delivery-custodian-ineligible, got %d %s", rec.Code, rec.Body.String())
	}
	rec = post("D-1", "U-M", 0)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("temp custodian: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	rec = post("D-1", "U-R", 0)
	if rec.Code != 200 {
		t.Fatalf("official custodian: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	// The custodian's type loses the tick afterwards — re-posting the
	// same delivery unchanged must still pass (grandfathered).
	for i, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == "U-R" {
			m["employmentType"] = "et-sherkati"
			b, _ := json.Marshal(m)
			s.state.Users[i] = b
		}
	}
	rec = post("D-1", "U-R", 1)
	if rec.Code != 200 {
		t.Fatalf("unchanged custodian (grandfathered): want 200, got %d %s", rec.Code, rec.Body.String())
	}
	// But a NEW delivery to that (now شرکتی) custodian is refused.
	rec = post("D-2", "U-R", 0)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("new delivery to a شرکتی custodian: want 403, got %d %s", rec.Code, rec.Body.String())
	}
}

// TestBookGateForSwAndGuest (item 10): the book (lessons) is visible
// only to technical roles (op/net) and sup/admin — role-sw and guest get
// an empty lessons list and may not read/write the collection.
func TestBookGateForSwAndGuest(t *testing.T) {
	st := emptyState()
	st.Lessons = []json.RawMessage{json.RawMessage(`{"num":1,"title":"درس یک"}`)}
	if got := filterStateForView(st, swView()); len(got.Lessons) != 0 {
		t.Fatalf("role-sw must not see lessons, got %d", len(got.Lessons))
	}
	if got := filterStateForView(st, guestView()); len(got.Lessons) != 0 {
		t.Fatalf("guest must not see lessons, got %d", len(got.Lessons))
	}
	if got := filterStateForView(st, opView()); len(got.Lessons) != 1 {
		t.Fatalf("role-op must see lessons, got %d", len(got.Lessons))
	}
	if got := filterStateForView(st, fullView()); len(got.Lessons) != 1 {
		t.Fatalf("supervisor must see lessons, got %d", len(got.Lessons))
	}
	if recordCollectionAllowed("lessons", "", swView()) {
		t.Fatalf("role-sw must not read/write lessons")
	}
	if recordCollectionAllowed("lessons", "", guestView()) {
		t.Fatalf("guest must not read/write lessons")
	}
	if !recordCollectionAllowed("lessons", "", opView()) {
		t.Fatalf("role-op must read/write lessons")
	}
	if !recordCollectionAllowed("lessons", "", viewForRole("op", "role-net")) {
		t.Fatalf("role-net must read/write lessons")
	}
	if recordCollectionAllowed("lessons", "", viewForRole("op", "role-sw")) {
		t.Fatalf("role-sw (via viewForRole) must not read/write lessons")
	}
}

// TestAblaghEmploymentType: an ابلاغ carries the person's employment
// type — a new person is created with it, and changing it on an
// existing person updates the record, keeps the previous type on the
// ابلاغ record, and writes a history row naming the change.
func TestAblaghEmploymentType(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "230-T1", "date": "1405/08/25", "nationalId": "3333333333",
		"firstName": "تست", "lastName": "شرکتی", "action": "update",
		"accesses": []string{}, "employmentType": "et-sherkati",
	})
	if rec.Code != 200 {
		t.Fatalf("ablagh create: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	var created map[string]any
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "nationalId") == "3333333333" {
			created = m
		}
	}
	if created == nil {
		t.Fatalf("created user missing")
	}
	if aiStr(created, "employmentType") != "et-sherkati" {
		t.Fatalf("created user type: want et-sherkati, got %q", aiStr(created, "employmentType"))
	}
	if set, _ := created["employmentTypeSet"].(bool); !set {
		t.Fatalf("created user employmentTypeSet must be true")
	}
	// Existing user U-1: شرکتی -> رسمی via ابلاغ.
	for i, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == "U-1" {
			m["employmentType"] = "et-sherkati"
			m["employmentTypeSet"] = true
			b, _ := json.Marshal(m)
			s.state.Users[i] = b
		}
	}
	rec = ablaghTestCreate(t, s, map[string]any{
		"number": "230-T2", "date": "1405/08/25", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "action": "update",
		"accesses": []string{"a04"}, "employmentType": "et-rasmi",
	})
	if rec.Code != 200 {
		t.Fatalf("ablagh change type: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	var u1 map[string]any
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == "U-1" {
			u1 = m
		}
	}
	if aiStr(u1, "employmentType") != "et-rasmi" {
		t.Fatalf("U-1 type after ابلاغ: want et-rasmi, got %q", aiStr(u1, "employmentType"))
	}
	var ab map[string]any
	for _, raw := range s.state.Ablaghs {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "number") == "230-T2" {
			ab = m
		}
	}
	if ab == nil {
		t.Fatalf("ablagh 230-T2 missing")
	}
	if aiStr(ab, "prevEmploymentType") != "et-sherkati" || aiStr(ab, "employmentType") != "et-rasmi" {
		t.Fatalf("ablagh type fields wrong: %+v", ab)
	}
	found := false
	for _, raw := range s.state.History {
		if strings.Contains(string(raw), "نوع استخدام با ابلاغ 230-T2 عوض شد") {
			found = true
		}
	}
	if !found {
		t.Fatalf("history row for the type change missing")
	}
}

// TestADDomainDefaultAndDerivation (item 16): the AD domain defaults to
// am.local and an empty Base DN is derived from it (am.local ->
// DC=am,DC=local); a bad domain is rejected.
func TestADDomainDefaultAndDerivation(t *testing.T) {
	if (adSettings{}).effectiveDomain() != "am.local" {
		t.Fatalf("empty domain must default to am.local")
	}
	if (adSettings{Domain: "corp.local"}).effectiveDomain() != "corp.local" {
		t.Fatalf("explicit domain must be kept")
	}
	dn, err := adBaseDNFromDomain("am.local")
	if err != nil || dn != "DC=am,DC=local" {
		t.Fatalf("am.local must derive DC=am,DC=local, got %q (%v)", dn, err)
	}
	dn, err = adBaseDNFromDomain("corp.example.local")
	if err != nil || dn != "DC=corp,DC=example,DC=local" {
		t.Fatalf("corp.example.local must derive DC=corp,DC=example,DC=local, got %q (%v)", dn, err)
	}
	if _, err := adBaseDNFromDomain("bad host!"); err == nil {
		t.Fatalf("bad domain must be rejected")
	}
	st := adSettings{}
	st.normalizeAD()
	if st.Domain != "am.local" || st.BaseDN != "DC=am,DC=local" {
		t.Fatalf("normalizeAD must fill domain + Base DN, got %+v", st)
	}
	if err := adValidateSettings(adSettings{Host: "dc1", Domain: "bad host!", BaseDN: "DC=x,DC=y", BindDN: "CN=a,DC=x,DC=y"}); err == nil {
		t.Fatalf("bad domain must fail validation")
	}
}

// TestADSettingsDomainRoundTrip (item 16): saving AD settings with a
// domain and an empty Base DN stores the domain and derives the Base DN;
// the status endpoint returns the domain.
func TestADSettingsDomainRoundTrip(t *testing.T) {
	s := newStoreServer(t)
	rec := postJSON(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": false, "host": "dc1",
		"domain": "corp.local", "baseDN": "", "bindDN": "CN=svc,DC=corp,DC=local",
		"useTLS": true,
	})
	if rec.Code != 200 {
		t.Fatalf("save AD settings: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if s.admin.AD.Domain != "corp.local" || s.admin.AD.BaseDN != "DC=corp,DC=local" {
		t.Fatalf("domain/BaseDN not stored: %+v", s.admin.AD)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/ad/status", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleADStatus(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"domain":"corp.local"`) {
		t.Fatalf("status must return the domain: %d %s", w.Code, w.Body.String())
	}
	// /api/health carries the domain for the login page label.
	req = httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w = httptest.NewRecorder()
	s.handleHealth(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"adDomain":"corp.local"`) {
		t.Fatalf("health must return adDomain: %d %s", w.Code, w.Body.String())
	}
}

// TestLoginBgSupOnly (item 16): the login background lives in
// stats.loginBg — a supervisor whole-state POST sets it (and
// /api/login-bg serves it publicly), a non-supervisor whole-state POST
// cannot change it (server wins).
func TestLoginBgSupOnly(t *testing.T) {
	s := newStoreServer(t)
	tok := opRefToken(t, s)
	// Operator tries to set a login background — sanitized.
	rec := postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"loginBg":"data:image/png;base64,AAAA"}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("op loginBg change: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	var m map[string]any
	if err := json.Unmarshal(s.state.Stats, &m); err == nil {
		if _, ok := m["loginBg"]; ok {
			t.Fatalf("operator must not set stats.loginBg")
		}
	}
	// Supervisor sets it — lands and is served publicly.
	rec = postJSON(t, s, s.handleStatePost, echoStateBody(s, "test-sup-token", func(b map[string]any) {
		b["stats"] = json.RawMessage(`{"loginBg":"data:image/png;base64,BBBB"}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("sup loginBg change: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	req := httptest.NewRequest(http.MethodGet, "/api/login-bg", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleLoginBg(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "data:image/png;base64,BBBB") {
		t.Fatalf("/api/login-bg must serve the supervisor picture: %d %s", w.Code, w.Body.String())
	}
	// Operator still cannot clear it either.
	rec = postJSON(t, s, s.handleStatePost, echoStateBody(s, tok, func(b map[string]any) {
		b["stats"] = json.RawMessage(`{}`)
	}))
	if rec.Code != 200 {
		t.Fatalf("op loginBg clear: want 200 (sanitized), got %d %s", rec.Code, rec.Body.String())
	}
	req = httptest.NewRequest(http.MethodGet, "/api/login-bg", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w = httptest.NewRecorder()
	s.handleLoginBg(w, req)
	if !strings.Contains(w.Body.String(), "data:image/png;base64,BBBB") {
		t.Fatalf("operator must not clear stats.loginBg: %s", w.Body.String())
	}
}

// TestRetentionBackupIntervalH (v2.30-SELFSUP): the retention round-trip
// carries backupIntervalH (default 6); out-of-range values are refused.
func TestRetentionBackupIntervalH(t *testing.T) {
	s := newStoreServer(t)
	if got := s.getRetention().BackupIntervalH; got != 6 {
		t.Fatalf("default backupIntervalH: want 6, got %d", got)
	}
	good := map[string]any{
		"token": "test-sup-token", "archiveAfterDays": 180,
		"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": 12,
	}
	if rec := postJSON(t, s, s.handleRetention, good); rec.Code != 200 {
		t.Fatalf("retention POST with backupIntervalH=12: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if got := s.getRetention().BackupIntervalH; got != 12 {
		t.Fatalf("backupIntervalH after POST: want 12, got %d", got)
	}
	for _, bad := range []int{0, 25} {
		b := map[string]any{
			"token": "test-sup-token", "archiveAfterDays": 180,
			"purgeTrashAfterDays": 30, "backupKeep": 30, "backupIntervalH": bad,
		}
		if rec := postJSON(t, s, s.handleRetention, b); rec.Code != http.StatusBadRequest {
			t.Fatalf("retention POST backupIntervalH=%d: want 400, got %d %s", bad, rec.Code, rec.Body.String())
		}
	}
	if got := s.getRetention().BackupIntervalH; got != 12 {
		t.Fatalf("rejected POST must not change backupIntervalH: want 12, got %d", got)
	}
}

// TestServerConfigSessionTimeout (v2.30-SELFSUP): GET defaults to 30,
// a sup POST sets it (5-480), out-of-range and non-sup are refused.
func TestServerConfigSessionTimeout(t *testing.T) {
	s := newStoreServer(t)
	if got := s.getSessionTimeoutMin(); got != 30 {
		t.Fatalf("default sessionTimeoutMin: want 30, got %d", got)
	}
	get := func(tok string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/admin/server-config?token="+tok, nil)
		req.RemoteAddr = "127.0.0.1:1234"
		rec := httptest.NewRecorder()
		s.handleServerConfig(rec, req)
		return rec
	}
	if rec := get("test-sup-token"); rec.Code != 200 {
		t.Fatalf("server-config GET sup: want 200, got %d %s", rec.Code, rec.Body.String())
	} else {
		var d struct {
			OK                bool `json:"ok"`
			SessionTimeoutMin int  `json:"sessionTimeoutMin"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil || !d.OK || d.SessionTimeoutMin != 30 {
			t.Fatalf("server-config GET body: want {ok sessionTimeoutMin 30}, got %s (err %v)", rec.Body.String(), err)
		}
	}
	if rec := get(opRefToken(t, s)); rec.Code != http.StatusUnauthorized {
		t.Fatalf("server-config GET op: want 401, got %d %s", rec.Code, rec.Body.String())
	}
	if rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": 120}); rec.Code != 200 {
		t.Fatalf("server-config POST 120: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if got := s.getSessionTimeoutMin(); got != 120 {
		t.Fatalf("sessionTimeoutMin after POST: want 120, got %d", got)
	}
	for _, bad := range []int{4, 481} {
		if rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": bad}); rec.Code != http.StatusBadRequest {
			t.Fatalf("server-config POST %d: want 400, got %d %s", bad, rec.Code, rec.Body.String())
		}
	}
	if rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": opRefToken(t, s), "sessionTimeoutMin": 60}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("server-config POST op: want 401, got %d %s", rec.Code, rec.Body.String())
	}
	if got := s.getSessionTimeoutMin(); got != 120 {
		t.Fatalf("rejected POSTs must not change sessionTimeoutMin: want 120, got %d", got)
	}
}
