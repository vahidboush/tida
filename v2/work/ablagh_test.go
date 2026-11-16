package main

// v2.7 tests: ابلاغ workflow — routing by roster responsibility,
// non-software routing (VPN / تلفن داخلی / چهره، اثر انگشت و کارت ساعت),
// unassigned fallback, block action, user auto-creation, OU/Office
// auto-update + ticket reassignment to the new راهبر, confirm/cut
// applying the access tick + ابلاغ date/ref, auth rules, and the
// SIGTERM clean-shutdown helper (closeStore persistence).

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// roster تستی برای تست‌های ابلاغ (سرپرست + کارشناسان نرم‌افزار/شبکه).
// Test roster for ablagh tests (supervisor + software/network experts).
func ablaghTestRoster(s *server) {
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-SW1", Name: "عبدالله صادقی", RoleID: "role-sw", Responsibilities: []string{"a04", "a05"}},
		{ID: "R-SW2", Name: "میلاد کرمانی", RoleID: "role-sw", Responsibilities: []string{"a12", "a13"}},
		{ID: "R-NET1", Name: "نسرین هاشمی", RoleID: "role-net", Responsibilities: []string{"a08", "a09", "a10"}},
		{ID: "R-OP1", Name: "وحید اصفهانی", RoleID: "role-op", Scopes: []string{}},
		{ID: "R-OP2", Name: "مهسا شیرازی", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
	}
	s.adminTokens["test-op-sw1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-SW1", RoleID: "role-sw"}
	s.adminTokens["test-op-sw2"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-SW2", RoleID: "role-sw"}
	s.adminTokens["test-op-net1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-NET1", RoleID: "role-net"}
	s.adminTokens["test-op-op1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
}

// ساخت رکورد کاربر تستی با دسترسی‌های داده‌شده.
// Builds a test user record with the given accesses.
func ablaghTestUser(id, nid, unit, office, post string, checked []string) json.RawMessage {
	acc := []any{}
	set := map[string]bool{}
	for _, k := range checked {
		set[k] = true
	}
	for _, c := range ablaghAccessCatalog {
		acc = append(acc, map[string]any{"key": c.Key, "title": c.Title, "checked": set[c.Key], "note": "", "ablaghDate": "", "ablaghRef": ""})
	}
	b, _ := json.Marshal(map[string]any{
		"id": id, "nationalId": nid, "firstName": "حسین", "lastName": "همدانی",
		"unit": unit, "ou": "", "office": office, "post": post,
		"status": "در حال کار", "statusDate": "2026-11-12", "returnDate": "",
		"internalPhone": "2101", "accesses": acc, "note": "",
	})
	return json.RawMessage(b)
}

// سید کاربران و دسترسی‌ها برای تست ابلاغ.
// Seeds users and accesses for ablagh tests.
func ablaghTestSeed(t *testing.T, s *server) {
	t.Helper()
	ablaghTestRoster(s)
	s.state.Users = []json.RawMessage{
		ablaghTestUser("U-1", "1389296078", "مالی و اقتصادی", "ساختمان منطقه ۲", "کارشناس مالی", []string{"a04"}),
		ablaghTestUser("U-2", "2222222222", "منطقه ۱", "ساختمان منطقه ۱", "کارشناس", []string{"a04", "a05"}),
	}
}

// فراخوانی هندلر ایجاد ابلاغ در تست.
// Calls the create-ablagh handler in a test.
func ablaghTestCreate(t *testing.T, s *server, body map[string]any) *httptest.ResponseRecorder {
	t.Helper()
	if _, ok := body["token"]; !ok {
		body["token"] = "test-sup-token"
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/ablagh", bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAblaghCreate(rec, req)
	return rec
}

// دیکد پاسخ JSON هندلر در تست.
// Decodes a handler JSON response in a test.
func ablaghTestDecode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("decode response: %v (%s)", err, rec.Body.String())
	}
	return d
}

// خواندن تیکت ابلاغ ساخته‌شده در تست.
// Reads the ablagh ticket created in a test.
func ablaghTestTicket(t *testing.T, s *server, id string) map[string]any {
	t.Helper()
	for _, raw := range s.state.Tickets {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == id {
			return m
		}
	}
	t.Fatalf("ticket %s not found in state", id)
	return nil
}

// خواندن رکورد کاربر از وضعیت در تست.
// Reads a user record from state in a test.
func ablaghTestUserMap(t *testing.T, s *server, id string) map[string]any {
	t.Helper()
	for _, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == id {
			return m
		}
	}
	t.Fatalf("user %s not found in state", id)
	return nil
}

