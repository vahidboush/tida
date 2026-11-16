#!/usr/bin/env python3
"""Rewrite v2.28 driver assertions that depended on the deleted pilot roster.
- The 14 test accounts now come from the driver-side fixture
  (driver/test-roster-14.json, seeded onto the test server by setup_server);
  the shipped app has no roster seed, so the client roster starts EMPTY and
  is pulled from the server after login (store.init -> syncWithServer).
- Every rebuild click (adminPilotRebuildBtn / v218PilotConfirm) is replaced
  by a wait for the client roster pull (admin.roster.length === 14).
- Built-HTML asserts that expected the roster are inverted (must NOT embed).
Fail-loud: every pattern must match exactly once.
Usage: python3 patch_v228_drivers.py
"""
import sys

def rep(path, old, new, count=1):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    n = text.count(old)
    if n != count:
        print('FAIL %s: pattern found %d times, expected %d:\n%s' % (path, n, count, old[:160]))
        sys.exit(1)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text.replace(old, new))
    print('ok %s' % path)

D = 'driver/'

# ================= check-unified.js =================
rep(D + 'check-unified.js',
"""  check('U0 baseline pilot: 33/28/30/133/100/56/17 + 15 tickets + 20 servers + 24 neteq + 14 roster + 8 posts + 6 roles + 6 cats', // v2.4: +role-guest, +R-GUEST
    b.entries === 33 && b.lessons === 28 && b.deliveries === 30 && b.items === 133 && b.users === 100 && b.quiz === 56 && b.catalog === 17 && b.tickets === 15 && b.servers === 20 && b.neteq === 24 && b.roster === 14 && b.posts === 8 && b.roles === 6 && b.cats === 6, JSON.stringify(b));""",
"""  check('U0 baseline pilot: 33/28/30/133/100/56/17 + 15 tickets + 20 servers + 24 neteq + 0 roster (clean client; the 14 test accounts live on the server fixture) + 8 posts + 6 roles + 6 cats', // v2.4: +role-guest, +R-GUEST
    b.entries === 33 && b.lessons === 28 && b.deliveries === 30 && b.items === 133 && b.users === 100 && b.quiz === 56 && b.catalog === 17 && b.tickets === 15 && b.servers === 20 && b.neteq === 24 && b.roster === 0 && b.posts === 8 && b.roles === 6 && b.cats === 6, JSON.stringify(b));""")

rep(D + 'check-unified.js',
"""  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await api('/api/admin/roster', seedTok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('U2b seed roster pushed (14)', seedPushed);""",
"""  // v2.28-TEST-ROSTER: the client starts with an EMPTY roster (no pilot seed
  // in the built HTML) — the 14 test accounts live only on the test server,
  // seeded by setup_server (driver/test-roster-14.json via seed-test-roster.js).
  // The sup-login pushRoster() below sends the empty client roster (v0); the
  // server rejects it as stale and keeps the 14. The background store.init()
  // after login then pulls the 14 into the client (syncWithServer) — wait for
  // BOTH sides to be 14 before any fixture is added, so later checks that
  // read admin.roster do not race the pull.
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await api('/api/admin/roster', seedTok);
    if (!(r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14)) return false;
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'server + client roster are 14');
  check('U2b server roster is the 14 test accounts + client pulled them', seedPushed);""")

# ================= check-v2.js =================
rep(D + 'check-v2.js',
"""  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, seedTok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('v2 seed roster pushed (14)', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via /api/admin/roster/add with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).""",
"""  // v2.28-TEST-ROSTER: the client starts with an EMPTY roster (no pilot seed
  // in the built HTML) — the 14 test accounts live only on the test server
  // (setup_server fixture). The pushRoster() below sends the empty client
  // roster (v0); the server rejects it as stale and keeps the 14. Wait for
  // BOTH sides to be 14 before any fixture is added (the background
  // store.init() after login pulls the 14 into the client).
  const seedTok = await ev(`(function(){ return admin.token || ''; })()`);
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, seedTok);
    if (!(r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14)) return false;
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'server + client roster are 14');
  check('v2 server roster is the 14 test accounts + client pulled them', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The server fixture has scoped operators, but not these exact old ones;
  // this driver creates its own fixtures via /api/admin/roster/add with the
  // EXACT old scopes/responsibilities (deterministic gen_pilot.py seed,
  // driver/tmp-genpilot/roster.json).""")

