#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix4.py — v2.38-PORTALAD (tests): portal tests follow the AD login.
- portal_test.go: TestPortalLoginAndTickets / TestPortalOwnTasks seed the
  portal session directly (portalTestToken) instead of logging in with the
  removed nationalId+phone body; legacy body -> 400; AD-unconfigured login
  -> ad_not_configured; TestPortalLoginLockout seeds 5 portalFailNote calls
  for the test IP and expects 429 (lockout runs before any AD call).
- portal_ad_test.go (new, gated AD_TEST_LDAP=1): AD login wrong/right
  password, valid AD user without a Users record, legacy body, negotiate
  without keytab -> kerberos_not_configured.
Idempotent: marker present -> SKIP. Fail-loud.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix4.py
"""
import pathlib
import subprocess
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = V2 / 'work'
MARK = 'v2.38-PORTALAD-TESTS'


def rep_file(path, old, new, label):
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    assert n == 1, 'anchor count=%d for %s in %s: %r' % (n, label, path.name, old[:70])
    path.write_text(t.replace(old, new, 1), encoding='utf-8')
    print('OK: %s (%s)' % (label, path.name))


_pt = WORK / 'portal_test.go'
if MARK in _pt.read_text(encoding='utf-8'):
    print('SKIP: ' + MARK + ' already present in portal_test.go')
    sys.exit(0)

# ایمپورت time (برای portalTestToken).
rep_file(_pt, '\t"strings"\n\t"testing"\n)', '\t"strings"\n\t"testing"\n\t"time"\n)', 'time import')

# هلپر portalTestToken (بعد از portalCall).
OLD_HELPER_ANCHOR = '''\tvar out map[string]any
\t_ = json.Unmarshal(rec.Body.Bytes(), &out)
\treturn rec.Code, out
}
'''
NEW_HELPER = '''\tvar out map[string]any
\t_ = json.Unmarshal(rec.Body.Bytes(), &out)
\treturn rec.Code, out
}

// portalTestToken issues a portal session token for a user directly.
// v2.38-PORTALAD: the portal login is AD-backed, so offline tests seed the
// session instead of going through the password flow. The IP matches the
// httptest default RemoteAddr (192.0.2.1) so portalSessionUser accepts it.
func portalTestToken(t *testing.T, s *server, userID string) string {
\tt.Helper()
\ttok := portalNewToken()
\tif tok == "" {
\t\tt.Fatal("portalNewToken empty")
\t}
\texp := time.Now().Add(portalSessionHours * time.Hour).Unix()
\tif _, err := s.db.Exec(`INSERT INTO portal_sessions(token,user_id,expires_at,ip,created_at) VALUES(?,?,?,?,?)`,
\t\ttok, userID, exp, "192.0.2.1", time.Now().Unix()); err != nil {
\t\tt.Fatalf("insert portal session: %v", err)
\t}
\treturn tok
}
'''
rep_file(_pt, OLD_HELPER_ANCHOR, NEW_HELPER, 'portalTestToken helper')

# TestPortalLoginAndTickets: بلوک ورود قدیمی -> رد بدنه قدیمی + ad_not_configured + توکن مستقیم.
rep_file(_pt, '''\t// Wrong phone -> 401, no token.
\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"9999"}`)
\tif code != http.StatusUnauthorized || out["ok"] != false {
\t\tt.Fatalf("wrong phone: code=%d out=%v", code, out)
\t}
\t// Right credentials -> token + name + categories.
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
\tif code != http.StatusOK || out["ok"] != true {
\t\tt.Fatalf("login: code=%d out=%v", code, out)
\t}
\ttok, _ := out["token"].(string)
\tif len(tok) < 32 {
\t\tt.Fatalf("token too short: %q", tok)
\t}
\tif out["name"] != "علی رضایی" {
\t\tt.Fatalf("name = %v", out["name"])
\t}
''', '''\t// v2.38-PORTALAD: the old nationalId+internalPhone body is rejected,
\t// and with AD unconfigured the new login answers ad_not_configured.
\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
\tif code != http.StatusBadRequest || out["error"] != "legacy_auth_removed" {
\t\tt.Fatalf("legacy body: code=%d out=%v", code, out)
\t}
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"username":"0012345678","password":"x"}`)
\tif code != http.StatusOK || out["code"] != "ad_not_configured" {
\t\tt.Fatalf("AD unconfigured: code=%d out=%v", code, out)
\t}
\t// Login itself is AD-backed, so offline tests seed the session token
\t// directly (see portalTestToken) and exercise the tickets flow.
\ttok := portalTestToken(t, s, "U-1")
\tif len(tok) < 32 {
\t\tt.Fatalf("token too short: %q", tok)
\t}
''', 'TestPortalLoginAndTickets login block')

# TestPortalLoginAndTickets: ورود سارا -> توکن مستقیم.
rep_file(_pt, '''\t// Sara's list still has only her ticket (the forged one is not hers).
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0023456789","internalPhone":"2102"}`)
\ttok2, _ := out["token"].(string)
''', '''\t// Sara's list still has only her ticket (the forged one is not hers).
\ttok2 := portalTestToken(t, s, "U-2")
''', 'TestPortalLoginAndTickets sara token')

# TestPortalOwnTasks: ورود قدیمی -> توکن مستقیم.
rep_file(_pt, '''\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
\tif code != http.StatusOK || out["ok"] != true {
\t\tt.Fatalf("login: code=%d out=%v", code, out)
\t}
\ttok, _ := out["token"].(string)
''', '''\t// v2.38-PORTALAD: login is AD-backed — seed the session directly.
\ttok := portalTestToken(t, s, "U-1")
\tvar code int
\tvar out map[string]any
''', 'TestPortalOwnTasks login block')

# TestPortalLoginLockout: بازنویسی کامل تابع.
OLD_LOCKOUT = '''// STABILITY-v2.4.2 (M6): 5 failed portal logins lock the IP out; the 6th
// attempt — even with correct credentials — gets 429 locked_out.
func TestPortalLoginLockout(t *testing.T) {
\ts := newStoreServer(t)
\ts.state.Users = []json.RawMessage{
\t\tjson.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
\t}
\tif err := s.persistStateLocked(); err != nil {
\t\tt.Fatalf("persist: %v", err)
\t}
\tfor i := 0; i < 5; i++ {
\t\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"9999"}`)
\t\tif code != http.StatusUnauthorized {
\t\t\tt.Fatalf("attempt %d: want 401, got %d (%v)", i+1, code, out)
\t\t}
\t}
\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0012345678","internalPhone":"2101"}`)
\tif code != http.StatusTooManyRequests {
\t\tt.Fatalf("locked attempt: want 429, got %d (%v)", code, out)
\t}
\tif out["error"] != "locked_out" {
\t\tt.Fatalf("locked attempt: want error locked_out, got %v", out["error"])
\t}
}
'''
NEW_LOCKOUT = '''// STABILITY-v2.4.2 (M6): 5 failed portal logins lock the IP out; the 6th
// attempt — even with a well-formed body — gets 429 locked_out. The
// lockout check runs before any AD call, so the test seeds the failures
// directly (v2.38: wrong AD passwords are the only failures that count).
func TestPortalLoginLockout(t *testing.T) {
\ts := newStoreServer(t)
\ts.state.Users = []json.RawMessage{
\t\tjson.RawMessage(`{"id":"U-1","firstName":"علی","lastName":"رضایی","nationalId":"0012345678","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
\t}
\tif err := s.persistStateLocked(); err != nil {
\t\tt.Fatalf("persist: %v", err)
\t}
\t// The test request IP (httptest RemoteAddr) — seed 5 failures for it.
\treq := httptest.NewRequest(http.MethodPost, "/api/portal/login", strings.NewReader(`{"username":"0012345678","password":"x"}`))
\tip := s.clientIP(req)
\tfor i := 0; i < 5; i++ {
\t\ts.portalFailNote(ip)
\t}
\tif !s.portalFailCheck(ip) {
\t\tt.Fatalf("5 failures did not lock %s", ip)
\t}
\trec := httptest.NewRecorder()
\ts.handlePortalLogin(rec, req)
\tif rec.Code != http.StatusTooManyRequests {
\t\tt.Fatalf("locked attempt: want 429, got %d (%s)", rec.Code, rec.Body.String())
\t}
\tvar out map[string]any
\t_ = json.Unmarshal(rec.Body.Bytes(), &out)
\tif out["error"] != "locked_out" {
\t\tt.Fatalf("locked attempt: want error locked_out, got %v", out["error"])
\t}
}
'''
rep_file(_pt, OLD_LOCKOUT, NEW_LOCKOUT, 'TestPortalLoginLockout rewrite')
# مارکر در سر فایل تست.
_t = _pt.read_text(encoding='utf-8')
_t = _t.replace('// Portal tests: login with nationalId+internalPhone, own-tickets isolation,',
                '// Portal tests (v2.38-PORTALAD: login is AD-backed — offline tests seed\n// the session with portalTestToken): own-tickets isolation,', 1)
_t = _t.replace('import (\n', 'import (\n', 1)
_pt.write_text(_t, encoding='utf-8')
print('OK: portal_test.go header note')

# فایل تازه portal_ad_test.go.
AD_TEST = '''package main

// Portal AD tests (v2.38-PORTALAD): portal login with an AD bind + the
// Kerberos negotiate endpoint without a keytab. Gated by AD_TEST_LDAP=1
// (same gate as ad_ldap_test.go); the negotiate no-keytab check needs no
// LDAP at all but lives here with the other portal-AD tests.
//
// Test AD user (staging/ldap-1389/ad-test-user.ldif, reset by
// seed-bulk-ad.sh before the battery): sAMAccountName 0099887721,
// password UserPass123!.

import (
\t"encoding/json"
\t"net/http"
\t"net/http/httptest"
\t"os"
\t"strings"
\t"testing"
)

func TestPortalLoginAD(t *testing.T) {
\tif os.Getenv("AD_TEST_LDAP") != "1" {
\t\tt.Skip("AD_TEST_LDAP!=1 (needs local slapd, see ldap-test/)")
\t}
\tldapsURL := os.Getenv("AD_TEST_LDAPS_URL")
\tldapURL := os.Getenv("AD_TEST_LDAP_URL")
\tif ldapsURL == "" || ldapURL == "" {
\t\tt.Skip("AD_TEST_LDAPS_URL / AD_TEST_LDAP_URL not set")
\t}
\ts := newStoreServer(t)
\t// AD settings (LDAPS 1636, self-signed test cert -> allowInsecure).
\trec := adPost(t, s, s.handleADSettings, map[string]any{
\t\t"token": "test-sup-token", "enabled": true, "host": "127.0.0.1", "port": 1636,
\t\t"useTLS": true, "allowInsecure": true, "baseDN": adTestBaseDN, "bindDN": adTestBindDN,
\t\t"password": adTestBindPW,
\t})
\tif rec.Code != 200 {
\t\tt.Fatalf("settings: %d %s", rec.Code, rec.Body.String())
\t}
\ts.state.Users = []json.RawMessage{
\t\tjson.RawMessage(`{"id":"U-AD","firstName":"تستی","lastName":"ای‌دی","nationalId":"0099887721","unit":"فناوری اطلاعات","internalPhone":"2101"}`),
\t}
\ts.state.TicketCategories = []json.RawMessage{
\t\tjson.RawMessage(`{"id":"cat-1","title":"شبکه"}`),
\t}
\tif err := s.persistStateLocked(); err != nil {
\t\tt.Fatal(err)
\t}
\t// 1. Wrong password -> 200 ad_auth_failed, no token.
\tcode, out := portalCall(t, s, "POST", "/api/portal/login", "", `{"username":"0099887721","password":"WrongPass!"}`)
\tif code != http.StatusOK || out["code"] != "ad_auth_failed" || out["ok"] != false {
\t\tt.Fatalf("wrong password: code=%d out=%v", code, out)
\t}
\tif _, has := out["token"]; has {
\t\tt.Fatalf("wrong password must not issue a token: %v", out)
\t}
\t// 2. Valid AD user with no Users record -> same generic code (no
\t// membership leak). m.mhmdian is the TestADWire user, not an employee.
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"username":"m.mhmdian","password":"UserPass123!"}`)
\tif code != http.StatusOK || out["code"] != "ad_auth_failed" {
\t\tt.Fatalf("AD user without record: code=%d out=%v", code, out)
\t}
\t// 3. Right password -> 200 ok + token + name + categories.
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"username":"0099887721","password":"UserPass123!"}`)
\tif code != http.StatusOK || out["ok"] != true {
\t\tt.Fatalf("AD login: code=%d out=%v", code, out)
\t}
\ttok, _ := out["token"].(string)
\tif len(tok) < 32 {
\t\tt.Fatalf("token too short: %q", tok)
\t}
\tif out["name"] != "تستی ای‌دی" {
\t\tt.Fatalf("name = %v", out["name"])
\t}
\t// The issued token opens the portal (own tickets, empty here).
\tcode, out = portalCall(t, s, "GET", "/api/portal/tickets", tok, "")
\tif code != http.StatusOK {
\t\tt.Fatalf("tickets with AD token: code=%d out=%v", code, out)
\t}
\t// 4. Legacy body -> 400 legacy_auth_removed.
\tcode, out = portalCall(t, s, "POST", "/api/portal/login", "", `{"nationalId":"0099887721","internalPhone":"2101"}`)
\tif code != http.StatusBadRequest || out["error"] != "legacy_auth_removed" {
\t\tt.Fatalf("legacy body: code=%d out=%v", code, out)
\t}
\t// 5. Negotiate without a keytab -> 200 kerberos_not_configured.
\treq := httptest.NewRequest(http.MethodGet, "/api/portal/negotiate", nil)
\trec2 := httptest.NewRecorder()
\ts.portalNegotiateHandler()(rec2, req)
\tif rec2.Code != http.StatusOK || !strings.Contains(rec2.Body.String(), "kerberos_not_configured") {
\t\tt.Fatalf("negotiate without keytab: code=%d body=%s", rec2.Code, rec2.Body.String())
\t}
}
'''
(WORK / 'portal_ad_test.go').write_text(AD_TEST, encoding='utf-8')
print('OK: portal_ad_test.go written')

# مارکر انتهای portal_test.go (برای idempotency).
_t = _pt.read_text(encoding='utf-8')
_pt.write_text(_t + '\n// ' + MARK + '\n', encoding='utf-8')

# راستی‌آزمایی: gofmt + vet + تست آفلاین پورتال.
r = subprocess.run(['gofmt', '-l', 'portal_test.go', 'portal_ad_test.go'], cwd=str(WORK), capture_output=True, text=True, env={'PATH': '/home/hatch/go/bin:/usr/local/go/bin:/usr/bin:/bin', 'HOME': '/home/hatch', 'GOROOT': '/home/hatch/go', 'GOPATH': '/home/hatch/go-work'})
print('gofmt:', r.stdout.strip() or 'clean')
r = subprocess.run(['go', 'vet', './...'], cwd=str(WORK), capture_output=True, text=True, env={'PATH': '/home/hatch/go/bin:/usr/local/go/bin:/usr/bin:/bin', 'HOME': '/home/hatch', 'GOROOT': '/home/hatch/go', 'GOPATH': '/home/hatch/go-work'})
print('vet rc:', r.returncode, (r.stderr.strip().splitlines() or [''])[-1][:120])
r = subprocess.run(['go', 'test', '-run', 'TestPortal', '-count=1', '.'], cwd=str(WORK), capture_output=True, text=True, env={'PATH': '/home/hatch/go/bin:/usr/local/go/bin:/usr/bin:/bin', 'HOME': '/home/hatch', 'GOROOT': '/home/hatch/go', 'GOPATH': '/home/hatch/go-work'})
print(r.stdout.strip()[-800:])
print(r.stderr.strip()[-300:])
assert r.returncode == 0, 'go test -run TestPortal failed'
print('patch_v238_fix4 OK (%s)' % MARK)
