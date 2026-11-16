#!/usr/bin/env python3
"""apply_patch_v225_drivers.py — v2.25 item 21: drivers use the realistic roster.

The 10 battery drivers still log in as op-1/sw-1/test-op and assert the old
demo seed (33 entries, R-P ids, «تستی» badge, test-op survival). This script
rewrites them for the 14 realistic people (username = national ID):
  - v213: the whole test-op section is rewritten for the first realistic op
    (1149495006) — same test intent (sync-learn, no «تستی» badge, login,
    disable/enable), new subject. The «تستی» badge check becomes a NO-badge
    check (the realistic entries have no `test` flag).
  - v217: the no-coverage subject is now the guest (7950095938, scopes []),
    which behaves exactly like test-op did (no units, no personnel).
  - v218/v219/v220/v221/v222/v224: mechanical username swaps + the seed/roster
    counts (33 -> 14, 15 -> 14) + v220-37/38 real expert names + v224 radius
    (normal 3px -> 12px).
  - v244: the encryption canaries use the first pilot name/id; the
    fresh-machine login is by the second op's real name (بهروز کریمی).

Anchor-based, idempotent, fail-loud. The final verification pass fails the
script if ANY old username / demo id / demo name survives in the 10 drivers.
Run from ~/workspace/kb-app/v2:
    python3 apply_patch_v225_drivers.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent
D = ROOT / 'driver'

OK = 0


def rep(path, old, new, count=1, tag=''):
    global OK
    t = path.read_text(encoding='utf-8')
    if new == '':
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


def swap(path, old, new, tag=''):
    """Replace ALL occurrences of a bare literal (code + labels + comments)."""
    global OK
    t = path.read_text(encoding='utf-8')
    n = t.count(old)
    if n == 0:
        print(f'NOTE {path.name} {tag}: {old!r} not present')
        return
    path.write_text(t.replace(old, new), encoding='utf-8')
    OK += 1
    print(f'OK   {path.name} {tag}: {n}x {old!r} -> {new!r}')


MAP = [
    ('op-1', '1149495006'), ('op-2', '2442925281'), ('op-3', '2585187594'),
    ('op-4', '8919691061'), ('op-5', '2233846060'), ('op-6', '4360181833'),
    ('op-7', '3904267566'), ('op-8', '2697053107'),
    ('net-1', '1753895707'), ('net-2', '3640751744'),
    ('sw-1', '3033414540'), ('sw-2', '2152417372'),
    ('mgr-1', '8767928293'), ('guest-1', '7950095938'),
]
ALL_MAP = dict(MAP)

v213 = D / 'check-v213.js'
v214 = D / 'check-v214.js'
v215 = D / 'check-v215.js'
v217 = D / 'check-v217.js'
v218 = D / 'check-v218.js'
v219 = D / 'check-v219.js'
v220 = D / 'check-v220.js'
v221 = D / 'check-v221.js'
v222 = D / 'check-v222.js'
v224 = D / 'check-v224.js'
v244 = D / 'check-v244.js'

# ================= v213: rewrite the test-op section =================
rep(v213, "// v2.13 checks: server-only (no offline mode) + AD roster pick + seeded test operator.",
    "// v2.13 checks: server-only (no offline mode) + AD roster pick + realistic roster operator.",
    tag='v213 header')

rep(v213, """// - The server seeds a test operator (test-op / 1234, badge «تستی») that the
//   supervisor can disable/enable from inside the app.""",
    """// - The realistic roster's first operator (1149495006 / 1234, no «تستی» badge)
//   can be disabled/enabled by the supervisor from inside the app.""",
    tag='v213 header test-op')

