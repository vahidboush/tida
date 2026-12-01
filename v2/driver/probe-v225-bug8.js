// probe-v225-bug8.js — reproduce bug 8 live with TWO sessions:
// sw retires a server; does the supervisor see it (and when)?
// Traces: A-local state, server-side record, B-local state + KPI.
// Usage: bash staging/probe-server.sh first, then run with electron.
// Exits 0 when the verdict line is printed (pass/fail is informational).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/probe-v225-bug8.log';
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
  const winB = mkWin('persist:probe-v225-sup');
  const winA = mkWin('persist:probe-v225-sw1');
  await winB.loadURL(HTML); await sleep(1200);
  await winA.loadURL(HTML); await sleep(1200);
  // B: supervisor — set server, login, rebuild pilot roster (sw must exist).
  await ev(winB, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winB, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs(winB, 'supervisor', '1234', 'sup');
  log('B supervisor login: ' + JSON.stringify(sup));
  if (sup.level !== 'sup') { log('VERDICT SETUP-FAIL supervisor login'); app.quit(); return; }
  const supTok = sup.token;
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
  // A: sw login.
  await ev(winA, `(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(winA, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // TEMP-DIAG: trace the local roster across init -> loginAs.
  const traceA = await evj(winA, `(function(){ const e=(admin.roster||[]).find(x=>x.username==='3033414540')||null; return JSON.stringify({ n:(admin.roster||[]).length, hasSw: !!e, salt:(e&&e.salt||'').slice(0,12), ver: admin.rosterVersion, level: admin.level }); })()`);
  log('A roster after init: ' + JSON.stringify(traceA));
  const sw1 = await loginAs(winA, '3033414540', '1234', 'op');
  log('A sw login: ' + JSON.stringify({ level: sw1.level, roleId: sw1.roleId }));
  if (sw1.level !== 'op') {
    // TEMP-DIAG: why did the dialog login fail? (remove after root-causing)
    const dbg = await evj(winA, `(async function(){
      const e = (admin.roster||[]).find(x=>x.username==='3033414540') || {};
      let srvSalt = null;
      try { const rr = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify({ username: '3033414540' }) }, 4000); if (rr.ok) { const d = await rr.json(); srvSalt = d.salt || null; } } catch (ex) {}
      const errEl = document.getElementById('adminErr');
      const d = document.getElementById('adminDlg');
      return JSON.stringify({ err: errEl ? errEl.textContent : '', dlgOpen: d ? !!d.open : false, tries: admin.tries||0, lockedOut: admin.isLockedOut(), localSalt: (e.salt||'').slice(0,12), srvSalt: (srvSalt||'').slice(0,12), online: store.online });
    })()`);
    log('A login failure debug: ' + JSON.stringify(dbg));
    const direct2 = await evj(winA, `(async function(){ try { const r = await admin.verifyOperatorByUsername('3033414540','1234'); return JSON.stringify({ok:r.ok, reason:r.reason||'', level: admin.level}); } catch(e){ return JSON.stringify({threw:String(e)}); } })()`);
    log('A direct verify after failure: ' + JSON.stringify(direct2));
    log('VERDICT SETUP-FAIL sw login'); app.quit(); return;
  }
  // Pick a non-retired server in A and retire it via the UI button.
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  const target = await evj(winA, `(function(){ var s=(servers||[]).find(function(x){return !x.retired;}); return JSON.stringify(s ? {id:s.id, name:s.name} : null); })()`);
  log('target server: ' + JSON.stringify(target));
  if (!target) { log('VERDICT SETUP-FAIL no non-retired server'); app.quit(); return; }
  const aVerBefore = await evj(winA, `(function(){ return JSON.stringify({v: store.version, snapFull: !!store._recSnapFull}); })()`);
  const srvVerBefore = await api('/api/health', null);
  log('A store.version before retire: ' + JSON.stringify(aVerBefore) + ' server health: ' + JSON.stringify(srvVerBefore.body));
  const t0 = Date.now();
  await ev(winA, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${target.id}"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  await sleep(1500);
  const aAfter = await evj(winA, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); var bar=document.getElementById('conflictBar'); return JSON.stringify({retired: !!(s&&s.retired), version: store.version, conflictBarVisible: !!(bar && bar.style.display !== 'none'), stash: !!window._pending409}); })()`);
  log('A after retire (+1.5s): ' + JSON.stringify(aAfter));
  // Server-side truth: records since=0, find the server record.
  const recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  const srvRec = ((recs.body && recs.body.records) || []).find(r => r.collection === 'servers' && r.id === target.id);
  let srvRetired = null;
  if (srvRec) { try { srvRetired = JSON.parse(typeof srvRec.data === 'string' ? srvRec.data : JSON.stringify(srvRec.data)).retired; } catch (e) {} }
  log('SERVER-side record for target: retired=' + srvRetired + ' recordVersion=' + (srvRec ? srvRec.version : 'n/a') + ' globalVersion=' + (recs.body ? recs.body.version : 'n/a'));
  // B: poll up to 30s for the retired flag + KPI.
  let seenAt = null;
  for (let i = 0; i < 75; i++) {
    const b = await evj(winB, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); var kpis=document.getElementById('serverKpis'); var kn='?'; if(kpis){ var ks=kpis.querySelectorAll('.kpi'); if(ks.length>=6) kn=ks[5].querySelector('.k-n').textContent; } return JSON.stringify({retired: !!(s&&s.retired), kpiRetired: kn, version: store.version}); })()`);
    if (b.retired) { seenAt = Date.now() - t0; log('B sees retired at +' + seenAt + 'ms: ' + JSON.stringify(b)); break; }
    if (i % 10 === 0) log('B poll +' + (Date.now() - t0) + 'ms: ' + JSON.stringify(b));
    await sleep(400);
  }
  const bFinal = await evj(winB, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${target.id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
  log('B final: ' + JSON.stringify(bFinal));
  if (srvRetired === true && seenAt !== null) log('VERDICT OK — change reached server and supervisor saw it in ' + seenAt + 'ms');
  else if (srvRetired === true && seenAt === null) log('VERDICT BUG8-H2 — server HAS retired=true but supervisor never saw it in 30s (pull/render)');
  else if (srvRetired === false || srvRetired === null) log('VERDICT BUG8-H1 — server does NOT have retired=true (save did not land; A-after=' + JSON.stringify(aAfter) + ')');
  else log('VERDICT UNKNOWN srvRetired=' + srvRetired);
  app.quit();
}
app.whenReady().then(run);
