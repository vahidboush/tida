package main

// v2.21 tests: setup projects (پروژه راه‌اندازی سرور/سامانه) creatable by a
// software expert without the general projects.create grant, routed tickets
// (origin resreq/setup) filed by one expert for another, the /api/health
// appVersion, and the no-store header on the app page (item 16).

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A setup project filed by role-sw without the projects.create grant must
// be accepted; a general project from the same caller must be refused.
func TestSetupProjectBySwWithoutGrant(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	setup := map[string]any{"collection": "projects", "id": "P-SETUP1",
		"data":        json.RawMessage(`{"id":"P-SETUP1","name":"راه‌اندازی سامانه تازه","kind":"setup","serverId":"SRV-1","contractor":"پیمانکار نمونه","memberIds":["R-SW1"]}`),
		"baseVersion": 0}
	rec := deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{setup})
	if rec.Code != 200 {
		t.Fatalf("sw setup project: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Projects) != 1 || recordIDOf(s.state.Projects[0]) != "P-SETUP1" {
		t.Fatalf("setup project not stored: %v", s.state.Projects)
	}
	if parseMizitoProject(s.state.Projects[0]).Kind != "setup" {
		t.Fatalf("setup project kind lost: %s", s.state.Projects[0])
	}
	general := map[string]any{"collection": "projects", "id": "P-GEN1",
		"data":        json.RawMessage(`{"id":"P-GEN1","name":"پروژه عمومی","kind":"general","memberIds":["R-SW1"]}`),
		"baseVersion": 0}
	rec = deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{general})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("sw general project: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Projects) != 1 {
		t.Fatalf("general project leaked: %v", s.state.Projects)
	}
	// A sw WITH the grant may still create a general project.
	rec = deptTestRecordsPost(t, s, "test-op-sw2", []map[string]any{general})
	if rec.Code != 200 {
		t.Fatalf("sw+grant general project: want 200, got %d %s", rec.Code, rec.Body.String())
	}
}