NEW_V213_BLOCK = """  // The first realistic operator reaches the client on the NEXT roster sync:
  // the first sync pushed the pilot roster instead of merging (client
  // version 1 > server version 0), so the entry is learned now. In
  // production the client starts empty at version 0 and merges it on the
  // first login; the pilot client just needs one explicit sync.
  // v2.13: one sync is not enough in the shared-server battery — the sync
  // can time out while the server is busy bcrypting a concurrent roster
  // push (serverStatus has a 2.5s timeout), so the merge never runs and a
  // passive wait sees nothing for 15s. Retry the sync until the client
  // learns 1149495006 (or the attempts run out).
  let learned = false;
  for (let i = 0; i < 8 && !learned; i++) {
    await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`);
    const s = await evj(`(function(){ return JSON.stringify({ has: admin.roster.some(function(r){ return r.username === '1149495006'; }) }); })()`);
    learned = s.has === true;
    if (!learned) await sleep(2000);
  }
  check('V213-3b client learns the first realistic op on sync', learned, 'see v213-console.log');
  const roster0 = await srvCall('/api/admin/roster', null, tok);
  const op1 = (roster0.body && roster0.body.roster || []).find(r => r.username === '1149495006');
  check('V213-3 roster synced (14 entries) incl. first realistic op', roster0.status === 200 && Array.isArray(roster0.body.roster) && roster0.body.roster.length === 14 && !!op1 && op1.roleId === 'role-op', 'len=' + ((roster0.body || {}).roster || []).length + ' op1=' + JSON.stringify(op1 || {}));

  // Version bump visible in the footer.
  const foot = await ev(`(function(){ return (document.querySelector('.main-footer')||{textContent:''}).textContent; })()`);
  check('V213-4 footer shows v2.25', foot.indexOf('v2.25') >= 0, foot.slice(0, 80));

  // ---- Realistic operator: NO «تستی» badge in the roster settings ----
  await openRosterSettings();
  const badge = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (e) pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null;
    return JSON.stringify({ found: !!e, test: e ? !!e.test : false, rowTxt: row ? row.textContent : '', hasBadge: row ? row.textContent.indexOf('تستی') >= 0 : false });
  })()`);
  check('V213-5 realistic op row shows NO «تستی» badge', badge.found && !badge.test && !badge.hasBadge, JSON.stringify(badge).slice(0, 200));
  // The roster list lives in the "admins" section (the 'security' section
  // shows the supervisor password); switch to it so the row is actually
  // visible, then scroll it into view — the list sits below the fold.
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); var e = admin.roster.find(function(r){ return r.username === '1149495006'; }); if (e) pickRosterEntry(e.id); var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null; if (row) row.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(500);
  await shot('v213-op-row.png');
  await closeSettings();

  // ---- Realistic operator login (1149495006 / 1234, no forced change) ----
  await sleep(8000);
  const opLogin = await loginAs('1149495006', '1234', 'op');
  check('V213-6 op (1149495006) login with 1234 works (no forced change)', opLogin.level === 'op', JSON.stringify(opLogin));

  // ---- Disable the operator: server flag + login refused ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V213-7 supervisor re-login (to disable op 1149495006)', sup2.level === 'sup', JSON.stringify(sup2));
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tok2 = await ev(`(function(){ return admin.token || ''; })()`);
  const disOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok2);
    const e = (r.body && r.body.roster || []).find(x => x.username === '1149495006');
    return e && e.disabled === true;
  }, 15000, 'server roster marks op disabled');
  const roster1 = await srvCall('/api/admin/roster', null, tok2);
  const disSrv = (roster1.body && roster1.body.roster || []).find(r => r.username === '1149495006');
  check('V213-8 disabling op (1149495006) sets disabled:true on the server', disOk && disSrv && disSrv.disabled === true, JSON.stringify(disSrv || {}));
  await closeSettings();
  await sleep(8000);
  const attDis = await attemptLogin('1149495006', '1234');
  check('V213-9 disabled op login: exact \\"غیرفعال شده است\\" message', attDis.err.indexOf('غیرفعال شده است') >= 0 && attDis.level === 'none', JSON.stringify(attDis));
  await closeLoginDlg();

  // ---- Enable it again: login works ----
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  check('V213-10 supervisor re-login (to enable op 1149495006)', sup3.level === 'sup', JSON.stringify(sup3));
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '1149495006'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tok3 = await ev(`(function(){ return admin.token || ''; })()`);
  const enOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok3);
    const e = (r.body && r.body.roster || []).find(x => x.username === '1149495006');
    return e && e.disabled !== true;
  }, 15000, 'server roster clears op disabled');
  check('V213-11 enabling op (1149495006) clears disabled on the server', enOk, 'see v213-console.log');
  await closeSettings();
  await sleep(8000);
  const opLogin2 = await loginAs('1149495006', '1234', 'op');
  check('V213-12 re-enabled op (1149495006) logs in again', opLogin2.level === 'op', JSON.stringify(opLogin2));
"""
rep_re(v213,
       r"  // The seeded test-op reaches the client on the NEXT roster sync:.*?  check\('V213-12 re-enabled test-op logs in again', opLogin2\.level === 'op', JSON\.stringify\(opLogin2\)\);\n",
       NEW_V213_BLOCK, tag='v213 test-op section -> realistic op')

