// ad_ldap_test.go — wire tests for the AD integration against a real LDAP
// server (local OpenLDAP test instance, see ../ldap-test/).
// Gated by env AD_TEST_LDAP=1 so plain `go test` stays offline-safe.
// Required env: AD_TEST_LDAPS_URL (e.g. ldaps://127.0.0.1:1636),
// AD_TEST_LDAP_URL (e.g. ldap://127.0.0.1:1389).
package main

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

const (
	adTestBaseDN  = "DC=shahrdari,DC=local"
	adTestBindDN  = "CN=svc-kb,OU=ServiceAccounts,DC=shahrdari,DC=local"
	adTestBindPW  = "SvcPass123!"
	adTestUserDN  = "CN=مسعود محمدیان,OU=People,DC=shahrdari,DC=local"
	adTestUserPW  = "UserPass123!"
	adTestUserUID = "m.mhmdian"
)

// ساخت سرور تستی با AD غیرفعال برای تست LDAP.
// Builds a test server with AD disabled for LDAP tests.
func adTestServer(t *testing.T) *server {
	t.Helper()
	dir := t.TempDir()
	s := &server{
		state:       emptyState(),
		dir:         dir,
		dataPath:    dir + "/kb-data.json",
		backupDir:   dir + "/backups",
		adminPath:   dir + "/admin.json",
		adminTokens: map[string]adminToken{},
		adminFails:  map[string]adminFail{},
	}
	s.admin.Sup = adminPwCreds{Salt: "00112233445566778899aabbccddeeff", Hash: testSupHash}
	s.adminTokens["test-sup-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "sup"}
	s.adminTokens["test-op-token"] = adminToken{Expires: time.Now().Add(time.Hour), Kind: "session", Level: "op"}
	return s
}

// فراخوانی POST هندلر AD در تست.
// Calls an AD handler with POST in a test.
func adPost(t *testing.T, s *server, h http.HandlerFunc, body any) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(b))
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