// دسترسی یک کلید در رکورد کاربر (تست).
// One access entry of a user record (test).
func ablaghTestAccess(m map[string]any, key string) map[string]any {
	arr, _ := m["accesses"].([]any)
	for _, it := range arr {
		if mm, ok := it.(map[string]any); ok && aiStr(mm, "key") == key {
			return mm
		}
	}
	return nil
}

// تست مسیریابی ابلاغ به کارشناس مسئول سامانه.
// Test: ablagh routes to the responsible expert of the system.
func TestAblaghCreateRoutesToResponsible(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	// U-1 has a04; desired {a05} => revoke a04 + grant a05.
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "1234", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول اتوماسیون",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲", "ou": "",
		"action": "update", "accesses": []string{"a05"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 2 {
		t.Fatalf("tickets = %d, want 2 (revoke a04 + grant a05)", len(tickets))
	}
	byKey := map[string]map[string]any{}
	for _, it := range tickets {
		m, _ := it.(map[string]any)
		byKey[aiStr(m, "accessKey")] = m
	}
	// a05 grant -> software expert R-SW1, cc راهبر R-OP1.
	g := byKey["a05"]
	if aiStr(g, "action") != "grant" || aiStr(g, "assigneeId") != "R-SW1" {
		t.Errorf("a05 ticket: action=%q assignee=%q, want grant/R-SW1", aiStr(g, "action"), aiStr(g, "assigneeId"))
	}
	cc, _ := g["ccIds"].([]any)
	if len(cc) != 1 || cc[0] != "R-OP1" {
		t.Errorf("a05 ccIds = %v, want [R-OP1] (راهبر copy)", cc)
	}
	// a04 revoke -> same expert, status open.
	rv := byKey["a04"]
	if aiStr(rv, "action") != "revoke" || aiStr(rv, "status") != "open" {
		t.Errorf("a04 ticket: action=%q status=%q, want revoke/open", aiStr(rv, "action"), aiStr(rv, "status"))
	}
	if aiStr(rv, "assigneeId") != "R-SW1" {
		t.Errorf("a04 assignee = %q, want R-SW1", aiStr(rv, "assigneeId"))
	}
	// Ticket carries the ابلاغ context.
	tm := ablaghTestTicket(t, s, aiStr(g, "id"))
	if aiStr(tm, "origin") != "ablagh" || aiStr(tm, "ablaghRef") != "1234" || aiStr(tm, "ablaghDate") != "۱۴۰۵/۰۸/۱۵" {
		t.Errorf("ticket ablagh fields: origin=%q ref=%q date=%q", aiStr(tm, "origin"), aiStr(tm, "ablaghRef"), aiStr(tm, "ablaghDate"))
	}
	if !strings.Contains(aiStr(tm, "desc"), "مسئول اتوماسیون") {
		t.Errorf("ticket desc lacks the new post: %q", aiStr(tm, "desc"))
	}
	// Person record: post updated, unit/office kept.
	u := ablaghTestUserMap(t, s, "U-1")
	if aiStr(u, "post") != "مسئول اتوماسیون" {
		t.Errorf("user post = %q, want مسئول اتوماسیون", aiStr(u, "post"))
	}
	// The ابلاغ record itself is stored.
	if len(s.state.Ablaghs) != 1 {
		t.Fatalf("ablaghs = %d, want 1", len(s.state.Ablaghs))
	}
	var a map[string]any
	_ = json.Unmarshal(s.state.Ablaghs[0], &a)
	if aiStr(a, "number") != "1234" || aiStr(a, "personId") != "U-1" {
		t.Errorf("ablagh record: %+v", a)
	}
	// No access tick changed yet — only the ticket confirm does that.
	if ablaghTestAccess(u, "a04")["checked"] != true {
		t.Errorf("a04 tick changed before confirm — must stay until the expert confirms")
	}
}

// تست مسیریابی دسترسی‌های غیرنرم‌افزاری (چهره، تلفن، VPN).
// Test: routing of non-software accesses (face, phone, VPN).
func TestAblaghNonSoftwareRouting(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "77", "date": "۱۴۰۵/۰۸/۱۶", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول سخت‌افزار",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲",
		"action": "update", "accesses": []string{"a04", "a08", "a09", "a10"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 3 {
		t.Fatalf("tickets = %d, want 3 (a08+a09+a10; a04 unchanged)", len(tickets))
	}
	byKey := map[string]map[string]any{}
	for _, it := range tickets {
		m, _ := it.(map[string]any)
		byKey[aiStr(m, "accessKey")] = m
	}
	// a08 VPN -> راهبر assignee + net expert cc.
	vpn := byKey["a08"]
	if aiStr(vpn, "assigneeId") != "R-OP1" {
		t.Errorf("a08 assignee = %q, want R-OP1 (راهبر)", aiStr(vpn, "assigneeId"))
	}
	cc, _ := vpn["ccIds"].([]any)
	if len(cc) != 1 || cc[0] != "R-NET1" {
		t.Errorf("a08 ccIds = %v, want [R-NET1]", cc)
	}
	// a09 تلفن داخلی -> net expert + راهبر cc.
	tel := byKey["a09"]
	if aiStr(tel, "assigneeId") != "R-NET1" {
		t.Errorf("a09 assignee = %q, want R-NET1", aiStr(tel, "assigneeId"))
	}
	cc, _ = tel["ccIds"].([]any)
	if len(cc) != 1 || cc[0] != "R-OP1" {
		t.Errorf("a09 ccIds = %v, want [R-OP1] (راهبر informed)", cc)
	}
	// a10 چهره، اثر انگشت و کارت ساعت -> net expert; the destination
	// راهبر is CC'd (same unit here, so it is R-OP1).
	face := byKey["a10"]
	if aiStr(face, "assigneeId") != "R-NET1" {
		t.Errorf("a10 assignee = %q, want R-NET1", aiStr(face, "assigneeId"))
	}
	cc, _ = face["ccIds"].([]any)
	if len(cc) != 1 || cc[0] != "R-OP1" {
		t.Errorf("a10 ccIds = %v, want [R-OP1] (v2.9: راهبر CC)", cc)
	}
}

// تست CC راهبر مقصد و تیکت اطلاع‌رسانی خروج (v2.28-AD-UPDATE-TICKET).
// Test: ablagh tickets CC the DESTINATION راهبر only — the source راهبر
// is no longer CC'd on every access ticket. Instead he gets exactly one
// departure-notice ticket (origin 'transfer-notice') when the unit moves.
// Same person → one CC; the assignee is never also CC'd. A repeated
// transfer with the same ابلاغ ref still notifies only once.
func TestAblaghCCSourceAndDest(t *testing.T) {
	// Two scoped راهبران, no catch-all: مالی و اقتصادی -> R-OPA, منطقه ۱ -> R-OPB.
	roster := []adminRosterEntry{
		{ID: "R-SW1", Name: "عبدالله صادقی", RoleID: "role-sw", Responsibilities: []string{"a04", "a05"}},
		{ID: "R-NET1", Name: "نسرین هاشمی", RoleID: "role-net", Responsibilities: []string{"a08", "a09", "a10"}},
		{ID: "R-OPA", Name: "راهبر مالی", RoleID: "role-op", Scopes: []string{"مالی و اقتصادی"}},
		{ID: "R-OPB", Name: "راهبر یک", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
	}
	ccSet := func(m map[string]any) map[string]bool {
		out := map[string]bool{}
		if cc, ok := m["ccIds"].([]any); ok {
			for _, id := range cc {
				if s, ok := id.(string); ok {
					out[s] = true
				}
			}
		}
		return out
	}
	byKey := func(d map[string]any) map[string]map[string]any {
		out := map[string]map[string]any{}
		if tickets, ok := d["tickets"].([]any); ok {
			for _, it := range tickets {
				if m, ok := it.(map[string]any); ok {
					out[aiStr(m, "accessKey")] = m
				}
			}
		}
		return out
	}
	notices := func(s *server) []map[string]any {
		out := []map[string]any{}
		for _, raw := range s.state.Tickets {
			var m map[string]any
			if json.Unmarshal(raw, &m) == nil && aiStr(m, "origin") == "transfer-notice" {
				out = append(out, m)
			}
		}
		return out
	}
	create := func(s *server, unit string, accesses []string) map[string]any {
		rec := ablaghTestCreate(t, s, map[string]any{
			"number": "99", "date": "۱۴۰۵/۰۸/۲۲", "nationalId": "1389296078",
			"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول اتوماسیون",
			"unit": unit, "office": "ساختمان منطقه ۱", "action": "update", "accesses": accesses,
		})
		if rec.Code != 200 {
			t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
		}
		return ablaghTestDecode(t, rec)
	}

	// Move مالی و اقتصادی -> منطقه ۱, grant a05: CC = destination راهبر
	// only; the source راهبر gets exactly one departure-notice ticket.
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	s.admin.Roster = roster
	d := create(s, "منطقه ۱", []string{"a05"})
	g := byKey(d)["a05"]
	if g == nil {
		t.Fatalf("a05 ticket missing")
	}
	if aiStr(g, "assigneeId") != "R-SW1" {
		t.Errorf("move a05 assignee = %q, want R-SW1", aiStr(g, "assigneeId"))
	}
	cc := ccSet(g)
	if !cc["R-OPB"] || len(cc) != 1 {
		t.Errorf("move a05 ccIds = %v, want {R-OPB (destination)} only — the source راهبر is not CC'd (v2.28)", cc)
	}
	nt := notices(s)
	if len(nt) != 1 {
		t.Fatalf("departure notices = %d, want exactly 1", len(nt))
	}
	if aiStr(nt[0], "assigneeId") != "R-OPA" {
		t.Errorf("notice assignee = %q, want R-OPA (source راهبر)", aiStr(nt[0], "assigneeId"))
	}
	if aiStr(nt[0], "desc") != "حسین همدانی از مالی و اقتصادی داره می‌ره به منطقه ۱" {
		t.Errorf("notice desc = %q, want the departure sentence", aiStr(nt[0], "desc"))
	}
	if aiStr(nt[0], "ablaghRef") != "99" || aiStr(nt[0], "requesterId") != "U-1" {
		t.Errorf("notice refs: ablaghRef=%q requesterId=%q", aiStr(nt[0], "ablaghRef"), aiStr(nt[0], "requesterId"))
	}

	// Same transfer again with the same ابلاغ ref (unit reset so it is a
	// move again): still exactly one notice — dedupe by person + ref.
	for i, raw := range s.state.Users {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil && aiStr(m, "id") == "U-1" {
			m["unit"] = "مالی و اقتصادی"
			b, _ := json.Marshal(m)
			s.state.Users[i] = b
		}
	}
	create(s, "منطقه ۱", []string{"a05"})
	if nt := notices(s); len(nt) != 1 {
		t.Errorf("departure notices after repeat = %d, want exactly 1 (dedupe by person + ablagh ref)", len(nt))
	}

	// Same unit (no move): one CC only, no notice.
	s2 := newStoreServer(t)
	ablaghTestSeed(t, s2)
	s2.admin.Roster = roster
	d2 := create(s2, "مالی و اقتصادی", []string{"a05"})
	g2 := byKey(d2)["a05"]
	if g2 == nil {
		t.Fatalf("same-unit a05 ticket missing")
	}
	cc2 := ccSet(g2)
	if !cc2["R-OPA"] || len(cc2) != 1 {
		t.Errorf("same-unit a05 ccIds = %v, want {R-OPA} only", cc2)
	}
	if nt := notices(s2); len(nt) != 0 {
		t.Errorf("same-unit departure notices = %d, want 0 (no move, no notice)", len(nt))
	}

	// Move + a08 VPN: assignee is the destination راهبر, so only the
	// network expert is CC'd; the source راهبر gets the notice instead.
	s3 := newStoreServer(t)
	ablaghTestSeed(t, s3)
	s3.admin.Roster = roster
	d3 := create(s3, "منطقه ۱", []string{"a08"})
	v := byKey(d3)["a08"]
	if v == nil {
		t.Fatalf("a08 ticket missing")
	}
	if aiStr(v, "assigneeId") != "R-OPB" {
		t.Errorf("move a08 assignee = %q, want R-OPB (destination راهبر)", aiStr(v, "assigneeId"))
	}
	cc3 := ccSet(v)
	if !cc3["R-NET1"] || cc3["R-OPB"] || len(cc3) != 1 {
		t.Errorf("move a08 ccIds = %v, want {R-NET1 (expert)} only", cc3)
	}
	nt3 := notices(s3)
	if len(nt3) != 1 || aiStr(nt3[0], "assigneeId") != "R-OPA" {
		t.Errorf("move a08 notices = %d, want 1 to R-OPA", len(nt3))
	}
}

// تست ابلاغ بدون مسئول: تیکت بدون مسئول می‌ماند (به سرپرست می‌رسد).
// Test: ablagh without a responsible expert goes unassigned (reaches the supervisor).
func TestAblaghNoResponsibleGoesUnassigned(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "78", "date": "۱۴۰۵/۰۸/۱۶", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول مارلیک",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲",
		"action": "update", "accesses": []string{"a04", "a14"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 1 {
		t.Fatalf("tickets = %d, want 1 (a14 only)", len(tickets))
	}
	m, _ := tickets[0].(map[string]any)
	// a14 (املاک) has no responsible expert -> unassigned, status new.
	if aiStr(m, "assigneeId") != "" || aiStr(m, "status") != "new" {
		t.Errorf("a14 ticket: assignee=%q status=%q, want \"\"/new (supervisor queue)", aiStr(m, "assigneeId"), aiStr(m, "status"))
	}
	tm := ablaghTestTicket(t, s, aiStr(m, "id"))
	if !strings.Contains(aiStr(tm, "desc"), "مسئول سامانه مشخص نشده") {
		t.Errorf("unassigned ticket desc lacks the supervisor note: %q", aiStr(tm, "desc"))
	}
}

// تست اقدام مسدودکردن در تیکت ابلاغ.
// Test: the block action on an ablagh ticket.
func TestAblaghBlockAction(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "79", "date": "۱۴۰۵/۰۸/۱۶", "nationalId": "2222222222",
		"firstName": "سارا", "lastName": "محمدی", "newPost": "بازنشسته",
		"unit": "منطقه ۱", "office": "ساختمان منطقه ۱",
		"action": "block",
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 2 {
		t.Fatalf("tickets = %d, want 2 (a04+a05 revoked)", len(tickets))
	}
	for _, it := range tickets {
		m, _ := it.(map[string]any)
		if aiStr(m, "action") != "block" {
			t.Errorf("ticket %s action = %q, want block", aiStr(m, "accessKey"), aiStr(m, "action"))
		}
	}
}

// تست ابلاغ برای کد ملی تازه: کاربر ساخته می‌شود.
// Test: ablagh for a new national ID creates the user.
func TestAblaghCreatesUserWhenMissing(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "80", "date": "۱۴۰۵/۰۸/۱۶", "nationalId": "3333333333",
		"firstName": "علی", "lastName": "رضایی", "newPost": "کارشناس تازه",
		"unit": "منطقه ۱", "office": "ساختمان منطقه ۱",
		"action": "update", "accesses": []string{"a05"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	if d["createdUser"] != true {
		t.Errorf("createdUser = %v, want true", d["createdUser"])
	}
	personID, _ := d["personId"].(string)
	u := ablaghTestUserMap(t, s, personID)
	if aiStr(u, "nationalId") != "3333333333" || aiStr(u, "post") != "کارشناس تازه" {
		t.Errorf("created user: %+v", u)
	}
	arr, _ := u["accesses"].([]any)
	if len(arr) != 17 {
		t.Errorf("created user accesses = %d, want 17", len(arr))
	}
}

// تست اعتبارسنجی فرم ابلاغ.
// Test: ablagh form validation.
func TestAblaghValidation(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	cases := []struct {
		name string
		body map[string]any
		want int
	}{
		{"short nationalId", map[string]any{"number": "1", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "123", "firstName": "ح", "lastName": "ه", "newPost": "x", "action": "update"}, 400},
		{"missing number", map[string]any{"date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078", "firstName": "ح", "lastName": "ه", "newPost": "x", "action": "update"}, 400},
		{"missing name", map[string]any{"number": "1", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078", "firstName": "", "lastName": "ه", "newPost": "x", "action": "update"}, 400},
		{"unknown access key", map[string]any{"number": "1", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078", "firstName": "ح", "lastName": "ه", "newPost": "x", "action": "update", "accesses": []string{"a99"}}, 400},
		{"bad action", map[string]any{"number": "1", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078", "firstName": "ح", "lastName": "ه", "newPost": "x", "action": "explode"}, 400},
		{"non-supervisor", map[string]any{"token": "test-op-sw1", "number": "1", "date": "۱۴۰۵/۰۸/۱۵", "nationalId": "1389296078", "firstName": "ح", "lastName": "ه", "newPost": "x", "action": "update"}, 401},
	}
	for _, c := range cases {
		rec := ablaghTestCreate(t, s, c.body)
		if rec.Code != c.want {
			t.Errorf("%s: status %d, want %d (%s)", c.name, rec.Code, c.want, rec.Body.String())
		}
	}
}

// ساخت تیکت ابلاغ اعطایی برای تست تأیید/قطع.
// Creates a grant ablagh ticket for confirm/cut tests.
func ablaghTestGrantTicket(t *testing.T, s *server) string {
	t.Helper()
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "90", "date": "۱۴۰۵/۰۸/۱۷", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "مسئول اتوماسیون",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲",
		"action": "update", "accesses": []string{"a04", "a05"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 1 {
		t.Fatalf("tickets = %d, want 1 (grant a05)", len(tickets))
	}
	m, _ := tickets[0].(map[string]any)
	return aiStr(m, "id")
}

// فراخوانی هندلر اقدام تیکت ابلاغ (تأیید/قطع) در تست.
// Calls the ablagh ticket action handler (confirm/cut) in a test.
func ablaghTestAction(t *testing.T, s *server, ticketID, mode, token, note string) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(map[string]any{"token": token, "note": note})
	req := httptest.NewRequest(http.MethodPost, "/api/ablagh/tickets/"+ticketID+"/"+mode, bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAblaghTicketAction(rec, req)
	return rec
}

// v2.19-ABLGH-GATE: POST /api/ablagh needs the supervisor, or an
// operator whose roster entry carries the supervisor-granted allowAblagh.
func TestAblaghCreateAblaghGate(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	body := map[string]any{
		"number": "۹۰۲۰", "date": "۱۴۰۵/۰۸/۱۷", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "post-6",
		"newPostName": "کارشناس فناوری اطلاعات", "unit": "مالی و اقتصادی",
		"office": "ساختمان منطقه ۲", "ou": "مالی و اقتصادی",
		"action": "update", "accesses": []string{"a04"},
	}
	mk := func(token string) *httptest.ResponseRecorder {
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/api/ablagh", bytes.NewReader(b))
		req.Header.Set("X-KB-Token", token)
		req.RemoteAddr = "127.0.0.1:1234"
		rec := httptest.NewRecorder()
		s.handleAblaghCreate(rec, req)
		return rec
	}
	// Operator without the grant: refused.
	if rec := mk("test-op-sw1"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("ungranted operator: status %d, want 401 (%s)", rec.Code, rec.Body.String())
	}
	// Supervisor grants it on the roster entry: accepted.
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = true
		}
	}
	if rec := mk("test-op-sw1"); rec.Code != http.StatusOK {
		t.Fatalf("granted operator: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	// Grant revoked: refused again.
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = false
		}
	}
	if rec := mk("test-op-sw1"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked operator: status %d, want 401 (%s)", rec.Code, rec.Body.String())
	}
	// The view carries the grant too (AI ablagh.create gate).
	v := s.requestView("test-op-sw1", "127.0.0.1")
	if v.allowAblagh {
		t.Fatalf("requestView: allowAblagh true before grant")
	}
	for i := range s.admin.Roster {
		if s.admin.Roster[i].ID == "R-SW1" {
			s.admin.Roster[i].AllowAblagh = true
		}
	}
	if v := s.requestView("test-op-sw1", "127.0.0.1"); !v.allowAblagh {
		t.Fatalf("requestView: allowAblagh false after grant")
	}
}

// تست تأیید ابلاغ: تیک دوم زده می‌شود.
// Test: confirming an ablagh applies the second tick.
func TestAblaghConfirmAppliesTick(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	rec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "در اتوماسیون فعال شد")
	if rec.Code != 200 {
		t.Fatalf("confirm: %d %s", rec.Code, rec.Body.String())
	}
	u := ablaghTestUserMap(t, s, "U-1")
	acc := ablaghTestAccess(u, "a05")
	if acc == nil {
		t.Fatalf("a05 access row missing")
	}
	if acc["checked"] != true {
		t.Errorf("a05 checked = %v, want true after confirm", acc["checked"])
	}
	if aiStr(acc, "note") != "در اتوماسیون فعال شد" {
		t.Errorf("a05 note = %q, want the expert note", aiStr(acc, "note"))
	}
	if aiStr(acc, "ablaghDate") != "۱۴۰۵/۰۸/۱۷" || aiStr(acc, "ablaghRef") != "90" {
		t.Errorf("a05 ablagh stamp: date=%q ref=%q, want ۱۴۰۵/۰۸/۱۷ / 90", aiStr(acc, "ablaghDate"), aiStr(acc, "ablaghRef"))
	}
	tm := ablaghTestTicket(t, s, tid)
	if aiStr(tm, "status") != "resolved" {
		t.Errorf("ticket status = %q, want resolved", aiStr(tm, "status"))
	}
	if aiStr(tm, "resolvedAt") == "" {
		t.Errorf("ticket resolvedAt empty after confirm")
	}
	// Confirming again must fail (already resolved).
	rec2 := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "")
	if rec2.Code != 400 {
		t.Errorf("second confirm: status %d, want 400", rec2.Code)
	}
}

// تست تأیید ابلاغ بدون توضیح (v27-29: توضیح اختیاری است).
// Test: confirming an ablagh without a note (v27-29: the note is optional).
func TestAblaghConfirmNoteOptional(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	rec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw1", "")
	if rec.Code != 200 {
		t.Fatalf("confirm without note: %d %s", rec.Code, rec.Body.String())
	}
	u := ablaghTestUserMap(t, s, "U-1")
	if ablaghTestAccess(u, "a05")["checked"] != true {
		t.Errorf("a05 not checked after note-less confirm")
	}
}

// تست قطع دسترسی: تیک برداشته می‌شود.
// Test: cutting access removes the tick.
func TestAblaghCutForcesOff(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	// The expert decides to cut instead of granting.
	rec := ablaghTestAction(t, s, tid, "cut", "test-op-sw1", "سامانه فعلاً قطع است")
	if rec.Code != 200 {
		t.Fatalf("cut: %d %s", rec.Code, rec.Body.String())
	}
	u := ablaghTestUserMap(t, s, "U-1")
	acc := ablaghTestAccess(u, "a05")
	if acc["checked"] != false {
		t.Errorf("a05 checked = %v, want false after cut", acc["checked"])
	}
	tm := ablaghTestTicket(t, s, tid)
	if aiStr(tm, "status") != "resolved" || !strings.Contains(aiStr(tm, "solution"), "قطع") {
		t.Errorf("ticket after cut: status=%q solution=%q", aiStr(tm, "status"), aiStr(tm, "solution"))
	}
}

// تست تأیید ابلاغ توسط دیگری ممنوع است.
// Test: confirming an ablagh by someone else is forbidden.
func TestAblaghConfirmForbiddenForOthers(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	tid := ablaghTestGrantTicket(t, s)
	// Another software expert (not the assignee) may not confirm.
	rec := ablaghTestAction(t, s, tid, "confirm", "test-op-sw2", "")
	if rec.Code != 403 {
		t.Errorf("other expert confirm: status %d, want 403", rec.Code)
	}
	// A supervisor may confirm on the expert's behalf.
	rec = ablaghTestAction(t, s, tid, "confirm", "test-sup-token", "")
	if rec.Code != 200 {
		t.Errorf("supervisor confirm: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
}

// تست انتساب مجدد تیکت‌ها به راهبر تازه بعد از ابلاغ.
// Test: tickets are reassigned to the new rahbar after an ablagh.
func TestAblaghReassignsToNewRahbar(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	// An open ticket of U-2 (منطقه ۱) assigned to R-OP2 (منطقه ۱ راهبر).
	now := time.Now().Format(time.RFC3339)
	old := map[string]any{
		"id": "T-OLD", "code": "T-1405-0009", "title": "پرینتر خراب است", "desc": "x",
		"type": "incident", "categoryId": "tc-hw", "priority": "medium", "status": "open",
		"requesterId": "U-2", "assetRef": nil, "accessKey": "", "serverId": "",
		"assigneeId": "R-OP2", "createdAt": now, "updatedAt": now,
		"messages": []any{}, "history": []any{},
	}
	s.state.Tickets = append(s.state.Tickets, ablaghMarshal(old))
	// ابلاغ moves U-2 to مالی و اقتصادی (R-OP1 covers everywhere).
	rec := ablaghTestCreate(t, s, map[string]any{
		"number": "91", "date": "۱۴۰۵/۰۸/۱۷", "nationalId": "2222222222",
		"firstName": "سارا", "lastName": "محمدی", "newPost": "کارشناس مالی",
		"unit": "مالی و اقتصادی", "office": "ساختمان منطقه ۲",
		"action": "update", "accesses": []string{"a04", "a05"},
	})
	if rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
	}
	d := ablaghTestDecode(t, rec)
	if d["reassigned"] != float64(1) {
		t.Errorf("reassigned = %v, want 1", d["reassigned"])
	}
	tm := ablaghTestTicket(t, s, "T-OLD")
	if aiStr(tm, "assigneeId") != "R-OP1" {
		t.Errorf("old ticket assignee = %q, want R-OP1 (new راهبر)", aiStr(tm, "assigneeId"))
	}
	u := ablaghTestUserMap(t, s, "U-2")
	if aiStr(u, "unit") != "مالی و اقتصادی" || aiStr(u, "office") != "ساختمان منطقه ۲" {
		t.Errorf("user unit/office = %q/%q after ابلاغ", aiStr(u, "unit"), aiStr(u, "office"))
	}
}

// تست خاموشی تمیز: بستن فروشگاه داده را ماندگار می‌کند.
// Test: clean shutdown - closing the store persists data.
func TestCloseStorePersists(t *testing.T) {
	s := newStoreServer(t)
	// One record + persist, then a clean close, then reopen and verify.
	s.state.Tickets = append(s.state.Tickets, json.RawMessage(`{"id":"T-CLOSE","code":"T-1405-0099","title":"تست خاموشی تمیز","status":"open"}`))
	s.state.Version++
	if err := s.persistStateLocked(); err != nil {
		t.Fatalf("persist: %v", err)
	}
	s.closeStore()
	if s.db != nil {
		t.Fatalf("db still open after closeStore")
	}
	// Reopen the same directory and load: the record must survive.
	s2 := &server{dir: s.dir, dataPath: s.dataPath, dbPath: s.dbPath, backupDir: s.backupDir,
		adminPath: s.adminPath, adminTokens: map[string]adminToken{}, adminFails: map[string]adminFail{}}
	if err := s2.openStore(); err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer s2.closeStore()
	any, err := s2.loadFromStore()
	if err != nil {
		t.Fatalf("loadFromStore: %v", err)
	}
	if !any {
		t.Fatalf("store empty after clean close + reopen")
	}
	found := false
	for _, raw := range s2.state.Tickets {
		if recordIDOf(raw) == "T-CLOSE" {
			found = true
		}
	}
	if !found {
		t.Errorf("T-CLOSE missing after closeStore + reopen (WAL not checkpointed?)")
	}
}

// TestAblaghAuthViaHeader — regression: the browser client sends the
// session token in the X-KB-Token header, not in the JSON body. Both
// handleAblaghCreate and handleAblaghTicketAction once read only the
// body field, so the real UI form and confirm/cut buttons got 401
// while the Go tests (body token) stayed green. (12 Nov 2026, v27 E2E)
func TestAblaghAuthViaHeader(t *testing.T) {
	s := newStoreServer(t)
	ablaghTestSeed(t, s)
	body := map[string]any{
		"number": "۹۰۰۱", "date": "۱۴۰۵/۰۸/۱۷", "nationalId": "1389296078",
		"firstName": "حسین", "lastName": "همدانی", "newPost": "post-6",
		"newPostName": "کارشناس فناوری اطلاعات", "unit": "مالی و اقتصادی",
		"office": "ساختمان منطقه ۲", "ou": "مالی و اقتصادی",
		"action": "update", "accesses": []string{"a04", "a05"},
	}
	b, _ := json.Marshal(body)
	// Header-only token (how the browser client sends it): must work.
	req := httptest.NewRequest(http.MethodPost, "/api/ablagh", bytes.NewReader(b))
	req.Header.Set("X-KB-Token", "test-sup-token")
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAblaghCreate(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("header token create: status %d body %s", rec.Code, rec.Body.String())
	}
	// No token at all: must fail.
	req2 := httptest.NewRequest(http.MethodPost, "/api/ablagh", bytes.NewReader(b))
	req2.RemoteAddr = "127.0.0.1:1234"
	rec2 := httptest.NewRecorder()
	s.handleAblaghCreate(rec2, req2)
	if rec2.Code != http.StatusUnauthorized {
		t.Fatalf("no token create: status %d, want 401", rec2.Code)
	}
	// Confirm via header-only operator token (the assignee, R-SW1).
	d := ablaghTestDecode(t, rec)
	tickets, _ := d["tickets"].([]any)
	if len(tickets) != 1 {
		t.Fatalf("tickets %v", d["tickets"])
	}
	tm, _ := tickets[0].(map[string]any)
	tid := aiStr(tm, "id")
	if tid == "" {
		t.Fatalf("ticket without id: %v", tm)
	}
	creq := httptest.NewRequest(http.MethodPost, "/api/ablagh/tickets/"+tid+"/confirm", bytes.NewReader([]byte(`{"note":""}`)))
	creq.Header.Set("X-KB-Token", "test-op-sw1")
	creq.RemoteAddr = "127.0.0.1:1234"
	crec := httptest.NewRecorder()
	s.handleAblaghTicketAction(crec, creq)
	if crec.Code != http.StatusOK {
		t.Fatalf("header token confirm: status %d body %s", crec.Code, crec.Body.String())
	}
}
