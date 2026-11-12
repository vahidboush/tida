#!/usr/bin/env python3
"""Patch v2.4.2 (Go) — M6 portal login lockout + test. Anchor-based,
idempotent, fail-loud.

Scope (only this fix, per task):
  M6: portal login had only the 10/min per-IP rate limit; a lockout after
  repeated failures was missing (the admin login already has one:
  5 fails -> 60s lockout per IP, adminFailCheck/Note/Reset in main.go).
  This mirrors that pattern for /api/portal/login with a separate
  portalFails map (same adminFail type, same constants). The map is
  lazily initialised in portalFailNote so test servers built without
  the constructor cannot panic on the first failed login.

Usage: python3 apply_patch_v242_go.py
Exits non-zero on any anchor mismatch. Re-running is safe (skips applied).
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
WORK = U / 'work'

HELPERS = '''
// STABILITY-v2.4.2 (M6): portal login lockout, mirroring the admin lockout
// (adminFailCheck/adminFailNote/adminFailReset in main.go). 5 failed
// attempts from one IP lock portal login for 60 seconds. The map is
// lazily initialised: test servers built without the constructor must
// not panic on the first failed login.
func (s *server) portalFailCheck(ip string) bool {
\tf := s.portalFails[ip]
\tif f.until.IsZero() {
\t\treturn false
\t}
\tif time.Now().Before(f.until) {
\t\treturn true
\t}
\tdelete(s.portalFails, ip)
\treturn false
}

func (s *server) portalFailNote(ip string) {
\tif s.portalFails == nil {
\t\ts.portalFails = map[string]adminFail{}
\t}
\tf := s.portalFails[ip]
\tf.count++
\tif f.count >= adminMaxFails {
\t\tf.until = time.Now().Add(adminLockoutSecs * time.Second)
\t\tf.count = 0
\t}
\ts.portalFails[ip] = f
}

func (s *server) portalFailReset(ip string) {
\tdelete(s.portalFails, ip)
}
'''

TEST = '''
// STABILITY-v2.4.2 (M6): 5 failed portal logins lock the IP out; the 6th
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

# (path, old, new, expected_count)
REPS = [
    # ---- struct field + constructors ----
    (WORK / 'main.go',
     '\tadminFails  map[string]adminFail\n',
     '\tadminFails  map[string]adminFail\n\tportalFails map[string]adminFail\n', 1),
    (WORK / 'main.go',
     '\t\tadminFails:  map[string]adminFail{},\n',
     '\t\tadminFails:  map[string]adminFail{},\n\t\tportalFails: map[string]adminFail{},\n', 1),
    (WORK / 'store_test.go',
     '\t\tadminFails:  map[string]adminFail{},\n',
     '\t\tadminFails:  map[string]adminFail{},\n\t\tportalFails: map[string]adminFail{},\n', 1),
    # ---- handlePortalLogin: lockout check before credential lookup ----
    (WORK / 'portal.go',
     '\tvar body struct {\n\t\tNationalID    string `json:"nationalId"`',
     '\t// STABILITY-v2.4.2 (M6): portal login lockout — mirrors the admin\n'
     '\t// lockout (5 failed attempts -> 60s lockout per IP).\n'
     '\tif s.portalFailCheck(s.clientIP(r)) {\n'
     '\t\ts.audit("portal", "portal.login.locked", "ip="+s.clientIP(r))\n'
     '\t\twriteJSON(w, http.StatusTooManyRequests, map[string]any{"ok": false, "error": "locked_out", "messageFa": "به‌دلیل چند بار تلاش ناموفق، ورود برای یک دقیقه قفل شد."})\n'
     '\t\treturn\n'
     '\t}\n'
     '\tvar body struct {\n\t\tNationalID    string `json:"nationalId"`', 1),
    # ---- failure: note it ----
    (WORK / 'portal.go',
     '\tif user == nil {\n\t\ts.audit("portal", "portal.login.failed", "ip="+s.clientIP(r))',
     '\tif user == nil {\n\t\ts.audit("portal", "portal.login.failed", "ip="+s.clientIP(r))\n\t\ts.portalFailNote(s.clientIP(r))', 1),
    # ---- success: reset it ----
    (WORK / 'portal.go',
     '\ts.audit("portal:"+userID, "portal.login", "ip="+s.clientIP(r))',
     '\ts.portalFailReset(s.clientIP(r))\n\ts.audit("portal:"+userID, "portal.login", "ip="+s.clientIP(r))', 1),
    # ---- helpers, before portalTicketCodeRe ----
    (WORK / 'portal.go',
     '\nvar portalTicketCodeRe = regexp.MustCompile',
     HELPERS + '\nvar portalTicketCodeRe = regexp.MustCompile', 1),
]

fails = 0
for path, old, new, expected in REPS:
    text = path.read_text(encoding='utf-8')
    if new in text and old not in text:
        print(f'SKIP (already applied): {path.name}: {old[:60]!r}')
        continue
    count = text.count(old)
    if count != expected:
        print(f'FAIL: {path}: expected {expected}x {old[:70]!r}, found {count}x')
        fails += 1
        continue
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK: {path.name}: {old[:60]!r} ({count}x)')

# ---- append the Go test (idempotent) ----
tp = WORK / 'portal_test.go'
ttext = tp.read_text(encoding='utf-8')
if 'func TestPortalLoginLockout(' in ttext:
    print('SKIP (already applied): portal_test.go: TestPortalLoginLockout')
else:
    if not ttext.endswith('\n'):
        ttext += '\n'
    tp.write_text(ttext + TEST, encoding='utf-8')
    print('OK: portal_test.go: appended TestPortalLoginLockout')

if fails:
    print(f'{fails} replacement(s) FAILED — abort, files partially patched!')
    sys.exit(1)
print('apply_patch_v242_go.py: all replacements applied.')