# ================= rebuild-click blocks: v219 / v220 / v221 / v222 =================
PULL_WAIT = """  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the client pulled them on login. Wait for the pull. ----
  const rosterPulled = await waitFor(async () => {
    const n = await ev(`(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'client roster pulled (14)');"""

for (f, num, why) in [
    ('check-v219.js', 'V219-6', 'so 1149495006 exists'),
    ('check-v220.js', 'V220-6', 'so 1149495006/1753895707/3033414540 exist'),
    ('check-v221.js', 'V221-6', 'so 1753895707/3033414540 exist'),
    ('check-v222.js', 'V222-6', 'so 1753895707/3033414540 exist'),
]:
    rep(D + f,
"""  // ---- rebuild the pilot roster (v2.18 flow) %s ----
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuiltToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'pilot rebuild toast');
  check('%s pilot roster rebuild completes (toast)', rebuiltToast);""" % (why, num),
"""  // ---- rebuild the pilot roster (v2.18 flow) %s ----
  await openRosterSettings();
%s
  check('%s test roster pulled from server fixture (14)', rosterPulled);""" % (why, PULL_WAIT, num))

# ================= check-v220-shots.js =================
rep(D + 'check-v220-shots.js',
"""  // ---- rebuild the pilot roster (v2.18 flow) so the coordination row has names ----
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'pilot rebuild toast');
  check('SHOTS-3 pilot roster rebuild completes', rebuilt);""",
"""  // ---- v2.28: no pilot rebuild — the 14 test accounts come from the server
  // fixture (setup_server); the coordination row gets its names from the pull. ----
  await openRosterSettings();
%s
  check('SHOTS-3 test roster pulled from server fixture (14)', rosterPulled);""" % PULL_WAIT)

# ================= check-v224.js =================
rep(D + 'check-v224.js',
"""  // The fresh server is seeded with the 14-person realistic roster — 3033414540
  // does not exist until the pilot roster is rebuilt (v218 pattern).
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuiltToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'pilot rebuild toast');
  check('V224-12b pilot roster rebuilt (3033414540 exists now)', rebuiltToast);""",
"""  // v2.28: the 14 test accounts come from the server fixture (setup_server) —
  // no rebuild. Open the roster settings and wait for the client pull.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  const rosterPulled = await waitFor(async () => {
    const has = await ev(`(function(){ return admin.roster.some(function(r){ return r.username === '3033414540'; }); })()`);
    return has === true;
  }, 30000, '3033414540 in client roster');
  check('V224-12b test roster pulled from server fixture (3033414540 exists now)', rosterPulled);""")

print('PART 1 DONE')

# ================= check-v225.js / check-v227.js =================
for (f, num) in [('check-v225.js', 'V225'), ('check-v227.js', 'V227')]:
    rep(D + f,
"""  check('%s-8 built HTML embeds the realistic roster (1149495006)', built.indexOf('1149495006') >= 0);""" % num,
"""  check('%s-8 built HTML does NOT embed the test roster (1149495006)', built.indexOf('1149495006') < 0);""" % num)
    rep(D + f,
"""  // ---- item 21: rebuild the pilot roster (v218 flow), then verify ----
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('toast').textContent=''; document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuiltToast = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  check('%s-18 pilot roster rebuild completes (toast)', rebuiltToast);
  await sleep(1000);""" % num,
"""  // ---- item 21 (v2.28): no pilot rebuild — the 14 test accounts come from the
  // server fixture; winB pulls them on login. Wait for the pull, then verify. ----
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const rosterPulled = await waitFor(async () => {
    const n = await ev(winB, `(function(){ return admin.roster.length; })()`);
    return n === 14;
  }, 30000, 'winB client roster pulled (14)');
  check('%s-18 test roster pulled from server fixture (14)', rosterPulled);
  await sleep(1000);""" % num)