// Whole-state POST: a new setup project passes without the grant, a new
// general project is dropped, and flipping an existing setup project to
// general is forced back to setup.
func TestSetupProjectWholeStatePost(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	// The visibility merge resolves the caller to a user record by name
	// (v2.20 pattern): the project must list that user as a member.
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-SW1","firstName":"کارشناس نرم‌افزار","lastName":"یک"}`)}
	s.state.Projects = []json.RawMessage{json.RawMessage(`{"id":"P-SETUP0","name":"راه‌اندازی قدیمی","kind":"setup","memberIds":["U-SW1"]}`)}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"users": s.state.Users,
		"projects": []json.RawMessage{
			json.RawMessage(`{"id":"P-SETUP0","name":"راه‌اندازی قدیمی","kind":"general","memberIds":["U-SW1"]}`),
			json.RawMessage(`{"id":"P-SETUP9","name":"راه‌اندازی تازه","kind":"setup","memberIds":["U-SW1"]}`),
			json.RawMessage(`{"id":"P-GEN9","name":"عمومی تازه","kind":"general","memberIds":["U-SW1"]}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	byID := map[string]json.RawMessage{}
	for _, raw := range s.state.Projects {
		byID[recordIDOf(raw)] = raw
	}
	if _, ok := byID["P-GEN9"]; ok {
		t.Fatalf("general project smuggled through whole-state POST: %v", s.state.Projects)
	}
	if _, ok := byID["P-SETUP9"]; !ok {
		t.Fatalf("new setup project dropped by whole-state POST: %v", s.state.Projects)
	}
	if parseMizitoProject(byID["P-SETUP0"]).Kind != "setup" {
		t.Fatalf("setup project flipped to general: %s", byID["P-SETUP0"])
	}
}

// v2.28-ACTOR-IDENTITY regression (driver V221-32): since v2.28 the
// client's createdBy is "name \u2022 nationalId" (historyActor), not the
// bare roster name. The whole-state merge's creator rescue must match on
// the name part, or a sw-created setup project is dropped as invisible.
func TestSetupProjectWholeStatePostActorIdentity(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	s.state.Users = nil
	s.state.Projects = nil
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"projects": []json.RawMessage{
			json.RawMessage(`{"id":"P-SETUP-ID","name":"راه‌اندازی تازه","kind":"setup","createdBy":"کارشناس نرم‌افزار یک \u2022 ۳۰۳۳۴۱۴۵۴۰"}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Projects) != 1 || recordIDOf(s.state.Projects[0]) != "P-SETUP-ID" {
		t.Fatalf("setup project with 'name \u2022 nid' createdBy dropped by whole-state POST: %v", s.state.Projects)
	}
}

// Whole-state POST by role-sw with NO matching user record (the driver
// v221 39/42 scenario): member-based visibility cannot resolve the caller,
// so a new setup project whose createdBy is the caller must still survive
// (creator rule), a new general project must still be dropped by the kind
// gate, and a forged createdBy on an EXISTING project must not rescue it.
func TestSetupProjectWholeStatePostNoUserRecord(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	s.state.Users = nil
	s.state.Projects = []json.RawMessage{json.RawMessage(`{"id":"P-OLD","name":"پروژه قدیمی","kind":"general","memberIds":["U-OTHER"]}`)}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"users": []json.RawMessage{},
		"projects": []json.RawMessage{
			json.RawMessage(`{"id":"P-OLD","name":"پروژه قدیمی","kind":"general","memberIds":["U-OTHER"],"createdBy":"کارشناس نرم‌افزار یک"}`),
			json.RawMessage(`{"id":"P-SETUP9","name":"راه‌اندازی تازه","kind":"setup","createdBy":"کارشناس نرم‌افزار یک"}`),
			json.RawMessage(`{"id":"P-GEN9","name":"عمومی تازه","kind":"general","createdBy":"کارشناس نرم‌افزار یک"}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	byID := map[string]json.RawMessage{}
	for _, raw := range s.state.Projects {
		byID[recordIDOf(raw)] = raw
	}
	if _, ok := byID["P-SETUP9"]; !ok {
		t.Fatalf("new setup project dropped with no matching user record: %v", s.state.Projects)
	}
	if _, ok := byID["P-GEN9"]; ok {
		t.Fatalf("general project smuggled through the creator rule: %v", s.state.Projects)
	}
	if p := parseMizitoProject(byID["P-OLD"]); p.CreatedBy != "" {
		t.Fatalf("forged createdBy rescued an existing project: %s", byID["P-OLD"])
	}
}

// A routed ticket (origin resreq) filed by role-sw for role-net must be
// accepted; an ordinary ticket naming a foreign assignee must be refused.
func TestRoutedTicketBySwForNet(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	routed := map[string]any{"collection": "tickets", "id": "T-RESREQ1",
		"data":        json.RawMessage(`{"id":"T-RESREQ1","title":"درخواست افزایش منابع","origin":"resreq","assigneeId":"R-NET1","categoryId":"tc-net","priority":"high","status":"open"}`),
		"baseVersion": 0}
	rec := deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{routed})
	if rec.Code != 200 {
		t.Fatalf("sw routed ticket: want 200, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Tickets) != 1 || recordIDOf(s.state.Tickets[0]) != "T-RESREQ1" {
		t.Fatalf("routed ticket not stored: %v", s.state.Tickets)
	}
	// The routed ticket survives a whole-state POST merge for the filer
	// (fresh server: the /api/records POST above already bumped the
	// version, so a second POST on the same server would 409).
	s2 := newStoreServer(t)
	deptTestRoster(s2)
	s2.state.Tickets = []json.RawMessage{json.RawMessage(`{"id":"T-RESREQ1","title":"درخواست افزایش منابع","origin":"resreq","assigneeId":"R-NET1","categoryId":"tc-net","priority":"high","status":"open"}`)}
	rec = postJSON(t, s2, s2.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"tickets": []json.RawMessage{
			json.RawMessage(`{"id":"T-RESREQ1","title":"درخواست افزایش منابع","origin":"resreq","assigneeId":"R-NET1","categoryId":"tc-net","priority":"high","status":"open"}`),
		},
	})
	if rec.Code != 200 {
		t.Fatalf("whole-state POST with routed ticket: %d %s", rec.Code, rec.Body.String())
	}
	if len(s2.state.Tickets) != 1 {
		t.Fatalf("routed ticket dropped by whole-state POST: %v", s2.state.Tickets)
	}
	ordinary := map[string]any{"collection": "tickets", "id": "T-ORD1",
		"data":        json.RawMessage(`{"id":"T-ORD1","title":"تیکت عادی","assigneeId":"R-NET1","categoryId":"tc-net","priority":"high","status":"open"}`),
		"baseVersion": 0}
	rec = deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{ordinary})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("sw ordinary ticket for net: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Tickets) != 1 {
		t.Fatalf("ordinary ticket leaked: %v", s.state.Tickets)
	}
}

// /api/health reports the app version the client polls for the update banner.
func TestHealthAppVersion(t *testing.T) {
	s := newStoreServer(t)
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleHealth(w, req)
	if w.Code != 200 {
		t.Fatalf("health: %d %s", w.Code, w.Body.String())
	}
	var got struct {
		AppVersion string `json:"appVersion"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.AppVersion != "3.75" { // v2.78: version bump
		t.Fatalf("health appVersion: want 2.40, got %q", got.AppVersion)
	}
}

// The app page must never be cached (item 16): GET / carries no-store.
func TestRootNoStore(t *testing.T) {
	s := newStoreServer(t)
	// handleRoot serves app.html from the server dir.
	if err := os.WriteFile(filepath.Join(s.dir, "app.html"), []byte("<html></html>"), 0644); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleRoot(w, req)
	if w.Code != 200 {
		t.Fatalf("root: %d %s", w.Code, w.Body.String())
	}
	cc := w.Header().Get("Cache-Control")
	if !strings.Contains(cc, "no-store") {
		t.Fatalf("root Cache-Control: want no-store, got %q", cc)
	}
	if w.Header().Get("Pragma") != "no-cache" || w.Header().Get("Expires") != "0" {
		t.Fatalf("root cache headers: Pragma=%q Expires=%q", w.Header().Get("Pragma"), w.Header().Get("Expires"))
	}
}
