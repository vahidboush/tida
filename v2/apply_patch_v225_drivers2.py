#!/usr/bin/env python3
"""Battery-1 triage driver patches for v2.25 (realistic roster fixtures).

Why fixtures: the realistic seed (14 people, national-ID usernames, no
scoped operators) cannot satisfy drivers that test the OLD demo people
(R-P02/R-P12/R-P22/R-P07/R-P03/R-P09/R-P13/R-P15/R-GUEST) with their exact
scopes/responsibilities — those people and their ticket links (T-P07/T-P12)
live in the driver expectations. Each such driver now creates its OWN
fixtures via /api/admin/roster/add with the EXACT old scopes/responsibilities
from the deterministic gen_pilot.py seed (driver/tmp-genpilot/roster.json),
then syncWithServer()s until the client roster learns them.
Hash-only creation (no password field) stores the '1234' hash exactly like
the seed/push path does; the >=10-char rule only applies to plaintext passwords.

Also in this script (battery-1 triage, no product change):
- roster-count expectations 33 -> 14/15/16/19 (seed + fixtures).
- login-gate checks accept the v2.25 login PAGE (body.v2-locked + #loginView)
  as well as the old dialog (#adminDlg).
- v215: explicit pushRoster after the sup login (determinism for V215-10).
- v214: picker subject is the R-P02 fixture (3 scopes, the v2.24 subject).
- v244-28: operator login by national ID, not by name.
- visual: operator login as the realistic 1149495006 (no fixture needed).
- org: loginAs rewritten v224-style (wait for dialog + level, retry-safe)
  + confirm/alert stubbed (v2.25 loginAs trap).

Idempotent (SKIP when the new text is already present), fail-loud.
Run from ~/workspace/kb-app/v2.
"""
import json
import sys

OLD = json.load(open('driver/tmp-genpilot/roster.json', encoding='utf-8'))
BY_ID = {e['id']: e for e in OLD}

OK = 0
SKIP = 0
FAIL = []


def jstr(s):
    return json.dumps(s, ensure_ascii=False)


def fixture_entry(e):
    return ("{ id: '%s', name: %s, roleId: '%s', scopes: %s, resp: %s }" % (
        e['id'], jstr(e['name']), e['roleId'],
        jstr(e.get('scopes') or []), jstr(e.get('responsibilities') or [])))


def fixture_block(ids, tokvar, call, prefix, created_name, pre=''):
    """JS block: create the fixtures, then sync until the client learns them.

    tokvar: token variable already in scope ('tok'/'supTok'), or None to read
    a fresh local 'fxTok' via admin.token (avoids const collisions).
    call: 'srvCall' (path, body, token) or 'api' (path, token, body).
    """
    arr = ',\n    '.join(fixture_entry(BY_ID[i]) for i in ids)
    idlist = jstr(ids)
    if tokvar is None:
        tokline = "  const fxTok = await ev(`(function(){ return admin.token || ''; })()`);\n"
        tokvar = 'fxTok'
    else:
        tokline = ''
    if call == 'srvCall':
        add = ("await srvCall('/api/admin/roster/add', { token: %s, entry: { id: fx.id, "
               "name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, "
               "mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] } }, %s)"
               % (tokvar, tokvar))
    else:
        add = ("await api('/api/admin/roster/add', %s, { token: %s, entry: { id: fx.id, "
               "name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, "
               "mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] } })"
               % (tokvar, tokvar))
    return ("""  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via /api/admin/roster/add with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).
  // Hash-only creation (no password field) stores the '1234' hash exactly
  // like the seed/push path does.
%s  const FIXTURES = [
    %s,
  ];
  let fixturesOk = true;
  for (const fx of FIXTURES) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.createHash('sha256').update(salt + '\\n' + '1234').digest('hex');
    const r = %s;
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture add failed: ' + fx.id + ' ' + JSON.stringify(r)); }
  }
  check('%s', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return %s.indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('%s fixtures synced to the client roster', fixturesLearned);
""" % (pre + tokline, arr, add, created_name, idlist, prefix))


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


def waitfor_block(count, label='roster sync'):
    return ("""  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === %d;
  }, 15000, '%s to %d entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)"""
            % (count, label, count))


OLD_WAITFOR = """  await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 33;
  }, 15000, 'roster sync to 33 entries'); // v2.24-ROSTER-SYNC-SPEED: poll, don't sleep a fixed 1200ms (stale roster mid-sync)"""