# ================= v214 =================
rep(v214, "  // Sync the pilot roster to the test server, then learn the seeded test-op",
    "  // Sync the pilot roster to the test server, then learn the first op (1149495006)",
    tag='v214 learn comment')
rep(v214, "return r.username === 'test-op'; }) }); })()`);",
    "return r.username === '1149495006'; }) }); })()`);",
    tag='v214 learn loop')
rep(v214, "  check('V214-3 roster synced incl. seeded test-op', learned, 'see v214-console.log');",
    "  check('V214-3 roster synced incl. first realistic op (1149495006)', learned, 'see v214-console.log');",
    tag='v214-3')
rep(v214, "  // Test subject: the first plain op-level operator (not test-op, not AD).",
    "  // Test subject: the first plain op-level operator (not AD).",
    tag='v214 subject comment')

# ================= v215 =================
rep(v215, "// - All old login paths still work (supervisor 1234, test-op 1234, manual",
    "// - All old login paths still work (supervisor 1234, op 1149495006 / 1234, manual",
    tag='v215 header')
rep(v215, "  // fresh test server only has sup + test-op) — same setup as check-v213.js.",
    "  // fresh test server only has sup + the realistic roster) — same setup as check-v213.js.",
    tag='v215 fresh server comment')
rep(v215, "  // ---- «ورود با کاربر دیگر»: manual login as test-op ----",
    "  // ---- «ورود با کاربر دیگر»: manual login as op 1149495006 ----",
    tag='v215 manual login comment')
rep(v215, "  const asTestOp = await loginAs('test-op', '1234', 'op');",
    "  const asOp = await loginAs('1149495006', '1234', 'op');",
    tag='v215 asOp login')
rep(v215, "  check('V215-10 manual login as another user (test-op) works', asTestOp.level === 'op', JSON.stringify(asTestOp));",
    "  check('V215-10 manual login as another user (1149495006) works', asOp.level === 'op', JSON.stringify(asOp));",
    tag='v215-10')

# ================= v217: guest is the no-coverage subject =================
rep(v217, "  const top = await loginAs('test-op', '1234', 'op');",
    "  const top = await loginAs('7950095938', '1234', 'op');",
    tag='v217 guest login')
rep(v217, "  check('V217-26 test-op login', top.level === 'op' && top.accountId === 'test-op', JSON.stringify(top));",
    "  check('V217-26 guest (no coverage) login', top.level === 'op' && top.accountId === '7950095938', JSON.stringify(top));",
    tag='v217-26')
rep(v217, "  check('V217-27 test-op «من کجام» shows only the no-coverage line, disabled',",
    "  check('V217-27 guest «من کجام» shows only the no-coverage line, disabled',",
    tag='v217-27')
