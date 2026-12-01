// diag-v225-trace.js — TEMP-DIAG: trace every store._fetch + v2ReauthOnce call
// in window B around a supervisor password change, to find why B's
// store.version never advances past 8 after the change (bug8b V-A/V-B/V-C
// all STALE even though serverRetired now proves the server moved to v9/v10
// and the raw verify from B returns 200+token). Delete after the verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-trace.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
function api(path, token, body) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, body: {} }); } });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
function mkWin(partition) {
  const w = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
  return w;
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth();
    await ev(win, `(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return st;
    if (attempt === 1 && st.locked) { await sleep((st.lockLeft + 2) * 1000); continue; }
    return st;
  }
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:diag-v225t-sup');
  const winA = mkWin('persist:diag-v225t-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  log('B supervisor login: ' + JSON.stringify({ level: sup.level }));
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor login'); app.quit(); return; }
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  log('B pilot rebuild toast: ' + rebuilt);
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  // Install tracers in B BEFORE the password change.
  await ev(winB, `(function(){
    window.__trace = [];
    window.__t0 = Date.now();
    const _fetch = store._fetch.bind(store);
    store._fetch = async function(path, opts, timeoutMs) {
      const t0 = Date.now();
      const short = String(path).split('?')[0] + (String(path).indexOf('/api/admin/verify') === 0 ? ' [VERIFY]' : '');
      let r = null, err = null;
      try { r = await _fetch(path, opts, timeoutMs); }
      catch (e) { err = String(e && e.name || e); }
      window.__trace.push({ t: Math.round((Date.now() - window.__t0) / 100) / 10, kind: 'fetch', path: short, status: r ? r.status : null, err, tok8: (admin.token || '').slice(0, 8), ver: store.version });
      if (err) throw new Error(err);
      return r;
    };
    const _reauth = window.v2ReauthOnce;
    window.v2ReauthOnce = async function() {
      window.__trace.push({ t: Math.round((Date.now() - window.__t0) / 100) / 10, kind: 'reauth-enter', promisePending: !!admin._reauthPromise, nb: (admin._reauthNotBefore || 0) ? Math.round(((admin._reauthNotBefore || 0) - Date.now()) / 1000) : 0 });
      let ok = false;
      try { ok = await _reauth(); } catch (e) { window.__trace.push({ t: Math.round((Date.now() - window.__t0) / 100) / 10, kind: 'reauth-throw', err: String(e) }); }
      window.__trace.push({ t: Math.round((Date.now() - window.__t0) / 100) / 10, kind: 'reauth-exit', ok: !!ok, tok8: (admin.token || '').slice(0, 8), promisePending: !!admin._reauthPromise });
      return ok;
    };
    return 'traced';
  })()`);
  log('tracers installed in B');
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  log('A sw login: ' + JSON.stringify({ level: sw1.level, roleId: sw1.roleId }));
  if (sw1.level !== 'op') { log('VERDICT SETUP-FAIL sw login (no rebuild in this diag — expected if roster not pushed)'); }
  // Change password in B via UI (same as bug8b V-A).
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ openAdminChange(); return (document.getElementById('adminDlg')||{}).open ? 'dlg-ok' : 'no-dlg'; })()`);
  await sleep(400);
  await ev(winB, `(function(){ document.getElementById('adminCurrent').value='1234'; document.getElementById('adminNew').value='NewSupPass123'; document.getElementById('adminNew2').value='NewSupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const toasted = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('رمز سرپرست عوض شد') >= 0;
  }, 20000, 'password-changed toast');
  log('password-changed toast: ' + toasted);
  // A retires a server so the server version moves (if A logged in).
  if (sw1.level === 'op') {
    await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="SV-P03"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
    log('A retire SV-P03: clicked');
  }
  // Observe B for 95s, dumping the trace every ~15s.
  for (let i = 0; i < 7; i++) {
    await sleep(15000);
    const dump = await evj(winB, `(function(){
      const tr = window.__trace || [];
      const out = tr.splice(0, tr.length);
      return JSON.stringify({ ver: store.version, tok8: (admin.token || '').slice(0, 8), online: store.online, pullTimer: !!window.__v2PullTimer,
        nb: (admin._reauthNotBefore || 0) ? Math.round(((admin._reauthNotBefore || 0) - Date.now()) / 1000) : 0,
        promisePending: !!admin._reauthPromise, n: out.length, trace: out });
    })()`);
    log('B +' + ((i + 1) * 15) + 's: ' + JSON.stringify(dump));
  }
  const srv = await api('/api/records?since=0', null);
  log('node server version now: ' + (srv.body && srv.body.version));
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