# ================= check-v243.js / check-v244.js =================
for f in ['check-v243.js', 'check-v244.js']:
    rep(D + f,
"""const PILOT_ROSTER = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/pilot-data/roster.json', 'utf-8'));""",
"""const TEST_ROSTER = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/driver/test-roster-14.json', 'utf-8'));
const TEST_ACCOUNTS = TEST_ROSTER.accounts; /* v2.28: the 14 test accounts live only in this driver-side fixture (seeded onto the test server by setup_server); the shipped app has no roster seed. */
const testScopes = e => (e.scopes === 'ALL_UNITS' ? TEST_ROSTER.units : e.scopes);""")
    rep(D + f,
"""  // The sup login pushes the seeded roster to the fresh server; wait for it.""",
"""  // v2.28: the 14 test accounts are seeded on the test server by setup_server;
  // the sup login only pulls them into the client — wait for the server side.""")
    rep(D + f,
"""PILOT_ROSTER.every(function(e){ return r.body.roster.some(function(x){ return x.id === e.id; }); })""",
"""TEST_ACCOUNTS.every(function(e){ return r.body.roster.some(function(x){ return x.id === e.id; }); })""")

rep(D + 'check-v243.js',
"""  check('V243-8 authenticated GET /api/admin/roster: 200 + 32 entries', pushed, 'roster pushed by sup login');""",
"""  check('V243-8 authenticated GET /api/admin/roster: 200 + 14 entries', pushed, 'roster from the test fixture');""")
rep(D + 'check-v243.js',
"""    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length >= 32 && TEST_ACCOUNTS.every""",
"""    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length >= 14 && TEST_ACCOUNTS.every""")
rep(D + 'check-v243.js',
"""  const op = await loginAs('وحید اصفهانی', '1234', 'op');
  const expected = PILOT_ROSTER.find(e => e.id === 'R-P02');
  check('V243-28 fresh-machine operator login by username (server-resolved)', op.level === 'op' && op.accountId === 'R-P02', JSON.stringify(op));
  check('V243-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(expected.scopes), 'scopes=' + JSON.stringify(op.scopes));
  const synced = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({n: (admin.roster || []).length, hasSalt: !!((admin.roster || []).find(function(r){ return r.id === 'R-P02'; }) || {}).salt}); })()`);
    return s.n >= 32 && s.hasSalt === true;
  }, 15000, 'roster sync after operator login');
  check('V243-30 after operator login: roster synced (32) + entry has salt', synced, 'roster synced with token');""",
"""  // v2.28: the old R-P02 demo operator is gone with the pilot roster; the
  // fixture's realistic operator (2442925281, role-op, all 28 units) is the
  // fresh-machine login subject now — same assertions, real account.
  const op = await loginAs('2442925281', '1234', 'op');
  const expected = TEST_ACCOUNTS.find(e => e.id === '2442925281');
  check('V243-28 fresh-machine operator login by username (server-resolved)', op.level === 'op' && op.accountId === '2442925281', JSON.stringify(op));
  check('V243-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(testScopes(expected)), 'scopes=' + JSON.stringify(op.scopes));
  const synced = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({n: (admin.roster || []).length, hasSalt: !!((admin.roster || []).find(function(r){ return r.id === '2442925281'; }) || {}).salt}); })()`);
    return s.n >= 14 && s.hasSalt === true;
  }, 15000, 'roster sync after operator login');
  check('V243-30 after operator login: roster synced (14) + entry has salt', synced, 'roster synced with token');""")

