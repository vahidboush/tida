// role-debug-v233.js — دور دیباگ نقش‌محور سامانه v2.33 (فقط تست؛ بدون تغییر کد اپ).
// سه نقش: کارمند ساده (پورتال)، راهبر (role-op)، کارشناس شبکه و سخت‌افزار (role-net).
// سرور تست تازه (setup_server) + بیلد v2.33. هر مورد خراب شناسه RD-* می‌گیرد.
// Usage: fresh server on 3323, then:
//   DISPLAY=:99 electron driver/role-debug-v233.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-role-debug-v233';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const notes = [];
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
function note(s) { notes.push(s); console.log('NOTE ' + s); }
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try { return JSON.parse(await ev(expr) || '{}'); }
  catch (e) { return { __err: String(e) }; }
}
// Node-side HTTP helper (main process talks to the test server directly).
// Auth endpoints share the CC6.8 10/min/IP budget with UI logins — one gate.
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
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
// loginAs locks first (so requireAdmin always shows the dialog even when a
// higher session is active), then fills the dialog. (Copied from check-v233.)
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
async function getState(tok) {
  const r = await srvCall('/api/state?token=' + encodeURIComponent(tok), null, tok);
  const b = r.body || {};
  return (b.state || b);
}
async function setLock(tok, locked) {
  const r = await srvCall('/api/ad/safety-lock', { token: tok, locked: !!locked }, tok);
  return r;
}

const EMP_NID = '1389296078'; // حسین همدانی U-P001
const EMP_PHONE = '2101';
const OP_USER = '2442925281'; // بهروز کریمی، role-op
const NET_USER = '1753895707'; // مریم رستمی، role-net
const HMD_DN = 'CN=حسین همدانی,OU=People,DC=shahrdari,DC=local';

