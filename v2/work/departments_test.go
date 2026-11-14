package main

// v2.20 tests: departments (اداره‌ها) + fine-grained per-person
// permissions (دسترسی‌های ریز) — supervisor-only department writes,
// roster round-trip of departmentId/permGrant/permDeny, requestView
// permission mapping, denied server/ticket writes (403), and the
// projects.create grant gate on whole-state POST.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// roster تستی برای تست‌های v2.20 (کارشناسان نرم‌افزار/شبکه + راهبر).
// Test roster for v2.20 tests (software/network experts + راهبر).
func deptTestRoster(s *server) {
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-SW1", Name: "کارشناس نرم‌افزار یک", RoleID: "role-sw", DepartmentID: "dept-sw", PermDeny: []string{"servers.manage"}},
		{ID: "R-SW2", Name: "کارشناس نرم‌افزار دو", RoleID: "role-sw", DepartmentID: "dept-sw", PermGrant: []string{"projects.create"}},
		{ID: "R-NET1", Name: "کارشناس شبکه یک", RoleID: "role-net", DepartmentID: "dept-hw-net", PermDeny: []string{"tickets.manage"}},
		{ID: "R-OP1", Name: "راهبر یک", RoleID: "role-op"},
	}
	s.adminTokens["test-op-sw1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-SW1", RoleID: "role-sw"}
	s.adminTokens["test-op-sw2"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-SW2", RoleID: "role-sw"}
	s.adminTokens["test-op-net1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-NET1", RoleID: "role-net"}
	s.adminTokens["test-op-op1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
}

// فراخوانی POST رکوردی در تست.
// Calls the records POST handler in a test.
func deptTestRecordsPost(t *testing.T, s *server, token string, recs []map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	return postJSON(t, s, s.handleRecordsPost, map[string]any{"token": token, "records": recs})
}

// تست نوشتن اداره فقط توسط سرپرست + رفت‌وبرگشت.
// Test: departments are supervisor-only writes, and round-trip.
func TestDepartmentsSupOnlyWrite(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	dept := map[string]any{"collection": "departments", "id": "dept-sw",
		"data":        json.RawMessage(`{"id":"dept-sw","name":"اداره نرم‌افزار","parentId":""}`),
		"baseVersion": 0}
	// An operator may not write departments at all (supOnlyCollection).
	rec := deptTestRecordsPost(t, s, "test-op-op1", []map[string]any{dept})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("operator departments write: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Departments) != 0 {
		t.Fatalf("operator write leaked: %d departments", len(s.state.Departments))
	}
	// The supervisor writes it: applied.
	rec = deptTestRecordsPost(t, s, "test-sup-token", []map[string]any{dept})
	if rec.Code != 200 {
		t.Fatalf("supervisor departments write: %d %s", rec.Code, rec.Body.String())
	}
	var upd struct {
		Applied   []string         `json:"applied"`
		Conflicts []recordConflict `json:"conflicts"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &upd); err != nil {
		t.Fatal(err)
	}
	if len(upd.Applied) != 1 || len(upd.Conflicts) != 0 {
		t.Fatalf("departments write result: %+v", upd)
	}
	if len(s.state.Departments) != 1 || recordIDOf(s.state.Departments[0]) != "dept-sw" {
		t.Fatalf("departments not stored: %v", s.state.Departments)
	}
	// Round-trip: the pull contains the department.
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleRecordsGet(w, req)
	if w.Code != 200 {
		t.Fatalf("records GET: %d %s", w.Code, w.Body.String())
	}
	var got struct {
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range got.Records {
		if r.Collection == "departments" && r.ID == "dept-sw" {
			found = true
		}
	}
	if !found {
		t.Fatalf("department missing from pull: %+v", got.Records)
	}
}

// تست ذخیره اداره در ذخیره کامل + سرور برنده برای غیرسرپرست.
// Test: whole-state POST saves departments (v2.20 fix-up F2), and a
// non-supervisor whole-state POST cannot overwrite them (server wins).
func TestDepartmentsWholeStatePost(t *testing.T) {
	s := newStoreServer(t)
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"departments": []json.RawMessage{json.RawMessage(`{"id":"dept-sw","name":"اداره نرم‌افزار","parentId":""}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("whole-state POST with departments: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Departments) != 1 || recordIDOf(s.state.Departments[0]) != "dept-sw" {
		t.Fatalf("departments dropped by whole-state POST: %v", s.state.Departments)
	}
	s2 := newStoreServer(t)
	deptTestRoster(s2)
	s2.state.Departments = []json.RawMessage{json.RawMessage(`{"id":"dept-sw","name":"اداره نرم‌افزار","parentId":""}`)}
	rec = postJSON(t, s2, s2.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"departments": []json.RawMessage{json.RawMessage(`{"id":"dept-evil","name":"اداره جعلی","parentId":""}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s2.state.Departments) != 1 || recordIDOf(s2.state.Departments[0]) != "dept-sw" {
		t.Fatalf("op whole-state POST overwrote departments: %v", s2.state.Departments)
	}
}

// تست رفت‌وبرگشت فیلدهای تازه roster (اداره + دسترسی‌های ریز).
// Test: roster departmentId/permGrant/permDeny round-trip through the
// public roster (the fixed struct must not drop them, v2.7 lesson).
func TestRosterDepartmentAndPermsRoundTrip(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	// Struct round-trip: marshal + unmarshal keeps the new fields.
	b, _ := json.Marshal(s.admin.Roster[0])
	var back adminRosterEntry
	if err := json.Unmarshal(b, &back); err != nil {
		t.Fatal(err)
	}
	if back.DepartmentID != "dept-sw" || len(back.PermDeny) != 1 || back.PermDeny[0] != "servers.manage" {
		t.Fatalf("roster struct round-trip lost fields: %+v", back)
	}
	// Public roster (GET /api/admin/roster) carries them too.
	req := httptest.NewRequest(http.MethodGet, "/api/admin/roster?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleAdminRoster(w, req)
	if w.Code != 200 {
		t.Fatalf("roster GET: %d %s", w.Code, w.Body.String())
	}
	var got struct {
		Roster []rosterPublic `json:"roster"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Roster) != 4 {
		t.Fatalf("roster size: %d", len(got.Roster))
	}
	byID := map[string]rosterPublic{}
	for _, r := range got.Roster {
		byID[r.ID] = r
	}
	sw1 := byID["R-SW1"]
	if sw1.DepartmentID != "dept-sw" || len(sw1.PermDeny) != 1 || sw1.PermDeny[0] != "servers.manage" {
		t.Fatalf("R-SW1 public roster lost fields: %+v", sw1)
	}
	sw2 := byID["R-SW2"]
	if sw2.DepartmentID != "dept-sw" || len(sw2.PermGrant) != 1 || sw2.PermGrant[0] != "projects.create" {
		t.Fatalf("R-SW2 public roster lost fields: %+v", sw2)
	}
	if byID["R-NET1"].DepartmentID != "dept-hw-net" {
		t.Fatalf("R-NET1 department lost: %+v", byID["R-NET1"])
	}
	// Validation: bad perm key rejected, over-long department rejected.
	bad := s.admin.Roster[0]
	bad.PermDeny = []string{"nope.manage"}
	if validRosterEntry(bad) {
		t.Fatalf("validRosterEntry accepted a bad perm key")
	}
	bad = s.admin.Roster[0]
	bad.PermDeny = nil
	bad.DepartmentID = string(make([]byte, 65))
	if validRosterEntry(bad) {
		t.Fatalf("validRosterEntry accepted an over-long departmentId")
	}
}

// تست نگاشت مجوزها در requestView.
// Test: requestView maps per-person perms onto the role view.
func TestRequestViewPermMapping(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	v := s.requestView("test-op-sw1", "127.0.0.1")
	if v.permServersManage {
		t.Fatalf("sw1: servers.manage must be denied")
	}
	if !v.permTicketsManage {
		t.Fatalf("sw1: tickets.manage must stay allowed by default")
	}
	if v.permProjectsCreate {
		t.Fatalf("sw1: projects.create must be denied for role-sw by default")
	}
	v = s.requestView("test-op-sw2", "127.0.0.1")
	if !v.permProjectsCreate {
		t.Fatalf("sw2: projects.create grant must allow creation")
	}
	if !v.permServersManage {
		t.Fatalf("sw2: servers.manage must stay allowed by default")
	}
	v = s.requestView("test-op-net1", "127.0.0.1")
	if v.permTicketsManage {
		t.Fatalf("net1: tickets.manage must be denied")
	}
	if !v.permProjectsCreate {
		t.Fatalf("net1: projects.create must stay allowed for role-net by default")
	}
	v = s.requestView("test-op-op1", "127.0.0.1")
	if !v.permServersManage || !v.permTicketsManage || !v.permProjectsCreate {
		t.Fatalf("op1: all perms must be allowed by default: %+v", v)
	}
	v = s.requestView("test-sup-token", "127.0.0.1")
	if !v.permServersManage || !v.permTicketsManage || !v.permProjectsCreate {
		t.Fatalf("supervisor: all perms must be allowed: %+v", v)
	}
}

// تست رد نوشتن سرور/تیکت با دسترسی سلب‌شده (403).
// Test: denied server/ticket management blocks record writes (403).
func TestDeniedPermsBlockRecordWrites(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	s.state.Servers = []json.RawMessage{json.RawMessage(`{"id":"SRV-1","kind":"server","name":"سرور یک"}`)}
	s.state.Tickets = []json.RawMessage{json.RawMessage(`{"id":"T-1","assigneeId":"R-NET1","title":"تیکت یک"}`)}
	// sw1 may not manage servers at all.
	rec := deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{{
		"collection": "servers", "id": "SRV-1",
		"data":        json.RawMessage(`{"id":"SRV-1","kind":"server","name":"سرور یک (ویرایش)"}`),
		"baseVersion": 0,
	}})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("denied server write: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	if string(s.state.Servers[0]) != `{"id":"SRV-1","kind":"server","name":"سرور یک"}` {
		t.Fatalf("denied server write leaked: %s", s.state.Servers[0])
	}
	// net1 may not manage tickets at all.
	rec = deptTestRecordsPost(t, s, "test-op-net1", []map[string]any{{
		"collection": "tickets", "id": "T-1",
		"data":        json.RawMessage(`{"id":"T-1","assigneeId":"R-NET1","title":"تیکت یک (ویرایش)"}`),
		"baseVersion": 0,
	}})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("denied ticket write: want 403, got %d %s", rec.Code, rec.Body.String())
	}
	// Positive control: sw1's ticket management is NOT denied, and the
	// ticket is assigned to sw1, so the write applies.
	s.state.Tickets = append(s.state.Tickets, json.RawMessage(`{"id":"T-2","assigneeId":"R-SW1","title":"تیکت دو"}`))
	rec = deptTestRecordsPost(t, s, "test-op-sw1", []map[string]any{{
		"collection": "tickets", "id": "T-2",
		"data":        json.RawMessage(`{"id":"T-2","assigneeId":"R-SW1","title":"تیکت دو (ویرایش)"}`),
		"baseVersion": 0,
	}})
	if rec.Code != 200 {
		t.Fatalf("allowed ticket write: %d %s", rec.Code, rec.Body.String())
	}
}

// تست گیت ساخت پروژه در ذخیره کامل.
// Test: the projects.create gate on whole-state POST — a grant lets a
// role-sw create a project, without one the new project is dropped.
// تست گیت ساخت پروژه در ذخیره کامل.
// Test: the projects.create gate on whole-state POST — a grant lets a
// role-sw create a project, without one the new project is dropped.
// (The project lists the caller as a member, so the visibility merge
// keeps it and only the permission gate can drop it.)
func TestProjectsCreateGrantViaWholeState(t *testing.T) {
	// sw1 has no grant: the new project must be dropped.
	s := newStoreServer(t)
	deptTestRoster(s)
	s.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-SW1","firstName":"کارشناس نرم‌افزار","lastName":"یک"}`)}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw1",
		"users":    s.state.Users,
		"projects": []json.RawMessage{json.RawMessage(`{"id":"P-NEW","name":"پروژه تازه","memberIds":["U-SW1"]}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("sw1 whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.Projects) != 0 {
		t.Fatalf("sw1 smuggled a new project through whole-state POST: %v", s.state.Projects)
	}
	// sw2 has the grant: the new project stays.
	s2 := newStoreServer(t)
	deptTestRoster(s2)
	s2.state.Users = []json.RawMessage{json.RawMessage(`{"id":"U-SW2","firstName":"کارشناس نرم‌افزار","lastName":"دو"}`)}
	rec = postJSON(t, s2, s2.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-op-sw2",
		"users":    s2.state.Users,
		"projects": []json.RawMessage{json.RawMessage(`{"id":"P-NEW","name":"پروژه تازه","memberIds":["U-SW2"]}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("sw2 whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s2.state.Projects) != 1 || recordIDOf(s2.state.Projects[0]) != "P-NEW" {
		t.Fatalf("sw2 grant did not keep the new project: %v", s2.state.Projects)
	}
}

// تست همگام‌سازی رکوردی اداره‌ها + خواندن مهمان (باگ B بخش ۷).
// Test: departments sync per-record like roles, and guests can read them
// (recordCollectionAllowed parity with GET /api/state, which already passes
// departments through to guests) but cannot write them.
func TestDepartmentsRecordSyncGuestRead(t *testing.T) {
	s := newStoreServer(t)
	deptTestRoster(s)
	s.adminTokens["test-guest"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-guest"}
	depts := []map[string]any{
		{"collection": "departments", "id": "dept-hw-net", "data": json.RawMessage(`{"id":"dept-hw-net","name":"اداره سخت‌افزار و شبکه","parentId":""}`), "baseVersion": 0},
		{"collection": "departments", "id": "dept-sw", "data": json.RawMessage(`{"id":"dept-sw","name":"اداره نرم‌افزار","parentId":""}`), "baseVersion": 0},
	}
	if rec := deptTestRecordsPost(t, s, "test-sup-token", depts); rec.Code != 200 {
		t.Fatalf("sup departments records POST: %d %s", rec.Code, rec.Body.String())
	}
	pull := func(token string) []recordSyncItem {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token="+token, nil)
		req.RemoteAddr = "127.0.0.1:1234"
		w := httptest.NewRecorder()
		s.handleRecordsGet(w, req)
		if w.Code != 200 {
			t.Fatalf("records GET (%s): %d %s", token, w.Code, w.Body.String())
		}
		var got struct {
			Records []recordSyncItem `json:"records"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		return got.Records
	}
	seen := func(recs []recordSyncItem) int {
		n := 0
		for _, r := range recs {
			if r.Collection == "departments" {
				n++
			}
		}
		return n
	}
	if n := seen(pull("test-sup-token")); n != 2 {
		t.Fatalf("sup pull: want 2 departments, got %d", n)
	}
	if n := seen(pull("test-op-sw1")); n != 2 {
		t.Fatalf("operator pull: want 2 departments, got %d", n)
	}
	if n := seen(pull("test-guest")); n != 2 {
		t.Fatalf("guest pull: want 2 departments, got %d", n)
	}
	// A guest write is refused like any other non-supervisor write.
	if rec := deptTestRecordsPost(t, s, "test-guest", depts[:1]); rec.Code != http.StatusForbidden {
		t.Fatalf("guest departments write: want 403, got %d %s", rec.Code, rec.Body.String())
	}
}
