#!/usr/bin/env python3
# PATCH-V228-AD-LOCK-GO: one-way AD safety lock, server-side first.
# While the lock is ON, EVERY AD-write endpoint returns 403 «AD در حالت
# فقط‌خواندنی است». Reads stay open. Default ON: a fresh install (zero
# settings) and a new app version both lock, until the supervisor explicitly
# unlocks after the acceptance tests. Changing any AD connection setting
# re-locks automatically. Every lock/unlock is written to the audit log.
import re
def patch(path, reps):
    t = open(path, encoding='utf-8').read()
    for i, (old, new, n) in enumerate(reps, 1):
        c = t.count(old)
        assert c == n, f'{path} R{i}: expected {n}, found {c}: {old[:70]}'
        t = t.replace(old, new)
    open(path, 'w', encoding='utf-8').write(t)
    print(f'  {path}: {len(reps)} reps OK')

patch('work/ad.go', [
 # lock fields on the settings struct
 ("\tOUMap         map[string]string `json:\"ouMap\"` // app unit name -> OU DN in AD\n\tUpdatedAt     string            `json:\"updatedAt\"`",
  "\tOUMap         map[string]string `json:\"ouMap\"` // app unit name -> OU DN in AD\n\tUpdatedAt     string            `json:\"updatedAt\"`\n\tSafetyLock        bool   `json:\"safetyLock\"`        // v2.28-AD-SAFETY-LOCK: while true, every AD write is refused with 403\n\tSafetyLockVersion string `json:\"safetyLockVersion\"` // app version the lock was last unlocked for", 1),
 # the effective-lock rule + gate helper (after configured())
 ("""func (a adSettings) configured() bool {
\treturn a.Enabled && strings.TrimSpace(a.Host) != "" &&
\t\tstrings.TrimSpace(a.BindDN) != "" && a.EncPassword != ""
}""",
  """func (a adSettings) configured() bool {
\treturn a.Enabled && strings.TrimSpace(a.Host) != "" &&
\t\tstrings.TrimSpace(a.BindDN) != "" && a.EncPassword != ""
}

// قفل ایمنی AD: وقتی روشن است هیچ نوشتن در AD انجام نمی‌شود.
// The AD safety lock: while ON, every AD write is refused with 403.
// Default ON: a fresh install (zero settings, version "") and a new app
// version (version != appVersion) both lock, until the supervisor explicitly
// unlocks after the acceptance tests.
func adWritesLocked(st adSettings) bool {
\treturn st.SafetyLock || st.SafetyLockVersion != appVersion
}""", 1),
 # status exposes the lock state (no secrets)
 ("\t\t\"baseDN\": ad.BaseDN, \"bindDN\": ad.BindDN, \"ouMap\": ad.OUMap,\n\t\t\"ouMappedUnits\": len(ad.OUMap),",
  "\t\t\"baseDN\": ad.BaseDN, \"bindDN\": ad.BindDN, \"ouMap\": ad.OUMap,\n\t\t\"ouMappedUnits\": len(ad.OUMap),\n\t\t\"safetyLock\": adWritesLocked(ad), \"safetyLockVersion\": ad.SafetyLockVersion,", 1),
 # settings save: carry the lock fields from old (like EncPassword/EncSalt)
 ("\told := s.admin.AD\n\tst.EncPassword, st.EncSalt = old.EncPassword, old.EncSalt",
  "\told := s.admin.AD\n\tst.EncPassword, st.EncSalt = old.EncPassword, old.EncSalt\n\tst.SafetyLock, st.SafetyLockVersion = old.SafetyLock, old.SafetyLockVersion", 1),
 # settings save: any connection change re-locks (before s.admin.AD = st)
 ("\ts.admin.AD = st\n\tif err := s.saveAdminLocked(); err != nil {\n\t\twriteAdminErr(w, http.StatusInternalServerError, \"cannot save admin.json\")\n\t\treturn\n\t}\n\tlog.Printf(\"AD settings saved (enabled=%v host=%s baseDN=%s ouMap=%d)\", st.Enabled, st.Host, st.BaseDN, len(st.OUMap))",
  """// v2.28-AD-SAFETY-LOCK: changing any connection setting invalidates the
\t// unlock — the lock comes back ON until the supervisor re-accepts.
\touChanged := len(old.OUMap) != len(st.OUMap)
\tif !ouChanged {
\t\tfor k, v := range st.OUMap {
\t\t\tif old.OUMap[k] != v {
\t\t\t\touChanged = true
\t\t\t\tbreak
\t\t\t}
\t\t}
\t}
\tif old.Enabled != st.Enabled || old.Host != st.Host || old.Port != st.Port ||
\t\told.UseTLS != st.UseTLS || old.StartTLS != st.StartTLS || old.AllowInsecure != st.AllowInsecure ||
\t\told.BaseDN != st.BaseDN || old.BindDN != st.BindDN || req.Password != "" || ouChanged {
\t\tst.SafetyLock = true
\t}
\ts.admin.AD = st
\tif err := s.saveAdminLocked(); err != nil {
\t\twriteAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
\t\treturn
\t}
\tlog.Printf("AD settings saved (enabled=%v host=%s baseDN=%s ouMap=%d)", st.Enabled, st.Host, st.BaseDN, len(st.OUMap))""", 1),
])

