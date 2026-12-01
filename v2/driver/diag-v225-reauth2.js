// diag-v225-reauth.js — TEMP-DIAG: why does window B stay at store.version 8
// after the supervisor password change in probe-v225-bug8b (V-A)?
// Server log proved the change landed (10:02:22) and A retired SV-P03 (v9)
// and SV-P04 (v10), yet B never advanced past v8 in 60s+.
// This diag reproduces ONLY the password change, then inspects B live:
// token/hash prefixes, pull timer, manual _fetch, manual v2ReauthOnce,
// plus the sw window A. Delete after the bug8b/bug8c verdicts are green.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-reauth2.log';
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
async function winState(win, label) {
  const st = await evj(win, `(function(){
    return JSON.stringify({level: admin.level, tok8: (admin.token||'').slice(0,8),
      supHash8: (admin.sup&&admin.sup.hash||'').slice(0,8), supSalt8: (admin.sup&&admin.sup.salt||'').slice(0,8),
      version: store.version, online: store.online, mode: store.mode,
      pullTimer: !!window.__v2PullTimer,
      reauthNB: (admin._reauthNotBefore||0) ? Math.round(((admin._reauthNotBefore||0)-Date.now())/1000) : 0,
      dlgOpen: !!(document.getElementById('adminDlg')||{}).open,
      err: (document.getElementById('adminErr')||{textContent:''}).textContent});
  })()`);
  log(label + ': ' + JSON.stringify(st));
  return st;
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:diag-v225s-sup');
  const winA = mkWin('persist:diag-v225s-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  log('B supervisor login: ' + JSON.stringify({ level: sup.level }));
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor login'); app.quit(); return; }
  const oldTok = sup.token;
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
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  log('A sw login: ' + JSON.stringify({ level: sw1.level, roleId: sw1.roleId }));
  if (sw1.level !== 'op') { log('VERDICT SETUP-FAIL sw login'); app.quit(); return; }
  const oldTokA = sw1.token;
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  await winState(winB, 'B pre-change');
  await winState(winA, 'A pre-change');
  // --- change supervisor password in B (same UI flow as bug8b V-A) ---
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  const dlgOk = await ev(winB, `(function(){ openAdminChange(); return (document.getElementById('adminDlg')||{}).open ? 'dlg-ok' : 'no-dlg'; })()`);
  log('change dialog: ' + dlgOk);
  await sleep(400);
  await ev(winB, `(function(){ document.getElementById('adminCurrent').value='1234'; document.getElementById('adminNew').value='NewSupPass123'; document.getElementById('adminNew2').value='NewSupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const toasted = await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('رمز سرپرست عوض شد') >= 0;
  }, 20000, 'password-changed toast');
  log('password-changed toast: ' + toasted);
  await winState(winB, 'B post-change immediate');
  // A retires a server now (server truth moves to v8+); B should see it.
  await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="SV-P03"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  log('A retire SV-P03: clicked');
  await sleep(7000);
  await winState(winB, 'B post-change +7s');
  await winState(winA, 'A post-change +7s');
  await sleep(8000);
  await winState(winB, 'B post-change +15s');
  await winState(winA, 'A post-change +15s');
  // Manual fetch inside B (uses current admin.token; _fetch re-auths on 401).
  const mf1 = await evj(winB, `(async function(){
    try { const r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token||''), {}, 6000);
      return JSON.stringify({status: r.status, version: store.version, tok8: (admin.token||'').slice(0,8)}); }
    catch (e) { return JSON.stringify({error: String(e), version: store.version}); }
  })()`);
  log('B manual fetch #1: ' + JSON.stringify(mf1));
  await winState(winB, 'B after manual fetch #1');
  // Manual re-auth call.
  const ra = await evj(winB, `(async function(){
    try { const ok = await window.v2ReauthOnce(); return JSON.stringify({ok: !!ok, tok8: (admin.token||'').slice(0,8), level: admin.level}); }
    catch (e) { return JSON.stringify({error: String(e)}); }
  })()`);
  log('B manual v2ReauthOnce: ' + JSON.stringify(ra));
  // RAW probe: full hash/salt + direct fetch (bypasses store._fetch) + _fetch status.
  const raw = await evj(winB, `(async function(){
    const out = { fullHash: admin.sup.hash, fullSalt: admin.sup.salt,
      lockedOut: admin.isLockedOut(), tries: admin.tries || 0,
      reauthFn: typeof window.v2ReauthOnce, reauthPromise: !!admin._reauthPromise };
    try {
      const r0 = await fetch(store._base() + '/api/admin/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ which: 'sup', hash: admin.sup.hash }) });
      out.rawStatus = r0.status;
      try { const d0 = await r0.json(); out.rawHasToken = !!d0.token; out.rawBody = JSON.stringify(d0).slice(0, 120); } catch (e) { out.rawBodyErr = String(e); }
    } catch (e) { out.rawError = String(e); }
    try {
      const r1 = await store._fetch('/api/admin/verify', { method: 'POST', body: JSON.stringify({ which: 'sup', hash: admin.sup.hash }) }, 4000);
      out.fetchStatus = r1.status;
      try { const d1 = await r1.json(); out.fetchHasToken = !!d1.token; } catch (e) { out.fetchBodyErr = String(e); }
    } catch (e) { out.fetchError = String(e); }
    out.tok8After = (admin.token || '').slice(0, 8);
    return JSON.stringify(out);
  })()`);
  log('B raw verify probe: ' + JSON.stringify(raw));
  // Node-side: hash the same way B does and compare with B's full hash.
  if (raw.fullSalt) {
    const expectH = crypto.createHash('sha256').update(raw.fullSalt + '\n' + 'NewSupPass123').digest('hex');
    log('node expected hash==B fullHash: ' + (expectH === raw.fullHash) + ' expect8=' + expectH.slice(0, 8) + ' bHash8=' + (raw.fullHash || '').slice(0, 8));
    const v = await api('/api/admin/verify', null, { which: 'sup', hash: raw.fullHash });
    log('node verify with B fullHash status: ' + v.status + ' token=' + !!(v.body && v.body.token));
  }
  const mf2 = await evj(winB, `(async function(){
    try { const r = await store._fetch('/api/records?since=' + store.version + '&token=' + encodeURIComponent(admin.token||''), {}, 6000);
      return JSON.stringify({status: r.status, version: store.version}); }
    catch (e) { return JSON.stringify({error: String(e), version: store.version}); }
  })()`);
  log('B manual fetch #2: ' + JSON.stringify(mf2));
  // Node-side truth: old token dead? new hash verifies?
  const oldRecs = await api('/api/records?since=0&token=' + encodeURIComponent(oldTok), null);
  log('node old sup token /api/records status: ' + oldRecs.status + ' (expect 401)');
  const oldRecsA = await api('/api/records?since=0&token=' + encodeURIComponent(oldTokA), null);
  log('node old op token /api/records status: ' + oldRecsA.status + ' (expect 401)');
  const saltResp = await api('/api/admin/salt', null, { which: 'sup' });
  const salt = saltResp.body && saltResp.body.salt;
  log('node server sup salt prefix: ' + (salt || '').slice(0, 8));
  if (salt) {
    const h = crypto.createHash('sha256').update(salt + '\n' + 'NewSupPass123').digest('hex');
    const v = await api('/api/admin/verify', null, { which: 'sup', hash: h });
    log('node verify with NEW hash status: ' + v.status + ' token=' + !!(v.body && v.body.token) + ' (expect 200)');
    const hOld = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
    const vOld = await api('/api/admin/verify', null, { which: 'sup', hash: hOld });
    log('node verify with OLD pw status: ' + vOld.status + ' (expect 401)');
  }
  await winState(winB, 'B final');
  await winState(winA, 'A final');
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
