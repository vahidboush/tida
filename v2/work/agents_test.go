package main

// v2.6 tests: inventory-agent endpoint — computer-name matching, owner
// linking by national ID + ابلاغ, transfer warnings (no auto-transfer),
// temporary/transfer resolution, auto-resolve, motherboard-change
// detection, agent-token auth, and the supervisor/manager view data
// (rows are derived from the deliveries collection).

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// سید کاربران برای تست ایجنت اینونتری.
// Seeds users for inventory agent tests.
func agentTestSeedUsers(t *testing.T, s *server) {
	t.Helper()
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078","unit":"مالی و اقتصادی","office":"ساختمان منطقه ۲","internalPhone":"2101"}`),
		json.RawMessage(`{"id":"U-2","firstName":"سارا","lastName":"محمدی","nationalId":"2222222222","unit":"منطقه ۱","office":"ساختمان منطقه ۱","internalPhone":"2102"}`),
	}
}

// فراخوانی POST هندلر ایجنت در تست.
// Calls an agent handler with POST in a test.
func agentTestPost(t *testing.T, s *server, body any, bearer string) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/api/agents/inventory", bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	s.handleAgentsInventory(rec, req)
	return rec
}

// ساخت گزارش اینونتری تستی (هاست، سریال، کد ملی).
// Builds a test inventory report (host, serial, national ID).
func agentTestReport(hostname, serial, nid string) map[string]any {
	return map[string]any{
		"agent_version":          "0.1.0-pilot",
		"hostname":               hostname,
		"serial":                 serial,
		"collected_at":           "2026-11-12T06:00:00Z",
		"os":                     map[string]any{"caption": "Windows 11 Pro", "version": "10.0.22631"},
		"computer":               map[string]any{"manufacturer": "Vendor", "model": "Box", "totalRamGb": 16},
		"cpus":                   []any{map[string]any{"name": "i7", "cores": 8}},
		"memory":                 []any{map[string]any{"slot": "DIMM0", "capacityGb": 8}},
		"disks":                  []any{map[string]any{"model": "NVMe 512", "sizeGb": 476}},
		"baseboard":              map[string]any{"manufacturer": "Vendor", "product": "Board"},
		"bios":                   map[string]any{"manufacturer": "Vendor", "version": "1.0"},
		"gpus":                   []any{map[string]any{"name": "UHD"}},
		"network":                []any{map[string]any{"mac": "00:11:22:33:44:55"}},
		"loggedInUser":           nid,
		"loggedUserIsNationalId": len(nid) == 10,
		"ou":                     "",
	}
}

// دیکد پاسخ JSON هندلر ایجنت در تست.
// Decodes an agent handler JSON response in a test.
func agentTestDecode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("decode response: %v (%s)", err, rec.Body.String())
	}
	return d
}

// agentTestCaseItem returns the کیس item for a computer name, if any.
func agentTestCaseItem(t *testing.T, s *server, hostname string) (map[string]any, map[string]any, bool) {
	t.Helper()
	for _, raw := range s.state.Deliveries {
		var d map[string]any
		if json.Unmarshal(raw, &d) != nil {
			continue
		}
		items, _ := d["items"].([]any)
		for _, it := range items {
			m, ok := it.(map[string]any)
			if !ok || aiStr(m, "item") != "کیس" {
				continue
			}
			if agentNormHostname(aiStr(m, "computerName")) == agentNormHostname(hostname) {
				return d, m, true
			}
		}
	}
	return nil, nil, false
}