rep(v217, "  check('V217-28 test-op sees no personnel (0/100)',",
    "  check('V217-28 guest sees no personnel (0/100)',",
    tag='v217-28')
rep(v217, "  check('V217-29 test-op sees no deliveries/tickets/servers/netEq (0)',",
    "  check('V217-29 guest sees no deliveries/tickets/servers/netEq (0)',",
    tag='v217-29')
rep(v217, "  check('V217-30 test-op note says no coverage is set',",
    "  check('V217-30 guest note says no coverage is set',",
    tag='v217-30')
# (v217-41: the 33 -> 14 rep was superseded by the 14 -> 17 rep below once
# the scoped fixtures were added; the intermediate 14-state no longer exists.)

# ================= v217: scoped fixtures (the old demo seed is gone) =================
rep(v217, "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');",
    tag='v217 crypto require')

FIXTURE_BLOCK = """  // ---- v2.25-REALISTIC-ROSTER: scoped fixtures R-P07/R-P12/R-P22 ----
  // The old demo seed provided these three scoped operators (5/4/3 units);
  // the realistic seed has no scoped operator (every op covers all 28
  // units), so this driver creates them as its own fixtures via
  // /api/admin/roster/add with the EXACT old scopes (recovered from the
  // deterministic gen_pilot.py seed). Same ids keep the ticket linkage
  // (T-P07 -> R-P07, T-P12 -> R-P12). Hash-only creation (no password
  // field) stores the '1234' hash exactly like the seed/push path does;
  // the >=10-char rule only applies when a plaintext password is sent.
  const FIXTURES = [
    { id: 'R-P07', name: 'محمود رضوی', roleId: 'role-op', scopes: ['ارتباطات و امور بین‌الملل', 'امور زیربنایی و حمل‌ونقل شهری', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'مدیریت آرامستان‌ها', 'برنامه‌ریزی و توسعه سرمایه انسانی'] },
    { id: 'R-P12', name: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'] },
    { id: 'R-P22', name: 'نسرین هاشمی', roleId: 'role-net', scopes: ['بازرسی', 'فناوری اطلاعات و ارتباطات', 'منطقه ۲'] },
  ];
  let fixturesOk = true;
  for (const fx of FIXTURES) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\\n' + '1234').digest('hex');
    const r = await api('/api/admin/roster/add', supTok, { token: supTok, entry: { id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: [] } });
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture add failed: ' + fx.id + ' ' + JSON.stringify(r)); }
  }
  check('V217-4b scoped fixtures created (R-P07/R-P12/R-P22)', fixturesOk);
  // Sync so the client roster (dropdown, pick list) learns the fixtures.
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === 'R-P07' || r.id === 'R-P12' || r.id === 'R-P22'; }).length }); })()`);
    return n.n === 3;
  }, 30000, 'fixtures synced to client');
  check('V217-4c fixtures synced to the client roster', fixturesLearned);
"""
rep(v217, """  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);""",
    """  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
""" + FIXTURE_BLOCK + """  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);""",
    tag='v217 fixture block')

rep(v217, "  check('V217-41 roster dropdown lists all 14 operators, shows exactly 1 row', dd.rosterOpts === 14 && dd.rowsShown === 1, JSON.stringify(dd));",
    "  check('V217-41 roster dropdown lists all 17 operators (14 seed + 3 scoped fixtures), shows exactly 1 row', dd.rosterOpts === 17 && dd.rowsShown === 1, JSON.stringify(dd));",
    tag='v217-41 17 with fixtures')

# ================= v218 =================
rep(v218, "  check('V218-3 built HTML still embeds the demo seed roster (R-P01 — seed untouched)', built.indexOf('R-P01') >= 0);",
    "  check('V218-3 built HTML embeds the realistic seed roster (1149495006)', built.indexOf('1149495006') >= 0);",
    tag='v218-3')
