// check-v392.js — v3.92 drivercheck (markers v3.92-REOPEN-RESOLVED-BREACH-GUARD
// + v3.92-REOPEN-CLOSED-BREACH-GUARD-3):
// ticketSweeps() notified twice for the same historical breach: a ticket
// closed DIRECTLY from open that got its once-a-day 'closed-breach:' notif
// from the v3.79 branch was then reopened the same day (setTicketStatus
// clears resolvedAt/closedAt, status -> open, but the resolve deadline
// stays past) and resolved BREACHED — it re-entered the v3.77
// 'resolved-breach:' branch, which only checked its own key (never set
// for a ticket notified while closed directly), so the operator got a
// second «با نقض SLA حل شد» notif the same day; and if it was then closed
// again the same day it re-entered the v3.82 'closed-resolved-breach:'
// branch, which only checked its own key and the v3.85 'resolved-breach:'
// key (neither ever set for a ticket notified while closed directly), so
// the operator got a second «با نقض SLA بسته شد» notif the same day.
// The fix adds the guard stats.slaWarned['closed-breach:' + t.id] !== today
// to both branches. The guard is per-day, so tomorrow (if still breached)
// it notifies again; a ticket never closed directly keeps notifying (no
// 'closed-breach:' key ever set for it).
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v391, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: CB-THEN-RC — closed directly, created 30h ago, NEVER answered
//      (firstResponseAt empty), closedAt 29h after creation -> 'breached'
//      via the late resolve (v3.80 resOk reads closedAt); sweep 1 pushes
//      exactly 1 closed-breach notif (v3.79 branch); then REOPENED manually,
//      RESOLVED (resolvedAt stamped now, past the 24h due) and CLOSED again
//      the same day -> sweep 2 pushes NO second closed-breach notif
//      (THE BUG 1: pre-fix 1 more «با نقض SLA بسته شد» notif)
//   B: CB-THEN-RB — closed directly, created 30h ago, NEVER answered,
//      closedAt 29h after creation -> 'breached' via the late resolve;
//      sweep 1 pushes exactly 1 closed-breach notif (v3.79 branch); then
//      REOPENED manually and RESOLVED (resolvedAt stamped now, past the
//      24h due), left resolved -> sweep 2 pushes NO resolved-breach notif
//      (THE BUG 2: pre-fix 1 «با نقض SLA حل شد» notif)
//   C: CB-OLD-DAY — closed directly, created 30h ago, NEVER answered,
//      closedAt 29h after creation, resolvedAt '' -> 'breached' via the
//      late resolve, with its 'closed-breach:' key pre-set to YESTERDAY
//      (it was closed-breach-notified yesterday) -> sweep 1 pushes exactly
//      1 closed-breach notif (yesterday's key does not guard today)
//   D: RB-FRESH — resolved breached, created 30h ago, NEVER answered,
//      resolvedAt 29h after creation -> 'breached' via the late resolve;
//      sweep 1 pushes exactly 1 resolved-breach notif (regression: the
//      v3.77 resolved-breach branch is intact for never-notified tickets)
//   E: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
// Pre-fix: V392-0 fails (marker counts cite the new marker comments,
// absent pre-fix) + V392-0c fails (markers absent) + V392-6b fails
// (CB-THEN-RC gets a 2nd closed-breach notif and CB-THEN-RB gets a
// resolved-breach notif on sweep 2) = 9/12.
// Post-fix: 12/12. (V392-6's warned total also counts the pilot ticket
// T-1405-0001's first-breach notif — the load-time sweep pushed only its
// resolve-breach, so the direct sweep is the second sweep that pushes its
// first-breach, v367 behavior — so warned is asserted >= 5, not === 5.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.91).
// Writes v392-results.json + v392-console.log
// Usage: EXPECTED_VER=3.91 bash v2/driver/run-one.sh v392 check-v392.js profile-v392
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v392');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.91';
const LOG = OUT + '/v392-console.log';
const JSON_OUT = OUT + '/v392-results.json';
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
  { id: 'T-V392-CB-THEN-RC', code: 'T-V392-CB-THEN-RC', ageH: 30, closedAfterH: 29, status: 'closed' },
  { id: 'T-V392-CB-THEN-RB', code: 'T-V392-CB-THEN-RB', ageH: 30, closedAfterH: 29, status: 'closed' },
  { id: 'T-V392-CB-OLD-DAY', code: 'T-V392-CB-OLD-DAY', ageH: 30, closedAfterH: 29, status: 'closed' },
  { id: 'T-V392-RB-FRESH', code: 'T-V392-RB-FRESH', ageH: 30, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V392-RC-OK', code: 'T-V392-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },

];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V392-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.92-REOPEN-RESOLVED-BREACH-GUARD';
  const marker2 = 'v3.92-REOPEN-CLOSED-BREACH-GUARD-3';
  const markerCount = tpl.split(marker).length - 1;
  const marker2Count = tpl.split(marker2).length - 1;
  const oldMarker389 = tpl.split('v3.89-REOPEN-FIRST-BREACH-GUARD').length - 1;
  const oldMarker391 = tpl.split('v3.91-REOPEN-CLOSED-BREACH-GUARD-2').length - 1;
  const oldMarker388 = tpl.split('v3.88-REOPEN-BREACH-GUARD').length - 1;
  const oldMarker386 = tpl.split('v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD').length - 1;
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
  check('V392-0 built HTML shows ' + EXPECTED_VER + '; v3.91-REOPEN-CLOSED-BREACH-GUARD-2 3x (own branch + cited in both v3.92 marker comments), v3.89-REOPEN-FIRST-BREACH-GUARD once, v3.88-REOPEN-BREACH-GUARD twice (own branch + cited in the v3.89 marker comment), v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD thrice (own branch + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.85-REOPEN-CLOSED-BREACH-GUARD 7x (own branch + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited twice in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment), v3.83-REOPEN-LATE-FIRST-GUARD 5x (own branch + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 9x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment), v3.80-CLOSED-LATE-RESOLVE twice (own branch + cited in the v3.89 marker comment), v3.79-CLOSED-BREACH-NOTIF 9x (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in both v3.92 marker comments), v3.77-RESOLVED-BREACH-NOTIF 7x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.92 resolved marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF twice (own branch + cited in the v3.89 marker comment), v3.62-SLA-BREACH-NOTIF twice (own branch + cited in the v3.88 marker comment)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker391 === 3 && oldMarker389 === 1 && oldMarker388 === 2 && oldMarker386 === 3 && oldMarker385 === 7 && oldMarker383 === 5 && oldMarker382 === 9 && oldMarker380 === 2 && oldMarker379 === 9 && oldMarker377 === 7 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 2 && oldMarker362 === 2, 'old391=' + oldMarker391 + ' old389=' + oldMarker389 + ' old388=' + oldMarker388 + ' old386=' + oldMarker386 + ' old385=' + oldMarker385 + ' old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V392-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // Both markers appear ONCE in the template by design: the resolved marker
  // on the resolved-breach branch inside ticketSweeps (same line carries
  // the resolved-breach key check + the new closed-breach guard), and the
  // closed-resolved marker on the closed-resolved-breach branch (same line
  // carries the closed-resolved-breach key check + the new closed-breach
  // guard). Pre-fix both are 0 — the marker check itself fails pre-fix,
  // as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const mIdx = tpl.indexOf(marker);
  const mLineStart = mIdx >= 0 ? tpl.lastIndexOf('\n', mIdx) : -1;
  const mLineEnd = mIdx >= 0 ? tpl.indexOf('\n', mIdx) : -1;
  const mLine = (mLineStart >= 0 && mLineEnd > mLineStart) ? tpl.slice(mLineStart, mLineEnd) : '';
  const m2Idx = tpl.indexOf(marker2);
  const m2LineStart = m2Idx >= 0 ? tpl.lastIndexOf('\n', m2Idx) : -1;
  const m2LineEnd = m2Idx >= 0 ? tpl.indexOf('\n', m2Idx) : -1;
  const m2Line = (m2LineStart >= 0 && m2LineEnd > m2LineStart) ? tpl.slice(m2LineStart, m2LineEnd) : '';
  check('V392-0c markers v3.92-REOPEN-RESOLVED-BREACH-GUARD + v3.92-REOPEN-CLOSED-BREACH-GUARD-3 once each in template, inside ticketSweeps: the resolved marker line carries the resolved-breach key check stats.slaWarned[\'resolved-breach:\' + t.id] !== today + the new closed-breach guard stats.slaWarned[\'closed-breach:\' + t.id] !== today, and the closed-resolved marker line carries the closed-resolved-breach key check stats.slaWarned[\'closed-resolved-breach:\' + t.id] !== today + the same new closed-breach guard', markerCount === 1 && marker2Count === 1 && mIdx > atSweep && mIdx < atEnd && m2Idx > atSweep && m2Idx < atEnd && mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0 && mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0 && m2Line.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0 && m2Line.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0, 'markerTpl=' + markerCount + ' marker2Tpl=' + marker2Count + ' inSweep=' + (mIdx > atSweep && mIdx < atEnd) + '/' + (m2Idx > atSweep && m2Idx < atEnd) + ' lineHasResolvedGuard=' + (mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0) + ' lineHasClosedGuard=' + (mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0) + ' line2HasClosedResolvedGuard=' + (m2Line.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0) + ' line2HasClosedGuard=' + (m2Line.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V392-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V392-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V392-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the five fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V392 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set CB-OLD-DAY's
  // 'closed-breach:' key to YESTERDAY (it was closed-breach-notified
  // yesterday — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v392 (' + d.id + ')', desc: 'فیکسچر درایور v392', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V392') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V392-CB-THEN-RC','T-V392-CB-THEN-RB','T-V392-CB-OLD-DAY','T-V392-RB-FRESH','T-V392-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['closed-breach:T-V392-CB-OLD-DAY'] = new Date(now - 86400000).toISOString().slice(0, 10); /* CB-OLD-DAY was closed-breach-notified yesterday — the guard must not suppress today */ }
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
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['closed-breach:T-V392-CB-OLD-DAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    out._today = new Date().toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V392-4 fixtures: 5 tickets on the server (resolved/closed, assignee OP1) with the right SLA math — CB-THEN-RC closed directly, NEVER answered (firstResponseAt empty, firstLate false, first due ~-26h, resolve due ~-6h) + closedAt 29h after creation, resolvedAt empty; CB-THEN-RB closed directly, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + closedAt 29h after creation, resolvedAt empty; CB-OLD-DAY closed directly, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + closedAt 29h after creation, resolvedAt empty, its closed-breach: key pre-set to yesterday; RB-FRESH resolved, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + resolvedAt 29h after creation; RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h)', fx['T-V392-CB-THEN-RC'].found === true && fx['T-V392-CB-THEN-RC'].status === 'closed' && fx['T-V392-CB-THEN-RC'].firstLate === false && fx['T-V392-CB-THEN-RC'].firstDueInH <= -25 && fx['T-V392-CB-THEN-RC'].firstDueInH >= -27 && fx['T-V392-CB-THEN-RC'].dueInH <= -5 && fx['T-V392-CB-THEN-RC'].dueInH >= -7 && srvFx['T-V392-CB-THEN-RC'].found === true && srvFx['T-V392-CB-THEN-RC'].status === 'closed' && srvFx['T-V392-CB-THEN-RC'].firstResponseAt === '' && srvFx['T-V392-CB-THEN-RC'].resolvedAt === '' && srvFx['T-V392-CB-THEN-RC'].closedAt !== '' && fx['T-V392-CB-THEN-RB'].found === true && fx['T-V392-CB-THEN-RB'].status === 'closed' && fx['T-V392-CB-THEN-RB'].firstLate === false && fx['T-V392-CB-THEN-RB'].firstDueInH <= -25 && fx['T-V392-CB-THEN-RB'].firstDueInH >= -27 && fx['T-V392-CB-THEN-RB'].dueInH <= -5 && fx['T-V392-CB-THEN-RB'].dueInH >= -7 && srvFx['T-V392-CB-THEN-RB'].found === true && srvFx['T-V392-CB-THEN-RB'].status === 'closed' && srvFx['T-V392-CB-THEN-RB'].firstResponseAt === '' && srvFx['T-V392-CB-THEN-RB'].resolvedAt === '' && srvFx['T-V392-CB-THEN-RB'].closedAt !== '' && fx['T-V392-CB-OLD-DAY'].found === true && fx['T-V392-CB-OLD-DAY'].status === 'closed' && fx['T-V392-CB-OLD-DAY'].firstLate === false && fx['T-V392-CB-OLD-DAY'].firstDueInH <= -25 && fx['T-V392-CB-OLD-DAY'].firstDueInH >= -27 && fx['T-V392-CB-OLD-DAY'].dueInH <= -5 && fx['T-V392-CB-OLD-DAY'].dueInH >= -7 && srvFx['T-V392-CB-OLD-DAY'].found === true && srvFx['T-V392-CB-OLD-DAY'].status === 'closed' && srvFx['T-V392-CB-OLD-DAY'].firstResponseAt === '' && srvFx['T-V392-CB-OLD-DAY'].resolvedAt === '' && srvFx['T-V392-CB-OLD-DAY'].closedAt !== '' && fx._oldDayKey === fx._yesterday && fx['T-V392-RB-FRESH'].found === true && fx['T-V392-RB-FRESH'].status === 'resolved' && fx['T-V392-RB-FRESH'].firstLate === false && fx['T-V392-RB-FRESH'].firstDueInH <= -25 && fx['T-V392-RB-FRESH'].firstDueInH >= -27 && fx['T-V392-RB-FRESH'].dueInH <= -5 && fx['T-V392-RB-FRESH'].dueInH >= -7 && srvFx['T-V392-RB-FRESH'].found === true && srvFx['T-V392-RB-FRESH'].status === 'resolved' && srvFx['T-V392-RB-FRESH'].firstResponseAt === '' && srvFx['T-V392-RB-FRESH'].resolvedAt !== '' && fx['T-V392-RC-OK'].found === true && fx['T-V392-RC-OK'].status === 'closed' && fx['T-V392-RC-OK'].firstLate === false && fx['T-V392-RC-OK'].firstDueInH <= -195 && fx['T-V392-RC-OK'].firstDueInH >= -197 && fx['T-V392-RC-OK'].dueInH <= -175 && fx['T-V392-RC-OK'].dueInH >= -177 && srvFx['T-V392-RC-OK'].found === true && srvFx['T-V392-RC-OK'].resolvedAt !== '' && srvFx['T-V392-RC-OK'].closedAt !== '', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseCbThenRcClosed = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA بسته شد');
  const baseCbThenRcRes = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA حل شد');
  const baseCbThenRbClosed = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA بسته شد');
  const baseCbThenRbRes = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA حل شد');
  const baseCbOldDayClosed = await notifCount('T-V392-CB-OLD-DAY', 'با نقض SLA بسته شد');
  const baseRbFreshRes = await notifCount('T-V392-RB-FRESH', 'با نقض SLA حل شد');
  const baseRcOk = await notifCount('T-V392-RC-OK', 'با نقض SLA بسته شد');
  check('V392-5a baseline: no V392 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseCbThenRcClosed.n === 0 && baseCbThenRcRes.n === 0 && baseCbThenRbClosed.n === 0 && baseCbThenRbRes.n === 0 && baseCbOldDayClosed.n === 0 && baseRbFreshRes.n === 0 && baseRcOk.n === 0, 'cbThenRcClosed=' + baseCbThenRcClosed.n + ' cbThenRcRes=' + baseCbThenRcRes.n + ' cbThenRbClosed=' + baseCbThenRbClosed.n + ' cbThenRbRes=' + baseCbThenRbRes.n + ' cbOldDayClosed=' + baseCbOldDayClosed.n + ' rbFreshRes=' + baseRbFreshRes.n + ' rcOk=' + baseRcOk.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V392-CB-THEN-RC','T-V392-CB-THEN-RB','T-V392-CB-OLD-DAY','T-V392-RB-FRESH','T-V392-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasCbThenRc = breached.indexOf('T-V392-CB-THEN-RC') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V392-5 state: CB-THEN-RC (closed directly 5h past the due, never answered) is breached; CB-THEN-RB (closed directly 5h past the due, never answered) is breached; CB-OLD-DAY (closed directly 5h past the due, never answered) is breached; RB-FRESH (resolved 5h past the due, never answered) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains CB-THEN-RC', st['T-V392-CB-THEN-RC'] === 'breached' && st['T-V392-CB-THEN-RB'] === 'breached' && st['T-V392-CB-OLD-DAY'] === 'breached' && st['T-V392-RB-FRESH'] === 'breached' && st['T-V392-RC-OK'] === 'ok' && st._breachedHasCbThenRc === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterCbThenRcClosed = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA بسته شد');
  const afterCbThenRcRes = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA حل شد');
  const afterCbThenRbClosed = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA بسته شد');
  const afterCbThenRbRes = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA حل شد');
  const afterCbOldDayClosed = await notifCount('T-V392-CB-OLD-DAY', 'با نقض SLA بسته شد');
  const afterRbFreshRes = await notifCount('T-V392-RB-FRESH', 'با نقض SLA حل شد');
  const afterRbFreshClosed = await notifCount('T-V392-RB-FRESH', 'با نقض SLA بسته شد');
  const afterRcOk = await notifCount('T-V392-RC-OK', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V392-6 sweep 1 (regressions): one ticketSweeps() pushes exactly 1 closed-breach notif for CB-THEN-RC (closed directly — v3.79 branch intact, same text) with NO resolved-breach notif for it yet (it is closed), exactly 1 closed-breach notif for CB-THEN-RB (closed directly — v3.79 branch intact), exactly 1 closed-breach notif for CB-OLD-DAY (closed directly, its closed-breach: key is yesterday — the guard does not suppress today), exactly 1 resolved-breach notif for RB-FRESH (resolved — v3.77 branch intact) with NO closed-breach notif for it yet, NO notif for RC-OK (ok in state); warned >= 5 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 5 && afterCbThenRcClosed.n === 1 && afterCbThenRcRes.n === 0 && afterCbThenRbClosed.n === 1 && afterCbThenRbRes.n === 0 && afterCbOldDayClosed.n === 1 && afterRbFreshRes.n === 1 && afterRbFreshClosed.n === 0 && afterRcOk.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' cbThenRcClosed=' + afterCbThenRcClosed.n + ' cbThenRcRes=' + afterCbThenRcRes.n + ' cbThenRbClosed=' + afterCbThenRbClosed.n + ' cbThenRbRes=' + afterCbThenRbRes.n + ' cbOldDayClosed=' + afterCbOldDayClosed.n + ' rbFreshRes=' + afterRbFreshRes.n + ' rbFreshClosed=' + afterRbFreshClosed.n + ' rcOk=' + afterRcOk.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= CB-THEN-RC + CB-THEN-RB reopen manually, resolve, then sweep 2 =================
  // The manual reopen mirrors ticketReopen (setTicketStatus + a reason
  // history entry): setTicketStatus clears resolvedAt/closedAt, status ->
  // open, but the resolve deadline stays past — then resolving stamps
  // resolvedAt now (past the 24h due) and re-enters the resolved-breach
  // branch; closing again right after re-enters the closed-resolved-breach
  // branch; without the guards the closed-breach key from sweep 1 is
  // never consulted in either branch, so CB-THEN-RC gets a second
  // «با نقض SLA بسته شد» notif and CB-THEN-RB gets a «با نقض SLA حل شد»
  // notif the same day for the same historical breach.
  await ev(`(function(){ var t1 = tickets.find(function(x){ return x.id === 'T-V392-CB-THEN-RC'; }); if (t1) { setTicketStatus(t1, 'open'); ticketHist(t1, 'بازگشایی شد — تست v392'); setTicketStatus(t1, 'resolved'); ticketHist(t1, 'حل شد — تست v392'); setTicketStatus(t1, 'closed'); ticketHist(t1, 'بسته شد — تست v392'); } var t2 = tickets.find(function(x){ return x.id === 'T-V392-CB-THEN-RB'; }); if (t2) { setTicketStatus(t2, 'open'); ticketHist(t2, 'بازگشایی شد — تست v392'); setTicketStatus(t2, 'resolved'); ticketHist(t2, 'حل شد — تست v392'); } return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const reopenedRcSrv = await serverRec('tickets', 'T-V392-CB-THEN-RC');
  const reopenedRbSrv = await serverRec('tickets', 'T-V392-CB-THEN-RB');
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2CbThenRcClosed = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA بسته شد');
  const after2CbThenRcRes = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA حل شد');
  const after2CbThenRbClosed = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA بسته شد');
  const after2CbThenRbRes = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA حل شد');
  const after2CbOldDayClosed = await notifCount('T-V392-CB-OLD-DAY', 'با نقض SLA بسته شد');
  const after2RbFreshRes = await notifCount('T-V392-RB-FRESH', 'با نقض SLA حل شد');
  const after2RcOk = await notifCount('T-V392-RC-OK', 'با نقض SLA بسته شد');
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3CbThenRcClosed = await notifCount('T-V392-CB-THEN-RC', 'با نقض SLA بسته شد');
  const after3CbThenRbRes = await notifCount('T-V392-CB-THEN-RB', 'با نقض SLA حل شد');
  const after3CbOldDayClosed = await notifCount('T-V392-CB-OLD-DAY', 'با نقض SLA بسته شد');
  const after3RbFreshRes = await notifCount('T-V392-RB-FRESH', 'با نقض SLA حل شد');
  check('V392-6b THE BUG (reopen sweep): CB-THEN-RC is closed on the server with resolvedAt re-stamped and closedAt re-stamped and firstResponseAt still empty (setTicketStatus reopened it, resolved it and closed it again, the resolve deadline stays past) and CB-THEN-RB is resolved on the server with resolvedAt re-stamped and closedAt empty and firstResponseAt still empty, and a second ticketSweeps() the same day pushes NO second closed-breach notif for CB-THEN-RC (the closed-breach: key from sweep 1 guards the closed-resolved-breach branch the same day — pre-fix it gets 1 more) and NO resolved-breach notif for CB-THEN-RB (the closed-breach: key from sweep 1 guards the resolved-breach branch — pre-fix it gets 1 «با نقض SLA حل شد» notif); CB-THEN-RC still has exactly 1 closed-breach notif and 0 resolved-breach notifs, CB-THEN-RB still has its 1 closed-breach notif from sweep 1 and 0 resolved-breach notifs (no repeat on sweep 2 — the per-day keys suppress them); CB-OLD-DAY (key from yesterday) still has exactly 1 closed-breach notif, RB-FRESH still exactly 1 resolved-breach notif; RC-OK still 0; a third sweep the same day still pushes nothing new (still 1 closed-breach notif for CB-THEN-RC and CB-OLD-DAY, still 0 resolved-breach notifs for CB-THEN-RB, still 1 resolved-breach notif for RB-FRESH — all per-day keys hold)', reopenedRcSrv.found === true && reopenedRcSrv.status === 'closed' && reopenedRcSrv.resolvedAt !== '' && reopenedRcSrv.closedAt !== '' && reopenedRcSrv.firstResponseAt === '' && reopenedRbSrv.found === true && reopenedRbSrv.status === 'resolved' && reopenedRbSrv.resolvedAt !== '' && reopenedRbSrv.closedAt === '' && reopenedRbSrv.firstResponseAt === '' && after2CbThenRcClosed.n === 1 && after2CbThenRcRes.n === 0 && after2CbThenRbClosed.n === 1 && after2CbThenRbRes.n === 0 && after2CbOldDayClosed.n === 1 && after2RbFreshRes.n === 1 && after2RcOk.n === 0 && after3CbThenRcClosed.n === 1 && after3CbThenRbRes.n === 0 && after3CbOldDayClosed.n === 1 && after3RbFreshRes.n === 1, 'reopenedRcSrv=' + JSON.stringify(reopenedRcSrv) + ' reopenedRbSrv=' + JSON.stringify(reopenedRbSrv) + ' sweep2=' + JSON.stringify(sweep2) + ' cbThenRcClosed=' + after2CbThenRcClosed.n + ' cbThenRcRes=' + after2CbThenRcRes.n + ' cbThenRbClosed=' + after2CbThenRbClosed.n + ' cbThenRbRes=' + after2CbThenRbRes.n + ' cbOldDayClosed=' + after2CbOldDayClosed.n + ' rbFreshRes=' + after2RbFreshRes.n + ' rcOk=' + after2RcOk.n + ' sweep3=' + JSON.stringify(sweep3) + ' after3CbThenRcClosed=' + after3CbThenRcClosed.n + ' after3CbThenRbRes=' + after3CbThenRbRes.n + ' after3CbOldDayClosed=' + after3CbOldDayClosed.n + ' after3RbFreshRes=' + after3RbFreshRes.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V392-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