// تست گزارش ایجنت برای PC ناشناخته: رکورد discovered ساخته می‌شود.
// Test: an agent report for an unknown PC creates a discovered record.
func TestAgentsInventoryCreatesDiscovered(t *testing.T) {
	s := newStoreServer(t)
	tok := s.ensureAgentToken()
	if len(tok) != 64 {
		t.Fatalf("agent token len = %d, want 64 hex chars", len(tok))
	}
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "9999999999"), tok)
	if rec.Code != 200 {
		t.Fatalf("inventory: %d %s", rec.Code, rec.Body.String())
	}
	d := agentTestDecode(t, rec)
	if d["matched"] != "created" {
		t.Errorf("matched = %v, want created", d["matched"])
	}
	if o, _ := d["owner"].(map[string]any); o["found"] != false {
		t.Errorf("owner found for unknown national ID: %v", o)
	}
	deliv, item, ok := agentTestCaseItem(t, s, "pc0123")
	if !ok {
		t.Fatalf("no کیس item created for pc0123")
	}
	if aiStr(item, "agentStatus") != "discovered" {
		t.Errorf("agentStatus = %q, want discovered", aiStr(item, "agentStatus"))
	}
	if aiStr(item, "status") != "stock" {
		t.Errorf("status = %q, want stock (not delivered)", aiStr(item, "status"))
	}
	if aiStr(deliv, "nationalId") != "" {
		t.Errorf("discovered delivery has owner nationalId %q", aiStr(deliv, "nationalId"))
	}
	if aiStr(item, "serial") != "SN-1" {
		t.Errorf("serial = %q", aiStr(item, "serial"))
	}
	snap, _ := item["hwSnapshot"].(map[string]any)
	if snap == nil || snap["agentVersion"] != "0.1.0-pilot" {
		t.Errorf("hwSnapshot missing agentVersion: %v", snap)
	}
	if aiStr(item, "lastSeen") == "" || aiStr(item, "lastAgentReport") == "" {
		t.Errorf("lastSeen/lastAgentReport empty")
	}
}

// تست اتصال گزارش ایجنت به مالک از روی کد ملی.
// Test: an agent report links to its owner via national ID.
func TestAgentsInventoryLinksOwner(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok)
	if rec.Code != 200 {
		t.Fatalf("inventory: %d %s", rec.Code, rec.Body.String())
	}
	d := agentTestDecode(t, rec)
	o, _ := d["owner"].(map[string]any)
	if o["found"] != true || o["name"] != "حسین همدانی" {
		t.Errorf("owner = %v, want حسین همدانی found", o)
	}
	if o["unit"] != "مالی و اقتصادی" || o["office"] != "ساختمان منطقه ۲" {
		t.Errorf("owner unit/office = %v/%v (ابلاغ not applied)", o["unit"], o["office"])
	}
	deliv, item, ok := agentTestCaseItem(t, s, "pc0123")
	if !ok {
		t.Fatalf("no کیس item for pc0123")
	}
	if aiStr(item, "agentStatus") != "linked" || aiStr(item, "status") != "delivered" {
		t.Errorf("agentStatus/status = %q/%q, want linked/delivered", aiStr(item, "agentStatus"), aiStr(item, "status"))
	}
	if aiStr(deliv, "nationalId") != "1389296078" || aiStr(deliv, "unit") != "مالی و اقتصادی" || aiStr(deliv, "location") != "ساختمان منطقه ۲" {
		t.Errorf("delivery owner fields wrong: nationalId=%q unit=%q location=%q", aiStr(deliv, "nationalId"), aiStr(deliv, "unit"), aiStr(deliv, "location"))
	}
	if aiStr(item, "benNid") != "1389296078" || aiStr(item, "benFirst") != "حسین" {
		t.Errorf("item beneficiary wrong: %v", item["benNid"])
	}
	// Same owner again: no alert, still linked.
	rec2 := agentTestPost(t, s, agentTestReport("PC0123", "SN-1", "1389296078"), tok)
	if rec2.Code != 200 {
		t.Fatalf("second inventory: %d %s", rec2.Code, rec2.Body.String())
	}
	d2 := agentTestDecode(t, rec2)
	if d2["matched"] != "hostname" {
		t.Errorf("matched = %v, want hostname (case-insensitive)", d2["matched"])
	}
	if a, _ := d2["alert"].(map[string]any); a["pending"] != false {
		t.Errorf("alert pending for same owner: %v", a)
	}
	if n := aiTestAuditCount(t, s, "agents.link"); n != 1 {
		t.Errorf("agents.link audit count = %d, want 1 (second report must not re-link)", n)
	}
}

