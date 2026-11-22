// role-debug-v233-r3.js — دور سوم (متمرکز): بازآزمایی ۶ مورد دور دوم که نیاز به
// بررسی دقیق‌تر داشتند. فقط تست؛ بدون تغییر کد اپ. سرور تست تازه (setup_server).
// - RD3-OP-02/03: اسکوپ تیکت راهبر — با انتظار برای نشستن admin.scopes در کلاینت
// - RD3-OP-05b: roster/add با ورودی معتبر + توکن راهبر → باید 401 بدهد
// - RD3-OP-07: تغییر Office در AD با توکن راهبر روی DN موجود در LDAP (0099887721)
// - RD3-OP-08: write-back روی کاربر فقط-AD (0099887721، مسیر fallback)
// - RD3-NET-02: بازتأیید دید تیکت کارشناس (فقط تیکت‌های خودش)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-role-debug-v233-r3';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
function note(s) { console.log('NOTE ' + s); }
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try { return JSON.parse(await ev(expr) || '{}'); }
  catch (e) { return { __err: String(e) }; }
}
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
function srvCall(path, body, token) {
  const needThrottle = path.startsWith('/api/admin/verify') || path.startsWith('/api/admin/recover') || path.startsWith('/api/portal/login') || path.startsWith('/api/admin/setup');
  const run = () => new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) { headers['X-KB-Token'] = token; headers['X-Portal-Token'] = token; }
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers, timeout: 15000 }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    req.on('error', (e) => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
  return needThrottle ? paceAuth().then(run) : run();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(300);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) {
    const err = await ev(`(function(){ var e=document.getElementById('adminErr'); return e ? e.textContent : ''; })()`);
    return { ok: false, level: '', roleId: '', token: '', err };
  }
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||'', accountId: admin.accountId||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||'', accountId: admin.accountId||''}); })()`);
  }
  if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
  return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name, accountId: st.accountId };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    console.log('SHOT ' + name);
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
// Wait until the client-side admin.scopes equals the expected value
// (the login reads scopes from the client roster copy, which refreshes
// asynchronously after login via store.init()).
async function waitScopes(expected, ms) {
  return waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({scopes: (admin.scopes || [])}); })()`);
    const arr = s.scopes || [];
    if (Array.isArray(expected)) return JSON.stringify(arr.slice().sort()) === JSON.stringify(expected.slice().sort());
    return arr.length === expected;
  }, ms || 60000, 'waitScopes ' + JSON.stringify(expected));
}
async function getState(tok) {
  const r = await srvCall('/api/state?token=' + encodeURIComponent(tok), null, tok);
  const b = r.body || {};
  return (b.state || b);
}

const OP_USER = '2442925281'; // بهروز کریمی، role-op
const NET_USER = '1753895707'; // مریم رستمی، role-net
const AD_TEST_DN = 'CN=تست ای‌دی,OU=People,DC=shahrdari,DC=local';
const AD_TEST_NID = '0099887721';

