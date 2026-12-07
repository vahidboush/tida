// check-v361.js — v3.61 drivercheck (marker v3.61-409-PROBE):
// Live probe of PENDING-ITEMS item 12 (v2.25-BUG6) — the 409 conflict bar
// (#conflictBar) after a server-side edit, seen by user sw-1. The root fix
// is already in the code (template-v2.html ~4026 + ~14845: the 5s pull
// advances store.version from d.version even when no records arrive);
// this driver proves it live, end to end, with NO product change:
//  (1) the supervisor makes a change that bumps the server version but
//      sends role-sw no record — a bookOverrides singleton edit via
//      /api/records (records.go: bookOverrides is omitted for role-sw;
//      the same proven pattern as V225-23..26, which only checked the
//      version, not the zero-record pull or the whole-state save);
//  (2) in the sw-1 session the pull for that change carries ZERO records
//      yet store.version still advances (auto 5s pull, no manual sync);
//  (3) sw-1 then edits a server through the REAL drawer and saves, and
//      then forces the whole-state fallthrough (a no-change store.save():
//      v2RecordSave returns false with an empty diff, so _saveOnce POSTs
//      /api/state with baseVersion == store.version) — both saves must
//      land with NO 409, NO #conflictBar, NO _pending409 stash, and the
//      server edit must be readable back from the server.
// The probe restores everything (server note + bookOverrides) so the
// seeded state stays clean. Two windows, fresh unique partitions per run
// (no stale client lockout; auth paced <=8/min — v280-item18 lessons).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.60).
// Writes v361-results.json + v361-console.log
// Usage: EXPECTED_VER=3.60 bash v2/driver/run-one.sh v361 check-v361.js profile-v361
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v361');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.60';
const LOG = OUT + '/v361-console.log';
const JSON_OUT = OUT + '/v361-results.json';
const SW_NID = '3033414540'; // کارشناس نرم‌افزار — role-sw (V225-22)
const PROBE_NOTE = 'پروب v361-409';
const RUN_TAG = 'v361-' + Date.now().toString(36);
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = o => JSON.stringify(o);
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
let winSup, winSw;
const started = Date.now();

