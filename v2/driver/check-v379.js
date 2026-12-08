// check-v379.js — v3.79 drivercheck (marker v3.79-CLOSED-BREACH-NOTIF):
// ticketSlaState() calls a CLOSED ticket whose first response was late
// 'breached' — but ticketSweeps() never notified for it when the ticket
// was closed DIRECTLY from an open status (row action
// ticketCloseWithReason, bulk close, bulk apply, merge):
// setTicketStatus(t,'closed') stamps only closedAt, never resolvedAt, so
// the ticket never passes through 'resolved' and the v3.77 branch never
// sees it; the breach sat silently in the «نقض SLA» queue until the
// ticket was forgotten. The fix adds a new branch AFTER the
// resolved-breach branch (and BEFORE the open-status branch) with a
// distinct 'closed-breach:' key: a closed ticket with NO resolvedAt
// whose ticketSlaState is 'breached' gets a once-a-day «با نقض SLA بسته
// شد» notif. The !t.resolvedAt guard excludes tickets that went
// resolved -> closed (auto-close or a manual close of a resolved
// ticket): those already had their chance at the resolved-breach notif
// while resolved, and an auto-closed ticket must stay silent per v3.77.
// Auto-close, SLA display and the avg-solve metric are untouched.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v377, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the state bug is checked by direct
// ticketSlaState() eval, the notif by direct sweeps.
//   A: closed, created 30h ago, firstResponseAt 6h after creation (2h LATE),
//      closedAt 1h ago, resolvedAt '' (never resolved) ->
//      state 'breached' + exactly 1 closed-breach notif on sweep 1,
//      none on sweep 2 (THE BUG: pre-fix 0 notifs)
//   B: closed, created 30h ago, firstResponseAt 2h after creation (on time),
//      closedAt 1h ago, resolvedAt '' -> 'ok', no notif (control)
//   C: closed, created 200h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 10h after creation + closedAt 12h after creation
//      (went resolved -> closed) -> state 'breached' but NO closed-breach
//      notif (the !resolvedAt guard: it had its resolved-breach chance)
//   D: resolved, created 30h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 20h after creation -> 'breached' + exactly 1
//      resolved-breach notif, NO closed-breach notif (regression: v3.77 intact)
//   E: open, created 10h ago, firstResponseAt 6h after creation (2h LATE) ->
//      'breached' + exactly 1 late-first notif, NO closed-breach notif
//      (regression: the v3.76 late-first branch is intact)
//   F: resolved, created 200h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 10h after creation (190h ago, past the 4-day auto-close)
//      -> auto-closed by sweep 1, NO resolved-breach notif and NO
//      closed-breach notif on sweep 1 or sweep 2 (auto-close wins, and the
//      guard keeps the now-closed ticket silent — v3.77 principle)
// Pre-fix: V379-6 fails (CL-LATE gets 0 closed-breach notifs) + V379-6b
// fails (its closed-breach=1 assertion) = 10/12 (V379-0c passes pre-fix
// because the template edit lands before the build). Post-fix: 12/12. (V379-6's warned total also counts the
// resolved-breach notif + the open late-first notif + the pilot ticket
// T-1405-0001's first-breach notif — the load-time sweep pushed only its
// resolve-breach, so the direct sweep is the second sweep that pushes its
// first-breach, v367 behavior — so warned is asserted >= 3, not === 4.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.78).
// Writes v379-results.json + v379-console.log
// Usage: EXPECTED_VER=3.78 bash v2/driver/run-one.sh v379 check-v379.js profile-v379
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v379');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.78';
const LOG = OUT + '/v379-console.log';
const JSON_OUT = OUT + '/v379-results.json';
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
  { id: 'T-V379-CL-LATE', code: 'T-V379-CL-LATE', ageH: 30, firstAfterH: 6, closedAfterH: 29, status: 'closed' },
  { id: 'T-V379-CL-OK', code: 'T-V379-CL-OK', ageH: 30, firstAfterH: 2, closedAfterH: 29, status: 'closed' },
  { id: 'T-V379-CL-RESOLVED', code: 'T-V379-CL-RESOLVED', ageH: 200, firstAfterH: 6, resolvedAfterH: 10, closedAfterH: 12, status: 'closed' },
  { id: 'T-V379-RES-LATE', code: 'T-V379-RES-LATE', ageH: 30, firstAfterH: 6, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V379-OPEN-LATE', code: 'T-V379-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V379-RES-OLD', code: 'T-V379-RES-OLD', ageH: 200, firstAfterH: 6, resolvedAfterH: 10, status: 'resolved' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V379-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.79-CLOSED-BREACH-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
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
  check('V379-0 built HTML shows ' + EXPECTED_VER + '; v3.77-RESOLVED-BREACH-NOTIF once, v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker377 === 1 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V379-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and
  // function ticketAutoCloseSweep), on the new closed branch that
  // notifies when a never-resolved closed ticket's SLA state is breached.
  // Pre-fix this is 0 — the marker check itself fails pre-fix, as expected.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf("t.status === 'closed' && !t.resolvedAt && ticketSlaState(t) === 'breached'", atFn) : -1;
  check('V379-0c marker v3.79-CLOSED-BREACH-NOTIF once in template, inside ticketSweeps (closed branch: never-resolved + ticketSlaState breached -> once-a-day closed-breach notif)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' lineInSweeps=' + (u1 > atFn && u1 < atEnd));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V379-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V379-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V379-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the six fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V379 notifs + slaWarned
  // keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v379 (' + d.id + ')', desc: 'فیکسچر درایور v379', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V379') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V379-CL-LATE','T-V379-CL-OK','T-V379-CL-RESOLVED','T-V379-RES-LATE','T-V379-OPEN-LATE','T-V379-RES-OLD'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; }); }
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
  check('V379-4 fixtures: 6 tickets on the server (closed/resolved/open, assignee OP1) with the right SLA math — CL-LATE closed, answered 2h late (firstLate true, first due ~-26h, resolve due ~-6h) + resolvedAt empty + closedAt set; CL-OK closed, answered on time (firstLate false); CL-RESOLVED closed via resolved (resolvedAt set, first due ~-196h, resolve due ~-176h); RES-LATE resolved, answered late (first due ~-26h, resolve due ~-6h); OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h); RES-OLD resolved 190h ago (past the 4-day auto-close)', fx['T-V379-CL-LATE'].found === true && fx['T-V379-CL-LATE'].status === 'closed' && fx['T-V379-CL-LATE'].firstLate === true && fx['T-V379-CL-LATE'].firstDueInH <= -25 && fx['T-V379-CL-LATE'].firstDueInH >= -27 && fx['T-V379-CL-LATE'].dueInH <= -5 && fx['T-V379-CL-LATE'].dueInH >= -7 && srvFx['T-V379-CL-LATE'].found === true && srvFx['T-V379-CL-LATE'].status === 'closed' && srvFx['T-V379-CL-LATE'].resolvedAt === '' && srvFx['T-V379-CL-LATE'].closedAt !== '' && fx['T-V379-CL-OK'].found === true && fx['T-V379-CL-OK'].status === 'closed' && fx['T-V379-CL-OK'].firstLate === false && fx['T-V379-CL-RESOLVED'].found === true && fx['T-V379-CL-RESOLVED'].status === 'closed' && fx['T-V379-CL-RESOLVED'].firstLate === true && fx['T-V379-CL-RESOLVED'].firstDueInH <= -195 && fx['T-V379-CL-RESOLVED'].firstDueInH >= -197 && fx['T-V379-CL-RESOLVED'].dueInH <= -175 && fx['T-V379-CL-RESOLVED'].dueInH >= -177 && srvFx['T-V379-CL-RESOLVED'].found === true && srvFx['T-V379-CL-RESOLVED'].resolvedAt !== '' && fx['T-V379-RES-LATE'].found === true && fx['T-V379-RES-LATE'].status === 'resolved' && fx['T-V379-RES-LATE'].firstLate === true && fx['T-V379-RES-LATE'].firstDueInH <= -25 && fx['T-V379-RES-LATE'].firstDueInH >= -27 && fx['T-V379-RES-LATE'].dueInH <= -5 && fx['T-V379-RES-LATE'].dueInH >= -7 && srvFx['T-V379-RES-LATE'].found === true && srvFx['T-V379-RES-LATE'].status === 'resolved' && fx['T-V379-OPEN-LATE'].found === true && fx['T-V379-OPEN-LATE'].status === 'open' && fx['T-V379-OPEN-LATE'].firstLate === true && fx['T-V379-OPEN-LATE'].firstDueInH <= -5 && fx['T-V379-OPEN-LATE'].firstDueInH >= -7 && fx['T-V379-OPEN-LATE'].dueInH >= 13 && fx['T-V379-OPEN-LATE'].dueInH <= 15 && srvFx['T-V379-OPEN-LATE'].found === true && srvFx['T-V379-OPEN-LATE'].status === 'open' && fx['T-V379-RES-OLD'].found === true && fx['T-V379-RES-OLD'].status === 'resolved' && fx['T-V379-RES-OLD'].firstLate === true && fx['T-V379-RES-OLD'].dueInH <= -175 && fx['T-V379-RES-OLD'].dueInH >= -177 && srvFx['T-V379-RES-OLD'].found === true && srvFx['T-V379-RES-OLD'].status === 'resolved', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseClLate = await notifCount('T-V379-CL-LATE', 'با نقض SLA بسته شد');
  const baseClOk = await notifCount('T-V379-CL-OK', 'با نقض SLA بسته شد');
  const baseClRes = await notifCount('T-V379-CL-RESOLVED', 'با نقض SLA بسته شد');
  const baseResLate = await notifCount('T-V379-RES-LATE', 'با نقض SLA حل شد');
  const baseOpenLate = await notifCount('T-V379-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const baseResOld = await notifCount('T-V379-RES-OLD', 'با نقض SLA بسته شد');
  check('V379-5a baseline: no V379 closed-breach notif yet for any closed fixture, no resolved-breach notif yet for RES-LATE and no late-first notif yet for OPEN-LATE (load-time sweep ran before the fixtures existed)', baseClLate.n === 0 && baseClOk.n === 0 && baseClRes.n === 0 && baseResLate.n === 0 && baseOpenLate.n === 0 && baseResOld.n === 0, 'clLate=' + baseClLate.n + ' clOk=' + baseClOk.n + ' clRes=' + baseClRes.n + ' resLate=' + baseResLate.n + ' openLate=' + baseOpenLate.n + ' resOld=' + baseResOld.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V379-CL-LATE','T-V379-CL-OK','T-V379-CL-RESOLVED','T-V379-RES-LATE','T-V379-OPEN-LATE','T-V379-RES-OLD'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasClLate = breached.indexOf('T-V379-CL-LATE') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V379-5 state (v3.74 regression): CL-LATE (closed directly, answered 2h after its 4h first-response deadline) is breached and CL-RESOLVED (closed via resolved, answered late) is breached, while CL-OK (closed directly, answered + resolved in time — no resolvedAt means resOk is vacuously true) stays ok, RES-LATE (resolved, answered late) is breached, OPEN-LATE (open, answered late) is breached, and RES-OLD (resolved, answered late) is breached before the sweep auto-closes it; the breached set (what the «نقض SLA» queue + counts read) contains CL-LATE', st['T-V379-CL-LATE'] === 'breached' && st['T-V379-CL-OK'] === 'ok' && st['T-V379-CL-RESOLVED'] === 'breached' && st['T-V379-RES-LATE'] === 'breached' && st['T-V379-OPEN-LATE'] === 'breached' && st['T-V379-RES-OLD'] === 'breached' && st._breachedHasClLate === true, 'states=' + JSON.stringify(st));

  // ================= THE BUG (one direct sweep) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterClLate = await notifCount('T-V379-CL-LATE', 'با نقض SLA بسته شد');
  const afterClOk = await notifCount('T-V379-CL-OK', 'با نقض SLA بسته شد');
  const afterClRes = await notifCount('T-V379-CL-RESOLVED', 'با نقض SLA بسته شد');
  const afterResLate = await notifCount('T-V379-RES-LATE', 'با نقض SLA حل شد');
  const afterResLateCl = await notifCount('T-V379-RES-LATE', 'با نقض SLA بسته شد');
  const afterOpenLateFirst = await notifCount('T-V379-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterOpenLateCl = await notifCount('T-V379-OPEN-LATE', 'با نقض SLA بسته شد');
  const afterResOldRes = await notifCount('T-V379-RES-OLD', 'با نقض SLA حل شد');
  const afterResOldCl = await notifCount('T-V379-RES-OLD', 'با نقض SLA بسته شد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const resOldStatus = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V379-RES-OLD'; }); return JSON.stringify({status: t ? t.status : '?'}); })()`);
  // Pre-fix: CL-LATE gets 0 closed-breach notifs (the sweep never looked
  // at closed tickets) — the ticket is breached in state but the operator
  // is never told. Post-fix: exactly 1. CL-RESOLVED stays 0 (the guard),
  // RES-OLD is auto-closed with no notif of either kind.
  check('V379-6 THE BUG (sweep): one ticketSweeps() pushes exactly 1 closed-breach notif («با نقض SLA بسته شد») for CL-LATE (closed directly, answered late) and NO closed-breach notif for CL-OK (ok in state) / CL-RESOLVED (closed via resolved — the !resolvedAt guard) / RES-OLD (auto-closed instead: closed>=1, status now closed, no closed-breach and no resolved-breach notif) / RES-LATE (resolved tickets never get the closed-breach notif — RES-LATE gets exactly 1 resolved-breach notif instead, v3.77 branch intact) / OPEN-LATE (open tickets never get it — OPEN-LATE gets exactly 1 late-first notif instead, v3.76 branch intact); warned >= 3 (it also counts the resolved-breach notif + the open late-first notif + the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.closed >= 1 && sweep.warned >= 3 && resOldStatus.status === 'closed' && afterClLate.n === 1 && afterClOk.n === 0 && afterClRes.n === 0 && afterResLate.n === 1 && afterResLateCl.n === 0 && afterOpenLateFirst.n === 1 && afterOpenLateCl.n === 0 && afterResOldRes.n === 0 && afterResOldCl.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' resOldStatus=' + resOldStatus.status + ' clLate=' + afterClLate.n + ' clOk=' + afterClOk.n + ' clRes=' + afterClRes.n + ' resLate=' + afterResLate.n + ' resLateCl=' + afterResLateCl.n + ' openLateFirst=' + afterOpenLateFirst.n + ' openLateCl=' + afterOpenLateCl.n + ' resOldRes=' + afterResOldRes.n + ' resOldCl=' + afterResOldCl.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= once-a-day key: a second sweep the same day adds nothing =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2ClLate = await notifCount('T-V379-CL-LATE', 'با نقض SLA بسته شد');
  const after2ResLate = await notifCount('T-V379-RES-LATE', 'با نقض SLA حل شد');
  const after2OpenLateFirst = await notifCount('T-V379-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const after2ResOldCl = await notifCount('T-V379-RES-OLD', 'با نقض SLA بسته شد');
  const after2ClRes = await notifCount('T-V379-CL-RESOLVED', 'با نقض SLA بسته شد');
  check('V379-6b once-a-day: a second ticketSweeps() the same day pushes NO further closed-breach notif for CL-LATE / CL-RESOLVED / RES-OLD (the per-day closed-breach: key suppresses the repeat — and the auto-closed RES-OLD stays silent on the second sweep too), NO further resolved-breach notif for RES-LATE and NO further late-first notif for OPEN-LATE', after2ClLate.n === 1 && after2ResLate.n === 1 && after2OpenLateFirst.n === 1 && after2ResOldCl.n === 0 && after2ClRes.n === 0, 'sweep2=' + JSON.stringify(sweep2) + ' clLate=' + after2ClLate.n + ' resLate=' + after2ResLate.n + ' openLateFirst=' + after2OpenLateFirst.n + ' resOldCl=' + after2ResOldCl.n + ' clRes=' + after2ClRes.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V379-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
