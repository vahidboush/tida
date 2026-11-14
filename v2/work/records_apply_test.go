package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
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

// TestRecordsPostKeepsNationalID (v2.9, V27-52b/53): a filtered
// client's record save must not wipe national IDs. GET /api/records
// strips them for views without nationalID, so the operator's pulls
// apply an ID-less copy to its globals; a save carrying that copy
// used to overwrite the server's record, and every later lookup by
// nationalId then missed the real record and matched a
// migrateSeedCustodians duplicate instead (edit+save kept the tick
// on the server, but the check read the duplicate). The whole-state
// merge already re-injects them (roles.go mergeStatePostForView);
// this path did not.
func TestRecordsPostKeepsNationalID(t *testing.T) {
	s := newStoreServer(t)
	s.adminTokens["test-op-1"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", OperatorID: "R-OP1", RoleID: "role-op"}
	// Seed one user with a national ID (supervisor whole-state POST).
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// The operator's read strips the national ID (the client-side
	// starting point of the bug).
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-op-1", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	w := httptest.NewRecorder()
	s.handleRecordsGet(w, req)
	if w.Code != 200 {
		t.Fatalf("op records get: %d", w.Code)
	}
	var get struct {
		Records []struct {
			Collection string          `json:"collection"`
			ID         string          `json:"id"`
			Version    int             `json:"version"`
			Data       json.RawMessage `json:"data"`
		} `json:"records"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &get); err != nil {
		t.Fatalf("records get decode: %v", err)
	}
	bv := -1
	for _, r := range get.Records {
		if r.Collection == "users" && r.ID == "U-1" {
			bv = r.Version
			if strings.Contains(string(r.Data), "1389296078") {
				t.Fatalf("op read must strip the national ID, got %s", r.Data)
			}
		}
	}
	if bv < 0 {
		t.Fatalf("U-1 missing from op records get: %s", w.Body.String())
	}
	// The operator's client saves the ID-less copy (with a legitimate
	// edit: a non-key field changed) — the record must apply AND keep
	// the ID. v2.17-KEY-LOCK: lastName is a key field, so an operator
	// without the supervisor's grant cannot change it — the server
	// restores the stored value instead of applying the edit.
	rec2 := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-1",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی‌نژاد","internalPhone":"09120000000"}`),
			"baseVersion": bv}},
	})
	if rec2.Code != 200 {
		t.Fatalf("op records post: %d %s", rec2.Code, rec2.Body.String())
	}
	var post struct {
		Applied []string `json:"applied"`
	}
	if err := json.Unmarshal(rec2.Body.Bytes(), &post); err != nil {
		t.Fatalf("records post decode: %v", err)
	}
	if len(post.Applied) != 1 || post.Applied[0] != "users:U-1" {
		t.Fatalf("applied = %v, want [users:U-1] body %s", post.Applied, rec2.Body.String())
	}
	// The server's copy must still carry the national ID, the
	// operator's legitimate (non-key) edit must have applied, and the
	// key-field edit must have been restored by the key-lock.
	if len(s.state.Users) != 1 {
		t.Fatalf("server users = %d, want 1", len(s.state.Users))
	}
	var u struct {
		NationalID    string `json:"nationalId"`
		LastName      string `json:"lastName"`
		InternalPhone string `json:"internalPhone"`
	}
	if err := json.Unmarshal(s.state.Users[0], &u); err != nil {
		t.Fatalf("server user decode: %v", err)
	}
	if u.NationalID != "1389296078" {
		t.Fatalf("nationalId = %q, want 1389296078 (wiped by the record post)", u.NationalID)
	}
	if u.LastName != "همدانی" {
		t.Fatalf("lastName = %q, want همدانی (key-lock must restore it for an ungranted operator)", u.LastName)
	}
	if u.InternalPhone != "09120000000" {
		t.Fatalf("internalPhone = %q, want 09120000000 (legitimate non-key edit lost)", u.InternalPhone)
	}
	// Straddle case: a save chain started under the operator session
	// fires after a supervisor re-login, so it reaches here with a
	// SUPERVISOR token but the operator session's ID-less data. The
	// token alone cannot tell the two apart — the data must.
	req3 := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req3.RemoteAddr = "127.0.0.1:1234"
	w3 := httptest.NewRecorder()
	s.handleRecordsGet(w3, req3)
	if w3.Code != 200 {
		t.Fatalf("sup records get: %d", w3.Code)
	}
	var get3 struct {
		Records []struct {
			Collection string `json:"collection"`
			ID         string `json:"id"`
			Version    int    `json:"version"`
		} `json:"records"`
	}
	if err := json.Unmarshal(w3.Body.Bytes(), &get3); err != nil {
		t.Fatalf("sup records get decode: %v", err)
	}
	bv3 := -1
	for _, r := range get3.Records {
		if r.Collection == "users" && r.ID == "U-1" {
			bv3 = r.Version
		}
	}
	if bv3 < 0 {
		t.Fatalf("U-1 missing from sup records get")
	}
	rec3 := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-1",
			"data":        json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی‌اصل"}`),
			"baseVersion": bv3}},
	})
	if rec3.Code != 200 {
		t.Fatalf("sup records post: %d %s", rec3.Code, rec3.Body.String())
	}
	var u3 struct {
		NationalID string `json:"nationalId"`
		LastName   string `json:"lastName"`
	}
	if err := json.Unmarshal(s.state.Users[0], &u3); err != nil {
		t.Fatalf("server user decode after straddle: %v", err)
	}
	if u3.NationalID != "1389296078" {
		t.Fatalf("straddle: nationalId = %q, want 1389296078", u3.NationalID)
	}
	if u3.LastName != "همدانی‌اصل" {
		t.Fatalf("straddle: lastName = %q, want همدانی‌اصل", u3.LastName)
	}
}
