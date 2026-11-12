package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

// TestRecordsBatchApplyIndex (v2.4.4): POST /api/records applies a mixed
// batch (50 updates + 5 deletes + 10 creates + a delete-then-recreate +
// a create-then-update, all in ONE batch) against a 200-user state
// through the per-request position index, with exactly the same result
// as the old whole-slice rebuild: updated records keep their positions,
// deletes shift the tail, new records append in order, and nothing else
// changes. The result is then reloaded from the SQLite DB alone and
// compared record by record (the persist cache must not lose a row).
func TestRecordsBatchApplyIndex(t *testing.T) {
	s := newStoreServer(t)
	users := make([]json.RawMessage, 0, 200)
	for i := 0; i < 200; i++ {
		users = append(users, json.RawMessage(fmt.Sprintf(`{"id":"U-%03d","firstName":"نام","lastName":"قدیمی %03d"}`, i, i)))
	}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token", "users": users,
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// Current record versions (the realistic client flow).
	ver := map[string]int{}
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleRecordsGet(w, req)
	if w.Code != 200 {
		t.Fatalf("records get: %d", w.Code)
	}
	var get struct {
		Records []struct {
			Collection string `json:"collection"`
			ID         string `json:"id"`
			Version    int    `json:"version"`
		} `json:"records"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &get); err != nil {
		t.Fatalf("records get decode: %v", err)
	}
	for _, r := range get.Records {
		ver[r.Collection+"\x00"+r.ID] = r.Version
	}
	bv := func(coll, id string) int { return ver[coll+"\x00"+id] }

	items := []map[string]any{}
	for i := 0; i < 50; i++ {
		id := fmt.Sprintf("U-%03d", i)
		items = append(items, map[string]any{"collection": "users", "id": id,
			"data":        json.RawMessage(fmt.Sprintf(`{"id":"%s","firstName":"نام","lastName":"تازه %03d"}`, id, i)),
			"baseVersion": bv("users", id)})
	}
	for i := 100; i < 105; i++ {
		id := fmt.Sprintf("U-%03d", i)
		items = append(items, map[string]any{"collection": "users", "id": id,
			"deleted": true, "baseVersion": bv("users", id)})
	}
	for i := 200; i < 210; i++ {
		id := fmt.Sprintf("U-%03d", i)
		items = append(items, map[string]any{"collection": "users", "id": id,
			"data":        json.RawMessage(fmt.Sprintf(`{"id":"%s","firstName":"نام","lastName":"تازه‌وارد %03d"}`, id, i)),
			"baseVersion": 0})
	}
	// Delete-then-recreate of U-150 in one batch: both carry the
	// pre-batch version (recVer is only bumped after the whole batch).
	items = append(items,
		map[string]any{"collection": "users", "id": "U-150", "deleted": true, "baseVersion": bv("users", "U-150")},
		map[string]any{"collection": "users", "id": "U-150",
			"data":        json.RawMessage(`{"id":"U-150","firstName":"نام","lastName":"بازگشته"}`),
			"baseVersion": bv("users", "U-150")},
		map[string]any{"collection": "users", "id": "U-300",
			"data":        json.RawMessage(`{"id":"U-300","firstName":"نام","lastName":"اول"}`),
			"baseVersion": 0},
		map[string]any{"collection": "users", "id": "U-300",
			"data":        json.RawMessage(`{"id":"U-300","firstName":"نام","lastName":"دوم"}`),
			"baseVersion": 0},
	)
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-sup-token", "records": items})
	if rec.Code != 200 {
		t.Fatalf("batch post: %d %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		OK        bool  `json:"ok"`
		Conflicts []any `json:"conflicts"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("batch response decode: %v", err)
	}
	if !resp.OK {
		t.Fatalf("batch not ok: %s", rec.Body.String())
	}
	if len(resp.Conflicts) != 0 {
		t.Fatalf("batch conflicts: %v", resp.Conflicts)
	}
	// 200 - 5 (deletes) - 1 (U-150 deleted) + 1 (U-150 back) + 10 + 1 (U-300) = 206.
	if len(s.state.Users) != 206 {
		t.Fatalf("user count: %d, want 206", len(s.state.Users))
	}
	byID := map[string]string{}
	order := []string{}
	for _, raw := range s.state.Users {
		id := recordIDOf(raw)
		order = append(order, id)
		byID[id] = string(raw)
	}
	for i := 0; i < 50; i++ {
		id := fmt.Sprintf("U-%03d", i)
		if order[i] != id {
			t.Fatalf("order[%d] = %s, want %s (update moved)", i, order[i], id)
		}
		if !strings.Contains(byID[id], fmt.Sprintf("تازه %03d", i)) {
			t.Fatalf("%s not updated: %s", id, byID[id])
		}
	}
	for i := 100; i < 105; i++ {
		if _, ok := byID[fmt.Sprintf("U-%03d", i)]; ok {
			t.Fatalf("U-%03d not deleted", i)
		}
	}
	if order[100] != "U-105" {
		t.Fatalf("order[100] = %s, want U-105 (delete did not shift)", order[100])
	}
	if !strings.Contains(byID["U-150"], "بازگشته") {
		t.Fatalf("U-150 not re-created: %s", byID["U-150"])
	}
	if !strings.Contains(byID["U-300"], "دوم") {
		t.Fatalf("U-300 not updated in batch: %s", byID["U-300"])
	}
	if order[203] != "U-209" || order[204] != "U-150" || order[205] != "U-300" {
		t.Fatalf("tail order wrong: ... %v", order[200:])
	}
	for _, i := range []int{50, 99, 106, 149, 199} {
		id := fmt.Sprintf("U-%03d", i)
		if !strings.Contains(byID[id], fmt.Sprintf("قدیمی %03d", i)) {
			t.Fatalf("%s changed unexpectedly: %s", id, byID[id])
		}
	}
	// Reload from the SQLite DB alone: the same SET of records with the
	// same data. (Order is NOT asserted: a record deleted and re-created
	// in one batch keeps its original DB rowid, so after a reload it
	// sits at its old position instead of the end — pre-existing
	// behavior, cosmetic only: the sync protocol is id-keyed and
	// GET /api/records sorts by (version, collection, id). No data
	// may differ, and no record may be lost or duplicated.)
	s2 := &server{
		state: emptyState(), dir: s.dir,
		dataPath:    filepath.Join(s.dir, "kb-data.json"),
		dbPath:      filepath.Join(s.dir, "kb-data.db"),
		backupDir:   filepath.Join(s.dir, "backups"),
		adminPath:   filepath.Join(s.dir, "admin.json"),
		adminTokens: map[string]adminToken{}, adminFails: map[string]adminFail{},
	}
	s2.load()
	if len(s2.state.Users) != len(s.state.Users) {
		t.Fatalf("reload user count: %d, want %d", len(s2.state.Users), len(s.state.Users))
	}
	reloaded := map[string]string{}
	for _, raw := range s2.state.Users {
		id := recordIDOf(raw)
		if _, dup := reloaded[id]; dup {
			t.Fatalf("reload duplicated user %s", id)
		}
		reloaded[id] = string(raw)
	}
	for id, want := range byID {
		if got, ok := reloaded[id]; !ok {
			t.Fatalf("reload lost user %s", id)
		} else if got != want {
			t.Fatalf("reload user %s differs: %s vs %s", id, got, want)
		}
	}
}
