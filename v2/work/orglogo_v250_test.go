package main

// v2.50 tests: orgLogoPrefs (لوگوی سازمان — هویت سازمان) — مثل orgNamePrefs
// در v2.49: فقط-سرپرست روی نوشتن (supOnlyCollection):
//   - /api/records: راهبر ۴۰۳ می‌گیرد؛ سرپرست می‌نویسد و به‌روز می‌کند.
//   - whole-state POST: اکوی راهبر لوگوی سرور را عوض نمی‌کند (سرور برنده
//     است)؛ whole-state سرپرست لوگو را می‌نویسد.

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

const testLogoDataURL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

// نوشتن orgLogoPrefs از راه /api/records فقط سرپرست.
// Test: orgLogoPrefs is supervisor-only on the /api/records path.
func TestOrgLogoPrefsSupOnlyRecords(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	mapV236OpToken(s)
	rec := map[string]any{"collection": "orgLogoPrefs", "id": "orglogo",
		"data":        json.RawMessage(`{"id":"orglogo","data":"` + testLogoDataURL + `"}`),
		"baseVersion": 0}
	// راهبر نمی‌تواند بنویسد (supOnlyCollection).
	r := postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-op-token", "records": []map[string]any{rec}})
	if r.Code != http.StatusForbidden {
		t.Fatalf("operator orgLogoPrefs write: want 403, got %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgLogoPrefs) != 0 {
		t.Fatalf("operator write leaked: %d orgLogoPrefs", len(s.state.OrgLogoPrefs))
	}
	// سرپرست می‌نویسد: اعمال می‌شود.
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{rec}})
	if r.Code != 200 {
		t.Fatalf("supervisor orgLogoPrefs write: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgLogoPrefs) != 1 {
		t.Fatalf("supervisor write lost: %d orgLogoPrefs", len(s.state.OrgLogoPrefs))
	}
	// به‌روزرسانی همان رکورد: لوگو عوض می‌شود، رکورد تازه ساخته نمی‌شود.
	upd := map[string]any{"collection": "orgLogoPrefs", "id": "orglogo",
		"data":        json.RawMessage(`{"id":"orglogo","data":"data:image/png;base64,AAAA"}`),
		"baseVersion": s.state.Version}
	r = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": []map[string]any{upd}})
	if r.Code != 200 {
		t.Fatalf("supervisor orgLogoPrefs update: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgLogoPrefs) != 1 {
		t.Fatalf("update duplicated record: %d orgLogoPrefs", len(s.state.OrgLogoPrefs))
	}
	var got struct {
		ID   string `json:"id"`
		Data string `json:"data"`
	}
	if err := json.Unmarshal(s.state.OrgLogoPrefs[0], &got); err != nil || got.Data != "data:image/png;base64,AAAA" {
		t.Fatalf("update not applied: %s (err %v)", string(s.state.OrgLogoPrefs[0]), err)
	}
}

// whole-state POST با orgLogoPrefs: اکوی راهبر لوگو را عوض نمی‌کند.
// Test: orgLogoPrefs survives whole-state POST; operator echo is sanitized.
func TestOrgLogoPrefsWholeState(t *testing.T) {
	s := newStoreServer(t)
	mapV236OpToken(s)
	seed := stateBody236(t, s, "test-sup-token")
	seed["orgLogoPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orglogo","data":"` + testLogoDataURL + `"}`),
	}
	r := postJSON(t, s, s.handleStatePost, seed)
	if r.Code != 200 {
		t.Fatalf("seed orgLogoPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if len(s.state.OrgLogoPrefs) != 1 {
		t.Fatalf("seed lost: %d orgLogoPrefs", len(s.state.OrgLogoPrefs))
	}
	// اکوی راهبر با لوگوی دیگر: سرور برنده است، لوگو همان می‌ماند.
	echo := stateBody236(t, s, "test-op-token")
	echo["orgLogoPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orglogo","data":"data:image/png;base64,BBBB"}`),
	}
	r = postJSON(t, s, s.handleStatePost, echo)
	if r.Code != 200 {
		t.Fatalf("operator orgLogoPrefs whole-state: want 200, got %d %s", r.Code, r.Body.String())
	}
	var got struct {
		Data string `json:"data"`
	}
	if err := json.Unmarshal(s.state.OrgLogoPrefs[0], &got); err != nil || got.Data != testLogoDataURL {
		t.Fatalf("operator echo changed the org logo: %s (err %v)", string(s.state.OrgLogoPrefs[0]), err)
	}
	// whole-state سرپرست با لوگوی تازه: اعمال می‌شود.
	sup := stateBody236(t, s, "test-sup-token")
	sup["orgLogoPrefs"] = []json.RawMessage{
		json.RawMessage(`{"id":"orglogo","data":"data:image/png;base64,CCCC"}`),
	}
	r = postJSON(t, s, s.handleStatePost, sup)
	if r.Code != 200 {
		t.Fatalf("supervisor orgLogoPrefs whole-state: %d %s", r.Code, r.Body.String())
	}
	if err := json.Unmarshal(s.state.OrgLogoPrefs[0], &got); err != nil || got.Data != "data:image/png;base64,CCCC" {
		t.Fatalf("supervisor whole-state not applied: %s (err %v)", string(s.state.OrgLogoPrefs[0]), err)
	}
}
