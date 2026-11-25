package main

// Employee-view tests (v2.40-PORTALMERGE): the merged login — an AD user
// who is not on the roster but has a user record logs in as role-emp and
// sees only their own tickets/tasks inside the main app.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// seedEmployeeState seeds a server with two users, their tickets/tasks/
// projects, a server and an entry, then persists.
func seedEmployeeState(t *testing.T, s *server) {
	t.Helper()
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-P001","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078","unit":"فناوری اطلاعات","internalPhone":"2101","office":"ساختمان مرکزی","orgTitle":"کارشناس","post":"کارمند"}`),
		json.RawMessage(`{"id":"U-OTHER","firstName":"دیگری","lastName":"تستی","nationalId":"1111111111","unit":"فناوری اطلاعات","internalPhone":"2102"}`),
	}
	s.state.Tickets = []json.RawMessage{
		json.RawMessage(`{"id":"T-1","title":"اینترنت قطع است","requesterId":"U-P001","assigneeId":"R-OP","status":"open"}`),
		json.RawMessage(`{"id":"T-2","title":"تیکت دیگری","requesterId":"U-OTHER","assigneeId":"R-OP","status":"open"}`),
	}
	s.state.Tasks = []json.RawMessage{
		json.RawMessage(`{"id":"task-1","title":"وظیفه من","assigneeId":"U-P001","projectId":"P-1"}`),
		json.RawMessage(`{"id":"task-2","title":"وظیفه دیگری","assigneeId":"U-OTHER","projectId":"P-2"}`),
	}
	s.state.Projects = []json.RawMessage{
		json.RawMessage(`{"id":"P-1","title":"پروژه یک"}`),
		json.RawMessage(`{"id":"P-2","title":"پروژه دو"}`),
	}
	s.state.Servers = []json.RawMessage{
		json.RawMessage(`{"id":"S-1","title":"سرور یک"}`),
	}
	s.state.Entries = []json.RawMessage{
		json.RawMessage(`{"id":"E-1","code":"KB-01","title":"ورودی"}`),
	}
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"cat-1","title":"شبکه"}`),
	}
	// Record versions come from s.state.Version (persistStateLocked writes
	// recVer = Version); a real record sync bumps it past 0, so the seed
	// does the same — otherwise /api/records?since=0 returns nothing.
	s.state.Version = 1
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
}

// employeeToken issues a role-emp session token for U-P001.
func employeeToken(s *server) string {
	s.adminTokens["test-emp-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-emp", OperatorID: "U-P001"}
	return "test-emp-token"
}

// تست نمای کارمند: فقط تیکت/وظیفه/پروژه خودش + کاربران تقلیل‌یافته.
// Test: the employee view filters state to the employee's own records.
func TestEmployeeViewFiltersState(t *testing.T) {
	s := newStoreServer(t)
	seedEmployeeState(t, s)
	tok := employeeToken(s)
	view := s.requestView(tok, "192.0.2.1")
	if !view.employee || !view.ticketsRequesterOnly {
		t.Fatalf("view: employee=%v ticketsRequesterOnly=%v", view.employee, view.ticketsRequesterOnly)
	}
	out := filterStateForView(s.state, view)
	if len(out.Tickets) != 1 || recordIDOf(out.Tickets[0]) != "T-1" {
		t.Fatalf("tickets: %d (want only T-1)", len(out.Tickets))
	}
	if len(out.Tasks) != 1 || recordIDOf(out.Tasks[0]) != "task-1" {
		t.Fatalf("tasks: %d (want only task-1)", len(out.Tasks))
	}
	if len(out.Projects) != 1 || recordIDOf(out.Projects[0]) != "P-1" {
		t.Fatalf("projects: %d (want only P-1)", len(out.Projects))
	}
	if len(out.Servers) != 0 {
		t.Fatalf("servers: %d (want 0)", len(out.Servers))
	}
	if len(out.Entries) != 0 {
		t.Fatalf("entries: %d (want 0)", len(out.Entries))
	}
	if len(out.TicketCategories) != 1 {
		t.Fatalf("ticketCategories: %d (want 1 — the ticket form needs them)", len(out.TicketCategories))
	}
	// Users are reduced: no nationalId, no phone — but names stay.
	if len(out.Users) != 2 {
		t.Fatalf("users: %d (want 2)", len(out.Users))
	}
	for _, raw := range out.Users {
		if strings.Contains(string(raw), "nationalId") || strings.Contains(string(raw), "internalPhone") {
			t.Fatalf("users leak nationalId/phone: %s", raw)
		}
		if !strings.Contains(string(raw), "firstName") {
			t.Fatalf("users lost firstName: %s", raw)
		}
	}
	// Per-record visibility (the /api/records path) agrees.
	mz := mizitoCtx{projects: s.state.Projects, tasks: s.state.Tasks, userID: ""}
	if recordVisibleInView("tickets", s.state.Tickets[1], view, mz) {
		t.Fatalf("tickets T-2 visible to the employee")
	}
	if recordVisibleInView("tasks", s.state.Tasks[1], view, mz) {
		t.Fatalf("tasks task-2 visible to the employee")
	}
	if recordVisibleInView("servers", s.state.Servers[0], view, mz) {
		t.Fatalf("servers visible to the employee")
	}
	if !recordVisibleInView("tickets", s.state.Tickets[0], view, mz) {
		t.Fatalf("tickets T-1 NOT visible to the employee")
	}
}

// تست گیت نوشتن کارمند + خنثی‌شدن whole-state.
// Test: the employee write gates + whole-state neutralization.
func TestEmployeeRecordWrite(t *testing.T) {
	s := newStoreServer(t)
	seedEmployeeState(t, s)
	tok := employeeToken(s)
	view := s.requestView(tok, "192.0.2.1")
	if !recordWriteCollectionAllowed("tickets", "", view) {
		t.Fatalf("tickets must be writable for the employee")
	}
	if recordWriteCollectionAllowed("users", "", view) || recordWriteCollectionAllowed("servers", "", view) {
		t.Fatalf("users/servers must not be writable for the employee")
	}
	idx := newRecordPosIndex()
	idx.build("tickets", s.state.Tickets)
	own := recordSyncItem{Collection: "tickets", ID: "T-new", Data: json.RawMessage(`{"id":"T-new","title":"تازه","requesterId":"U-P001"}`)}
	if !s.recordWriteAllowed(own, view, idx) {
		t.Fatalf("own new ticket must be writable")
	}
	forged := recordSyncItem{Collection: "tickets", ID: "T-new", Data: json.RawMessage(`{"id":"T-new","title":"تازه","requesterId":"U-OTHER"}`)}
	if s.recordWriteAllowed(forged, view, idx) {
		t.Fatalf("forged requesterId must be rejected")
	}
	del := recordSyncItem{Collection: "tickets", ID: "T-1", Deleted: true}
	if s.recordWriteAllowed(del, view, idx) {
		t.Fatalf("deleting an own ticket must be rejected")
	}
	other := recordSyncItem{Collection: "tickets", ID: "T-2", Data: json.RawMessage(`{"id":"T-2","title":"x","requesterId":"U-OTHER"}`)}
	if s.recordWriteAllowed(other, view, idx) {
		t.Fatalf("editing another user's ticket must be rejected")
	}
	// Whole-state POST with an empty body must change nothing.
	ver := s.state.Version
	body, _ := json.Marshal(map[string]any{"token": tok, "baseVersion": ver})
	req := httptest.NewRequest(http.MethodPost, "/api/state", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleStatePost(rec, req)
	if rec.Code != 200 {
		t.Fatalf("whole-state POST: code=%d body=%s", rec.Code, rec.Body.String())
	}
	if s.state.Version != ver {
		t.Fatalf("whole-state POST bumped the version: %d -> %d", ver, s.state.Version)
	}
	if len(s.state.Entries) != 1 || len(s.state.Tickets) != 2 {
		t.Fatalf("whole-state POST changed the state: entries=%d tickets=%d", len(s.state.Entries), len(s.state.Tickets))
	}
	// /api/records for the employee carries only their own ticket, no servers.
	// (Records outside the view arrive as tombstones — deleted:true — so
	// the client drops a stale copy; they count as hidden, not leaked.)
	req = httptest.NewRequest(http.MethodGet, "/api/records?since=0&token="+tok, nil)
	rec = httptest.NewRecorder()
	s.handleRecordsGet(rec, req)
	if rec.Code != 200 {
		t.Fatalf("records GET: code=%d", rec.Code)
	}
	var envelope map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &envelope)
	items, _ := envelope["records"].([]any)
	seen := map[string]bool{}
	for _, it := range items {
		m, _ := it.(map[string]any)
		if del, _ := m["deleted"].(bool); del {
			continue
		}
		seen[m["collection"].(string)+":"+m["id"].(string)] = true
	}
	if !seen["tickets:T-1"] || seen["tickets:T-2"] || seen["servers:S-1"] {
		t.Fatalf("records GET leaked or missed rows: %v", seen)
	}
}

// تست ورود کارمند از راه verify-ad (نیازمند AD_TEST_LDAP=1).
// Test: employee login via the merged /api/admin/verify-ad (AD-gated).
func TestEmployeeVerifyAD(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	ldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
	ldapURL := os.Getenv("AD_TEST_LDAP_URL")
	if ldapsURL == "" || ldapURL == "" {
		t.Skip("AD_TEST_LDAPS_URL / AD_TEST_LDAP_URL not set")
	}
	s := newStoreServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	adUnlockForTest(t, s)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-AD","firstName":"تستی","lastName":"ای‌دی","nationalId":"0099887721","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
	}
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"cat-1","title":"شبکه"}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	// 1. Wrong password -> 200 ad_auth_failed, no token.
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "0099887721", "password": "WrongPass!"})
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || out["code"] != "ad_auth_failed" || out["ok"] != false {
		t.Fatalf("wrong password: code=%d out=%v", rec.Code, out)
	}
	if _, has := out["token"]; has {
		t.Fatalf("wrong password must not issue a token: %v", out)
	}
	// 2. Valid AD user with no Users record -> same generic code (no leak).
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "m.mhmdian", "password": "UserPass123!"})
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || out["code"] != "ad_auth_failed" {
		t.Fatalf("AD user without record: code=%d out=%v", rec.Code, out)
	}
	// 3. Right password -> 200 ok + role-emp token + accountId + employee flag.
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "0099887721", "password": "UserPass123!"})
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != 200 || out["ok"] != true {
		t.Fatalf("AD login: code=%d out=%v", rec.Code, out)
	}
	tok, _ := out["token"].(string)
	if len(tok) < 32 {
		t.Fatalf("token too short: %q", tok)
	}
	if out["roleId"] != "role-emp" || out["accountId"] != "U-AD" || out["employee"] != true {
		t.Fatalf("employee login response: %v", out)
	}
	if out["name"] != "تستی ای‌دی" {
		t.Fatalf("name = %v", out["name"])
	}
	// The issued token opens /api/state with the employee view.
	req := httptest.NewRequest(http.MethodGet, "/api/state?token="+tok, nil)
	rec2 := httptest.NewRecorder()
	s.handleState(rec2, req)
	if rec2.Code != 200 {
		t.Fatalf("state with emp token: code=%d", rec2.Code)
	}
	if strings.Contains(rec2.Body.String(), `"nationalId":"0099887721"`) {
		t.Fatalf("state leaked the employee nationalId")
	}
	// 4. Negotiate without a keytab -> 200 kerberos_not_configured.
	req = httptest.NewRequest(http.MethodGet, "/api/admin/verify-negotiate", nil)
	rec3 := httptest.NewRecorder()
	s.kerberosNegotiateHandler()(rec3, req)
	if rec3.Code != http.StatusOK || !strings.Contains(rec3.Body.String(), "kerberos_not_configured") {
		t.Fatalf("negotiate without keytab: code=%d body=%s", rec3.Code, rec3.Body.String())
	}
}
