// check-v382.js — v3.82 drivercheck (marker v3.82-CLOSED-RESOLVED-BREACH-NOTIF):
// ticketSweeps() never notified for a ticket resolved BREACHED and then closed
// before any sweep ran while it was 'resolved' — the v3.77 resolved-breach
// branch only sees status 'resolved' and the v3.79 closed-breach branch
// excludes tickets with resolvedAt, so the operator's «chance while
// resolved» only exists if a 60s sweep tick, a load or a visibility sweep
// happened in between; a ticket resolved and closed within the same minute,
// or resolved in a tab that was then closed, went silently into the
// «نقض SLA» queue with no notif and no unread-badge bump. The fix adds a
// sweep branch for closed tickets WITH resolvedAt whose SLA state is
// breached: a once-a-day «با نقض SLA بسته شد» notif on a distinct
// 'closed-resolved-breach:' key, guarded by the 'resolved-breach:' key (a
// ticket already notified while resolved never notifies twice the same day)
// and by ticketAutoClosed() (an auto-closed ticket stays silent — the
// auto-close branch stamps 'خودکار بسته شد' in history right after
// closedAt, so a history entry with that text at or after closedAt marks
// THIS closure as an auto-close). Auto-close, SLA display and the avg-solve
// metric are untouched.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v380, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: closed, created 30h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 29h after creation (5h past the 24h resolve due),
//      closedAt 29.5h after creation, history [] (manual close, no sweep
//      ran while it was resolved) -> state 'breached' + exactly 1
//      closed-resolved-breach notif on sweep 1, none on sweep 2
//      (THE BUG: pre-fix 0 notifs)
//   B: resolved, created 30h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 29h after creation (past the 24h due) -> 'breached' +
//      exactly 1 resolved-breach notif on sweep 1; then closed MANUALLY by
//      the driver (setTicketStatus + reason history, no auto-close entry)
//      -> sweep 2 pushes NO closed-resolved-breach notif (the
//      'resolved-breach:' key from sweep 1 guards the same day)
//   C: closed, created 200h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 10h after creation (on time) + closedAt 100h after
//      creation (long past the due) -> 'ok', NO notif (control: the fix
//      must use resolvedAt first for resolved->closed tickets)
//   D: resolved, created 200h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 10h after creation (190h ago, past the 4-day auto-close)
//      -> auto-closed by sweep 1, NO resolved-breach notif and NO
//      closed-resolved-breach notif on sweep 1 or sweep 2 (auto-close wins,
//      and the ticketAutoClosed guard keeps the now-closed ticket silent)
//   E: closed, created 30h ago, firstResponseAt 6h after creation (2h LATE),
//      closedAt 29h after creation, resolvedAt '' -> 'breached' + exactly 1
//      closed-breach notif (regression: the v3.79 branch is intact)
//   F: resolved, created 30h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 29h after creation (past the 24h due) -> 'breached' +
//      exactly 1 resolved-breach notif, NO closed-resolved-breach notif
//      (regression: the v3.77 branch is intact)
//   G: open, created 10h ago, firstResponseAt 6h after creation (2h LATE) ->
//      'breached' + exactly 1 late-first notif, NO closed-resolved-breach
//      notif (regression: the v3.76 late-first branch is intact)
// Pre-fix: V382-0c fails (marker absent) + V382-6 fails (RC-MISSED gets 0
// closed-resolved-breach notifs) + V382-6b fails (its closed-resolved-breach=1
// assertion) = 9/12 (V382-0c passes pre-fix only if the template edit lands
// before the build — it does not: the marker is the fix itself). Post-fix:
// 12/12. (V382-6's warned total also counts the resolved-breach notifs +
// the v3.79 closed-breach notif for CL-FIRST-LATE + the open late-first
// notif + the pilot ticket T-1405-0001's first-breach notif — the load-time
// sweep pushed only its resolve-breach, so the direct sweep is the second
// sweep that pushes its first-breach, v367 behavior — so warned is asserted
// >= 5, not === 6.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.81).
// Writes v382-results.json + v382-console.log
// Usage: EXPECTED_VER=3.81 bash v2/driver/run-one.sh v382 check-v382.js profile-v382
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v382');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.81';
const LOG = OUT + '/v382-console.log';
const JSON_OUT = OUT + '/v382-results.json';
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
  { id: 'T-V382-RC-MISSED', code: 'T-V382-RC-MISSED', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, closedAfterH: 29.5, status: 'closed' },
  { id: 'T-V382-RC-NOTIFIED', code: 'T-V382-RC-NOTIFIED', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V382-RC-OK', code: 'T-V382-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },
  { id: 'T-V382-RC-AUTO', code: 'T-V382-RC-AUTO', ageH: 200, firstAfterH: 6, resolvedAfterH: 10, status: 'resolved' },
  { id: 'T-V382-CL-FIRST-LATE', code: 'T-V382-CL-FIRST-LATE', ageH: 30, firstAfterH: 6, closedAfterH: 29, status: 'closed' },
  { id: 'T-V382-RES-LATE', code: 'T-V382-RES-LATE', ageH: 30, firstAfterH: 2, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V382-OPEN-LATE', code: 'T-V382-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V382-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.82-CLOSED-RESOLVED-BREACH-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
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
  check('V382-0 built HTML shows ' + EXPECTED_VER + '; v3.80-CLOSED-LATE-RESOLVE once, v3.79-CLOSED-BREACH-NOTIF twice (own branch + cited in the v3.82 marker comment), v3.77-RESOLVED-BREACH-NOTIF twice (own branch + cited in the v3.82 marker comment), v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker380 === 1 && oldMarker379 === 2 && oldMarker377 === 2 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V382-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears TWICE in the template by design: once on the new sweep
  // branch inside ticketSweeps, once on the ticketAutoClosed() helper above it
  // (the guard the branch reads). Pre-fix this is 0 — the marker check itself
  // fails pre-fix, as expected.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  const atHelper = tpl.indexOf('function ticketAutoClosed(');
  const mBranch = atSweep >= 0 ? tpl.indexOf(marker, atSweep) : -1;
  const mHelper = atHelper >= 0 ? tpl.lastIndexOf(marker, atHelper) : -1;
  const uBranch = atSweep >= 0 ? tpl.indexOf("'closed-resolved-breach:' + t.id", atSweep) : -1;
  check('V382-0c marker v3.82-CLOSED-RESOLVED-BREACH-NOTIF twice in template: once on the new sweep branch inside ticketSweeps (closed + resolvedAt + breached + resolved-breach key guard + closed-resolved-breach key + !ticketAutoClosed) and once on the ticketAutoClosed() helper comment just above it', markerCount === 2 && atHelper > 0 && atSweep > atHelper && atEnd > atSweep && mBranch > atSweep && mBranch < atEnd && mHelper > 0 && mHelper < atHelper && (atHelper - mHelper) < 1500 && uBranch > atSweep && uBranch < atEnd, 'markerTpl=' + markerCount + ' branchInSweep=' + (mBranch > atSweep && mBranch < atEnd) + ' helperMarker=' + (mHelper > 0 && mHelper < atHelper && (atHelper - mHelper) < 1500) + ' keyInSweep=' + (uBranch > atSweep && uBranch < atEnd));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V382-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V382-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V382-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the seven fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V382 notifs + slaWarned
  // keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v382 (' + d.id + ')', desc: 'فیکسچر درایور v382', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V382') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V382-RC-MISSED','T-V382-RC-NOTIFIED','T-V382-RC-OK','T-V382-RC-AUTO','T-V382-CL-FIRST-LATE','T-V382-RES-LATE','T-V382-OPEN-LATE'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); }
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
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V382-4 fixtures: 7 tickets on the server (closed/resolved/open, assignee OP1) with the right SLA math — RC-MISSED closed, answered on time (firstLate false, first due ~-26h, resolve due ~-6h) + resolvedAt 29h after creation + closedAt 29.5h after creation (5h past the 24h due); RC-NOTIFIED resolved, answered on time, resolvedAt 29h after creation (past the due, first due ~-26h, resolve due ~-6h); RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h); RC-AUTO resolved 190h ago (past the 4-day auto-close, firstLate true); CL-FIRST-LATE closed, answered 2h late (firstLate true, first due ~-26h, resolve due ~-6h); RES-LATE resolved, answered on time, resolvedAt 29h after creation (past the due, first due ~-26h, resolve due ~-6h); OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h)', fx['T-V382-RC-MISSED'].found === true && fx['T-V382-RC-MISSED'].status === 'closed' && fx['T-V382-RC-MISSED'].firstLate === false && fx['T-V382-RC-MISSED'].firstDueInH <= -25 && fx['T-V382-RC-MISSED'].firstDueInH >= -27 && fx['T-V382-RC-MISSED'].dueInH <= -5 && fx['T-V382-RC-MISSED'].dueInH >= -7 && srvFx['T-V382-RC-MISSED'].found === true && srvFx['T-V382-RC-MISSED'].status === 'closed' && srvFx['T-V382-RC-MISSED'].resolvedAt !== '' && srvFx['T-V382-RC-MISSED'].closedAt !== '' && fx['T-V382-RC-NOTIFIED'].found === true && fx['T-V382-RC-NOTIFIED'].status === 'resolved' && fx['T-V382-RC-NOTIFIED'].firstLate === false && fx['T-V382-RC-NOTIFIED'].firstDueInH <= -25 && fx['T-V382-RC-NOTIFIED'].firstDueInH >= -27 && fx['T-V382-RC-NOTIFIED'].dueInH <= -5 && fx['T-V382-RC-NOTIFIED'].dueInH >= -7 && srvFx['T-V382-RC-NOTIFIED'].found === true && srvFx['T-V382-RC-NOTIFIED'].status === 'resolved' && srvFx['T-V382-RC-NOTIFIED'].resolvedAt !== '' && srvFx['T-V382-RC-NOTIFIED'].closedAt === '' && fx['T-V382-RC-OK'].found === true && fx['T-V382-RC-OK'].status === 'closed' && fx['T-V382-RC-OK'].firstLate === false && fx['T-V382-RC-OK'].firstDueInH <= -195 && fx['T-V382-RC-OK'].firstDueInH >= -197 && fx['T-V382-RC-OK'].dueInH <= -175 && fx['T-V382-RC-OK'].dueInH >= -177 && srvFx['T-V382-RC-OK'].found === true && srvFx['T-V382-RC-OK'].resolvedAt !== '' && srvFx['T-V382-RC-OK'].closedAt !== '' && fx['T-V382-RC-AUTO'].found === true && fx['T-V382-RC-AUTO'].status === 'resolved' && fx['T-V382-RC-AUTO'].firstLate === true && fx['T-V382-RC-AUTO'].firstDueInH <= -195 && fx['T-V382-RC-AUTO'].firstDueInH >= -197 && fx['T-V382-RC-AUTO'].dueInH <= -175 && fx['T-V382-RC-AUTO'].dueInH >= -177 && srvFx['T-V382-RC-AUTO'].found === true && srvFx['T-V382-RC-AUTO'].status === 'resolved' && fx['T-V382-CL-FIRST-LATE'].found === true && fx['T-V382-CL-FIRST-LATE'].status === 'closed' && fx['T-V382-CL-FIRST-LATE'].firstLate === true && fx['T-V382-CL-FIRST-LATE'].firstDueInH <= -25 && fx['T-V382-CL-FIRST-LATE'].firstDueInH >= -27 && fx['T-V382-CL-FIRST-LATE'].dueInH <= -5 && fx['T-V382-CL-FIRST-LATE'].dueInH >= -7 && srvFx['T-V382-CL-FIRST-LATE'].found === true && srvFx['T-V382-CL-FIRST-LATE'].resolvedAt === '' && srvFx['T-V382-CL-FIRST-LATE'].closedAt !== '' && fx['T-V382-RES-LATE'].found === true && fx['T-V382-RES-LATE'].status === 'resolved' && fx['T-V382-RES-LATE'].firstLate === false && fx['T-V382-RES-LATE'].firstDueInH <= -25 && fx['T-V382-RES-LATE'].firstDueInH >= -27 && fx['T-V382-RES-LATE'].dueInH <= -5 && fx['T-V382-RES-LATE'].dueInH >= -7 && srvFx['T-V382-RES-LATE'].found === true && srvFx['T-V382-RES-LATE'].status === 'resolved' && srvFx['T-V382-RES-LATE'].resolvedAt !== '' && fx['T-V382-OPEN-LATE'].found === true && fx['T-V382-OPEN-LATE'].status === 'open' && fx['T-V382-OPEN-LATE'].firstLate === true && fx['T-V382-OPEN-LATE'].firstDueInH <= -5 && fx['T-V382-OPEN-LATE'].firstDueInH >= -7 && fx['T-V382-OPEN-LATE'].dueInH >= 13 && fx['T-V382-OPEN-LATE'].dueInH <= 15 && srvFx['T-V382-OPEN-LATE'].found === true && srvFx['T-V382-OPEN-LATE'].status === 'open', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseRcMissed = await notifCount('T-V382-RC-MISSED', 'با نقض SLA بسته شد');
  const baseRcNotified = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA حل شد');
  const baseRcNotifiedCl = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA بسته شد');
  const baseRcOk = await notifCount('T-V382-RC-OK', 'با نقض SLA بسته شد');
  const baseRcAuto = await notifCount('T-V382-RC-AUTO', 'با نقض SLA بسته شد');
  const baseClFirstLate = await notifCount('T-V382-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const baseResLate = await notifCount('T-V382-RES-LATE', 'با نقض SLA حل شد');
  const baseOpenLate = await notifCount('T-V382-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V382-5a baseline: no V382 notif yet for any fixture (load-time sweep ran before the fixtures existed)', baseRcMissed.n === 0 && baseRcNotified.n === 0 && baseRcNotifiedCl.n === 0 && baseRcOk.n === 0 && baseRcAuto.n === 0 && baseClFirstLate.n === 0 && baseResLate.n === 0 && baseOpenLate.n === 0, 'rcMissed=' + baseRcMissed.n + ' rcNotified=' + baseRcNotified.n + ' rcNotifiedCl=' + baseRcNotifiedCl.n + ' rcOk=' + baseRcOk.n + ' rcAuto=' + baseRcAuto.n + ' clFirstLate=' + baseClFirstLate.n + ' resLate=' + baseResLate.n + ' openLate=' + baseOpenLate.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V382-RC-MISSED','T-V382-RC-NOTIFIED','T-V382-RC-OK','T-V382-RC-AUTO','T-V382-CL-FIRST-LATE','T-V382-RES-LATE','T-V382-OPEN-LATE'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasRcMissed = breached.indexOf('T-V382-RC-MISSED') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V382-5 state (THE BUG + regressions): RC-MISSED (closed via resolved, answered on time, resolved 5h past its 24h resolve due) is breached — the fix reads resolvedAt first for resolved->closed tickets; RC-NOTIFIED (resolved 5h past the due, answered on time) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; RC-AUTO (resolved, answered late) is breached before the sweep auto-closes it; CL-FIRST-LATE (closed directly, answered late) is breached (v3.79 intact); RES-LATE (resolved 5h past the due, answered on time) is breached; OPEN-LATE (open, answered late) is breached; the breached set (what the «نقض SLA» queue + counts read) contains RC-MISSED', st['T-V382-RC-MISSED'] === 'breached' && st['T-V382-RC-NOTIFIED'] === 'breached' && st['T-V382-RC-OK'] === 'ok' && st['T-V382-RC-AUTO'] === 'breached' && st['T-V382-CL-FIRST-LATE'] === 'breached' && st['T-V382-RES-LATE'] === 'breached' && st['T-V382-OPEN-LATE'] === 'breached' && st._breachedHasRcMissed === true, 'states=' + JSON.stringify(st));

  // ================= THE BUG (one direct sweep) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterRcMissed = await notifCount('T-V382-RC-MISSED', 'با نقض SLA بسته شد');
  const afterRcNotified = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA حل شد');
  const afterRcNotifiedCl = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA بسته شد');
  const afterRcOk = await notifCount('T-V382-RC-OK', 'با نقض SLA بسته شد');
  const afterRcAutoRes = await notifCount('T-V382-RC-AUTO', 'با نقض SLA حل شد');
  const afterRcAutoCl = await notifCount('T-V382-RC-AUTO', 'با نقض SLA بسته شد');
  const afterClFirstLate = await notifCount('T-V382-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const afterResLate = await notifCount('T-V382-RES-LATE', 'با نقض SLA حل شد');
  const afterResLateCl = await notifCount('T-V382-RES-LATE', 'با نقض SLA بسته شد');
  const afterOpenLateFirst = await notifCount('T-V382-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterOpenLateCl = await notifCount('T-V382-OPEN-LATE', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const rcAutoStatus = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V382-RC-AUTO'; }); return JSON.stringify({status: t ? t.status : '?'}); })()`);
  // Pre-fix: RC-MISSED is 'breached' in state, but no sweep branch covers a
  // closed ticket WITH resolvedAt — 0 closed-resolved-breach notifs, and the
  // operator is never told. Post-fix: exactly 1. RC-NOTIFIED gets exactly 1
  // resolved-breach notif (v3.77 intact) and no closed-resolved-breach notif
  // while still resolved; CL-FIRST-LATE still gets exactly 1 closed-breach
  // notif (v3.79 intact); RC-AUTO is auto-closed with no notif of either kind.
  check('V382-6 THE BUG (sweep): one ticketSweeps() pushes exactly 1 closed-resolved-breach notif («با نقض SLA بسته شد») for RC-MISSED (resolved breached, then closed before any sweep ran while resolved) and exactly 1 resolved-breach notif («با نقض SLA حل شد») for RC-NOTIFIED (still resolved — v3.77 branch intact) with NO closed-resolved-breach notif for it yet, and NO closed-resolved-breach notif for RC-OK (ok in state) / RC-AUTO (auto-closed instead: closed>=1, status now closed, no closed-resolved-breach and no resolved-breach notif — the ticketAutoClosed guard) / RES-LATE (resolved tickets never get the closed-resolved-breach notif — RES-LATE gets exactly 1 resolved-breach notif instead) / OPEN-LATE (open tickets never get it — OPEN-LATE gets exactly 1 late-first notif instead) / CL-FIRST-LATE (closed directly, answered late — gets exactly 1 closed-breach notif, v3.79 branch intact, not the new branch); warned >= 5 (it also counts the resolved-breach notifs + the v3.79 closed-breach notif for CL-FIRST-LATE + the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.closed >= 1 && sweep.warned >= 5 && rcAutoStatus.status === 'closed' && afterRcMissed.n === 1 && afterRcNotified.n === 1 && afterRcNotifiedCl.n === 0 && afterRcOk.n === 0 && afterRcAutoRes.n === 0 && afterRcAutoCl.n === 0 && afterClFirstLate.n === 1 && afterResLate.n === 1 && afterResLateCl.n === 0 && afterOpenLateFirst.n === 1 && afterOpenLateCl.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' rcAutoStatus=' + rcAutoStatus.status + ' rcMissed=' + afterRcMissed.n + ' rcNotified=' + afterRcNotified.n + ' rcNotifiedCl=' + afterRcNotifiedCl.n + ' rcOk=' + afterRcOk.n + ' rcAutoRes=' + afterRcAutoRes.n + ' rcAutoCl=' + afterRcAutoCl.n + ' clFirstLate=' + afterClFirstLate.n + ' resLate=' + afterResLate.n + ' resLateCl=' + afterResLateCl.n + ' openLateFirst=' + afterOpenLateFirst.n + ' openLateCl=' + afterOpenLateCl.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= RC-NOTIFIED closes manually, then a second sweep =================
  // The manual close mirrors ticketCloseWithReason (setTicketStatus + a reason
  // history entry, no auto-close entry): the only guard that must suppress
  // the new branch for this ticket on sweep 2 is the 'resolved-breach:' key
  // from sweep 1 — proving the guard is the key, not the auto-close check.
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V382-RC-NOTIFIED'; }); if (t) { setTicketStatus(t, 'closed'); ticketHist(t, 'بسته شد — دلیل: تست v382'); } return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2RcMissed = await notifCount('T-V382-RC-MISSED', 'با نقض SLA بسته شد');
  const after2RcNotified = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA حل شد');
  const after2RcNotifiedCl = await notifCount('T-V382-RC-NOTIFIED', 'با نقض SLA بسته شد');
  const after2RcOk = await notifCount('T-V382-RC-OK', 'با نقض SLA بسته شد');
  const after2RcAutoCl = await notifCount('T-V382-RC-AUTO', 'با نقض SLA بسته شد');
  const after2ClFirstLate = await notifCount('T-V382-CL-FIRST-LATE', 'با نقض SLA بسته شد');
  const after2ResLate = await notifCount('T-V382-RES-LATE', 'با نقض SLA حل شد');
  const after2OpenLateFirst = await notifCount('T-V382-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V382-6b once-a-day + guards: a second ticketSweeps() the same day pushes NO further closed-resolved-breach notif for RC-MISSED (the per-day closed-resolved-breach: key suppresses the repeat), NO closed-resolved-breach notif for RC-NOTIFIED (manually closed after sweep 1 — already notified as resolved-breach the same day, the resolved-breach: key guards it), NO closed-resolved-breach notif for RC-AUTO (auto-closed on sweep 1 — the ticketAutoClosed guard keeps it silent on the second sweep too), NO further closed-breach notif for CL-FIRST-LATE / RC-OK, NO further resolved-breach notif for RES-LATE and NO further late-first notif for OPEN-LATE', after2RcMissed.n === 1 && after2RcNotified.n === 1 && after2RcNotifiedCl.n === 0 && after2RcOk.n === 0 && after2RcAutoCl.n === 0 && after2ClFirstLate.n === 1 && after2ResLate.n === 1 && after2OpenLateFirst.n === 1, 'sweep2=' + JSON.stringify(sweep2) + ' rcMissed=' + after2RcMissed.n + ' rcNotified=' + after2RcNotified.n + ' rcNotifiedCl=' + after2RcNotifiedCl.n + ' rcOk=' + after2RcOk.n + ' rcAutoCl=' + after2RcAutoCl.n + ' clFirstLate=' + after2ClFirstLate.n + ' resLate=' + after2ResLate.n + ' openLateFirst=' + after2OpenLateFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V382-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
