// probe-v225-bug8c.js — M1 in isolation (NO password change):
// B logs in (init resets _recSnapFull=false); pull paused in B; A retires
// SV-P03; B does a bare store.save(); pull resumed; observe 30s.
// Questions: (1) does B's save skip the remote record (version jump without
// apply)? (2) does B's save REVERT the server record (stale diff with
// matching baseVersion)? Server truth via B's own (valid) token.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/probe-v225-bug8c.log';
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
let supTok = null;
async function serverRetired(id) {
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  if (recs.status !== 200) { log('serverRetired: records API status ' + recs.status); return { retired: null, version: null, global: null }; }
  const r = ((recs.body && recs.body.records) || []).find(x => x.collection === 'servers' && x.id === id);
  let retired = null;
  if (r) { try { retired = JSON.parse(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).retired; } catch (e) {} }
  return { retired, version: r ? r.version : null, global: recs.body ? recs.body.version : null };
}
async function bState(win, id) {
  return evj(win, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${id}";}); var bar=document.getElementById('conflictBar'); var snap=(store._recSnap||{})['servers:${id}']||null; return JSON.stringify({retired: !!(s&&s.retired), version: store.version, snapFull: !!store._recSnapFull, snap: snap, conflictBar: !!(bar && bar.style.display !== 'none')}); })()`);
}
async function aState(win, id) {
  return evj(win, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:probe-v225c-sup');
  const winA = mkWin('persist:probe-v225c-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  log('B supervisor login: ' + JSON.stringify({ level: sup.level }));
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor login'); app.quit(); return; }
  supTok = sup.token;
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
  const traceA = await evj(winA, `(function(){ const e=(admin.roster||[]).find(x=>x.username==='3033414540')||null; return JSON.stringify({ n:(admin.roster||[]).length, hasSw: !!e, salt:(e&&e.salt||'').slice(0,12), ver: admin.rosterVersion, level: admin.level }); })()`);
  log('A roster after init: ' + JSON.stringify(traceA));
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  log('A sw login: ' + JSON.stringify({ level: sw1.level, roleId: sw1.roleId }));
  if (sw1.level !== 'op') {
    const dbg = await evj(winA, `(async function(){
      const e = (admin.roster||[]).find(x=>x.username==='3033414540') || {};
      let srvSalt = null;
      try { const rr = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify({ username: '3033414540' }) }, 4000); if (rr.ok) { const d = await rr.json(); srvSalt = d.salt || null; } } catch (ex) {}
      const errEl = document.getElementById('adminErr');
      const d = document.getElementById('adminDlg');
      return JSON.stringify({ err: errEl ? errEl.textContent : '', dlgOpen: d ? !!d.open : false, tries: admin.tries||0, lockedOut: admin.isLockedOut(), localSalt: (e.salt||'').slice(0,12), srvSalt: (srvSalt||'').slice(0,12), online: store.online, n:(admin.roster||[]).length });
    })()`);
    log('A login failure debug: ' + JSON.stringify(dbg));
    log('VERDICT SETUP-FAIL sw login'); app.quit(); return;
  }
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  // M1: pause B pull, A retires, B bare save, resume pull, observe.
  log('--- M1: pull paused in B; A retires SV-P03; B bare store.save(); pull resumed ---');
  const preB = await bState(winB, 'SV-P03');
  log('M1 B pre: ' + JSON.stringify(preB) + ' (expect snapFull=false after login/init)');
  const srvPre = await serverRetired('SV-P03');
  log('M1 server pre: ' + JSON.stringify(srvPre));
  await ev(winB, `(function(){ try{ clearInterval(window.__v2PullTimer); }catch(e){} window.__v2PullTimer = null; return 'ok'; })()`);
  const rA = await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="SV-P03"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  log('M1 A retire SV-P03: ' + rA);
  await sleep(1500);
  const srvMid = await serverRetired('SV-P03');
  const aMid = await aState(winA, 'SV-P03');
  log('M1 server after retire (before B save): ' + JSON.stringify(srvMid) + ' A=' + JSON.stringify(aMid));
  const t0 = Date.now();
  await ev(winB, `(function(){ store.save(); return 'ok'; })()`);
  await sleep(3000);
  const midB = await bState(winB, 'SV-P03');
  const srvAfterSave = await serverRetired('SV-P03');
  log('M1 B after bare save (+3s): ' + JSON.stringify(midB));
  log('M1 server after B save: ' + JSON.stringify(srvAfterSave) + ' (revert iff retired=false now)');
  await ev(winB, `(function(){ window.__v2PullTimer = null; v2StartRecPull(); return 'ok'; })()`);
  let seen = null;
  for (let i = 0; i < 75; i++) {
    const b = await bState(winB, 'SV-P03');
    if (b.retired && seen === null) { seen = Date.now() - t0; log('M1 B sees retired at +' + seen + 'ms: ' + JSON.stringify(b)); break; }
    if (i % 15 === 0) log('M1 B poll +' + (Date.now() - t0) + 'ms: ' + JSON.stringify(b));
    await sleep(400);
  }
  const srvFinal = await serverRetired('SV-P03');
  const aFinal = await aState(winA, 'SV-P03');
  log('M1 final: server=' + JSON.stringify(srvFinal) + ' A=' + JSON.stringify(aFinal) + ' B-seen-at=' + seen);
  if (srvFinal.retired === false) log('VERDICT M1 REVERT — B\'s bare save reverted the server record (silent data loss)');
  else if (srvFinal.retired === true && seen === null) log('VERDICT M1 STALE — server=true, B never saw it in 30s after save+pull (version-jump skip)');
  else if (srvFinal.retired === true && seen !== null) log('VERDICT M1 OK — B saw it in ' + seen + 'ms (no skip)');
  else log('VERDICT M1 OTHER');
  app.quit();
}
app.whenReady().then(run);