rep(D + 'check-v244.js',
"""  const expected = PILOT_ROSTER.find(e => e.id === '2442925281');""",
"""  const expected = TEST_ACCOUNTS.find(e => e.id === '2442925281');""")
rep(D + 'check-v244.js',
"""  check('V244-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(expected.scopes), 'scopes=' + JSON.stringify(op.scopes));""",
"""  check('V244-29 operator identity from server: role + scopes applied', op.roleId === 'role-op' && JSON.stringify(op.scopes) === JSON.stringify(testScopes(expected)), 'scopes=' + JSON.stringify(op.scopes));""")

# ================= check-v218.js =================
rep(D + 'check-v218.js',
"""// check-v218.js — v2.18: pilot roster rebuild (item 6) + ablagh prompt (item 8).
// - Item 6: supervisor-only «بازسازی roster پایلوت» replaces the LIVE roster
//   with 14 realistic accounts (username = national ID, password 1234).
//   The demo seed (pilot-data/roster.json) is the SAME 14 people now (v2.25);
//   no test operator exists or survives the rebuild.
// - Item 8: after «کاربر تازه» the supervisor is asked to register the
//   ablagh too — «ثبت ابلاغ» opens the ablagh form prefilled, «فعلا نه»
//   logs the refusal in the audit log. No prompt on edit.
// - Every one of the 14 pilot accounts logs in through the real UI dialog.""",
"""// check-v218.js — v2.18 (v2.28 rewrite): test roster (item 6) + ablagh prompt (item 8).
// - Item 6 (v2.28): NO pilot roster, NO rebuild — the 14 test accounts live
//   only in the driver-side fixture (driver/test-roster-14.json, seeded onto
//   the test server by setup_server). The client starts with an empty roster
//   and pulls the 14 on login; this driver verifies the pull, the absence of
//   any rebuild UI in the app, and that the built HTML embeds no account.
// - Item 8: after «کاربر تازه» the supervisor is asked to register the
//   ablagh too — «ثبت ابلاغ» opens the ablagh form prefilled, «فعلا نه»
//   logs the refusal in the audit log. No prompt on edit.
// - Every one of the 14 test accounts logs in through the real UI dialog.""")
rep(D + 'check-v218.js',
"""  check('V218-3 built HTML embeds the realistic seed roster (1149495006)', built.indexOf('1149495006') >= 0);
  check('V218-4 built HTML has the pilot roster + ablagh prompt code', built.indexOf('PILOT_ROSTER_V218') >= 0 && built.indexOf('v218AskAblagh') >= 0 && built.indexOf('adminPilotRebuildBtn') >= 0);""",
"""  check('V218-3 built HTML does NOT embed the test roster (1149495006)', built.indexOf('1149495006') < 0);
  check('V218-4 built HTML has the ablagh prompt code, no pilot roster / rebuild button', built.indexOf('PILOT_ROSTER_V218') < 0 && built.indexOf('v218AskAblagh') >= 0 && built.indexOf('adminPilotRebuildBtn') < 0);""")
rep(D + 'check-v218.js',
"""  // The fresh server seeds the realistic roster; sync once so the settings
  // dropdown lists all 14 operators.""",
"""  // v2.28: the test server is seeded with the 14 test accounts (fixture);
  // sync once so the settings dropdown lists all 14 operators.""")
