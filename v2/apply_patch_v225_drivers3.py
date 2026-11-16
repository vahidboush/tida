#!/usr/bin/env python3
"""Follow-up to apply_patch_v225_drivers2.py (battery-1 re-run triage).

1. v2.25-PUSH-RACE (all 8 fixture drivers): the sup-login roster push is
   async (and an explicit pushRoster() call is un-awaited), while a
   roster/sync POST takes ~2s of server bcrypt; the fixture adds are fast
   and land first, making the pushes stale — the server keeps only the
   fixtures (v27 re-run: server roster n=2, waitFor-16 timed out). Fix:
   await a push in the renderer and confirm the server has the 14 seed
   entries BEFORE any fixture is added. Robust to every ordering: if the
   login push already landed the 14, the awaited push just re-posts them.
2. v27: the a05/a08 routing needs a role-op covering unit «مالی و اقتصادی»
   for the راهبر CC (v27-8) and the role-op assignee (v27-15) — that is
   R-P09 (آریا حسنی). v27-24 (the «کپی:» label) is a cascade of the empty
   CCs. Fixtures become R-P12/R-P22/R-P09, count 16 -> 17.

Idempotent (SKIP when the new text is already present), fail-loud.
Run from ~/workspace/kb-app/v2.
"""
import sys

OK = 0
SKIP = 0
FAIL = []


def rep(path, old, new, name):
    global OK, SKIP
    with open(path, encoding='utf-8') as f:
        text = f.read()
    if new in text:
        print('SKIP %s (%s)' % (path, name))
        SKIP += 1
        return
    if old not in text:
        FAIL.append('%s: %s (anchor missing)' % (path, name))
        return
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text.replace(old, new, 1))
    print('OK   %s (%s)' % (path, name))
    OK += 1


FIXTURE_COMMENT = "  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----"


def seed_block(tokvar, call, prefix, pre=''):
    if call == 'srvCall':
        read = "    const r = await srvCall('/api/admin/roster', null, %s);" % tokvar
    else:
        read = "    const r = await api('/api/admin/roster', %s);" % tokvar
    return ("""  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
%s  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
%s
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('%s seed roster pushed (14)', seedPushed);
""" % (pre, read, prefix))


D = 'driver/'

# ---- seed-push before the fixtures (one rep per driver) ----
rep(D + 'check-v27.js', FIXTURE_COMMENT,
    seed_block('tok', 'srvCall', 'v27') + FIXTURE_COMMENT, 'v27 seed-push')
rep(D + 'check-v29.js', FIXTURE_COMMENT,
    seed_block('tok', 'srvCall', 'V29') + FIXTURE_COMMENT, 'v29 seed-push')
rep(D + 'check-v210.js', FIXTURE_COMMENT,
    seed_block('tok', 'srvCall', 'V210') + FIXTURE_COMMENT, 'v210 seed-push')
rep(D + 'check-v211.js', FIXTURE_COMMENT,
    seed_block('tok', 'srvCall', 'V211') + FIXTURE_COMMENT, 'v211 seed-push')
rep(D + 'check-v216.js', FIXTURE_COMMENT,
    seed_block('supTok', 'srvCall', 'V216') + FIXTURE_COMMENT, 'v216 seed-push')
rep(D + 'check-v214.js', FIXTURE_COMMENT,
    seed_block('tok', 'srvCall', 'V214') + FIXTURE_COMMENT, 'v214 seed-push')
rep(D + 'check-v2.js', FIXTURE_COMMENT,
    seed_block('seedTok', 'srvCall', 'v2',
               pre="  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);\n")
    + FIXTURE_COMMENT, 'v2 seed-push')
rep(D + 'check-unified.js', FIXTURE_COMMENT,
    seed_block('seedTok', 'api', 'U2b',
               pre="  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);\n")
    + FIXTURE_COMMENT, 'unified seed-push')

# ---- v27: add R-P09 (role-op covering مالی و اقتصادی) ----
R_P09 = ('    { id: \'R-P09\', name: "آریا حسنی", roleId: \'role-op\', scopes: ["مالی و اقتصادی", "منطقه ۲", "خزانه‌داری", "بازرسی", "سیما، منظر و فضای سبز شهری"], resp: [] },')
rep(D + 'check-v27.js',
    '    { id: \'R-P22\', name: "نسرین هاشمی", roleId: \'role-net\', scopes: ["بازرسی", "فناوری اطلاعات و ارتباطات", "منطقه ۲"], resp: ["a08", "a09", "a10"] },',
    '    { id: \'R-P22\', name: "نسرین هاشمی", roleId: \'role-net\', scopes: ["بازرسی", "فناوری اطلاعات و ارتباطات", "منطقه ۲"], resp: ["a08", "a09", "a10"] },\n' + R_P09,
    'v27 fixture R-P09 added')
rep(D + 'check-v27.js',
    "check('v27-2b fixtures created (R-P12/R-P22)', fixturesOk);",
    "check('v27-2b fixtures created (R-P12/R-P22/R-P09)', fixturesOk);",
    'v27-2b name')
rep(D + 'check-v27.js',
    "return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 16;\n  }, 15000, 'roster sync to 16 entries');",
    "return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 17;\n  }, 15000, 'roster sync to 17 entries');",
    'v27 waitFor count 17')
rep(D + 'check-v27.js',
    "check('v27-3 roster synced to server (16 entries)', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 16,",
    "check('v27-3 roster synced to server (17 entries)', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 17,",
    'v27-3 count 17')

print()
print('OK=%d SKIP=%d FAIL=%d' % (OK, SKIP, len(FAIL)))
if FAIL:
    for f in FAIL:
        print('FAIL ' + f)
    sys.exit(1)
print('all reps applied')
