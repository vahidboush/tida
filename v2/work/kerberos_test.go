// kerberos_test.go — v2.15: Windows auto-login (Kerberos/SPNEGO) handler tests.
//
// The SPNEGO dance itself (real KDC ticket -> 401 Negotiate -> token) is
// covered end-to-end by driver/check-v215.js with a real MIT KDC
// (realm KB.TEST) — these Go tests cover the inner handler logic with an
// identity injected into the request context, the same way the SPNEGO
// middleware injects it (goidentity.AddToHTTPRequestContext).
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	goidentity "github.com/jcmturner/goidentity/v6"
	"github.com/jcmturner/gokrb5/v8/credentials"
)

func krbTestServer(t *testing.T) *server {
	t.Helper()
	s := adTestServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "op-krb", Name: "راهبر کربرس", Username: "2222222222", RoleID: "role-op"},
		{ID: "op-dis", Name: "راهبر غیرفعال", Username: "4444444444", RoleID: "role-op", Disabled: true},
		{ID: "op-ad", Name: "کارشناس AD", Username: "5555555555", RoleID: "role-op", AdLinked: true},
	}
	return s
}

func krbCall(t *testing.T, s *server, user, realm string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/admin/verify-negotiate", nil)
	req.RemoteAddr = "127.0.0.1:50000"
	if user != "" {
		c := credentials.New(user, realm)
		c.SetAuthenticated(true)
		req = goidentity.AddToHTTPRequestContext(c, req)
	}
	rec := httptest.NewRecorder()
	s.handleAdminVerifyNegotiateInner(rec, req)
	var d map[string]any
	_ = json.NewDecoder(rec.Result().Body).Decode(&d)
	return rec.Code, d
}

func TestKerberosNotConfigured(t *testing.T) {
	s := krbTestServer(t)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/admin/verify-negotiate", nil)
	s.kerberosNegotiateHandler()(rec, req)
	var d map[string]any
	if err := json.NewDecoder(rec.Result().Body).Decode(&d); err != nil {
		t.Fatalf("bad json: %v", err)
	}
	if d["code"] != "kerberos_not_configured" {
		t.Fatalf("expected kerberos_not_configured, got %v", d)
	}
}

func TestKerberosNoIdentity(t *testing.T) {
	s := krbTestServer(t)
	_, d := krbCall(t, s, "", "")
	if d["ok"] != false || d["code"] != "kerberos_failed" {
		t.Fatalf("expected kerberos_failed, got %v", d)
	}
}

func TestKerberosIssuesToken(t *testing.T) {
	s := krbTestServer(t)
	_, d := krbCall(t, s, "2222222222", "KB.TEST")
	if d["ok"] != true {
		t.Fatalf("expected ok, got %v", d)
	}
	tok, _ := d["token"].(string)
	if tok == "" {
		t.Fatalf("no token issued: %v", d)
	}
	if d["username"] != "2222222222" || d["name"] != "راهبر کربرس" || d["roleId"] != "role-op" || d["via"] != "kerberos" {
		t.Fatalf("wrong identity in response: %v", d)
	}
	s.mu.RLock()
	at, ok := s.adminTokens[tok]
	s.mu.RUnlock()
	if !ok || at.Level != "op" || at.OperatorID != "op-krb" || at.Expires.Before(time.Now()) {
		t.Fatalf("token not stored correctly: %+v", at)
	}
}

func TestKerberosNotInRoster(t *testing.T) {
	s := krbTestServer(t)
	_, d := krbCall(t, s, "3333333333", "KB.TEST")
	if d["ok"] != false || d["code"] != "kerberos_failed" {
		t.Fatalf("expected generic kerberos_failed, got %v", d)
	}
	if strings.Contains(jsonString(d), "3333333333") {
		t.Fatalf("response must not reveal the unknown principal: %v", d)
	}
}

func TestKerberosDisabledRefused(t *testing.T) {
	s := krbTestServer(t)
	_, d := krbCall(t, s, "4444444444", "KB.TEST")
	if d["ok"] != false || d["code"] != "kerberos_failed" {
		t.Fatalf("disabled entry must be refused, got %v", d)
	}
}

func TestKerberosADLinkedAllowed(t *testing.T) {
	// AD-linked entries have no local password — their identity IS their AD
	// identity, so a validated Kerberos ticket logs them in.
	s := krbTestServer(t)
	_, d := krbCall(t, s, "5555555555", "KB.TEST")
	if d["ok"] != true {
		t.Fatalf("AD-linked entry must log in via Kerberos, got %v", d)
	}
}

func TestKerberosRealmMismatch(t *testing.T) {
	s := krbTestServer(t)
	s.krbRealm = "KB.TEST"
	_, d := krbCall(t, s, "2222222222", "OTHER.TEST")
	if d["ok"] != false || d["code"] != "kerberos_failed" {
		t.Fatalf("realm mismatch must be refused, got %v", d)
	}
}

func TestKerberosRealmMatch(t *testing.T) {
	s := krbTestServer(t)
	s.krbRealm = "kb.test" // case-insensitive
	_, d := krbCall(t, s, "2222222222", "KB.TEST")
	if d["ok"] != true {
		t.Fatalf("same realm (other case) must pass, got %v", d)
	}
}

func jsonString(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