// executeJavaScript with a hard timeout race (v280-item18 lesson: a
// renderer blocked on a native modal must never stall the driver).
function ev(win, expr, timeoutMs) {
  const p = win.webContents.executeJavaScript(expr).then(
    r => (r === undefined || r === null) ? '' : String(r),
    e => 'ERR:' + String((e && e.message) || e));
  const t = new Promise(res => setTimeout(() => res('ERR:ev-timeout-' + (timeoutMs || 15000) + 'ms'), timeoutMs || 15000));
  return Promise.race([p, t]);
}
async function evj(win, expr, timeoutMs) {
  try { return JSON.parse((await ev(win, expr, timeoutMs)) || '{}'); } catch (e) { return { __err: String(e) }; }
}
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = [];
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
  if (authReqTimes.length >= n) { const wait = 61000 - (now - authReqTimes[0]); if (wait > 0) await sleep(wait); }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label, stepMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(stepMs || 500);
  }
  note('waitFor timed out: ' + label);
  return false;
}
// Login via the classic admin dialog (check-v225 loginAs, win-parameterised).
async function loginAs(win, user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(win, `(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(win, `(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(win, `(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) { log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying'); await sleep((st.lockLeft + 2) * 1000); continue; }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
// Server-side state of one record (proves what the server holds).
async function serverRec(token, coll, id) {
  const r = await api('/api/records?since=0&token=' + encodeURIComponent(token), token);
  if (!r.body || !r.body.ok) return { found: false, err: 'fetch ' + r.status };
  const rec = (r.body.records || []).find(it => it.collection === coll && it.id === id);
  if (!rec) return { found: false };
  let d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
  return { found: true, version: r.body.version, data: d };
}
async function serverVersion(token) {
  const r = await api('/api/records?since=0&token=' + encodeURIComponent(token), token);
  return (r.body && typeof r.body.version === 'number') ? r.body.version : -1;
}
async function conflictState(win) {
  return evj(win, `(function(){
    var bar = document.getElementById('conflictBar');
    var pend = null; try { pend = (typeof _pending409 !== 'undefined') ? _pending409 : null; } catch(e) {}
    return JSON.stringify({ barVisible: !!(bar && bar.style.display !== 'none'), pending409: !!pend });
  })()`);
}
async function swVersion(win) {
  const st = await evj(win, `(function(){ return JSON.stringify({v: store.version}); })()`);
  return st.v;
}
// Install a _fetch tap in the sw window: records every POST to
// /api/state and /api/records with its status, so the whole-state
// fallthrough (and any 409) is observed on the wire, not inferred.
async function installFetchTap(win) {
  await ev(win, `(function(){
    if (window.__v361Tap) return 'already';
    window.__v361Calls = [];
    var _f = store._fetch.bind(store);
    store._fetch = function(u, o, t){
      var p = _f(u, o, t);
      try { p.then(function(r){ try { window.__v361Calls.push({u: String(u).split('?')[0], m: (o && o.method) || 'GET', s: r.status}); } catch(e){} },
        function(e){ try { window.__v361Calls.push({u: String(u).split('?')[0], m: (o && o.method) || 'GET', s: 0}); } catch(e){} }); } catch(e){}
      return p;
    };
    window.__v361Tap = true; return 'ok';
  })()`);
}
async function tapCalls(win) {
  return evj(win, `(function(){ return JSON.stringify(window.__v361Calls || []); })()`);
}
async function clearTap(win) {
  await ev(win, `(function(){ window.__v361Calls = []; return 'ok'; })()`);
}

async function run() {
  setTimeout(() => { console.log('WATCHDOG: forcing quit after 300s'); try { app.quit(); } catch (e) { process.exit(1); } }, 300000);
  if (!SRV) { check('V361-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + fix =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const oldMarker359 = tpl.split('v3.59-AD-BADGES').length - 1;
  const oldMarker358 = tpl.split('v3.58-TRIAGE-BADGES').length - 1;
  const oldMarker356 = tpl.split('v3.56-IMPORT-BADGES').length - 1;
  check('V361-0 built HTML shows ' + EXPECTED_VER + '; v3.59-AD-BADGES once, v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker359 === 1 && oldMarker358 === 1 && oldMarker356 === 1, 'old359=' + oldMarker359 + ' old358=' + oldMarker358 + ' old356=' + oldMarker356);
  check('V361-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The root fix (v2.25-BUG6) is present twice: the 5s pull (~4026) and
  // aiPullNow (~14845). In v2StartRecPull the version advance must sit
  // BEFORE the empty-records early return — otherwise the fix is dead.
  const bug6 = tpl.split('v2.25-BUG6').length - 1;
  const pullAt = tpl.indexOf('window.v2StartRecPull = function ()');
  const advAt = tpl.indexOf('if (typeof d.version === \'number\' && d.version > store.version) store.version = d.version;', pullAt);
  const retAt = tpl.indexOf('if (!recs.length) return;', pullAt);
  check('V361-0c root fix v2.25-BUG6 present (2x) and the version advance precedes the empty-pull early return', bug6 === 2 && pullAt > 0 && advAt > pullAt && retAt > advAt, 'bug6=' + bug6 + ' advanceBeforeReturn=' + (advAt > pullAt && advAt < retAt));

  const health = await api('/api/health', '');
  check('V361-1 /api/health returns appVersion ' + EXPECTED_VER, health.status === 200 && health.body && health.body.appVersion === EXPECTED_VER && health.body.ok === true, JSON.stringify(health.body));

  const mkWin = tag => {
    const w = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:' + RUN_TAG + '-' + tag, nodeIntegration: false, contextIsolation: true } });
    w.__errs = [];
    w.webContents.on('console-message', (e, level, msg) => { if (level === 2) { w.__errs.push(msg); consoleErrors++; log('CONSOLE-ERROR [' + tag + '] ' + msg); } });
    w.webContents.on('dialog', (event, type) => { try { log('DIALOG auto-accept (' + tag + '): ' + type); event.preventDefault(); } catch (e) {} });
    return w;
  };
  winSup = mkWin('sup');
  winSw = mkWin('sw');
  await winSup.loadURL(HTML);
  await winSw.loadURL(HTML);
  await sleep(2500);
  await ev(winSup, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await ev(winSw, `(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  // ---- the two sessions (paced: the server caps password verifications) ----
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  const sup = await loginAs(winSup, 'supervisor', '1234', 'sup');
  check('V361-2 supervisor login via UI (fresh partition)', sup.ok === true && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || sup.reason || '' }));
  const sw = await loginAs(winSw, SW_NID, '1234', 'op');
  check('V361-3 sw expert (' + SW_NID + ') login via UI, role-sw', sw.ok === true && sw.level === 'op' && sw.roleId === 'role-sw' && !!sw.token, JSON.stringify(sw));
  if (!sup.ok || !sw.ok) { note('logins failed — aborting probe'); return; }
  await ev(winSup, `(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);

  // ---- baseline: sw version agrees with the server; a live server in scope ----
  const srvVer0 = await serverVersion(sup.token);
  const swVer0 = await swVersion(winSw);
  const base = await evj(winSw, `(function(){
    var s = (typeof servers !== 'undefined' ? servers : []).find(function(x){ return !x.retired; });
    return JSON.stringify({ n: (typeof servers !== 'undefined' ? servers.length : -1), live: s ? { id: s.id, name: s.name || '', note: s.note || '' } : null });
  })()`);
  const cf0 = await conflictState(winSw);
  check('V361-4 sw baseline: store.version == server version; a live non-retired server in scope; no conflict bar, no pending 409', srvVer0 > 0 && swVer0 === srvVer0 && !!base.live && cf0.barVisible === false && cf0.pending409 === false, 'srv=' + srvVer0 + ' sw=' + swVer0 + ' live=' + JSON.stringify(base.live) + ' conflict=' + JSON.stringify(cf0));
  const srvId = base.live ? base.live.id : null;
  const origNote = base.live ? base.live.note : '';
  if (!srvId) { note('no live server in sw scope — aborting probe'); return; }
  await installFetchTap(winSw);

  // ---- (1) sup change that bumps the server version, no record for sw ----
  // bookOverrides is omitted for role-sw (records.go); the sup edits it
  // via /api/records, exactly the V225-23 pattern.
  const recs0 = await api('/api/records?since=0&token=' + encodeURIComponent(sup.token), sup.token);
  const bo = ((recs0.body && recs0.body.records) || []).find(r => r.collection === 'singletons' && r.id === 'bookOverrides');
  const boData = (bo && bo.data) ? (typeof bo.data === 'string' ? JSON.parse(bo.data) : bo.data) : {};
  const boVer = (bo && bo.version) || 0;
  const newBo = Object.assign({}, boData, { _v361probe: 1 });
  const postBo = await api('/api/records', sup.token, { token: sup.token, records: [{ collection: 'singletons', id: 'bookOverrides', data: newBo, baseVersion: boVer }] });
  const srvVer1 = await serverVersion(sup.token);
  check('V361-5 supervisor filtered edit lands (200): bookOverrides +_v361probe; server version advanced', postBo.status === 200 && srvVer1 > srvVer0, 'post=' + postBo.status + ' srv ' + srvVer0 + '→' + srvVer1 + ' ' + JSON.stringify(postBo.body).slice(0, 120));

  // ---- (2a) the pull for that change carries ZERO records for sw ----
  const swPull = await api('/api/records?since=' + swVer0 + '&token=' + encodeURIComponent(sw.token), sw.token);
  const swRecs = (swPull.body && swPull.body.records) || [];
  check('V361-6 sw pull for the filtered change carries ZERO records (bookOverrides omitted for role-sw) while the server version is ' + srvVer1, swPull.status === 200 && swRecs.length === 0 && swPull.body && swPull.body.version === srvVer1, 'status=' + swPull.status + ' records=' + swRecs.length + ' version=' + (swPull.body && swPull.body.version));

  // ---- (2b) the auto 5s pull still advances sw store.version, no bar ----
  const adv = await waitFor(async () => (await swVersion(winSw)) >= srvVer1, 15000, 'sw version advances on empty pull');
  const swVer1 = await swVersion(winSw);
  const boSw = await evj(winSw, `(function(){ var b = (typeof bookOverrides !== 'undefined' ? bookOverrides : {}); return JSON.stringify({ probe: !!b._v361probe }); })()`);
  const cf1 = await conflictState(winSw);
  check('V361-7 sw store.version advances on the EMPTY auto-pull (no manual sync) and sw never learns the filtered edit; no conflict bar', adv === true && swVer1 >= srvVer1 && boSw.probe === false && cf1.barVisible === false && cf1.pending409 === false, 'sw ' + swVer0 + '→' + swVer1 + ' (srv ' + srvVer1 + ') probeKeySeen=' + boSw.probe + ' conflict=' + JSON.stringify(cf1));

  // ---- (3a) sw edits a server through the REAL drawer and saves ----
  await ev(winSw, `(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(1200);
  await clearTap(winSw);
  await ev(winSw, `(function(){ window.confirm = function(){ return true; }; openServerForm(${J(srvId)}); return 'ok'; })()`);
  const drawerOpen = await waitFor(async () => {
    const d = await evj(winSw, `(function(){ var dr = document.getElementById('serverDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false }); })()`);
    return d.open === true;
  }, 10000, 'server drawer opens');
  let saved = false;
  if (drawerOpen) {
    await ev(winSw, `(function(){ document.getElementById('sNote').value = ${J(PROBE_NOTE)}; document.getElementById('serverSaveBtn').click(); return 'ok'; })()`);
    saved = await waitFor(async () => {
      const tx = await ev(winSw, `(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
      return tx.indexOf('ذخیره شد.') >= 0;
    }, 20000, 'drawer save toast');
  }
  await sleep(1500);
  const cf2 = await conflictState(winSw);
  const calls8 = await tapCalls(winSw);
  const recPost8 = calls8.filter(c => c.u === '/api/records' && c.m === 'POST');
  check('V361-8 sw server edit via the REAL drawer saves (toast «ذخیره شد.»), record POST 200, no conflict bar, no pending 409', drawerOpen === true && saved === true && recPost8.length >= 1 && recPost8.every(c => c.s === 200) && cf2.barVisible === false && cf2.pending409 === false, 'drawer=' + drawerOpen + ' saved=' + saved + ' recordPosts=' + JSON.stringify(recPost8) + ' conflict=' + JSON.stringify(cf2));

  // ---- (3b) server proof: the edit landed on the server ----
  const srvSrv = await waitFor(async () => {
    const r = await serverRec(sup.token, 'servers', srvId);
    return r.found === true && r.data && r.data.note === PROBE_NOTE;
  }, 20000, 'server holds the probe note');
  const srvSrvRec = await serverRec(sup.token, 'servers', srvId);
  check('V361-9 server proof: the edited server carries the probe note on the server', srvSrv === true && srvSrvRec.found === true && srvSrvRec.data.note === PROBE_NOTE, 'serverNote=' + JSON.stringify(srvSrvRec.data && srvSrvRec.data.note));

  // ---- (3c) whole-state fallthrough: no-change save must POST /api/state 200 ----
  // First wait until the sw version has caught up with the server (the
  // record save above bumps the server version; the version only moves
  // on pulls — v2.37-SYNC-VER). Then a no-change store.save() has an
  // empty record diff, so v2RecordSave returns false and _saveOnce falls
  // through to the whole-state POST with baseVersion == store.version.
  const srvVer2 = await serverVersion(sup.token);
  const caughtUp = await waitFor(async () => (await swVersion(winSw)) >= srvVer2, 15000, 'sw version catches up after the edit save');
  await clearTap(winSw);
  await ev(winSw, `(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(4000);
  const calls10 = await tapCalls(winSw);
  const wsPost = calls10.filter(c => c.u === '/api/state' && c.m === 'POST');
  const any409 = calls10.some(c => c.s === 409);
  const cf3 = await conflictState(winSw);
  const swVer2 = await swVersion(winSw);
  check('V361-10 whole-state save (no-change store.save after the version caught up): POST /api/state 200, NO 409 anywhere, no conflict bar, no pending 409', caughtUp === true && wsPost.length === 1 && wsPost[0].s === 200 && any409 === false && cf3.barVisible === false && cf3.pending409 === false, 'caughtUp=' + caughtUp + ' srv=' + srvVer2 + ' sw=' + swVer2 + ' statePosts=' + JSON.stringify(wsPost) + ' any409=' + any409 + ' conflict=' + JSON.stringify(cf3));

  // ---- reverse direction: sup removes the probe key; sw advances again ----
  const recsR = await api('/api/records?since=0&token=' + encodeURIComponent(sup.token), sup.token);
  const boR = ((recsR.body && recsR.body.records) || []).find(r => r.collection === 'singletons' && r.id === 'bookOverrides');
  const boDataR = (boR && boR.data) ? (typeof boR.data === 'string' ? JSON.parse(boR.data) : boR.data) : {};
  delete boDataR._v361probe;
  const boVerR = (boR && boR.version) || 0;
  const postBoR = await api('/api/records', sup.token, { token: sup.token, records: [{ collection: 'singletons', id: 'bookOverrides', data: boDataR, baseVersion: boVerR }] });
  const srvVer3 = await serverVersion(sup.token);
  const swPullR = await api('/api/records?since=' + swVer2 + '&token=' + encodeURIComponent(sw.token), sw.token);
  const swRecsR = (swPullR.body && swPullR.body.records) || [];
  const advR = await waitFor(async () => (await swVersion(winSw)) >= srvVer3, 15000, 'sw version advances on the reverse empty pull');
  const cf4 = await conflictState(winSw);
  check('V361-11 reverse (sup removes the probe key): 200, server version advanced again, sw pull carries ZERO records, sw version advances, no conflict bar', postBoR.status === 200 && srvVer3 > srvVer2 && swRecsR.length === 0 && advR === true && cf4.barVisible === false && cf4.pending409 === false, 'post=' + postBoR.status + ' srv ' + srvVer2 + '→' + srvVer3 + ' swRecs=' + swRecsR.length + ' adv=' + advR + ' conflict=' + JSON.stringify(cf4));

  // ---- restore: sw puts the original note back; server proof ----
  await ev(winSw, `(function(){
    var s = servers.find(function(x){ return x.id === ${J(srvId)}; });
    if (s) s.note = ${J(origNote)};
    return 'ok'; })()`);
  await ev(winSw, `(async function(){ await store.save(); return 'ok'; })()`);
  const restored = await waitFor(async () => {
    const r = await serverRec(sup.token, 'servers', srvId);
    return r.found === true && r.data && (r.data.note || '') === origNote;
  }, 20000, 'server note restored');
  const srvFin = await serverVersion(sup.token);
  check('V361-12 restore: sw puts the original note back and the server holds it', restored === true, 'srvVer=' + srvFin + ' origNote=' + JSON.stringify(origNote));

  // ---- final: versions agree, no bar, no console errors ----
  const swVerF = await swVersion(winSw);
  const srvVerF = await serverVersion(sup.token);
  const cfF = await conflictState(winSw);
  const errs = (winSup.__errs || []).concat(winSw.__errs || []);
  check('V361-13 final: sw store.version == server version, no conflict bar, no pending 409, zero console errors in both sessions', swVerF === srvVerF && cfF.barVisible === false && cfF.pending409 === false && errs.length === 0, 'sw=' + swVerF + ' srv=' + srvVerF + ' conflict=' + JSON.stringify(cfF) + ' consoleErrors=' + errs.length + ' ' + errs.slice(0, 2).join(' | '));
  note('probe arithmetic: srv ' + srvVer0 + ' → ' + srvVer1 + ' (filtered edit) → ' + srvVer2 + ' (sw server edit) → ' + srvVer3 + ' (reverse filtered edit); sw version tracked every step with zero records applied from the filtered edits');
  await ev(winSw, `(function(){ try { if (window.__v361Tap) { /* leave the tap; window closes */ } } catch(e){} return 'ok'; })()`);
}

app.on('ready', async () => {
  await app.whenReady();
  app.setPath('userData', PROFILE);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors + ' elapsedMs=' + (Date.now() - started));
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
