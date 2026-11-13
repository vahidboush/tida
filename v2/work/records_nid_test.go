package main

import (
	"encoding/json"
	"strings"
	"testing"
)

// TestApplyRecordToStateSkipsDuplicateNationalID (v2.11, item 4): the
// server-side uniqueness guard — a users record whose nationalId already
// belongs to a different record is skipped; same-id updates, Persian
// digits and empty nationalIds are unaffected.
func TestApplyRecordToStateSkipsDuplicateNationalID(t *testing.T) {
	s := newStoreServer(t)
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`),
	}
	idx := newRecordPosIndex()
	dup := recordSyncItem{Collection: "users", ID: "U-2", Data: json.RawMessage(`{"id":"U-2","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`)}
	if s.applyRecordToState(dup, idx) {
		t.Fatalf("duplicate nationalId must be skipped")
	}
	if len(s.state.Users) != 1 {
		t.Fatalf("users = %d, want 1", len(s.state.Users))
	}
	upd := recordSyncItem{Collection: "users", ID: "U-1", Data: json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی‌نژاد","nationalId":"1389296078"}`)}
	if !s.applyRecordToState(upd, idx) {
		t.Fatalf("same-id update must apply")
	}
	dupFA := recordSyncItem{Collection: "users", ID: "U-3", Data: json.RawMessage(`{"id":"U-3","firstName":"x","lastName":"y","nationalId":"۱۳۸۹۲۹۶۰۷۸"}`)}
	if s.applyRecordToState(dupFA, idx) {
		t.Fatalf("Persian-digit duplicate must be skipped")
	}
	empty := recordSyncItem{Collection: "users", ID: "U-4", Data: json.RawMessage(`{"id":"U-4","firstName":"x","lastName":"y"}`)}
	if !s.applyRecordToState(empty, idx) {
		t.Fatalf("empty nationalId must apply")
	}
	if len(s.state.Users) != 2 {
		t.Fatalf("users = %d, want 2 (U-1 + U-4)", len(s.state.Users))
	}
}

// TestRecordsPostDuplicateNationalIDConflict (v2.11, item 4): POST
// /api/records with a duplicate nationalId reports a conflict whose
// ServerData is the owner record, and nothing is applied.
func TestRecordsPostDuplicateNationalIDConflict(t *testing.T) {
	s := newStoreServer(t)
	seed := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-1","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`)},
	})
	if seed.Code != 200 {
		t.Fatalf("seed state: %d %s", seed.Code, seed.Body.String())
	}
	rec := postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "users", "id": "U-2",
			"data":        json.RawMessage(`{"id":"U-2","firstName":"حسین","lastName":"همدانی","nationalId":"1389296078"}`),
			"baseVersion": 0}},
	})
	if rec.Code != 200 {
		t.Fatalf("records post: %d %s", rec.Code, rec.Body.String())
	}
	var post struct {
		Applied   []string `json:"applied"`
		Conflicts []struct {
			Collection string          `json:"collection"`
			ID         string          `json:"id"`
			ServerData json.RawMessage `json:"serverData"`
		} `json:"conflicts"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &post); err != nil {
		t.Fatalf("records post decode: %v", err)
	}
	if len(post.Applied) != 0 {
		t.Fatalf("applied = %v, want []", post.Applied)
	}
	if len(post.Conflicts) != 1 || post.Conflicts[0].Collection != "users" || post.Conflicts[0].ID != "U-2" {
		t.Fatalf("conflicts = %+v, want one users:U-2", post.Conflicts)
	}
	if !strings.Contains(string(post.Conflicts[0].ServerData), "1389296078") {
		t.Fatalf("conflict ServerData must be the owner record, got %s", post.Conflicts[0].ServerData)
	}
	if len(s.state.Users) != 1 {
		t.Fatalf("users = %d, want 1", len(s.state.Users))
	}
}

// TestMergeUsersKeepServerDropsDuplicateNationalID (v2.11, item 4): a
// whole-state POST can never re-introduce a duplicate nationalId — the
// server record wins, the same-id client row still applies.
func TestMergeUsersKeepServerDropsDuplicateNationalID(t *testing.T) {
	serverRows := []json.RawMessage{json.RawMessage(`{"id":"U-1","nationalId":"1389296078","firstName":"حسین"}`)}
	clientRows := []json.RawMessage{
		json.RawMessage(`{"id":"U-1","nationalId":"1389296078","firstName":"حسین"}`),
		json.RawMessage(`{"id":"U-2","nationalId":"1389296078","firstName":"حسین"}`),
		json.RawMessage(`{"id":"U-3","nationalId":"1111111111","firstName":"علی"}`),
		json.RawMessage(`{"id":"U-4","nationalId":"1111111111","firstName":"علی"}`),
	}
	out := mergeUsersKeepServer(serverRows, clientRows)
	if len(out) != 2 {
		t.Fatalf("merged = %d rows, want 2 (U-1 + U-3)", len(out))
	}
	ids := map[string]bool{}
	for _, raw := range out {
		ids[recordIDOf(raw)] = true
	}
	if !ids["U-1"] || !ids["U-3"] {
		t.Fatalf("merged ids = %v, want U-1 + U-3", ids)
	}
}