# the safety-lock endpoint itself (after handleADSettings, before handleADTest)
t = open('work/ad.go', encoding='utf-8').read()
anchor = "// هندلر تست اتصال AD با تنظیمات داده‌شده.\n// Handler: test the AD connection with the given settings."
assert t.count(anchor) == 1, 'lock endpoint anchor not unique'
handler = """// هندلر قفل ایمنی AD (فقط سرپرست): روشن/بازکردن قفل یک‌طرفه.
// Handler: AD safety lock (supervisor only). Locking is one click, any time;
// unlocking records the current app version, so a version change re-locks.
func (s *server) handleADSafetyLock(w http.ResponseWriter, r *http.Request) {
\tif r.Method != http.MethodPost {
\t\twriteAdminErr(w, http.StatusMethodNotAllowed, "method not allowed")
\t\treturn
\t}
\tvar req struct {
\t\tToken  string `json:"token"`
\t\tLocked bool   `json:"locked"`
\t}
\tif err := json.NewDecoder(r.Body).Decode(&req); err != nil {
\t\twriteAdminErr(w, http.StatusBadRequest, "bad json")
\t\treturn
\t}
\ts.mu.Lock()
\tdefer s.mu.Unlock()
\tif !s.supTokenValid(req.Token, s.clientIP(r)) {
\t\twriteAdminErr(w, http.StatusUnauthorized, "not authorized")
\t\treturn
\t}
\tst := s.admin.AD
\tst.SafetyLock = req.Locked
\tif !req.Locked {
\t\tst.SafetyLockVersion = appVersion
\t}
\ts.admin.AD = st
\tif err := s.saveAdminLocked(); err != nil {
\t\twriteAdminErr(w, http.StatusInternalServerError, "cannot save admin.json")
\t\treturn
\t}
\tdetail := "unlocked"
\tif req.Locked {
\t\tdetail = "locked"
\t}
\ts.audit("sup", "ad-safety-lock", detail)
\twriteJSON(w, http.StatusOK, map[string]any{"ok": true, "safetyLock": adWritesLocked(st)})
}

"""
t = t.replace(anchor, handler + anchor)
open('work/ad.go', 'w', encoding='utf-8').write(t)
print('  work/ad.go: safety-lock endpoint OK')

# route
patch('work/main.go', [
 ('\tmux.HandleFunc("/api/ad/settings", s.withCORS(s.handleADSettings))',
  '\tmux.HandleFunc("/api/ad/settings", s.withCORS(s.handleADSettings))\n\tmux.HandleFunc("/api/ad/safety-lock", s.withCORS(s.handleADSafetyLock)) /*v2.28-AD-SAFETY-LOCK*/', 1),
])

# gate every AD-write handler: insert the lock check right after the
# configured() guard inside each handler's body.
LOCK_CHECK = """\tif adWritesLocked(st) {
\t\twriteAdminErr(w, http.StatusForbidden, "AD در حالت فقط‌خواندنی است")
\t\treturn
\t}
"""
WRITE_HANDLERS = [
    ('work/ad.go', 'handleADUserUpdate'),
    ('work/ad.go', 'handleADUserResetPassword'),
    ('work/ad_mgmt.go', 'handleADUserCreate'),
    ('work/ad_mgmt.go', 'handleADUserSetEnabled'),
    ('work/ad_mgmt.go', 'handleADUserUnlock'),
    ('work/ad_mgmt.go', 'handleADGroupChange'),
    ('work/ad_mgmt.go', 'handleADUsersBatch'),
]
for path, fn in WRITE_HANDLERS:
    t = open(path, encoding='utf-8').read()
    fi = t.find('func (s *server) ' + fn + '(')
    assert fi >= 0, f'{fn}: function not found in {path}'
    # the configured() guard inside this handler
    m = re.search(r'\tif !st\.configured\(\) \{\n\t\twriteAdminErr\(w, http\.StatusBadRequest, "AD not configured"\)\n\t\treturn\n\t\}\n', t[fi:])
    assert m, f'{fn}: configured() guard not found'
    ins = fi + m.end()
    t = t[:ins] + LOCK_CHECK + t[ins:]
    open(path, 'w', encoding='utf-8').write(t)
    print(f'  {path}: {fn} gated OK')
print('PATCH-V228-AD-LOCK-GO OK')
