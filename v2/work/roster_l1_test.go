// roster_l1_test.go — v2.4.3 (L1): the operator roster no longer leaks from
// the public /api/admin/status endpoint; it is served only to an
// authenticated session (GET /api/admin/roster), and fresh-machine login
// works by username (salt + verify-operator accept {username}).
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// هش رمز اپراتور به روش کلاینت (v2.4.3).
// Operator password hash, client-side way (v2.4.3).
func opClientHash243(salt, pw string) string {
	h := sha256.Sum256([]byte(salt + "\n" + pw))
	return hex.EncodeToString(h[:])
}

// ساخت سرور تستی با roster (v2.4.3).
// Builds a test server with a roster (v2.4.3).
func seedRosterServerV243(t *testing.T) *server {
	t.Helper()
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "R-OP1", Name: "وحید بوش", Username: "vahid.boush", RoleID: "role-op", Scopes: []string{"منطقه ۱"}, Salt: "aabbccddeeff00112233445566778899", Hash: opClientHash243("aabbccddeeff00112233445566778899", "1234567890")},
		{ID: "R-SW1", Name: "کارشناس نرم‌افزار", Username: "sw.user", RoleID: "role-sw", Salt: "11223344556677889900aabbccddeeff", Hash: opClientHash243("11223344556677889900aabbccddeeff", "1234567890")},
	}
	s.admin.RosterVersion = 3
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op", RoleID: "role-op", OperatorID: "R-OP1"}
	return s
}

