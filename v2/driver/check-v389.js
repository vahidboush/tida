// check-v389.js — v3.89 drivercheck (marker v3.89-REOPEN-FIRST-BREACH-GUARD):
// ticketSweeps() notified twice for the same historical FIRST-response
// breach: a ticket NEVER answered (firstResponseAt empty; firstOk is
// vacuously true in ticketSlaState) that was resolved/closed AFTER its
// 24h resolve deadline is 'breached' (resOk reads resolvedAt || closedAt,
// v3.80) and got its once-a-day 'resolved-breach:' notif from the v3.77
// branch — or its 'closed-breach:' notif from the v3.79 branch, or its
// 'closed-resolved-breach:' notif from the v3.82 branch — was then reopened
// the same day (setTicketStatus clears resolvedAt/closedAt, status -> open,
// but the first-response deadline stays past) and re-entered the v3.64
// open-status 'first-breach:' branch, which only checked its own
// 'first-breach:' key — never set for a ticket notified while
// resolved/closed — so the operator got a second «مهلت اولین پاسخ را رد
// کرد» notif the same day for the same historical breach (the same class
// of bug as the v3.88, v3.86, v3.85 and v3.83 guards, which guarded the
// breach and late-first branches the same way). The fix adds the same
// three guards to the first-breach branch:
// stats.slaWarned['resolved-breach:' + t.id] !== today &&
// stats.slaWarned['closed-breach:' + t.id] !== today &&
// stats.slaWarned['closed-resolved-breach:' + t.id] !== today. The guard
// is per-day, so tomorrow (if still open and still breached) it notifies
// again; a ticket never resolved/closed keeps notifying (no breach key
// ever set for it). The 'breach:' branch is untouched (the v3.64
// resolve-first deferral is intentional).
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v388, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: RB-REOPENED — resolved breached, created 30h ago, NEVER answered
//      (firstResponseAt empty), resolvedAt 29h after creation (past the
//      24h due) -> 'breached' via the late resolve; sweep 1 (while resolved)
//      pushes exactly 1 resolved-breach notif; then REOPENED manually by the
//      driver (setTicketStatus + reason history) -> sweep 2 pushes NO
//      first-breach notif (THE BUG: pre-fix 1 «مهلت اولین پاسخ را رد کرد»
//      notif; the v3.88 breach branch stays silent too)
//   B: CB-REOPENED — closed directly, created 30h ago, NEVER answered,
//      closedAt 29h after creation, resolvedAt '' -> 'breached' via the
//      late resolve (v3.80 resOk reads closedAt); sweep 1 (while closed)
//      pushes exactly 1 closed-breach notif; then REOPENED manually ->
//      sweep 2 pushes NO first-breach notif (THE BUG, second form)
//   C: CRB-REOPENED — resolved breached and closed the same minute,
//      created 30h ago, NEVER answered, resolvedAt 29h after creation,
//      closedAt 29.5h after creation -> 'breached' via the late resolve;
//      sweep 1 (while closed) pushes exactly 1 closed-resolved-breach
//      notif; then REOPENED manually -> sweep 2 pushes NO first-breach
//      notif (THE BUG, third form)
//   D: RB-OLD-DAY — open (reopened), created 30h ago, NEVER answered,
//      with stats.slaWarned['resolved-breach:' + id] pre-set to YESTERDAY
//      (it was resolved-breach-notified yesterday and reopened since) and
//      stats.slaWarned['breach:' + id] pre-set to TODAY (it already got
//      its resolve-breach notif today, so the else-if chain reaches the
//      first-breach branch on sweep 1) -> sweep 1 pushes exactly 1
//      first-breach notif (yesterday's key does not guard today)
//   E: OPEN-FIRST-BREACH — open, created 5h ago, NEVER answered, resolve
//      due still 19h ahead -> 'breached' via the first-response deadline
//      + exactly 1 first-breach notif on sweep 1, none on sweep 2
//      (regression: the v3.64 first-breach branch is intact for
//      never-notified tickets)
//   F: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
// Pre-fix: V389-0 fails (marker counts cite the new marker comment,
// absent pre-fix) + V389-0c fails (marker absent) + V389-6b fails
// (RB-REOPENED, CB-REOPENED and CRB-REOPENED each get 1 first-breach
// notif on sweep 2) = 9/12. Post-fix: 12/12. (V389-6's warned total also
// counts the pilot ticket T-1405-0001's first-breach notif — the load-time
// sweep pushed only its resolve-breach, so the direct sweep is the second
// sweep that pushes its first-breach, v367 behavior — so warned is
// asserted >= 6, not === 6.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.88).
// Writes v389-results.json + v389-console.log
// Usage: EXPECTED_VER=3.88 bash v2/driver/run-one.sh v389 check-v389.js profile-v389
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v389');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.88';
const LOG = OUT + '/v389-console.log';
const JSON_OUT = OUT + '/v389-results.json';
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
  { id: 'T-V389-RB-REOPENED', code: 'T-V389-RB-REOPENED', ageH: 30, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V389-CB-REOPENED', code: 'T-V389-CB-REOPENED', ageH: 30, closedAfterH: 29, status: 'closed' },
  { id: 'T-V389-CRB-REOPENED', code: 'T-V389-CRB-REOPENED', ageH: 30, resolvedAfterH: 29, closedAfterH: 29.5, status: 'closed' },
  { id: 'T-V389-RB-OLD-DAY', code: 'T-V389-RB-OLD-DAY', ageH: 30, status: 'open' },
  { id: 'T-V389-OPEN-FIRST-BREACH', code: 'T-V389-OPEN-FIRST-BREACH', ageH: 5, status: 'open' },
  { id: 'T-V389-RC-OK', code: 'T-V389-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V389-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.89-REOPEN-FIRST-BREACH-GUARD';
  const markerCount = tpl.split(marker).length - 1;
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
  check('V389-0 built HTML shows ' + EXPECTED_VER + '; v3.88-REOPEN-BREACH-GUARD twice (own branch + cited in the v3.89 marker comment), v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD thrice (own branch + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.85-REOPEN-CLOSED-BREACH-GUARD 4x (own branch + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.83-REOPEN-LATE-FIRST-GUARD 5x (own branch + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 7x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.80-CLOSED-LATE-RESOLVE twice (own branch + cited in the v3.89 marker comment), v3.79-CLOSED-BREACH-NOTIF 6x (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.77-RESOLVED-BREACH-NOTIF 6x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF twice (own branch + cited in the v3.89 marker comment), v3.62-SLA-BREACH-NOTIF twice (own branch + cited in the v3.88 marker comment)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker388 === 2 && oldMarker386 === 3 && oldMarker385 === 4 && oldMarker383 === 5 && oldMarker382 === 7 && oldMarker380 === 2 && oldMarker379 === 6 && oldMarker377 === 6 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 2 && oldMarker362 === 2, 'old388=' + oldMarker388 + ' old386=' + oldMarker386 + ' old385=' + oldMarker385 + ' old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V389-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the first-breach
  // branch inside ticketSweeps, on the same line as the new
  // 'resolved-breach:', 'closed-breach:' and 'closed-resolved-breach:'
  // guards. Pre-fix this is 0 — the marker check itself fails pre-fix,
  // as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const mIdx = tpl.indexOf(marker);
  const mLineStart = mIdx >= 0 ? tpl.lastIndexOf('\n', mIdx) : -1;
  const mLineEnd = mIdx >= 0 ? tpl.indexOf('\n', mIdx) : -1;
  const mLine = (mLineStart >= 0 && mLineEnd > mLineStart) ? tpl.slice(mLineStart, mLineEnd) : '';
  check('V389-0c marker v3.89-REOPEN-FIRST-BREACH-GUARD once in template, on the first-breach branch inside ticketSweeps (same line carries the first-breach key check stats.slaWarned[\'first-breach:\' + t.id] !== today + the new resolved-breach: guard stats.slaWarned[\'resolved-breach:\' + t.id] !== today + the new closed-breach: guard stats.slaWarned[\'closed-breach:\' + t.id] !== today + the new closed-resolved-breach: guard stats.slaWarned[\'closed-resolved-breach:\' + t.id] !== today)', markerCount === 1 && mIdx > atSweep && mIdx < atEnd && mLine.indexOf("'first-breach:' + t.id") >= 0 && mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0 && mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0 && mLine.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0, 'markerTpl=' + markerCount + ' inSweep=' + (mIdx > atSweep && mIdx < atEnd) + ' lineHasFirstBreachKey=' + (mLine.indexOf("'first-breach:' + t.id") >= 0) + ' lineHasResolvedGuard=' + (mLine.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") >= 0) + ' lineHasClosedGuard=' + (mLine.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") >= 0) + ' lineHasClosedResolvedGuard=' + (mLine.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") >= 0));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V389-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V389-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V389-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the six fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V389 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set RB-OLD-DAY's
  // 'resolved-breach:' key to YESTERDAY (it was resolved-breach-notified
  // yesterday and reopened since — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v389 (' + d.id + ')', desc: 'فیکسچر درایور v389', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V389') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V389-RB-REOPENED','T-V389-CB-REOPENED','T-V389-CRB-REOPENED','T-V389-RB-OLD-DAY','T-V389-OPEN-BREACH','T-V389-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['resolved-breach:T-V389-RB-OLD-DAY'] = new Date(now - 86400000).toISOString().slice(0, 10); stats.slaWarned['breach:T-V389-RB-OLD-DAY'] = new Date(now).toISOString().slice(0, 10); /* RB-OLD-DAY already got its resolve-breach notif today, so the else-if chain reaches the first-breach branch on sweep 1 (otherwise the v3.62 breach branch would fire first) */ }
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
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['resolved-breach:T-V389-RB-OLD-DAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    out._today = new Date().toISOString().slice(0, 10);
    out._breachKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['breach:T-V389-RB-OLD-DAY'] || '') : '';
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V389-4 fixtures: 6 tickets on the server (resolved/open/closed, assignee OP1) with the right SLA math — RB-REOPENED resolved, NEVER answered (firstResponseAt empty, firstLate false, first due ~-26h, resolve due ~-6h) + resolvedAt 29h after creation; CB-REOPENED closed directly, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + closedAt 29h after creation, resolvedAt empty; CRB-REOPENED closed via resolved, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + resolvedAt 29h and closedAt 29.5h after creation; RB-OLD-DAY open (reopened), NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h) + its resolved-breach: key pre-set to yesterday and its breach: key pre-set to today; OPEN-FIRST-BREACH open + NEVER answered (firstLate false, first due ~-1h, resolve due ~+19h); RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h)', fx['T-V389-RB-REOPENED'].found === true && fx['T-V389-RB-REOPENED'].status === 'resolved' && fx['T-V389-RB-REOPENED'].firstLate === false && fx['T-V389-RB-REOPENED'].firstDueInH <= -25 && fx['T-V389-RB-REOPENED'].firstDueInH >= -27 && fx['T-V389-RB-REOPENED'].dueInH <= -5 && fx['T-V389-RB-REOPENED'].dueInH >= -7 && srvFx['T-V389-RB-REOPENED'].found === true && srvFx['T-V389-RB-REOPENED'].status === 'resolved' && srvFx['T-V389-RB-REOPENED'].firstResponseAt === '' && srvFx['T-V389-RB-REOPENED'].resolvedAt !== '' && fx['T-V389-CB-REOPENED'].found === true && fx['T-V389-CB-REOPENED'].status === 'closed' && fx['T-V389-CB-REOPENED'].firstLate === false && fx['T-V389-CB-REOPENED'].firstDueInH <= -25 && fx['T-V389-CB-REOPENED'].firstDueInH >= -27 && fx['T-V389-CB-REOPENED'].dueInH <= -5 && fx['T-V389-CB-REOPENED'].dueInH >= -7 && srvFx['T-V389-CB-REOPENED'].found === true && srvFx['T-V389-CB-REOPENED'].status === 'closed' && srvFx['T-V389-CB-REOPENED'].firstResponseAt === '' && srvFx['T-V389-CB-REOPENED'].resolvedAt === '' && srvFx['T-V389-CB-REOPENED'].closedAt !== '' && fx['T-V389-CRB-REOPENED'].found === true && fx['T-V389-CRB-REOPENED'].status === 'closed' && fx['T-V389-CRB-REOPENED'].firstLate === false && fx['T-V389-CRB-REOPENED'].firstDueInH <= -25 && fx['T-V389-CRB-REOPENED'].firstDueInH >= -27 && fx['T-V389-CRB-REOPENED'].dueInH <= -5 && fx['T-V389-CRB-REOPENED'].dueInH >= -7 && srvFx['T-V389-CRB-REOPENED'].found === true && srvFx['T-V389-CRB-REOPENED'].status === 'closed' && srvFx['T-V389-CRB-REOPENED'].firstResponseAt === '' && srvFx['T-V389-CRB-REOPENED'].resolvedAt !== '' && srvFx['T-V389-CRB-REOPENED'].closedAt !== '' && fx['T-V389-RB-OLD-DAY'].found === true && fx['T-V389-RB-OLD-DAY'].status === 'open' && fx['T-V389-RB-OLD-DAY'].firstLate === false && fx['T-V389-RB-OLD-DAY'].firstDueInH <= -25 && fx['T-V389-RB-OLD-DAY'].firstDueInH >= -27 && fx['T-V389-RB-OLD-DAY'].dueInH <= -5 && fx['T-V389-RB-OLD-DAY'].dueInH >= -7 && srvFx['T-V389-RB-OLD-DAY'].found === true && srvFx['T-V389-RB-OLD-DAY'].status === 'open' && srvFx['T-V389-RB-OLD-DAY'].firstResponseAt === '' && fx._oldDayKey === fx._yesterday && fx._breachKey === fx._today && fx['T-V389-OPEN-FIRST-BREACH'].found === true && fx['T-V389-OPEN-FIRST-BREACH'].status === 'open' && fx['T-V389-OPEN-FIRST-BREACH'].firstLate === false && fx['T-V389-OPEN-FIRST-BREACH'].firstDueInH <= 0 && fx['T-V389-OPEN-FIRST-BREACH'].firstDueInH >= -2 && fx['T-V389-OPEN-FIRST-BREACH'].dueInH <= 20 && fx['T-V389-OPEN-FIRST-BREACH'].dueInH >= 18 && srvFx['T-V389-OPEN-FIRST-BREACH'].found === true && srvFx['T-V389-OPEN-FIRST-BREACH'].status === 'open' && srvFx['T-V389-OPEN-FIRST-BREACH'].firstResponseAt === '' && fx['T-V389-RC-OK'].found === true && fx['T-V389-RC-OK'].status === 'closed' && fx['T-V389-RC-OK'].firstLate === false && fx['T-V389-RC-OK'].firstDueInH <= -195 && fx['T-V389-RC-OK'].firstDueInH >= -197 && fx['T-V389-RC-OK'].dueInH <= -175 && fx['T-V389-RC-OK'].dueInH >= -177 && srvFx['T-V389-RC-OK'].found === true && srvFx['T-V389-RC-OK'].resolvedAt !== '' && srvFx['T-V389-RC-OK'].closedAt !== '', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseRbReopenedRes = await notifCount('T-V389-RB-REOPENED', 'با نقض SLA حل شد');
  const baseRbReopenedFirst = await notifCount('T-V389-RB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const baseCbReopenedClosed = await notifCount('T-V389-CB-REOPENED', 'با نقض SLA بسته شد');
  const baseCbReopenedFirst = await notifCount('T-V389-CB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const baseCrbReopenedClosed = await notifCount('T-V389-CRB-REOPENED', 'با نقض SLA بسته شد');
  const baseCrbReopenedFirst = await notifCount('T-V389-CRB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const baseRbOldDayFirst = await notifCount('T-V389-RB-OLD-DAY', 'مهلت اولین پاسخ را رد کرد');
  const baseOpenFirst = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const baseRcOk = await notifCount('T-V389-RC-OK', 'با نقض SLA بسته شد');
  check('V389-5a baseline: no V389 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseRbReopenedRes.n === 0 && baseRbReopenedFirst.n === 0 && baseCbReopenedClosed.n === 0 && baseCbReopenedFirst.n === 0 && baseCrbReopenedClosed.n === 0 && baseCrbReopenedFirst.n === 0 && baseRbOldDayFirst.n === 0 && baseOpenFirst.n === 0 && baseRcOk.n === 0, 'rbReopenedRes=' + baseRbReopenedRes.n + ' rbReopenedFirst=' + baseRbReopenedFirst.n + ' cbReopenedClosed=' + baseCbReopenedClosed.n + ' cbReopenedFirst=' + baseCbReopenedFirst.n + ' crbReopenedClosed=' + baseCrbReopenedClosed.n + ' crbReopenedFirst=' + baseCrbReopenedFirst.n + ' rbOldDayFirst=' + baseRbOldDayFirst.n + ' openFirst=' + baseOpenFirst.n + ' rcOk=' + baseRcOk.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V389-RB-REOPENED','T-V389-CB-REOPENED','T-V389-CRB-REOPENED','T-V389-RB-OLD-DAY','T-V389-OPEN-FIRST-BREACH','T-V389-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasRbReopened = breached.indexOf('T-V389-RB-REOPENED') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V389-5 state: RB-REOPENED (resolved 5h past the due, never answered) is breached; CB-REOPENED (closed directly 5h past the due, never answered) is breached; CRB-REOPENED (closed via resolved 5h past the due, never answered) is breached; RB-OLD-DAY (open, 5h past the due, never answered) is breached; OPEN-FIRST-BREACH (open, first due 1h past, resolve due 19h ahead, never answered) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains RB-REOPENED', st['T-V389-RB-REOPENED'] === 'breached' && st['T-V389-CB-REOPENED'] === 'breached' && st['T-V389-CRB-REOPENED'] === 'breached' && st['T-V389-RB-OLD-DAY'] === 'breached' && st['T-V389-OPEN-FIRST-BREACH'] === 'breached' && st['T-V389-RC-OK'] === 'ok' && st._breachedHasRbReopened === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterRbReopenedRes = await notifCount('T-V389-RB-REOPENED', 'با نقض SLA حل شد');
  const afterRbReopenedFirst = await notifCount('T-V389-RB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const afterRbReopenedBreach = await notifCount('T-V389-RB-REOPENED', 'مهلت حل را رد کرد');
  const afterCbReopenedClosed = await notifCount('T-V389-CB-REOPENED', 'با نقض SLA بسته شد');
  const afterCbReopenedFirst = await notifCount('T-V389-CB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const afterCbReopenedBreach = await notifCount('T-V389-CB-REOPENED', 'مهلت حل را رد کرد');
  const afterCrbReopenedClosed = await notifCount('T-V389-CRB-REOPENED', 'با نقض SLA بسته شد');
  const afterCrbReopenedFirst = await notifCount('T-V389-CRB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const afterCrbReopenedBreach = await notifCount('T-V389-CRB-REOPENED', 'مهلت حل را رد کرد');
  const afterRbOldDayFirst = await notifCount('T-V389-RB-OLD-DAY', 'مهلت اولین پاسخ را رد کرد');
  const afterRbOldDayBreach = await notifCount('T-V389-RB-OLD-DAY', 'مهلت حل را رد کرد');
  const afterOpenFirst = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const afterOpenBreach = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت حل را رد کرد');
  const afterRcOk = await notifCount('T-V389-RC-OK', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V389-6 sweep 1 (regressions): one ticketSweeps() pushes exactly 1 resolved-breach notif («با نقض SLA حل شد») for RB-REOPENED (resolved — v3.77 branch intact) with NO first-breach or breach notif for it yet (it is resolved), exactly 1 closed-breach notif for CB-REOPENED (closed directly — v3.79 branch intact) with NO first-breach or breach notif for it yet, exactly 1 closed-breach notif for CRB-REOPENED (closed via resolved — v3.82 branch intact, same text) with NO first-breach or breach notif for it yet, exactly 1 first-breach notif for RB-OLD-DAY (open, its resolve-breach key is today so the else-if chain reaches the first-breach branch, its resolved-breach: key is yesterday — the guard does not suppress today) with NO breach notif for it (its breach key was pre-set today), exactly 1 first-breach notif for OPEN-FIRST-BREACH (never resolved/closed, resolve due ahead — v3.64 branch intact) with NO breach notif for it yet, NO notif for RC-OK (ok in state); warned >= 6 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 6 && afterRbReopenedRes.n === 1 && afterRbReopenedFirst.n === 0 && afterRbReopenedBreach.n === 0 && afterCbReopenedClosed.n === 1 && afterCbReopenedFirst.n === 0 && afterCbReopenedBreach.n === 0 && afterCrbReopenedClosed.n === 1 && afterCrbReopenedFirst.n === 0 && afterCrbReopenedBreach.n === 0 && afterRbOldDayFirst.n === 1 && afterRbOldDayBreach.n === 0 && afterOpenFirst.n === 1 && afterOpenBreach.n === 0 && afterRcOk.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' rbReopenedRes=' + afterRbReopenedRes.n + ' rbReopenedFirst=' + afterRbReopenedFirst.n + ' rbReopenedBreach=' + afterRbReopenedBreach.n + ' cbReopenedClosed=' + afterCbReopenedClosed.n + ' cbReopenedFirst=' + afterCbReopenedFirst.n + ' cbReopenedBreach=' + afterCbReopenedBreach.n + ' crbReopenedClosed=' + afterCrbReopenedClosed.n + ' crbReopenedFirst=' + afterCrbReopenedFirst.n + ' crbReopenedBreach=' + afterCrbReopenedBreach.n + ' rbOldDayFirst=' + afterRbOldDayFirst.n + ' rbOldDayBreach=' + afterRbOldDayBreach.n + ' openFirst=' + afterOpenFirst.n + ' openBreach=' + afterOpenBreach.n + ' rcOk=' + afterRcOk.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= RB-REOPENED + CB-REOPENED + CRB-REOPENED reopen manually, then sweep 2 =================
  // The manual reopen mirrors ticketReopen (setTicketStatus + a reason
  // history entry): setTicketStatus clears resolvedAt/closedAt, status ->
  // open, but the first-response deadline stays past — so without the guard
  // the first-breach branch fires again for the same historical breach
  // (the v3.88-guarded breach branch stays silent on sweep 2).
  await ev(`(function(){ ['T-V389-RB-REOPENED','T-V389-CB-REOPENED','T-V389-CRB-REOPENED'].forEach(function(id){ var t = tickets.find(function(x){ return x.id === id; }); if (t) { setTicketStatus(t, 'open'); ticketHist(t, 'بازگشایی شد — تست v389'); } }); return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const reopenedRbSrv = await serverRec('tickets', 'T-V389-RB-REOPENED');
  const reopenedCbSrv = await serverRec('tickets', 'T-V389-CB-REOPENED');
  const reopenedCrbSrv = await serverRec('tickets', 'T-V389-CRB-REOPENED');
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2RbReopenedRes = await notifCount('T-V389-RB-REOPENED', 'با نقض SLA حل شد');
  const after2RbReopenedBreach = await notifCount('T-V389-RB-REOPENED', 'مهلت حل را رد کرد');
  const after2RbReopenedClosed = await notifCount('T-V389-RB-REOPENED', 'با نقض SLA بسته شد');
  const after2RbReopenedFirst = await notifCount('T-V389-RB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after2CbReopenedClosed = await notifCount('T-V389-CB-REOPENED', 'با نقض SLA بسته شد');
  const after2CbReopenedBreach = await notifCount('T-V389-CB-REOPENED', 'مهلت حل را رد کرد');
  const after2CbReopenedFirst = await notifCount('T-V389-CB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after2CrbReopenedClosed = await notifCount('T-V389-CRB-REOPENED', 'با نقض SLA بسته شد');
  const after2CrbReopenedBreach = await notifCount('T-V389-CRB-REOPENED', 'مهلت حل را رد کرد');
  const after2CrbReopenedFirst = await notifCount('T-V389-CRB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after2RbOldDayFirst = await notifCount('T-V389-RB-OLD-DAY', 'مهلت اولین پاسخ را رد کرد');
  const after2RbOldDayBreach = await notifCount('T-V389-RB-OLD-DAY', 'مهلت حل را رد کرد');
  const after2OpenFirst = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const after2OpenBreach = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت حل را رد کرد');
  const after2RcOk = await notifCount('T-V389-RC-OK', 'با نقض SLA بسته شد');
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3RbReopenedFirst = await notifCount('T-V389-RB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after3CbReopenedFirst = await notifCount('T-V389-CB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after3CrbReopenedFirst = await notifCount('T-V389-CRB-REOPENED', 'مهلت اولین پاسخ را رد کرد');
  const after3RbOldDayFirst = await notifCount('T-V389-RB-OLD-DAY', 'مهلت اولین پاسخ را رد کرد');
  const after3OpenFirst = await notifCount('T-V389-OPEN-FIRST-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const after3RbReopenedBreach = await notifCount('T-V389-RB-REOPENED', 'مهلت حل را رد کرد');
  const after3CbReopenedBreach = await notifCount('T-V389-CB-REOPENED', 'مهلت حل را رد کرد');
  const after3CrbReopenedBreach = await notifCount('T-V389-CRB-REOPENED', 'مهلت حل را رد کرد');
  check('V389-6b THE BUG (reopen sweep): RB-REOPENED, CB-REOPENED and CRB-REOPENED are open on the server with resolvedAt/closedAt cleared and firstResponseAt still empty (setTicketStatus reopened them, the first-response deadline stays past) and a second ticketSweeps() the same day pushes NO first-breach notif for any of them (the resolved-breach: / closed-breach: / closed-resolved-breach: key from sweep 1 guards the same day — pre-fix each gets 1) and NO breach, resolved-breach or closed-breach notif for any of them (all three never answered and are open; the v3.88 breach guard holds); RB-REOPENED still has exactly 1 resolved-breach notif, CB-REOPENED still exactly 1 closed-breach notif and CRB-REOPENED still exactly 1 closed-breach notif (no repeat on sweep 2 — the per-day keys suppress them); RB-OLD-DAY (key from yesterday) still has exactly 1 first-breach notif and still 0 breach notifs; OPEN-FIRST-BREACH still exactly 1 first-breach notif and still 0 breach notifs; RC-OK still 0; a third sweep the same day still pushes nothing new (still no first-breach or breach notif for RB-REOPENED, CB-REOPENED or CRB-REOPENED, still 1 first-breach notif for RB-OLD-DAY and OPEN-FIRST-BREACH — all per-day keys hold)', reopenedRbSrv.found === true && reopenedRbSrv.status === 'open' && reopenedRbSrv.resolvedAt === '' && reopenedRbSrv.closedAt === '' && reopenedRbSrv.firstResponseAt === '' && reopenedCbSrv.found === true && reopenedCbSrv.status === 'open' && reopenedCbSrv.resolvedAt === '' && reopenedCbSrv.closedAt === '' && reopenedCbSrv.firstResponseAt === '' && reopenedCrbSrv.found === true && reopenedCrbSrv.status === 'open' && reopenedCrbSrv.resolvedAt === '' && reopenedCrbSrv.closedAt === '' && reopenedCrbSrv.firstResponseAt === '' && after2RbReopenedRes.n === 1 && after2RbReopenedBreach.n === 0 && after2RbReopenedClosed.n === 0 && after2RbReopenedFirst.n === 0 && after2CbReopenedClosed.n === 1 && after2CbReopenedBreach.n === 0 && after2CbReopenedFirst.n === 0 && after2CrbReopenedClosed.n === 1 && after2CrbReopenedBreach.n === 0 && after2CrbReopenedFirst.n === 0 && after2RbOldDayFirst.n === 1 && after2RbOldDayBreach.n === 0 && after2OpenFirst.n === 1 && after2OpenBreach.n === 0 && after2RcOk.n === 0 && after3RbReopenedFirst.n === 0 && after3CbReopenedFirst.n === 0 && after3CrbReopenedFirst.n === 0 && after3RbOldDayFirst.n === 1 && after3OpenFirst.n === 1 && after3RbReopenedBreach.n === 0 && after3CbReopenedBreach.n === 0 && after3CrbReopenedBreach.n === 0, 'reopenedRbSrv=' + JSON.stringify(reopenedRbSrv) + ' reopenedCbSrv=' + JSON.stringify(reopenedCbSrv) + ' reopenedCrbSrv=' + JSON.stringify(reopenedCrbSrv) + ' sweep2=' + JSON.stringify(sweep2) + ' rbReopenedRes=' + after2RbReopenedRes.n + ' rbReopenedBreach=' + after2RbReopenedBreach.n + ' rbReopenedClosed=' + after2RbReopenedClosed.n + ' rbReopenedFirst=' + after2RbReopenedFirst.n + ' cbReopenedClosed=' + after2CbReopenedClosed.n + ' cbReopenedBreach=' + after2CbReopenedBreach.n + ' cbReopenedFirst=' + after2CbReopenedFirst.n + ' crbReopenedClosed=' + after2CrbReopenedClosed.n + ' crbReopenedBreach=' + after2CrbReopenedBreach.n + ' crbReopenedFirst=' + after2CrbReopenedFirst.n + ' rbOldDayFirst=' + after2RbOldDayFirst.n + ' rbOldDayBreach=' + after2RbOldDayBreach.n + ' openFirst=' + after2OpenFirst.n + ' openBreach=' + after2OpenBreach.n + ' rcOk=' + after2RcOk.n + ' sweep3=' + JSON.stringify(sweep3) + ' after3RbReopenedFirst=' + after3RbReopenedFirst.n + ' after3CbReopenedFirst=' + after3CbReopenedFirst.n + ' after3CrbReopenedFirst=' + after3CrbReopenedFirst.n + ' after3RbOldDayFirst=' + after3RbOldDayFirst.n + ' after3OpenFirst=' + after3OpenFirst.n + ' after3RbReopenedBreach=' + after3RbReopenedBreach.n + ' after3CbReopenedBreach=' + after3CbReopenedBreach.n + ' after3CrbReopenedBreach=' + after3CrbReopenedBreach.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V389-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
