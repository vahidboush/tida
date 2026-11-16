#!/usr/bin/env python3
"""apply_patch_v225_roster.py — v2.25 item 21: realistic roster, test-op removed.

Replaces the pilot/test roster with 14 realistic people (username = national
ID) in THREE places, and removes the seeded test operator everywhere:
  1. work/template-v2.html — PILOT_ROSTER_V218 (rebuild source) + the rebuild
     dialog/function (no more "test-op survives" logic).
  2. pilot-data/roster.json — the demo seed injected into built-v2.html by
     build_v2.py (32 named demo operators -> 14 realistic, salted sha256 of
     '1234' each, like the old seed).
  3. work/main.go — seedTestOperator + TestOpRemoved + the server-side pin
     in the roster sync handler (a push now fully replaces the server roster).

mustChange DECISION (deliberate, reconciles REPORT §42): the seed and the
rebuild both keep mustChange=false — the same convention as every seed
before. mustChange=true would open the force-change dialog INSTEAD of
unlocking on every roster login (template: openAdminForceChange on
r.mustChange), so every driver loginAs (UI dialog, waits for admin.level)
would fail; making it true needs a loginAs rewrite + password rotation in
~10 drivers. The supervisor-must-change-before-production warning stays in
the rebuild dialog. If mustChange=true is wanted later, it needs that
driver work first — see REPORT §42.

Anchor-based, idempotent, fail-loud. Run from ~/workspace/kb-app/v2:
    python3 apply_patch_v225_roster.py
"""
import hashlib
import json
import pathlib
import re
import secrets
import sys

ROOT = pathlib.Path(__file__).resolve().parent
KB = ROOT.parent
TPL = ROOT / 'work' / 'template-v2.html'
MAIN_GO = ROOT / 'work' / 'main.go'
BUILD = ROOT / 'build_v2.py'
RUNV2 = ROOT / 'run-v2.sh'
ROSTER_JSON = ROOT / 'pilot-data' / 'roster.json'
REF = KB / 'v2.25-REALISTIC-ROSTER.json'

OK = 0


def rep(path, old, new, count=1, tag=''):
    global OK
    t = path.read_text(encoding='utf-8')
    if new == '':
        # Deletion: SKIP only when the old text is already gone.
        if old not in t:
            print(f'SKIP {path.name} {tag}')
            return
        path.write_text(t.replace(old, new), encoding='utf-8')
        OK += 1
        print(f'OK   {path.name} {tag}')
        return
    if new in t:
        print(f'SKIP {path.name} {tag}')
        return
    n = t.count(old)
    assert n == count, f'{path.name} {tag}: expected {count} x {old[:70]!r}, found {n}'
    path.write_text(t.replace(old, new), encoding='utf-8')
    OK += 1
    print(f'OK   {path.name} {tag}')


def rep_re(path, pattern, new, tag=''):
    """Regex replace (single match) — only for the generated roster array."""
    global OK
    t = path.read_text(encoding='utf-8')
    if new in t:
        print(f'SKIP {path.name} {tag}')
        return
    m = list(re.finditer(pattern, t, re.S))
    assert len(m) == 1, f'{path.name} {tag}: expected 1 match, found {len(m)}'
    path.write_text(t[:m[0].start()] + new + t[m[0].end():], encoding='utf-8')
    OK += 1
    print(f'OK   {path.name} {tag}')


# ================= reference roster (14 realistic people) =================
ref = json.loads(REF.read_text(encoding='utf-8'))
people = ref['people']
assert len(people) == 14, f'expected 14 people, got {len(people)}'
for p in people:
    assert len(p['nationalId']) == 10 and p['nationalId'].isdigit()
    assert p['username'] == p['nationalId'] == p['id']
assert len({p['nationalId'] for p in people}) == 14