rep(D + 'check-v218.js',
"""  check('V218-8 realistic roster seeded on the fresh server (14)', roster.length === 14, 'n=' + roster.length);""",
"""  check('V218-8 test roster seeded on the fresh server (14)', roster.length === 14, 'n=' + roster.length);""")
rep(D + 'check-v218.js',
"""  // ---- item 6: rebuild the pilot roster from the settings UI ----
  await openRosterSettings();
  const dd0 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); return JSON.stringify({ opts: sel ? sel.options.length : -1, hasBtn: !!document.getElementById('adminPilotRebuildBtn') }); })()`);
  check('V218-9 roster dropdown lists all 14 realistic operators + rebuild button exists', dd0.opts === 14 && dd0.hasBtn === true, JSON.stringify(dd0));
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const dlg = await evj(`(function(){ var d = document.getElementById('adminDlg'); var t = document.getElementById('adminDlgTitle'); var b = document.getElementById('adminDlgBody'); return JSON.stringify({ open: d ? !!d.open : false, title: t ? t.textContent : '', hasFirstOp: b ? b.innerHTML.indexOf('1149495006') >= 0 : false, hasTable: b ? b.innerHTML.indexOf('snipe-mini') >= 0 : false, hasConfirm: !!document.getElementById('v218PilotConfirm') }); })()`);
  check('V218-10 rebuild confirm dialog opens, lists the 14 pilot accounts', dlg.open === true && dlg.title.indexOf('بازسازی roster پایلوت') >= 0 && dlg.hasFirstOp === true && dlg.hasTable === true && dlg.hasConfirm === true, JSON.stringify(dlg));
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuiltToast = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'pilot rebuild toast');
  check('V218-11 rebuild completes (toast)', rebuiltToast);
  await sleep(1000);""",
"""  // ---- item 6 (v2.28): no rebuild — verify the pull + the absence of rebuild UI ----
  await openRosterSettings();
  const dd0 = await evj(`(function(){ var sel = document.getElementById('rosterPickSel'); return JSON.stringify({ opts: sel ? sel.options.length : -1, hasBtn: !!document.getElementById('adminPilotRebuildBtn') }); })()`);
  check('V218-9 roster dropdown lists all 14 test operators + NO rebuild button', dd0.opts === 14 && dd0.hasBtn === false, JSON.stringify(dd0));
  const pulled = await evj(`(function(){ return JSON.stringify({ n: admin.roster.length }); })()`);
  check('V218-10 client roster pulled the 14 test accounts (no rebuild needed)', pulled.n === 14, JSON.stringify(pulled));
  const noRebuild = await evj(`(function(){ return JSON.stringify({ btn: !!document.getElementById('adminPilotRebuildBtn'), confirm: !!document.getElementById('v218PilotConfirm') }); })()`);
  check('V218-11 no rebuild button / confirm dialog exists anywhere in the UI', noRebuild.btn === false && noRebuild.confirm === false, JSON.stringify(noRebuild));
  await sleep(1000);""")
rep(D + 'check-v218.js',
"""  check('V218-12 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length + ' users=' + usernames.join(','));
  check('V218-13 all 14 pilot usernames are on the server', missing.length === 0, 'missing=' + missing.join(','));
  check('V218-14 all 14 pilot roles are correct', wrongRole.length === 0, 'wrongRole=' + wrongRole.join(','));
  check('V218-15 all roster usernames are 10-digit national IDs', nonNational.length === 0, 'nonNational=' + nonNational.join(','));
  check('V218-16 no test-op after the rebuild (v2.25 removed it)', !testOp, JSON.stringify(testOp && { id: testOp.id, test: testOp.test }));""",
"""  check('V218-12 server roster is 14 (no test-op)', roster.length === 14, 'n=' + roster.length + ' users=' + usernames.join(','));
  check('V218-13 all 14 test usernames are on the server', missing.length === 0, 'missing=' + missing.join(','));
  check('V218-14 all 14 test roles are correct', wrongRole.length === 0, 'wrongRole=' + wrongRole.join(','));
  check('V218-15 all roster usernames are 10-digit national IDs', nonNational.length === 0, 'nonNational=' + nonNational.join(','));
  check('V218-16 no test-op in the server roster', !testOp, JSON.stringify(testOp && { id: testOp.id, test: testOp.test }));""")