LOGIN_PAGE_EXPR = ("loginPage: document.body.classList.contains('v2-locked') && "
                   "(function(){ var v=document.getElementById('loginView'); "
                   "return !!v && getComputedStyle(v).display !== 'none'; })()")

D = 'driver/'

# ---------------------------------------------------------------- v27
rep(D + 'check-v27.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v27.js', OLD_WAITFOR,
    fixture_block(['R-P12', 'R-P22'], 'tok', 'srvCall', 'v27',
                  'v27-2b fixtures created (R-P12/R-P22)')
    + waitfor_block(16), 'fixtures R-P12/R-P22 + count 16')
rep(D + 'check-v27.js',
    "check('v27-3 roster synced to server (33 entries)', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 33,",
    "check('v27-3 roster synced to server (16 entries)', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 16,",
    'V27-3 count 16')

# ---------------------------------------------------------------- v29
rep(D + 'check-v29.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v29.js', OLD_WAITFOR,
    fixture_block(['R-P02', 'R-P03', 'R-P09', 'R-P12', 'R-P15'], 'tok', 'srvCall', 'V29',
                  'V29-2b fixtures created (R-P02/R-P03/R-P09/R-P12/R-P15)')
    + waitfor_block(19), 'fixtures x5 + count 19')
rep(D + 'check-v29.js',
    "check('V29-3 roster synced (33 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 33 &&",
    "check('V29-3 roster synced (19 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 19 &&",
    'V29-3 count 19')

# ---------------------------------------------------------------- v210
rep(D + 'check-v210.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v210.js', OLD_WAITFOR,
    fixture_block(['R-P02'], 'tok', 'srvCall', 'V210',
                  'V210-2b fixtures created (R-P02)')
    + waitfor_block(15), 'fixture R-P02 + count 15')
rep(D + 'check-v210.js',
    "check('V210-3 roster synced (33 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 33 &&",
    "check('V210-3 roster synced (15 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 15 &&",
    'V210-3 count 15')

# ---------------------------------------------------------------- v211
rep(D + 'check-v211.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v211.js', OLD_WAITFOR,
    fixture_block(['R-P02'], 'tok', 'srvCall', 'V211',
                  'V211-2b fixtures created (R-P02)')
    + waitfor_block(15), 'fixture R-P02 + count 15')
rep(D + 'check-v211.js',
    "check('V211-3 roster synced (33 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 33 &&",
    "check('V211-3 roster synced (15 entries), R-P02 covers منطقه ۱', roster.status === 200 && Array.isArray(roster.body.roster) && roster.body.roster.length === 15 &&",
    'V211-3 count 15')

# ---------------------------------------------------------------- v212 (count only)
rep(D + 'check-v212.js',
    "check('V212-3 roster synced (33 entries)', roster0.status === 200 && Array.isArray(roster0.body.roster) && roster0.body.roster.length === 33,",
    "check('V212-3 roster synced (14 entries)', roster0.status === 200 && Array.isArray(roster0.body.roster) && roster0.body.roster.length === 14,",
    'V212-3 count 14')

# ---------------------------------------------------------------- v214
rep(D + 'check-v214.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v214.js',
    "  check('V214-3 roster synced incl. first realistic op (1149495006)', learned, 'see v214-console.log');",
    "  check('V214-3 roster synced incl. first realistic op (1149495006)', learned, 'see v214-console.log');\n"
    + fixture_block(['R-P02'], 'tok', 'srvCall', 'V214',
                    'V214-3b fixture created (R-P02)'),
    'fixture R-P02 after V214-3')
rep(D + 'check-v214.js',
    "    var e = admin.roster.find(function(r){ return (r.roleId||'') === 'role-op' && !r.test && !r.adLinked; });",
    "    var e = admin.roster.find(function(r){ return r.id === 'R-P02'; }); // v2.25-REALISTIC-ROSTER: the fixture is the v2.24 subject (3 scopes)",
    'subject selector -> R-P02 fixture')

# ---------------------------------------------------------------- v215
rep(D + 'check-v215.js',
    "  check('V215-3 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));",
    "  check('V215-3 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));\n"
    "  // v2.25-REALISTIC-ROSTER: push the pilot roster explicitly so the server\n"
    "  // has 1149495006 before the operator login (V215-10) — the background\n"
    "  // push on sup login is async and races the test.\n"
    "  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);\n"
    "  await sleep(1200);",
    'explicit pushRoster after sup login')
rep(D + 'check-v215.js',
    "dlgOpen: !!(d && d.open), hasUser: !!u, kerbBtn: !!kb",
    "dlgOpen: !!(d && d.open), hasUser: !!u, " + LOGIN_PAGE_EXPR + ", kerbBtn: !!kb",
    'dlgState gains loginPage')