# All 28 unit names, from the template's DEFAULT_UNITS (same source the
# rebuild uses via allUnits()).
tpl_text = TPL.read_text(encoding='utf-8')
m = re.search(r'const DEFAULT_UNITS = \[(.*?)\];', tpl_text, re.S)
assert m, 'DEFAULT_UNITS not found in template'
ALL_UNITS = re.findall(r"n:\s*'([^']+)'", m.group(1))
assert len(ALL_UNITS) == 28, f'expected 28 units, got {len(ALL_UNITS)}'

# ================= 2. pilot-data/roster.json (the seed) =================
new_roster = []
for p in people:
    salt = secrets.token_hex(16)
    h = hashlib.sha256((salt + '\n' + '1234').encode()).hexdigest()
    new_roster.append({
        'id': p['nationalId'],
        'name': p['name'],
        'salt': salt,
        'hash': h,
        'mustChange': False,
        'username': p['nationalId'],
        'roleId': p['roleId'],
        'scopes': list(ALL_UNITS) if p['roleId'] in ('role-op', 'role-net', 'role-sw') else [],
        'responsibilities': [],
        'departmentId': p.get('departmentId') or '',
    })
old_roster = json.loads(ROSTER_JSON.read_text(encoding='utf-8'))
if [e['username'] for e in old_roster] == [p['nationalId'] for p in people]:
    print('SKIP pilot-data/roster.json already realistic (14 national-ID usernames)')