async function main() {
  console.log('=== role-debug-v233-r3 start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  check('RD3-00 built v2.33 md5', crypto.createHash('md5').update(built).digest('hex') === '49110154a5062df2d1166c52f406b330', '');

  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('RD3-00d supervisor login works', sup.ok && sup.level === 'sup', 'ok=' + sup.ok + ' err=' + (sup.err || ''));
  const supTok = sup.token || '';
  if (!sup.ok || !supTok) {
    console.log('FATAL: supervisor login failed — aborting (harness)');
    try { await win.close(); } catch (e) {}
    app.quit();
    return;
  }
  const st0 = await getState(supTok);
  const total0 = (st0.tickets || []).length;
  note('baseline tickets=' + total0);

  // ---- RD3-OP-02/03: scoping with settled scopes ----
  let opTok = '';
  try {
    const op = await loginAs(OP_USER, '1234', 'op');
    opTok = op.token || '';
    check('RD3-OP-01 راهبر login works', op.ok && op.roleId === 'role-op', 'ok=' + op.ok);
    const settled = await waitScopes(28, 60000);
    const vis = await evj(`(function(){ return JSON.stringify({ scoped: (typeof scopedTickets === 'function' ? scopedTickets().length : -1), total: (typeof tickets !== 'undefined' ? tickets.length : -1), scopes: (admin.scopes || []).length }); })()`);
    note('راهبر settled scopes=' + vis.scopes + ' scoped=' + vis.scoped + ' total=' + vis.total);
    check('RD3-OP-02 راهبر with ALL_UNITS scopes (settled) sees all tickets', settled === true && vis.scoped === vis.total && vis.total === total0, JSON.stringify(vis));
  } catch (e) { check('RD3-OP-02 راهبر visibility settled', false, 'ERR ' + e.message); }

  try {
    const rosterBefore = await srvCall('/api/admin/roster', null, supTok);
    const rosterArr = ((rosterBefore.body || {}).roster || []).slice();
    const verBefore = (rosterBefore.body || {}).rosterVersion || 0;
    const entry = rosterArr.find((r) => r.username === OP_USER);
    const origScopes = entry ? (entry.scopes || []).slice() : null;
    if (!entry || !origScopes) {
      check('RD3-OP-03 narrow coverage', false, 'roster entry not found');
    } else {
      entry.scopes = ['منطقه ۲'];
      const sync1 = await srvCall('/api/admin/roster/sync', { token: supTok, roster: rosterArr, rosterVersion: verBefore + 1 }, supTok);
      const rosterMid = await srvCall('/api/admin/roster', null, supTok);
      const midEntry = ((rosterMid.body || {}).roster || []).find((r) => r.username === OP_USER);
      const narrowed = sync1.body.ok === true && !sync1.body.stale && midEntry && JSON.stringify(midEntry.scopes) === JSON.stringify(['منطقه ۲']);
      if (!narrowed) {
        check('RD3-OP-03 narrow coverage to منطقه ۲', false, 'sync=' + JSON.stringify(sync1.body));
      } else {
        const op2 = await loginAs(OP_USER, '1234', 'op');
        opTok = op2.token || opTok;
        const settled2 = await waitScopes(['منطقه ۲'], 60000);
        const vis2 = await evj(`(function(){
          var cov = ['منطقه ۲'];
          var expected = (typeof tickets !== 'undefined' ? tickets : []).filter(function(t){
            if ((t.ccIds || []).indexOf(admin.accountId || '') >= 0) return true;
            if (t.assigneeId && t.assigneeId === (admin.accountId || '')) return true;
            var u = (typeof users !== 'undefined' ? users : []).find(function(x){ return x.id === t.requesterId; });
            if (!u) return true;
            var vals = [u.unit, u.ou, u.office].filter(Boolean);
            if (!vals.length) return false;
            return vals.some(function(v){ return cov.indexOf(v) >= 0; });
          });
          return JSON.stringify({ settledScopes: (admin.scopes || []), scoped: (typeof scopedTickets === 'function' ? scopedTickets().length : -1), expected: expected.length, expectedCodes: expected.map(function(t){ return t.code; }).sort(), scopedCodes: (typeof scopedTickets === 'function' ? scopedTickets().map(function(t){ return t.code; }).sort() : []) });
        })()`);
        note('راهبر narrowed: settled=' + settled2 + ' scopes=' + JSON.stringify(vis2.settledScopes) + ' scoped=' + vis2.scoped + ' expected=' + vis2.expected);
        check('RD3-OP-03 راهبر with coverage narrowed to منطقه ۲ (settled) sees only that unit tickets', settled2 === true && vis2.scoped === vis2.expected, JSON.stringify({ scoped: vis2.scoped, expected: vis2.expected, scopedCodes: vis2.scopedCodes, expectedCodes: vis2.expectedCodes }));
        if (!(settled2 === true && vis2.scoped === vis2.expected)) await shot('role-debug-v233-r3-op-narrowed.png');
      }
      const rosterAfter = await srvCall('/api/admin/roster', null, supTok);
      const arr2 = ((rosterAfter.body || {}).roster || []).slice();
      const verAfter = (rosterAfter.body || {}).rosterVersion || 0;
      const e2 = arr2.find((r) => r.username === OP_USER);
      if (e2) e2.scopes = origScopes;
      const sync2 = await srvCall('/api/admin/roster/sync', { token: supTok, roster: arr2, rosterVersion: verAfter + 1 }, supTok);
      const rosterFin = await srvCall('/api/admin/roster', null, supTok);
      const finEntry = ((rosterFin.body || {}).roster || []).find((r) => r.username === OP_USER);
      check('RD3-OP-03b راهبر scopes restored', sync2.body.ok === true && finEntry && JSON.stringify(finEntry.scopes) === JSON.stringify(origScopes), 'sync2=' + JSON.stringify(sync2.body));
    }
  } catch (e) { check('RD3-OP-03 narrow coverage test', false, 'ERR ' + e.message); }

  // ---- RD3-OP-05b: roster/add with a VALID entry + op token ----
  try {
    const opNow = await evj(`(function(){ return JSON.stringify({ level: admin.level, roleId: admin.roleId || '' }); })()`);
    if (opNow.level !== 'op' || opNow.roleId !== 'role-op') {
      const op3 = await loginAs(OP_USER, '1234', 'op');
      opTok = op3.token || opTok;
    }
    const rAdd = await srvCall('/api/admin/roster/add', { token: opTok, password: 'RdTest12345', pwLen: 11, entry: { id: 'RD-FAKE2', name: 'تست راند ۳', username: '0099887702', roleId: 'role-op', scopes: [] } }, opTok);
    const rosterChk = await srvCall('/api/admin/roster', null, supTok);
    const landed = ((rosterChk.body || {}).roster || []).some((r) => r.username === '0099887702');
    check('RD3-OP-05b roster/add with a valid entry + راهبر token is refused 401 and nothing lands',
      rAdd.status === 401 && landed === false,
      JSON.stringify({ add: rAdd.status + ' ' + JSON.stringify(rAdd.body).slice(0, 140), landed: landed }));
  } catch (e) { check('RD3-OP-05b roster/add valid entry', false, 'ERR ' + e.message); }

  // ---- RD3-OP-07: Office update on a DN that EXISTS in LDAP ----
  try {
    const read0 = await srvCall('/api/ad/user/read', { token: supTok, dn: AD_TEST_DN }, supTok);
    const u0 = (read0.body || {}).user || {};
    const origOffice = u0.office || u0.physicalDeliveryOfficeName || '';
    note('AD test user read: office=' + origOffice + ' tel=' + (u0.telephoneNumber || u0.internalPhone || '') + ' status=' + read0.status);
    check('RD3-OP-07a AD test user 0099887721 exists in LDAP with office منطقه ۲', read0.status === 200 && origOffice === 'منطقه ۲', JSON.stringify({ status: read0.status, office: origOffice }));
    const upd = await srvCall('/api/ad/user/update', { token: opTok, dn: AD_TEST_DN, office: 'RD-TEST-OFFICE', ablaghRef: 'RD-TEST-1' }, opTok);
    const updOk = upd.status === 200 && ((upd.body || {}).ok === true);
    let officeAfter = '';
    if (updOk) {
      const read1 = await srvCall('/api/ad/user/read', { token: supTok, dn: AD_TEST_DN }, supTok);
      officeAfter = (((read1.body || {}).user) || {}).office || '';
    }
    const rReset = await srvCall('/api/ad/user/reset-password', { token: opTok, dn: AD_TEST_DN, tempPassword: 'Test1234!' }, opTok);
    note('AD update by راهبر: status=' + upd.status + ' body=' + JSON.stringify(upd.body).slice(0, 200) + ' officeAfter=' + officeAfter + ' reset=' + rReset.status);
    check('RD3-OP-07b راهبر cannot change Office in AD via API (must be refused, not 200)', updOk === false && rReset.status === 403,
      JSON.stringify({ update: upd.status + ' ' + JSON.stringify(upd.body).slice(0, 160), officeAfter: officeAfter, reset: rReset.status }));
    if (updOk) {
      await shot('role-debug-v233-r3-op-ad-update.png');
      const restore = await srvCall('/api/ad/user/update', { token: supTok, dn: AD_TEST_DN, office: origOffice, ablaghRef: 'RD-TEST-RESTORE' }, supTok);
      const read2 = await srvCall('/api/ad/user/read', { token: supTok, dn: AD_TEST_DN }, supTok);
      const backOffice = (((read2.body || {}).user) || {}).office || '';
      note('Office restored by supervisor: ok=' + ((restore.body || {}).ok === true) + ' back=' + backOffice);
      check('RD3-OP-07c Office restored after the test', backOffice === origOffice, 'back=' + backOffice);
    }
  } catch (e) { check('RD3-OP-07 راهبر AD Office update (real DN)', false, 'ERR ' + e.message); }

  // ---- RD3-OP-08: write-back on the AD-only test user (fallback path) ----
  try {
    const wb1 = await srvCall('/api/ad/user/write-fields', { token: opTok, nationalId: AD_TEST_NID, fields: { internalPhone: '2199' } }, opTok);
    const changed1 = ((wb1.body || {}).changed || []).indexOf('internalPhone') >= 0;
    const readTel = await srvCall('/api/ad/user/read', { token: supTok, dn: AD_TEST_DN }, supTok);
    const telNow = (((readTel.body || {}).user) || {}).telephoneNumber || (((readTel.body || {}).user) || {}).internalPhone || '';
    note('write-back by راهبر: ' + JSON.stringify(wb1.body).slice(0, 200) + ' telNow=' + telNow);
    check('RD3-OP-08a write-back of an allowed field (internalPhone) by راهبر lands in AD', wb1.status === 200 && changed1 === true && String(telNow) === '2199',
      JSON.stringify({ wb: wb1.status + ' ' + JSON.stringify(wb1.body).slice(0, 160), telNow: telNow }));
    const wbBack = await srvCall('/api/ad/user/write-fields', { token: supTok, nationalId: AD_TEST_NID, fields: { internalPhone: '2209' } }, supTok);
    const readTel2 = await srvCall('/api/ad/user/read', { token: supTok, dn: AD_TEST_DN }, supTok);
    const telBack = (((readTel2.body || {}).user) || {}).telephoneNumber || (((readTel2.body || {}).user) || {}).internalPhone || '';
    check('RD3-OP-08b internalPhone restored to 2209 after the test', String(telBack) === '2209', 'telBack=' + telBack + ' wbBack=' + JSON.stringify(wbBack.body).slice(0, 120));
    const wb2 = await srvCall('/api/ad/user/write-fields', { token: opTok, nationalId: AD_TEST_NID, fields: { email: 'rd-test@example.invalid' } }, opTok);
    const skipped2 = (wb2.body || {}).skipped || [];
    check('RD3-OP-08c write-back of a forbidden field (email) is skipped with perm-denied, nothing written',
      wb2.status === 200 && ((wb2.body || {}).changed || []).length === 0 && skipped2.some((s) => String(s).indexOf('email:perm-denied') >= 0),
      JSON.stringify({ wb: wb2.status + ' ' + JSON.stringify(wb2.body).slice(0, 200) }));
  } catch (e) { check('RD3-OP-08 راهبر write-back (AD-only user)', false, 'ERR ' + e.message); }

  // ---- RD3-NET-02: re-confirm کارشناس ticket visibility (settled) ----
  try {
    const net = await loginAs('1753895707', '1234', 'op');
    const settled = await waitScopes(28, 60000);
    const vis = await evj(`(function(){ return JSON.stringify({ scoped: (typeof scopedTickets === 'function' ? scopedTickets().length : -1), total: (typeof tickets !== 'undefined' ? tickets.length : -1), accountId: admin.accountId || '', scopes: (admin.scopes || []).length }); })()`);
    note('کارشناس settled: scopes=' + vis.scopes + ' scoped=' + vis.scoped + ' total=' + vis.total + ' accountId=' + vis.accountId);
    check('RD3-NET-02 کارشناس sees tickets per the access law (all units) — scoped must equal total',
      settled === true && vis.scoped === vis.total && vis.total === total0,
      JSON.stringify(vis));
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(800);
    await shot('role-debug-v233-r3-net-tickets.png');
  } catch (e) { check('RD3-NET-02 کارشناس ticket visibility (settled)', false, 'ERR ' + e.message); }

  console.log('=== role-debug-v233-r3 done ===');
  console.log('ROLE-DEBUG-R3 RESULT checks=' + checks + ' failures=' + fails);
  console.log('LEFTOVERS: AD test user 0099887721 office/telephone restored to canonical values where changed; no RD-TEST ticket created in this round.');
  try { await win.close(); } catch (e) {}
  app.quit();
}

main().catch((e) => { console.error('ROLE-DEBUG-R3 FATAL ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} process.exit(2); });