rep(D + 'check-v215.js',
    "stOut.level === 'none' && stOut.dlgOpen && stOut.hasUser",
    "stOut.level === 'none' && (stOut.dlgOpen || stOut.loginPage) && stOut.hasUser",
    'V215-8 accepts login page')
rep(D + 'check-v215.js',
    "stFb.level === 'none' && stFb.dlgOpen && stFb.hasUser",
    "stFb.level === 'none' && (stFb.dlgOpen || stFb.loginPage) && stFb.hasUser",
    'V215-12 accepts login page')

# ---------------------------------------------------------------- v216
rep(D + 'check-v216.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-v216.js',
    "  check('V216-4 supervisor session token issued', !!supTok, 'tok=' + supTok.substring(0, 8));",
    "  check('V216-4 supervisor session token issued', !!supTok, 'tok=' + supTok.substring(0, 8));\n"
    + fixture_block(['R-P07', 'R-P22', 'R-P12', 'R-P03', 'R-P13'], 'supTok', 'srvCall', 'V216',
                    'V216-4b fixtures created (R-P07/R-P22/R-P12/R-P03/R-P13)'),
    'fixtures x5 after sup login')

# ---------------------------------------------------------------- v2
rep(D + 'check-v2.js',
    "  // ================= Part A: offline =================",
    fixture_block(['R-P02', 'R-P12', 'R-GUEST'], None, 'srvCall', 'v2',
                  'V2b fixtures created (R-P02/R-P12/R-GUEST)')
    + "  // ================= Part A: offline =================",
    'fixtures R-P02/R-P12/R-GUEST before Part A')
rep(D + 'check-v2.js',
    "  const gate0 = await evj(`(function(){ var cw = document.querySelector('.content-wrapper'); return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), cwDisplay: cw ? getComputedStyle(cw).display : '', level: admin.level}); })()`);",
    "  const gate0 = await evj(`(function(){ var cw = document.querySelector('.content-wrapper'); return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), " + LOGIN_PAGE_EXPR + ", cwDisplay: cw ? getComputedStyle(cw).display : '', level: admin.level}); })()`);",
    'gate0 gains loginPage')
rep(D + 'check-v2.js',
    "check('V26 boot shows the login gate only (shell hidden, login dialog open, no data visible)', gate0.locked === true && gate0.dlgOpen === true && gate0.hasUser === true",
    "check('V26 boot shows the login gate only (shell hidden, login gate open, no data visible)', gate0.locked === true && (gate0.dlgOpen === true || gate0.loginPage === true) && gate0.hasUser === true",
    'V26 accepts login page')
rep(D + 'check-v2.js',
    "  // V7: password policy — 6 chars rejected, 10 accepted\n  const pol = await evj(`",
    "  // V7: password policy — 6 chars rejected, 10 accepted\n"
    "  // v2.25-REALISTIC-ROSTER: the server must have learned the first roster\n"
    "  // entry before force-change is attempted — the sup-login roster push is\n"
    "  // async and races the test, and the handler 404s for an unknown entry.\n"
    "  const fxTok7 = await ev(`(function(){ return admin.token || ''; })()`);\n"
    "  const roster0Ready = await waitFor(async () => {\n"
    "    const r0 = await srvCall('/api/admin/roster', null, fxTok7);\n"
    "    return r0.status === 200 && Array.isArray(r0.body.roster) && r0.body.roster.length > 0;\n"
    "  }, 30000, 'server roster learned');\n"
    "  check('V7a server roster learned before force-change', roster0Ready);\n"
    "  const pol = await evj(`",
    'V7 waitFor server roster')

# ---------------------------------------------------------------- v244
rep(D + 'check-v244.js',
    "check('V244-8 authenticated GET /api/admin/roster: 200 + 32 entries', pushed, 'roster pushed by sup login');",
    "check('V244-8 authenticated GET /api/admin/roster: 200 + 14 entries', pushed, 'roster pushed by sup login');",
    'V244-8 count 14')
rep(D + 'check-v244.js',
    "  const gate = await evj(`(function(){ return JSON.stringify({level: admin.level, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), keyNull: kbCache.key === null,",
    "  const gate = await evj(`(function(){ return JSON.stringify({level: admin.level, dlgOpen: (document.getElementById('adminDlg')||{}).open || false, hasUser: !!document.getElementById('adminUser'), " + LOGIN_PAGE_EXPR + ", keyNull: kbCache.key === null,",
    'V244-16 gate gains loginPage')
