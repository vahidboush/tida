package main

// Portal tests: login with nationalId+internalPhone, own-tickets isolation,
// portal ticket creation (round-robin + server record), forged requesterId.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// فراخوانی هندلر پورتال در تست.
// Calls a portal handler in a test.
func portalCall(t *testing.T, s *server, method, path, token, body string) (int, map[string]any) {
	t.Helper()
	var rdr *bytes.Reader
	if body == "" {
		rdr = bytes.NewReader(nil)
	} else {
		rdr = bytes.NewReader([]byte(body))
	}
	req := httptest.NewRequest(method, path, rdr)
	if token != "" {
		req.Header.Set("X-Portal-Token", token)
	}
	rec := httptest.NewRecorder()
	switch {
	case strings.HasPrefix(path, "/api/portal/login"):
		s.handlePortalLogin(rec, req)
	case strings.HasPrefix(path, "/api/portal/tickets"):
		s.handlePortalTickets(rec, req)
	case strings.HasPrefix(path, "/api/portal/tasks"):
		s.handlePortalTasks(rec, req)
	case strings.HasPrefix(path, "/api/desktop-link"):
		s.handleDesktopLink(rec, req)
	case strings.HasPrefix(path, "/download/desktop"):
		s.handleDesktopDownload(rec, req)
	default:
		t.Fatalf("unknown portal path %s", path)
	}
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

// تست ورود پورتال و ثبت/خواندن تیکت کارمند.
// Test: portal login and employee ticket submit/read.
func TestPortalLoginAndTickets(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
		json.RawMessage(`{"id":"U-2","firstName":"سارا","lastName":"کریمی","nationalId":"0023456789","unit":"مالی","internalPhone":"2102"}`),
	}
	s.state.Tickets = []json.RawMessage{
		json.RawMessage(`{"id":"T-1","code":"T-1405-0001","title":"تیکت علی","requesterId":"U-1","status":"open","createdAt":1700000000000,"messages":[{"from":"requester","text":"سلام","ts":1700000000000}]}`),
		json.RawMessage(`{"id":"T-2","code":"T-1405-0002","title":"تیکت سارا","requesterId":"U-2","status":"new","createdAt":1700000001000,"messages":[]}`),
	}
	s.state.TicketCategories = []json.RawMessage{
		json.RawMessage(`{"id":"cat-1","title":"شبکه"}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}

	// Wrong phone -> 401, no token.
	code, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"9999"}`)
	if code != http.StatusUnauthorized || out["ok"] != false {
		t.Fatalf("wrong phone: code=%d out=%v", code, out)
	}
	// Right credentials -> token + name + categories.
	code, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
	if code != http.StatusOK || out["ok"] != true {
		t.Fatalf("login: code=%d out=%v", code, out)
	}
	tok, _ := out["token"].(string)
	if len(tok) < 32 {
		t.Fatalf("token too short: %q", tok)
	}
	if out["name"] != "علی رضایی" {
		t.Fatalf("name = %v", out["name"])
	}
	// No token -> 401 on tickets.
	code, _ = portalCall(t, s, "GET", "/api/portal/tickets", "", "")
	if code != http.StatusUnauthorized {
		t.Fatalf("tickets without token: code=%d", code)
	}
	// Own tickets only: Ali sees 1 ticket (his), not Sara's.
	code, out = portalCall(t, s, "GET", "/api/portal/tickets", tok, "")
	if code != http.StatusOK {
		t.Fatalf("tickets: code=%d out=%v", code, out)
	}
	list, _ := out["tickets"].([]any)
	if len(list) != 1 {
		t.Fatalf("own tickets = %d, want 1", len(list))
	}
	if m, _ := list[0].(map[string]any); m["code"] != "T-1405-0001" {
		t.Fatalf("ticket code = %v", m["code"])
	}
	// Create with a forged requesterId: server must force the session user.
	code, out = portalCall(t, s, "POST", "/api/portal/tickets", tok,
		`{"title":"اینترنت قطع است","description":"از صبح قطع است","categoryId":"cat-1","requesterId":"U-2"}`)
	if code != http.StatusOK || out["ok"] != true {
		t.Fatalf("create: code=%d out=%v", code, out)
	}
	tk, _ := out["ticket"].(map[string]any)
	if tk["code"] == nil || tk["code"] == "" {
		t.Fatalf("created ticket has no code: %v", tk)
	}
	// The new ticket is a server record with requesterId U-1 (not U-2).
	found := false
	for _, raw := range s.state.Tickets {
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		if m["code"] == tk["code"] {
			found = true
			if m["requesterId"] != "U-1" {
				t.Fatalf("requesterId = %v, want U-1", m["requesterId"])
			}
			if m["status"] != "new" && m["status"] != "open" {
				t.Fatalf("status = %v", m["status"])
			}
		}
	}
	if !found {
		t.Fatalf("created ticket not in server state")
	}
	// Sara's list still has only her ticket (the forged one is not hers).
	code, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0023456789","internalPhone":"2102"}`)
	tok2, _ := out["token"].(string)
	code, out = portalCall(t, s, "GET", "/api/portal/tickets", tok2, "")
	list, _ = out["tickets"].([]any)
	if len(list) != 1 {
		t.Fatalf("sara tickets = %d, want 1", len(list))
	}
}

// تست لینک دسکتاپ پیش‌فرض (بدون فایل و لینک: خالی).
// Test: default desktop link (no file and no link: empty).
func TestDesktopLinkDefault(t *testing.T) {
	s := newStoreServer(t)
	// No desktop.zip, no configured URL -> local:false, url:"".
	code, out := portalCall(t, s, "GET", "/api/desktop-link", "", "")
	if code != http.StatusOK || out["local"] != false || out["url"] != "" {
		t.Fatalf("desktop-link default: code=%d out=%v", code, out)
	}
	// Download with nothing configured -> 404.
	req := httptest.NewRequest(http.MethodGet, "/download/desktop", nil)
	rec := httptest.NewRecorder()
	s.handleDesktopDownload(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("download unconfigured: code=%d", rec.Code)
	}
}

// TestPortalOwnTasks (v2.3: Mizito) — the employee portal lists only the
// tasks assigned to the logged-in employee, read-only.
func TestPortalOwnTasks(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
		json.RawMessage(`{"id":"U-2","firstName":"سارا","lastName":"کریمی","nationalId":"0023456789","unit":"مالی","internalPhone":"2102"}`),
	}
	s.state.Projects = []json.RawMessage{
		json.RawMessage(`{"id":"P1","name":"اتاق سرور","units":[],"memberIds":["U-1"]}`),
	}
	s.state.Tasks = []json.RawMessage{
		json.RawMessage(`{"id":"T-1","code":"TSK-1405-001","title":"نصب رک","projectId":"P1","assigneeId":"U-1","status":"doing","priority":"high","due":"1405/08/25","updatedAt":"2026-11-10T09:00:00Z"}`),
		json.RawMessage(`{"id":"T-2","code":"TSK-1405-002","title":"کار سارا","projectId":"P1","assigneeId":"U-2","status":"todo","priority":"low","due":"1405/09/01","updatedAt":"2026-11-10T09:00:00Z"}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	code, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
	if code != http.StatusOK || out["ok"] != true {
		t.Fatalf("login: code=%d out=%v", code, out)
	}
	tok, _ := out["token"].(string)
	// No token -> 401.
	code, _ = portalCall(t, s, "GET", "/api/portal/tasks", "", "")
	if code != http.StatusUnauthorized {
		t.Fatalf("tasks without token: code=%d", code)
	}
	// Own tasks only: Ali sees his task, with the project name, not Sara's.
	code, out = portalCall(t, s, "GET", "/api/portal/tasks", tok, "")
	if code != http.StatusOK {
		t.Fatalf("tasks: code=%d out=%v", code, out)
	}
	list, _ := out["tasks"].([]any)
	if len(list) != 1 {
		t.Fatalf("own tasks = %d, want 1", len(list))
	}
	m, _ := list[0].(map[string]any)
	if m["code"] != "TSK-1405-001" || m["projectName"] != "اتاق سرور" || m["status"] != "doing" {
		t.Fatalf("task = %v", m)
	}
	// POST is not allowed (read-only).
	code, _ = portalCall(t, s, "POST", "/api/portal/tasks", tok, `{}`)
	if code != http.StatusMethodNotAllowed {
		t.Fatalf("tasks POST: code=%d, want 405", code)
	}
}

// v2.4 (U46 regression): portalRoundRobin must never pick the guest.
// R-GUEST has level "op" and empty scopes (generalist), so without the
// explicit exclusion it swallows the rotation, exactly like the
// client-side ticketRRPick did (U46: new tickets went to R-GUEST and
// "My Tasks" showed 0 tickets for the real operator).
func TestPortalRoundRobinSkipsGuest(t *testing.T) {
	s := newStoreServer(t)
	s.state.Roles = []json.RawMessage{
		json.RawMessage(`{"id":"role-op","name":"راهبر","level":"op"}`),
		json.RawMessage(`{"id":"role-guest","name":"مهمان","level":"op"}`),
	}
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"وحید","lastName":"اصفهانی","status":"در حال کار"}`),
		json.RawMessage(`{"id":"U-2","firstName":"اصغر","lastName":"نجفی","status":"در حال کار"}`),
	}
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-OP1", Name: "وحید اصفهانی", RoleID: "role-op"},
		{ID: "R-GUEST", Name: "اصغر نجفی", RoleID: "role-guest"},
	}
	for i := 0; i < 10; i++ {
		if got := s.portalRoundRobin("منطقه ۱"); got != "R-OP1" {
			t.Fatalf("pick %d = %q, want R-OP1 (guest must never be picked)", i, got)
		}
	}
}

// STABILITY-v2.4.2 (M6): 5 failed portal logins lock the IP out; the 6th
// attempt — even with correct credentials — gets 429 locked_out.
func TestPortalLoginLockout(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatalf("persist: %v", err)
	}
	for i := 0; i < 5; i++ {
		code, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"9999"}`)
		if code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: want 401, got %d (%v)", i+1, code, out)
		}
	}
	code, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
	if code != http.StatusTooManyRequests {
		t.Fatalf("locked attempt: want 429, got %d (%v)", code, out)
	}
	if out["error"] != "locked_out" {
		t.Fatalf("locked attempt: want error locked_out, got %v", out["error"])
	}
}
