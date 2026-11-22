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

// v2.29-TEST-AD-UNLOCK: the v2.28 safety lock defaults ON — a fresh settings
// save was never unlocked for this version, so every AD write gets 403
// ("AD در حالت فقط‌خواندنی است"). That is the product working as designed,
// not a bug; the wire tests unlock like a supervisor would after the
// acceptance tests, exactly as run-v2.sh does for the Electron drivers.
func adUnlockForTest(t *testing.T, s *server) {
	t.Helper()
	rec := adPost(t, s, s.handleADSafetyLock, map[string]any{"token": "test-sup-token", "locked": false})
	if rec.Code != 200 {
		t.Fatalf("test unlock: %d %s", rec.Code, rec.Body.String())
	}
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
	adUnlockForTest(t, s) // v2.29-TEST-AD-UNLOCK: the safety lock defaults ON — unlock before the write steps below.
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
	// v2.34-AD-UPDATE-SUP (RD-OP-07b): the update is supervisor-only now,
	// like the password reset — an op token is refused (403) first.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-op-token", "dn": adTestUserDN,
		"office": "منطقه ۱", "ou": "OU=Region1,DC=shahrdari,DC=local", "ablaghRef": "ابلاغ ۱۴۰۵/۱۲۳",
	})
	if rec.Code != 403 {
		t.Fatalf("op update: %d (want 403, supervisor only)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-sup-token", "dn": adTestUserDN,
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
		"token": "test-sup-token", "dn": movedDN, "office": "منطقه ۲", "ou": "OU=Region2,DC=shahrdari,DC=local", "ablaghRef": "",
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
	// v2.29-TEST-AD-UNLOCK: the reset handler checks the safety lock before
	// the channel, and s2 was never unlocked for this version — unlock first
	// so the probe reaches the plain-channel refusal (400), not the lock (403).
	adUnlockForTest(t, s2)
	rec = adPost(t, s2, s2.handleADUserResetPassword, map[string]any{"token": "test-sup-token", "dn": movedDN})
	if rec.Code != 400 {
		t.Fatalf("plain-channel reset: %d (want 400)", rec.Code)
	}

	// Cleanup: move the user back and restore the original password so the
	// test directory is reusable.
	rec = adPost(t, s, s.handleADUserUpdate, map[string]any{
		"token": "test-sup-token", "dn": movedDN,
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

// تست واکشی یک کاربر از AD با کد ملی (v2.28-AD-LOOKUP؛ سیمی با slapd محلی).
// Test: AD user lookup by national ID (exact sAMAccountName match).
func TestADUserLookup(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	ldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
	if ldapsURL == "" {
		t.Skip("AD_TEST_LDAPS_URL not set")
	}
	s := adTestServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	// 1. The seeded test user (sAMAccountName 0099887721) is found, with the
	// fields the user form fills from AD.
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "test-sup-token", "nationalId": "0099887721"})
	if rec.Code != 200 {
		t.Fatalf("lookup: %d %s", rec.Code, rec.Body.String())
	}
	var found map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &found)
	if found["ok"] != true || found["found"] != true {
		t.Fatalf("lookup found: %v", found)
	}
	u, _ := found["user"].(map[string]any)
	if u["givenName"] != "تست" || u["sn"] != "ای‌دی" || u["department"] != "منطقه ۱" ||
		u["office"] != "منطقه ۲" || u["telephoneNumber"] != "2209" ||
		u["sam"] != "0099887721" || u["ou"] != "People" {
		t.Fatalf("lookup user fields wrong: %v", u)
	}
	if dn, _ := u["dn"].(string); !strings.Contains(strings.ToLower(dn), "ou=people") { // slapd lowercases the attribute types in a DN
		t.Fatalf("lookup dn wrong: %v", dn)
	}
	// 2. Unknown national ID -> found:false (never a hard error).
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "test-sup-token", "nationalId": "0099887799"})
	var miss map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &miss)
	if rec.Code != 200 || miss["found"] != false {
		t.Fatalf("lookup miss: %d %v", rec.Code, miss)
	}
	// 3. Bad national ID -> 400.
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "test-sup-token", "nationalId": "123"})
	if rec.Code != 400 {
		t.Fatalf("lookup bad nid: %d (want 400)", rec.Code)
	}
	// 4. Operator token -> 403 (sup-only); bad token -> 401.
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "test-op-token", "nationalId": "0099887721"})
	if rec.Code != 403 {
		t.Fatalf("lookup op token: %d (want 403)", rec.Code)
	}
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "nope", "nationalId": "0099887721"})
	if rec.Code != 401 {
		t.Fatalf("lookup bad token: %d (want 401)", rec.Code)
	}
}

