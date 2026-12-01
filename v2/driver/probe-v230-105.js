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
const PROFILE = OUT + '/profile-probe-105';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v230-console.log';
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
const navEv = []; /* PROBE-RELOAD: count dom-ready/did-finish-load to prove a mid-boot reload */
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
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login: ' + JSON.stringify(sup));
  await ev(`(function(){ try { logChange('add', 'user', 'تست لاگ v230', 'ردیف لاگ برای آزمون پنل سرپرست'); } catch(e){} return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  win.webContents.once('dom-ready', () => { ev(INSTALL_TRACE + ';window.__probeMark="dom-ready";').catch(() => {}); });
  await win.loadURL(HTML + '#supervisorLog');
  // Poll the hash every ~50ms from load: WHEN it clears (sync boot vs the
  // 1s interval tick vs an async fetch) identifies the clearer.
  const loadT0 = Date.now();
  let hashSeen = null, toSeen = null;
  for (let i = 0; i < 50; i++) {
    await sleep(50);
    const s = await evj(`(function(){ return JSON.stringify({ hash: location.hash, view: (typeof view !== 'undefined' ? view : '?'), level: (typeof admin !== 'undefined' ? admin.level : '?'), to: performance.timeOrigin }); })()`).catch(() => null);
    if (!s) continue;
    if (hashSeen === null) hashSeen = s.hash;
    if (toSeen === null) toSeen = s.to; else if (s.to !== toSeen) { log('PROBE timeOrigin CHANGED at +' + (Date.now() - loadT0) + 'ms (was ' + toSeen + ', now ' + s.to + ') — PAGE RELOADED'); toSeen = s.to; }
    if (s.hash !== '#supervisorLog') { log('PROBE hash cleared at +' + (Date.now() - loadT0) + 'ms after loadURL (first-seen ' + JSON.stringify(hashSeen) + ', now ' + JSON.stringify(s) + ')'); break; }
    if (i === 49) log('PROBE hash intact 2.5s after loadURL');
  }
  const afterLoad = await evj(`(function(){ return JSON.stringify({ hash: location.hash, view: (typeof view !== 'undefined' ? view : '?'), level: admin.level }); })()`);
  log('PROBE after loadURL#supervisorLog: ' + JSON.stringify(afterLoad));
  // Backstop: if dom-ready fired before the handler attached, install now.
  await ev(INSTALL_TRACE);
  const preGate = await evj(`(function(){ var lvl = admin.level; renderSupLog(); return JSON.stringify({ level: lvl, act: document.querySelectorAll('#slActChips .chip').length, kind: document.querySelectorAll('#slKindChips .chip').length }); })()`);
  log('PROBE preGate (logged out chips): ' + JSON.stringify(preGate));
  // (Trace already installed at dom-ready; this is a no-op backstop.)
  await ev(INSTALL_TRACE);
  const t0 = Date.now();
  const sup4 = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login from deep link ms=' + (Date.now()-t0) + ' ' + JSON.stringify(sup4));
  // Sample for 15s like the check's waitFor: log every view/hash transition,
  // so a late clobber (after the 2s mark) is caught too.
  let prevKey = '';
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    const s = await evj(`(function(){ return JSON.stringify({ hash: location.hash, view: view, level: admin.level, rows: document.querySelectorAll('#slList table tbody tr').length, hist: (typeof changeLog !== 'undefined' ? changeLog.length : -1) }); })()`);
    const key = s.view + '|' + s.hash;
    if (key !== prevKey) { log('PROBE sample t+' + (i + 1) + 's: ' + JSON.stringify(s)); prevKey = key; }
  }
  const final = await evj(`(function(){ return JSON.stringify({ hash: location.hash, view: view, level: admin.level, isSup: isSupervisor(), canSupLog: canView('supervisorLog'), rows: document.querySelectorAll('#slList table tbody tr').length, hist: (typeof changeLog !== 'undefined' ? changeLog.length : -1) }); })()`);
  log('PROBE final: ' + JSON.stringify(final));
  const ctx = await ev(`(function(){ return JSON.stringify({ mark: window.__probeMark || null, hashWatch: !!window.__hashWatch }); })()`).catch(() => '{}');
  log('PROBE context: ' + ctx + ' navEv=' + JSON.stringify(navEv));
  const sv = await evj(`(function(){ return JSON.stringify(window.__svLog || []); })()`);
  log('PROBE showView/route trace: ' + JSON.stringify(sv));
  const hl = await evj(`(function(){ return JSON.stringify(window.__hashLog || []); })()`);
  log('PROBE hash transitions: ' + JSON.stringify(hl));
  const rs = await evj(`(function(){ return JSON.stringify(window.__rsLog || []); })()`);
  log('PROBE replaceState calls: ' + JSON.stringify(rs));
}
  // Install the trace at dom-ready of THIS load: the hash clears ~200ms
  // after loadURL resolves, before a post-load install would run.
  // The installer is idempotent — later calls are no-ops.
  const INSTALL_TRACE = `(function(){
    if (!window.__svLog) {
      window.__svLog = [];
      var _sv = showView;
      window.showView = function(v, pushHash, fromMenu){ window.__svLog.push({fn: 'showView', v: v, hashBefore: location.hash, viewBefore: (typeof view !== 'undefined' ? view : '?'), t: Date.now()}); var r = _sv.apply(this, arguments); window.__svLog.push({fn: 'showView-done', v: v, hashAfter: location.hash, viewAfter: (typeof view !== 'undefined' ? view : '?')}); return r; };
      var _rt = route;
      window.route = function(){ window.__svLog.push({fn: 'route', hash: location.hash, level: admin.level, isSup: (typeof isSupervisor === 'function' ? isSupervisor() : '?'), canSupLog: (typeof canView === 'function' ? canView('supervisorLog') : '?'), t: Date.now()}); return _rt.apply(this, arguments); };
    }
    if (!window.__hashWatch) {
      window.__hashLog = [];
      window.__hashPrev = location.hash;
      window.__hashWatch = setInterval(function(){ if (location.hash !== window.__hashPrev) { window.__hashLog.push({ t: Date.now(), from: window.__hashPrev, to: location.hash, view: (typeof view !== 'undefined' ? view : '?'), level: admin.level }); window.__hashPrev = location.hash; } }, 100);
      window.__rsLog = [];
      var _rs = history.replaceState.bind(history);
      history.replaceState = function(){ try { window.__rsLog.push({ t: Date.now(), args: Array.prototype.slice.call(arguments), stack: (new Error().stack || '').split('\\n').slice(1, 5).join(' | ') }); } catch (e) {} return _rs.apply(this, arguments); };
    }
    return 'ok';
  })()`;
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe105', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('dom-ready', () => navEv.push({ ev: 'dom-ready', t: Date.now() }));
  win.webContents.on('did-finish-load', () => navEv.push({ ev: 'did-finish-load', t: Date.now() }));
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(INSTALL_TRACE).catch(() => {}); /* PROBE-EARLY-INSTALL: trace lives in the first document, survives the same-document #supervisorLog nav */
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
