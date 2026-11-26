package main

// v2.36 tests: mapPositions (جای گره‌های نقشه) + sysRefLists (فهرست‌های
// مرجع شناسنامه سامانه) — supervisor-only on write, like the other
// reference collections (v2.24-REFGATE / v2.34-REFGATE2):
//   - /api/records: operator write refused with 403; supervisor writes.
//   - whole-state POST: operator echo is sanitized (server wins, 200);
//     supervisor whole-state writes them.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// توکن اپراتور برای تست‌های v2.36.
// Operator token for the v2.36 tests.
func mapV236OpToken(s *server) {
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
}

// بدنه whole-state از وضعیت فعلی سرور (اکوی مشروع)، با توکن و baseVersion تازه.
// Whole-state body echoed from the server's current state.
func stateBody236(t *testing.T, s *server, token string) map[string]any {
	t.Helper()
	b, _ := json.Marshal(s.state)
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("stateBody236: %v", err)
	}
	m["token"] = token
	m["baseVersion"] = s.state.Version
	return m
}

// نوشتن mapPositions از راه /api/records فقط سرپرست.
// Test: mapPositions is supervisor-only on the /api/records path.
func TestMapPositionsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	rec := map[string]any{"collection": "mapPositions", "id": "person:U-1",
		"data":        json.RawMessage(`{"id":"person:U-1","x":100,"y":200}`),
		"baseVersion": 0}
	// راهبر نمی‌تواند بنویسد (supOnlyCollection).
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator mapPositions write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.MapPositions) != 0 {
		t.Fatalf("operator write leaked: %d mapPositions", len(s.state.MapPositions))
	}
	// سرپرست می‌نویسد: اعمال می‌شود.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor mapPositions write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.MapPositions) != 1 {
		t.Fatalf("supervisor write lost: %d mapPositions", len(s.state.MapPositions))
	}
}

// نوشتن sysRefLists از راه /api/records فقط سرپرست.
// Test: sysRefLists is supervisor-only on the /api/records path.
func TestSysRefListsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	rec := map[string]any{"collection": "sysRefLists", "id": "syscat-erp",
		"data":        json.RawMessage(`{"id":"syscat-erp","list":"category","name":"ERP"}`),
		"baseVersion": 0}
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator sysRefLists write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SysRefLists) != 0 {
		t.Fatalf("operator write leaked: %d sysRefLists", len(s.state.SysRefLists))
	}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor sysRefLists write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.SysRefLists) != 1 {
		t.Fatalf("supervisor write lost: %d sysRefLists", len(s.state.SysRefLists))
	}
}

// whole-state: اکوی راهبر سانی‌تایز می‌شود (سرور برنده است)؛ سرپرست می‌نویسد.
// Test: whole-state POST sanitizes the operator echo and writes for sup.
func TestMapPositionsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	// سید اولیه با whole-state سرپرست.
	seed := stateBody236(t, s, "test-sup-token")
	seed["mapPositions"] = []json.RawMessage{json.RawMessage(`{"id":"person:U-1","x":100,"y":200}`)}
	seed["sysRefLists"] = []json.RawMessage{json.RawMessage(`{"id":"syscat-erp","list":"category","name":"ERP"}`)}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.MapPositions) != 1 || len(s.state.SysRefLists) != 1 {
		t.Fatalf("seed lost: mapPositions=%d sysRefLists=%d", len(s.state.MapPositions), len(s.state.SysRefLists))
	}
	// اکوی راهبر با جای عوض‌شده: سانی‌تایز می‌شود، سرور برنده است (۲۰۰).
	echo := stateBody236(t, s, "test-op-token")
	echo["mapPositions"] = []json.RawMessage{json.RawMessage(`{"id":"person:U-1","x":999,"y":999}`)}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator whole-state: want 200 (sanitized), got %d %s", r.Code, r.Body.String())
	}
	if string(s.state.MapPositions[0]) != `{"id":"person:U-1","x":100,"y":200}` {
		t.Fatalf("operator whole-state rewrote mapPositions: %s", string(s.state.MapPositions[0]))
	}
	// whole-state سرپرست با جای عوض‌شده: نوشته می‌شود.
	sup := stateBody236(t, s, "test-sup-token")
	sup["mapPositions"] = []json.RawMessage{json.RawMessage(`{"id":"person:U-1","x":300,"y":400}`)}
	r = postJSON(t, s, s.handleStatePost, sup)
	if r.Code != 200 {
		t.Fatalf("supervisor whole-state: %d %s", r.Code, r.Body.String())
	}
	if string(s.state.MapPositions[0]) != `{"id":"person:U-1","x":300,"y":400}` {
		t.Fatalf("supervisor whole-state lost: %s", string(s.state.MapPositions[0]))
	}
}

// نمای بوم/ذهن هر کاربر جدا روی سرور می‌ماند؛ هر کاربر فقط رکورد خودش
// را می‌نویسد — رکورد دیگری 403 می‌خورد و whole-state راهبر نمی‌تواند
// رکوردهای دیگران را عوض کند.
// Test: topoPrefs ownership — own record only, per user, on the server.
func TestTopoPrefsSupOwnRecord(t *testing.T) {
	// v2.36-TOPOVIEW-FIX: the supervisor token has no OperatorID (like the
	// production sup token in main.go:1962), so the supervisor owns the
	// fixed record topoview:supervisor.
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	own := map[string]any{"collection": "topoPrefs", "id": "topoview:supervisor",
		"data":        json.RawMessage(`{"id":"topoview:supervisor","view":"mind"}`),
		"baseVersion": 0}
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{own}})
	if r.Code != 200 {
		t.Fatalf("sup own topoPrefs record: want 200, got %d %s", r.Code, r.Body.String())
	}
	other := map[string]any{"collection": "topoPrefs", "id": "topoview:someone-else",
		"data":        json.RawMessage(`{"id":"topoview:someone-else","view":"mind"}`),
		"baseVersion": 0}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{other}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("sup foreign topoPrefs record: want 403, got %d", r.Code)
	}
}