// v2.28-AD-CREATE-ON-ADD: POST /api/ad/user/create — a plain unit name
// resolves through the settings ouMap, an unknown unit falls back to
// BaseDN, and a user the app creates stays findable by national ID
// (the generic-LDAP fallback carries sAMAccountName on servers that
// define it, e.g. the KB test slapd).
func TestADUserCreate(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	if os.Getenv("AD_TEST_LDAPS_URL") == "" {
		t.Skip("AD_TEST_LDAPS_URL not set")
	}
	s := adTestServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
		"ouMap":    map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local"},
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	adUnlockForTest(t, s) // v2.29-TEST-AD-UNLOCK: the safety lock defaults ON — unlock before the create steps below.
	cleanup := func(dn string) {
		c, err := s.adDialSecure(s.admin.AD)
		if err != nil {
			t.Fatalf("cleanup dial: %v", err)
		}
		defer c.Close()
		_ = c.Del(ldap.NewDelRequest(dn, nil)) // best-effort: the DN may never have been created
	}
	create := func(body map[string]any) map[string]any {
		r := adPost(t, s, s.handleADUserCreate, body)
		var d map[string]any
		_ = json.Unmarshal(r.Body.Bytes(), &d)
		d["_http"] = float64(r.Code)
		return d
	}
	// 1. A plain unit name resolves through ouMap.
	d := create(map[string]any{"token": "test-sup-token", "cn": "تست ساخت", "givenName": "تست", "sn": "ساخت",
		"samAccountName": "0099887731", "ou": "منطقه ۱", "office": "منطقه ۲", "ablaghRef": "TEST-1"})
	if d["_http"] != float64(200) || d["ok"] != true {
		t.Fatalf("create with unit name: %v", d)
	}
	dn1, _ := d["dn"].(string)
	if !strings.Contains(strings.ToLower(dn1), "ou=region1") {
		t.Fatalf("create dn not under Region1: %v", dn1)
	}
	if d["tempPassword"] == nil || d["tempPassword"] == "" {
		t.Fatalf("create without tempPassword: %v", d)
	}
	defer cleanup(dn1)
	// 2. The created user is findable by national ID (sAMAccountName set).
	rec = adPost(t, s, s.handleADUserLookup, map[string]any{"token": "test-sup-token", "nationalId": "0099887731"})
	var found map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &found)
	if found["found"] != true {
		t.Fatalf("created user not found by lookup: %v", found)
	}
	u, _ := found["user"].(map[string]any)
	if u["givenName"] != "تست" || u["sn"] != "ساخت" || u["sam"] != "0099887731" {
		t.Fatalf("created user fields wrong: %v", u)
	}
	// 3. An unknown unit name falls back to BaseDN.
	d = create(map[string]any{"token": "test-sup-token", "cn": "تست دوم", "givenName": "تست", "sn": "دوم",
		"samAccountName": "0099887732", "ou": "واحد ناشناخته", "ablaghRef": "TEST-2"})
	if d["_http"] != float64(200) || d["ok"] != true {
		t.Fatalf("create with unknown unit: %v", d)
	}
	dn2, _ := d["dn"].(string)
	if !strings.HasSuffix(strings.ToLower(dn2), "dc=shahrdari,dc=local") || strings.Contains(strings.ToLower(dn2), "ou=") {
		t.Fatalf("create dn not under BaseDN: %v", dn2)
	}
	defer cleanup(dn2)
	// 4. A real DN is used as-is.
	d = create(map[string]any{"token": "test-sup-token", "cn": "تست سوم", "givenName": "تست", "sn": "سوم",
		"samAccountName": "0099887733", "ou": "OU=People,DC=shahrdari,DC=local", "ablaghRef": "TEST-3"})
	if d["_http"] != float64(200) || d["ok"] != true {
		t.Fatalf("create with DN: %v", d)
	}
	dn3, _ := d["dn"].(string)
	if !strings.Contains(strings.ToLower(dn3), "ou=people") {
		t.Fatalf("create dn not under People: %v", dn3)
	}
	defer cleanup(dn3)
	// 5. Operator token -> 403; missing cn -> 400.
	d = create(map[string]any{"token": "test-op-token", "cn": "تست چهارم", "givenName": "تست", "sn": "چهارم",
		"samAccountName": "0099887734", "ablaghRef": "TEST-4"})
	if d["_http"] != float64(403) {
		t.Fatalf("create op token: %v (want 403)", d["_http"])
	}
	d = create(map[string]any{"token": "test-sup-token", "cn": "", "givenName": "تست", "sn": "پنجم",
		"samAccountName": "0099887735", "ablaghRef": "TEST-5"})
	if d["_http"] != float64(400) {
		t.Fatalf("create missing cn: %v (want 400)", d["_http"])
	}
}