// تست کد ملی تازه: هشدار می‌رود، انتقال خودکار نه.
// Test: a new national ID warns, with no automatic transfer.
func TestAgentsNewNationalIDWarnsNoTransfer(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link owner: %d", rec.Code)
	}
	// A different national ID logs in.
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "2222222222"), tok)
	if rec.Code != 200 {
		t.Fatalf("inventory: %d %s", rec.Code, rec.Body.String())
	}
	d := agentTestDecode(t, rec)
	a, _ := d["alert"].(map[string]any)
	if a["pending"] != true {
		t.Fatalf("alert not pending: %v", a)
	}
	// The warning carries the person's full name + unit/place — not
	// just the bare national ID number.
	if a["newName"] != "سارا محمدی" {
		t.Errorf("alert newName = %v, want سارا محمدی", a["newName"])
	}
	if a["newUnit"] != "منطقه ۱" || a["newOffice"] != "ساختمان منطقه ۱" {
		t.Errorf("alert newUnit/newOffice = %v/%v", a["newUnit"], a["newOffice"])
	}
	if a["personFound"] != true {
		t.Errorf("personFound = %v", a["personFound"])
	}
	// Ownership did NOT move.
	deliv, item, ok := agentTestCaseItem(t, s, "pc0123")
	if !ok {
		t.Fatalf("no کیس item")
	}
	if aiStr(deliv, "nationalId") != "1389296078" {
		t.Errorf("owner moved without approval: nationalId=%q", aiStr(deliv, "nationalId"))
	}
	if aiStr(item, "benNid") != "1389296078" {
		t.Errorf("item beneficiary moved: %q", aiStr(item, "benNid"))
	}
	al, _ := item["transferAlert"].(map[string]any)
	if al == nil || aiStr(al, "status") != "pending" {
		t.Errorf("stored transferAlert = %v, want pending", al)
	}
	// Re-reporting with the same new user does not duplicate the alert.
	rec2 := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "2222222222"), tok)
	d2 := agentTestDecode(t, rec2)
	a2, _ := d2["alert"].(map[string]any)
	if a2["pending"] != true {
		t.Errorf("second report lost the pending alert: %v", a2)
	}
	if n := aiTestAuditCount(t, s, "agents.alert-created"); n != 1 {
		t.Errorf("agents.alert-created count = %d, want 1 (no duplicate)", n)
	}
}

// تست هشدار با کد ملی پیدا‌نشده: «شخص پیدا نشد».
// Test: an alert with an unknown national ID shows 'person not found'.
func TestAgentsAlertPersonNotFound(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link owner: %d", rec.Code)
	}
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "3333333333"), tok)
	d := agentTestDecode(t, rec)
	a, _ := d["alert"].(map[string]any)
	if a["pending"] != true || a["personFound"] != false {
		t.Fatalf("alert = %v, want pending + personFound false", a)
	}
	if a["newName"] != "" {
		t.Errorf("newName = %v for an unknown person, want empty (شخص پیدا نشد)", a["newName"])
	}
}

// فراخوانی حل هشدار ایجنت در تست.
// Calls agent alert resolve in a test.
func agentTestResolve(t *testing.T, s *server, deliveryID, hostname, action string) *httptest.ResponseRecorder {
	t.Helper()
	return postJSON(t, s, s.handleAgentsAlertResolve, map[string]any{
		"token": "test-sup-token", "deliveryId": deliveryID,
		"computerName": hostname, "action": action, "reason": "تست",
	})
}

// خواندن هشدار و مالک فعلی کیس در تست.
// Reads the alert and current case owner in a test.
func agentTestWarned(t *testing.T, s *server, tok string) (string, string) {
	t.Helper()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link owner: %d %s", rec.Code, rec.Body.String())
	}
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "2222222222"), tok); rec.Code != 200 {
		t.Fatalf("warn: %d %s", rec.Code, rec.Body.String())
	}
	deliv, _, ok := agentTestCaseItem(t, s, "pc0123")
	if !ok {
		t.Fatalf("no کیس item")
	}
	return aiStr(deliv, "id"), "pc0123"
}

// تست حل هشدار با «موقت است».
// Test: resolving an alert as 'temporary'.
func TestAgentsAlertResolveTemporary(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	delivID, hostname := agentTestWarned(t, s, tok)
	rec := agentTestResolve(t, s, delivID, hostname, "temporary")
	if rec.Code != 200 {
		t.Fatalf("resolve temporary: %d %s", rec.Code, rec.Body.String())
	}
	deliv, item, _ := agentTestCaseItem(t, s, "pc0123")
	if aiStr(deliv, "nationalId") != "1389296078" {
		t.Errorf("owner changed on temporary: %q", aiStr(deliv, "nationalId"))
	}
	al, _ := item["transferAlert"].(map[string]any)
	if aiStr(al, "status") != "temporary" {
		t.Errorf("alert status = %q, want temporary", aiStr(al, "status"))
	}
	// Same new user again: no fresh pending alert (already decided).
	rec2 := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "2222222222"), tok)
	d2 := agentTestDecode(t, rec2)
	if a, _ := d2["alert"].(map[string]any); a["pending"] != false {
		t.Errorf("temporary decision re-raised the alert: %v", a)
	}
	if n := aiTestAuditCount(t, s, "agents.alert-temporary"); n != 1 {
		t.Errorf("agents.alert-temporary audit = %d, want 1", n)
	}
}