// فراخوانی هندلر در تست roster (v2.4.3).
// Calls a handler in the roster test (v2.4.3).
func callHandlerV243(t *testing.T, h http.HandlerFunc, method, target, token, body string) (int, map[string]any) {
	t.Helper()
	var rdr *bytes.Reader
	if body == "" {
		rdr = bytes.NewReader(nil)
	} else {
		rdr = bytes.NewReader([]byte(body))
	}
	req := httptest.NewRequest(method, target, rdr)
	req.RemoteAddr = "127.0.0.1:1234"
	if token != "" {
		req.Header.Set("X-KB-Token", token)
	}
	rec := httptest.NewRecorder()
	h(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

// تست وضعیت مدیریت: roster برنمی‌گردد (L1).
// Test: admin status never returns the roster (L1).
func TestAdminStatusNoRoster(t *testing.T) {
	s := seedRosterServerV243(t)
	code, out := callHandlerV243(t, s.handleAdminStatus, http.MethodGet, "/api/admin/status", "", "")
	if code != http.StatusOK {
		t.Fatalf("status: want 200, got %d (%v)", code, out)
	}
	if _, ok := out["roster"]; ok {
		t.Fatalf("status must NOT return a roster key, got %v", out["roster"])
	}
	if out["hasSup"] != true {
		t.Fatalf("status: want hasSup true, got %v", out["hasSup"])
	}
	if out["rosterVersion"] != float64(3) {
		t.Fatalf("status: want rosterVersion 3, got %v", out["rosterVersion"])
	}
	// The response must not contain any operator name anywhere.
	raw, _ := json.Marshal(out)
	for _, name := range []string{"وحید بوش", "کارشناس نرم‌افزار", "vahid.boush", "sw.user", "R-OP1"} {
		if bytes.Contains(raw, []byte(name)) {
			t.Fatalf("status leaks operator identity %q in %s", name, raw)
		}
	}
}

// تست roster: بدون احراز هویت 401 می‌دهد.
// Test: roster requires auth (401 without it).
func TestAdminRosterRequiresAuth(t *testing.T) {
	s := seedRosterServerV243(t)
	code, _ := callHandlerV243(t, s.handleAdminRoster, http.MethodGet, "/api/admin/roster", "", "")
	if code != http.StatusUnauthorized {
		t.Fatalf("roster without token: want 401, got %d", code)
	}
	code, _ = callHandlerV243(t, s.handleAdminRoster, http.MethodGet, "/api/admin/roster", "nope", "")
	if code != http.StatusUnauthorized {
		t.Fatalf("roster with bad token: want 401, got %d", code)
	}
	code, out := callHandlerV243(t, s.handleAdminRoster, http.MethodGet, "/api/admin/roster", "test-op-token", "")
	if code != http.StatusOK {
		t.Fatalf("roster with op token: want 200, got %d (%v)", code, out)
	}
	roster, ok := out["roster"].([]any)
	if !ok || len(roster) != 2 {
		t.Fatalf("roster: want 2 entries, got %v", out["roster"])
	}
	if out["rosterVersion"] != float64(3) {
		t.Fatalf("roster: want rosterVersion 3, got %v", out["rosterVersion"])
	}
	// Supervisor token works too.
	code, _ = callHandlerV243(t, s.handleAdminRoster, http.MethodGet, "/api/admin/roster", "test-sup-token", "")
	if code != http.StatusOK {
		t.Fatalf("roster with sup token: want 200, got %d", code)
	}
}

// تست گرفتن نمک با نام کاربری.
// Test: fetch salt by username.
func TestAdminSaltByUsername(t *testing.T) {
	s := seedRosterServerV243(t)
	code, out := callHandlerV243(t, s.handleAdminSalt, http.MethodPost, "/api/admin/salt", "", `{"username":"sw.user"}`)
	if code != http.StatusOK {
		t.Fatalf("salt by username: want 200, got %d (%v)", code, out)
	}
	if out["salt"] != "11223344556677889900aabbccddeeff" {
		t.Fatalf("salt by username: got %v", out["salt"])
	}
	code, _ = callHandlerV243(t, s.handleAdminSalt, http.MethodPost, "/api/admin/salt", "", `{"username":"nobody"}`)
	if code != http.StatusNotFound {
		t.Fatalf("salt for unknown username: want 404, got %d", code)
	}
	// The old adminId form still works.
	code, out = callHandlerV243(t, s.handleAdminSalt, http.MethodPost, "/api/admin/salt", "", `{"adminId":"R-OP1"}`)
	if code != http.StatusOK || out["salt"] != "aabbccddeeff00112233445566778899" {
		t.Fatalf("salt by adminId: want 200 + salt, got %d (%v)", code, out)
	}
}

// تست ورود اپراتور با نام کاربری.
// Test: operator login by username.
func TestVerifyOperatorByUsername(t *testing.T) {
	s := seedRosterServerV243(t)
	hash := opClientHash243("aabbccddeeff00112233445566778899", "1234567890")
	code, out := callHandlerV243(t, s.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"username":"vahid.boush","hash":"`+hash+`"}`)
	if code != http.StatusOK {
		t.Fatalf("verify by username: want 200, got %d (%v)", code, out)
	}
	if out["token"] == "" || out["token"] == nil {
		t.Fatalf("verify by username: no token in %v", out)
	}
	if out["roleId"] != "role-op" || out["accountId"] != "R-OP1" || out["name"] != "وحید بوش" {
		t.Fatalf("verify by username: identity missing/wrong in %v", out)
	}
	scopes, _ := out["scopes"].([]any)
	if len(scopes) != 1 || scopes[0] != "منطقه ۱" {
		t.Fatalf("verify by username: want scopes [منطقه ۱], got %v", out["scopes"])
	}
	// Wrong password -> 401; unknown username -> 404; adminId form intact.
	bad := opClientHash243("aabbccddeeff00112233445566778899", "wrong-password")
	code, _ = callHandlerV243(t, s.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"username":"vahid.boush","hash":"`+bad+`"}`)
	if code != http.StatusUnauthorized {
		t.Fatalf("verify wrong password: want 401, got %d", code)
	}
	code, _ = callHandlerV243(t, s.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"username":"nobody","hash":"`+hash+`"}`)
	if code != http.StatusNotFound {
		t.Fatalf("verify unknown username: want 404, got %d", code)
	}
	code, out = callHandlerV243(t, s.handleAdminVerifyOperator, http.MethodPost, "/api/admin/verify-operator", "", `{"adminId":"R-SW1","hash":"`+opClientHash243("11223344556677889900aabbccddeeff", "1234567890")+`"}`)
	if code != http.StatusOK || out["roleId"] != "role-sw" {
		t.Fatalf("verify by adminId: want 200 + role-sw, got %d (%v)", code, out)
	}
}
