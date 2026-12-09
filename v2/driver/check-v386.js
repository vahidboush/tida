// check-v386.js — v3.86 drivercheck (marker v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD):
// ticketSweeps() notified twice for the same historical breach:
// a ticket closed DIRECTLY from open with a late first response got its
// once-a-day 'closed-breach:' notif from the v3.79 branch (or a ticket
// resolved breached and closed the same minute got its 'closed-resolved-
// breach:' notif from the v3.82 branch), was then reopened the same day
// (setTicketStatus clears resolvedAt/closedAt, status -> open, but
// firstResponseAt stays late) and re-entered the v3.76 late-first branch,
// which only checked its own 'late-first:' key and the v3.83
// 'resolved-breach:' key — neither was ever set for a never-resolved
// ticket, so the operator got a second late-first notif the same day for
// the same historical breach (the same class of bug as the v3.85 guard).
// The fix adds two guards to the late-first branch:
// stats.slaWarned['closed-breach:' + t.id] !== today &&
// stats.slaWarned['closed-resolved-breach:' + t.id] !== today. The guard
// is per-day, so tomorrow (if still open and still breached) it notifies
// again; a ticket never closed keeps notifying (no closed-breach key ever
// set for it).
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v385, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: CL-REOPENED — closed directly, created 10h ago, firstResponseAt 6h
//      after creation (2h LATE), closedAt 9h after creation, resolvedAt ''
//      -> 'breached' via the late first response; sweep 1 (while closed)
//      pushes exactly 1 closed-breach notif; then REOPENED manually by the
//      driver (setTicketStatus + reason history) -> sweep 2 pushes NO
//      late-first notif (THE BUG: pre-fix 1 late-first notif)
//   B: CR-REOPENED — resolved breached and closed the same minute,
//      created 10h ago, firstResponseAt 6h after creation (2h LATE),
//      resolvedAt 9h after creation, closedAt 9.5h after creation ->
//      'breached' via the late first response; sweep 1 (while closed)
//      pushes exactly 1 closed-resolved-breach notif; then REOPENED
//      manually -> sweep 2 pushes NO late-first notif (THE BUG, second
//      form: pre-fix 1 late-first notif)
//   C: CL-OLD-DAY — open (reopened), created 10h ago, firstResponseAt 6h
//      after creation (2h LATE), with stats.slaWarned['closed-breach:'
//      + id] pre-set to YESTERDAY (it was closed-breach-notified
//      yesterday and reopened since) -> sweep 1 pushes exactly 1
//      late-first notif (yesterday's key does not guard today)
//   D: OPEN-LATE — open, created 10h ago, firstResponseAt 6h after
//      creation (2h LATE), never closed -> 'breached' + exactly 1
//      late-first notif on sweep 1, none on sweep 2 (regression: the
//      v3.76 late-first branch is intact for never-closed tickets)
//   E: RES-LATE — resolved, created 30h ago, firstResponseAt 2h after
//      creation (on time), resolvedAt 29h after creation (past the 24h
//      due) -> 'breached' + exactly 1 resolved-breach notif on sweep 1
//      (regression: the v3.77 branch is intact)
//   F: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
// Pre-fix: V386-0 fails (marker counts cite the new marker comment,
// absent pre-fix) + V386-0c fails (marker absent) + V386-6b fails
// (CL-REOPENED and CR-REOPENED each get 1 late-first notif on sweep 2)
// = 9/12. Post-fix: 12/12. (V386-6's warned total also counts the
// resolved-breach notifs + the v3.79 closed-breach notif for CL-REOPENED +
// the v3.82 closed-resolved-breach notif for CR-REOPENED + the pilot ticket
// T-1405-0001's first-breach notif — the load-time sweep pushed only its
// resolve-breach, so the direct sweep is the second sweep that pushes its
// first-breach, v367 behavior — so warned is asserted >= 6, not === 6.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.85).
// Writes v386-results.json + v386-console.log
// Usage: EXPECTED_VER=3.85 bash v2/driver/run-one.sh v386 check-v386.js profile-v386
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v386');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.85';
const LOG = OUT + '/v386-console.log';
const JSON_OUT = OUT + '/v386-results.json';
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
  { id: 'T-V386-CL-REOPENED', code: 'T-V386-CL-REOPENED', ageH: 10, firstAfterH: 6, closedAfterH: 9, status: 'closed' },
  { id: 'T-V386-CR-REOPENED', code: 'T-V386-CR-REOPENED', ageH: 10, firstAfterH: 6, resolvedAfterH: 9, closedAfterH: 9.5, status: 'closed' },
  { id: 'T-V386-CL-OLD-DAY', code: 'T-V386-CL-OLD-DAY', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V386-OPEN-LATE', code: 'T-V386-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V386-RES-LATE', code: 'T-V386-RES-LATE', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V386-RC-OK', code: 'T-V386-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V386-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker385 = tpl.split('v3.85-REOPEN-CLOSED-BREACH-GUARD').length - 1;
  const oldMarker383 = tpl.split('v3.83-REOPEN-LATE-FIRST-GUARD').length - 1;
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
  check('V386-0 built HTML shows ' + EXPECTED_VER + '; v3.85-REOPEN-CLOSED-BREACH-GUARD twice (own branch + cited in the v3.86 marker comment), v3.83-REOPEN-LATE-FIRST-GUARD thrice (own branch + cited in the v3.85 marker comment + cited in the v3.86 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 5x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment), v3.80-CLOSED-LATE-RESOLVE once, v3.79-CLOSED-BREACH-NOTIF 4x (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment), v3.77-RESOLVED-BREACH-NOTIF 4x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker385 === 2 && oldMarker383 === 3 && oldMarker382 === 5 && oldMarker380 === 1 && oldMarker379 === 4 && oldMarker377 === 4 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old385=' + oldMarker385 + ' old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V386-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the late-first
  // branch inside ticketSweeps, on the same line as the new
  // 'closed-breach:' and 'closed-resolved-breach:' guards. Pre-fix this is
  // 0 — the marker check itself fails pre-fix, as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const mIdx = tpl.indexOf(marker);
  const mLineStart = mIdx >= 0 ? tpl.lastIndexOf('\n', mIdx) : -1;
  const mLineEnd = mIdx >= 0 ? tpl.indexOf('\n', mIdx) : -1;
  const mLine = (mLineStart >= 0 && mLineEnd > mLineStart) ? tpl.slice(mLineStart, mLineEnd) : '';
  check('V386-0c marker v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD once in template, on the late-first branch inside ticketSweeps (same line carries the late-first key check + the new closed-breach: guard stats.slaWarned[\'closed-breach:\' + t.id] !== today + the new closed-resolved-breach: guard stats.slaWarned[\'closed-resolved-breach:\' + t.id] !== today)', markerCount === 1 && mIdx > atSweep && mIdx < atEnd && mLine.indexOf("'late-first:' + t.id") >= 0 && mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0 && mLine.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0, 'markerTpl=' + markerCount + ' inSweep=' + (mIdx > atSweep && mIdx < atEnd) + ' lineHasLateFirst=' + (mLine.indexOf("'late-first:' + t.id") >= 0) + ' lineHasClosedBreachGuard=' + (mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0) + ' lineHasClosedResolvedGuard=' + (mLine.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V386-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V386-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V386-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the six fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V386 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set CL-OLD-DAY's
  // 'closed-breach:' key to YESTERDAY (it was closed-breach-notified
  // yesterday and reopened since — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v386 (' + d.id + ')', desc: 'فیکسچر درایور v386', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V386') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V386-CL-REOPENED','T-V386-CR-REOPENED','T-V386-CL-OLD-DAY','T-V386-OPEN-LATE','T-V386-RES-LATE','T-V386-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['closed-breach:T-V386-CL-OLD-DAY'] = new Date(now - 86400000).toISOString().slice(0, 10); }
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
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['closed-breach:T-V386-CL-OLD-DAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V386-4 fixtures: 6 tickets on the server (resolved/open/closed, assignee OP1) with the right SLA math — CL-REOPENED closed directly, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + closedAt 9h after creation; CR-REOPENED closed via resolved the same minute, answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + resolvedAt 9h and closedAt 9.5h after creation; CL-OLD-DAY open (reopened), answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h) + its closed-breach: key pre-set to yesterday; OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h); RES-LATE resolved, answered on time, resolvedAt 29h after creation (past the due, first due ~-26h, resolve due ~-6h); RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h)', fx['T-V386-CL-REOPENED'].found === true && fx['T-V386-CL-REOPENED'].status === 'closed' && fx['T-V386-CL-REOPENED'].firstLate === true && fx['T-V386-CL-REOPENED'].firstDueInH <= -5 && fx['T-V386-CL-REOPENED'].firstDueInH >= -7 && fx['T-V386-CL-REOPENED'].dueInH >= 13 && fx['T-V386-CL-REOPENED'].dueInH <= 15 && srvFx['T-V386-CL-REOPENED'].found === true && srvFx['T-V386-CL-REOPENED'].status === 'closed' && srvFx['T-V386-CL-REOPENED'].firstResponseAt !== '' && srvFx['T-V386-CL-REOPENED'].resolvedAt === '' && srvFx['T-V386-CL-REOPENED'].closedAt !== '' && fx['T-V386-CR-REOPENED'].found === true && fx['T-V386-CR-REOPENED'].status === 'closed' && fx['T-V386-CR-REOPENED'].firstLate === true && fx['T-V386-CR-REOPENED'].firstDueInH <= -5 && fx['T-V386-CR-REOPENED'].firstDueInH >= -7 && fx['T-V386-CR-REOPENED'].dueInH >= 13 && fx['T-V386-CR-REOPENED'].dueInH <= 15 && srvFx['T-V386-CR-REOPENED'].found === true && srvFx['T-V386-CR-REOPENED'].status === 'closed' && srvFx['T-V386-CR-REOPENED'].firstResponseAt !== '' && srvFx['T-V386-CR-REOPENED'].resolvedAt !== '' && srvFx['T-V386-CR-REOPENED'].closedAt !== '' && fx['T-V386-CL-OLD-DAY'].found === true && fx['T-V386-CL-OLD-DAY'].status === 'open' && fx['T-V386-CL-OLD-DAY'].firstLate === true && fx['T-V386-CL-OLD-DAY'].firstDueInH <= -5 && fx['T-V386-CL-OLD-DAY'].firstDueInH >= -7 && fx['T-V386-CL-OLD-DAY'].dueInH >= 13 && fx['T-V386-CL-OLD-DAY'].dueInH <= 15 && srvFx['T-V386-CL-OLD-DAY'].found === true && srvFx['T-V386-CL-OLD-DAY'].status === 'open' && fx._oldDayKey === fx._yesterday && fx['T-V386-OPEN-LATE'].found === true && fx['T-V386-OPEN-LATE'].status === 'open' && fx['T-V386-OPEN-LATE'].firstLate === true && fx['T-V386-OPEN-LATE'].firstDueInH <= -5 && fx['T-V386-OPEN-LATE'].firstDueInH >= -7 && fx['T-V386-OPEN-LATE'].dueInH >= 13 && fx['T-V386-OPEN-LATE'].dueInH <= 15 && srvFx['T-V386-OPEN-LATE'].found === true && srvFx['T-V386-OPEN-LATE'].status === 'open' && fx['T-V386-RES-LATE'].found === true && fx['T-V386-RES-LATE'].status === 'resolved' && fx['T-V386-RES-LATE'].firstLate === false && fx['T-V386-RES-LATE'].firstDueInH <= -25 && fx['T-V386-RES-LATE'].firstDueInH >= -27 && fx['T-V386-RES-LATE'].dueInH <= -5 && fx['T-V386-RES-LATE'].dueInH >= -7 && srvFx['T-V386-RES-LATE'].found === true && srvFx['T-V386-RES-LATE'].status === 'resolved' && srvFx['T-V386-RES-LATE'].resolvedAt !== '' && fx['T-V386-RC-OK'].found === true && fx['T-V386-RC-OK'].status === 'closed' && fx['T-V386-RC-OK'].firstLate === false && fx['T-V386-RC-OK'].firstDueInH <= -195 && fx['T-V386-RC-OK'].firstDueInH >= -197 && fx['T-V386-RC-OK'].dueInH <= -175 && fx['T-V386-RC-OK'].dueInH >= -177 && srvFx['T-V386-RC-OK'].found === true && srvFx['T-V386-RC-OK'].resolvedAt !== '' && srvFx['T-V386-RC-OK'].closedAt !== '', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseClReopenedClosed = await notifCount('T-V386-CL-REOPENED', 'با نقض SLA بسته شد');
  const baseClReopenedFirst = await notifCount('T-V386-CL-REOPENED', 'اولین پاسخ را دیر داد');
  const baseCrReopenedClosed = await notifCount('T-V386-CR-REOPENED', 'با نقض SLA بسته شد');
  const baseCrReopenedFirst = await notifCount('T-V386-CR-REOPENED', 'اولین پاسخ را دیر داد');
  const baseClOldDayFirst = await notifCount('T-V386-CL-OLD-DAY', 'اولین پاسخ را دیر داد');
  const baseOpenLate = await notifCount('T-V386-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const baseResLate = await notifCount('T-V386-RES-LATE', 'با نقض SLA حل شد');
  const baseRcOk = await notifCount('T-V386-RC-OK', 'با نقض SLA بسته شد');
  check('V386-5a baseline: no V386 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseClReopenedClosed.n === 0 && baseClReopenedFirst.n === 0 && baseCrReopenedClosed.n === 0 && baseCrReopenedFirst.n === 0 && baseClOldDayFirst.n === 0 && baseOpenLate.n === 0 && baseResLate.n === 0 && baseRcOk.n === 0, 'clReopenedClosed=' + baseClReopenedClosed.n + ' clReopenedFirst=' + baseClReopenedFirst.n + ' crReopenedClosed=' + baseCrReopenedClosed.n + ' crReopenedFirst=' + baseCrReopenedFirst.n + ' clOldDayFirst=' + baseClOldDayFirst.n + ' openLate=' + baseOpenLate.n + ' resLate=' + baseResLate.n + ' rcOk=' + baseRcOk.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V386-CL-REOPENED','T-V386-CR-REOPENED','T-V386-CL-OLD-DAY','T-V386-OPEN-LATE','T-V386-RES-LATE','T-V386-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasClReopened = breached.indexOf('T-V386-CL-REOPENED') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V386-5 state: CL-REOPENED (closed directly, answered 2h late) is breached; CR-REOPENED (closed via resolved, answered 2h late) is breached; CL-OLD-DAY (open, answered 2h late) is breached; OPEN-LATE (open, answered 2h late) is breached; RES-LATE (resolved 5h past the due, answered on time) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains CL-REOPENED', st['T-V386-CL-REOPENED'] === 'breached' && st['T-V386-CR-REOPENED'] === 'breached' && st['T-V386-CL-OLD-DAY'] === 'breached' && st['T-V386-OPEN-LATE'] === 'breached' && st['T-V386-RES-LATE'] === 'breached' && st['T-V386-RC-OK'] === 'ok' && st._breachedHasClReopened === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterClReopenedClosed = await notifCount('T-V386-CL-REOPENED', 'با نقض SLA بسته شد');
  const afterClReopenedFirst = await notifCount('T-V386-CL-REOPENED', 'اولین پاسخ را دیر داد');
  const afterCrReopenedClosed = await notifCount('T-V386-CR-REOPENED', 'با نقض SLA بسته شد');
  const afterCrReopenedFirst = await notifCount('T-V386-CR-REOPENED', 'اولین پاسخ را دیر داد');
  const afterClOldDayFirst = await notifCount('T-V386-CL-OLD-DAY', 'اولین پاسخ را دیر داد');
  const afterOpenLateFirst = await notifCount('T-V386-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterResLate = await notifCount('T-V386-RES-LATE', 'با نقض SLA حل شد');
  const afterRcOk = await notifCount('T-V386-RC-OK', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V386-6 sweep 1 (regressions): one ticketSweeps() pushes exactly 1 closed-breach notif («با نقض SLA بسته شد») for CL-REOPENED (closed directly — v3.79 branch intact) with NO late-first notif for it yet (it is closed), exactly 1 closed-breach notif for CR-REOPENED (closed via resolved — v3.82 branch intact, same text) with NO late-first notif for it yet, exactly 1 late-first notif for CL-OLD-DAY (open, its closed-breach: key is yesterday — the guard does not suppress today), exactly 1 late-first notif for OPEN-LATE (never closed — v3.76 branch intact), exactly 1 resolved-breach notif for RES-LATE (v3.77 intact), NO notif for RC-OK (ok in state); warned >= 6 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 6 && afterClReopenedClosed.n === 1 && afterClReopenedFirst.n === 0 && afterCrReopenedClosed.n === 1 && afterCrReopenedFirst.n === 0 && afterClOldDayFirst.n === 1 && afterOpenLateFirst.n === 1 && afterResLate.n === 1 && afterRcOk.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' clReopenedClosed=' + afterClReopenedClosed.n + ' clReopenedFirst=' + afterClReopenedFirst.n + ' crReopenedClosed=' + afterCrReopenedClosed.n + ' crReopenedFirst=' + afterCrReopenedFirst.n + ' clOldDayFirst=' + afterClOldDayFirst.n + ' openLateFirst=' + afterOpenLateFirst.n + ' resLate=' + afterResLate.n + ' rcOk=' + afterRcOk.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= CL-REOPENED + CR-REOPENED reopen manually, then sweep 2 =================
  // The manual reopen mirrors ticketReopen (setTicketStatus + a reason
  // history entry): setTicketStatus clears resolvedAt/closedAt, status ->
  // open, but firstResponseAt stays late — so without the guard the
  // late-first branch fires again for the same historical breach.
  await ev(`(function(){ ['T-V386-CL-REOPENED','T-V386-CR-REOPENED'].forEach(function(id){ var t = tickets.find(function(x){ return x.id === id; }); if (t) { setTicketStatus(t, 'open'); ticketHist(t, 'بازگشایی شد — تست v386'); } }); return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const reopenedClSrv = await serverRec('tickets', 'T-V386-CL-REOPENED');
  const reopenedCrSrv = await serverRec('tickets', 'T-V386-CR-REOPENED');
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2ClReopenedClosed = await notifCount('T-V386-CL-REOPENED', 'با نقض SLA بسته شد');
  const after2ClReopenedFirst = await notifCount('T-V386-CL-REOPENED', 'اولین پاسخ را دیر داد');
  const after2ClReopenedRes = await notifCount('T-V386-CL-REOPENED', 'با نقض SLA حل شد');
  const after2ClReopenedBreach = await notifCount('T-V386-CL-REOPENED', 'مهلت حل را رد کرد');
  const after2CrReopenedClosed = await notifCount('T-V386-CR-REOPENED', 'با نقض SLA بسته شد');
  const after2CrReopenedFirst = await notifCount('T-V386-CR-REOPENED', 'اولین پاسخ را دیر داد');
  const after2CrReopenedRes = await notifCount('T-V386-CR-REOPENED', 'با نقض SLA حل شد');
  const after2ClOldDayFirst = await notifCount('T-V386-CL-OLD-DAY', 'اولین پاسخ را دیر داد');
  const after2OpenLateFirst = await notifCount('T-V386-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const after2ResLate = await notifCount('T-V386-RES-LATE', 'با نقض SLA حل شد');
  const after2RcOk = await notifCount('T-V386-RC-OK', 'با نقض SLA بسته شد');
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3ClReopenedFirst = await notifCount('T-V386-CL-REOPENED', 'اولین پاسخ را دیر داد');
  const after3CrReopenedFirst = await notifCount('T-V386-CR-REOPENED', 'اولین پاسخ را دیر داد');
  const after3ClOldDayFirst = await notifCount('T-V386-CL-OLD-DAY', 'اولین پاسخ را دیر داد');
  const after3OpenLateFirst = await notifCount('T-V386-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V386-6b THE BUG (reopen sweep): CL-REOPENED and CR-REOPENED are open on the server with resolvedAt/closedAt cleared (setTicketStatus reopened them, firstResponseAt stays late) and a second ticketSweeps() the same day pushes NO late-first notif for either (the closed-breach: / closed-resolved-breach: key from sweep 1 guards the same day — pre-fix each gets 1) and NO resolved-breach or resolve-breach notif for either (both are open; resolve due +14h away); CL-REOPENED still has exactly 1 closed-breach notif and CR-REOPENED still exactly 1 closed-breach notif (no repeat on sweep 2 — the per-day keys suppress them); CL-OLD-DAY (key from yesterday) still has exactly 1 late-first notif; OPEN-LATE still exactly 1 late-first notif; RES-LATE still exactly 1 resolved-breach notif; RC-OK still 0; a third sweep the same day still pushes nothing new (still no late-first notif for CL-REOPENED or CR-REOPENED, still 1 late-first notif for CL-OLD-DAY and OPEN-LATE — all per-day keys hold)', reopenedClSrv.found === true && reopenedClSrv.status === 'open' && reopenedClSrv.resolvedAt === '' && reopenedClSrv.closedAt === '' && reopenedClSrv.firstResponseAt !== '' && reopenedCrSrv.found === true && reopenedCrSrv.status === 'open' && reopenedCrSrv.resolvedAt === '' && reopenedCrSrv.closedAt === '' && reopenedCrSrv.firstResponseAt !== '' && after2ClReopenedClosed.n === 1 && after2ClReopenedFirst.n === 0 && after2ClReopenedRes.n === 0 && after2ClReopenedBreach.n === 0 && after2CrReopenedClosed.n === 1 && after2CrReopenedFirst.n === 0 && after2CrReopenedRes.n === 0 && after2ClOldDayFirst.n === 1 && after2OpenLateFirst.n === 1 && after2ResLate.n === 1 && after2RcOk.n === 0 && after3ClReopenedFirst.n === 0 && after3CrReopenedFirst.n === 0 && after3ClOldDayFirst.n === 1 && after3OpenLateFirst.n === 1, 'reopenedClSrv=' + JSON.stringify(reopenedClSrv) + ' reopenedCrSrv=' + JSON.stringify(reopenedCrSrv) + ' sweep2=' + JSON.stringify(sweep2) + ' clReopenedClosed=' + after2ClReopenedClosed.n + ' clReopenedFirst=' + after2ClReopenedFirst.n + ' clReopenedRes=' + after2ClReopenedRes.n + ' clReopenedBreach=' + after2ClReopenedBreach.n + ' crReopenedClosed=' + after2CrReopenedClosed.n + ' crReopenedFirst=' + after2CrReopenedFirst.n + ' crReopenedRes=' + after2CrReopenedRes.n + ' clOldDayFirst=' + after2ClOldDayFirst.n + ' openLateFirst=' + after2OpenLateFirst.n + ' resLate=' + after2ResLate.n + ' rcOk=' + after2RcOk.n + ' sweep3=' + JSON.stringify(sweep3) + ' after3ClReopenedFirst=' + after3ClReopenedFirst.n + ' after3CrReopenedFirst=' + after3CrReopenedFirst.n + ' after3ClOldDayFirst=' + after3ClOldDayFirst.n + ' after3OpenLateFirst=' + after3OpenLateFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V386-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
