// check-v371.js — v3.71 drivercheck (marker v3.71-SWEEP-BOOT):
// ticketSweeps() at load (line 27119) runs while store.online is still
// false, so its close of a resolved pilot ticket never reaches the
// server: the load-time save is local-only and the pull (store.init()
// _applyState, server stats {} so the local slaWarned keys survive)
// reverts the tickets to the server's 'resolved'. v3.70's 60s tick
// re-closes them, but only up to a minute later — and only while the
// tab stays open. This cycle runs ticketSweeps() once more in the online
// branch of the boot chain (line 27118), chained off the gate:
// window.v2BootGate().then(() => ticketSweeps()). The .then is the fix:
// a plain synchronous call raced the gate's session restore and its save
// 401'd without a token (driver v371 proved it — V371-5 failed with the
// sync form); v2BootGate now shares its in-flight restore as
// window.__v2RestorePromise, so the sweep runs only after unlock + init,
// when the fresh server state has landed and the token is set, and the
// save reaches the server at boot, without waiting for tick 1.
// PROBE (check-v371diag.js): the session restore wipes the load-time
// notif + slaWarned keys (reloadLocal re-reads the encrypted store, which
// still holds the pre-sweep state), so the boot sweep pushes the single
// surviving resolve-breach notif and tick 1 takes the first-breach
// branch — exactly like v370's tick 1 — with no duplicate.
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so all
// fixtures are visible). No injected fixtures — the pilot seed IS the
// fixture: T-1405-0009/0010/0011 (status resolved, old enough to
// auto-close, default autoCloseDays 4) and T-1405-0001 (status new,
// tc-hardware, created 2026-11-10, never answered — resolve-breach at
// load, first-breach on tick 1, same as v370). The boot sweep only runs
// on a page load whose init() connects, i.e. with a saved server URL —
// so the driver loads once (run 1: fresh profile, no server URL at load),
// connects + logs in, then RELOADS: on reload the page-load init()
// connects via the saved URL and the online boot branch runs the second
// sweep. V371-4 proves the premise in run 1 (load-time close reverted by
// the pull); V371-5 is the bug proof on the reloaded page (closed locally
// AND on the server before tick 1, no duplicate breach notif).
// TIMING: the reload must happen well before the first 60s tick of run 1
// (login+roster ~15s), and the baseline-2 read happens ~10-15s after the
// reload — well before tick 1 of the reloaded page. The 5s periodic pull
// is stopped after the restore so no background refresh can interfere.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.70).
// Writes v371-results.json + v371-console.log
// Usage: EXPECTED_VER=3.70 bash v2/driver/run-one.sh v371 check-v371.js profile-v371
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v371');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.70';
const LOG = OUT + '/v371-console.log';
const JSON_OUT = OUT + '/v371-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const RQ = 'U-P023'; // pilot requester (v242 fixture style)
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
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  note('waitFor timed out: ' + label);
  return false;
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}

