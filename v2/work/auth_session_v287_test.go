// auth_session_v287_test.go — v2.87-AUTH-SESSION: one session timeout for
// every login path.
//
// Before v2.87 the supervisor-configured session timeout
// (server.sessionTimeoutMin, default 30) was honoured only by the local
// logins (verify / verify-operator): the SSO paths (verify-ad,
// verify-negotiate) hardcoded adminSessionMin, so a supervisor who set
// e.g. 120 minutes silently got 30-minute SSO sessions. These tests pin
// the unified behaviour: every issued session token expires
// now+getSessionTimeoutMin(), on the roster path and on the employee
// fallback path of both SSO handlers.
package main

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

// assertTokenExpiry checks the stored session token expires about
// wantMin minutes from now (±2 min for test slop).
func assertTokenExpiry287(t *testing.T, s *server, tok string, wantMin int) {
	t.Helper()
	s.mu.RLock()
	at, ok := s.adminTokens[tok]
	s.mu.RUnlock()
	if !ok {
		t.Fatalf("token %q not stored", tok)
	}
	want := time.Now().Add(time.Duration(wantMin) * time.Minute)
	if at.Expires.Before(want.Add(-2*time.Minute)) || at.Expires.After(want.Add(2*time.Minute)) {
		t.Fatalf("token expiry: want ~now+%dmin, got %v", wantMin, at.Expires)
	}
}

func setSessionTimeout287(t *testing.T, s *server, min int) {
	t.Helper()
	rec := postJSON(t, s, s.handleServerConfig, map[string]any{"token": "test-sup-token", "sessionTimeoutMin": min})
	if rec.Code != 200 {
		t.Fatalf("server-config POST %d: %d %s", min, rec.Code, rec.Body.String())
	}
	if got := s.getSessionTimeoutMin(); got != min {
		t.Fatalf("sessionTimeoutMin after POST: want %d, got %d", min, got)
	}
}

// تست کربرس: توکن با مهلت پیکربندی‌شده صادر می‌شود (بدون LDAP).
// Test: Kerberos issues tokens with the configured session timeout.
func TestKerberosTokenHonorsSessionTimeout(t *testing.T) {
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{
		{ID: "op-krb", Name: "راهبر کربرس", Username: "2222222222", RoleID: "role-op"},
	}
	// Default (30) first.
	_, d := krbCall(t, s, "2222222222", "KB.TEST")
	tok, _ := d["token"].(string)
	if tok == "" {
		t.Fatalf("no token issued: %v", d)
	}
	assertTokenExpiry287(t, s, tok, 30)
	// Configured 120 -> the next Kerberos login gets a 120-minute token.
	setSessionTimeout287(t, s, 120)
	_, d = krbCall(t, s, "2222222222", "KB.TEST")
	tok, _ = d["token"].(string)
	if tok == "" {
		t.Fatalf("no token issued after timeout change: %v", d)
	}
	assertTokenExpiry287(t, s, tok, 120)
}

// تست کربرس (مسیر کارمند): توکن role-emp هم مهلت پیکربندی‌شده می‌گیرد.
// Test: the Kerberos employee fallback also honours the configured timeout.
func TestKerberosEmployeeTokenHonorsSessionTimeout(t *testing.T) {
	s := newStoreServer(t)
	s.admin.Roster = []adminRosterEntry{} // no roster entry for 2222222222
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-KRB","firstName":"تستی","lastName":"کربرس","nationalId":"2222222222","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
	}
	setSessionTimeout287(t, s, 120)
	_, d := krbCall(t, s, "2222222222", "KB.TEST")
	tok, _ := d["token"].(string)
	if tok == "" || d["roleId"] != "role-emp" {
		t.Fatalf("expected role-emp token, got %v", d)
	}
	assertTokenExpiry287(t, s, tok, 120)
}

// تست سیمی AD: توکن SSO با مهلت پیکربندی‌شده صادر می‌شود (نیازمند AD_TEST_LDAP=1).
// Test: AD SSO issues tokens with the configured session timeout.
func TestADTokenHonorsSessionTimeout(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	if os.Getenv("AD_TEST_LDAPS_URL") == "" || os.Getenv("AD_TEST_LDAP_URL") == "" {
		t.Skip("AD_TEST_LDAPS_URL / AD_TEST_LDAP_URL not set")
	}
	s := newStoreServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	adUnlockForTest(t, s)
	s.admin.Roster = []adminRosterEntry{{ID: "op-mhmdian", Name: "مسعود محمدیان", Username: "m.mhmdian", RoleID: "role-op"}}
	s.state.Users = []json.RawMessage{
		json.RawMessage(`{"id":"U-AD","firstName":"تستی","lastName":"ای‌دی","nationalId":"0099887721","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
	}
	if err := s.persistStateLocked(); err != nil {
		t.Fatal(err)
	}
	login := func(user, pw string) string {
		t.Helper()
		rec := adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": user, "password": pw})
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		tok, _ := out["token"].(string)
		if rec.Code != 200 || out["ok"] != true || tok == "" {
			t.Fatalf("AD login %s: code=%d out=%v", user, rec.Code, out)
		}
		return tok
	}
	// Default (30) on the roster path.
	assertTokenExpiry287(t, s, login("m.mhmdian", adTestUserPW), 30)
	// Configured 120 -> roster path and employee fallback both get 120.
	setSessionTimeout287(t, s, 120)
	assertTokenExpiry287(t, s, login("m.mhmdian", adTestUserPW), 120)
	assertTokenExpiry287(t, s, login("0099887721", adTestUserPW), 120)
}
