// tasktemplates_v24_test.go — v2.4 (B2): taskTemplates record collection —
// record sync, full-state persistence, op merge (never dropped), search.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// تست همگام‌سازی رکوردی الگوهای وظیفه (v2.4).
// Test: task template record sync (v2.4).
func TestTaskTemplatesRecordSync(t *testing.T) {
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "op-01", Name: "وحید اصفهانی", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
	}
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "op-01"}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{json.RawMessage(`{"id":"U-P002","firstName":"وحید","lastName":"اصفهانی"}`)},
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	// 1. sup creates a template via record sync.
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-sup-token",
		"records": []map[string]any{{"collection": "taskTemplates", "id": "TT1",
			"data": json.RawMessage(`{"id":"TT1","name":"الگوی بازدید هفتگی","title":"بازدید هفتگی"}`), "baseVersion": 0}},
	})
	if rec.Code != 200 {
		t.Fatalf("create template: %d %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "taskTemplates:TT1") {
		t.Fatalf("create template: applied missing TT1: %s", rec.Body.String())
	}
	// 2. record pull as sup: TT1 live.
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	r := httptest.NewRecorder()
	s.handleRecordsGet(r, req)
	if r.Code != 200 {
		t.Fatalf("records get: %d %s", r.Code, r.Body.String())
	}
	var rg struct {
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &rg); err != nil {
		t.Fatalf("records get: bad json: %v", err)
	}
	live := false
	for _, it := range rg.Records {
		if it.Collection == "taskTemplates" && it.ID == "TT1" && !it.Deleted && strings.Contains(string(it.Data), "بازدید") {
			live = true
		}
	}
	if !live {
		t.Fatalf("records get: TT1 not live")
	}
	// 3. state read as sup: taskTemplates has TT1.
	st := getStateV24(t, s, "test-sup-token")
	if got := fmt.Sprint(idsOfV24(st["taskTemplates"])); got != "[TT1]" {
		t.Fatalf("sup state taskTemplates: %s, want [TT1]", got)
	}
	// 4. server-side search finds the template.
	sreq := httptest.NewRequest(http.MethodGet, "/api/search?q=بازدید&token=test-sup-token", nil)
	sreq.RemoteAddr = "127.0.0.1:1234"
	sr := httptest.NewRecorder()
	s.handleSearch(sr, sreq)
	if sr.Code != 200 {
		t.Fatalf("search: %d %s", sr.Code, sr.Body.String())
	}
	var sd struct {
		Count int `json:"count"`
	}
	if err := json.Unmarshal(sr.Body.Bytes(), &sd); err != nil {
		t.Fatalf("search: bad json: %v", err)
	}
	if sd.Count < 1 || !strings.Contains(sr.Body.String(), "taskTemplates") {
		t.Fatalf("search بازدید: count=%d, want >=1 with taskTemplates: %s", sd.Count, sr.Body.String())
	}
	// 5. full-state POST (sup) keeps the template.
	b, _ := json.Marshal(st)
	var body map[string]any
	_ = json.Unmarshal(b, &body)
	body["baseVersion"] = s.state.Version
	body["token"] = "test-sup-token"
	rec = postJSON(t, s, s.handleStatePost, body)
	if rec.Code != 200 {
		t.Fatalf("sup whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	st = getStateV24(t, s, "test-sup-token")
	if got := fmt.Sprint(idsOfV24(st["taskTemplates"])); got != "[TT1]" {
		t.Fatalf("template lost after full state save: %s", got)
	}
	// 6. op edits the template via record sync. baseVersion is the
	// record's own current version, read back from the server: the
	// whole-state POST in step 5 bumped the global version without
	// touching this record, so s.state.Version would 409.
	ttVer := 0
	req2 := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-sup-token", nil)
	req2.RemoteAddr = "127.0.0.1:1234"
	r2 := httptest.NewRecorder()
	s.handleRecordsGet(r2, req2)
	if r2.Code != 200 {
		t.Fatalf("records get for version: %d %s", r2.Code, r2.Body.String())
	}
	var rg2 struct {
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(r2.Body.Bytes(), &rg2); err != nil {
		t.Fatalf("records get for version: bad json: %v", err)
	}
	for _, it := range rg2.Records {
		if it.Collection == "taskTemplates" && it.ID == "TT1" {
			ttVer = it.Version
		}
	}
	rec = postJSON(t, s, s.handleRecordsPost, map[string]any{
		"token": "test-op-token",
		"records": []map[string]any{{"collection": "taskTemplates", "id": "TT1",
			"data": json.RawMessage(`{"id":"TT1","name":"الگوی بازدید هفتگی (به‌روز)"}`), "baseVersion": ttVer}},
	})
	if rec.Code != 200 {
		t.Fatalf("op edit template: %d %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "taskTemplates:TT1") {
		t.Fatalf("op edit template: applied missing TT1 (conflict?): %s", rec.Body.String())
	}
	// 7. op whole-state POST omitting taskTemplates: merge keeps the row.
	opSt := getStateV24(t, s, "test-op-token")
	b, _ = json.Marshal(opSt)
	_ = json.Unmarshal(b, &body)
	delete(body, "taskTemplates")
	body["baseVersion"] = s.state.Version
	body["token"] = "test-op-token"
	rec = postJSON(t, s, s.handleStatePost, body)
	if rec.Code != 200 {
		t.Fatalf("op whole-state POST: %d %s", rec.Code, rec.Body.String())
	}
	if len(s.state.TaskTemplates) != 1 || recordIDOf(s.state.TaskTemplates[0]) != "TT1" {
		t.Fatalf("template dropped by op merge: %v", s.state.TaskTemplates)
	}
	if !strings.Contains(string(s.state.TaskTemplates[0]), "به‌روز") {
		t.Fatalf("op template edit lost in merge: %s", string(s.state.TaskTemplates[0]))
	}
}