// Server-side state of one record (proves what the server holds, not a local mutation).
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'',
      requesterId:d.requesterId||'', createdAt:d.createdAt||''});
  })()`);
}

// Notifs mentioning one fixture ticket (by code + text fragment).
async function notifCount(code, frag) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(code)})>=0 && (n.text||'').indexOf(${J(frag)})>=0; });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}

async function pilotLocal() {
  return evj(`(function(){
    var out = {};
    ['T-1405-0009', 'T-1405-0010', 'T-1405-0011', 'T-1405-0001'].forEach(function(code){
      var t = tickets.find(function(x){ return x.code === code; });
      out[code] = t ? t.status : '?';
    });
    return JSON.stringify(out);
  })()`);
}

async function pilotServer() {
  const out = {};
  for (const id of ['T-P09', 'T-P10', 'T-P11', 'T-P01']) out[id] = await serverRec('tickets', id);
  return out;
}

async function applyHarness() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
}

async function run() {
  await applyHarness();
  if (!SRV) { check('V371-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.71-SWEEP-BOOT';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker370 = tpl.split('v3.70-SWEEP-PERIODIC').length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V371-0 built HTML shows ' + EXPECTED_VER + '; v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V371-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker sits exactly once in the template: inside the online branch
  // of the boot chain (v2ApplyIdbData().then(() => store.init()).then(...)),
  // as window.v2BootGate().then(() => ticketSweeps()) right after
  // store.closeServerDown() and before the load-time ticketSweeps() call
  // (UNIFIED-v1). The .then matters: a plain synchronous call raced the
  // gate's session restore and its save 401'd (driver v371 proved it —
  // V371-5 failed with the sync form); v2BootGate shares its in-flight
  // restore as window.__v2RestorePromise, so the .then runs only after
  // unlock + init. Pre-fix this is 0.
  const atBoot = tpl.indexOf('v2ApplyIdbData().then(() => store.init())');
  const atGate = tpl.indexOf('window.v2BootGate().then(() => ticketSweeps())', atBoot);
  const atMarker = tpl.indexOf(marker, atBoot);
  const atLoadSweep = tpl.indexOf('ticketSweeps(); /*UNIFIED-v1', atBoot);
  const atShared = tpl.indexOf('window.__v2RestorePromise', tpl.indexOf('window.v2BootGate = async function'));
  check('V371-0c marker v3.71-SWEEP-BOOT exactly once in template, inside the online branch of the boot chain as window.v2BootGate().then(() => ticketSweeps()) right after store.closeServerDown() and before the load-time ticketSweeps() call; v2BootGate shares its in-flight restore as window.__v2RestorePromise', markerCount === 1 && atBoot > 0 && atGate > atBoot && atMarker > atGate && atMarker - atGate < 600 && atLoadSweep > atMarker && atShared > 0, 'markerTpl=' + markerCount + ' atBoot=' + atBoot + ' atGate=' + atGate + ' atMarker=' + atMarker + ' atLoadSweep=' + atLoadSweep + ' atShared=' + atShared);

  // ================= run 1: connect + login (fresh profile, no server URL at load) =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V371-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V371-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V371-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= run-1 baseline: the premise (load-time close reverted) =================
  const run1Local = await pilotLocal();
  const run1Srv = await pilotServer();
  const run1Breach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  check('V371-4 run-1 premise (before any reload, well before tick 1): the load-time sweep closed the pilot resolved tickets locally but the pull reverted them — T-1405-0009/0010/0011 are still resolved locally AND on the server; the pilot T-1405-0001 already has exactly 1 resolve-breach notif from the load-time sweep', run1Local['T-1405-0009'] === 'resolved' && run1Local['T-1405-0010'] === 'resolved' && run1Local['T-1405-0011'] === 'resolved' && run1Srv['T-P09'].found === true && run1Srv['T-P09'].status === 'resolved' && run1Srv['T-P10'].found === true && run1Srv['T-P10'].status === 'resolved' && run1Srv['T-P11'].found === true && run1Srv['T-P11'].status === 'resolved' && run1Breach.n === 1, 'local=' + JSON.stringify(run1Local) + ' server=' + ['T-P09:' + run1Srv['T-P09'].status, 'T-P10:' + run1Srv['T-P10'].status, 'T-P11:' + run1Srv['T-P11'].status].join(' ') + ' pilotBreach=' + run1Breach.n);
  note('server URL saved for the reload: ' + JSON.stringify(await evj(`(function(){ return JSON.stringify({srv: localStorage.getItem('kb-server-url') || localStorage.getItem('kbSrv') || '', sess: !!localStorage.getItem('kb-session-v1')}); })()`)));

  // ================= reload: the page-load boot chain now connects =================
  await ev(`(function(){ location.reload(); return 'ok'; })()`);
  const reloaded = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ready: document.readyState, hasStore: typeof store !== 'undefined', hasTickets: typeof tickets !== 'undefined'}); })()`);
    return st.ready === 'complete' && st.hasStore && st.hasTickets;
  }, 20000, 'page reloaded');
  check('V371-5a page reloaded (same profile, saved server URL + session)', reloaded === true, 'reloaded=' + reloaded);
  await applyHarness();
  // The session restore (v2.28-SESSION-RESTORE) auto-logs the supervisor
  // back in; fall back to the UI login if it did not.
  let lvl = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
  if (lvl.level !== 'sup') {
    const restored = await waitFor(async () => { const s = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`); return s.level === 'sup'; }, 20000, 'session restore to sup');
    lvl = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
    if (lvl.level !== 'sup') {
      note('session restore did not log in (restored=' + restored + ') — falling back to UI login');
      const sup2 = await loginAs('supervisor', '1234', 'sup');
      lvl = { level: sup2.level };
    }
  }
  check('V371-5b supervisor session after reload (restored or UI login)', lvl.level === 'sup', 'level=' + lvl.level);
  // Stop the 5s pull so no background refresh can interfere with the baseline.
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  await sleep(1500);
  const base2Local = await pilotLocal();
  const base2Srv = await pilotServer();
  const base2Breach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const base2First = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  // PROBE (v371diag): the restore wipes the load-time notif + slaWarned
  // keys (reloadLocal re-reads the encrypted store, which still holds the
  // pre-sweep state) — so the boot sweep, which runs AFTER the restore,
  // is the one that pushes the (single, surviving) resolve-breach notif
  // for T-1405-0001: baseline-2 shows exactly 1 breach notif and 0
  // first-breach notifs. Pre-fix: tickets stay resolved and breach is 0.
  check('V371-5 THE BUG (baseline-2, ~15s after reload, before tick 1 of the reloaded page): the boot-chain second sweep (after the gate) closed the pilot resolved tickets and the save landed — T-1405-0009/0010/0011 are closed locally AND on the server — and it pushed exactly 1 resolve-breach notif for the pilot T-1405-0001 (the only surviving one: the restore wiped the load-time notif + keys) and 0 first-breach notifs; pre-fix the tickets stay resolved locally and on the server and breach is 0', base2Local['T-1405-0009'] === 'closed' && base2Local['T-1405-0010'] === 'closed' && base2Local['T-1405-0011'] === 'closed' && base2Srv['T-P09'].found === true && base2Srv['T-P09'].status === 'closed' && base2Srv['T-P10'].found === true && base2Srv['T-P10'].status === 'closed' && base2Srv['T-P11'].found === true && base2Srv['T-P11'].status === 'closed' && base2Breach.n === 1 && base2First.n === 0, 'local=' + JSON.stringify(base2Local) + ' server=' + ['T-P09:' + base2Srv['T-P09'].status, 'T-P10:' + base2Srv['T-P10'].status, 'T-P11:' + base2Srv['T-P11'].status].join(' ') + ' pilotBreach=' + base2Breach.n + ' pilotFirst=' + base2First.n);
  const base2Keys = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({breachKey: w['breach:T-P01'] || '', firstKey: w['first-breach:T-P01'] || '', today: today});
  })()`);
  note('slaWarned keys at baseline-2: ' + JSON.stringify(base2Keys));

  // ================= once-a-day gate (first 60s tick of the reloaded page) =================
  // The boot sweep set the resolve-breach key (it pushed the breach notif
  // at baseline-2), so tick 1 takes the first-breach branch for
  // T-1405-0001 — exactly like v370's tick 1 — and never duplicates the
  // resolve-breach notif.
  const tick1 = await waitFor(async () => { const c = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد'); return c.n === 1; }, 90000, 'first 60s tick pushes the pilot first-breach notif');
  await sleep(1500);
  const after1Breach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const after1First = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const after1Local = await pilotLocal();
  const after1Srv = await pilotServer();
  check('V371-6 once-a-day gate (first 60s tick of the reloaded page): the tick pushes exactly 1 first-breach notif for the pilot T-1405-0001 (its resolve-breach was already keyed by the boot sweep, so the tick takes the first-breach branch) and does NOT duplicate the resolve-breach notif (still 1); the three pilot resolved tickets stay closed locally and on the server', tick1 === true && after1Breach.n === 1 && after1First.n === 1 && after1Local['T-1405-0009'] === 'closed' && after1Local['T-1405-0010'] === 'closed' && after1Local['T-1405-0011'] === 'closed' && after1Srv['T-P09'].found === true && after1Srv['T-P09'].status === 'closed' && after1Srv['T-P10'].found === true && after1Srv['T-P10'].status === 'closed' && after1Srv['T-P11'].found === true && after1Srv['T-P11'].status === 'closed', 'tick1=' + tick1 + ' breach=' + after1Breach.n + ' first=' + after1First.n + ' local=' + JSON.stringify(after1Local) + ' server=' + ['T-P09:' + after1Srv['T-P09'].status, 'T-P10:' + after1Srv['T-P10'].status, 'T-P11:' + after1Srv['T-P11'].status].join(' '));

  // ================= final: no console errors =================
  check('V371-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ closeDrawers(); if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
  await sleep(400);
}

app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
