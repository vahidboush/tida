// check-v376.js — v3.76 drivercheck (marker v3.76-LATE-FIRST-NOTIF):
// ticketSlaState() has called an OPEN ticket answered AFTER its
// first-response deadline 'breached' since v3.74-LATE-FIRST — but
// ticketSweeps() never notified for it: both first-response sweep
// branches require !firstResponseAt, so a late-answered ticket sat
// silently in the «نقض SLA» queue with no notif and no unread-badge
// bump, while every other breach state (resolve breach, first breach)
// gets a once-a-day notif. The fix adds a fifth sweep branch, LAST in
// the else-if chain, with a distinct 'late-first:' key: an open ticket
// with firstResponseAt later than ticketDue(t,'first') gets a once-a-day
// «اولین پاسخ را دیر داد (نقض SLA)» notif. Resolved/closed tickets never
// reach it (their status skips the open-status else-if); a pending
// ticket's firstDue still carries the live pause from ticketDue.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v374, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the state bug is checked by direct
// ticketSlaState() eval, the notif by direct sweeps.
//   A: open, created 10h ago, firstResponseAt 6h after creation (2h LATE),
//      resolve due in ~14h -> state 'breached' + exactly 1 late-first
//      notif on sweep 1, none on sweep 2 (THE BUG: pre-fix 0 notifs)
//   B: open, created 10h ago, firstResponseAt 2h after creation (on time)
//      -> 'ok', no late-first notif (control)
//   C: open, created 10h ago, firstResponseAt '' -> 'breached' + exactly 1
//      first-breach notif, NO late-first notif (regression: the sweep's
//      first-breach branch is intact)
//   D: resolved, created 30h ago, firstResponseAt 6h after creation (late),
//      resolvedAt 20h after creation (inside the 24h resolve due) ->
//      'breached' state, NO late-first notif (resolved skips the sweep's
//      open-status branches)
//   E: pending, created 4h ago, pendingSince 3h ago, firstResponseAt '' ->
//      first due in ~3h (live pause) -> 'ok', no notif (pause guard)
// Pre-fix: V376-0c fails (marker 0) + V376-6 fails (LATE gets 0 late-first
// notifs) + V376-6b fails (its late=1 assertion) = 9/12. Post-fix: 12/12. (V376-6's warned total also counts the
// pilot ticket T-1405-0001's first-breach notif — the load-time sweep
// pushed only its resolve-breach, so the direct sweep is the second sweep
// that pushes its first-breach, v367 behavior — so warned is asserted
// >= 2, not === 2.)
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.75).
// Writes v376-results.json + v376-console.log
// Usage: EXPECTED_VER=3.75 bash v2/driver/run-one.sh v376 check-v376.js profile-v376
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v376');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.75';
const LOG = OUT + '/v376-console.log';
const JSON_OUT = OUT + '/v376-results.json';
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
  { id: 'T-V376-LATE', code: 'T-V376-LATE', ageH: 10, firstAfterH: 6, status: 'open' },
  { id: 'T-V376-ONTIME', code: 'T-V376-ONTIME', ageH: 10, firstAfterH: 2, status: 'open' },
  { id: 'T-V376-UNANSWERED', code: 'T-V376-UNANSWERED', ageH: 10, firstAfterH: null, status: 'open' },
  { id: 'T-V376-RESOLVED', code: 'T-V376-RESOLVED', ageH: 30, firstAfterH: 6, resolvedAfterH: 20, status: 'resolved' },
  { id: 'T-V376-PEND', code: 'T-V376-PEND', ageH: 4, pendingH: 3, firstAfterH: null, status: 'pending' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V376-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.76-LATE-FIRST-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker374 = tpl.split('v3.74-LATE-FIRST').length - 1;
  const oldMarker373 = tpl.split('v3.73-RESOLVED-NO-DATE').length - 1;
  const oldMarker371 = tpl.split('v3.71-SWEEP-BOOT').length - 1;
  const oldMarker370 = tpl.split('v3.70-SWEEP-PERIODIC').length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V376-0 built HTML shows ' + EXPECTED_VER + '; v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC twice, v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 2 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V376-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and
  // function ticketAutoCloseSweep), on the new last else-if branch that
  // notifies when firstResponseAt is later than the first due.
  // Pre-fix this is 0 — the marker check itself fails pre-fix, as expected.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf("t.firstResponseAt && new Date(t.firstResponseAt).getTime() > firstDue", atFn) : -1;
  check('V376-0c marker v3.76-LATE-FIRST-NOTIF once in template, inside ticketSweeps (last else-if branch: firstResponseAt later than the first due -> once-a-day late-first notif)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' lineInSweeps=' + (u1 > atFn && u1 < atEnd));

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V376-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V376-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V376-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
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
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v376 (' + d.id + ')', desc: 'فیکسچر درایور v376', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V376') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V376-LATE','T-V376-ONTIME','T-V376-UNANSWERED','T-V376-RESOLVED','T-V376-PEND'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; }); }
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
  check('V376-4 fixtures: 5 tickets on the server (open/pending/resolved, assignee OP1) with the right SLA math — LATE first answered 2h late (firstLate true, first due ~-6h, resolve due ~+14h), ONTIME answered on time (firstLate false), UNANSWERED never answered, RESOLVED answered late + resolved inside the 24h resolve due, PEND pending with the live pause pushing its first due to ~+3h', fx['T-V376-LATE'].found === true && fx['T-V376-LATE'].status === 'open' && fx['T-V376-LATE'].firstLate === true && fx['T-V376-LATE'].firstDueInH <= -5 && fx['T-V376-LATE'].firstDueInH >= -7 && fx['T-V376-LATE'].dueInH >= 13 && fx['T-V376-LATE'].dueInH <= 15 && fx['T-V376-ONTIME'].found === true && fx['T-V376-ONTIME'].status === 'open' && fx['T-V376-ONTIME'].firstLate === false && fx['T-V376-UNANSWERED'].found === true && fx['T-V376-UNANSWERED'].status === 'open' && fx['T-V376-RESOLVED'].found === true && fx['T-V376-RESOLVED'].status === 'resolved' && fx['T-V376-RESOLVED'].firstLate === true && fx['T-V376-PEND'].found === true && fx['T-V376-PEND'].status === 'pending' && fx['T-V376-PEND'].firstDueInH >= 2 && fx['T-V376-PEND'].firstDueInH <= 4 && fx['T-V376-PEND'].dueInH >= 21 && srvFx['T-V376-LATE'].found === true && srvFx['T-V376-LATE'].status === 'open' && srvFx['T-V376-ONTIME'].found === true && srvFx['T-V376-UNANSWERED'].found === true && srvFx['T-V376-RESOLVED'].found === true && srvFx['T-V376-RESOLVED'].status === 'resolved' && srvFx['T-V376-PEND'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseLate = await notifCount('T-V376-LATE', 'اولین پاسخ را دیر داد');
  const baseLateFirst = await notifCount('T-V376-LATE', 'مهلت اولین پاسخ را رد کرد');
  const baseLateRes = await notifCount('T-V376-LATE', 'مهلت حل');
  const baseUnFirst = await notifCount('T-V376-UNANSWERED', 'مهلت اولین پاسخ را رد کرد');
  check('V376-5a baseline: no V376 late-first / first-breach / resolve notif yet for LATE or UNANSWERED (load-time sweep ran before the fixtures existed)', baseLate.n === 0 && baseLateFirst.n === 0 && baseLateRes.n === 0 && baseUnFirst.n === 0, 'late=' + baseLate.n + ' lateFirst=' + baseLateFirst.n + ' lateRes=' + baseLateRes.n + ' unFirst=' + baseUnFirst.n);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V376-LATE','T-V376-ONTIME','T-V376-UNANSWERED','T-V376-RESOLVED','T-V376-PEND'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasLate = breached.indexOf('T-V376-LATE') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V376-5 state (v3.74 regression): LATE (open, answered 2h after its 4h first-response deadline) is breached — same as RESOLVED (the resolved branch applies the firstOk test) — while ONTIME (answered in time) and PEND (pending pause pushes its first due to ~+3h) stay ok, and UNANSWERED (never answered, first due passed) is breached; the breached set (what the «نقض SLA» queue + counts read) contains LATE', st['T-V376-LATE'] === 'breached' && st['T-V376-ONTIME'] === 'ok' && st['T-V376-UNANSWERED'] === 'breached' && st['T-V376-RESOLVED'] === 'breached' && st['T-V376-PEND'] === 'ok' && st._breachedHasLate === true, 'states=' + JSON.stringify(st));

  // ================= THE BUG (one direct sweep) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterLate = await notifCount('T-V376-LATE', 'اولین پاسخ را دیر داد');
  const afterUnFirst = await notifCount('T-V376-UNANSWERED', 'مهلت اولین پاسخ را رد کرد');
  const afterLateFirst = await notifCount('T-V376-LATE', 'مهلت اولین پاسخ را رد کرد');
  const afterLateRes = await notifCount('T-V376-LATE', 'مهلت حل');
  const afterOntime = await notifCount('T-V376-ONTIME', 'مهلت');
  const afterOntimeLate = await notifCount('T-V376-ONTIME', 'اولین پاسخ را دیر داد');
  const afterUnLate = await notifCount('T-V376-UNANSWERED', 'اولین پاسخ را دیر داد');
  const afterResLate = await notifCount('T-V376-RESOLVED', 'اولین پاسخ را دیر داد');
  const afterPend = await notifCount('T-V376-PEND', 'مهلت');
  const afterPendLate = await notifCount('T-V376-PEND', 'اولین پاسخ را دیر داد');
  const afterPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  // Pre-fix: LATE gets 0 late-first notifs (the sweep's first-response
  // branches all need !firstResponseAt) — the ticket is breached in state
  // but the operator is never told. Post-fix: exactly 1.
  check('V376-6 THE BUG (sweep): one ticketSweeps() pushes exactly 1 late-first notif («اولین پاسخ را دیر داد») for LATE (open, answered late — breached in state since v3.74 but silently un-notified pre-fix) and exactly 1 first-breach notif for UNANSWERED (sweep intact) and NO first-breach / resolve notif for LATE and NO late-first notif for ONTIME / UNANSWERED / RESOLVED (resolved skips the open-status branches) / PEND; warned >= 2 (it also counts the pilot ticket T-1405-0001 first-breach — load-time sweep pushed only its resolve-breach, v367 behavior)', sweep.warned >= 2 && afterLate.n === 1 && afterUnFirst.n === 1 && afterLateFirst.n === 0 && afterLateRes.n === 0 && afterOntime.n === 0 && afterOntimeLate.n === 0 && afterUnLate.n === 0 && afterResLate.n === 0 && afterPend.n === 0 && afterPendLate.n === 0 && afterPilotFirst.n === 1, 'sweep=' + JSON.stringify(sweep) + ' late=' + afterLate.n + ' unFirst=' + afterUnFirst.n + ' lateFirst=' + afterLateFirst.n + ' lateRes=' + afterLateRes.n + ' ontime=' + afterOntime.n + '/' + afterOntimeLate.n + ' unLate=' + afterUnLate.n + ' resLate=' + afterResLate.n + ' pend=' + afterPend.n + '/' + afterPendLate.n + ' pilotFirst=' + afterPilotFirst.n);

  // ================= once-a-day key: a second sweep the same day adds nothing =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2Late = await notifCount('T-V376-LATE', 'اولین پاسخ را دیر داد');
  const after2UnFirst = await notifCount('T-V376-UNANSWERED', 'مهلت اولین پاسخ را رد کرد');
  check('V376-6b once-a-day: a second ticketSweeps() the same day pushes NO further late-first notif for LATE and NO further first-breach notif for UNANSWERED (the per-day late-first: / first-breach: keys suppress the repeat)', after2Late.n === 1 && after2UnFirst.n === 1, 'sweep2=' + JSON.stringify(sweep2) + ' late=' + after2Late.n + ' unFirst=' + after2UnFirst.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V376-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
