// probe-v225-bug8b.js — bug 8, round 2: password-change race + save-after-init.
// Hypothesis M1 (v2EstablishSnapshot): store.init() (password change) resets
// _recSnapFull=false; a later save re-establishes the snapshot at the NEW
// server version WITHOUT applying the records to globals -> store.version
// jumps past the remote record -> the 5s pull (since=version) never returns
// it -> the live session goes stale forever (re-login fixes it: full state).
// Worse: the diff then sends the stale local record with baseVersion ==
// server curVer, so the server APPLIES it and reverts the remote change.
// Variants (one fresh server, fresh partitions):
//   V-A: B changes supervisor password; A retires SV-P03 +400ms into the flow.
//   V-B: pull paused in B; A retires SV-P04; B does a bare store.save();
//        pull resumed; observe B/A/server for 30s (skip? revert? heal?).
//   V-C: control — B saves first (snapshot current), A retires SV-P05,
//        B's pull should deliver it within ~5s.
// Usage: bash staging/probe-server.sh first, then run with electron.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/probe-v225-bug8b.log';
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
// Server-side truth for one server record (re-verifies sup token if needed).
// v2.25-ROSTER-SALT probe fix (15 Nov 2026): the old fallback called
// POST /api/admin/verify with hash:null on every 401. That call can never
// succeed, and each one burns the 10/min/IP auth budget AND increments the
// server fail counter (5 fails = 60s lockout) — the two windows' own
// transparent re-auths then 429 and the probe reports STALE/OTHER for a
// product that actually heals. Refresh instead: first read the fresh token
// the B window already holds (zero auth cost), else one paced verify-login
// with the real hash, bounded to 3 attempts per run.
let supPw = '1234';
let supTok = null;
let winBRef = null;
let supTokRefreshes = 0;
async function refreshSupTok() {
  try {
    const t = await ev(winBRef, `(function(){ return admin.token || ''; })()`);
    if (t && t !== supTok) { supTok = t; return true; }
  } catch (e) {}
  if (supTokRefreshes >= 3) return false;
  supTokRefreshes++;
  await paceAuth();
  try {
    const s = await api('/api/admin/salt', null, { which: 'sup' });
    const salt = s.body && s.body.salt;
    if (!salt) return false;
    const h = crypto.createHash('sha256').update(salt + '\n' + supPw).digest('hex');
    const v = await api('/api/admin/verify', null, { which: 'sup', hash: h });
    if (v.status === 200 && v.body && v.body.token) { supTok = v.body.token; return true; }
    log('refreshSupTok: verify status ' + v.status);
  } catch (e) { log('refreshSupTok error: ' + e); }
  return false;
}
async function serverRetired(id) {
  let recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  if (recs.status !== 200) {
    const ok = await refreshSupTok();
    if (ok) recs = await api('/api/records?since=0&token=' + encodeURIComponent(supTok), null);
  }
  if (recs.status !== 200) {
    log('serverRetired: records API status ' + recs.status);
    return { retired: null, version: null, global: null };
  }
  const r = ((recs.body && recs.body.records) || []).find(x => x.collection === 'servers' && x.id === id);
  let retired = null;
  if (r) { try { retired = JSON.parse(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).retired; } catch (e) {} }
  return { retired, version: r ? r.version : null, global: recs.body ? recs.body.version : null };
}
async function bState(win, id) {
  return evj(win, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${id}";}); var bar=document.getElementById('conflictBar'); var snap=(store._recSnap||{})['servers:${id}']||null; return JSON.stringify({retired: !!(s&&s.retired), version: store.version, snapFull: !!store._recSnapFull, snap: snap, conflictBar: !!(bar && bar.style.display !== 'none'), dlgOpen: !!(document.getElementById('adminDlg')||{}).open}); })()`);
}
async function aState(win, id) {
  return evj(win, `(function(){ var s=(servers||[]).find(function(x){return x.id==="${id}";}); return JSON.stringify({retired: !!(s&&s.retired), version: store.version}); })()`);
}
async function retireIn(win, id) {
  return ev(win, `(function(){ var b=document.querySelector('button[data-sact="retire"][data-id="${id}"]'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const winB = mkWin('persist:probe-v225b-sup');
  const winA = mkWin('persist:probe-v225b-sw1');
  winBRef = winB;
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
      const all = (admin.roster||[]).map(x=>({id:x.id, u:x.username||'', s:!!x.salt}));
      return JSON.stringify({ err: errEl ? errEl.textContent : '', dlgOpen: d ? !!d.open : false, tries: admin.tries||0, lockedOut: admin.isLockedOut(), localSalt: (e.salt||'').slice(0,12), srvSalt: (srvSalt||'').slice(0,12), online: store.online, n:(admin.roster||[]).length, all: all });
    })()`);
    log('A login failure debug: ' + JSON.stringify(dbg));
    const srvResp = await api('/api/admin/roster?token=' + encodeURIComponent(supTok), null);
    const srvR = (srvResp.body && srvResp.body.roster) || [];
    log('SERVER roster: n=' + srvR.length + ' ids=' + srvR.map(r=>r.id||r.username).join(','));
    log('VERDICT SETUP-FAIL sw login'); app.quit(); return;
  }
  await ev(winA, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  await ev(winB, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);

  // ============ V-A: password change race ============
  log('--- V-A: supervisor changes password; A retires SV-P03 at +400ms ---');
  const tA0 = Date.now();
  await paceAuth();
  await ev(winB, `(function(){ openAdminChange(); return 'ok'; })()`);
  await sleep(300);
  const dlgOk = await ev(winB, `(function(){ return document.getElementById('adminCurrent') ? 'dlg-ok' : 'nodlg'; })()`);
  log('V-A change dialog: ' + dlgOk);
  await ev(winB, `(function(){ document.getElementById('adminCurrent').value='1234'; document.getElementById('adminNew').value='NewSupPass123'; document.getElementById('adminNew2').value='NewSupPass123'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(400);
  const rA = await retireIn(winA, 'SV-P03');
  log('V-A A retire SV-P03: ' + rA + ' at +' + (Date.now() - tA0) + 'ms');
  // dense poll of B for 60s (log on change + every 10s)
  let lastB = '';
  let seenA = null;
  for (let i = 0; i < 200; i++) {
    const b = await bState(winB, 'SV-P03');
    const key = b.retired + '|' + b.version + '|' + b.snapFull + '|' + b.dlgOpen;
    if (key !== lastB || i % 33 === 0) { log('V-A B +' + (Date.now() - tA0) + 'ms: ' + JSON.stringify(b)); lastB = key; }
    if (b.retired && seenA === null) { seenA = Date.now() - tA0; }
    await sleep(300);
  }
  const srvA = await serverRetired('SV-P03');
  const aA = await aState(winA, 'SV-P03');
  log('V-A final: server=' + JSON.stringify(srvA) + ' A=' + JSON.stringify(aA) + ' B-seen-at=' + seenA);
  if (srvA.retired === true && seenA !== null) log('VERDICT V-A OK — B saw the retire in ' + seenA + 'ms despite the password change');
  else if (srvA.retired === true && seenA === null) log('VERDICT V-A STALE — server=true, B never saw it in 60s (password-change race reproduces bug 8)');
  else log('VERDICT V-A OTHER server retired=' + srvA.retired);
  supPw = 'NewSupPass123'; // supervisor password is now this

  // ============ V-B: save after init (M1) ============
  log('--- V-B: pull paused in B; A retires SV-P04; B bare store.save(); pull resumed ---');
  const preB = await bState(winB, 'SV-P04');
  log('V-B B pre: ' + JSON.stringify(preB) + ' (expect snapFull=false from V-A init)');
  await ev(winB, `(function(){ try{ clearInterval(window.__v2PullTimer); }catch(e){} window.__v2PullTimer = null; return 'ok'; })()`);
  const rB = await retireIn(winA, 'SV-P04');
  log('V-B A retire SV-P04: ' + rB);
  await sleep(1500);
  const srvB1 = await serverRetired('SV-P04');
  log('V-B server after retire (before B save): ' + JSON.stringify(srvB1));
  const tB0 = Date.now();
  await ev(winB, `(function(){ store.save(); return 'ok'; })()`);
  await sleep(3000);
  const midB = await bState(winB, 'SV-P04');
  log('V-B B after bare save (+3s): ' + JSON.stringify(midB));
  const srvB2 = await serverRetired('SV-P04');
  log('V-B server after B save: ' + JSON.stringify(srvB2) + ' (revert iff retired=false now)');
  await ev(winB, `(function(){ window.__v2PullTimer = null; v2StartRecPull(); return 'ok'; })()`);
  let seenB = null;
  for (let i = 0; i < 75; i++) {
    const b = await bState(winB, 'SV-P04');
    if (b.retired && seenB === null) { seenB = Date.now() - tB0; log('V-B B sees retired at +' + seenB + 'ms: ' + JSON.stringify(b)); break; }
    if (i % 15 === 0) log('V-B B poll +' + (Date.now() - tB0) + 'ms: ' + JSON.stringify(b));
    await sleep(400);
  }
  const srvB3 = await serverRetired('SV-P04');
  const aB = await aState(winA, 'SV-P04');
  log('V-B final: server=' + JSON.stringify(srvB3) + ' A=' + JSON.stringify(aB) + ' B-seen-at=' + seenB);
  if (srvB3.retired === false) log('VERDICT V-B REVERT — B\'s save reverted the server record to retired=false (silent data loss, M1 confirmed)');
  else if (srvB3.retired === true && seenB === null) log('VERDICT V-B STALE — server=true, B never saw it in 30s after save+pull (M1 skip confirmed)');
  else if (srvB3.retired === true && seenB !== null) log('VERDICT V-B OK — B saw it in ' + seenB + 'ms');
  else log('VERDICT V-B OTHER');

  // ============ V-C: control ============
  log('--- V-C control: B saves first (snapshot current); A retires SV-P05 ---');
  await ev(winB, `(function(){ store.save(); return 'ok'; })()`);
  await sleep(2500);
  const preC = await bState(winB, 'SV-P05');
  log('V-C B pre: ' + JSON.stringify(preC) + ' (expect snapFull=true)');
  const tC0 = Date.now();
  const rC = await retireIn(winA, 'SV-P05');
  log('V-C A retire SV-P05: ' + rC);
  let seenC = null;
  for (let i = 0; i < 40; i++) {
    const b = await bState(winB, 'SV-P05');
    if (b.retired) { seenC = Date.now() - tC0; log('V-C B sees retired at +' + seenC + 'ms'); break; }
    await sleep(400);
  }
  const srvC = await serverRetired('SV-P05');
  log('V-C final: server=' + JSON.stringify(srvC) + ' B-seen-at=' + seenC);
  if (srvC.retired === true && seenC !== null) log('VERDICT V-C OK — control passed, B saw it in ' + seenC + 'ms');
  else log('VERDICT V-C FAIL — server=' + JSON.stringify(srvC) + ' seen=' + seenC);
  app.quit();
}
app.whenReady().then(run);
