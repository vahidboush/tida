package main

// v2.72 tests: handleAdminSetup loopback restriction (external-audit
// severe fix #1, v2.72-SETUP-LOOPBACK) — /api/admin/setup accepts the
// supervisor password only from loopback, or from a remote client that
// presents the one-time -setup-token in the X-Setup-Token header.

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// سرور تستی با مسیر admin.json موقت برای تست‌های ست‌کردن سرپرست.
// Test server with a temp admin.json path for admin-setup tests.
func setupV272Server(t *testing.T, token string) *server {
	t.Helper()
	s := newTestServer()
	s.dir = t.TempDir()
	s.adminPath = s.dir + "/admin.json"
	s.setupToken = token
	return s
}

// بدنه معتبر ست‌کردن سرپرست: رمز + طول + هش SHA-256 سازگار.
// Valid supervisor-setup body: password + length + matching SHA-256 hash.
func setupV272Body() map[string]any {
	pw := "SupervisorPass123"
	salt := "00112233445566778899aabbccddeeff"
	return map[string]any{
		"sup": map[string]any{
			"salt": salt,
			"hash": sha256HexString(salt + "\n" + pw),
		},
		"password": pw,
		"pwLen":    len(pw),
	}
}

// فراخوانی هندلر ست‌کردن سرپرست با آدرس راه‌دور و توکن دلخواه.
// Calls the admin-setup handler with the given remote addr and token.
func setupV272Call(t *testing.T, s *server, remoteAddr, token string) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(setupV272Body())
	req := httptest.NewRequest(http.MethodPost, "/api/admin/setup", bytes.NewReader(b))
	req.RemoteAddr = remoteAddr
	if token != "" {
		req.Header.Set("X-Setup-Token", token)
	}
	rec := httptest.NewRecorder()
	s.handleAdminSetup(rec, req)
	return rec
}

// تست: loopback همیشه مجاز است، راه‌دور بدون توکن نه.
// Test: loopback is always allowed, remote without a token is not.
func TestSetupAllowedLoopback(t *testing.T) {
	s := setupV272Server(t, "")
	loop := []string{"127.0.0.1:1234", "[::1]:1234", "127.0.0.1:1"}
	for _, addr := range loop {
		req := httptest.NewRequest(http.MethodPost, "/api/admin/setup", nil)
		req.RemoteAddr = addr
		if !s.setupAllowed(req) {
			t.Errorf("setupAllowed(%s) = false, want true", addr)
		}
	}
	remote := []string{"198.19.0.2:1234", "203.0.113.7:1", "10.0.0.5:3000"}
	for _, addr := range remote {
		req := httptest.NewRequest(http.MethodPost, "/api/admin/setup", nil)
		req.RemoteAddr = addr
		if s.setupAllowed(req) {
			t.Errorf("setupAllowed(%s) = true, want false (no token)", addr)
		}
	}
}

// تست: راه‌دور با توکن درست مجاز است، با توکن اشتباه نه.
// Test: remote with the right token is allowed, with a wrong token not.
func TestSetupAllowedToken(t *testing.T) {
	s := setupV272Server(t, "one-time-token")
	req := httptest.NewRequest(http.MethodPost, "/api/admin/setup", nil)
	req.RemoteAddr = "203.0.113.7:1"
	if s.setupAllowed(req) {
		t.Errorf("setupAllowed(remote, no token) = true, want false")
	}
	req.Header.Set("X-Setup-Token", "wrong-token")
	if s.setupAllowed(req) {
		t.Errorf("setupAllowed(remote, wrong token) = true, want false")
	}
	req.Header.Set("X-Setup-Token", "one-time-token")
	if !s.setupAllowed(req) {
		t.Errorf("setupAllowed(remote, right token) = false, want true")
	}
}

// تست: ست‌کردن از loopback موفق می‌شود و هش سرپرست ذخیره می‌شود.
// Test: setup from loopback succeeds and stores the supervisor hash.
func TestHandleAdminSetupLoopbackOK(t *testing.T) {
	s := setupV272Server(t, "")
	rec := setupV272Call(t, s, "127.0.0.1:1234", "")
	if rec.Code != 200 {
		t.Fatalf("loopback setup: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if s.admin.Sup.Hash == "" {
		t.Fatalf("loopback setup: supervisor hash not stored")
	}
	if !bcryptStored(s.admin.Sup.Hash) {
		t.Errorf("loopback setup: stored hash is not bcrypt")
	}
}

// تست: ست‌کردن از راه‌دور بدون توکن 403 می‌دهد و چیزی ذخیره نمی‌شود.
// Test: remote setup without a token is 403 and stores nothing.
func TestHandleAdminSetupRemoteRejected(t *testing.T) {
	s := setupV272Server(t, "")
	rec := setupV272Call(t, s, "203.0.113.7:1234", "")
	if rec.Code != 403 {
		t.Fatalf("remote setup: status %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	if s.admin.Sup.Hash != "" {
		t.Errorf("remote setup: supervisor hash was stored despite 403")
	}
	var d map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err == nil {
		if d["error"] == "supervisor password already set" {
			t.Errorf("remote rejection leaked setup state: %v", d["error"])
		}
	}
}

// تست: ست‌کردن از راه‌دور با توکن درست موفق می‌شود.
// Test: remote setup with the right token succeeds.
func TestHandleAdminSetupRemoteWithToken(t *testing.T) {
	s := setupV272Server(t, "one-time-token")
	rec := setupV272Call(t, s, "203.0.113.7:1234", "one-time-token")
	if rec.Code != 200 {
		t.Fatalf("remote setup with token: status %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if s.admin.Sup.Hash == "" {
		t.Fatalf("remote setup with token: supervisor hash not stored")
	}
}

// تست: ست‌کردن از راه‌دور با توکن اشتباه 403 می‌دهد.
// Test: remote setup with a wrong token is 403.
func TestHandleAdminSetupRemoteWrongToken(t *testing.T) {
	s := setupV272Server(t, "one-time-token")
	rec := setupV272Call(t, s, "203.0.113.7:1234", "wrong-token")
	if rec.Code != 403 {
		t.Fatalf("remote setup wrong token: status %d, want 403 (%s)", rec.Code, rec.Body.String())
	}
	if s.admin.Sup.Hash != "" {
		t.Errorf("remote setup wrong token: supervisor hash was stored despite 403")
	}
}
