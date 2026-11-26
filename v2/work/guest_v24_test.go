// guest_v24_test.go — v2.4 (B7): role-guest restrictions, server-side.
// A guest sees only the projects they belong to (or have a task in),
// only their own tasks, task templates, users (no national IDs) and
// roles — and may only update a task assigned to them.
package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
	"time"
)

// ساخت سرور تستی با کاربر مهمان (v2.4).
// Builds a test server with a guest user (v2.4).
func seedGuestServerV24(t *testing.T) *server {
	t.Helper()
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-G01", Name: "مهمان تست", RoleID: "role-guest"},
		{ID: "op-01", Name: "وحید اصفهانی", RoleID: "role-op", Scopes: []string{"منطقه ۱"}},
	}
	s.adminTokens["test-guest-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-guest", OperatorID: "R-G01"}
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "op-01"}
	rec := postJSON(t, s, s.handleStatePost, map[string]any{
		"baseVersion": 0, "token": "test-sup-token",
		"users": []json.RawMessage{
			json.RawMessage(`{"id":"U-G01","firstName":"مهمان","lastName":"تست"}`),
			json.RawMessage(`{"id":"U-O01","firstName":"همکار","lastName":"دیگر","nationalId":"0012345678"}`),
		},
		"roles": []json.RawMessage{
			json.RawMessage(`{"id":"role-guest","name":"مهمان"}`),
			json.RawMessage(`{"id":"role-op","name":"راهبر"}`),
		},
		"projects": []json.RawMessage{
			json.RawMessage(`{"id":"P1","name":"پروژه مهمان","units":["فناوری اطلاعات و ارتباطات"],"memberIds":["U-G01"]}`),
			json.RawMessage(`{"id":"P2","name":"پروژه دیگران","units":["مالی و اقتصادی"],"memberIds":["U-O01"]}`),
		},
		"tasks": []json.RawMessage{
			json.RawMessage(`{"id":"T1","title":"وظیفه مهمان","projectId":"P1","assigneeId":"U-G01","status":"todo"}`),
			json.RawMessage(`{"id":"T2","title":"وظیفه دیگری در پروژه مهمان","projectId":"P1","assigneeId":"U-O01","status":"todo"}`),
			json.RawMessage(`{"id":"T3","title":"وظیفه دیگری در پروژه دیگران","projectId":"P2","assigneeId":"U-O01","status":"todo"}`),
		},
		"taskTemplates": []json.RawMessage{
			json.RawMessage(`{"id":"TT1","name":"الگوی بازدید"}`),
		},
		"entries":          []json.RawMessage{json.RawMessage(`{"id":"E1","problem":"مشکل تست"}`)},
		"lessons":          []json.RawMessage{json.RawMessage(`{"id":"L1","title":"درس تست"}`)},
		"deliveries":       []json.RawMessage{json.RawMessage(`{"id":"D1","firstName":"همکار","lastName":"دیگر"}`)},
		"tickets":          []json.RawMessage{json.RawMessage(`{"id":"TK1","code":"T-1405-0001","title":"تیکت تست","assigneeId":"op-01"}`)},
		"servers":          []json.RawMessage{json.RawMessage(`{"id":"SV1","name":"سرور تست","kind":"server"}`)},
		"netEquip":         []json.RawMessage{json.RawMessage(`{"id":"NE1","name":"سوییچ تست","type":"سوییچ"}`)},
		"posts":            []json.RawMessage{json.RawMessage(`{"id":"PO1","name":"پست تست"}`)},
		"ticketCategories": []json.RawMessage{json.RawMessage(`{"id":"C1","name":"سخت‌افزار"}`)},
		"accessTypes":      []json.RawMessage{json.RawMessage(`{"key":"a01","title":"یوزر شبکه (AD)"}`)},
		"userStatuses":     []json.RawMessage{json.RawMessage(`"فعال"`)},
		"cannedReplies":    []json.RawMessage{json.RawMessage(`{"id":"CR1","title":"پاسخ آماده"}`)},
		"loginLog":         []json.RawMessage{json.RawMessage(`{"ts":"2026-11-10T07:00:00Z","username":"supervisor","roleName":"سرپرست"}`)},
		"accessReviews":    []json.RawMessage{json.RawMessage(`{"id":"AR1","userId":"U-O01","status":"pending"}`)},
		"trash":            []json.RawMessage{json.RawMessage(`{"id":"TR1","kind":"delivery","name":"تحویل تست"}`)},
		"stats":            json.RawMessage(`{"users":2}`),
		"bookOverrides":    json.RawMessage(`{"secret":"guest-must-not-see"}`),
	})
	if rec.Code != 200 {
		t.Fatalf("seed state: %d %s", rec.Code, rec.Body.String())
	}
	return s
}