else:
    ROSTER_JSON.write_text(
        json.dumps(new_roster, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    OK += 1
    print(f'OK   pilot-data/roster.json rewritten: {len(old_roster)} demo entries -> 14 realistic')

# The header comment above PILOT_ROSTER_V218 still described the old demo
# seed (32 entries + test-op) and the server pin — both gone in v2.25.
rep(TPL, """/* ---- pilot roster rebuild (v2.18-PILOT-ROSTER) ---- */
// بازسازی roster پایلوت (مورد ۶ از لیست ۱۱تایی): سرپرست با یک دکمه همه
// راهبر/کارشناس‌های ساخته‌شده را پاک می‌کند و roster پایلوت ۱۴ نفره را
// می‌سازد — نام کاربری مثل test-op، رمز همه ۱۲۳۴، اسم‌ها جای‌نگهدار.
// The demo seed roster (pilot-data/roster.json, 32 entries + the seeded
// test-op = 33) is NOT touched: it stays the test baseline for the old
// drivers. This rebuild only replaces the LIVE roster on this server, and
// the server-pinned test operator always survives it (roster/sync pins
// Test entries). Scopes default to every unit (v2.17: empty scopes mean NO
// coverage, so an empty scope would leave the pilot accounts blind); the
// supervisor narrows them later in settings. Responsibilities stay empty;
// the supervisor assigns them per person.""",
    """/* ---- pilot roster rebuild (v2.18-PILOT-ROSTER) ---- */
// بازسازی roster پایلوت (مورد ۶ از لیست ۱۱تایی): سرپرست با یک دکمه همه
// راهبر/کارشناس‌های ساخته‌شده را پاک می‌کند و roster پایلوت ۱۴ نفره را
// می‌سازد — نام کاربری = کد ملی، رمز همه ۱۲۳۴، نام‌ها واقع‌نما.
// v2.25: the demo seed (pilot-data/roster.json) is the SAME 14 realistic
// people now — the rebuild replaces the LIVE roster with them, and no test
// operator is seeded or pinned anywhere anymore. Scopes default to every
// unit (v2.17: empty scopes mean NO coverage, so an empty scope would leave
// the pilot accounts blind); the supervisor narrows them later in settings.
// Responsibilities stay empty; the supervisor assigns them per person.""",
    tag='rebuild header comment')

# ================= 1. template: PILOT_ROSTER_V218 =================
new_array = ('/* v2.25-REALISTIC-ROSTER (item 21): the pilot roster is now 14 '
             'realistic people — username = national ID (10 random digits with '
             'a valid check digit; replace with the real staff codes before '
             'production use). Temp password 1234 for all (mustChange=false — '
             'same convention as every seed before; the supervisor must change '
             'passwords before production use). */\n'
             'const PILOT_ROSTER_V218 = [\n' +
             ''.join(f"  {{ username: '{p['nationalId']}', name: '{p['name']}', roleId: '{p['roleId']}' }},\n"
                     for p in people) + '];')
rep_re(TPL, r"const PILOT_ROSTER_V218 = \[.*?\];", new_array, tag='PILOT_ROSTER_V218 realistic')

rep(TPL, "const PILOT_ROSTER_PASSWORD_V218 = '1234'; /* v2.18-PILOT-ROSTER: pilot password, same convention as the test operator; the supervisor MUST change these before production use. */",
    "const PILOT_ROSTER_PASSWORD_V218 = '1234'; /* v2.25-REALISTIC-ROSTER: temp password for the realistic roster; the supervisor MUST change these before production use. */",
    tag='roster password comment')

# Rebuild dialog: no test-op is kept anymore.
rep(TPL, """function openPilotRebuildDialog() {
  const kept = admin.roster.filter(r => r.test).length;
  const removed = admin.roster.length - kept;
  openAdminDlg('بازسازی roster پایلوت',
    '<p>همه راهبر/کارشناس‌های فعلی (' + faNum(removed) + ' نفر) پاک می‌شوند و roster پایلوت ۱۴ نفره ساخته می‌شود' + (kept ? '؛ راهبر تستی (test-op) سر جایش می‌ماند.' : '.') + '</p>' +""",
    """function openPilotRebuildDialog() {
  const removed = admin.roster.length;
  openAdminDlg('بازسازی roster پایلوت',
    '<p>همه راهبر/کارشناس‌های فعلی (' + faNum(removed) + ' نفر) پاک می‌شوند و roster پایلوت ۱۴ نفره ساخته می‌شود.</p>' +""",
    tag='rebuild dialog kept/test-op')

rep(TPL, """    '<p class="hint">رمز همه ۱۲۳۴ است (مثل راهبر تستی) و موقع اولین ورود عوض نمی‌شود. محدوده همه: همه واحدها؛ مسئولیت‌ها خالی‌اند — سرپرست بعداً از همین صفحه تنظیمشان می‌کند.</p>' +""",
    """    '<p class="hint">رمز همه ۱۲۳۴ است و موقع اولین ورود عوض نمی‌شود. محدوده همه: همه واحدها؛ مسئولیت‌ها خالی‌اند — سرپرست بعداً از همین صفحه تنظیمشان می‌کند.</p>' +""",
    tag='rebuild dialog hint')

# rebuildPilotRoster: drop the kept-test-entries logic + the pin comment.
rep(TPL, """async function rebuildPilotRoster() {
  /* Builds the 14 pilot entries (client-hashed 1234, like addAdmin) and
     pushes the whole roster; the server bcrypt-stores the hashes on sync
     and pins the test operator. */
  const units = allUnits();
  const kept = admin.roster.filter(r => r.test);
  const removed = admin.roster.length - kept.length;""",
    """async function rebuildPilotRoster() {
  /* Builds the 14 pilot entries (client-hashed 1234, like addAdmin) and
     pushes the whole roster; the server bcrypt-stores the hashes on sync.
     v2.25: no test operator is seeded or pinned anymore — the rebuild
     replaces the whole roster. */
  const units = allUnits();
  const removed = admin.roster.length;""",
    tag='rebuildPilotRoster kept')

rep(TPL, """  admin.roster = kept.concat(entries);
  const pushed = await pushRoster();
  /* v2.18-PILOT-ROSTER: re-fetch right after the push — the server pins
     the seeded test operator, which this machine never had locally, so
     without this the roster list hides test-op until the next login.
     Best-effort: a sync failure never breaks the rebuild toast. */""",
    """  admin.roster = entries;
  const pushed = await pushRoster();
  /* v2.18-PILOT-ROSTER: re-fetch right after the push so the roster list
     shows the server state at once. Best-effort: a sync failure never
     breaks the rebuild toast. */""",
    tag='rebuildPilotRoster push')

rep(TPL, """  logChange('edit', 'roster', 'roster پایلوت', 'بازسازی شد • ' + faNum(removed) + ' راهبر/کارشناس قبلی پاک شدند • ۱۴ حساب پایلوت ساخته شد (نام کاربری مثل test-op، رمز ۱۲۳۴)' + (pushed ? ' • روی سرور ثبت شد' : ' • فقط محلی (روی سرور ثبت نشد)'), {});""",
    """  logChange('edit', 'roster', 'roster پایلوت', 'بازسازی شد • ' + faNum(removed) + ' راهبر/کارشناس قبلی پاک شدند • ۱۴ حساب پایلوت ساخته شد (نام کاربری = کد ملی، رمز ۱۲۳۴)' + (pushed ? ' • روی سرور ثبت شد' : ' • فقط محلی (روی سرور ثبت نشد)'), {});""",
    tag='rebuild logChange')

rep(TPL, "  window.__rosterPickId = 'op-1';",
    "  window.__rosterPickId = '1149495006'; /* v2.25-REALISTIC-ROSTER: first operator (national ID) */",
    tag='rosterPickId')

# Item 19 follow-up: the radius comment still said "normal 3px".
rep(TPL, "var(--radius) (normal 3px / round 12px / sharp 0)",
    "var(--radius) (normal 12px / round 12px / sharp 0)",
    tag='radius comment normal 12px')

# ================= 3. main.go: remove the seeded test operator =================
rep(MAIN_GO, """const (
\t// v2.13-TEST-OP: seeded test-operator identity (username + password).
\t// Same "1234" convention as the supervisor pilot; the supervisor must
\t// disable or remove it before production use (see REPORT §30).
\ttestOpUsername = "test-op"
\ttestOpPassword = "1234"
)

// seedTestOperator appends the test operator to a (once) and reports whether
// it did. The password is a real one (bcrypt of the salted client hash), so
// the account logs in exactly like any operator; it is marked Test so the
// roster/sync handler pins it server-side and the client shows its badge.
// Seeding the test operator (username test-op, password 1234).
func seedTestOperator(a *adminCreds) bool {
\tif a.TestOpRemoved {
\t\treturn false
\t}
\tfor _, e := range a.Roster {
\t\tif e.Test || e.Username == testOpUsername || e.ID == testOpUsername {
\t\t\treturn false
\t\t}
\t}
\tsalt, err := newHexKey()
\tif err != nil {
\t\treturn false
\t}
\tsalt = salt[:32]
\tclientHash := sha256HexString(salt + "\\n" + testOpPassword)
\tbh, err := storePasswordHash(clientHash)
\tif err != nil {
\t\treturn false
\t}
\ta.Roster = append(a.Roster, adminRosterEntry{
\t\tID: testOpUsername, Name: "راهبر تستی", Salt: salt, Hash: bh,
\t\tMustChange: false, Username: testOpUsername, RoleID: "role-op",
\t\tScopes: []string{}, Test: true,
\t})
\treturn true
}
""", "", tag='remove seedTestOperator + consts')

rep(MAIN_GO, """\t// v2.13-TEST-OP: seed the test operator on the server (like the
\t// supervisor pilot, it lives in admin.json, not in any browser cache) so
\t// operator login can be tested from any machine. Seeded once: if the
\t// supervisor removes it, TestOpRemoved stops it coming back. The roster
\t// version is NOT bumped — a bumped version would make the client's
\t// pilot-roster push look stale and wipe the pilot roster on first sync.
\tseededTestOp := seedTestOperator(&a)
\ts.admin = a
\tif (a.ADKeySeed != "" && a.AD.EncPassword != "") || keysNew || seededTestOp {""",
    """\t// v2.25-REALISTIC-ROSTER (item 21): no test operator is seeded
\t// anymore — the roster comes from the realistic seed (national-ID
\t// usernames) pushed by the client on first sync.
\ts.admin = a
\tif (a.ADKeySeed != "" && a.AD.EncPassword != "") || keysNew {""",
    tag='remove seed call in loadAdmin')

rep(MAIN_GO, """\tTestOpRemoved bool               `json:"testOpRemoved"` /*v2.13-TEST-OP: the supervisor removed the seeded test operator; loadAdmin must not re-seed it.*/
""", "", tag='remove TestOpRemoved field')

rep(MAIN_GO, """\t\tif e.ID == req.AdminID {
\t\t\t// v2.13-TEST-OP: removing the seeded test operator must stick —
\t\t\t// set the flag so loadAdmin never re-seeds it on restart.
\t\t\tif e.Test {
\t\t\t\ts.admin.TestOpRemoved = true
\t\t\t}
\t\t\tfound = true""",
    """\t\tif e.ID == req.AdminID {
\t\t\tfound = true""",
    tag='remove TestOpRemoved set on delete')

rep(MAIN_GO, """\t// (v2.24-ROSTER-LOCK: the bcrypt loop moved above s.mu.Lock().)
\t// v2.13-TEST-OP: server-pinned — a push that does not carry the test
\t// operator (e.g. a stale client) must not wipe it from the server.
\tfor _, e := range s.admin.Roster {
\t\tif !e.Test {
\t\t\tcontinue
\t\t}
\t\tfound := false
\t\tfor _, ne := range req.Roster {
\t\t\tif ne.ID == e.ID {
\t\t\t\tfound = true
\t\t\t\tbreak
\t\t\t}
\t\t}
\t\tif !found {
\t\t\treq.Roster = append(req.Roster, e)
\t\t}
\t}
\ts.admin.Roster = req.Roster""",
    """\t// (v2.24-ROSTER-LOCK: the bcrypt loop moved above s.mu.Lock().)
\t// v2.25-REALISTIC-ROSTER: no server pin anymore — a push fully replaces
\t// the server roster (the seeded test operator is gone).
\ts.admin.Roster = req.Roster""",
    tag='remove server pin in roster sync')

rep(MAIN_GO, """\t\t// v2.13-TEST-OP (G11): the hash may be a bcrypt-stored server
\t\t// credential — handleAdminRosterSync fills empty pushed hashes from
\t\t// its own stored entry, and the stored form is bcrypt (see
\t\t// storePasswordHash), not 64-hex. Rejecting it made every roster
\t\t// push that carried the seeded test-op fail with 400, so renames
\t\t// and removals never reached the server (v212 driver V212-18/21).""",
    """\t\t// (G11): the hash may be a bcrypt-stored server credential —
\t\t// handleAdminRosterSync fills empty pushed hashes from its own
\t\t// stored entry, and the stored form is bcrypt (see storePasswordHash),
\t\t// not 64-hex. Rejecting it made every roster push that carried a
\t\t// server-stored entry fail with 400, so renames and removals never
\t\t// reached the server (v212 driver V212-18/21).""",
    tag='validRosterEntry comment')

# ================= build_v2.py + run-v2.sh comments =================
rep(BUILD, "tpl.replace(c, 'roster: ' + roster + ', /*v2: pilot roster (31, passwords 1234) */')",
    "tpl.replace(c, 'roster: ' + roster + ', /*v2.25: realistic roster (14, passwords 1234) */')",
    tag='build_v2 roster comment')

rep(RUNV2, """  # v2.18: pilot roster rebuild (14 accounts, usernames like test-op,
  # password 1234) + ablagh prompt after «کاربر تازه».""",
    """  # v2.18: pilot roster rebuild (14 accounts, usernames are national IDs,
  # password 1234) + ablagh prompt after «کاربر تازه».""",
    tag='run-v2.sh v218 comment')

print(f'\nDONE apply_patch_v225_roster.py — {OK} reps applied')
