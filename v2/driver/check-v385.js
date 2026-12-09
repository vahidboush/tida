// check-v385.js — v3.85 drivercheck (marker v3.85-REOPEN-CLOSED-BREACH-GUARD):
// ticketSweeps() notified twice for the same historical breach:
// a ticket resolved BREACHED (first response late) got its once-a-day
// 'resolved-breach:' notif while resolved, was then reopened the same day
// (setTicketStatus clears resolvedAt/closedAt, status -> open, but
// firstResponseAt stays late) and closed DIRECTLY from open the same day
// (never re-resolved), and re-entered the v3.79 closed-breach branch,
// which only checked its own 'closed-breach:' key — so the same day, for
// the same breach, the operator got a second «با نقض SLA بسته شد» notif.
// The fix adds a guard to the closed-breach branch:
// stats.slaWarned['resolved-breach:' + t.id] !== today — the same guard
// pattern as the v3.82-CLOSED-RESOLVED-BREACH-NOTIF branch and the
// v3.83-REOPEN-LATE-FIRST-GUARD. The guard is per-day, so tomorrow (if
// still closed and still breached) it notifies again; a ticket never
// resolved keeps notifying (no 'resolved-breach:' key is ever set for it).
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v383, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: RC-REOPENED — resolved, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), resolvedAt 8h after creation (on time for the
//      24h resolve due, resolve due still +14h away) -> 'breached' via the
//      late first response; sweep 1 (while resolved) pushes exactly 1
//      resolved-breach notif; then REOPENED manually by the driver
//      (setTicketStatus + reason history) and CLOSED DIRECTLY manually
//      (setTicketStatus + reason history, never re-resolved) -> sweep 2
//      pushes NO closed-breach notif (THE BUG: pre-fix 1 closed-breach
//      notif), and no resolved-breach or late-first notif either
//   B: RC-OLD-DAY — closed directly, created 10h ago, firstResponseAt 6h
//      after creation (2h LATE), closedAt 9h after creation, resolvedAt '',
//      with stats.slaWarned['resolved-breach:' + id] pre-set to YESTERDAY
//      (it was resolved-breach-notified yesterday and reopened since) ->
//      sweep 1 pushes exactly 1 closed-breach notif (yesterday's key does
//      not guard today); sweep 2 pushes no further closed-breach notif
//      (the per-day 'closed-breach:' key suppresses the repeat)
//   C: CL-FIRST-LATE — closed directly, created 30h ago, firstResponseAt
//      6h after creation (2h LATE), closedAt 29h after creation,
//      resolvedAt '' -> 'breached' + exactly 1 closed-breach notif on
//      sweep 1 (regression: the v3.79 branch is intact)
//   D: RES-LATE — resolved, created 30h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 29h after creation (past the 24h
//      due) -> 'breached' + exactly 1 resolved-breach notif on sweep 1
//      (regression: the v3.77 branch is intact)
//   E: RC-RES-CLOSED — closed, created 30h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 29h after creation (past the 24h
//      due), closedAt 29.5h after creation -> 'breached' + exactly 1
//      closed-resolved-breach notif on sweep 1 (regression: the v3.82
//      branch is intact)
//   F: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
//   G: OPEN-LATE — open, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), never resolved -> 'breached' + exactly 1
//      late-first notif on sweep 1, none on sweep 2 (regression: the
//      v3.76 late-first branch is intact for never-resolved tickets)
// Pre-fix: V385-0 fails (old-marker counts cite the new marker comment,
// absent pre-fix) + V385-0c fails (marker absent) + V385-6b fails
// (RC-REOPENED gets 1 closed-breach notif on sweep 2) = 9/12. Post-fix: 12/12. (V385-6's warned
// total also counts the resolved-breach notifs + the v3.79 closed-breach
// notifs for RC-OLD-DAY and CL-FIRST-LATE + the v3.82 closed-resolved-breach
// notif for RC-RES-CLOSED + the pilot ticket T-1405-0001's first-breach notif — the
// load-time sweep pushed only its resolve-breach, so the direct sweep is
// the second sweep that pushes its first-breach, v367 behavior — so warned
// is asserted >= 6, not === 7.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.84).
// Writes v385-results.json + v385-console.log
// Usage: EXPECTED_VER=3.84 bash v2/driver/run-one.sh v385 check-v385.js profile-v385
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v385');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.84';
const LOG = OUT + '/v385-console.log';
const JSON_OUT = OUT + '/v385-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-hardware'; // first 4h, resolve 24h
const RQ = 'U-P046';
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
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||'', closedAt:d.closedAt||''});
  })()`);
}

// Notifs mentioning one fixture ticket (by code + text fragment).
async function notifCount(code, frag) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(code)})>=0 && (n.text||'').indexOf(${J(frag)})>=0; });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}

const FIX = [
  { id: 'T-V385-RC-REOPENED', code: 'T-V385-RC-REOPENED', ageH: 10, firstAfterH: 6, resolvedAfterH: 8, status: 'resolved' },
  { id: 'T-V385-RC-OLD-DAY', code: 'T-V385-RC-OLD-DAY', ageH: 10, firstAfterH: 6, closedAfterH: 9, status: 'closed' },
  { id: 'T-V385-OPEN-LATE', code: 'T-V385-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V385-RES-LATE', code: 'T-V385-RES-LATE', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V385-CL-FIRST-LATE', code: 'T-V385-CL-FIRST-LATE', ageH: 30, firstAfterH: 6, closedAfterH: 29, status: 'closed' },
  { id: 'T-V385-RC-RES-CLOSED', code: 'T-V385-RC-RES-CLOSED', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, closedAfterH: 29.5, status: 'closed' },
  { id: 'T-V385-RC-OK', code: 'T-V385-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V385-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.85-REOPEN-CLOSED-BREACH-GUARD';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker382 = tpl.split('v3.82-CLOSED-RESOLVED-BREACH-NOTIF').length - 1;
  const oldMarker383 = tpl.split('v3.83-REOPEN-LATE-FIRST-GUARD').length - 1;
  const oldMarker380 = tpl.split('v3.80-CLOSED-LATE-RESOLVE').length - 1;
  const oldMarker379 = tpl.split('v3.79-CLOSED-BREACH-NOTIF').length - 1;
  const oldMarker377 = tpl.split('v3.77-RESOLVED-BREACH-NOTIF').length - 1;
  const oldMarker376 = tpl.split('v3.76-LATE-FIRST-NOTIF').length - 1;
  const oldMarker374 = tpl.split('v3.74-LATE-FIRST').length - 1;
  const oldMarker373 = tpl.split('v3.73-RESOLVED-NO-DATE').length - 1;
  const oldMarker371 = tpl.split('v3.71-SWEEP-BOOT').length - 1;
  const oldMarker370 = tpl.split('v3.70-SWEEP-PERIODIC').length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V385-0 built HTML shows ' + EXPECTED_VER + '; v3.83-REOPEN-LATE-FIRST-GUARD twice (own branch + cited in the v3.85 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 4x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment), v3.80-CLOSED-LATE-RESOLVE once, v3.79-CLOSED-BREACH-NOTIF thrice (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment), v3.77-RESOLVED-BREACH-NOTIF 4x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker383 === 2 && oldMarker382 === 4 && oldMarker380 === 1 && oldMarker379 === 3 && oldMarker377 === 4 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V385-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the closed-breach
  // branch inside ticketSweeps, on the same line as the new
  // 'resolved-breach:' guard. Pre-fix this is 0 — the marker check itself
  // fails pre-fix, as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const mIdx = tpl.indexOf(marker);
  const mLineStart = mIdx >= 0 ? tpl.lastIndexOf('\n', mIdx) : -1;
  const mLineEnd = mIdx >= 0 ? tpl.indexOf('\n', mIdx) : -1;
  const mLine = (mLineStart >= 0 && mLineEnd > mLineStart) ? tpl.slice(mLineStart, mLineEnd) : '';
  check('V385-0c marker v3.85-REOPEN-CLOSED-BREACH-GUARD once in template, on the closed-breach branch inside ticketSweeps (same line carries the closed-breach key check + the new resolved-breach: guard stats.slaWarned[\'resolved-breach:\' + t.id] !== today)', markerCount === 1 && mIdx > atSweep && mIdx < atEnd && mLine.indexOf("'closed-breach:' + t.id") >= 0 && mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0, 'markerTpl=' + markerCount + ' inSweep=' + (mIdx > atSweep && mIdx < atEnd) + ' lineHasClosedBreach=' + (mLine.indexOf("'closed-breach:' + t.id") >= 0) + ' lineHasGuard=' + (mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V385-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V385-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V385-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the seven fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V385 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set RC-OLD-DAY's
  // 'resolved-breach:' key to YESTERDAY (it was resolved-breach-notified
  // yesterday and reopened since — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v385 (' + d.id + ')', desc: 'فیکسچر درایور v385', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V385') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V385-RC-REOPENED','T-V385-RC-OLD-DAY','T-V385-OPEN-LATE','T-V385-RES-LATE','T-V385-CL-FIRST-LATE','T-V385-RC-RES-CLOSED','T-V385-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['resolved-breach:T-V385-RC-OLD-DAY'] = new Date(now - 86400000).toISOString().slice(0, 10); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, firstLate: !!t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t,'first'), firstDueInH: Math.round((ticketDue(t,'first') - Date.now())/3600000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000)} : {found:false};
    });
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['resolved-breach:T-V385-RC-OLD-DAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V385-4 fixtures: 7 tickets on the server (resolved/open/closed, assignee OP1) with the right SLA math — RC-REOPENED resolved, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + resolvedAt 8h after creation; RC-OLD-DAY closed directly, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + closedAt 9h after creation + its resolved-breach: key pre-set to yesterday; OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h); RES-LATE resolved, answered on time, resolvedAt 29h after creation (past the due, first due ~-26h, resolve due ~-6h); CL-FIRST-LATE closed, answered 2h late (firstLate true, first due ~-26h, resolve due ~-6h); RC-RES-CLOSED closed via resolved (resolvedAt 29h after creation, past the due, closedAt 29.5h after creation, first due ~-26h, resolve due ~-6h); RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h)', fx['T-V385-RC-REOPENED'].found === true && fx['T-V385-RC-REOPENED'].status === 'resolved' && fx['T-V385-RC-REOPENED'].firstLate === true && fx['T-V385-RC-REOPENED'].firstDueInH <= -5 && fx['T-V385-RC-REOPENED'].firstDueInH >= -7 && fx['T-V385-RC-REOPENED'].dueInH >= 13 && fx['T-V385-RC-REOPENED'].dueInH <= 15 && srvFx['T-V385-RC-REOPENED'].found === true && srvFx['T-V385-RC-REOPENED'].status === 'resolved' && srvFx['T-V385-RC-REOPENED'].resolvedAt !== '' && srvFx['T-V385-RC-REOPENED'].closedAt === '' && fx['T-V385-RC-OLD-DAY'].found === true && fx['T-V385-RC-OLD-DAY'].status === 'closed' && fx['T-V385-RC-OLD-DAY'].firstLate === true && fx['T-V385-RC-OLD-DAY'].firstDueInH <= -5 && fx['T-V385-RC-OLD-DAY'].firstDueInH >= -7 && fx['T-V385-RC-OLD-DAY'].dueInH >= 13 && fx['T-V385-RC-OLD-DAY'].dueInH <= 15 && srvFx['T-V385-RC-OLD-DAY'].found === true && srvFx['T-V385-RC-OLD-DAY'].status === 'closed' && srvFx['T-V385-RC-OLD-DAY'].firstResponseAt !== '' && srvFx['T-V385-RC-OLD-DAY'].resolvedAt === '' && srvFx['T-V385-RC-OLD-DAY'].closedAt !== '' && fx._oldDayKey === fx._yesterday && fx['T-V385-OPEN-LATE'].found === true && fx['T-V385-OPEN-LATE'].status === 'open' && fx['T-V385-OPEN-LATE'].firstLate === true && fx['T-V385-OPEN-LATE'].firstDueInH <= -5 && fx['T-V385-OPEN-LATE'].firstDueInH >= -7 && fx['T-V385-OPEN-LATE'].dueInH >= 13 && fx['T-V385-OPEN-LATE'].dueInH <= 15 && srvFx['T-V385-OPEN-LATE'].found === true && srvFx['T-V385-OPEN-LATE'].status === 'open' && fx['T-V385-RES-LATE'].found === true && fx['T-V385-RES-LATE'].status === 'resolved' && fx['T-V385-RES-LATE'].firstLate === false && fx['T-V385-RES-LATE'].firstDueInH <= -25 && fx['T-V385-RES-LATE'].firstDueInH >= -27 && fx['T-V385-RES-LATE'].dueInH <= -5 && fx['T-V385-RES-LATE'].dueInH >= -7 && srvFx['T-V385-RES-LATE'].found === true && srvFx['T-V385-RES-LATE'].status === 'resolved' && srvFx['T-V385-RES-LATE'].resolvedAt !== '' && fx['T-V385-CL-FIRST-LATE'].found === true && fx['T-V385-CL-FIRST-LATE'].status === 'closed' && fx['T-V385-CL-FIRST-LATE'].firstLate === true && fx['T-V385-CL-FIRST-LATE'].firstDueInH <= -25 && fx['T-V385-CL-FIRST-LATE'].firstDueInH >= -27 && fx['T-V385-CL-FIRST-LATE'].dueInH <= -5 && fx['T-V385-CL-FIRST-LATE'].dueInH >= -7 && srvFx['T-V385-CL-FIRST-LATE'].found === true && srvFx['T-V385-CL-FIRST-LATE'].resolvedAt === '' && srvFx['T-V385-CL-FIRST-LATE'].closedAt !== '' && fx['T-V385-RC-RES-CLOSED'].found === true && fx['T-V385-RC-RES-CLOSED'].status === 'closed' && fx['T-V385-RC-RES-CLOSED'].firstLate === false && fx['T-V385-RC-RES-CLOSED'].firstDueInH <= -25 && fx['T-V385-RC-RES-CLOSED'].firstDueInH >= -27 && fx['T-V385-RC-RES-CLOSED'].dueInH <= -5 && fx['T-V385-RC-RES-CLOSED'].dueInH >= -7 && srvFx['T-V385-RC-RES-CLOSED'].found === true && srvFx['T-V385-RC-RES-CLOSED'].resolvedAt !== '' && srvFx['T-V385-RC-RES-CLOSED'].closedAt !== '' && fx['T-V385-RC-OK'].found === true && fx['T-V385-RC-OK'].status === 'closed' && fx['T-V385-RC-OK'].firstLate === false && fx['T-V385-RC-OK'].firstDueInH <= -195 && fx['T-V385-RC-OK'].firstDueInH >= -197 && fx['T-V385-RC-OK'].dueInH <= -175 && fx['T-V385-RC-OK'].dueInH >= -177 && srvFx['T-V385-RC-OK'].found === true && srvFx['T-V385-RC-OK'].resolvedAt !== '' && srvFx['T-V385-RC-OK'].closedAt !== '', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseRcReopenedRes = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA حل شد');
  const baseRcReopenedClosed = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA بسته شد');
  const baseRcReopenedFirst = await notifCount('T-V385-RC-REOPENED', 'اولین پاسخ را دیر داد');
  const baseRcOldDayClosed = await notifCount('T-V385-RC-OLD-DAY', 'با نقض SLA بسته شد');
  const baseOpenLate = await notifCount('T-V385-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const baseResLate = await notifCount('T-V385-RES-LATE', 'با نقض SLA حل شد');
  const baseClFirstLate = await notifCount('T-V385-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const baseRcResClosed = await notifCount('T-V385-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const baseRcOk = await notifCount('T-V385-RC-OK', 'با نقض SLA بسته شد');
  check('V385-5a baseline: no V385 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseRcReopenedRes.n === 0 && baseRcReopenedClosed.n === 0 && baseRcReopenedFirst.n === 0 && baseRcOldDayClosed.n === 0 && baseOpenLate.n === 0 && baseResLate.n === 0 && baseClFirstLate.n === 0 && baseRcResClosed.n === 0 && baseRcOk.n === 0, 'rcReopenedRes=' + baseRcReopenedRes.n + ' rcReopenedClosed=' + baseRcReopenedClosed.n + ' rcReopenedFirst=' + baseRcReopenedFirst.n + ' rcOldDayClosed=' + baseRcOldDayClosed.n + ' openLate=' + baseOpenLate.n + ' resLate=' + baseResLate.n + ' clFirstLate=' + baseClFirstLate.n + ' rcResClosed=' + baseRcResClosed.n + ' rcOk=' + baseRcOk.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V385-RC-REOPENED','T-V385-RC-OLD-DAY','T-V385-OPEN-LATE','T-V385-RES-LATE','T-V385-CL-FIRST-LATE','T-V385-RC-RES-CLOSED','T-V385-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasRcReopened = breached.indexOf('T-V385-RC-REOPENED') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V385-5 state: RC-REOPENED (resolved, answered 2h late) is breached; RC-OLD-DAY (closed directly, answered 2h late) is breached; OPEN-LATE (open, answered 2h late) is breached; RES-LATE (resolved 5h past the due, answered on time) is breached; CL-FIRST-LATE (closed directly, answered 2h late) is breached; RC-RES-CLOSED (closed via resolved, resolved 5h past the due) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains RC-REOPENED', st['T-V385-RC-REOPENED'] === 'breached' && st['T-V385-RC-OLD-DAY'] === 'breached' && st['T-V385-OPEN-LATE'] === 'breached' && st['T-V385-RES-LATE'] === 'breached' && st['T-V385-CL-FIRST-LATE'] === 'breached' && st['T-V385-RC-RES-CLOSED'] === 'breached' && st['T-V385-RC-OK'] === 'ok' && st._breachedHasRcReopened === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterRcReopenedRes = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA حل شد');
  const afterRcReopenedClosed = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA بسته شد');
  const afterRcReopenedFirst = await notifCount('T-V385-RC-REOPENED', 'اولین پاسخ را دیر داد');
  const afterRcOldDayClosed = await notifCount('T-V385-RC-OLD-DAY', 'با نقض SLA بسته شد');
  const afterOpenLateFirst = await notifCount('T-V385-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterResLate = await notifCount('T-V385-RES-LATE', 'با نقض SLA حل شد');
  const afterClFirstLate = await notifCount('T-V385-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const afterRcResClosed = await notifCount('T-V385-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const afterRcOk = await notifCount('T-V385-RC-OK', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V385-6 sweep 1 (regressions): one ticketSweeps() pushes exactly 1 resolved-breach notif («با نقض SLA حل شد») for RC-REOPENED (still resolved — v3.77 branch intact) with NO closed-breach and NO late-first notif for it yet, exactly 1 closed-breach notif («با نقض SLA بسته شد») for RC-OLD-DAY (closed directly, its resolved-breach: key is yesterday — the guard does not suppress today), exactly 1 late-first notif for OPEN-LATE (never resolved — v3.76 branch intact), exactly 1 resolved-breach notif for RES-LATE (v3.77 intact), exactly 1 closed-breach notif for CL-FIRST-LATE (v3.79 intact), exactly 1 closed-resolved-breach notif for RC-RES-CLOSED (v3.82 intact), NO notif for RC-OK (ok in state); warned >= 6 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 6 && afterRcReopenedRes.n === 1 && afterRcReopenedClosed.n === 0 && afterRcReopenedFirst.n === 0 && afterRcOldDayClosed.n === 1 && afterOpenLateFirst.n === 1 && afterResLate.n === 1 && afterClFirstLate.n === 1 && afterRcResClosed.n === 1 && afterRcOk.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' rcReopenedRes=' + afterRcReopenedRes.n + ' rcReopenedClosed=' + afterRcReopenedClosed.n + ' rcReopenedFirst=' + afterRcReopenedFirst.n + ' rcOldDayClosed=' + afterRcOldDayClosed.n + ' openLateFirst=' + afterOpenLateFirst.n + ' resLate=' + afterResLate.n + ' clFirstLate=' + afterClFirstLate.n + ' rcResClosed=' + afterRcResClosed.n + ' rcOk=' + afterRcOk.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= RC-REOPENED reopens manually, then closes directly, then sweep 2 =================
  // The manual reopen mirrors ticketReopen (setTicketStatus + a reason
  // history entry): setTicketStatus clears resolvedAt/closedAt, status ->
  // open, but firstResponseAt stays late — and the manual direct close
  // mirrors ticketCloseWithReason (setTicketStatus + a reason history
  // entry): status -> closed, closedAt stamped, resolvedAt stays '' — so
  // without the guard the closed-breach branch fires again for the same
  // historical breach.
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V385-RC-REOPENED'; }); if (t) { setTicketStatus(t, 'open'); ticketHist(t, 'بازگشایی شد — تست v385'); setTicketStatus(t, 'closed'); ticketHist(t, 'بسته شد — تست v385'); } return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const reclosedSrv = await serverRec('tickets', 'T-V385-RC-REOPENED');
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2RcReopenedRes = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA حل شد');
  const after2RcReopenedClosed = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA بسته شد');
  const after2RcReopenedFirst = await notifCount('T-V385-RC-REOPENED', 'اولین پاسخ را دیر داد');
  const after2RcReopenedBreach = await notifCount('T-V385-RC-REOPENED', 'مهلت حل را رد کرد');
  const after2RcOldDayClosed = await notifCount('T-V385-RC-OLD-DAY', 'با نقض SLA بسته شد');
  const after2OpenLateFirst = await notifCount('T-V385-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const after2ResLate = await notifCount('T-V385-RES-LATE', 'با نقض SLA حل شد');
  const after2ClFirstLate = await notifCount('T-V385-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const after2RcResClosed = await notifCount('T-V385-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const after2RcOk = await notifCount('T-V385-RC-OK', 'با نقض SLA بسته شد');
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3RcReopenedClosed = await notifCount('T-V385-RC-REOPENED', 'با نقض SLA بسته شد');
  const after3RcOldDayClosed = await notifCount('T-V385-RC-OLD-DAY', 'با نقض SLA بسته شد');
  const after3OpenLateFirst = await notifCount('T-V385-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V385-6b THE BUG (reopen + direct-close sweep): RC-REOPENED is closed on the server with resolvedAt cleared (setTicketStatus reopened it and closed it directly, never re-resolved) and closedAt stamped, and a second ticketSweeps() the same day pushes NO closed-breach notif for it (the resolved-breach: key from sweep 1 guards the same day — pre-fix it gets 1) and NO resolved-breach or late-first notif for it (it is closed; resolve due +14h away); RC-OLD-DAY (key from yesterday) still has exactly 1 closed-breach notif (no repeat on sweep 2 — the per-day closed-breach: key suppresses it); OPEN-LATE still has exactly 1 late-first notif; RES-LATE still exactly 1 resolved-breach notif; CL-FIRST-LATE still exactly 1 closed-breach notif; RC-RES-CLOSED still exactly 1 closed-resolved-breach notif; RC-OK still 0; a third sweep the same day still pushes nothing new (still no closed-breach notif for RC-REOPENED, still 1 closed-breach notif for RC-OLD-DAY and 1 late-first notif for OPEN-LATE — all per-day keys hold)', reclosedSrv.found === true && reclosedSrv.status === 'closed' && reclosedSrv.resolvedAt === '' && reclosedSrv.closedAt !== '' && reclosedSrv.firstResponseAt !== '' && after2RcReopenedRes.n === 1 && after2RcReopenedClosed.n === 0 && after2RcReopenedFirst.n === 0 && after2RcReopenedBreach.n === 0 && after2RcOldDayClosed.n === 1 && after2OpenLateFirst.n === 1 && after2ResLate.n === 1 && after2ClFirstLate.n === 1 && after2RcResClosed.n === 1 && after2RcOk.n === 0 && after3RcReopenedClosed.n === 0 && after3RcOldDayClosed.n === 1 && after3OpenLateFirst.n === 1, 'reclosedSrv=' + JSON.stringify(reclosedSrv) + ' sweep2=' + JSON.stringify(sweep2) + ' rcReopenedRes=' + after2RcReopenedRes.n + ' rcReopenedClosed=' + after2RcReopenedClosed.n + ' rcReopenedFirst=' + after2RcReopenedFirst.n + ' rcReopenedBreach=' + after2RcReopenedBreach.n + ' rcOldDayClosed=' + after2RcOldDayClosed.n + ' openLateFirst=' + after2OpenLateFirst.n + ' resLate=' + after2ResLate.n + ' clFirstLate=' + after2ClFirstLate.n + ' rcResClosed=' + after2RcResClosed.n + ' rcOk=' + after2RcOk.n + ' sweep3=' + JSON.stringify(sweep3) + ' after3RcReopenedClosed=' + after3RcReopenedClosed.n + ' after3RcOldDayClosed=' + after3RcOldDayClosed.n + ' after3OpenLateFirst=' + after3OpenLateFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V385-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