rep(v218, """// check-v218.js — v2.18: pilot roster rebuild (item 6) + ablagh prompt (item 8).
// - Item 6: supervisor-only «بازسازی roster پایلوت» replaces the LIVE roster
//   with 14 pilot accounts (usernames like test-op, password 1234, placeholder
//   names). The demo seed roster (pilot-data/roster.json, 32 + test-op = 33)
//   is NOT touched; the seeded test-op survives the rebuild.""",
    """// check-v218.js — v2.18: pilot roster rebuild (item 6) + ablagh prompt (item 8).
// - Item 6: supervisor-only «بازسازی roster پایلوت» replaces the LIVE roster
//   with 14 realistic accounts (username = national ID, password 1234).
//   The demo seed (pilot-data/roster.json) is the SAME 14 people now (v2.25);
//   no test operator exists or survives the rebuild.""",
    tag='v218 header')
rep(v218, """  // The fresh server pins test-op, which this machine never had locally:
  // sync once so the settings dropdown lists all 33 operators.""",
    """  // The fresh server seeds the realistic roster; sync once so the settings
  // dropdown lists all 14 operators.""",
    tag='v218 sync comment')
rep(v218, "  check('V218-8 demo roster seeded on the fresh server (33 = 32 seed + test-op)', roster.length === 33, 'n=' + roster.length);",
    "  check('V218-8 realistic roster seeded on the fresh server (14)', roster.length === 14, 'n=' + roster.length);",
    tag='v218-8')
rep(v218, "  check('V218-9 roster dropdown lists all 33 demo operators + rebuild button exists', dd0.opts === 33 && dd0.hasBtn === true, JSON.stringify(dd0));",
    "  check('V218-9 roster dropdown lists all 14 realistic operators + rebuild button exists', dd0.opts === 14 && dd0.hasBtn === true, JSON.stringify(dd0));",
    tag='v218-9')
rep(v218, "hasOp1: b ? b.innerHTML.indexOf('op-1') >= 0 : false",
    "hasFirstOp: b ? b.innerHTML.indexOf('1149495006') >= 0 : false",
    tag='v218-10 dialog field')
rep(v218, "dlg.hasOp1 === true",
    "dlg.hasFirstOp === true",
    tag='v218-10 dialog check')
rep(v218, "  check('V218-12 server roster is now 15 (14 pilot + test-op)', roster.length === 15, 'n=' + roster.length + ' users=' + usernames.join(','));",
    "  check('V218-12 server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length + ' users=' + usernames.join(','));",
    tag='v218-12')
rep(v218, "  const demoLeft = roster.filter(r => (r.id || '').indexOf('R-P') === 0 || r.id === 'R-GUEST').map(r => r.id);",
    "  const nonNational = roster.filter(r => !/^[0-9]{10}$/.test(r.username || '')).map(r => r.username);",
    tag='v218 demoLeft -> nonNational')
rep(v218, "  check('V218-15 demo operators are gone (no R-P*, no R-GUEST)', demoLeft.length === 0, 'left=' + demoLeft.join(','));",
    "  check('V218-15 all roster usernames are 10-digit national IDs', nonNational.length === 0, 'nonNational=' + nonNational.join(','));",
    tag='v218-15')
rep(v218, "  const testOp = roster.find(r => r.username === 'test-op');",
    "  const testOp = roster.find(r => r.test === true); /* v2.25: no entry carries the test flag anymore */",
    tag='v218 testOp find by flag')
rep(v218, "  check('V218-16 seeded test-op survived the rebuild', !!testOp && testOp.test === true, JSON.stringify(testOp && { id: testOp.id, test: testOp.test }));",
    "  check('V218-16 no test-op after the rebuild (v2.25 removed it)', !testOp, JSON.stringify(testOp && { id: testOp.id, test: testOp.test }));",
    tag='v218-16')