// TestADBulkImportList (v2.28-AD-BULK-IMPORT): the import-list endpoint
// enumerates EVERY person under BaseDN — past the old 50-cap — with the
// disabled/locked/invalid rows flagged, and refuses non-supervisors.
func TestADBulkImportList(t *testing.T) {
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	if os.Getenv("AD_TEST_LDAPS_URL") == "" {
		t.Skip("AD_TEST_LDAPS_URL not set")
	}
	s := adTestServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
	})
	if rec.Code != 200 {
		t.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
	}
	rec = adPost(t, s, s.handleADUsersImportList, map[string]any{"token": "test-sup-token"})
	if rec.Code != 200 {
		t.Fatalf("import-list: %d %s", rec.Code, rec.Body.String())
	}
	var d struct {
		OK    bool `json:"ok"`
		Total int  `json:"total"`
		Users []struct {
			SAM       string `json:"sam"`
			FirstName string `json:"firstName"`
			LastName  string `json:"lastName"`
			Disabled  bool   `json:"disabled"`
			Locked    bool   `json:"locked"`
		} `json:"users"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &d); err != nil {
		t.Fatalf("import-list decode: %v (%s)", err, rec.Body.String())
	}
	if !d.OK {
		t.Fatalf("import-list ok=false: %s", rec.Body.String())
	}
	// Past the old 50-cap: the seeded bulk users alone are 64.
	if d.Total <= 50 || len(d.Users) != d.Total {
		t.Fatalf("total=%d users=%d, want >50 and consistent", d.Total, len(d.Users))
	}
	bySAM := map[string]bool{}
	disabled, locked := []string{}, []string{}
	for _, u := range d.Users {
		bySAM[u.SAM] = true
		if u.Disabled {
			disabled = append(disabled, u.SAM)
		}
		if u.Locked {
			locked = append(locked, u.SAM)
		}
	}
	for _, sam := range []string{"0099888001", "0099888030", "0099888060", "0099887721", "bulkuser01", "009988801"} {
		if !bySAM[sam] {
			t.Fatalf("bulk list missing %s (total %d)", sam, d.Total)
		}
	}
	if len(disabled) != 1 || disabled[0] != "0099888061" {
		t.Fatalf("disabled=%v, want [0099888061]", disabled)
	}
	if len(locked) != 1 || locked[0] != "0099888062" {
		t.Fatalf("locked=%v, want [0099888062]", locked)
	}
	// Non-supervisor -> 403.
	rec = adPost(t, s, s.handleADUsersImportList, map[string]any{"token": "test-op-token"})
	if rec.Code != 403 {
		t.Fatalf("import-list op token: %d (want 403)", rec.Code)
	}
}
