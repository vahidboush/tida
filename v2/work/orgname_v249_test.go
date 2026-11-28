package main

// v2.49 tests: orgNamePrefs (نام سازمان — هویت سازمان) — مثل mapPositions
// در v2.36: فقط-سرپرست روی نوشتن (supOnlyCollection):
//   - /api/records: راهبر ۴۰۳ می‌گیرد؛ سرپرست می‌نویسد و به‌روز می‌کند.
//   - whole-state POST: اکوی راهبر نام سرور را عوض نمی‌کند (سرور برنده
//     است)؛ whole-state سرپرست نام را می‌نویسد.

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

// نوشتن orgNamePrefs از راه /api/records فقط سرپرست.
// Test: orgNamePrefs is supervisor-only on the /api/records path.
func TestOrgNamePrefsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	rec := map[string]any{"collection": "orgNamePrefs", "id": "orgname",
		"data":        json.RawMessage(`{"id":"orgname","full":"سازمان آزمون","short":"آزمون"}`),
		"baseVersion": 0}
	// راهبر نمی‌تواند بنویسد (supOnlyCollection).
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator orgNamePrefs write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgNamePrefs) != 0 {
		t.Fatalf("operator write leaked: %d orgNamePrefs", len(s.state.OrgNamePrefs))
	}
	// سرپرست می‌نویسد: اعمال می‌شود.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor orgNamePrefs write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgNamePrefs) != 1 {
		t.Fatalf("supervisor write lost: %d orgNamePrefs", len(s.state.OrgNamePrefs))
	}
	// به‌روزرسانی همان رکورد: نام عوض می‌شود، رکورد تازه ساخته نمی‌شود.
	upd := map[string]any{"collection": "orgNamePrefs", "id": "orgname",
		"data":        json.RawMessage(`{"id":"orgname","full":"سازمان آزمون دو","short":"آزمون دو"}`),
		"baseVersion": s.state.Version}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{upd}})
	if r.Code != 200 {
		t.Fatalf("supervisor orgNamePrefs update: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgNamePrefs) != 1 {
		t.Fatalf("update duplicated record: %d orgNamePrefs", len(s.state.OrgNamePrefs))
	}
	var got struct {
		ID    string `json:"id"`
		Full  string `json:"full"`
		Short string `json:"short"`
	}
	if err := json.Unmarshal(s.state.OrgNamePrefs[0], &got); err != nil || got.Full != "سازمان آزمون دو" || got.Short != "آزمون دو" {
		t.Fatalf("update not applied: %s (err %v)", string(s.state.OrgNamePrefs[0]), err)
	}
}

// whole-state POST با orgNamePrefs: اکوی راهبر نام را عوض نمی‌کند.
// Test: orgNamePrefs survives whole-state POST; operator echo is sanitized.
func TestOrgNamePrefsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	seed := stateBody236(t, s, "test-sup-token")
	seed["orgNamePrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orgname","full":"سازمان آزمون","short":"آزمون"}`),
	}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed orgNamePrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgNamePrefs) != 1 {
		t.Fatalf("seed lost: %d orgNamePrefs", len(s.state.OrgNamePrefs))
	}
	// اکوی راهبر با نام دیگر: سرور برنده است، نام همان می‌ماند.
	echo := stateBody236(t, s, "test-op-token")
	echo["orgNamePrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orgname","full":"سازمان دست‌کاری‌شده","short":"دست‌کاری"}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator orgNamePrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	var got struct {
		Full  string `json:"full"`
		Short string `json:"short"`
	}
	if err := json.Unmarshal(s.state.OrgNamePrefs[0], &got); err != nil || got.Full != "سازمان آزمون" || got.Short != "آزمون" {
		t.Fatalf("operator echo changed the org name: %s (err %v)", string(s.state.OrgNamePrefs[0]), err)
	}
	// whole-state سرپرست با نام تازه: اعمال می‌شود.
	sup := stateBody236(t, s, "test-sup-token")
	sup["orgNamePrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orgname","full":"سازمان تازه","short":"تازه"}`),
	}
	r = postJSON(t, s, s.handleStatePost, sup)
	if r.Code != 200 {
		t.Fatalf("supervisor orgNamePrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if err := json.Unmarshal(s.state.OrgNamePrefs[0], &got); err != nil || got.Full != "سازمان تازه" || got.Short != "تازه" {
		t.Fatalf("supervisor whole-state not applied: %s (err %v)", string(s.state.OrgNamePrefs[0]), err)
	}
}