rep(D + 'check-v244.js',
    "check('V244-16 after reload (no login): gate is locked, cache key is null', gate.level === 'none' && gate.keyNull === true && gate.dlgOpen === true, JSON.stringify(gate));",
    "check('V244-16 after reload (no login): gate is locked, cache key is null', gate.level === 'none' && gate.keyNull === true && (gate.dlgOpen === true || gate.loginPage === true), JSON.stringify(gate));",
    'V244-16 accepts login page')
rep(D + 'check-v244.js',
    "  const op = await loginAs('بهروز کریمی', '1234', 'op');",
    "  const op = await loginAs('2442925281', '1234', 'op'); // v2.25-REALISTIC-ROSTER: usernames are national IDs now, not names",
    'V244-28 login by national ID')
rep(D + 'check-v244.js',
    "check('V244-30 after operator login: roster synced (32) + entry has salt', synced, 'roster synced with token');",
    "check('V244-30 after operator login: roster synced (14) + entry has salt', synced, 'roster synced with token');",
    'V244-30 count 14')

# ---------------------------------------------------------------- unified
rep(D + 'check-unified.js', "const http = require('http');",
    "const http = require('http');\nconst crypto = require('crypto');", 'crypto require')
rep(D + 'check-unified.js', "b.roster === 32", "b.roster === 14", 'U0 roster count 14')
rep(D + 'check-unified.js', "+ 32 roster + 8 posts + 6 roles + 6 cats",
    "+ 14 roster + 8 posts + 6 roles + 6 cats", 'U0 name 14 roster')
rep(D + 'check-unified.js',
    "  // v2.17-KEY-LOCK: grant key-edit to the test operator via the settings UI",
    fixture_block(['R-P02'], None, 'api', 'U2b',
                  'U2b fixtures created (R-P02)')
    + "  // v2.17-KEY-LOCK: grant key-edit to the test operator via the settings UI",
    'fixture R-P02 before U2b')

# ---------------------------------------------------------------- visual
rep(D + 'visual-qa.js',
    "  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);\n  await sleep(500);",
    "  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);\n  await sleep(600); // v2.25: 600ms like v224 (requireAdmin syncs first)",
    'visual loginAs: confirm stub + 600ms')
rep(D + 'visual-qa.js',
    "  const op = await loginAs('وحید اصفهانی', '1234', 'op');",
    "  const op = await loginAs('1149495006', '1234', 'op'); // v2.25-REALISTIC-ROSTER: usernames are national IDs now",
    'visual operator login by national ID')

# ---------------------------------------------------------------- org
rep(D + 'check-org.js',
    "const sleep = ms => new Promise(r => setTimeout(r, ms));",
    "const sleep = ms => new Promise(r => setTimeout(r, ms));\n"
    "async function waitFor(fn, timeoutMs, label) {\n"
    "  const t0 = Date.now();\n"
    "  while (Date.now() - t0 < timeoutMs) {\n"
    "    try { const r = await fn(); if (r) return r; } catch (e) {}\n"
    "    await sleep(300);\n"
    "  }\n"
    "  return null;\n"
    "}",
    'org waitFor helper')
ORG_LOGIN_OLD = """async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
}"""
ORG_LOGIN_NEW = """async function loginAs(user, pw, level) {
  // v2.25-ORG-LOGIN: v224-style — requireAdmin syncs with the server first,
  // so a fixed 500ms sleep races the dialog and the fill lands on nothing
  // (the battery-1 org abort: 'supervisor login failed'). Wait for the dialog
  // and for the level instead of fixed sleeps. Confirm stubbed (v2.25 trap:
  // a native confirm() freezes the renderer mid-driver).
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  const dlgOk = await waitFor(async () => {
    return await ev(`(function(){ var d=document.getElementById('adminDlg'); return !!document.getElementById('adminUser') && !!d && d.open; })()`);
  }, 8000, 'login dialog opens');
  if (!dlgOk) return { level: 'nodlg', ran: false };
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const res = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return s.level !== 'none' ? s : null;
  }, 15000, 'login completes');
  return res || await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
}"""
rep(D + 'check-org.js', ORG_LOGIN_OLD, ORG_LOGIN_NEW, 'org loginAs v224-style')

print()
print('OK=%d SKIP=%d FAIL=%d' % (OK, SKIP, len(FAIL)))
if FAIL:
    for f in FAIL:
        print('FAIL ' + f)
    sys.exit(1)
print('all reps applied')
