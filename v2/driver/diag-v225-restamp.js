// diag-v225-restamp.js — TEMP-DIAG: does B's bare whole-state save re-stamp
// SV-P05's per-record version (recVer) even though its data is unchanged?
// Reads the server record version before/after B's bare save and deep-compares
// B's local SV-P05 object with the server's stored copy. Delete after verdicts.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-restamp.log';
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
  return new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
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
async function srvRec(tok, id) {
  const r = await api('/api/records?since=0&token=' + encodeURIComponent(tok), null);
  const rec = ((r.body && r.body.records) || []).find(x => x.collection === 'servers' && x.id === id);
  if (!rec) return null;
  let data = rec.data;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) {} }
  return { version: rec.version, global: r.body.version, data };
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:diag-v225r3-sup');
  const winA = mkWin('persist:diag-v225r3-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor'); app.quit(); return; }
  await ev(winB, `(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(winB, `(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(winB, `(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(winB, `(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(winB, `(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const tx = await ev(winB, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 20000, 'pilot rebuild toast');
  await ev(winB, `(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  if (sw1.level !== 'op') { log('VERDICT SETUP-FAIL sw'); app.quit(); return; }
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  // Snapshot of server-side SV-P05 before B's bare save.
  const before = await srvRec(sup.token, 'SV-P05');
  log('SV-P05 server BEFORE B bare save: version=' + before.version + ' global=' + before.global);
  const bLocal = await evj(winB, `(function(){ return JSON.stringify(servers.find(function(x){return x.id==='SV-P05';})); })()`);
  // Deep-diff B local vs server copy (key sets + values).
  const sKeys = Object.keys(before.data || {}).sort();
  const bKeys = Object.keys(bLocal || {}).sort();
  log('server keys: ' + JSON.stringify(sKeys));
  log('B local keys: ' + JSON.stringify(bKeys));
  const onlyS = sKeys.filter(k => bKeys.indexOf(k) < 0);
  const onlyB = bKeys.filter(k => sKeys.indexOf(k) < 0);
  const diffVals = [];
  sKeys.forEach(k => {
    if (bKeys.indexOf(k) >= 0 && JSON.stringify(before.data[k]) !== JSON.stringify(bLocal[k])) diffVals.push(k + ': server=' + JSON.stringify(before.data[k]) + ' B=' + JSON.stringify(bLocal[k]));
  });
  log('keys only on server: ' + JSON.stringify(onlyS));
  log('keys only in B local: ' + JSON.stringify(onlyB));
  log('value diffs: ' + JSON.stringify(diffVals));
  log('B local JSON: ' + JSON.stringify(bLocal));
  log('server JSON: ' + JSON.stringify(before.data));
  // B bare save (empty diff -> whole-state fallback).
  await ev(winB, `(function(){ store.save(); return 'ok'; })()`);
  await sleep(2500);
  const after = await srvRec(sup.token, 'SV-P05');
  log('SV-P05 server AFTER B bare save: version=' + after.version + ' global=' + after.global);
  log('restamp? ' + (after.version !== before.version ? 'YES ' + before.version + '->' + after.version : 'NO'));
  log('DIAG DONE');
  app.quit();
}
app.whenReady().then(run);
