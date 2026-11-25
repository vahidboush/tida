#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""patch_v238_fix3.py — v2.38-PORTALAD (product): portal login with AD + SSO.
Go:
- main.go: سقف نرخ auth برای /api/portal/negotiate + روت تازه + فیلد DashPrefs
  در هر دو استراکت state + دو خط handleStatePost (orEmpty + انتساب).
- portal.go: بازنویسی handlePortalLogin — قرارداد تازه {username, password}
  با portalADAuth (آینه verify-ad: جست‌وجوی LDAP + بایند، بدون دست‌زدن به آن) +
  نگاشت sam به s.state.Users (nationalId) + صدور همان توکن پورتال؛ بدنه قدیمی
  {nationalId, internalPhone} -> 400 legacy_auth_removed. portalUserByCredentials
  حذف و portalUserByNationalID + portalCategories جای آن می‌آیند.
- kerberos.go: portalNegotiateHandler + handlePortalNegotiateInner (آینه نسخه
  ادمین، ولی نگاشت به s.state.Users + توکن پورتال + قفل M6).
build_portal.py: کارت ورود تازه (نام کاربری=کد ملی + رمز AD) + تلاش SSO موقع
لود + applyLogin مشترک؛ بعد portal.html بازسازی می‌شود (فونت‌ها اول از
built-v2.html استخراج می‌شوند چون /tmp/fontface.txt با ری‌استارت رفت).
Idempotent: marker present -> SKIP. Fail-loud.
اجرا از ~/workspace/kb-app/v2: python3 patch_v238_fix3.py
"""
import pathlib
import re
import subprocess
import sys

V2 = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = V2 / 'work'
MARK = 'v2.38-PORTALAD'


def rep_file(path, old, new, label, count=1):
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    assert n == count, 'anchor count=%d (want %d) for %s in %s: %r' % (n, count, label, path.name, old[:70])
    path.write_text(t.replace(old, new, count) if count == 1 else t.replace(old, new), encoding='utf-8')
    print('OK: %s (%s)' % (label, path.name))


# ---------- guard ----------
tpl = (WORK / 'template-v2.html').read_text(encoding='utf-8')
if MARK in (WORK / 'portal.go').read_text(encoding='utf-8'):
    print('SKIP: ' + MARK + ' already present in portal.go')
    sys.exit(0)

# ---------- main.go ----------
rep_file(WORK / 'main.go',
         'strings.HasPrefix(r.URL.Path, "/api/portal/login") ||',
         'strings.HasPrefix(r.URL.Path, "/api/portal/login") ||\n\t\t\t\tstrings.HasPrefix(r.URL.Path, "/api/portal/negotiate") ||',
         'rate limit auth bucket += portal/negotiate')
rep_file(WORK / 'main.go',
         'mux.HandleFunc("/api/portal/login", s.withCORS(s.handlePortalLogin))                 /*v2: portal login (nationalId + internal phone)*/',
         'mux.HandleFunc("/api/portal/login", s.withCORS(s.handlePortalLogin))                 /*v2.38-PORTALAD: portal login (AD username + password)*/\n\tmux.HandleFunc("/api/portal/negotiate", s.withCORS(s.portalNegotiateHandler()))      /*v2.38-PORTALAD: portal Windows auto-login (Kerberos/SPNEGO)*/',
         'route /api/portal/negotiate')
# فیلد DashPrefs بعد از TopoPrefs در هر دو استراکت (۲ مورد — فاصله‌ها را از خود فایل می‌خوانم).
_mp = WORK / 'main.go'
_mt = _mp.read_text(encoding='utf-8')
_lines = _mt.split('\n')
_found = 0
for _i, _ln in enumerate(_lines):
    if 'TopoPrefs' in _ln and 'json:"topoPrefs"' in _ln:
        _indent = _ln[:len(_ln) - len(_ln.lstrip())]
        _lines.insert(_i + 1, _indent + 'DashPrefs        []json.RawMessage `json:"dashPrefs"`    /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر جدا (رکورد dashpref:<accountId>)*/')
        _found += 1
        break
assert _found == 1, 'first TopoPrefs struct line not found'
_mt = '\n'.join(_lines)
_lines = _mt.split('\n')
_found = 0
for _i, _ln in enumerate(_lines):
    if 'TopoPrefs' in _ln and 'json:"topoPrefs"' in _ln and 'DashPrefs' not in _lines[_i + 1]:
        _indent = _ln[:len(_ln) - len(_ln.lstrip())]
        _lines.insert(_i + 1, _indent + 'DashPrefs        []json.RawMessage `json:"dashPrefs"`    /*v2.38-DASHWIDGETS: چیدمان ویجت‌های داشبورد هر کاربر جدا (رکورد dashpref:<accountId>)*/')
        _found += 1
        break
assert _found == 1, 'second TopoPrefs struct line not found'
_mp.write_text('\n'.join(_lines), encoding='utf-8')
print('OK: DashPrefs field in both state structs (main.go)')
rep_file(WORK / 'main.go',
         '\treq.TopoPrefs = orEmpty(req.TopoPrefs) /* v2.36-TOPOVIEW */',
         '\treq.TopoPrefs = orEmpty(req.TopoPrefs) /* v2.36-TOPOVIEW */\n\treq.DashPrefs = orEmpty(req.DashPrefs) /* v2.38-DASHWIDGETS */',
         'handleStatePost orEmpty DashPrefs')
rep_file(WORK / 'main.go',
         '\ts.state.TopoPrefs = req.TopoPrefs /* v2.36-TOPOVIEW */',
         '\ts.state.TopoPrefs = req.TopoPrefs /* v2.36-TOPOVIEW */\n\ts.state.DashPrefs = req.DashPrefs /* v2.38-DASHWIDGETS */',
         'handleStatePost assign DashPrefs')

# ---------- portal.go ----------
_pg = WORK / 'portal.go'
_pt = _pg.read_text(encoding='utf-8')
# ایمپورت log + ldap (برای portalADAuth و هشدار TLS).
assert '"log"' not in _pt, 'log already imported in portal.go'
_pt = _pt.replace('\t"encoding/json"\n', '\t"encoding/json"\n\t"log"\n', 1)
assert 'go-ldap/ldap/v3' not in _pt, 'ldap already imported in portal.go'
_pt = _pt.replace('\t"time"\n)', '\t"time"\n\n\tldap "github.com/go-ldap/ldap/v3"\n)', 1)
# هدر فایل: شرح ورود تازه.
_pt = _pt.replace(
    '// in a browser, log in with their national ID + internal phone number (both\n// already in the user record — no new credentials to distribute), submit a\n// ticket, and see the status of their own tickets only.',
    '// in a browser, log in with their AD username (national ID) + AD password —\n// the same SSO as the operator app (manual bind or Windows auto-login via\n// Kerberos/SPNEGO) — submit a ticket, and see the status of their own\n// tickets only.',
    1)
_pt = _pt.replace(
    '//   - This is intentionally simple auth for a LAN-internal portal. If the\n//     organisation later wants AD-backed employee login, the same session\n//     mechanism can carry an LDAP-bind verification (see /api/admin/verify-ad).',
    '//   - This is intentionally simple auth for a LAN-internal portal. The\n//     AD-backed employee login (v2.38) reuses the same session mechanism\n//     with an LDAP-bind verification (see /api/admin/verify-ad).',
    1)
_pg.write_text(_pt, encoding='utf-8')
print('OK: portal.go imports + header')

# جایگزینی portalUserByCredentials با portalUserByNationalID + portalCategories + portalADAuth.
OLD_CREDS = '''// portalUserByCredentials finds the user record whose nationalId AND
// internalPhone both match. Both fields are required so a bare national ID
// (printed on many internal forms) is not enough on its own.
func (s *server) portalUserByCredentials(nationalID, internalPhone string) (map[string]any, string) {
\tnid := portalDigits(nationalID)
\tphone := portalDigits(internalPhone)
\tif len(nid) != 10 || phone == "" {
\t\treturn nil, ""
\t}
\tfor _, raw := range s.state.Users {
\t\tvar u map[string]any
\t\tif err := json.Unmarshal(raw, &u); err != nil {
\t\t\tcontinue
\t\t}
\t\tif portalDigits(fmt.Sprint(u["nationalId"])) == nid && portalDigits(fmt.Sprint(u["internalPhone"])) == phone {
\t\t\tid, _ := u["id"].(string)
\t\t\treturn u, id
\t\t}
\t}
\treturn nil, ""
}
'''
NEW_AUTH = '''// portalUserByNationalID finds the user record whose nationalId matches the
// AD username (in this organisation the AD username IS the national ID).
// v2.38-PORTALAD: replaces portalUserByCredentials (nationalId+phone is gone).
func (s *server) portalUserByNationalID(nationalID string) (map[string]any, string) {
\tnid := portalDigits(nationalID)
\tif len(nid) != 10 {
\t\treturn nil, ""
\t}
\tfor _, raw := range s.state.Users {
\t\tvar u map[string]any
\t\tif err := json.Unmarshal(raw, &u); err != nil {
\t\t\tcontinue
\t\t}
\t\tif portalDigits(fmt.Sprint(u["nationalId"])) == nid {
\t\t\tid, _ := u["id"].(string)
\t\t\treturn u, id
\t\t}
\t}
\treturn nil, ""
}

// portalCategories lists the ticket categories for the login response.
// فهرست دسته‌های تیکت برای پاسخ ورود.
func (s *server) portalCategories() []map[string]any {
\tcats := []map[string]any{}
\tfor _, raw := range s.state.TicketCategories {
\t\tvar c map[string]any
\t\tif err := json.Unmarshal(raw, &c); err == nil {
\t\t\ttitle, _ := c["title"].(string)
\t\t\tif title == "" {
\t\t\t\ttitle, _ = c["name"].(string)
\t\t\t}
\t\t\tcats = append(cats, map[string]any{"id": c["id"], "title": title})
\t\t}
\t}
\treturn cats
}

// portalADAuth verifies an AD username+password with an LDAP bind, mirroring
// handleAdminVerifyAD (same search, same disabled check, same generic codes)
// but without touching the operator flow. It returns the sAMAccountName on
// success; on failure failCode is one of ad_not_configured / ad_unavailable /
// ad_auth_failed / ad_account_disabled with a Persian message.
// v2.38-PORTALAD
func (s *server) portalADAuth(username, password string) (sam, failCode, failMsg string) {
\ts.mu.RLock()
\tst := s.admin.AD
\ts.mu.RUnlock()
\tif !st.configured() {
\t\treturn "", "ad_not_configured", "ورود سازمانی (AD) پیکربندی نشده است."
\t}
\tconn, err := s.adDialSecure(st)
\tif err != nil {
\t\tcode, msg, _ := adErrorFa(err)
\t\treturn "", code, msg
\t}
\tdefer conn.Close()
\tesc := ldap.EscapeFilter(username)
\tfilter := "(|(sAMAccountName=" + esc + ")(uid=" + esc + ")(cn=" + esc + "))"
\tsr, err := conn.Search(ldap.NewSearchRequest(st.BaseDN, ldap.ScopeWholeSubtree, ldap.NeverDerefAliases, 1, 0, false,
\t\tfilter, []string{"cn", "sAMAccountName", "uid", "displayName", "userAccountControl"}, nil))
\tif err != nil || len(sr.Entries) == 0 {
\t\treturn "", "ad_auth_failed", "نام کاربری یا رمز AD اشتباه است."
\t}
\te := sr.Entries[0]
\tdn := e.DN
\t// Disabled account: refuse before even trying the password.
\tif uac := e.GetAttributeValue("userAccountControl"); uac != "" {
\t\tvar v int
\t\tif _, err := fmt.Sscanf(uac, "%d", &v); err == nil && v&2 != 0 {
\t\t\treturn "", "ad_account_disabled", "حساب AD این کاربر غیرفعال است."
\t\t}
\t}
\t// Bind as the user on a fresh secure connection.
\tuserConn, err := s.adDialUserConn(st, dn, password)
\tif err != nil {
\t\treturn "", "ad_auth_failed", "نام کاربری یا رمز AD اشتباه است."
\t}
\tuserConn.Close()
\tsam = e.GetAttributeValue("sAMAccountName")
\tif sam == "" {
\t\tsam = e.GetAttributeValue("uid")
\t}
\treturn sam, "", ""
}
'''
rep_file(_pg, OLD_CREDS, NEW_AUTH, 'portalUserByNationalID + portalCategories + portalADAuth')

# بازنویسی handlePortalLogin (جایگزینی برشی با نشانگرها).
NEW_LOGIN = '''// هندلر ورود پورتال (نام کاربری + رمز AD، قفل M6). v2.38-PORTALAD: قرارداد
// تازه {username, password}؛ بدنه قدیمی {nationalId, internalPhone} رد می‌شود.
// Handler: portal login (AD username + password, M6 lockout).
func (s *server) handlePortalLogin(w http.ResponseWriter, r *http.Request) {
\tif r.Method != http.MethodPost {
\t\twriteJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
\t\treturn
\t}
\t// STABILITY-v2.4.2 (M6): portal login lockout — mirrors the admin
\t// lockout (5 failed attempts -> 60s lockout per IP).
\tif s.portalFailCheck(s.clientIP(r)) {
\t\ts.audit("portal", "portal.login.locked", "ip="+s.clientIP(r))
\t\twriteJSON(w, http.StatusTooManyRequests, map[string]any{"ok": false, "error": "locked_out", "messageFa": "به‌دلیل چند بار تلاش ناموفق، ورود برای یک دقیقه قفل شد."})
\t\treturn
\t}
\tvar body struct {
\t\tUsername      string `json:"username"`
\t\tPassword      string `json:"password"`
\t\tNationalID    string `json:"nationalId"`    // legacy (removed v2.38): rejected below
\t\tInternalPhone string `json:"internalPhone"` // legacy (removed v2.38): rejected below
\t}
\tif err := json.NewDecoder(r.Body).Decode(&body); err != nil {
\t\twriteJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
\t\treturn
\t}
\t// v2.38-PORTALAD: the old nationalId+internalPhone login is gone — the
\t// portal now logs in with the AD username (national ID) + AD password,
\t// like the operator app's verify-ad.
\tif body.Username == "" && body.Password == "" && (body.NationalID != "" || body.InternalPhone != "") {
\t\twriteJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "legacy_auth_removed", "messageFa": "روش ورود پورتال عوض شده است؛ با نام کاربری (کد ملی) و رمز سازمانی (AD) وارد شوید."})
\t\treturn
\t}
\tusername := strings.TrimSpace(body.Username)
\tif username == "" || body.Password == "" || len(username) > 100 || len(body.Password) > 256 {
\t\twriteJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_input", "messageFa": "نام کاربری و رمز را بنویسید."})
\t\treturn
\t}
\tsam, failCode, failMsg := s.portalADAuth(username, body.Password)
\tif failCode != "" {
\t\t// Only a wrong password / disabled account counts toward the M6
\t\t// lockout — AD being down or unconfigured must not lock users out.
\t\tif failCode == "ad_auth_failed" || failCode == "ad_account_disabled" {
\t\t\ts.audit("portal", "portal.login.failed", "ip="+s.clientIP(r))
\t\t\ts.portalFailNote(s.clientIP(r))
\t\t} else {
\t\t\ts.audit("portal", "portal.login.ad-unavailable", "ip="+s.clientIP(r)+" code="+failCode)
\t\t}
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": failCode, "messageFa": failMsg})
\t\treturn
\t}
\ts.mu.RLock()
\tuser, userID := s.portalUserByNationalID(sam)
\ts.mu.RUnlock()
\tif user == nil {
\t\t// Valid AD user but no employee record — the same generic code as a
\t\t// wrong password, so the response does not reveal who is an employee.
\t\ts.audit("portal", "portal.login.failed", "ip="+s.clientIP(r))
\t\ts.portalFailNote(s.clientIP(r))
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "ad_auth_failed", "messageFa": "نام کاربری یا رمز AD اشتباه است."})
\t\treturn
\t}
\ttok := portalNewToken()
\tif tok == "" || s.db == nil {
\t\twriteJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
\t\treturn
\t}
\texp := time.Now().Add(portalSessionHours * time.Hour).Unix()
\tif _, err := s.db.Exec(`INSERT INTO portal_sessions(token,user_id,expires_at,ip,created_at) VALUES(?,?,?,?,?)`,
\t\ttok, userID, exp, s.clientIP(r), time.Now().Unix()); err != nil {
\t\twriteJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
\t\treturn
\t}
\tname := strings.TrimSpace(fmt.Sprint(user["firstName"]) + " " + fmt.Sprint(user["lastName"]))
\ts.portalFailReset(s.clientIP(r))
\ts.audit("portal:"+userID, "portal.login", "ip="+s.clientIP(r))
\tresp := map[string]any{"ok": true, "token": tok, "userId": userID, "name": name, "categories": s.portalCategories()}
\tif !s.tlsEnabled {
\t\tresp["insecureTransport"] = true
\t\tlog.Printf("WARNING: Portal AD login for %s over plain HTTP — enable TLS (-tls-cert/-tls-key) in production", sam)
\t}
\twriteJSON(w, http.StatusOK, resp)
}
'''
_pt = _pg.read_text(encoding='utf-8')
_i = _pt.find('func (s *server) handlePortalLogin(w http.ResponseWriter, r *http.Request) {')
assert _i >= 0, 'handlePortalLogin start not found'
# تابع با کامنت بالای سرش شروع می‌شود — کامنت را هم بردار.
_c = _pt.rfind('// هندلر ورود پورتال', 0, _i)
assert _c >= 0, 'handlePortalLogin comment not found'
_j = _pt.find('// STABILITY-v2.4.2 (M6): portal login lockout, mirroring the admin lockout', _i)
assert _j > _i, 'handlePortalLogin end not found'
_pt = _pt[:_c] + NEW_LOGIN + '\n' + _pt[_j:]
_pg.write_text(_pt, encoding='utf-8')
print('OK: handlePortalLogin rewrite (portal.go)')

# ---------- kerberos.go ----------
_kg = WORK / 'kerberos.go'
_kt = _kg.read_text(encoding='utf-8')
assert '"fmt"' not in _kt, 'fmt already imported in kerberos.go'
_kt = _kt.replace('\t"log"\n', '\t"fmt"\n\t"log"\n', 1)
_kg.write_text(_kt, encoding='utf-8')
print('OK: kerberos.go fmt import')
NEW_NEG = '''
// portalNegotiateHandler is the /api/portal/negotiate endpoint — the portal
// twin of kerberosNegotiateHandler: same SPNEGO dance, but the Kerberos
// principal maps to a user record (nationalId = SAM) and the issued token
// is a portal session token (8h, IP-bound, own tickets only).
// v2.38-PORTALAD
func (s *server) portalNegotiateHandler() http.HandlerFunc {
\tif s.krbKeytab == nil {
\t\treturn func(w http.ResponseWriter, r *http.Request) {
\t\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "kerberos_not_configured", "messageFa": "ورود خودکار ویندوزی (Kerberos) پیکربندی نشده است."})
\t\t}
\t}
\t// DecodePAC(false): same reason as the admin handler — a MIT KDC
\t// ticket's PAC lacks the buffer gokrb5's PAC decoder requires.
\tnegotiate := spnego.SPNEGOKRB5Authenticate(http.HandlerFunc(s.handlePortalNegotiateInner), s.krbKeytab, service.Logger(log.Default()), service.DecodePAC(false))
\treturn func(w http.ResponseWriter, r *http.Request) {
\t\tnegotiate.ServeHTTP(w, r)
\t}
}

// handlePortalNegotiateInner runs only after the SPNEGO middleware validated
// the ticket; it mirrors handleAdminVerifyNegotiateInner's identity checks
// and maps the principal to a portal user instead of a roster entry.
// v2.38-PORTALAD
func (s *server) handlePortalNegotiateInner(w http.ResponseWriter, r *http.Request) {
\tip := s.clientIP(r)
\tfail := func() {
\t\t// One generic code for every failure — distinct codes would let an
\t\t// attacker enumerate employee membership (cf. SEC-AUDIT-M2).
\t\twriteJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "kerberos_failed", "messageFa": "ورود خودکار ویندوزی ناموفق بود."})
\t}
\tid := goidentity.FromHTTPRequestContext(r)
\tif id == nil {
\t\ts.audit("portal", "portal.kerberos-fail", "ip="+ip+" reason=no-identity")
\t\tfail()
\t\treturn
\t}
\tsam := strings.TrimSpace(id.UserName())
\trealm := strings.TrimSpace(id.Domain())
\tif sam == "" {
\t\ts.audit("portal", "portal.kerberos-fail", "ip="+ip+" reason=empty-principal")
\t\tfail()
\t\treturn
\t}
\tif s.krbRealm != "" && !strings.EqualFold(realm, s.krbRealm) {
\t\ts.audit("portal", "portal.kerberos-fail", "ip="+ip+" user="+sam+" reason=realm-mismatch")
\t\tfail()
\t\treturn
\t}
\t// M6: portal logins share the 5-wrong-tries lockout (same as the manual
\t// portal login — 429 locked_out, not the admin's 200 ad_locked).
\tif s.portalFailCheck(ip) {
\t\ts.audit("portal", "portal.login.locked", "ip="+ip)
\t\twriteJSON(w, http.StatusTooManyRequests, map[string]any{"ok": false, "error": "locked_out", "messageFa": "به‌دلیل چند بار تلاش ناموفق، ورود برای یک دقیقه قفل شد."})
\t\treturn
\t}
\ts.mu.RLock()
\tuser, userID := s.portalUserByNationalID(sam)
\ts.mu.RUnlock()
\tif user == nil {
\t\ts.audit("portal", "portal.kerberos-fail", "ip="+ip+" user="+sam+" reason=not-in-users")
\t\ts.portalFailNote(ip)
\t\tfail()
\t\treturn
\t}
\ttok := portalNewToken()
\tif tok == "" || s.db == nil {
\t\twriteJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
\t\treturn
\t}
\texp := time.Now().Add(portalSessionHours * time.Hour).Unix()
\tif _, err := s.db.Exec(`INSERT INTO portal_sessions(token,user_id,expires_at,ip,created_at) VALUES(?,?,?,?,?)`,
\t\ttok, userID, exp, ip, time.Now().Unix()); err != nil {
\t\twriteJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": "server_error"})
\t\treturn
\t}
\tname := strings.TrimSpace(fmt.Sprint(user["firstName"]) + " " + fmt.Sprint(user["lastName"]))
\ts.portalFailReset(ip)
\ts.audit("portal:"+userID, "portal.login", "ip="+ip+" via=kerberos")
\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "token": tok, "userId": userID, "name": name, "categories": s.portalCategories(), "fromAD": true, "via": "kerberos"})
}
'''
_kt = _kg.read_text(encoding='utf-8')
_kt += NEW_NEG
_kg.write_text(_kt, encoding='utf-8')
print('OK: portal negotiate handlers (kerberos.go)')

# ---------- build_portal.py ----------
_bp = WORK / 'build_portal.py'
_bpt = _bp.read_text(encoding='utf-8')
assert MARK not in _bpt, 'marker already in build_portal.py'
OLD_CARD = '''  <section class="card" id="loginCard">
    <h2>ورود</h2>
    <p class="meta">با کد ملی و تلفن داخلی خود وارد شوید. فقط تیکت‌های خودتان را می‌بینید؛ به بقیه بخش‌های سامانه دسترسی ندارید.</p>
    <label>کد ملی</label>
    <input id="nid" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="۱۰ رقم">
    <label>تلفن داخلی</label>
    <input id="phone" dir="ltr" style="text-align:left" inputmode="numeric" autocomplete="off" placeholder="مثل ۲۱۰۱">
    <p class="err" id="loginErr"></p>
    <button class="btn" id="loginBtn" type="button">ورود</button>
  </section>'''
NEW_CARD = '''  <section class="card" id="loginCard">
    <h2>ورود</h2>
    <p class="meta">با نام کاربری سازمانی (کد ملی) و رمز AD خود وارد شوید. فقط تیکت‌های خودتان را می‌بینید؛ به بقیه بخش‌های سامانه دسترسی ندارید.</p>
    <p class="meta" id="ssoNote" style="display:none">در حال ورود خودکار ویندوزی…</p>
    <label>نام کاربری (کد ملی)</label>
    <input id="pUser" dir="ltr" style="text-align:left" inputmode="numeric" maxlength="10" autocomplete="username" placeholder="۱۰ رقم">
    <label>رمز AD</label>
    <input id="pPass" type="password" dir="ltr" style="text-align:left" autocomplete="current-password" placeholder="رمز سازمانی">
    <p class="err" id="loginErr"></p>
    <button class="btn" id="loginBtn" type="button">ورود</button>
  </section>'''
assert _bpt.count(OLD_CARD) == 1, 'login card anchor count != 1'
_bpt = _bpt.replace(OLD_CARD, NEW_CARD, 1)
print('OK: portal login card (build_portal.py)')
OLD_LOGIN_JS = """  $('loginBtn').onclick = function(){
    var nid = $('nid').value.trim(), phone = $('phone').value.trim();
    $('loginErr').textContent = '';
    if (nid.length !== 10 || !phone) { $('loginErr').textContent = 'کد ملی ۱۰ رقمی و تلفن داخلی را بنویسید.'; return; }
    $('loginBtn').disabled = true;
    api('/api/portal/login', { method:'POST', body: JSON.stringify({ nationalId:nid, internalPhone:phone }) }).then(function(res){
      $('loginBtn').disabled = false;
      if (!res.body.ok || !res.body.token) { $('loginErr').textContent = res.body.messageFa || 'ورود ناموفق بود.'; return; }
      token = res.body.token; myName = res.body.name || '';
      sessionStorage.setItem('kb-portal-token', token);
      sessionStorage.setItem('kb-portal-name', myName);
      cats = res.body.categories || [];
      $('tCat').innerHTML = '<option value="">— بدون دسته —</option>' + cats.map(function(c){
        return '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>';
      }).join('');
      showApp(); loadTickets(); loadTasks();
    }).catch(function(){ $('loginBtn').disabled = false; $('loginErr').textContent = 'سرور در دسترس نیست.'; });
  };"""
NEW_LOGIN_JS = """  // v2.38-PORTALAD: fills the session from a login/SSO response (token, name, categories).
  function applyLogin(d){
    token = d.token; myName = d.name || '';
    sessionStorage.setItem('kb-portal-token', token);
    sessionStorage.setItem('kb-portal-name', myName);
    cats = d.categories || [];
    $('tCat').innerHTML = '<option value="">— بدون دسته —</option>' + cats.map(function(c){
      return '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>';
    }).join('');
    showApp(); loadTickets(); loadTasks();
  }
  $('loginBtn').onclick = function(){
    var u = $('pUser').value.trim(), p = $('pPass').value;
    $('loginErr').textContent = '';
    if (!u || !p) { $('loginErr').textContent = 'نام کاربری و رمز AD را بنویسید.'; return; }
    $('loginBtn').disabled = true;
    api('/api/portal/login', { method:'POST', body: JSON.stringify({ username:u, password:p }) }).then(function(res){
      $('loginBtn').disabled = false;
      if (!res.body.ok || !res.body.token) { $('loginErr').textContent = res.body.messageFa || 'ورود ناموفق بود.'; return; }
      applyLogin(res.body);
    }).catch(function(){ $('loginBtn').disabled = false; $('loginErr').textContent = 'سرور در دسترس نیست.'; });
  };"""
assert _bpt.count(OLD_LOGIN_JS) == 1, 'login JS anchor count != 1'
_bpt = _bpt.replace(OLD_LOGIN_JS, NEW_LOGIN_JS, 1)
print('OK: portal login JS (build_portal.py)')
OLD_TAIL = "  if (token && myName) { showApp(); loadTickets(); loadTasks(); }"
NEW_TAIL = """  // v2.38-PORTALAD: Windows auto-login (Kerberos/SPNEGO) — same as the
  // operator app. Quiet when unconfigured: the manual form stays.
  function trySso(){
    if (token) return;
    var n = $('ssoNote'); if (n) n.style.display = '';
    fetch('/api/portal/negotiate').then(function(r){ return r.json().catch(function(){ return {}; }); }).then(function(d){
      if (n) n.style.display = 'none';
      if (!d.ok || !d.token) return;
      applyLogin(d);
    }).catch(function(){ if (n) n.style.display = 'none'; });
  }
  if (token && myName) { showApp(); loadTickets(); loadTasks(); } else { trySso(); }"""
assert _bpt.count(OLD_TAIL) == 1, 'tail anchor count != 1'
_bpt = _bpt.replace(OLD_TAIL, NEW_TAIL, 1)
_bp.write_text(_bpt, encoding='utf-8')
print('OK: portal SSO on load (build_portal.py)')

# ---------- بازسازی portal.html (فونت‌ها از built-v2.html) ----------
_built = (WORK / 'built-v2.html').read_text(encoding='utf-8')
_fonts = re.findall(r'@font-face\s*\{[^}]*\}', _built)
assert len(_fonts) >= 1, 'no @font-face blocks in built-v2.html'
pathlib.Path('/tmp/fontface.txt').write_text('\n'.join(_fonts), encoding='utf-8')
print('OK: /tmp/fontface.txt rebuilt (%d @font-face blocks)' % len(_fonts))
r = subprocess.run([sys.executable, 'build_portal.py'], cwd=str(WORK), capture_output=True, text=True)
print(r.stdout.strip())
if r.returncode != 0:
    print(r.stderr)
    sys.exit(1)
_ph = (WORK / 'portal.html').read_text(encoding='utf-8')
assert 'id="pUser"' in _ph and 'id="pPass"' in _ph, 'new login inputs missing in portal.html'
assert '/api/portal/negotiate' in _ph, 'SSO call missing in portal.html'
assert 'id="nid"' not in _ph and 'id="phone"' not in _ph, 'old login inputs still in portal.html'
assert 'nationalId:nid' not in _ph, 'old login payload still in portal.html'
print('OK: portal.html rebuilt and verified')
print('patch_v238_fix3 OK (%s)' % MARK)