// خواندن وضعیت از سرور تستی (v2.4).
// Reads state from a test server (v2.4).
func getStateV24(t *testing.T, s *server, tok string) map[string]json.RawMessage {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/state?token="+tok, nil)
	req.RemoteAddr = "127.0.0.1:1234"
	r := httptest.NewRecorder()
	s.handleState(r, req)
	if r.Code != 200 {
		t.Fatalf("state get (%s): %d %s", tok, r.Code, r.Body.String())
	}
	var st map[string]json.RawMessage
	if err := json.Unmarshal(r.Body.Bytes(), &st); err != nil {
		t.Fatalf("state get (%s): bad json: %v", tok, err)
	}
	return st
}

// شناسه‌های رکوردهای یک کالکشن (v2.4).
// IDs of a collection's records (v2.4).
func idsOfV24(raw json.RawMessage) []string {
	var arr []json.RawMessage
	_ = json.Unmarshal(raw, &arr)
	out := []string{}
	for _, m := range arr {
		out = append(out, recordIDOf(m))
	}
	sort.Strings(out)
	return out
}

// تست محدودیت دید مهمان (فقط پروژه‌های خودش).
// Test: guest view restrictions (only their own projects).
func TestGuestViewRestrictions(t *testing.T) {
	s := seedGuestServerV24(t)
	st := getStateV24(t, s, "test-guest-token")
	if got := fmt.Sprint(idsOfV24(st["projects"])); got != "[P1]" {
		t.Fatalf("guest projects: %s, want [P1]", got)
	}
	// T2 lives in the visible project P1 but is assigned to someone
	// else — a guest must NOT see it (unlike op/net/sw).
	if got := fmt.Sprint(idsOfV24(st["tasks"])); got != "[T1]" {
		t.Fatalf("guest tasks: %s, want [T1]", got)
	}
	if got := fmt.Sprint(idsOfV24(st["taskTemplates"])); got != "[TT1]" {
		t.Fatalf("guest taskTemplates: %s, want [TT1]", got)
	}
	if got := fmt.Sprint(idsOfV24(st["users"])); got != "[U-G01 U-O01]" {
		t.Fatalf("guest users: %s, want [U-G01 U-O01]", got)
	}
	if got := fmt.Sprint(idsOfV24(st["roles"])); got != "[role-guest role-op]" {
		t.Fatalf("guest roles: %s, want [role-guest role-op]", got)
	}
	if _, ok := st["stats"]; !ok {
		t.Fatalf("guest state: stats missing")
	}
	if got := string(st["bookOverrides"]); got != "{}" {
		t.Fatalf("guest bookOverrides = %s, want {}", got)
	}
	if strings.Contains(string(st["users"]), "0012345678") {
		t.Fatalf("guest users leak a national ID")
	}
	for _, coll := range []string{"entries", "lessons", "deliveries", "tickets", "servers", "netEquip", "posts", "ticketCategories", "accessTypes", "userStatuses", "cannedReplies", "loginLog", "accessReviews", "trash"} {
		if got := idsOfV24(st[coll]); len(got) != 0 {
			t.Fatalf("guest %s: %v, want empty", coll, got)
		}
	}
	// Record-sync pull: TT1/T1/P1 live; P2/T2/T3 never live; no live
	// entries or tickets at all.
	req := httptest.NewRequest(http.MethodGet, "/api/records?since=0&token=test-guest-token", nil)
	req.RemoteAddr = "127.0.0.1:1234"
	r := httptest.NewRecorder()
	s.handleRecordsGet(r, req)
	if r.Code != 200 {
		t.Fatalf("records get (guest): %d %s", r.Code, r.Body.String())
	}
	var rg struct {
		Records []recordSyncItem `json:"records"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &rg); err != nil {
		t.Fatalf("records get (guest): bad json: %v", err)
	}
	live := map[string]bool{}
	for _, it := range rg.Records {
		if !it.Deleted {
			live[it.Collection+":"+it.ID] = true
		}
	}
	for _, k := range []string{"taskTemplates:TT1", "tasks:T1", "projects:P1"} {
		if !live[k] {
			t.Fatalf("guest records: %s not live", k)
		}
	}
	for _, k := range []string{"entries:E1", "tickets:TK1", "tasks:T2", "tasks:T3", "projects:P2"} {
		if live[k] {
			t.Fatalf("guest records: %s delivered live", k)
		}
	}
}

// تست گیت نوشتن مهمان (مهمان نمی‌تواند بنویسد).
// Test: guest write gate (guests cannot write).
func TestGuestWriteGate(t *testing.T) {
	s := seedGuestServerV24(t)
	postRecords := func(items []map[string]any) *httptest.ResponseRecorder {
		return postJSON(t, s, s.handleRecordsPost, map[string]any{"token": "test-guest-token", "records": items})
	}
	// 1. Guest edits a user record -> 403 forbidden-collection.
	r := postRecords([]map[string]any{{"collection": "users", "id": "U-O01",
		"data": json.RawMessage(`{"id":"U-O01","firstName":"همکار","lastName":"هک‌شده"}`), "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-collection") {
		t.Fatalf("guest user edit: status %d, want 403 forbidden-collection (%s)", r.Code, r.Body.String())
	}
	// 2. Guest edits a project -> 403 forbidden-collection.
	r = postRecords([]map[string]any{{"collection": "projects", "id": "P1",
		"data": json.RawMessage(`{"id":"P1","name":"هک‌شده","units":[],"memberIds":["U-G01"]}`), "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-collection") {
		t.Fatalf("guest project edit: status %d, want 403 forbidden-collection (%s)", r.Code, r.Body.String())
	}
	// 3. Guest creates a task template -> 403 forbidden-collection.
	r = postRecords([]map[string]any{{"collection": "taskTemplates", "id": "TT9",
		"data": json.RawMessage(`{"id":"TT9","name":"الگوی مهمان"}`), "baseVersion": 0}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-collection") {
		t.Fatalf("guest template create: status %d, want 403 forbidden-collection (%s)", r.Code, r.Body.String())
	}
	// 4. Guest edits someone else's task -> 403 forbidden-record.
	r = postRecords([]map[string]any{{"collection": "tasks", "id": "T2",
		"data": json.RawMessage(`{"id":"T2","title":"هک‌شده","projectId":"P1","assigneeId":"U-O01","status":"todo"}`), "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("guest other-task edit: status %d, want 403 forbidden-record (%s)", r.Code, r.Body.String())
	}
	// 5. Guest creates a new task (even assigned to themselves) -> 403.
	r = postRecords([]map[string]any{{"collection": "tasks", "id": "T9",
		"data": json.RawMessage(`{"id":"T9","title":"وظیفه تازه مهمان","projectId":"P1","assigneeId":"U-G01","status":"todo"}`), "baseVersion": 0}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("guest task create: status %d, want 403 forbidden-record (%s)", r.Code, r.Body.String())
	}
	// 6. Guest deletes their own task -> 403 forbidden-record.
	r = postRecords([]map[string]any{{"collection": "tasks", "id": "T1", "deleted": true, "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("guest own-task delete: status %d, want 403 forbidden-record (%s)", r.Code, r.Body.String())
	}
	// 7. Guest reassigns their own task to someone else -> 403.
	r = postRecords([]map[string]any{{"collection": "tasks", "id": "T1",
		"data": json.RawMessage(`{"id":"T1","title":"وظیفه مهمان","projectId":"P1","assigneeId":"U-O01","status":"todo"}`), "baseVersion": s.state.Version}})
	if r.Code != 403 || !strings.Contains(r.Body.String(), "forbidden-record") {
		t.Fatalf("guest task reassign: status %d, want 403 forbidden-record (%s)", r.Code, r.Body.String())
	}
	// 8. Guest reports on their own task -> 200 and applied.
	r = postRecords([]map[string]any{{"collection": "tasks", "id": "T1",
		"data": json.RawMessage(`{"id":"T1","title":"وظیفه مهمان (گزارش مهمان)","projectId":"P1","assigneeId":"U-G01","status":"doing"}`), "baseVersion": s.state.Version}})
	if r.Code != 200 {
		t.Fatalf("guest own-task update: status %d, want 200 (%s)", r.Code, r.Body.String())
	}
	if !strings.Contains(r.Body.String(), "tasks:T1") {
		t.Fatalf("guest own-task update: applied missing tasks:T1: %s", r.Body.String())
	}
	title := ""
	for _, raw := range s.state.Tasks {
		var m map[string]any
		_ = json.Unmarshal(raw, &m)
		if m["id"] == "T1" {
			title, _ = m["title"].(string)
		}
	}
	if title != "وظیفه مهمان (گزارش مهمان)" {
		t.Fatalf("guest own-task update did not apply: title=%q", title)
	}
}
