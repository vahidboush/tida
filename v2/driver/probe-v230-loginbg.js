// check-v230.js — v2.30 acceptance checks.
// Items: 3 post pencils; 4 chapter-based quiz (12 Qs, 2/chapter, no «درس N»
// labels); 10 book gate (role-sw/guest); 11 server role seed; 16 login
// background + AD settings from the supervisor settings; 22 multi-select
// delivery filter; 7 supervisor-log panel (hash-first login); employment
// types (two ticks, delivery gate, prev-type warning); supervisor
// self-sufficiency (poll interval, backup interval, session timeout,
// default ticket priority, lessons manager).
// Harness copied from check-v229.js (electron 1914x1020, dark theme).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323, fresh server).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const BUILT = '/home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v230-bgp';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v230-probebg-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) {
    const wait = 61000 - (now - authReqTimes[0]);
    if (wait > 0) await sleep(wait);
  }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
// Create a user through the real user form; returns {promptShown, id, emp}.
// The v2.18 ablagh prompt after a NEW user is dismissed with «فعلا نه».
async function createUserViaUI(nid, first, last, empType) {
  await ev(`(function(){ showView('users'); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nid)};
    document.getElementById('uFirstName').value = ${J(first)};
    document.getElementById('uLastName').value = ${J(last)};
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = ${J(empType)};
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for ' + nid);
  if (promptShown) {
    await ev(`(function(){ var b = document.getElementById('v218AblaghLater'); if (b) b.click(); return 'ok'; })()`);
    await sleep(500);
  }
  const rec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', emp: u ? employmentTypeEffective(u) : '' }); })()`);
  return { promptShown, id: rec.id, emp: rec.emp };
}

async function run() {
  const state = async (tag) => {
    const s = await evj(`(function(){ var t = document.getElementById('toast'); return JSON.stringify({ level: admin.level, online: store.online, mode: store.mode, savePending: !!store._savePending, loginBg: (typeof stats !== 'undefined' && stats && stats.loginBg) ? stats.loginBg.slice(0,30) : null, toast: t ? t.textContent : '' }); })()`);
    console.log('PROBE ' + tag + ' ' + JSON.stringify(s));
  };
  const bgApi = async () => (await api('/api/login-bg', '')).body;
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1000);
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('PROBE login ' + JSON.stringify({ ok: sup.ok, level: sup.level }));
  const TEST_BG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await ev(`(function(){ if (!stats) stats = {}; stats.loginBg = ${J(TEST_BG)}; store.save(); return 'ok'; })()`);
  const bgSet = await waitFor(async () => { const b = await bgApi(); return b && b.loginBg === TEST_BG; }, 20000, 'login-bg set');
  console.log('PROBE bgSet ' + bgSet);
  await state('after-set');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(2500);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  console.log('PROBE relogin ' + JSON.stringify({ ok: sup2.ok, level: sup2.level }));
  await state('after-relogin');
  await openSettings('config');
  const btn = await evj(`(function(){ var b = document.getElementById('loginBgResetBtn'); return JSON.stringify({ exists: !!b, hasOnclick: !!(b && b.onclick), visible: !!(b && b.offsetParent) }); })()`);
  console.log('PROBE resetBtn ' + JSON.stringify(btn));
  await ev(`(function(){
    window.__netLog = [];
    const _f = store._fetch.bind(store);
    store._fetch = async function(url, opts, timeout) {
      const r = await _f(url, opts, timeout);
      try { window.__netLog.push(String(url).split('?')[0] + ' ' + (opts && opts.method ? opts.method : 'GET') + ' -> ' + r.status); } catch (e) {}
      return r;
    };
    const d = v2RecDiff(store, null);
    window.__diffAtClick = { needWhole: d.needWhole, items: d.items.length, meta: v2MetaSnapshot(), oldMeta: store._recMeta, version: store.version };
    return 'ok'; })()`);
  await ev(`(function(){ document.getElementById('loginBgResetBtn').click(); return 'ok'; })()`);
  await sleep(500);
  await state('after-click-500ms');
  await sleep(2000);
  await state('after-click-2.5s');
  const net = await ev(`(function(){ return JSON.stringify({ net: window.__netLog || [], diffAtClick: window.__diffAtClick || null, version: store.version }); })()`);
  console.log('PROBE net ' + net);
  const bgReset = await waitFor(async () => { const b = await bgApi(); return b && b.loginBg === ''; }, 15000, 'login-bg reset');
  console.log('PROBE bgReset ' + bgReset);
  await state('after-wait');
  console.log('PROBE done');
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v230bgp', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { console.log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 300000);
