// check-v373.js — v3.73 drivercheck (marker v3.73-RESOLVED-NO-DATE):
// ticketSweeps() auto-closes a resolved ticket only when t.resolvedAt is
// set: `t.status === 'resolved' && t.resolvedAt && now - resolvedAt > days`.
// But normalizeTicket() — the single choke point for every ticket load —
// explicitly allows status 'resolved' with resolvedAt '' (an imported /
// portal / backup-restored ticket that was resolved outside the UI never
// went through setTicketStatus, the only place that stamps resolvedAt).
// Such a ticket stays 'resolved' forever: no auto-close, no history entry,
// and the resolved queue grows stale. The fix falls back to t.updatedAt
// (normalizeTicket guarantees updatedAt, defaulting to createdAt) as the
// resolve-time proxy in the sweep's auto-close branch only — a resolved
// ticket edited recently stays open longer (conservative: never closes
// early), and SLA display / avg-solve metric are untouched (they still
// read resolvedAt itself).
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup). No
// injected pilot fixtures — the pilot seed IS the regression fixture:
// T-1405-0009/0010/0011 (status resolved, resolvedAt set, old enough to
// auto-close, default autoCloseDays 4). The bug fixture is injected
// locally via eval (three tickets, all created 10 days ago):
//   A: status resolved, resolvedAt '', updatedAt 10d ago  -> MUST close
//   B: status resolved, resolvedAt '', updatedAt 1h ago   -> must STAY resolved
//   C: status resolved, resolvedAt 10d ago (control)      -> MUST close
// The sweep is invoked directly (ticketSweeps() via eval) so the check is
// deterministic — no waiting on the 60s tick. The 60s sweep timer + the 5s
// pull are stopped after login so no background pass can interfere (the
// pull would revert the injected fixtures, which are not on the server
// yet). The sweep's store.save() pushes the fixtures to the server, so
// the check also proves the close landed server-side (serverRec).
// Pre-fix: A stays 'resolved' locally and is never saved to the server
// (closed=0, warned=0 -> no save) — V373-5 FAILS. Post-fix: 10/10.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.72).
// Writes v373-results.json + v373-console.log
// Usage: EXPECTED_VER=3.72 bash v2/driver/run-one.sh v373 check-v373.js profile-v373
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v373');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.72';
const LOG = OUT + '/v373-console.log';
const JSON_OUT = OUT + '/v373-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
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
    return JSON.stringify({found:true, status:d.status||'', resolvedAt:d.resolvedAt||'', updatedAt:d.updatedAt||''});
  })()`);
}

async function pilotLocal() {
  return evj(`(function(){
    var out = {};
    ['T-1405-0009', 'T-1405-0010', 'T-1405-0011'].forEach(function(code){
      var t = tickets.find(function(x){ return x.code === code; });
      out[code] = t ? t.status : '?';
    });
    return JSON.stringify(out);
  })()`);
}

async function pilotServer() {
  const out = {};
  for (const id of ['T-P09', 'T-P10', 'T-P11']) out[id] = await serverRec('tickets', id);
  return out;
}

// Inject one bug-fixture ticket (resolved, no resolvedAt) + read it back.
async function injectFixture(id, code, updatedAtISO) {
  return evj(`(function(){
    var now = new Date();
    var old = new Date(now.getTime() - 10 * 86400000).toISOString();
    var t = { id: ${J(id)}, code: ${J(code)}, title: 'تیکت آزمایشی v373 (بدون resolvedAt)', desc: 'fixture', type: 'incident', categoryId: 'tc-hardware', priority: 'high', status: 'resolved', requesterId: 'U-P046', assetRef: null, accessKey: '', serverId: '', assigneeId: '', createdAt: old, updatedAt: ${J(updatedAtISO)}, firstResponseAt: '', resolvedAt: '', closedAt: '', solution: 'رفع شد', slaFirstDue: '', slaResolveDue: '', slaPausedMs: 0, pendingSince: '', kbIds: [], messages: [], history: [{ts: old, actor: 'اصغر نجفی', text: 'تیکت ثبت شد.'}], followUpOf: '', topicId: '' };
    tickets.push(t);
    var back = tickets.find(function(x){ return x.id === ${J(id)}; });
    return JSON.stringify({status: back.status, resolvedAt: back.resolvedAt, updatedAt: back.updatedAt});
  })()`);
}

async function fixtureLocal(id) {
  return evj(`(function(){
    var t = tickets.find(function(x){ return x.id === ${J(id)}; });
    if (!t) return JSON.stringify({status: '?'});
    return JSON.stringify({status: t.status, closedAt: t.closedAt || '', hist0: (t.history && t.history[0] && t.history[0].text) || ''});
  })()`);
}

async function applyHarness() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
}

async function run() {
  await applyHarness();
  if (!SRV) { check('V373-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.73-RESOLVED-NO-DATE';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker371 = tpl.split('v3.71-SWEEP-BOOT').length - 1;
  const oldMarker370 = tpl.split('v3.70-SWEEP-PERIODIC').length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V373-0 built HTML shows ' + EXPECTED_VER + '; v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V373-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker sits exactly once in the template: inside ticketSweeps(),
  // in the auto-close branch (between 'function ticketSweeps()' and
  // 'function ticketAutoCloseSweep'), as the (resolvedAt || updatedAt)
  // fallback. Pre-fix this is 0.
  const atSweep = tpl.indexOf('function ticketSweeps()');
  const atAutoClose = tpl.indexOf('function ticketAutoCloseSweep()', atSweep);
  const atMarker = tpl.indexOf(marker, atSweep);
  const atFallback = tpl.indexOf('t.resolvedAt || t.updatedAt', atSweep);
  check('V373-0c marker v3.73-RESOLVED-NO-DATE exactly once in template, inside ticketSweeps() auto-close branch as the (resolvedAt || updatedAt) fallback', markerCount === 1 && atSweep > 0 && atMarker > atSweep && atMarker < atAutoClose && atFallback > atSweep && atFallback < atAutoClose, 'markerTpl=' + markerCount + ' atSweep=' + atSweep + ' atMarker=' + atMarker + ' atFallback=' + atFallback + ' atAutoClose=' + atAutoClose);

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V373-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V373-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V373-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer so no background pass can
  // interfere with the baseline / the direct-sweep check (the pull would
  // revert the injected fixtures, which are not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= baseline: pilot resolved tickets still resolved (premise) =================
  // The load-time sweep closed them locally but the pull reverted them
  // (v371 premise) — so before the direct sweep they are resolved both
  // locally and on the server. Read well before any tick could fire.
  const baseLocal = await pilotLocal();
  const baseSrv = await pilotServer();
  check('V373-4 baseline (before the direct sweep): the pilot resolved tickets T-1405-0009/0010/0011 are still resolved locally AND on the server (the load-time close was reverted by the pull — v371 premise)', baseLocal['T-1405-0009'] === 'resolved' && baseLocal['T-1405-0010'] === 'resolved' && baseLocal['T-1405-0011'] === 'resolved' && baseSrv['T-P09'].found === true && baseSrv['T-P09'].status === 'resolved' && baseSrv['T-P10'].found === true && baseSrv['T-P10'].status === 'resolved' && baseSrv['T-P11'].found === true && baseSrv['T-P11'].status === 'resolved', 'local=' + JSON.stringify(baseLocal) + ' server=' + ['T-P09:' + baseSrv['T-P09'].status, 'T-P10:' + baseSrv['T-P10'].status, 'T-P11:' + baseSrv['T-P11'].status].join(' '));

  // ================= inject fixtures + direct sweep =================
  const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
  const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
  const injA = await injectFixture('T-V373-A', 'T-V373-A', tenDaysAgo);
  const injB = await injectFixture('T-V373-B', 'T-V373-B', oneHourAgo);
  const injC = await evj(`(function(){
    var old = new Date(Date.now() - 10 * 86400000).toISOString();
    var t = { id: 'T-V373-C', code: 'T-V373-C', title: 'تیکت آزمایشی v373 (کنترل با resolvedAt)', desc: 'fixture', type: 'incident', categoryId: 'tc-hardware', priority: 'high', status: 'resolved', requesterId: 'U-P046', assetRef: null, accessKey: '', serverId: '', assigneeId: '', createdAt: old, updatedAt: old, firstResponseAt: '', resolvedAt: old, closedAt: '', solution: 'رفع شد', slaFirstDue: '', slaResolveDue: '', slaPausedMs: 0, pendingSince: '', kbIds: [], messages: [], history: [{ts: old, actor: 'اصغر نجفی', text: 'تیکت ثبت شد.'}], followUpOf: '', topicId: '' };
    tickets.push(t);
    var back = tickets.find(function(x){ return x.id === 'T-V373-C'; });
    return JSON.stringify({status: back.status, resolvedAt: back.resolvedAt, updatedAt: back.updatedAt});
  })()`);
  note('fixtures injected: A=' + JSON.stringify(injA) + ' B=' + JSON.stringify(injB) + ' C=' + JSON.stringify(injC));
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(1500);
  const aLocal = await fixtureLocal('T-V373-A');
  const bLocal = await fixtureLocal('T-V373-B');
  const cLocal = await fixtureLocal('T-V373-C');
  const aSrv = await serverRec('tickets', 'T-V373-A');
  const bSrv = await serverRec('tickets', 'T-V373-B');
  const cSrv = await serverRec('tickets', 'T-V373-C');
  // THE BUG: pre-fix the sweep returns closed=0 for A (resolvedAt '' fails
  // the branch guard), A stays resolved and is never saved to the server.
  check('V373-5 THE BUG (direct ticketSweeps() call): fixture A (resolved, resolvedAt missing, updatedAt 10d ago) is closed locally AND on the server with a closedAt + auto-close history entry, while fixture B (same shape, updatedAt 1h ago) stays resolved — the fallback uses updatedAt, never closes early; control C (resolvedAt 10d ago) closes as before', sweep.closed >= 2 && aLocal.status === 'closed' && aLocal.closedAt !== '' && aLocal.hist0.indexOf('خودکار بسته شد') === 0 && aSrv.found === true && aSrv.status === 'closed' && bLocal.status === 'resolved' && bSrv.found === true && bSrv.status === 'resolved' && cLocal.status === 'closed' && cSrv.found === true && cSrv.status === 'closed', 'sweep=' + JSON.stringify(sweep) + ' A=' + JSON.stringify(aLocal) + '/' + JSON.stringify(aSrv) + ' B=' + JSON.stringify(bLocal) + '/' + JSON.stringify(bSrv) + ' C=' + JSON.stringify(cLocal) + '/' + JSON.stringify(cSrv));

  // ================= regression: pilot tickets still auto-close =================
  const afterLocal = await pilotLocal();
  const afterSrv = await pilotServer();
  check('V373-6 regression (same direct sweep): the pilot resolved tickets T-1405-0009/0010/0011 are closed locally AND on the server — the existing auto-close path is intact', afterLocal['T-1405-0009'] === 'closed' && afterLocal['T-1405-0010'] === 'closed' && afterLocal['T-1405-0011'] === 'closed' && afterSrv['T-P09'].found === true && afterSrv['T-P09'].status === 'closed' && afterSrv['T-P10'].found === true && afterSrv['T-P10'].status === 'closed' && afterSrv['T-P11'].found === true && afterSrv['T-P11'].status === 'closed', 'local=' + JSON.stringify(afterLocal) + ' server=' + ['T-P09:' + afterSrv['T-P09'].status, 'T-P10:' + afterSrv['T-P10'].status, 'T-P11:' + afterSrv['T-P11'].status].join(' '));

  // ================= final: no console errors =================
  check('V373-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