async function main() {
  console.log('=== role-debug-v233 start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const md5 = crypto.createHash('md5').update(built).digest('hex');
  check('RD-00 built v2.33 md5 matches the delivered build', md5 === '49110154a5062df2d1166c52f406b330', 'md5=' + md5);
  check('RD-00b built HTML shows APP_VERSION 2.33', built.indexOf('APP_VERSION="2.33"') >= 0, '');

  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  // The file:// app has no server configured by default — point it at the
  // test server like check-v233 does, or every login fails "server unavailable".
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  const health = await srvCall('/api/health', null, '');
  check('RD-00c test server healthy', health.status === 200, 'status=' + health.status);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('RD-00d supervisor login works', sup.ok && sup.level === 'sup', 'ok=' + sup.ok + ' err=' + (sup.err || ''));
  const supTok = sup.token || '';
  if (!sup.ok || !supTok) {
    console.log('FATAL: supervisor login failed — aborting the round (harness, not a product verdict)');
    try { await win.close(); } catch (e) {}
    app.quit();
    return;
  }
  const st0 = await getState(supTok);
  const totalTickets0 = (st0.tickets || []).length;
  const totalUsers0 = (st0.users || []).length;
  note('baseline: tickets=' + totalTickets0 + ' users=' + totalUsers0);
  check('RD-00e baseline pilot state present (15 tickets, 100 users)', totalTickets0 === 15 && totalUsers0 === 100, 'tickets=' + totalTickets0 + ' users=' + totalUsers0);

  // ================= Phase 1 — کارمند ساده (پورتال) =================
  let pTok = '', rdCode = '', rdTicketId = '', replyLanded = false;
  try {
    const badLogin = await srvCall('/api/portal/login', { nationalId: EMP_NID, internalPhone: '9999' });
    const goodLogin = await srvCall('/api/portal/login', { nationalId: EMP_NID, internalPhone: EMP_PHONE });
    pTok = (goodLogin.body || {}).token || '';
    check('RD-EMP-01 portal login: wrong phone 401, right credentials return token + name',
      badLogin.status === 401 && goodLogin.body.ok === true && pTok.length >= 32 && !!goodLogin.body.name,
      JSON.stringify({ bad: badLogin.status, ok: goodLogin.body.ok, name: goodLogin.body.name }));
  } catch (e) { check('RD-EMP-01 portal login', false, 'ERR ' + e.message); }

  try {
    const myT = await srvCall('/api/portal/tickets', null, pTok);
    const list = (myT.body || {}).tickets || [];
    const allOwn = list.every((t) => (t.requesterId === 'U-P001' || t.requesterNationalId === EMP_NID || !t.requesterId));
    const noLeak = JSON.stringify(myT.body).indexOf('1111111111') === -1 && JSON.stringify(myT.body).indexOf('2222222222') === -1;
    check('RD-EMP-02 portal ticket list returns only own tickets', myT.body.ok === true && Array.isArray(list) && allOwn && noLeak,
      'n=' + list.length + ' allOwn=' + allOwn + ' noLeak=' + noLeak);
  } catch (e) { check('RD-EMP-02 portal ticket list', false, 'ERR ' + e.message); }

  try {
    const title = 'RD-TEST-پورتال-تیکت-' + Date.now();
    const created = await srvCall('/api/portal/tickets', { title: title, description: 'اینترنت ساختمان قطع است (تست نقش‌محور)', categoryId: 'tc-network', requesterId: 'U-P002' }, pTok);
    rdCode = ((created.body || {}).ticket || {}).code || '';
    const listAfter = await srvCall('/api/portal/tickets', null, pTok);
    const seenAfter = ((listAfter.body || {}).tickets || []).some((t) => t.code === rdCode);
    const stAfter = await getState(supTok);
    const tRec = (stAfter.tickets || []).find((x) => x.code === rdCode);
    rdTicketId = tRec ? tRec.id : '';
    check('RD-EMP-03 portal creates ticket, visible to employee, requester forced to session user',
      created.body.ok === true && !!rdCode && seenAfter && !!tRec && tRec.requesterId === 'U-P001',
      JSON.stringify({ createdCode: rdCode, seenAfter: seenAfter, requester: tRec ? tRec.requesterId : null }));
    if (tRec) {
      const assignee = tRec.assigneeId || '';
      let resolved = 'none';
      if (assignee) {
        const inUsers = (stAfter.users || []).some((u) => u.id === assignee);
        const roster = await srvCall('/api/admin/roster', null, supTok);
        const inRoster = ((roster.body || {}).roster || []).some((r) => r.id === assignee || r.username === assignee);
        resolved = inUsers ? 'users-record' : (inRoster ? 'roster' : 'UNRESOLVED');
      }
      const hist = JSON.stringify(tRec.history || tRec.routingLog || []);
      const supQueue = !assignee && (hist.indexOf('supervisor') >= 0 || hist.indexOf('سرپرست') >= 0 || hist.indexOf('queue') >= 0);
      note('RD-TEST ticket assignee=' + (assignee || '(empty)') + ' resolved=' + resolved + ' status=' + tRec.status + ' supQueueHint=' + supQueue);
      check('RD-EMP-03b auto-routing assigned the portal ticket to a real operator or an explicit supervisor queue',
        (assignee !== '' && resolved !== 'UNRESOLVED') || supQueue,
        'assignee=' + assignee + ' resolved=' + resolved + ' status=' + tRec.status);
    } else {
      check('RD-EMP-03b auto-routing assigned the portal ticket', false, 'ticket not found in server state');
    }
  } catch (e) { check('RD-EMP-03 portal create ticket', false, 'ERR ' + e.message); }

  try {
    // No pilot user has mobile/mobilePersonal set — set them first (same
    // pattern as check-v233 V233-34: sup edits U-P001 in the user form).
    await ev(`(function(){ showView('users'); return 'ok'; })()`);
    await sleep(1200);
    await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
    await sleep(1200);
    await ev(`(function(){
      document.getElementById('uMobile').value = '09120001111';
      document.getElementById('uMobilePersonal').value = '09120002222';
      document.getElementById('uIpPhone').value = '4101';
      document.getElementById('uEmployeeID').value = '77881';
      document.getElementById('userSaveBtn').click(); return 'ok';
    })()`);
    await sleep(2000);
    const uSaved = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); return JSON.stringify(u ? {mobile: u.mobile, mp: u.mobilePersonal} : null); })()`);
    check('RD-EMP-04a setup: mobile/mobilePersonal saved on U-P001', uSaved && uSaved.mobile === '09120001111' && uSaved.mp === '09120002222', JSON.stringify(uSaved));
    const dNoTok = await srvCall('/api/directory?q=' + encodeURIComponent('حسین همدانی'), null, '');
    const dSup = await srvCall('/api/directory?q=' + encodeURIComponent('حسین همدانی') + '&token=' + encodeURIComponent(supTok), null, supTok);
    const dPortal = await srvCall('/api/directory?q=' + encodeURIComponent('حسین همدانی') + '&token=' + encodeURIComponent(pTok), null, pTok);
    const eNoTok = (((dNoTok.body || {}).data || {}).entries || (dNoTok.body || {}).entries || [])[0];
    const eSup = (((dSup.body || {}).data || {}).entries || (dSup.body || {}).entries || [])[0];
    const ePortal = (((dPortal.body || {}).data || {}).entries || (dPortal.body || {}).entries || [])[0];
    note('directory: noTok=' + JSON.stringify(eNoTok) + ' | sup=' + JSON.stringify(eSup) + ' | portal=' + JSON.stringify(ePortal));
    check('RD-EMP-04 directory: with login shows personal mobile, without login hides it (org mobile in both)',
      dNoTok.status === 200 && eNoTok && !eNoTok.mobilePersonal && eNoTok.mobile === '09120001111' && dSup.status === 200 && eSup && eSup.mobilePersonal === '09120002222' && eSup.mobile === '09120001111',
      'noTokMP=' + (eNoTok && eNoTok.mobilePersonal) + ' supMP=' + (eSup && eSup.mobilePersonal) + ' portalMP=' + (ePortal && ePortal.mobilePersonal));
    note('RD-EMP-04b portal-token directory mobilePersonal=' + (ePortal && ePortal.mobilePersonal) + ' (observed; portal is a separate surface)');
  } catch (e) { check('RD-EMP-04 directory mobilePersonal', false, 'ERR ' + e.message); }

  try {
    const rRoster = await srvCall('/api/admin/roster', null, pTok);
    const rSearch = await srvCall('/api/ad/users/search', { token: pTok, query: 'حسین' }, pTok);
    const rStatus = await srvCall('/api/ad/status?token=' + encodeURIComponent(pTok), null, pTok);
    const statusHasPerms = !!((rStatus.body || {}).perms);
    check('RD-EMP-05 portal token is refused on admin endpoints (roster 401, AD search 401, AD status carries no perms)',
      (rRoster.status === 401 || rRoster.status === 403) && (rSearch.status === 401 || rSearch.status === 403) && rStatus.status === 200 && !statusHasPerms,
      JSON.stringify({ roster: rRoster.status, search: rSearch.status, status: rStatus.status, statusHasPerms: statusHasPerms }));
  } catch (e) { check('RD-EMP-05 portal token on admin endpoints', false, 'ERR ' + e.message); }

  try {
    const empApp = await loginAs(EMP_NID, '1234', 'op');
    check('RD-EMP-06 employee cannot log into the operator app with nationalId (no roster account)', empApp.ok === false, 'ok=' + empApp.ok + ' err=' + (empApp.err || ''));
  } catch (e) { check('RD-EMP-06 employee operator-app login', false, 'ERR ' + e.message); }

  try {
    await win.loadURL(SRV + '/portal');
    await sleep(2500);
    const portalDom = await evj(`(function(){
      var hasForm = !!document.getElementById('nid') && !!document.getElementById('phone') && !!document.getElementById('loginBtn');
      var hasAdminNav = !!document.getElementById('serverBtn') || !!document.getElementById('userAddBtn') || !!document.getElementById('v2AdBatchGo');
      var txt = document.body ? document.body.innerText || '' : '';
      return JSON.stringify({ hasForm: hasForm, hasAdminNav: hasAdminNav, hasSettingsWord: txt.indexOf('تنظیمات') >= 0 });
    })()`);
    check('RD-EMP-07 portal page has the login form and no operator-admin navigation', portalDom.hasForm === true && portalDom.hasAdminNav === false && portalDom.hasSettingsWord === false, JSON.stringify(portalDom));
    // Log into the portal UI as the employee and check only own tickets render.
    await ev(`(function(){
      function setVal(id, v){ var el=document.getElementById(id); el.focus(); el.value=''; document.execCommand('insertText', false, v); el.dispatchEvent(new Event('input', {bubbles:true})); }
      setVal('nid', '${EMP_NID}'); setVal('phone', '${EMP_PHONE}');
      document.getElementById('loginBtn').click(); return 'ok';
    })()`);
    const portalIn = await waitFor(async () => {
      const s = await evj(`(function(){ var c=document.getElementById('appCard'); var l=document.getElementById('ticketList'); return JSON.stringify({ shown: !!c && !c.classList.contains('hidden'), rows: l ? l.children.length : -1 }); })()`);
      return s.shown === true && s.rows >= 0;
    }, 15000, 'portal UI login');
    const portalList = await evj(`(function(){ var l=document.getElementById('ticketList'); return JSON.stringify({ rows: l ? l.children.length : -1, text: l ? (l.innerText || '').slice(0, 400) : '' }); })()`);
    check('RD-EMP-07b portal UI login shows only the employee ticket list', portalIn === true && portalList.rows >= 1 && (portalList.text || '').indexOf(rdCode) >= 0,
      JSON.stringify({ portalIn: portalIn, rows: portalList.rows, hasRdCode: (portalList.text || '').indexOf(rdCode) >= 0 }));
    await win.loadURL(HTML);
    await sleep(2500);
    await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
    await sleep(1500);
  } catch (e) { check('RD-EMP-07 portal page UI', false, 'ERR ' + e.message); }

  // ================= Phase 2 — راهبر (role-op) =================
  let opTok = '', opAccountId = '';
  try {
    const op = await loginAs(OP_USER, '1234', 'op');
    opTok = op.token || ''; opAccountId = op.accountId || '';
    check('RD-OP-01 راهبر login works (level op, role-op)', op.ok && op.level === 'op' && op.roleId === 'role-op', 'ok=' + op.ok + ' role=' + op.roleId + ' accountId=' + opAccountId);
  } catch (e) { check('RD-OP-01 راهبر login', false, 'ERR ' + e.message); }

  try {
    const vis = await evj(`(function(){ return JSON.stringify({ scoped: (typeof scopedTickets === 'function' ? scopedTickets().length : -1), total: (typeof tickets !== 'undefined' ? tickets.length : -1) }); })()`);
    note('راهبر visibility (ALL_UNITS fixture): scoped=' + vis.scoped + ' total=' + vis.total);
    check('RD-OP-02 راهبر with ALL_UNITS fixture scopes sees all tickets', vis.scoped === vis.total && vis.total === totalTickets0 + 1, JSON.stringify(vis));
  } catch (e) { check('RD-OP-02 راهبر ticket visibility', false, 'ERR ' + e.message); }

  // Narrow the راهبر coverage to منطقه ۲ via roster/sync (sup), re-login, verify narrowing, restore.
  let narrowWorked = false;
  try {
    const rosterBefore = await srvCall('/api/admin/roster', null, supTok);
    const rosterArr = ((rosterBefore.body || {}).roster || []).slice();
    const verBefore = (rosterBefore.body || {}).rosterVersion || 0;
    const entry = rosterArr.find((r) => r.username === OP_USER);
    const origScopes = entry ? (entry.scopes || []).slice() : null;
    if (!entry || !origScopes) {
      check('RD-OP-03 narrow coverage to منطقه ۲', false, 'roster entry for ' + OP_USER + ' not found');
    } else {
      entry.scopes = ['منطقه ۲'];
      const sync1 = await srvCall('/api/admin/roster/sync', { token: supTok, roster: rosterArr, rosterVersion: verBefore + 1 }, supTok);
      const rosterMid = await srvCall('/api/admin/roster', null, supTok);
      const midEntry = ((rosterMid.body || {}).roster || []).find((r) => r.username === OP_USER);
      const narrowed = sync1.body.ok === true && !sync1.body.stale && midEntry && JSON.stringify(midEntry.scopes) === JSON.stringify(['منطقه ۲']);
      if (narrowed) {
        const op2 = await loginAs(OP_USER, '1234', 'op');
        opTok = op2.token || opTok;
        const vis2 = await evj(`(function(){
          var scoped = (typeof scopedTickets === 'function' ? scopedTickets() : []);
          var expected = (typeof tickets !== 'undefined' ? tickets : []).filter(function(t){
            var u = (typeof users !== 'undefined' ? users : []).find(function(x){ return x.id === t.requesterId; });
            var inUnit = u && (u.unit === 'منطقه ۲' || u.ou === 'منطقه ۲');
            return inUnit || t.assigneeId === '${OP_USER}' || ((t.ccIds || []).indexOf('${OP_USER}') >= 0);
          });
          return JSON.stringify({ scoped: scoped.length, expected: expected.length, scopedCodes: scoped.map(function(t){ return t.code; }).sort(), expectedCodes: expected.map(function(t){ return t.code; }).sort() });
        })()`);
        narrowWorked = vis2.scoped === vis2.expected;
        note('راهبر narrowed to منطقه ۲: scoped=' + vis2.scoped + ' expected=' + vis2.expected);
        check('RD-OP-03 راهبر with coverage narrowed to منطقه ۲ sees only that unit tickets (+own assigned/CC)', narrowWorked, JSON.stringify({ scoped: vis2.scoped, expected: vis2.expected, scopedCodes: vis2.scopedCodes, expectedCodes: vis2.expectedCodes }));
        if (!narrowWorked) await shot('role-debug-v233-op-narrowed.png');
      } else {
        check('RD-OP-03 narrow coverage to منطقه ۲', false, 'sync=' + JSON.stringify(sync1.body) + ' midScopes=' + JSON.stringify(midEntry && midEntry.scopes));
      }
      // Restore ALL_UNITS scopes.
      const rosterAfter = await srvCall('/api/admin/roster', null, supTok);
      const arr2 = ((rosterAfter.body || {}).roster || []).slice();
      const verAfter = (rosterAfter.body || {}).rosterVersion || 0;
      const e2 = arr2.find((r) => r.username === OP_USER);
      if (e2) e2.scopes = origScopes;
      const sync2 = await srvCall('/api/admin/roster/sync', { token: supTok, roster: arr2, rosterVersion: verAfter + 1 }, supTok);
      const rosterFin = await srvCall('/api/admin/roster', null, supTok);
      const finEntry = ((rosterFin.body || {}).roster || []).find((r) => r.username === OP_USER);
      const restored = sync2.body.ok === true && finEntry && JSON.stringify(finEntry.scopes) === JSON.stringify(origScopes);
      note('راهبر scopes restored to ALL_UNITS: ' + restored + ' (n=' + (origScopes || []).length + ')');
      check('RD-OP-03b راهبر scopes restored after the narrowing test', restored === true, 'sync2=' + JSON.stringify(sync2.body));
    }
  } catch (e) { check('RD-OP-03 narrow coverage test', false, 'ERR ' + e.message); }

  try {
    // Page is still in the راهبر session from the re-login above.
    const opNow = await evj(`(function(){ return JSON.stringify({ level: admin.level, roleId: admin.roleId || '' }); })()`);
    if (opNow.level !== 'op' || opNow.roleId !== 'role-op') {
      const op3 = await loginAs(OP_USER, '1234', 'op');
      opTok = op3.token || opTok;
    }
    const opened = await evj(`(function(){ try { openTicketDetail(${J(rdTicketId)}); return JSON.stringify({ ok: true }); } catch(e){ return JSON.stringify({ ok: false, err: String(e) }); } })()`);
    await sleep(1200);
    const boxVisible = await ev(`(function(){ var b=document.getElementById('ticketReplyBox'); var t=document.getElementById('tMsgText'); return (b && b.style.display !== 'none' && t && t.offsetParent !== null) ? 'yes' : 'no'; })()`);
    let replied = false;
    if (boxVisible === 'yes') {
      await ev(`(function(){ var t=document.getElementById('tMsgText'); t.focus(); document.execCommand('insertText', false, 'RD-TEST-پاسخ راهبر — بررسی شد'); document.getElementById('tMsgSendBtn').click(); return 'ok'; })()`);
      replied = await waitFor(async () => {
        const st = await getState(supTok);
        const t = (st.tickets || []).find((x) => x.id === rdTicketId);
        return !!t && JSON.stringify(t).indexOf('RD-TEST-پاسخ راهبر') >= 0;
      }, 20000, 'راهبر reply lands on server');
    }
    check('RD-OP-04 راهبر can reply to an in-scope ticket via the UI', opened.ok === true && boxVisible === 'yes' && replied === true,
      JSON.stringify({ opened: opened, boxVisible: boxVisible, replied: replied }));
    replyLanded = replied === true;
    if (!(opened.ok === true && boxVisible === 'yes' && replied === true)) await shot('role-debug-v233-op-reply.png');
  } catch (e) { check('RD-OP-04 راهبر reply', false, 'ERR ' + e.message); }

  try {
    await ev(`(function(){ showView('users'); refreshUserAddBtn(); return 'ok'; })()`);
    await sleep(600);
    const addBtn = await ev(`(function(){ var b=document.getElementById('userAddBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
    const rAdd = await srvCall('/api/admin/roster/add', { token: opTok, entry: { id: 'RD-FAKE', name: 'تست', username: '0099887701', roleId: 'role-op', scopes: [] } }, opTok);
    const rRemove = await srvCall('/api/admin/roster/remove', { token: opTok, adminId: OP_USER }, opTok);
    const rRec = await srvCall('/api/records', { token: opTok, records: [{ collection: 'users', id: 'U-RD-OP-NEW', data: { id: 'U-RD-OP-NEW', firstName: 'قاچاق', lastName: 'شده', nationalId: '0099887730', unit: 'منطقه ۱', status: 'در حال کار', employmentType: 'et-rasmi' }, baseVersion: 0 }] }, opTok);
    check('RD-OP-05 راهبر cannot create/remove accounts (button hidden, roster add/remove 401, /api/records 403 forbidden-record)',
      addBtn === 'none' && (rAdd.status === 401 || rAdd.status === 403) && (rRemove.status === 401 || rRemove.status === 403) && rRec.status === 403 && JSON.stringify(rRec.body).indexOf('forbidden-record') >= 0,
      JSON.stringify({ addBtn: addBtn, rosterAdd: rAdd.status, rosterRemove: rRemove.status, records: rRec.status + ' ' + JSON.stringify(rRec.body).slice(0, 120) }));
  } catch (e) { check('RD-OP-05 راهبر account create/remove blocked', false, 'ERR ' + e.message); }

  try {
    const rBatch = await srvCall('/api/ad/users/batch', { token: opTok, ablaghRef: 'RD-TEST-1', operations: [{ op: 'disable', dn: HMD_DN }] }, opTok);
    const srvBtn = await ev(`(function(){ var b=document.getElementById('serverBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
    const batchEl = await ev(`(function(){ return document.getElementById('v2AdBatchGo') ? 'present' : 'absent'; })()`);
    check('RD-OP-06 AD batch is closed for راهبر (API 403 supervisor-only, settings button hidden, batch UI absent)',
      rBatch.status === 403 && srvBtn === 'none' && batchEl === 'absent',
      JSON.stringify({ batch: rBatch.status + ' ' + JSON.stringify(rBatch.body).slice(0, 120), serverBtn: srvBtn, batchEl: batchEl }));
  } catch (e) { check('RD-OP-06 راهبر AD batch closed', false, 'ERR ' + e.message); }

  // AD write checks with the safety lock OFF (setup_server leaves it off).
  let opOfficeChanged = false, origOffice = '';
  try {
    const search = await srvCall('/api/ad/users/search', { token: supTok, query: 'حسین' }, supTok);
    const rows = ((search.body || {}).users || (search.body || {}).rows || []);
    const dn = (rows[0] && (rows[0].dn || rows[0].DN || rows[0].distinguishedName)) || HMD_DN;
    const read0 = await srvCall('/api/ad/user/read', { token: opTok, dn: dn }, opTok);
    origOffice = ((read0.body || {}).user || read0.body || {}).office || ((read0.body || {}).user || {}).physicalDeliveryOfficeName || '';
    const upd = await srvCall('/api/ad/user/update', { token: opTok, dn: dn, office: 'RD-TEST-OFFICE', ablaghRef: 'RD-TEST-1' }, opTok);
    if (upd.status === 200 && ((upd.body || {}).ok === true)) {
      const read1 = await srvCall('/api/ad/user/read', { token: supTok, dn: dn }, supTok);
      const newOffice = ((read1.body || {}).user || read1.body || {}).office || '';
      opOfficeChanged = newOffice === 'RD-TEST-OFFICE';
      note('RD-OP-07 AD Office update by راهبر returned 200; office now=' + newOffice + ' (orig=' + origOffice + ')');
    }
    const rReset = await srvCall('/api/ad/user/reset-password', { token: opTok, dn: dn, tempPassword: 'Test1234!' }, opTok);
    check('RD-OP-07 راهبر cannot change Office/OU in AD without a tick (API must refuse) and cannot reset passwords (403 supervisor-only)',
      !(upd.status === 200 && ((upd.body || {}).ok === true)) && rReset.status === 403,
      JSON.stringify({ update: upd.status + ' ' + JSON.stringify(upd.body).slice(0, 160), officeChanged: opOfficeChanged, reset: rReset.status + ' ' + JSON.stringify(rReset.body).slice(0, 120) }));
    if (!(upd.status === 200 && ((upd.body || {}).ok === true)) && rReset.status === 403) { /* expected */ }
    else { await shot('role-debug-v233-op-ad-update.png'); }
    if (opOfficeChanged) {
      const restore = await srvCall('/api/ad/user/update', { token: supTok, dn: dn, office: origOffice, ablaghRef: 'RD-TEST-RESTORE' }, supTok);
      const read2 = await srvCall('/api/ad/user/read', { token: supTok, dn: dn }, supTok);
      const backOffice = ((read2.body || {}).user || read2.body || {}).office || '';
      note('RD-OP-07 Office restored by supervisor: ok=' + ((restore.body || {}).ok === true) + ' office back=' + backOffice);
      check('RD-OP-07b Office value restored after the test', backOffice === origOffice, 'back=' + backOffice + ' orig=' + origOffice);
    }
  } catch (e) { check('RD-OP-07 راهبر AD Office/reset-password blocked', false, 'ERR ' + e.message); }

  try {
    const wb1 = await srvCall('/api/ad/user/write-fields', { token: opTok, nationalId: EMP_NID, fields: { internalPhone: '2199' } }, opTok);
    const changed1 = ((wb1.body || {}).changed || []).indexOf('internalPhone') >= 0;
    const readTel = await srvCall('/api/ad/user/read', { token: supTok, dn: HMD_DN }, supTok);
    const telNow = ((readTel.body || {}).user || readTel.body || {}).telephoneNumber || ((readTel.body || {}).user || {}).internalPhone || '';
    check('RD-OP-08a write-back of an allowed field (internalPhone) by راهبر lands in AD', wb1.status === 200 && changed1 === true && (telNow === '2199' || telNow === 2199),
      JSON.stringify({ wb: wb1.status + ' ' + JSON.stringify(wb1.body).slice(0, 160), telNow: telNow }));
    const wbBack = await srvCall('/api/ad/user/write-fields', { token: supTok, nationalId: EMP_NID, fields: { internalPhone: '2101' } }, supTok);
    const readTel2 = await srvCall('/api/ad/user/read', { token: supTok, dn: HMD_DN }, supTok);
    const telBack = ((readTel2.body || {}).user || readTel2.body || {}).telephoneNumber || ((readTel2.body || {}).user || {}).internalPhone || '';
    note('internalPhone restored: ' + telBack + ' (wbBack=' + JSON.stringify(wbBack.body).slice(0, 120) + ')');
    check('RD-OP-08b internalPhone restored to 2101 after the test', telBack === '2101' || telBack === 2101, 'telBack=' + telBack);
    const wb2 = await srvCall('/api/ad/user/write-fields', { token: opTok, nationalId: EMP_NID, fields: { email: 'rd-test@example.invalid' } }, opTok);
    const skipped2 = (wb2.body || {}).skipped || [];
    check('RD-OP-08c write-back of a forbidden field (email) is skipped with perm-denied, nothing written',
      wb2.status === 200 && ((wb2.body || {}).changed || []).length === 0 && skipped2.some((s) => String(s).indexOf('email:perm-denied') >= 0),
      JSON.stringify({ wb: wb2.status + ' ' + JSON.stringify(wb2.body).slice(0, 200) }));
  } catch (e) { check('RD-OP-08 راهبر write-back field perms', false, 'ERR ' + e.message); }

  try {
    // UI-level field permissions for راهبر (page is still in the op session).
    await ev(`(function(){ showView('users'); return 'ok'; })()`);
    await sleep(1200);
    await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
    await sleep(1200);
    const fPerms = await evj(`(function(){
      var ids = ['uInternalPhone','uPost','uOrgTitle','uMobile','uMobilePersonal','uIpPhone','uEmployeeID','uDisplayName','uDescription'];
      var out = {};
      ids.forEach(function(id){ var e = document.getElementById(id); out[id] = e ? !!e.disabled : 'missing'; });
      return JSON.stringify(out);
    })()`);
    await ev(`(function(){ var b=document.getElementById('userCancelBtn'); if(b) b.click(); else if (typeof closeDrawers === 'function') closeDrawers(); return 'ok'; })()`);
    await sleep(600);
    note('راهبر user-form field disabled states: ' + JSON.stringify(fPerms));
    check('RD-OP-08d user form for راهبر: allowed fields (internalPhone/post/orgTitle) editable, AD-catalog fields (mobile/ipPhone/employeeID/displayName/description) disabled',
      fPerms.uInternalPhone === false && fPerms.uPost === false && fPerms.uOrgTitle === false && fPerms.uMobile === true && fPerms.uIpPhone === true && fPerms.uEmployeeID === true && fPerms.uDisplayName === true && fPerms.uDescription === true,
      JSON.stringify(fPerms));
  } catch (e) { check('RD-OP-08d راهبر user-form field states', false, 'ERR ' + e.message); }

  try {
    const sStatus = await srvCall('/api/ad/status?token=' + encodeURIComponent(opTok), null, opTok);
    const sSearch = await srvCall('/api/ad/users/search', { token: opTok, query: 'حسین' }, opTok);
    const sLookup = await srvCall('/api/ad/user/lookup', { token: opTok, nationalId: EMP_NID }, opTok);
    check('RD-OP-09 AD reads are open for راهبر (status 200, search 200) but single-fetch without the tick is 403 ad-perm-denied',
      sStatus.status === 200 && sSearch.status === 200 && sLookup.status === 403 && JSON.stringify(sLookup.body).indexOf('ad-perm-denied') >= 0,
      JSON.stringify({ status: sStatus.status, search: sSearch.status, lookup: sLookup.status + ' ' + JSON.stringify(sLookup.body).slice(0, 140) }));
  } catch (e) { check('RD-OP-09 راهبر AD reads', false, 'ERR ' + e.message); }

  // ================= Phase 3 — کارشناس شبکه و سخت‌افزار (role-net) =================
  let netTok = '';
  try {
    const net = await loginAs(NET_USER, '1234', 'op');
    netTok = net.token || '';
    check('RD-NET-01 کارشناس login works (level op, role-net)', net.ok && net.level === 'op' && net.roleId === 'role-net', 'ok=' + net.ok + ' role=' + net.roleId + ' accountId=' + (net.accountId || ''));
  } catch (e) { check('RD-NET-01 کارشناس login', false, 'ERR ' + e.message); }

  try {
    const vis = await evj(`(function(){ return JSON.stringify({ scoped: (typeof scopedTickets === 'function' ? scopedTickets().length : -1), total: (typeof tickets !== 'undefined' ? tickets.length : -1), accountId: admin.accountId || '' }); })()`);
    note('کارشناس visibility: scoped=' + vis.scoped + ' total=' + vis.total + ' accountId=' + vis.accountId + ' (code: role-net sees only own-assigned tickets)');
    check('RD-NET-02 کارشناس sees tickets per the access law (all units) — scoped must equal total',
      vis.scoped === vis.total && vis.total === totalTickets0 + 1,
      JSON.stringify(vis));
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(800);
    await shot('role-debug-v233-net-tickets.png');
  } catch (e) { check('RD-NET-02 کارشناس ticket visibility', false, 'ERR ' + e.message); }

  try {
    const rCreate = await srvCall('/api/ad/user/create', { token: netTok, cn: 'RD Test', givenName: 'RD', sn: 'Test', samAccountName: 'rd.test', ablaghRef: 'RD-TEST-1' }, netTok);
    const rSync = await srvCall('/api/ad/sync-now', { token: netTok }, netTok);
    const rLock = await srvCall('/api/ad/safety-lock', { token: netTok, locked: true }, netTok);
    const srvBtn = await ev(`(function(){ var b=document.getElementById('serverBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
    check('RD-NET-03 کارشناس AD actions are tick-gated (create 403, sync-now 403, lock toggle 401) and settings button hidden',
      rCreate.status === 403 && JSON.stringify(rCreate.body).indexOf('ad-perm-denied') >= 0 && rSync.status === 403 && JSON.stringify(rSync.body).indexOf('ad-perm-denied') >= 0 && (rLock.status === 401 || rLock.status === 403) && srvBtn === 'none',
      JSON.stringify({ create: rCreate.status, sync: rSync.status, lock: rLock.status, serverBtn: srvBtn }));
  } catch (e) { check('RD-NET-03 کارشناس AD actions gated', false, 'ERR ' + e.message); }

  // Lock ON (by supervisor): writes blocked, reads open — for the کارشناس.
  try {
    const lockOn = await setLock(supTok, true);
    const lockOk = lockOn.body.ok === true && lockOn.body.safetyLock === true;
    check('RD-NET-04a supervisor can turn the AD safety lock ON', lockOk, JSON.stringify(lockOn.body));
    if (lockOk) {
      const nStatus = await srvCall('/api/ad/status?token=' + encodeURIComponent(netTok), null, netTok);
      const nSearch = await srvCall('/api/ad/users/search', { token: netTok, query: 'حسین' }, netTok);
      const nUpd = await srvCall('/api/ad/user/update', { token: netTok, dn: HMD_DN, office: 'RD-TEST-LOCK', ablaghRef: 'RD-TEST-1' }, netTok);
      const nWb = await srvCall('/api/ad/user/write-fields', { token: netTok, nationalId: EMP_NID, fields: { internalPhone: '2198' } }, netTok);
      const headBtn = await ev(`(function(){ var b=document.getElementById('adLockHeadBtn'); return b ? (b.style.display || '(visible)') : 'missing'; })()`);
      check('RD-NET-04b with the lock ON: AD reads stay open (status/search 200), writes refused read-only (update + write-back 403), lock button hidden for کارشناس',
        nStatus.status === 200 && nSearch.status === 200 && nUpd.status === 403 && JSON.stringify(nUpd.body).indexOf('فقط‌خواندنی') >= 0 && nWb.status === 403 && JSON.stringify(nWb.body).indexOf('فقط‌خواندنی') >= 0 && headBtn === 'none',
        JSON.stringify({ status: nStatus.status, search: nSearch.status, update: nUpd.status + ' ' + JSON.stringify(nUpd.body).slice(0, 120), wb: nWb.status + ' ' + JSON.stringify(nWb.body).slice(0, 120), headBtn: headBtn }));
      const lockOff = await setLock(supTok, false);
      const offOk = lockOff.body.ok === true && lockOff.body.safetyLock === false;
      note('lock restored OFF after the test: ' + offOk);
      check('RD-NET-04c safety lock restored to OFF after the test', offOk, JSON.stringify(lockOff.body));
    }
  } catch (e) { check('RD-NET-04 lock behavior for کارشناس', false, 'ERR ' + e.message); }

  console.log('=== role-debug-v233 done ===');
  console.log('ROLE-DEBUG RESULT checks=' + checks + ' failures=' + fails);
  console.log('LEFTOVERS: RD-TEST ticket code=' + rdCode + ' (portal-created' + (replyLanded ? ', with one راهبر reply' : ', reply did NOT land') + '); AD values restored (Office/internalPhone) where changed; U-P001 mobile/mobilePersonal set to test values 09120001111/09120002222.');
  console.log('NOTES:');
  notes.forEach((n) => console.log(' - ' + n));
  try { await win.close(); } catch (e) {}
  app.quit();
}

main().catch((e) => { console.error('ROLE-DEBUG FATAL ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} process.exit(2); });