// تست حل هشدار با «منتقل شود».
// Test: resolving an alert as 'transferred'.
func TestAgentsAlertResolveTransfer(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	delivID, hostname := agentTestWarned(t, s, tok)
	rec := agentTestResolve(t, s, delivID, hostname, "transfer")
	if rec.Code != 200 {
		t.Fatalf("resolve transfer: %d %s", rec.Code, rec.Body.String())
	}
	// The کیس item moved to the new person's delivery.
	found := 0
	for _, raw := range s.state.Deliveries {
		var d map[string]any
		_ = json.Unmarshal(raw, &d)
		items, _ := d["items"].([]any)
		for _, it := range items {
			m, ok := it.(map[string]any)
			if !ok || aiStr(m, "item") != "کیس" {
				continue
			}
			if agentNormHostname(aiStr(m, "computerName")) == "pc0123" {
				found++
				if aiStr(d, "nationalId") != "2222222222" {
					t.Errorf("item now in delivery of %q, want 2222222222", aiStr(d, "nationalId"))
				}
				if aiStr(d, "unit") != "منطقه ۱" || aiStr(d, "location") != "ساختمان منطقه ۱" {
					t.Errorf("transferred place wrong: unit=%q location=%q", aiStr(d, "unit"), aiStr(d, "location"))
				}
				if aiStr(m, "benNid") != "2222222222" || aiStr(m, "agentStatus") != "linked" {
					t.Errorf("item after transfer: benNid=%q agentStatus=%q", aiStr(m, "benNid"), aiStr(m, "agentStatus"))
				}
				al, _ := m["transferAlert"].(map[string]any)
				if aiStr(al, "status") != "transferred" {
					t.Errorf("alert status = %q, want transferred", aiStr(al, "status"))
				}
			}
		}
	}
	if found != 1 {
		t.Errorf("pc0123 items after transfer = %d, want exactly 1", found)
	}
	// The old delivery record still exists (no entity is deleted).
	stillThere := false
	for _, raw := range s.state.Deliveries {
		var d map[string]any
		_ = json.Unmarshal(raw, &d)
		if aiStr(d, "id") == delivID {
			stillThere = true
		}
	}
	if !stillThere {
		t.Errorf("old delivery record vanished (must stay, even empty)")
	}
	if n := aiTestAuditCount(t, s, "agents.transfer"); n != 1 {
		t.Errorf("agents.transfer audit = %d, want 1", n)
	}
	// Resolving again (against the PC's new delivery): no pending alert.
	newDeliv, _, _ := agentTestCaseItem(t, s, "pc0123")
	rec2 := agentTestResolve(t, s, aiStr(newDeliv, "id"), hostname, "transfer")
	if rec2.Code != 400 {
		t.Errorf("second resolve: %d, want 400 (no pending alert)", rec2.Code)
	}
}

// تست انتقال هشدار وقتی شخص پیدا نمی‌شود.
// Test: transfer resolve when the person is not found.
func TestAgentsAlertResolveTransferPersonNotFound(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link: %d", rec.Code)
	}
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "3333333333"), tok); rec.Code != 200 {
		t.Fatalf("warn: %d", rec.Code)
	}
	deliv, _, _ := agentTestCaseItem(t, s, "pc0123")
	rec := agentTestResolve(t, s, aiStr(deliv, "id"), "pc0123", "transfer")
	if rec.Code != 400 {
		t.Errorf("transfer to unknown person: %d, want 400 (راهبر links manually first)", rec.Code)
	}
}

