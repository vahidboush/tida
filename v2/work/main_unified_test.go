package main

import (
	"bytes"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// ساخت سرور تستی خالی.
// Builds an empty test server.
func newTestServer() *server {
	s := &server{
		state:       emptyState(),
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
	}
	s.state.normalize()
	return s
}

// تست بررسی سرور با پورت باز.
// Test: server check with an open port.
func TestServerCheckOpenPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	s := newTestServer()
	body, _ := json.Marshal(map[string]any{"host": "127.0.0.1", "port": port})
	req := httptest.NewRequest(http.MethodPost, "/api/servers/check", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleServerCheck(rec, req)
	if rec.Code != 200 {
		t.Fatalf("open port: status %d, want 200", rec.Code)
	}
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("open port: bad json: %v", err)
	}
	if d["ok"] != true {
		t.Errorf("open port: ok = %v, want true", d["ok"])
	}
	// Closed port: same host, listener gone.
	ln.Close()
	req2 := httptest.NewRequest(http.MethodPost, "/api/servers/check", bytes.NewReader(body))
	rec2 := httptest.NewRecorder()
	s.handleServerCheck(rec2, req2)
	var d2 map[string]any
	if err := json.Unmarshal(rec2.Body.Bytes(), &d2); err != nil {
		t.Fatalf("closed port: bad json: %v", err)
	}
	if d2["ok"] != false {
		t.Errorf("closed port: ok = %v, want false", d2["ok"])
	}
}

// تست اعتبارسنجی بررسی سرور.
// Test: server check validation.
func TestServerCheckValidation(t *testing.T) {
	s := newTestServer()
	cases := []struct {
		name string
		body string
		want int
	}{
		{"empty host", `{"host":"","port":80}`, 400},
		{"bad chars in host", `{"host":"exa mple.com","port":80}`, 400},
		{"bad port 0->80 is ok, use 99999", `{"host":"127.0.0.1","port":99999}`, 400},
		{"host with scheme+path", `{"host":"http://127.0.0.1:9/x","port":80}`, 200},
	}
	for _, c := range cases {
		req := httptest.NewRequest(http.MethodPost, "/api/servers/check", strings.NewReader(c.body))
		rec := httptest.NewRecorder()
		s.handleServerCheck(rec, req)
		if rec.Code != c.want {
			t.Errorf("%s: status %d, want %d", c.name, rec.Code, c.want)
		}
	}
}

// تست بررسی سرور وقتی رمز سرپرست هست: توکن لازم است.
// Test: server check requires a token when a supervisor password is set.
func TestServerCheckRequiresTokenWhenSupSet(t *testing.T) {
	s := newTestServer()
	s.admin.Sup.Hash = strings.Repeat("a", 64)
	s.admin.Sup.Salt = strings.Repeat("b", 32)
	body := `{"host":"127.0.0.1","port":80}`
	req := httptest.NewRequest(http.MethodPost, "/api/servers/check", strings.NewReader(body))
	rec := httptest.NewRecorder()
	s.handleServerCheck(rec, req)
	if rec.Code != 401 {
		t.Errorf("no token with sup set: status %d, want 401", rec.Code)
	}
}

// تست رفت‌وبرگشت وضعیت با کالکشن‌های تازه.
// Test: state round-trip with new collections.
func TestStateRoundTripNewCollections(t *testing.T) {
	s := newTestServer()
	s.dataPath = t.TempDir() + "/kb-data.json" // handleStatePost persists the state
	payload := `{"baseVersion":0,
		"tickets":[{"id":"T-1405-0001","title":"پرینتر چاپ نمی‌کند"}],
		"servers":[{"id":"SV1","name":"srv-file","kind":"server"}],
		"netEquip":[{"id":"NE1","name":"سوییچ","type":"سوییچ"}],
		"posts":[{"id":"P1","name":"کارشناس"}],
		"roles":[{"id":"role-op","name":"راهبر"}],
		"ticketCategories":[{"id":"C1","name":"سخت‌افزار"}],
		"accessTypes":[{"key":"a01","title":"یوزر شبکه (AD)"}],
		"userStatuses":[{"name":"در حال کار","hasReturn":false}],
		"projects":[{"id":"PJT1","name":"پروژه تست"}], "tasks":[{"id":"TSK1","title":"وظیفه تست","projectId":"PJT1"}],
		"cannedReplies":[{"id":"CR1","title":"ریست رمز"}], "loginLog":[{"ts":"2026-11-10T07:00:00Z","username":"supervisor","roleName":"سرپرست"}], "accessReviews":[{"id":"AR1","userId":"U1","status":"pending"}], "trash":[{"id":"TR1","kind":"delivery","name":"تحویل تست"}]}`
	req := httptest.NewRequest(http.MethodPost, "/api/state", strings.NewReader(payload))
	req.RemoteAddr = "127.0.0.1:1234" // SEC-AUDIT-M4: first-run bootstrap writes are localhost-only
	rec := httptest.NewRecorder()
	s.handleStatePost(rec, req)
	if rec.Code != 200 {
		t.Fatalf("state post: status %d, body %s", rec.Code, rec.Body.String())
	}
	// GET the state back and check every new collection survived.
	req2 := httptest.NewRequest(http.MethodGet, "/api/state", nil)
	req2.RemoteAddr = "127.0.0.1:1234"
	rec2 := httptest.NewRecorder()
	s.handleState(rec2, req2)
	var st map[string]json.RawMessage
	if err := json.Unmarshal(rec2.Body.Bytes(), &st); err != nil {
		t.Fatalf("state get: bad json: %v", err)
	}
	for _, k := range []string{"tickets", "servers", "netEquip", "posts", "roles", "ticketCategories", "accessTypes", "userStatuses", "cannedReplies", "loginLog", "accessReviews", "trash", "projects", "tasks"} {
		raw, ok := st[k]
		if !ok {
			t.Errorf("state get: missing %s", k)
			continue
		}
		var arr []json.RawMessage
		if err := json.Unmarshal(raw, &arr); err != nil || len(arr) != 1 {
			t.Errorf("state get: %s = %s, want 1 item", k, string(raw))
		}
	}
}

// تست اعتبارسنجی ورودی roster (یکپارچه).
// Test: roster entry validation (unified).
func TestValidRosterEntryUnified(t *testing.T) {
	base := adminRosterEntry{ID: "abcdef01", Name: "علی", Salt: strings.Repeat("a", 32), Hash: strings.Repeat("b", 64)}
	withUser := base
	withUser.Username = "ali"
	withUser.RoleID = "role-op"
	withUser.Scopes = []string{"منطقه ۱"}
	if !validRosterEntry(withUser) {
		t.Errorf("entry with username/role/scopes should be valid")
	}
	badUser := base
	badUser.Username = strings.Repeat("x", 101)
	if validRosterEntry(badUser) {
		t.Errorf("username >100 chars should be invalid")
	}
	badScope := base
	badScope.Scopes = []string{strings.Repeat("x", 101)}
	if validRosterEntry(badScope) {
		t.Errorf("scope >100 chars should be invalid")
	}
}
