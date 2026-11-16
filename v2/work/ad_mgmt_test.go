// ad_mgmt_test.go — wire tests for the v2 AD management endpoints + SSO,
// against the local slapd (same instance as TestADWire).
// Gated by AD_TEST_LDAP=1. Cleans up everything it creates.
package main

import (
	"crypto/tls"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	ldap "github.com/go-ldap/ldap/v3"
)

// ساخت سرور تستی برای مدیریت AD.
// Builds a test server for AD management.
func adMgmtSetup(t *testing.T) *server {
	t.Helper()
	if os.Getenv("AD_TEST_LDAP") != "1" {
		t.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
	}
	s := adTestServer(t)
	rec := adPost(t, s, s.handleADSettings, map[string]any{
		"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
		"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
		"password": adTestBindPW,
		"ouMap":    map[string]string{"منطقه ۱": "OU=Region1,DC=shahrdari,DC=local"},
	})
	if rec.Code != 200 {
		t.Fatalf("mgmt settings: %d %s", rec.Code, rec.Body.String())
	}
	adUnlockForTest(t, s) // v2.29-TEST-AD-UNLOCK: the safety lock defaults ON — unlock so the mgmt wire tests can write (SSO login is a read path and is unaffected).
	return s
}

// تست سیمی SSO: توکن فقط برای عضو roster صادر می‌شود.
// Test: SSO wire - a token is issued only for roster members.
func TestADSSOWire(t *testing.T) {
	s := adMgmtSetup(t)
	// SEC-AUDIT-C4: SSO issues a token only for roster members — seed
	// the AD user into the roster first (as a supervisor would).
	s.admin.Roster = []adminRosterEntry{{ID: "op-mhmdian", Name: "مسعود محمدیان", Username: "m.mhmdian", RoleID: "role-op"}}
	// Correct AD password -> session token (op level).
	rec := adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "m.mhmdian", "password": adTestUserPW})
	if rec.Code != 200 {
		t.Fatalf("sso: %d %s", rec.Code, rec.Body.String())
	}
	var ok struct {
		OK       bool   `json:"ok"`
		Token    string `json:"token"`
		Level    string `json:"level"`
		Name     string `json:"name"`
		Username string `json:"username"`
		FromAD   bool   `json:"fromAD"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &ok)
	if !ok.OK || ok.Token == "" || ok.Level != "op" || !ok.FromAD {
		t.Fatalf("sso result wrong: %+v", ok)
	}
	// The SSO token must work for an authenticated read.
	req := httptest.NewRequest("GET", "/api/state?token="+ok.Token, nil)
	w := httptest.NewRecorder()
	s.handleState(w, req)
	if w.Code != 200 {
		t.Fatalf("sso token cannot read state: %d", w.Code)
	}
	// Wrong AD password -> one generic code (SEC-AUDIT-M2), no token.
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "m.mhmdian", "password": "WrongPass123!"})
	var bad struct {
		OK   bool   `json:"ok"`
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &bad)
	if bad.OK || bad.Code != "ad_auth_failed" {
		t.Fatalf("wrong sso password: %+v", bad)
	}
	// Unknown user -> the same generic code (no user enumeration).
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "nobody-here", "password": "x"})
	_ = json.Unmarshal(rec.Body.Bytes(), &bad)
	if bad.OK || bad.Code != "ad_auth_failed" {
		t.Fatalf("unknown sso user: %+v", bad)
	}
	// Valid AD user NOT in the roster -> no token (SEC-AUDIT-C4).
	// a.tbrizi is a seeded LDAP user (password UserPass123!) with no
	// roster entry.
	rec = adPost(t, s, s.handleAdminVerifyAD, map[string]any{"username": "a.tbrizi", "password": adTestUserPW})
	var noroster struct {
		OK    bool   `json:"ok"`
		Code  string `json:"code"`
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &noroster)
	if noroster.OK || noroster.Token != "" || noroster.Code != "ad_auth_failed" {
		t.Fatalf("non-roster sso user got a token: %+v", noroster)
	}
	// AD not configured -> fallback flag so the client tries local login.
	s2 := adTestServer(t)
	rec = adPost(t, s2, s2.handleAdminVerifyAD, map[string]any{"username": "m.mhmdian", "password": adTestUserPW})
	var nc struct {
		OK       bool `json:"ok"`
		Fallback bool `json:"fallback"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &nc)
	if nc.OK || !nc.Fallback {
		t.Fatalf("unconfigured AD sso: %+v", nc)
	}
}