// تست حل خودکار هشدار با بازگشت مالک قبلی.
// Test: an alert auto-resolves when the previous owner returns.
func TestAgentsAlertAutoResolve(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	agentTestWarned(t, s, tok)
	// The previous owner logs in again.
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok)
	if rec.Code != 200 {
		t.Fatalf("inventory: %d", rec.Code)
	}
	_, item, _ := agentTestCaseItem(t, s, "pc0123")
	al, _ := item["transferAlert"].(map[string]any)
	if aiStr(al, "status") != "resolved" {
		t.Errorf("alert status = %q, want resolved (owner back)", aiStr(al, "status"))
	}
	if n := aiTestAuditCount(t, s, "agents.alert-resolved"); n != 1 {
		t.Errorf("agents.alert-resolved audit = %d, want 1", n)
	}
}

// تست تعویض مادربورد: سریال تازه رویداد می‌سازد.
// Test: a board change - a new serial creates an event.
func TestAgentsBoardChange(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-OLD", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link: %d", rec.Code)
	}
	rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-NEW", "1389296078"), tok)
	d := agentTestDecode(t, rec)
	if d["boardChanged"] != true {
		t.Errorf("boardChanged = %v, want true", d["boardChanged"])
	}
	_, item, _ := agentTestCaseItem(t, s, "pc0123")
	if aiStr(item, "serial") != "SN-NEW" {
		t.Errorf("serial = %q, want SN-NEW", aiStr(item, "serial"))
	}
	hist, _ := item["serialHistory"].([]any)
	if len(hist) != 1 || hist[0] != "SN-OLD" {
		t.Errorf("serialHistory = %v, want [SN-OLD]", hist)
	}
	// Still the same asset (matched by computer name, not serial).
	if d["matched"] != "hostname" {
		t.Errorf("matched = %v, want hostname", d["matched"])
	}
	if n := aiTestAuditCount(t, s, "agents.board-change"); n != 1 {
		t.Errorf("agents.board-change audit = %d, want 1", n)
	}
}

// تست تطابق جایگزین با سریال وقتی Computer Name عوض شده.
// Test: fallback match by serial when the computer name changed.
func TestAgentsSerialFallbackMatch(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok); rec.Code != 200 {
		t.Fatalf("link: %d", rec.Code)
	}
	// Report with a non-conforming hostname but the same serial.
	rec := agentTestPost(t, s, agentTestReport("renamed-pc", "SN-1", "1389296078"), tok)
	d := agentTestDecode(t, rec)
	if d["matched"] != "serial" {
		t.Errorf("matched = %v, want serial fallback", d["matched"])
	}
	if d["hostnameOk"] != false {
		t.Errorf("hostnameOk = %v, want false", d["hostnameOk"])
	}
	// The computer name was NOT silently renamed.
	_, item, ok := agentTestCaseItem(t, s, "pc0123")
	if !ok {
		t.Fatalf("pc0123 item gone after serial fallback")
	}
	if aiStr(item, "computerName") != "pc0123" {
		t.Errorf("computerName renamed to %q", aiStr(item, "computerName"))
	}
}

// تست احراز هویت اندپوینت ایجنت (توکن Bearer).
// Test: agent endpoint auth (Bearer token).
func TestAgentsAuth(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	// Wrong token -> 401.
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), "wrong-token"); rec.Code != 401 {
		t.Errorf("wrong token: %d, want 401", rec.Code)
	}
	// No token -> 401.
	if rec := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), ""); rec.Code != 401 {
		t.Errorf("no token: %d, want 401", rec.Code)
	}
	// Missing hostname -> 400.
	if rec := agentTestPost(t, s, agentTestReport("", "SN-1", "1389296078"), tok); rec.Code != 400 {
		t.Errorf("empty hostname: %d, want 400", rec.Code)
	}
	// Bad JSON -> 400.
	req := httptest.NewRequest(http.MethodPost, "/api/agents/inventory", strings.NewReader("{not json"))
	req.RemoteAddr = "127.0.0.1:1234"
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	s.handleAgentsInventory(rec, req)
	if rec.Code != 400 {
		t.Errorf("bad json: %d, want 400", rec.Code)
	}
	// GET on the endpoint -> 405.
	req = httptest.NewRequest(http.MethodGet, "/api/agents/inventory", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec = httptest.NewRecorder()
	s.handleAgentsInventory(rec, req)
	if rec.Code != 405 {
		t.Errorf("GET: %d, want 405", rec.Code)
	}
}