rep(D + 'check-v218.js',
"""  await shot('v218-roster-pilot.png');""",
"""  await shot('v218-roster.png');""")
rep(D + 'check-v218.js',
"""const PILOT = [""",
"""// v2.28: the 14 test accounts (server fixture) — NOT a pilot seed in the app.
const TEST14 = [""")
rep(D + 'check-v218.js',
"""  const missing = PILOT.filter(p => usernames.indexOf(p.u) < 0).map(p => p.u);
  const wrongRole = PILOT.filter(p => { const e = roster.find(r => r.username === p.u); return !e || e.roleId !== p.role; }).map(p => p.u);""",
"""  const missing = TEST14.filter(p => usernames.indexOf(p.u) < 0).map(p => p.u);
  const wrongRole = TEST14.filter(p => { const e = roster.find(r => r.username === p.u); return !e || e.roleId !== p.role; }).map(p => p.u);""")
rep(D + 'check-v218.js',
"""  // ---- item 6: every pilot account logs in through the real UI dialog ----
  // 8767928293 (role-admin) unlocks at level 'sup' by design — unlock('sup')
  // always sets accountId null — so its expected level is 'sup', not 'op'.
  for (let i = 0; i < PILOT.length; i++) {
    const p = PILOT[i];
    const expLevel = p.role === 'role-admin' ? 'sup' : 'op';
    const r = await loginAs(p.u, '1234', expLevel);
    const idOk = p.role === 'role-admin' ? true : r.accountId === p.u;
    check('V218-' + (18 + i) + ' pilot login ' + p.u + ' (1234)', r.level === expLevel && idOk && r.roleId === p.role, JSON.stringify(r));
  }
  // 1149495006 coverage: all 28 units (empty scopes would mean NO coverage in v2.17).
  // Re-log in as 1149495006 first — the loop above ended on 7950095938.
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V218-32a 1149495006 re-login for the coverage check', op1.level === 'op' && op1.accountId === '1149495006', JSON.stringify(op1));
  const cov1 = await evj(`(function(){ return JSON.stringify({ cov: coverageUnits(), active: scopeActive() }); })()`);
  check('V218-32 1149495006 covers all 28 units after rebuild', cov1.active === true && Array.isArray(cov1.cov) && cov1.cov.length === 28, JSON.stringify({ n: cov1.cov && cov1.cov.length, active: cov1.active }));""",
"""  // ---- item 6: every test account logs in through the real UI dialog ----
  // 8767928293 (role-admin) unlocks at level 'sup' by design — unlock('sup')
  // always sets accountId null — so its expected level is 'sup', not 'op'.
  for (let i = 0; i < TEST14.length; i++) {
    const p = TEST14[i];
    const expLevel = p.role === 'role-admin' ? 'sup' : 'op';
    const r = await loginAs(p.u, '1234', expLevel);
    const idOk = p.role === 'role-admin' ? true : r.accountId === p.u;
    check('V218-' + (18 + i) + ' test login ' + p.u + ' (1234)', r.level === expLevel && idOk && r.roleId === p.role, JSON.stringify(r));
  }
  // 1149495006 coverage: all 28 units — this is the FIXTURE's explicit
  // supervisor-set coverage (the seeder writes all 28 scopes), NOT an app
  // default: a fresh role-op account starts with empty scopes (v2.28 rule:
  // راهبر gets nothing by default; the supervisor sets its coverage).
  // Re-log in as 1149495006 first — the loop above ended on 7950095938.
  const op1 = await loginAs('1149495006', '1234', 'op');
  check('V218-32a 1149495006 re-login for the coverage check', op1.level === 'op' && op1.accountId === '1149495006', JSON.stringify(op1));
  const cov1 = await evj(`(function(){ return JSON.stringify({ cov: coverageUnits(), active: scopeActive() }); })()`);
  check('V218-32 1149495006 covers all 28 units (fixture-set coverage)', cov1.active === true && Array.isArray(cov1.cov) && cov1.cov.length === 28, JSON.stringify({ n: cov1.cov && cov1.cov.length, active: cov1.active }));""")

print('PART 2 DONE')
print('ALL DRIVER REWRITES DONE')
