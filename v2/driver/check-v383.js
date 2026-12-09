// check-v383.js — v3.83 drivercheck (marker v3.83-REOPEN-LATE-FIRST-GUARD):
// ticketSweeps() notified twice for the same historical late-first breach:
// a ticket resolved BREACHED (first response late) got its once-a-day
// 'resolved-breach:' notif while resolved, was then reopened the same day
// (setTicketStatus clears resolvedAt/closedAt, status -> open, but
// firstResponseAt stays late) and re-entered the open-status late-first
// branch, which only checked its own 'late-first:' key — so the same day,
// for the same breach, the operator got a second «اولین پاسخ را دیر داد»
// notif. The fix adds a guard to the late-first branch:
// stats.slaWarned['resolved-breach:' + t.id] !== today — the same guard
// pattern as the v3.82-CLOSED-RESOLVED-BREACH-NOTIF branch. The guard is
// per-day, so tomorrow (if still open and still breached) it notifies
// again; a ticket never resolved keeps notifying (no 'resolved-breach:'
// key is ever set for it).
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v382, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: RO-REOPENED — resolved, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), resolvedAt 8h after creation (on time for the
//      24h resolve due, resolve due still +14h away) -> 'breached' via the
//      late first response; sweep 1 (while resolved) pushes exactly 1
//      resolved-breach notif; then REOPENED manually by the driver
//      (setTicketStatus + reason history) -> sweep 2 pushes NO late-first
//      notif (THE BUG: pre-fix 1 late-first notif), and no resolve-breach
//      notif either (due +14h away)
//   B: RO-OLD-DAY — open, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), resolve due +14h away, with
//      stats.slaWarned['resolved-breach:' + id] pre-set to YESTERDAY
//      (it was resolved-breach-notified yesterday and reopened) -> sweep 1
//      pushes exactly 1 late-first notif (yesterday's key does not guard
//      today); sweep 2 pushes no further late-first notif (the per-day
//      'late-first:' key suppresses the repeat)
//   C: OPEN-LATE — open, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), never resolved -> 'breached' + exactly 1
//      late-first notif on sweep 1, none on sweep 2 (regression: the
//      v3.76 late-first branch is intact for never-resolved tickets)
//   D: RES-LATE — resolved, created 30h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 29h after creation (past the 24h
//      due) -> 'breached' + exactly 1 resolved-breach notif on sweep 1
//      (regression: the v3.77 branch is intact)
//   E: CL-FIRST-LATE — closed, created 30h ago, firstResponseAt 6h after
//      creation (2h LATE), closedAt 29h after creation, resolvedAt '' ->
//      'breached' + exactly 1 closed-breach notif on sweep 1
//      (regression: the v3.79 branch is intact)
//   F: RC-RES-CLOSED — closed, created 30h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 29h after creation (past the 24h
//      due), closedAt 29.5h after creation -> 'breached' + exactly 1
//      closed-resolved-breach notif on sweep 1 (regression: the v3.82
//      branch is intact)
//   G: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
// Pre-fix: V383-0 fails (old-marker counts cite the new marker comment,
// absent pre-fix) + V383-0c fails (marker absent) + V383-6b fails
// (RO-REOPENED gets 1 late-first notif on sweep 2) = 9/12. Post-fix: 12/12. (V383-6's warned
// total also counts the resolved-breach notifs + the v3.79 closed-breach
// notif for CL-FIRST-LATE + the v3.82 closed-resolved-breach notif for
// RC-RES-CLOSED + the pilot ticket T-1405-0001's first-breach notif — the
// load-time sweep pushed only its resolve-breach, so the direct sweep is
// the second sweep that pushes its first-breach, v367 behavior — so warned
// is asserted >= 6, not === 8.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.82).
// Writes v383-results.json + v383-console.log
// Usage: EXPECTED_VER=3.82 bash v2/driver/run-one.sh v383 check-v383.js profile-v383
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v383');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.82';
const LOG = OUT + '/v383-console.log';
const JSON_OUT = OUT + '/v383-results.json';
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
  { id: 'T-V383-RO-REOPENED', code: 'T-V383-RO-REOPENED', ageH: 10, firstAfterH: 6, resolvedAfterH: 8, status: 'resolved' },
  { id: 'T-V383-RO-OLD-DAY', code: 'T-V383-RO-OLD-DAY', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V383-OPEN-LATE', code: 'T-V383-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V383-RES-LATE', code: 'T-V383-RES-LATE', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V383-CL-FIRST-LATE', code: 'T-V383-CL-FIRST-LATE', ageH: 30, firstAfterH: 6, closedAfterH: 29, status: 'closed' },
  { id: 'T-V383-RC-RES-CLOSED', code: 'T-V383-RC-RES-CLOSED', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, closedAfterH: 29.5, status: 'closed' },
  { id: 'T-V383-RC-OK', code: 'T-V383-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V383-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.83-REOPEN-LATE-FIRST-GUARD';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker382 = tpl.split('v3.82-CLOSED-RESOLVED-BREACH-NOTIF').length - 1;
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
  check('V383-0 built HTML shows ' + EXPECTED_VER + '; v3.82-CLOSED-RESOLVED-BREACH-NOTIF thrice (branch + helper + cited in the v3.83 marker comment), v3.80-CLOSED-LATE-RESOLVE once, v3.79-CLOSED-BREACH-NOTIF twice (own branch + cited in the v3.82 marker comment), v3.77-RESOLVED-BREACH-NOTIF thrice (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker382 === 3 && oldMarker380 === 1 && oldMarker379 === 2 && oldMarker377 === 3 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V383-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the late-first
  // branch inside ticketSweeps, on the same line as the new
  // 'resolved-breach:' guard. Pre-fix this is 0 — the marker check itself
  // fails pre-fix, as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const mIdx = tpl.indexOf(marker);
  const mLineStart = mIdx >= 0 ? tpl.lastIndexOf('\n', mIdx) : -1;
  const mLineEnd = mIdx >= 0 ? tpl.indexOf('\n', mIdx) : -1;
  const mLine = (mLineStart >= 0 && mLineEnd > mLineStart) ? tpl.slice(mLineStart, mLineEnd) : '';
  check('V383-0c marker v3.83-REOPEN-LATE-FIRST-GUARD once in template, on the late-first branch inside ticketSweeps (same line carries the late-first key check + the new resolved-breach: guard stats.slaWarned[\'resolved-breach:\' + t.id] !== today)', markerCount === 1 && mIdx > atSweep && mIdx < atEnd && mLine.indexOf("'late-first:' + t.id") >= 0 && mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0, 'markerTpl=' + markerCount + ' inSweep=' + (mIdx > atSweep && mIdx < atEnd) + ' lineHasLateFirst=' + (mLine.indexOf("'late-first:' + t.id") >= 0) + ' lineHasGuard=' + (mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V383-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V383-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V383-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the seven fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V383 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set RO-OLD-DAY's
  // 'resolved-breach:' key to YESTERDAY (it was resolved-breach-notified
  // yesterday and reopened since — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v383 (' + d.id + ')', desc: 'فیکسچر درایور v383', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V383') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V383-RO-REOPENED','T-V383-RO-OLD-DAY','T-V383-OPEN-LATE','T-V383-RES-LATE','T-V383-CL-FIRST-LATE','T-V383-RC-RES-CLOSED','T-V383-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['resolved-breach:T-V383-RO-OLD-DAY'] = new Date(now - 86400000).toISOString().slice(0, 10); }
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
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['resolved-breach:T-V383-RO-OLD-DAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V383-4 fixtures: 7 tickets on the server (resolved/open/closed, assignee OP1) with the right SLA math — RO-REOPENED resolved, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + resolvedAt 8h after creation; RO-OLD-DAY open, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + its resolved-breach: key pre-set to yesterday; OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h); RES-LATE resolved, answered on time, resolvedAt 29h after creation (past the due, first due ~-26h, resolve due ~-6h); CL-FIRST-LATE closed, answered 2h late (firstLate true, first due ~-26h, resolve due ~-6h); RC-RES-CLOSED closed via resolved (resolvedAt 29h after creation, past the due, closedAt 29.5h after creation, first due ~-26h, resolve due ~-6h); RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h)', fx['T-V383-RO-REOPENED'].found === true && fx['T-V383-RO-REOPENED'].status === 'resolved' && fx['T-V383-RO-REOPENED'].firstLate === true && fx['T-V383-RO-REOPENED'].firstDueInH <= -5 && fx['T-V383-RO-REOPENED'].firstDueInH >= -7 && fx['T-V383-RO-REOPENED'].dueInH >= 13 && fx['T-V383-RO-REOPENED'].dueInH <= 15 && srvFx['T-V383-RO-REOPENED'].found === true && srvFx['T-V383-RO-REOPENED'].status === 'resolved' && srvFx['T-V383-RO-REOPENED'].resolvedAt !== '' && srvFx['T-V383-RO-REOPENED'].closedAt === '' && fx['T-V383-RO-OLD-DAY'].found === true && fx['T-V383-RO-OLD-DAY'].status === 'open' && fx['T-V383-RO-OLD-DAY'].firstLate === true && fx['T-V383-RO-OLD-DAY'].firstDueInH <= -5 && fx['T-V383-RO-OLD-DAY'].firstDueInH >= -7 && fx['T-V383-RO-OLD-DAY'].dueInH >= 13 && fx['T-V383-RO-OLD-DAY'].dueInH <= 15 && srvFx['T-V383-RO-OLD-DAY'].found === true && srvFx['T-V383-RO-OLD-DAY'].status === 'open' && srvFx['T-V383-RO-OLD-DAY'].firstResponseAt !== '' && srvFx['T-V383-RO-OLD-DAY'].resolvedAt === '' && fx._oldDayKey === fx._yesterday && fx['T-V383-OPEN-LATE'].found === true && fx['T-V383-OPEN-LATE'].status === 'open' && fx['T-V383-OPEN-LATE'].firstLate === true && fx['T-V383-OPEN-LATE'].firstDueInH <= -5 && fx['T-V383-OPEN-LATE'].firstDueInH >= -7 && fx['T-V383-OPEN-LATE'].dueInH >= 13 && fx['T-V383-OPEN-LATE'].dueInH <= 15 && srvFx['T-V383-OPEN-LATE'].found === true && srvFx['T-V383-OPEN-LATE'].status === 'open' && fx['T-V383-RES-LATE'].found === true && fx['T-V383-RES-LATE'].status === 'resolved' && fx['T-V383-RES-LATE'].firstLate === false && fx['T-V383-RES-LATE'].firstDueInH <= -25 && fx['T-V383-RES-LATE'].firstDueInH >= -27 && fx['T-V383-RES-LATE'].dueInH <= -5 && fx['T-V383-RES-LATE'].dueInH >= -7 && srvFx['T-V383-RES-LATE'].found === true && srvFx['T-V383-RES-LATE'].status === 'resolved' && srvFx['T-V383-RES-LATE'].resolvedAt !== '' && fx['T-V383-CL-FIRST-LATE'].found === true && fx['T-V383-CL-FIRST-LATE'].status === 'closed' && fx['T-V383-CL-FIRST-LATE'].firstLate === true && fx['T-V383-CL-FIRST-LATE'].firstDueInH <= -25 && fx['T-V383-CL-FIRST-LATE'].firstDueInH >= -27 && fx['T-V383-CL-FIRST-LATE'].dueInH <= -5 && fx['T-V383-CL-FIRST-LATE'].dueInH >= -7 && srvFx['T-V383-CL-FIRST-LATE'].found === true && srvFx['T-V383-CL-FIRST-LATE'].resolvedAt === '' && srvFx['T-V383-CL-FIRST-LATE'].closedAt !== '' && fx['T-V383-RC-RES-CLOSED'].found === true && fx['T-V383-RC-RES-CLOSED'].status === 'closed' && fx['T-V383-RC-RES-CLOSED'].firstLate === false && fx['T-V383-RC-RES-CLOSED'].firstDueInH <= -25 && fx['T-V383-RC-RES-CLOSED'].firstDueInH >= -27 && fx['T-V383-RC-RES-CLOSED'].dueInH <= -5 && fx['T-V383-RC-RES-CLOSED'].dueInH >= -7 && srvFx['T-V383-RC-RES-CLOSED'].found === true && srvFx['T-V383-RC-RES-CLOSED'].resolvedAt !== '' && srvFx['T-V383-RC-RES-CLOSED'].closedAt !== '' && fx['T-V383-RC-OK'].found === true && fx['T-V383-RC-OK'].status === 'closed' && fx['T-V383-RC-OK'].firstLate === false && fx['T-V383-RC-OK'].firstDueInH <= -195 && fx['T-V383-RC-OK'].firstDueInH >= -197 && fx['T-V383-RC-OK'].dueInH <= -175 && fx['T-V383-RC-OK'].dueInH >= -177 && srvFx['T-V383-RC-OK'].found === true && srvFx['T-V383-RC-OK'].resolvedAt !== '' && srvFx['T-V383-RC-OK'].closedAt !== '', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseRoReopenedRes = await notifCount('T-V383-RO-REOPENED', 'با نقض SLA حل شد');
  const baseRoReopenedFirst = await notifCount('T-V383-RO-REOPENED', 'اولین پاسخ را دیر داد');
  const baseRoOldDayFirst = await notifCount('T-V383-RO-OLD-DAY', 'اولین پاسخ را دیر داد');
  const baseOpenLate = await notifCount('T-V383-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const baseResLate = await notifCount('T-V383-RES-LATE', 'با نقض SLA حل شد');
  const baseClFirstLate = await notifCount('T-V383-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const baseRcResClosed = await notifCount('T-V383-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const baseRcOk = await notifCount('T-V383-RC-OK', 'با نقض SLA بسته شد');
  check('V383-5a baseline: no V383 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseRoReopenedRes.n === 0 && baseRoReopenedFirst.n === 0 && baseRoOldDayFirst.n === 0 && baseOpenLate.n === 0 && baseResLate.n === 0 && baseClFirstLate.n === 0 && baseRcResClosed.n === 0 && baseRcOk.n === 0, 'roReopenedRes=' + baseRoReopenedRes.n + ' roReopenedFirst=' + baseRoReopenedFirst.n + ' roOldDayFirst=' + baseRoOldDayFirst.n + ' openLate=' + baseOpenLate.n + ' resLate=' + baseResLate.n + ' clFirstLate=' + baseClFirstLate.n + ' rcResClosed=' + baseRcResClosed.n + ' rcOk=' + baseRcOk.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V383-RO-REOPENED','T-V383-RO-OLD-DAY','T-V383-OPEN-LATE','T-V383-RES-LATE','T-V383-CL-FIRST-LATE','T-V383-RC-RES-CLOSED','T-V383-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasRoReopened = breached.indexOf('T-V383-RO-REOPENED') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V383-5 state: RO-REOPENED (resolved, answered 2h late) is breached; RO-OLD-DAY (open, answered 2h late) is breached; OPEN-LATE (open, answered 2h late) is breached; RES-LATE (resolved 5h past the due, answered on time) is breached; CL-FIRST-LATE (closed directly, answered 2h late) is breached; RC-RES-CLOSED (closed via resolved, resolved 5h past the due) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains RO-REOPENED', st['T-V383-RO-REOPENED'] === 'breached' && st['T-V383-RO-OLD-DAY'] === 'breached' && st['T-V383-OPEN-LATE'] === 'breached' && st['T-V383-RES-LATE'] === 'breached' && st['T-V383-CL-FIRST-LATE'] === 'breached' && st['T-V383-RC-RES-CLOSED'] === 'breached' && st['T-V383-RC-OK'] === 'ok' && st._breachedHasRoReopened === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterRoReopenedRes = await notifCount('T-V383-RO-REOPENED', 'با نقض SLA حل شد');
  const afterRoReopenedFirst = await notifCount('T-V383-RO-REOPENED', 'اولین پاسخ را دیر داد');
  const afterRoOldDayFirst = await notifCount('T-V383-RO-OLD-DAY', 'اولین پاسخ را دیر داد');
  const afterRoOldDayRes = await notifCount('T-V383-RO-OLD-DAY', 'با نقض SLA حل شد');
  const afterOpenLateFirst = await notifCount('T-V383-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterResLate = await notifCount('T-V383-RES-LATE', 'با نقض SLA حل شد');
  const afterClFirstLate = await notifCount('T-V383-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const afterRcResClosed = await notifCount('T-V383-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const afterRcOk = await notifCount('T-V383-RC-OK', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V383-6 sweep 1 (regressions): one ticketSweeps() pushes exactly 1 resolved-breach notif («با نقض SLA حل شد») for RO-REOPENED (still resolved — v3.77 branch intact) with NO late-first notif for it yet, exactly 1 late-first notif («اولین پاسخ را دیر داد») for RO-OLD-DAY (open, its resolved-breach: key is yesterday — the guard does not suppress today) with NO resolved-breach notif for it (it is open), exactly 1 late-first notif for OPEN-LATE (never resolved — v3.76 branch intact), exactly 1 resolved-breach notif for RES-LATE (v3.77 intact), exactly 1 closed-breach notif for CL-FIRST-LATE (v3.79 intact), exactly 1 closed-resolved-breach notif for RC-RES-CLOSED (v3.82 intact), NO notif for RC-OK (ok in state); warned >= 6 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 6 && afterRoReopenedRes.n === 1 && afterRoReopenedFirst.n === 0 && afterRoOldDayFirst.n === 1 && afterRoOldDayRes.n === 0 && afterOpenLateFirst.n === 1 && afterResLate.n === 1 && afterClFirstLate.n === 1 && afterRcResClosed.n === 1 && afterRcOk.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' roReopenedRes=' + afterRoReopenedRes.n + ' roReopenedFirst=' + afterRoReopenedFirst.n + ' roOldDayFirst=' + afterRoOldDayFirst.n + ' roOldDayRes=' + afterRoOldDayRes.n + ' openLateFirst=' + afterOpenLateFirst.n + ' resLate=' + afterResLate.n + ' clFirstLate=' + afterClFirstLate.n + ' rcResClosed=' + afterRcResClosed.n + ' rcOk=' + afterRcOk.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= RO-REOPENED reopens manually, then sweep 2 =================
  // The manual reopen mirrors ticketReopen (setTicketStatus + a reason
  // history entry): setTicketStatus clears resolvedAt/closedAt, status ->
  // open, but firstResponseAt stays late — so without the guard the
  // late-first branch fires again for the same historical breach.
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V383-RO-REOPENED'; }); if (t) { setTicketStatus(t, 'open'); ticketHist(t, 'بازگشایی شد — تست v383'); } return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const reopenedSrv = await serverRec('tickets', 'T-V383-RO-REOPENED');
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2RoReopenedRes = await notifCount('T-V383-RO-REOPENED', 'با نقض SLA حل شد');
  const after2RoReopenedFirst = await notifCount('T-V383-RO-REOPENED', 'اولین پاسخ را دیر داد');
  const after2RoReopenedBreach = await notifCount('T-V383-RO-REOPENED', 'مهلت حل را رد کرد');
  const after2RoOldDayFirst = await notifCount('T-V383-RO-OLD-DAY', 'اولین پاسخ را دیر داد');
  const after2OpenLateFirst = await notifCount('T-V383-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const after2ResLate = await notifCount('T-V383-RES-LATE', 'با نقض SLA حل شد');
  const after2ClFirstLate = await notifCount('T-V383-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const after2RcResClosed = await notifCount('T-V383-RC-RES-CLOSED', 'با نقض SLA بسته شد');
  const after2RcOk = await notifCount('T-V383-RC-OK', 'با نقض SLA بسته شد');
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3RoReopenedFirst = await notifCount('T-V383-RO-REOPENED', 'اولین پاسخ را دیر داد');
  const after3RoOldDayFirst = await notifCount('T-V383-RO-OLD-DAY', 'اولین پاسخ را دیر داد');
  const after3OpenLateFirst = await notifCount('T-V383-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V383-6b THE BUG (reopen sweep): RO-REOPENED is open on the server with resolvedAt cleared (setTicketStatus reopened it), and a second ticketSweeps() the same day pushes NO late-first notif for it (the resolved-breach: key from sweep 1 guards the same day — pre-fix it gets 1) and NO resolve-breach notif for it (resolve due +14h away); RO-OLD-DAY (key from yesterday) still has exactly 1 late-first notif (no repeat on sweep 2 — the per-day late-first: key suppresses it); OPEN-LATE still has exactly 1 late-first notif; RES-LATE still exactly 1 resolved-breach notif; CL-FIRST-LATE still exactly 1 closed-breach notif; RC-RES-CLOSED still exactly 1 closed-resolved-breach notif; RC-OK still 0; a third sweep the same day still pushes nothing new (still no late-first notif for RO-REOPENED, still 1 late-first notif each for RO-OLD-DAY and OPEN-LATE — all per-day keys hold)', reopenedSrv.found === true && reopenedSrv.status === 'open' && reopenedSrv.resolvedAt === '' && reopenedSrv.closedAt === '' && reopenedSrv.firstResponseAt !== '' && after2RoReopenedRes.n === 1 && after2RoReopenedFirst.n === 0 && after2RoReopenedBreach.n === 0 && after2RoOldDayFirst.n === 1 && after2OpenLateFirst.n === 1 && after2ResLate.n === 1 && after2ClFirstLate.n === 1 && after2RcResClosed.n === 1 && after2RcOk.n === 0 && after3RoReopenedFirst.n === 0 && after3RoOldDayFirst.n === 1 && after3OpenLateFirst.n === 1, 'reopenedSrv=' + JSON.stringify(reopenedSrv) + ' sweep2=' + JSON.stringify(sweep2) + ' roReopenedRes=' + after2RoReopenedRes.n + ' roReopenedFirst=' + after2RoReopenedFirst.n + ' roReopenedBreach=' + after2RoReopenedBreach.n + ' roOldDayFirst=' + after2RoOldDayFirst.n + ' openLateFirst=' + after2OpenLateFirst.n + ' resLate=' + after2ResLate.n + ' clFirstLate=' + after2ClFirstLate.n + ' rcResClosed=' + after2RcResClosed.n + ' rcOk=' + after2RcOk.n + ' sweep3=' + JSON.stringify(sweep3) + ' after3RoReopenedFirst=' + after3RoReopenedFirst.n + ' after3RoOldDayFirst=' + after3RoOldDayFirst.n + ' after3OpenLateFirst=' + after3OpenLateFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V383-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