func TestTopoPrefsOwnership(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	own := map[string]any{"collection": "topoPrefs", "id": "topoview:R-OP1",
		"data":        json.RawMessage(`{"id":"topoview:R-OP1","view":"mind"}`),
		"baseVersion": 0}
	other := map[string]any{"collection": "topoPrefs", "id": "topoview:R-OTHER",
		"data":        json.RawMessage(`{"id":"topoview:R-OTHER","view":"mind"}`),
		"baseVersion": 0}
	// رکورد خودم: ۲۰۰.
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{own}})
	if r.Code != 200 {
		t.Fatalf("own topoPrefs write: want 200, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.TopoPrefs) != 1 {
		t.Fatalf("own write lost: %d topoPrefs", len(s.state.TopoPrefs))
	}
	// رکورد دیگری: ۴۰۳.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{other}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("other topoPrefs write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.TopoPrefs) != 1 {
		t.Fatalf("foreign write leaked: %d topoPrefs", len(s.state.TopoPrefs))
	}
	// حذف رکورد خودم هم ممنوع است.
	del := map[string]any{"collection": "topoPrefs", "id": "topoview:R-OP1",
		"data": json.RawMessage(`{}`), "deleted": true, "baseVersion": 0}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{del}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("own topoPrefs delete: want 403, got %d %s", r.Code, r.Body.String())
	}
	// whole-state راهبر با رکورد دیگری: رکورد دیگران دست‌نخورده می‌ماند.
	seed := stateBody236(t, s, "test-sup-token")
	seed["topoPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"topoview:R-OP1","view":"mind"}`),
		json.RawMessage(`{"id":"topoview:R-OTHER","view":"canvas"}`),
	}
	r = postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed topoPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	echo := stateBody236(t, s, "test-op-token")
	echo["topoPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"topoview:R-OP1","view":"canvas"}`),
		json.RawMessage(`{"id":"topoview:R-OTHER","view":"mind"}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator topoPrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	byID := map[string]string{}
	for _, raw := range s.state.TopoPrefs {
		var rec struct {
			ID   string `json:"id"`
			View string `json:"view"`
		}
		if err := json.Unmarshal(raw, &rec); err == nil {
			byID[rec.ID] = rec.View
		}
	}
	if byID["topoview:R-OP1"] != "canvas" {
		t.Fatalf("own view not updated: %v", byID)
	}
	if byID["topoview:R-OTHER"] != "canvas" {
		t.Fatalf("foreign view rewritten by operator echo: %v", byID)
	}
}

// تاگل «نقشه سامانه» (v2.36-TOPOTOGGLE): پیش‌فرض روشن؛ فقط سرپرست می‌تواند
// عوضش کند؛ مقدار در meta می‌نشیند و /api/health آن را برای همه برمی‌گرداند.
// Test: the system-map toggle defaults on, is supervisor-only, persists in
// meta, and /api/health reports it.
func TestTopoMapToggle(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)

	health := func() bool {
		req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
		req.RemoteAddr = "127.0.0.1:1234"
		w := httptest.NewRecorder()
		s.handleHealth(w, req)
		if w.Code != 200 {
			t.Fatalf("health: %d %s", w.Code, w.Body.String())
		}
		var got struct {
			TopoMapEnabled bool `json:"topoMapEnabled"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		return got.TopoMapEnabled
	}
	if !health() {
		t.Fatalf("toggle default: want true, got false")
	}
	// راهبر نمی‌تواند عوضش کند.
	r := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-op-token", "topoMapEnabled": false})
	if r.Code == http.StatusOK {
		t.Fatalf("operator toggle: want non-200, got 200")
	}
	if !health() {
		t.Fatalf("operator toggle changed the flag")
	}
	// سرپرست خاموش می‌کند؛ health هم خاموش نشان می‌دهد.
	r = postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "topoMapEnabled": false})
	if r.Code != http.StatusOK {
		t.Fatalf("supervisor toggle off: want 200, got %d %s", r.Code, r.Body.String())
	}
	if health() {
		t.Fatalf("toggle off: health still true")
	}
	// POST بدون topoMapEnabled پرچم را دست نمی‌زند (تایم‌اوت جداگانه).
	r = postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": 60})
	if r.Code != http.StatusOK {
		t.Fatalf("supervisor timeout-only POST: want 200, got %d %s", r.Code, r.Body.String())
	}
	if health() {
		t.Fatalf("timeout-only POST flipped the flag")
	}
	// سرپرست دوباره روشن می‌کند.
	r = postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "topoMapEnabled": true})
	if r.Code != http.StatusOK {
		t.Fatalf("supervisor toggle on: want 200, got %d %s", r.Code, r.Body.String())
	}
	if !health() {
		t.Fatalf("toggle on: health still false")
	}
}