rep(v218, "  check('V218-17 settings dropdown now lists 15 operators, shows exactly 1 row', dd1.opts === 15 && dd1.rowsShown === 1, JSON.stringify(dd1));",
    "  check('V218-17 settings dropdown now lists 14 operators, shows exactly 1 row', dd1.opts === 14 && dd1.rowsShown === 1, JSON.stringify(dd1));",
    tag='v218-17')

# ================= roster-count checks (v219/v220/v221/v222) =================
for f, n in ((v219, 'V219-7'), (v220, 'V220-7'), (v221, 'V221-7'), (v222, 'V222-7')):
    rep(f, f"  check('{n} server roster is now 15 (14 pilot + test-op)', roster.length === 15, 'n=' + roster.length);",
        f"  check('{n} server roster is now 14 (no test-op)', roster.length === 14, 'n=' + roster.length);",
        tag=n)

# ================= v220: real expert names in the coordination rows =================
rep(v220, "coordSrv.text.indexOf('هماهنگی مشترک: کارشناس نرم‌افزار (کارشناس نرم‌افزار ۱، کارشناس نرم‌افزار ۲) + کارشناس سخت‌افزار و شبکه (کارشناس سخت‌افزار و شبکه ۱، کارشناس سخت‌افزار و شبکه ۲)') >= 0",
    "coordSrv.text.indexOf('هماهنگی مشترک: کارشناس نرم‌افزار (آرش نظری، جواد کاظمی) + کارشناس سخت‌افزار و شبکه (مریم رستمی، الهه زارعی)') >= 0",
    tag='v220-37')
rep(v220, "coordSys.text.indexOf('مدیریت سامانه: کارشناس نرم‌افزار (کارشناس نرم‌افزار ۱، کارشناس نرم‌افزار ۲)') >= 0",
    "coordSys.text.indexOf('مدیریت سامانه: کارشناس نرم‌افزار (آرش نظری، جواد کاظمی)') >= 0",
    tag='v220-38')

# ================= v224: radius normal 3px -> 12px + seed comment =================
rep(v224, "The fresh server is seeded with the 33-operator demo roster",
    "The fresh server is seeded with the 14-person realistic roster",
    tag='v224 seed comment')
rep(v224, """  check('V224-3 radius scale: sharp 0 / round 12px / normal 3px',
    built.indexOf('html.rad-sharp{--radius:0}') >= 0 && built.indexOf('html.rad-round{--radius:12px}') >= 0 && built.indexOf('--radius:3px') >= 0);""",
    """  check('V224-3 radius scale: sharp 0 / round 12px / normal 12px',
    built.indexOf('html.rad-sharp{--radius:0}') >= 0 && built.indexOf('html.rad-round{--radius:12px}') >= 0 && built.indexOf('--radius:12px') >= 0);""",
    tag='v224-3')
rep(v224, "  check('V224-19 radius \"normal\" -> card 3px', rNormal.found && rNormal.r.indexOf('3px') === 0, JSON.stringify(rNormal));",
    "  check('V224-19 radius \"normal\" -> card 12px', rNormal.found && rNormal.r.indexOf('12px') === 0, JSON.stringify(rNormal));",
    tag='v224-19')

# ================= v244: canaries + fresh-machine login =================
rep(v244, "hasMarker: dump.indexOf('تست-رمزنگاری-244') >= 0, hasPilotName: dump.indexOf('حسین همدانی') >= 0,",
    "hasMarker: dump.indexOf('تست-رمزنگاری-244') >= 0, hasPilotName: dump.indexOf('نیما عسگری') >= 0,",
    tag='v244 canary name')
rep(v244, "  check('V244-2 /api/admin/status (no token): no pilot name in body', st0Body.indexOf('حسین همدانی') < 0 && st0Body.indexOf('R-P01') < 0, st0Body.slice(0, 160));",
    "  check('V244-2 /api/admin/status (no token): no pilot name in body', st0Body.indexOf('نیما عسگری') < 0 && st0Body.indexOf('1149495006') < 0, st0Body.slice(0, 160));",
    tag='v244-2')
