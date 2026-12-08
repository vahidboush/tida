// check-v377.js — v3.77 drivercheck (marker v3.77-RESOLVED-BREACH-NOTIF):
// ticketSlaState() has called a RESOLVED ticket whose first response was
// late (or which was resolved after its resolve deadline) 'breached' —
// but ticketSweeps() never notified for it: the sweep only auto-closed
// resolved tickets, and every SLA notif branch sits inside the
// open-status else-if, so a breach that only became visible at resolve
// time sat silently in the «نقض SLA» queue until auto-close swept it
// away days later, with no notif and no unread-badge bump. The fix adds
// a new branch AFTER the auto-close branch (so a ticket old enough to
// close still just closes, with no notif) with a distinct
// 'resolved-breach:' key: a resolved ticket whose ticketSlaState is
// 'breached' gets a once-a-day «با نقض SLA حل شد» notif. Auto-close,
// SLA display and the avg-solve metric are untouched.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v376, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the state bug is checked by direct
// ticketSlaState() eval, the notif by direct sweeps.
//   A: resolved, created 30h ago, firstResponseAt 6h after creation (2h LATE),
//      resolvedAt 20h after creation (inside the 24h resolve due) ->
//      state 'breached' + exactly 1 resolved-breach notif on sweep 1,
//      none on sweep 2 (THE BUG: pre-fix 0 notifs)
//   B: resolved, created 30h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 20h after creation -> 'ok', no notif (control)
//   C: resolved, created 30h ago, firstResponseAt 2h after creation (on time),
//      resolvedAt 26h after creation (2h PAST the 24h resolve due) ->
//      state 'breached' + exactly 1 resolved-breach notif (resolve-late path)
//   D: resolved, created 30h ago, firstResponseAt '' (never answered),
//      resolvedAt 20h after creation -> 'ok' (no firstResponseAt means
//      firstOk is true in the resolved branch), no notif (state nuance)
//   E: open, created 10h ago, firstResponseAt 6h after creation (2h LATE) ->
//      'breached' + exactly 1 late-first notif, NO resolved-breach notif
//      (regression: the v3.76 late-first branch is intact)
//   F: resolved, created 200h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 10h after creation (190h ago, past the 4-day auto-close)
//      -> auto-closed by sweep 1, NO resolved-breach notif (auto-close wins)
// Pre-fix: V377-0c fails (marker 0) + V377-6 fails (RES-LATE gets 0
// resolved-breach notifs) + V377-6b fails (its resolved-breach=1
// assertion) = 9/12. Post-fix: 12/12. (V377-6's warned total also counts
// the open late-first notif + the pilot ticket T-1405-0001's first-breach
// notif — the load-time sweep pushed only its resolve-breach, so the
// direct sweep is the second sweep that pushes its first-breach, v367
// behavior — so warned is asserted >= 3, not === 3.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.76).
// Writes v377-results.json + v377-console.log
// Usage: EXPECTED_VER=3.76 bash v2/driver/run-one.sh v377 check-v377.js profile-v377
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v377');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.76';
const LOG = OUT + '/v377-console.log';
const JSON_OUT = OUT + '/v377-results.json';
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
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||''});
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
  { id: 'T-V377-RES-LATE', code: 'T-V377-RES-LATE', ageH: 30, firstAfterH: 6, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V377-RES-OK', code: 'T-V377-RES-OK', ageH: 30, firstAfterH: 2, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V377-RES-RESOLVELATE', code: 'T-V377-RES-RESOLVELATE', ageH: 30, firstAfterH: 2, resolvedAfterH: 26, status: 'resolved' },
  { id: 'T-V377-RES-NOANSWER', code: 'T-V377-RES-NOANSWER', ageH: 30, firstAfterH: null, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V377-OPEN-LATE', code: 'T-V377-OPEN-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V377-RES-OLD', code: 'T-V377-RES-OLD', ageH: 200, firstAfterH: 6, resolvedAfterH: 10, status: 'resolved' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V377-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.77-RESOLVED-BREACH-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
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
  check('V377-0 built HTML shows ' + EXPECTED_VER + '; v3.76-LATE-FIRST-NOTIF once, v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker376 === 1 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V377-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and
  // function ticketAutoCloseSweep), on the new resolved branch that
  // notifies when a resolved ticket's SLA state is breached.
  // Pre-fix this is 0 — the marker check itself fails pre-fix, as expected.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf("t.status === 'resolved' && ticketSlaState(t) === 'breached'", atFn) : -1;
  check('V377-0c marker v3.77-RESOLVED-BREACH-NOTIF once in template, inside ticketSweeps (resolved branch: ticketSlaState breached -> once-a-day resolved-breach notif)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' lineInSweeps=' + (u1 > atFn && u1 < atEnd));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V377-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V377-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V377-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the five fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V376 notifs + slaWarned
  // keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v377 (' + d.id + ')', desc: 'فیکسچر درایور v377', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V377') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V377-LATE','T-V377-ONTIME','T-V377-UNANSWERED','T-V377-RESOLVED','T-V377-PEND'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; }); }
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
  check('V377-4 fixtures: 6 tickets on the server (resolved/open, assignee OP1) with the right SLA math — RES-LATE first answered 2h late (firstLate true, first due ~-26h since created 30h ago, resolve due ~-6h), RES-OK answered on time (firstLate false), RES-RESOLVELATE answered on time but resolved 2h past the 24h resolve due (first due ~-26h, resolve due ~-6h), RES-NOANSWER never answered (firstLate false), OPEN-LATE open + answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h), RES-OLD resolved 190h ago (past the 4-day auto-close)', fx['T-V377-RES-LATE'].found === true && fx['T-V377-RES-LATE'].status === 'resolved' && fx['T-V377-RES-LATE'].firstLate === true && fx['T-V377-RES-LATE'].firstDueInH <= -25 && fx['T-V377-RES-LATE'].firstDueInH >= -27 && fx['T-V377-RES-LATE'].dueInH <= -5 && fx['T-V377-RES-LATE'].dueInH >= -7 && fx['T-V377-RES-OK'].found === true && fx['T-V377-RES-OK'].status === 'resolved' && fx['T-V377-RES-OK'].firstLate === false && fx['T-V377-RES-RESOLVELATE'].found === true && fx['T-V377-RES-RESOLVELATE'].status === 'resolved' && fx['T-V377-RES-RESOLVELATE'].firstLate === false && fx['T-V377-RES-RESOLVELATE'].firstDueInH <= -25 && fx['T-V377-RES-RESOLVELATE'].firstDueInH >= -27 && fx['T-V377-RES-RESOLVELATE'].dueInH <= -5 && fx['T-V377-RES-RESOLVELATE'].dueInH >= -7 && fx['T-V377-RES-NOANSWER'].found === true && fx['T-V377-RES-NOANSWER'].status === 'resolved' && fx['T-V377-RES-NOANSWER'].firstLate === false && fx['T-V377-OPEN-LATE'].found === true && fx['T-V377-OPEN-LATE'].status === 'open' && fx['T-V377-OPEN-LATE'].firstLate === true && fx['T-V377-OPEN-LATE'].firstDueInH <= -5 && fx['T-V377-OPEN-LATE'].firstDueInH >= -7 && fx['T-V377-OPEN-LATE'].dueInH >= 13 && fx['T-V377-OPEN-LATE'].dueInH <= 15 && fx['T-V377-RES-OLD'].found === true && fx['T-V377-RES-OLD'].status === 'resolved' && fx['T-V377-RES-OLD'].firstLate === true && fx['T-V377-RES-OLD'].dueInH <= -175 && fx['T-V377-RES-OLD'].dueInH >= -177 && srvFx['T-V377-RES-LATE'].found === true && srvFx['T-V377-RES-LATE'].status === 'resolved' && srvFx['T-V377-RES-OK'].found === true && srvFx['T-V377-RES-RESOLVELATE'].found === true && srvFx['T-V377-RES-NOANSWER'].found === true && srvFx['T-V377-OPEN-LATE'].found === true && srvFx['T-V377-OPEN-LATE'].status === 'open' && srvFx['T-V377-RES-OLD'].found === true && srvFx['T-V377-RES-OLD'].status === 'resolved', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseResLate = await notifCount('T-V377-RES-LATE', 'با نقض SLA حل شد');
  const baseResLateRes = await notifCount('T-V377-RES-RESOLVELATE', 'با نقض SLA حل شد');
  const baseResOk = await notifCount('T-V377-RES-OK', 'با نقض SLA حل شد');
  const baseResNoAns = await notifCount('T-V377-RES-NOANSWER', 'با نقض SLA حل شد');
  const baseOpenLate = await notifCount('T-V377-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const baseResOld = await notifCount('T-V377-RES-OLD', 'با نقض SLA حل شد');
  check('V377-5a baseline: no V377 resolved-breach notif yet for any resolved fixture and no late-first notif yet for OPEN-LATE (load-time sweep ran before the fixtures existed)', baseResLate.n === 0 && baseResLateRes.n === 0 && baseResOk.n === 0 && baseResNoAns.n === 0 && baseOpenLate.n === 0 && baseResOld.n === 0, 'resLate=' + baseResLate.n + ' resLateRes=' + baseResLateRes.n + ' resOk=' + baseResOk.n + ' resNoAns=' + baseResNoAns.n + ' openLate=' + baseOpenLate.n + ' resOld=' + baseResOld.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V377-RES-LATE','T-V377-RES-OK','T-V377-RES-RESOLVELATE','T-V377-RES-NOANSWER','T-V377-OPEN-LATE','T-V377-RES-OLD'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasResLate = breached.indexOf('T-V377-RES-LATE') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V377-5 state (v3.74 regression): RES-LATE (resolved, answered 2h after its 4h first-response deadline) is breached and RES-RESOLVELATE (resolved 2h past the 24h resolve due) is breached, while RES-OK (answered + resolved in time) and RES-NOANSWER (never answered — no firstResponseAt means firstOk is true in the resolved branch) stay ok, OPEN-LATE (open, answered late) is breached, and RES-OLD (resolved, answered late) is breached before the sweep auto-closes it; the breached set (what the «نقض SLA» queue + counts read) contains RES-LATE', st['T-V377-RES-LATE'] === 'breached' && st['T-V377-RES-OK'] === 'ok' && st['T-V377-RES-RESOLVELATE'] === 'breached' && st['T-V377-RES-NOANSWER'] === 'ok' && st['T-V377-OPEN-LATE'] === 'breached' && st['T-V377-RES-OLD'] === 'breached' && st._breachedHasResLate === true, 'states=' + JSON.stringify(st));

  // ================= THE BUG (one direct sweep) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterResLate = await notifCount('T-V377-RES-LATE', 'با نقض SLA حل شد');
  const afterResLateRes = await notifCount('T-V377-RES-RESOLVELATE', 'با نقض SLA حل شد');
  const afterResOk = await notifCount('T-V377-RES-OK', 'با نقض SLA حل شد');
  const afterResNoAns = await notifCount('T-V377-RES-NOANSWER', 'با نقض SLA حل شد');
  const afterResOld = await notifCount('T-V377-RES-OLD', 'با نقض SLA حل شد');
  const afterOpenLateRes = await notifCount('T-V377-OPEN-LATE', 'با نقض SLA حل شد');
  const afterOpenLateFirst = await notifCount('T-V377-OPEN-LATE', 'اولین پاسخ را دیر داد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const resOldStatus = await evj(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V377-RES-OLD'; }); return JSON.stringify({status: t ? t.status : '?'}); })()`);
  // Pre-fix: RES-LATE and RES-RESOLVELATE get 0 resolved-breach notifs
  // (the sweep only auto-closed resolved tickets) — the tickets are
  // breached in state but the operator is never told. Post-fix: exactly 1 each.
  check('V377-6 THE BUG (sweep): one ticketSweeps() pushes exactly 1 resolved-breach notif («با نقض SLA حل شد») for RES-LATE (resolved, answered late) and exactly 1 for RES-RESOLVELATE (resolved past the resolve deadline), and NO resolved-breach notif for RES-OK / RES-NOANSWER (ok in state) / RES-OLD (auto-closed instead: closed>=1, status now closed) / OPEN-LATE (open tickets never get the resolved-breach notif — OPEN-LATE gets exactly 1 late-first notif instead, v3.76 branch intact); warned >= 3 (it also counts the open late-first notif + the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.closed >= 1 && sweep.warned >= 3 && resOldStatus.status === 'closed' && afterResLate.n === 1 && afterResLateRes.n === 1 && afterResOk.n === 0 && afterResNoAns.n === 0 && afterResOld.n === 0 && afterOpenLateRes.n === 0 && afterOpenLateFirst.n === 1 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' resOldStatus=' + resOldStatus.status + ' resLate=' + afterResLate.n + ' resLateRes=' + afterResLateRes.n + ' resOk=' + afterResOk.n + ' resNoAns=' + afterResNoAns.n + ' resOld=' + afterResOld.n + ' openLateRes=' + afterOpenLateRes.n + ' openLateFirst=' + afterOpenLateFirst.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= once-a-day key: a second sweep the same day adds nothing =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2ResLate = await notifCount('T-V377-RES-LATE', 'با نقض SLA حل شد');
  const after2ResLateRes = await notifCount('T-V377-RES-RESOLVELATE', 'با نقض SLA حل شد');
  const after2OpenLateFirst = await notifCount('T-V377-OPEN-LATE', 'اولین پاسخ را دیر داد');
  check('V377-6b once-a-day: a second ticketSweeps() the same day pushes NO further resolved-breach notif for RES-LATE / RES-RESOLVELATE and NO further late-first notif for OPEN-LATE (the per-day resolved-breach: / late-first: keys suppress the repeat)', after2ResLate.n === 1 && after2ResLateRes.n === 1 && after2OpenLateFirst.n === 1, 'sweep2=' + JSON.stringify(sweep2) + ' resLate=' + after2ResLate.n + ' resLateRes=' + after2ResLateRes.n + ' openLateFirst=' + after2OpenLateFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V377-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