// تست سیمی AD با slapd محلی (نیازمند AD_TEST_LDAP=1).
// Test: AD wire test against a local slapd (needs AD_TEST_LDAP=1).
func TestADWire(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	ldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
	ldapURL := os.Getenv("AD_TEST_LDAP_URL")
	if ldapsURL == "" || ldapURL == "" {
		t.Skip("AD_TEST_LDAPS_URL / AD_TEST_LDAP_URL not set")
	}
	s := adTestServer(t)

	// 1. Save settings (LDAPS, self-signed test cert -> allowInsecure).
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
		"ouMap":    map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local", "منطقه ۲": "OU=Region2,DC=shahrdari,DC=local"},
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	// Settings without a sup token must be refused.
	rec = adPost(t, s, s.handleADSettings, map[string]any{"token": "nope", "enabled": false, "host": "127.0.0.1", "baseDN": adTestBaseDN, "bindDN": adTestBindDN})
	if rec.Code != 401 {
		t.Fatalf("settings without sup token: %d (want 401)", rec.Code)
	}
	// /api/ad/status exposes no secrets.
	req := httptest.NewRequest(http.MethodGet, "/api/ad/status", nil)
	rec2 := httptest.NewRecorder()
	s.handleADStatus(rec2, req)
	if rec2.Code != 200 || strings.Contains(rec2.Body.String(), adTestBindPW) || strings.Contains(rec2.Body.String(), "encPassword") {
		t.Fatalf("status leaks secrets or fails: %d %s", rec2.Code, rec2.Body.String())
	}
	var status map[string]any
	_ = json.Unmarshal(rec2.Body.Bytes(), &status)
	if status["configured"] != true || status["ouMappedUnits"] != float64(2) {
		t.Fatalf("status wrong: %v", status)
	}

	// 2. Test connection.
	rec = adPost(t, s, s.handleADTest, map[string]any{"token": "test-sup-token"})
	if rec.Code != 200 {
		t.Fatalf("test: %d %s", rec.Code, rec.Body.String())
	}
	var testRes map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &testRes)
	if testRes["ok"] != true {
		t.Fatalf("AD test failed: %v", testRes)
	}

	// 3. Read the user (op token is enough).
	read := func(dn string) adUserInfo {
		t.Helper()
		rec := adPost(t, s, s.handleADUserRead, map[string]any{"token": "test-op-token", "dn": dn})
		if rec.Code != 200 {
			t.Fatalf("read %s: %d %s", dn, rec.Code, rec.Body.String())
		}
		var info adUserInfo
		if err := json.Unmarshal(rec.Body.Bytes(), &info); err != nil {
			t.Fatalf("read decode: %v", err)
		}
		return info
	}
	info := read(adTestUserDN)
	if info.SAM != adTestUserUID || info.Office != "برنامه‌ریزی و توسعه سرمایه انسانی" || !strings.EqualFold(info.OU, "OU=People,DC=shahrdari,DC=local") {
		t.Fatalf("read mismatch: %+v", info)
	}

	// 4. Office + OU change with an ابلاغ reference (the move under test).
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": adTestUserDN,
		"office": "منطقه ۱", "ou": "OU=Region1,DC=shahrdari,DC=local", "ablaghRef": "ابلاغ ۱۴۰۵/۱۲۳",
	})
	if rec.Code != 200 {
		t.Fatalf("update: %d %s", rec.Code, rec.Body.String())
	}
	var upd map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &upd)
	if upd["ok"] != true {
		t.Fatalf("update not ok: %v", upd)
	}
	movedDN := "CN=مسعود محمدیان,OU=Region1,DC=shahrdari,DC=local"
	info2 := read(movedDN)
	if info2.Office != "منطقه ۱" || !strings.EqualFold(info2.OU, "OU=Region1,DC=shahrdari,DC=local") {
		t.Fatalf("after move: %+v", info2)
	}
	// Update without an ابلاغ reference must be refused.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": movedDN, "office": "منطقه ۲", "ou": "OU=Region2,DC=shahrdari,DC=local", "ablaghRef": "",
	})
	if rec.Code != 400 {
		t.Fatalf("update without ablaghRef: %d (want 400)", rec.Code)
	}

	// 5. Password reset over LDAPS (slapd has no unicodePwd -> falls back
	// to the Password Modify extended op; method must be reported).
	// SEC-AUDIT-C3: reset is supervisor-only — an op token is refused.
	rec = adPost(t, s, s.handleADUserResetPassword, map[string]any{"token": "test-op-token", "dn": movedDN})
	if rec.Code != 403 {
		t.Fatalf("op reset: %d (want 403, supervisor only)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUserResetPassword, map[string]any{"token": "test-sup-token", "dn": movedDN})
	if rec.Code != 200 {
		t.Fatalf("reset: %d %s", rec.Code, rec.Body.String())
	}
	var reset map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &reset)
	if reset["ok"] != true || reset["method"] != "passwordModify" {
		t.Fatalf("reset wrong: %v", reset)
	}
	temp, _ := reset["tempPassword"].(string)
	if len(temp) != 12 {
		t.Fatalf("temp password length: %q", temp)
	}
	// The new password must actually bind as the user (self-signed test cert).
	conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec // test server only
	if err != nil {
		t.Fatalf("dial ldaps: %v", err)
	}
	defer conn.Close()
	conn.SetTimeout(5 * time.Second)
	if err := conn.Bind(movedDN, temp); err != nil {
		t.Fatalf("bind as user with temp password failed: %v", err)
	}

	// 6. v2 SECURITY: a plain (non-secure) channel is refused at settings
	// time now — saving an enabled AD connection without LDAPS/StartTLS
	// must fail (400), so no reset (or any other AD call) can ever run
	// over plain LDAP.
	s2 := adTestServer(t)
	rec = adPost(t, s2, s2.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1389,
		"useTLS": false, "startTLS": false, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec.Code != 400 {
		t.Fatalf("plain settings: %d (want 400, insecure channel refused)", rec.Code)
	}
	// And dialing plain must fail even if settings were somehow stored.
	s2.admin.AD = adSettings{Enabled: true, Host: "127.0.0.1", Port: 1389, BaseDN: adTestBaseDN, BindDN: adTestBindDN}
	{
		enc, salt, err := adEncryptServicePassword(testSupHash, adTestBindPW)
		if err != nil {
			t.Fatalf("encrypt test service password: %v", err)
		}
		s2.admin.AD.EncPassword, s2.admin.AD.EncSalt = enc, salt
	}
	if _, err := s2.adDialSecure(s2.admin.AD); err == nil {
		t.Fatalf("adDialSecure accepted a plain channel (want refusal)")
	}
	// (SEC-AUDIT-C3: the reset gate is supervisor-only, so the
	// plain-channel refusal is probed with the sup token.)
	rec = adPost(t, s2, s2.handleADUserResetPassword, map[string]any{"token": "test-sup-token", "dn": movedDN})
	if rec.Code != 400 {
		t.Fatalf("plain-channel reset: %d (want 400)", rec.Code)
	}

	// Cleanup: move the user back and restore the original password so the
	// test directory is reusable.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": movedDN,
		"office": "برنامه‌ریزی و توسعه سرمایه انسانی", "ou": "OU=People,DC=shahrdari,DC=local", "ablaghRef": "بازگشت تست",
	})
	if rec.Code != 200 {
		t.Fatalf("cleanup move back: %d %s", rec.Code, rec.Body.String())
	}
	conn2, err := ldap.DialURL(ldapURL)
	if err != nil {
		t.Fatalf("cleanup dial: %v", err)
	}
	defer conn2.Close()
	conn2.SetTimeout(5 * time.Second)
	if err := conn2.Bind(adTestBindDN, adTestBindPW); err != nil {
		t.Fatalf("cleanup bind: %v", err)
	}
	if _, err := conn2.PasswordModify(ldap.NewPasswordModifyRequest(adTestUserDN, "", adTestUserPW)); err != nil {
		t.Fatalf("cleanup password restore: %v", err)
	}
}