rep(v244, "r.body.roster.length >= 32",
    "r.body.roster.length >= 14",
    tag='v244 roster count')
rep(v244, "  const op = await loginAs('وحید اصفهانی', '1234', 'op');",
    "  const op = await loginAs('بهروز کریمی', '1234', 'op');",
    tag='v244 login by name')
rep(v244, "  const expected = PILOT_ROSTER.find(e => e.id === 'R-P02');",
    "  const expected = PILOT_ROSTER.find(e => e.id === '2442925281');",
    tag='v244 expected entry')
rep(v244, "op.level === 'op' && op.accountId === 'R-P02'",
    "op.level === 'op' && op.accountId === '2442925281'",
    tag='v244-28')
rep(v244, "return r.id === 'R-P02'; }) || {}).salt}); })()`);",
    "return r.id === '2442925281'; }) || {}).salt}); })()`);",
    tag='v244 sync hasSalt')
rep(v244, "    return s.n >= 32 && s.hasSalt === true;",
    "    return s.n >= 14 && s.hasSalt === true;",
    tag='v244 sync count')

# ================= mechanical username swaps =================
for old, new in MAP:
    swap(v218, old, new, tag='v218 swap')
    swap(v219, old, new, tag='v219 swap')
    swap(v220, old, new, tag='v220 swap')
swap(v221, 'sw-1', ALL_MAP['sw-1'], tag='v221 swap')
swap(v221, 'net-1', ALL_MAP['net-1'], tag='v221 swap')
swap(v222, 'sw-1', ALL_MAP['sw-1'], tag='v222 swap')
swap(v222, 'net-1', ALL_MAP['net-1'], tag='v222 swap')
swap(v224, 'sw-1', ALL_MAP['sw-1'], tag='v224 swap')

# ================= final verification: no old identity survives =================
DRIVERS = [v213, v214, v215, v217, v218, v219, v220, v221, v222, v224, v244]
# Quoted 'test-op' = code usage (logins, finds). Bare mentions inside check
# names like "(no test-op)" are assertions ABOUT its absence — allowed.
FORBIDDEN = ["'test-op'", 'op-1', 'op-2', 'op-3', 'op-4', 'op-5',
             'op-6', 'op-7', 'op-8', 'net-1', 'net-2', 'sw-1',
             'sw-2', 'mgr-1', 'guest-1', "'R-P01'", "'R-P02'",
             'وحید اصفهانی',
             'راهبر ۱', 'راهبر ۲', 'راهبر ۳', 'راهبر ۴', 'راهبر ۵', 'راهبر ۶',
             'راهبر ۷', 'راهبر ۸', 'کارشناس نرم‌افزار ۱', 'کارشناس نرم‌افزار ۲',
             'کارشناس سخت‌افزار و شبکه ۱', 'کارشناس سخت‌افزار و شبکه ۲',
             'مدیر ۱', 'مهمان ۱']
bad = []
for f in DRIVERS:
    t = f.read_text(encoding='utf-8')
    for lit in FORBIDDEN:
        if lit in t:
            bad.append(f'{f.name}: {lit!r}')
    # Demo-seed R-P ids: forbidden everywhere except v217, where R-P07/R-P12/
    # R-P22 are driver-created fixtures (see the fixture block above).
    for m in re.finditer(r"R-P\d+", t):
        if f.name == 'check-v217.js' and m.group(0) in ('R-P07', 'R-P12', 'R-P22'):
            continue
        bad.append(f"{f.name}: {m.group(0)!r}")
    if 'R-GUEST' in t:
        bad.append(f"{f.name}: 'R-GUEST'")
if bad:
    print('\nVERIFICATION FAILED — old identities still present:')
    for b in bad:
        print('  ' + b)
    sys.exit(1)
print('\nVERIFICATION OK — no old username / demo id / demo name in the 11 drivers')
print(f'\nDONE apply_patch_v225_drivers.py — {OK} reps applied')