// تست اندپوینت‌های توکن ایجنت (خواندن/چرخش، فقط سرپرست).
// Test: agent token endpoints (read/rotate, supervisor only).
func TestAgentsTokenEndpoints(t *testing.T) {
	s := newStoreServer(t)
	// GET without sup token -> 401.
	req := httptest.NewRequest(http.MethodGet, "/api/agents/token?token=nope", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec := httptest.NewRecorder()
	s.handleAgentsToken(rec, req)
	if rec.Code != 401 {
		t.Errorf("token GET without sup: %d, want 401", rec.Code)
	}
	// GET with sup token -> the token.
	req = httptest.NewRequest(http.MethodGet, "/api/agents/token?token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	rec = httptest.NewRecorder()
	s.handleAgentsToken(rec, req)
	if rec.Code != 200 {
		t.Fatalf("token GET: %d %s", rec.Code, rec.Body.String())
	}
	d := agentTestDecode(t, rec)
	tok1, _ := d["token"].(string)
	if len(tok1) != 64 {
		t.Fatalf("token len = %d, want 64", len(tok1))
	}
	// The token works for inventory.
	if r := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok1); r.Code != 200 {
		t.Errorf("inventory with token from endpoint: %d", r.Code)
	}
	// Regenerate: new token, old one dead.
	rec = postJSON(t, s, s.handleAgentsTokenRegenerate, map[string]any{"token": "test-sup-token"})
	if rec.Code != 200 {
		t.Fatalf("regenerate: %d %s", rec.Code, rec.Body.String())
	}
	d2 := agentTestDecode(t, rec)
	tok2, _ := d2["token"].(string)
	if tok2 == tok1 || len(tok2) != 64 {
		t.Errorf("regenerated token bad: same=%v len=%d", tok2 == tok1, len(tok2))
	}
	if r := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok1); r.Code != 401 {
		t.Errorf("old token after rotate: %d, want 401", r.Code)
	}
	if r := agentTestPost(t, s, agentTestReport("pc0123", "SN-1", "1389296078"), tok2); r.Code != 200 {
		t.Errorf("new token: %d, want 200", r.Code)
	}
	// Regenerate without sup token -> 401.
	rec = postJSON(t, s, s.handleAgentsTokenRegenerate, map[string]any{"token": "nope"})
	if rec.Code != 401 {
		t.Errorf("regenerate without sup: %d, want 401", rec.Code)
	}
}

// تست گیت پوشش در حل هشدار ایجنت.
// Test: the coverage gate in agent alert resolve.
func TestAgentsResolveCoverageGate(t *testing.T) {
	s := newStoreServer(t)
	agentTestSeedUsers(t, s)
	tok := s.ensureAgentToken()
	delivID, hostname := agentTestWarned(t, s, tok)
	// Operator outside the delivery's unit coverage -> 403.
	s.admin.Roster = []adminRosterEntry{{ID: "R-OP1", Name: "اپراتور دور", RoleID: "role-op", Scopes: []string{"منطقه ۹"}}}
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-OP1"}
	rec := postJSON(t, s, s.handleAgentsAlertResolve, map[string]any{
		"token": "test-op-token", "deliveryId": delivID, "computerName": hostname, "action": "temporary",
	})
	if rec.Code != 403 {
		t.Errorf("out-of-coverage resolve: %d, want 403", rec.Code)
	}
	// Operator inside the coverage (unit مالی و اقتصادی) -> 200.
	s.admin.Roster = []adminRosterEntry{{ID: "R-OP1", Name: "اپراتور مالی", RoleID: "role-op", Scopes: []string{"مالی و اقتصادی"}}}
	rec = postJSON(t, s, s.handleAgentsAlertResolve, map[string]any{
		"token": "test-op-token", "deliveryId": delivID, "computerName": hostname, "action": "temporary",
	})
	if rec.Code != 200 {
		t.Errorf("in-coverage resolve: %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	// Non-sup/non-op caller (bad token) -> 401.
	rec = postJSON(t, s, s.handleAgentsAlertResolve, map[string]any{
		"token": "nope", "deliveryId": delivID, "computerName": hostname, "action": "temporary",
	})
	if rec.Code != 401 {
		t.Errorf("bad token resolve: %d, want 401", rec.Code)
	}
}