// تست سیمی مدیریت AD (گروه‌ها، قفل، فعال‌سازی).
// Test: AD management wire (groups, lock, enable).
func TestADMgmtWire(t *testing.T) {
	s := adMgmtSetup(t)
	ldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
	if ldapsURL == "" {
		t.Skip("AD_TEST_LDAPS_URL not set")
	}
	// 1. Search finds the seeded user.
	rec := adPost(t, s, s.handleADUsersSearch, map[string]any{"token": "test-sup-token", "query": "مسعود"})
	var sr struct {
		OK    bool         `json:"ok"`
		Count int          `json:"count"`
		Users []adUserInfo `json:"users"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sr)
	if rec.Code != 200 || !sr.OK || sr.Count != 1 || sr.Users[0].SAM != "m.mhmdian" {
		t.Fatalf("search: %d %+v", rec.Code, sr)
	}
	// 2. Create a user (generic-LDAP shape on slapd), then read it back.
	createdDN := ""
	{
		rec := adPost(t, s, s.handleADUserCreate, map[string]any{
			"token": "test-sup-token", "cn": "کاربر تستی", "givenName": "کاربر", "sn": "تستی",
			"samAccountName": "test.user", "ou": "OU=People,DC=shahrdari,DC=local",
			"office": "فناوری اطلاعات و ارتباطات", "mail": "test.user@shahrdari.local",
			"ablaghRef": "ابلاغ تست ۱۴۰۵/۹۹۹",
		})
		var cr struct {
			OK           bool   `json:"ok"`
			DN           string `json:"dn"`
			TempPassword string `json:"tempPassword"`
			Method       string `json:"method"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &cr)
		if rec.Code != 200 || !cr.OK || cr.DN == "" || len(cr.TempPassword) != 12 {
			t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
		}
		createdDN = cr.DN
		// The new user can bind with the temp password (LDAPS).
		conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec // test server only
		if err != nil {
			t.Fatalf("dial ldaps: %v", err)
		}
		defer conn.Close()
		conn.SetTimeout(5 * time.Second)
		if err := conn.Bind(createdDN, cr.TempPassword); err != nil {
			t.Fatalf("bind as created user failed: %v", err)
		}
	}
	defer func() {
		// Cleanup: delete the created user (service account has write),
		// and restore the seeded user's office (the batch changed it).
		conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec
		if err != nil {
			return
		}
		defer conn.Close()
		conn.SetTimeout(5 * time.Second)
		if err := conn.Bind(adTestBindDN, adTestBindPW); err != nil {
			return
		}
		_ = conn.Del(ldap.NewDelRequest(createdDN, nil))
		mr := ldap.NewModifyRequest(adTestUserDN, nil)
		mr.Replace("physicalDeliveryOfficeName", []string{"برنامه‌ریزی و توسعه سرمایه انسانی"})
		_ = conn.Modify(mr)
	}()
	// 3. Group add/remove (create a group first via raw LDAP).
	groupDN := "CN=گروه تستی,OU=People,DC=shahrdari,DC=local"
	{
		conn, err := ldap.DialURL(ldapsURL, ldap.DialWithTLSConfig(&tls.Config{InsecureSkipVerify: true})) //nolint:gosec
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		conn.SetTimeout(5 * time.Second)
		if err := conn.Bind(adTestBindDN, adTestBindPW); err != nil {
			t.Fatal(err)
		}
		ar := ldap.NewAddRequest(groupDN, nil)
		ar.Attribute("objectClass", []string{"top", "groupOfNames"})
		ar.Attribute("cn", []string{"گروه تستی"})
		ar.Attribute("member", []string{adTestUserDN})
		if err := conn.Add(ar); err != nil {
			t.Fatalf("create test group: %v", err)
		}
		defer func() { _ = conn.Del(ldap.NewDelRequest(groupDN, nil)) }()
	}
	rec = adPost(t, s, s.handleADUserGroups, map[string]any{"token": "test-sup-token", "dn": adTestUserDN})
	var gr struct {
		OK     bool `json:"ok"`
		Groups []struct {
			CN string `json:"cn"`
		} `json:"groups"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &gr)
	if !gr.OK || len(gr.Groups) != 1 {
		t.Fatalf("groups of seeded user: %+v", gr)
	}
	rec = adPost(t, s, s.handleADGroupChangeAdd, map[string]any{"token": "test-sup-token", "dn": createdDN, "groupDn": groupDN, "ablaghRef": "ابلاغ تست"})
	if rec.Code != 200 {
		t.Fatalf("group-add: %d %s", rec.Code, rec.Body.String())
	}
	rec = adPost(t, s, s.handleADUserGroups, map[string]any{"token": "test-sup-token", "dn": createdDN})
	_ = json.Unmarshal(rec.Body.Bytes(), &gr)
	if len(gr.Groups) != 1 {
		t.Fatalf("groups of created user after add: %+v", gr)
	}
	// 4. Batch: set-office on two users at once.
	rec = adPost(t, s, s.handleADUsersBatch, map[string]any{
		"token": "test-sup-token", "ablaghRef": "ابلاغ تست دسته‌ای",
		"operations": []map[string]any{
			{"op": "set-office", "dn": adTestUserDN, "office": "فناوری اطلاعات و ارتباطات"},
			{"op": "set-office", "dn": createdDN, "office": "فناوری اطلاعات و ارتباطات"},
		},
	})
	var br struct {
		OK      bool `json:"ok"`
		Applied int  `json:"applied"`
		Total   int  `json:"total"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &br)
	if !br.OK || br.Applied != 2 || br.Total != 2 {
		t.Fatalf("batch: %d %s", rec.Code, rec.Body.String())
	}
	// 5. Disable/unlock are AD-only attributes: on OpenLDAP the server
	// must answer with the explicit code, not a raw LDAP error.
	rec = adPost(t, s, s.handleADUserSetEnabled, map[string]any{"token": "test-sup-token", "dn": adTestUserDN, "enabled": false, "ablaghRef": "ابلاغ تست"})
	var se struct {
		OK   bool   `json:"ok"`
		Code string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &se)
	if se.OK || se.Code != "ad_attribute_unsupported" {
		t.Fatalf("disable on slapd: %+v", se)
	}
	rec = adPost(t, s, s.handleADUserUnlock, map[string]any{"token": "test-sup-token", "dn": adTestUserDN, "ablaghRef": "ابلاغ تست"})
	_ = json.Unmarshal(rec.Body.Bytes(), &se)
	if se.OK || se.Code != "ad_attribute_unsupported" {
		t.Fatalf("unlock on slapd: %+v", se)
	}
}
