#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Patch v2.40 drivers — portal removal asserts (check-v238.js, check-v2.js).

v2.40-PORTALMERGE: the employee portal is gone. check-v238.js's portal
section (V238-10..17: legacy login, AD login, own tickets, negotiate,
browser SSO, M6 lockout) becomes removal asserts (/portal 302, /api/portal/*
404, no /api/portal/ references in the built HTML). check-v2.js Part C
(V19-V22) becomes the merged-login asserts (verify-ad role-emp, employee
state without nationalId, forged requesterId refused 403). The merged-login
UI coverage lives in the new driver/check-v240.js.

Idempotent: each splice is skipped when its new marker is already present.
Fail-loud: a missing/ambiguous anchor aborts with a non-zero exit.
"""
import pathlib
import sys

U = pathlib.Path('/home/hatch/workspace/kb-app/v2')
V238 = U / 'driver' / 'check-v238.js'
V2 = U / 'driver' / 'check-v2.js'

applied = 0
skipped = 0


def splice(path, start_marker, end_marker, new_block, done_marker):
    """Replace the span from start_marker through the line holding end_marker."""
    global applied, skipped
    text = path.read_text(encoding='utf-8')
    if done_marker in text or (new_block == '' and start_marker not in text):
        print(f'SKIP {path.name}: already applied [{done_marker[:50]!r}]')
        skipped += 1
        return
    si = text.find(start_marker)
    if si < 0:
        print(f'FAIL {path.name}: start marker not found [{start_marker[:60]!r}]')
        sys.exit(1)
    if text.find(start_marker, si + 1) >= 0:
        print(f'FAIL {path.name}: start marker ambiguous [{start_marker[:60]!r}]')
        sys.exit(1)
    ei = text.find(end_marker, si)
    if ei < 0:
        print(f'FAIL {path.name}: end marker not found [{end_marker[:60]!r}]')
        sys.exit(1)
    eol = text.find('\n', ei + len(end_marker))
    if eol < 0:
        eol = len(text)
    path.write_text(text[:si] + new_block + text[eol + 1:], encoding='utf-8')
    print(f'OK {path.name}: spliced [{done_marker[:50]!r}]')
    applied += 1


def rep(path, old, new, done_marker):
    """Pure replacement (old must not be a substring of new)."""
    global applied, skipped
    text = path.read_text(encoding='utf-8')
    if done_marker in text or (new == '' and old not in text) or (new != '' and new in text and old not in text):
        print(f'SKIP {path.name}: already applied [{done_marker[:50]!r}]')
        skipped += 1
        return
    if text.count(old) != 1:
        print(f'FAIL {path.name}: old count {text.count(old)} != 1 [{old[:60]!r}]')
        sys.exit(1)
    path.write_text(text.replace(old, new), encoding='utf-8')
    print(f'OK {path.name}: replaced [{done_marker[:50]!r}]')
    applied += 1


# ================= check-v238.js =================
# Header: the portal section is now removal asserts.
rep(V238,
    "// both themes) + portal login with AD + SSO (legacy rejection, AD\n// wrong/right password, own tickets, negotiate without/with ticket,\n// browser auto-login on the portal page, M6 lockout last).",
    "// both themes) + portal removal (v2.40-PORTALMERGE: /portal redirects,\n// /api/portal/* are 404 — the merged login lives in check-v240.js).",
    'portal removal (v2.40-PORTALMERGE')
# execSync was only used by the Kerberos portal helpers.
rep(V238,
    "const { execSync } = require('child_process');\n",
    "",
    'V238-EXECSYNC-GONE')
# kinit/kdestroy were only used by the portal SSO checks.
splice(V238,
    "// Kerberos ticket helpers (real MIT KDC, realm KB.TEST — see run-v2.sh).",
    "  try { execSync('kdestroy', { stdio: 'ignore' }); return true; } catch (e) { return false; }\n}",
    "",
    'V238-KINIT-GONE')
# portal.html no longer exists — V238-0 drops the portal markers, keeps the
# widget markers, and asserts no /api/portal/ reference in the built HTML.
rep(V238,
    "  const portalHtml = fs.readFileSync(path.join(__dirname, '..', 'work', 'portal.html'), 'utf8');\n",
    "",
    'V238-PORTALHTML-GONE')
rep(V238,
    "  check('V238-0 built HTML shows v2.40 + widget markers + portal markers', built.indexOf('APP_VERSION=\"2.40\"') >= 0 && built.indexOf('v2.40 • شبکه‌ای') >= 0 && built.indexOf('dashLayoutGet') >= 0 && built.indexOf('DASH_WIDGETS') >= 0 && built.indexOf('dashEditDlg') >= 0 && built.indexOf('dashpref:') >= 0 && built.indexOf('homeWidgets') >= 0 && built.indexOf('myTicketsBox') >= 0 && built.indexOf('serverStatusBox') >= 0 && portalHtml.indexOf('id=\"pUser\"') >= 0 && portalHtml.indexOf('id=\"pPass\"') >= 0 && portalHtml.indexOf('/api/portal/negotiate') >= 0 && portalHtml.indexOf('applyLogin') >= 0 && portalHtml.indexOf('id=\"nid\"') < 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION=\"2.40\"') >= 0) + ' portal=' + (portalHtml.indexOf('id=\"pUser\"') >= 0));",
    "  check('V238-0 built HTML shows v2.40 + widget markers (no portal)', built.indexOf('APP_VERSION=\"2.40\"') >= 0 && built.indexOf('v2.40 • شبکه‌ای') >= 0 && built.indexOf('dashLayoutGet') >= 0 && built.indexOf('DASH_WIDGETS') >= 0 && built.indexOf('dashEditDlg') >= 0 && built.indexOf('dashpref:') >= 0 && built.indexOf('homeWidgets') >= 0 && built.indexOf('myTicketsBox') >= 0 && built.indexOf('serverStatusBox') >= 0 && built.indexOf('/api/portal/') < 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION=\"2.40\"') >= 0));",
    'V238-0 built HTML shows v2.40 + widget markers (no portal)')
# The AD/Kerberos test user records fed only the portal checks.
splice(V238,
    "  // ---- portal test users (AD + Kerberos principals need a Users record) ----",
    "  check('V238-2c Kerberos test user record created (nationalId 2222222222)', krbRec.ok === true, JSON.stringify(krbRec));",
    "",
    'V238-2B-GONE')
# The whole portal section (V238-10..17) becomes removal asserts.
splice(V238,
    "  // ---- portal: legacy body rejected ----",
    "check('V238-17 portal M6 lockout: 5 wrong passwords, then even the right one gets 429 locked_out', lockFails === 5 && lockedOut.status === 429 && lockedOut.body.error === 'locked_out', JSON.stringify({ lockFails: lockFails, status: lockedOut.status, body: lockedOut.body }));",
    """  // ---- portal removed (v2.40-PORTALMERGE): /portal redirects, /api/portal/* are 404 ----
  const portalPage = await portalCall('/portal', null);
  check('V238-10 /portal redirects to / (302, merged login)', portalPage.status === 302 && String((portalPage.headers || {}).location || '') === '/', 'status=' + portalPage.status + ' location=' + ((portalPage.headers || {}).location || ''));
  const portalLogin = await portalCall('/api/portal/login', { username: '0099887721', password: 'UserPass123!' });
  check('V238-11 POST /api/portal/login is 404 (portal removed)', portalLogin.status === 404, 'status=' + portalLogin.status);
  const portalNeg = await portalCall('/api/portal/negotiate', null);
  check('V238-12 GET /api/portal/negotiate is 404 (portal removed)', portalNeg.status === 404, 'status=' + portalNeg.status);
  const portalTickets = await portalCall('/api/portal/tickets', null);
  check('V238-13 GET /api/portal/tickets is 404 (portal removed)', portalTickets.status === 404, 'status=' + portalTickets.status);
  const portalTasks = await portalCall('/api/portal/tasks', null);
  check('V238-14 GET /api/portal/tasks is 404 (portal removed)', portalTasks.status === 404, 'status=' + portalTasks.status);
  check('V238-15 built HTML has no /api/portal/ references', built.indexOf('/api/portal/') < 0, 'refs=' + (built.indexOf('/api/portal/') >= 0));
""",
    'V238-10 /portal redirects to /')

# ================= check-v2.js =================
# The throttle list mentions the removed portal login; verify-ad is already
# covered by the '/api/admin/verify' prefix.
rep(V2,
    "  if (path.startsWith('/api/admin/verify') || path.startsWith('/api/admin/recover') || path.startsWith('/api/portal/login') || path.startsWith('/api/admin/setup')) {",
    "  if (path.startsWith('/api/admin/verify') || path.startsWith('/api/admin/recover') || path.startsWith('/api/admin/setup')) {",
    'V2-THROTTLE-NO-PORTAL')
# Part C (V19-V22): portal checks become merged-login checks.
splice(V2,
    "    // ---- Part C: employee web portal + desktop download (web-first) ----",
    "check('V22 portal ticket is created, visible to the employee, requester forced to session user', created.body.ok === true && !!createdCode && seenAfter && stAfter.found === true && stAfter.requester === 'U-AD238', JSON.stringify({ createdCode: createdCode, seenAfter: seenAfter, stAfter: stAfter }));",
    """    // ---- Part C: merged employee login + desktop download (web-first) ----
    // v2.40-PORTALMERGE: the portal is gone — the employee logs in through
    // the main login (verify-ad) and works inside the app as role-emp.
    const pilotUsers = JSON.parse(fs.readFileSync('/home/hatch/workspace/kb-app/v2/pilot-data/users.json', 'utf8'));
    const pu = pilotUsers[0]; // U-P001 حسین همدانی
    // V19: /portal redirects to the main login
    const portalPage = await srvCall('/portal', null);
    check('V19 /portal redirects to / (302, merged login)', portalPage.status === 302, JSON.stringify({ status: portalPage.status }));
    // V20 (v2.40-PORTALMERGE): merged login is AD-backed — the AD test user
    // (LDAP-seeded, record created below) logs in with username+password
    // and gets a role-emp token + accountId.
    await loginAs('supervisor', '1234', 'sup');
    const adRec = await evj(`(async function(){ try { const r = await store._fetch('/api/records', { method:'POST', body: JSON.stringify({ token: admin.token, records: [{ collection:'users', id:'U-AD238', data: { id:'U-AD238', firstName:'تستی', lastName:'ای‌دی', nationalId:'0099887721', unit:'فناوری اطلاعات', internalPhone:'2101' }, baseVersion: 0 }] }) }, 8000); const j = await r.json().catch(function(){ return {}; }); return JSON.stringify({ ok: r.ok, status: r.status, j: j }); } catch(e){ return JSON.stringify({ err: String(e) }); } })()`);
    const wrongLogin = await srvCall('/api/admin/verify-ad', { username: '0099887721', password: 'WrongPass!' });
    const goodLogin = await srvCall('/api/admin/verify-ad', { username: '0099887721', password: 'UserPass123!' });
    const pTok = goodLogin.body.token || '';
    check('V20 merged login: wrong password is ad_auth_failed; AD username+password returns a role-emp token + accountId', wrongLogin.body.ok === false && wrongLogin.body.code === 'ad_auth_failed' && !wrongLogin.body.token && adRec.ok === true && goodLogin.body.ok === true && pTok.length >= 32 && goodLogin.body.roleId === 'role-emp' && goodLogin.body.accountId === 'U-AD238' && goodLogin.body.employee === true, JSON.stringify({ wrong: wrongLogin.body.code, rec: adRec, ok: goodLogin.body.ok, roleId: goodLogin.body.roleId, accountId: goodLogin.body.accountId }));
    // V21: the employee state shows only their own tickets, users reduced (no nationalId)
    const empState = await srvCall('/api/state?token=' + encodeURIComponent(pTok), null);
    const empBody = JSON.stringify(empState.body || {});
    const empTickets = (((empState.body || {}).state || empState.body || {}).tickets || []);
    const ownOnly = empTickets.every(function (t) { return t.requesterId === 'U-AD238'; });
    check('V21 employee state: only own tickets, no nationalId anywhere', empState.status === 200 && ownOnly && empBody.indexOf('nationalId') === -1, JSON.stringify({ n: empTickets.length, hasNid: empBody.indexOf('nationalId') >= 0 }));
    // V22: the employee creates a ticket via records; a forged requesterId is refused (403)
    const forged = await srvCall('/api/records', { token: pTok, records: [{ collection: 'tickets', id: 'T-V22-FORGED', data: { id: 'T-V22-FORGED', title: 'جعلی', requesterId: pilotUsers[1].id }, baseVersion: 0 }] }, pTok);
    const created = await srvCall('/api/records', { token: pTok, records: [{ collection: 'tickets', id: 'T-V22-OWN', data: { id: 'T-V22-OWN', title: 'تست کارمند', desc: 'اینترنت قطع است', categoryId: '', requesterId: 'U-AD238' }, baseVersion: 0 }] }, pTok);
    const stAfter = await evj(`(function(){ return store._fetch('/api/state?token=' + encodeURIComponent(admin.token), {}, 5000).then(function(r){ return r.json(); }).then(function(d){ var ts = (d.state || d).tickets || []; var t = ts.find(function(x){ return x.id === 'T-V22-OWN'; }); var f = ts.find(function(x){ return x.id === 'T-V22-FORGED'; }); return JSON.stringify({ found: !!t, requester: t ? t.requesterId : null, forgedFound: !!f }); }).catch(function(e){ return JSON.stringify({ err: String(e) }); }); })()`);
    check('V22 employee ticket: forged requesterId refused (403), own ticket created with requester = session user', forged.status === 403 && created.status === 200 && stAfter.found === true && stAfter.requester === 'U-AD238' && stAfter.forgedFound === false, JSON.stringify({ forged: forged.status, created: created.status, stAfter: stAfter }));""",
    'V19 /portal redirects to /')

print(f'applied={applied} skipped={skipped}')
sys.exit(0)
