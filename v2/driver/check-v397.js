// check-v397.js — v3.97 drivercheck (marker v3.97-DOUBLE-BREACH-FIRST-GUARD):
// ticketSweeps() notified twice for the same ticket the same day: a
// doubly-breached open ticket (never answered; firstDue passed AND the
// resolve due passed — firstDue < due always, first-response windows are
// 2–8h vs resolve 24h) got its «مهلت حل را رد کرد» notif today from the
// v3.62 breach branch on sweep 1; on the next 60s sweep the breach branch
// was suppressed by its own per-day key, so the chain fell through to the
// v3.64 first-breach branch, which only checked its own key + the
// resolved/closed keys — never set for an open ticket — and pushed a
// second «مهلت اولین پاسخ را رد کرد» notif the same day, 60s later, for a
// first-response breach that already existed when the resolve breach fired
// (same class as v3.88/v3.89, which guarded the breach and first-breach
// branches the symmetric way). This contradicts the v3.64 design statement
// that a doubly-breached ticket gets its first-breach notif «on the next
// day's sweep» — true while the sweep ran only at load, broken by the
// v3.70 60s periodic sweep. The fix adds the guard
// stats.slaWarned['breach:' + t.id] !== today to the first-breach branch.
// The guard is per-day: a ticket first-breached only (resolve due still
// ahead) keeps notifying (no 'breach:' key ever set), and a doubly-breached
// ticket keeps its daily «مهلت حل را رد کرد» notif (the first-breach message
// is subsumed by it, so the operator is not left uninformed). The late-first
// branch is deliberately NOT guarded the same way: the v3.76 comment says
// it fires on the next sweep after a breach by design. The <4h warn key
// (t.id, no prefix) and 'first-warn:' are warnings, not breach notifs, and
// do NOT guard.
// HARNESS: supervisor login, tc-hardware fixtures (first 4h, resolve 24h),
// saved to the server like v394, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: DB / OLD-DB — open, created 30h ago, NEVER answered (first due ~-26h,
//      resolve due ~-6h) -> sweep 1 pushes exactly 1 'breach:' notif; sweep 2
//      (same day, direct call) pushes NO first-breach notif (THE BUG: pre-fix
//      1 «مهلت اولین پاسخ را رد کرد» each). OLD-DB has its 'breach:' key
//      pre-set to YESTERDAY: sweep 1 still pushes its breach notif today
//      (yesterday's key does not guard), sweep 2 pushes no first-breach.
//   B: FB-FRESH — open, created 10h ago, NEVER answered (first due ~-6h,
//      resolve due ~+14h) -> sweep 1 pushes exactly 1 'first-breach:' notif
//      (regression: the guard must not suppress a genuinely first-breach-only
//      ticket — no 'breach:' key is ever set for it); sweep 2 pushes nothing.
//   C: B-FRESH — open, created 30h ago, firstResponseAt 2h after creation
//      (on time) -> sweep 1 pushes exactly 1 'breach:' notif (regression:
//      the breach branch is intact); sweep 2 pushes nothing (FB needs
//      !firstResponseAt).
//   D: LF-CTRL — open, created 10h ago, firstResponseAt 5h after creation
//      (late; first due 4h) -> sweep 1 pushes exactly 1 'late-first:' notif
//      (control: the late-first branch is untouched); sweep 2 pushes nothing.
//   E: RB-FRESH — resolved, created 30h ago, NEVER answered, resolvedAt 29h
//      after creation -> sweep 1 pushes exactly 1 resolved-breach notif
//      (regression: the v3.77 branch is intact); sweep 2 pushes nothing.
//   F: RC-OK — closed, created 200h ago, firstResponseAt 2h after creation
//      (on time), resolvedAt 10h after creation (on time), closedAt 100h
//      after creation -> 'ok', NO notif (control)
//   G: PILOT — the seed ticket T-1405-0001 is itself an open doubly-breached
//      ticket: the load-time sweep pushed its 'breach:' notif today, so the
//      direct sweep 1 pushes its first-breach notif pre-fix (v367 behavior)
//      and none post-fix; asserted as a delta from the baseline count.
// Pre-fix: V397-0 fails (marker counts cite the new marker comment,
// absent pre-fix) + V397-0c fails (marker absent) + V397-6b fails
// (DB + OLD-DB get a first-breach notif on sweep 2, and the pilot ticket
// gains one on sweep 1) = 9/12.
// Post-fix: 12/12.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.96).
// Writes v397-results.json + v397-console.log
// Usage: EXPECTED_VER=3.96 bash v2/driver/run-one.sh v397 check-v397.js profile-v397
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v397');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.96';
const LOG = OUT + '/v397-console.log';
const JSON_OUT = OUT + '/v397-results.json';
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
  { id: 'T-V397-DB', code: 'T-V397-DB', ageH: 30, status: 'open' },
  { id: 'T-V397-OLD-DB', code: 'T-V397-OLD-DB', ageH: 30, status: 'open' },
  { id: 'T-V397-FB-FRESH', code: 'T-V397-FB-FRESH', ageH: 10, status: 'open' },
  { id: 'T-V397-B-FRESH', code: 'T-V397-B-FRESH', ageH: 30, firstAfterH: 2, status: 'open' },
  { id: 'T-V397-LF-CTRL', code: 'T-V397-LF-CTRL', ageH: 10, firstAfterH: 5, status: 'open' },
  { id: 'T-V397-RB-FRESH', code: 'T-V397-RB-FRESH', ageH: 30, resolvedAfterH: 29, status: 'resolved' },
  { id: 'T-V397-RC-OK', code: 'T-V397-RC-OK', ageH: 200, firstAfterH: 2, resolvedAfterH: 10, closedAfterH: 100, status: 'closed' },

];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V397-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.97-DOUBLE-BREACH-FIRST-GUARD';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker395 = tpl.split('v3.95-REOPEN-OPEN-BREACH-GUARD').length - 1;
  const oldMarker394 = tpl.split('v3.94-REOPEN-RESOLVED-BREACH-GUARD-2').length - 1;
  const oldMarker392r = tpl.split('v3.92-REOPEN-RESOLVED-BREACH-GUARD').length - 1;
  const oldMarker392c = tpl.split('v3.92-REOPEN-CLOSED-BREACH-GUARD-3').length - 1;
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
  check('V397-0 built HTML shows ' + EXPECTED_VER + '; v3.95-REOPEN-OPEN-BREACH-GUARD 4x (own branches + cited in the v3.97 marker comment), v3.94-REOPEN-RESOLVED-BREACH-GUARD-2 once, v3.92-REOPEN-RESOLVED-BREACH-GUARD twice (own branch + cited in the v3.94 marker comment), v3.92-REOPEN-CLOSED-BREACH-GUARD-3 once (own branch), v3.91-REOPEN-CLOSED-BREACH-GUARD-2 4x (own branch + cited in both v3.92 marker comments + cited in the v3.94 marker comment), v3.89-REOPEN-FIRST-BREACH-GUARD 5x (own branch + cited in the three v3.95 marker comments + cited in the v3.97 marker comment), v3.88-REOPEN-BREACH-GUARD 6x (own branch + cited in the v3.89 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment), v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD thrice (own branch + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.85-REOPEN-CLOSED-BREACH-GUARD 7x (own branch + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited twice in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment), v3.83-REOPEN-LATE-FIRST-GUARD 5x (own branch + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 11x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment + cited in the v3.94 marker comment + cited in the v3.95 closed-resolved marker comment), v3.80-CLOSED-LATE-RESOLVE twice (own branch + cited in the v3.89 marker comment), v3.79-CLOSED-BREACH-NOTIF 10x (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in both v3.92 marker comments + cited in the v3.95 closed marker comment), v3.77-RESOLVED-BREACH-NOTIF 9x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.92 resolved marker comment + cited in the v3.94 marker comment + cited in the v3.95 resolved marker comment), v3.76-LATE-FIRST-NOTIF 4x (own branch + cited in the three v3.95 marker comments), v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC thrice (two own-branch comments + cited in the v3.97 marker comment), v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF 6x (own branch + cited in the v3.89 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment), v3.62-SLA-BREACH-NOTIF 6x (own branch + cited in the v3.88 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker395 === 4 && oldMarker394 === 1 && oldMarker392r === 2 && oldMarker392c === 1 && oldMarker391 === 4 && oldMarker389 === 5 && oldMarker388 === 6 && oldMarker386 === 3 && oldMarker385 === 7 && oldMarker383 === 5 && oldMarker382 === 11 && oldMarker380 === 2 && oldMarker379 === 10 && oldMarker377 === 9 && oldMarker376 === 4 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 3 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 6 && oldMarker362 === 6, 'old395=' + oldMarker395 + ' old394=' + oldMarker394 + ' old392r=' + oldMarker392r + ' old392c=' + oldMarker392c + ' old391=' + oldMarker391 + ' old389=' + oldMarker389 + ' old388=' + oldMarker388 + ' old386=' + oldMarker386 + ' old385=' + oldMarker385 + ' old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V397-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the first-breach
  // branch line inside ticketSweeps (the line carries the new 'breach:'
  // guard + its own 'first-breach:' key + !t.firstResponseAt). Pre-fix it is 0.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  let mOk = markerCount === 1;
  let mPos = tpl.indexOf(marker);
  if (mPos < atSweep || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf("stats.slaWarned['breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['first-breach:' + t.id] !== today") < 0 || ml.indexOf('!t.firstResponseAt') < 0) mOk = false;
  check('V397-0c marker v3.97-DOUBLE-BREACH-FIRST-GUARD once in template, inside ticketSweeps, on the first-breach branch line: the marker line carries the new guard stats.slaWarned[\'breach:\' + t.id] !== today + its own first-breach key + !t.firstResponseAt', mOk, 'markerTpl=' + markerCount);

  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V397-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V397-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V397-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);

  // ================= fixtures (as sup) =================
  // Upsert the seven fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V397 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set OLD-DB's
  // 'breach:' key to YESTERDAY (it was breach-notified yesterday —
  // the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v397 (' + d.id + ')', desc: 'فیکسچر درایور v397', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.firstAfterH !== null && d.firstAfterH !== undefined) base.firstResponseAt = new Date(now - (d.ageH - d.firstAfterH) * 3600000).toISOString();
      if (d.resolvedAfterH) base.resolvedAt = new Date(now - (d.ageH - d.resolvedAfterH) * 3600000).toISOString();
      if (d.closedAfterH) base.closedAt = new Date(now - (d.ageH - d.closedAfterH) * 3600000).toISOString();
      if (d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V397') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V397-DB','T-V397-OLD-DB','T-V397-FB-FRESH','T-V397-B-FRESH','T-V397-LF-CTRL','T-V397-RB-FRESH','T-V397-RC-OK'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['breach:T-V397-OLD-DB'] = new Date(now - 86400000).toISOString().slice(0, 10); /* OLD-DB was breach-notified yesterday — the guard must not suppress today */ }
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
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['breach:T-V397-OLD-DB'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    out._today = new Date().toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V397-4 fixtures: 7 tickets on the server (assignee OP1) with the right SLA math — DB / OLD-DB open, NEVER answered (firstLate false, first due ~-26h, resolve due ~-6h); FB-FRESH open, NEVER answered (firstLate false, first due ~-6h, resolve due ~+14h); B-FRESH open, firstResponseAt 2h after creation (on time, firstLate false, first due ~-26h, resolve due ~-6h); LF-CTRL open, firstResponseAt 5h after creation (firstLate true, first due ~-6h, resolve due ~+14h); RB-FRESH resolved, NEVER answered (first due ~-26h, resolve due ~-6h) + resolvedAt 29h after creation, closedAt empty; RC-OK closed via resolved (resolvedAt 10h after creation, on time, closedAt 100h after creation — first due ~-196h, resolve due ~-176h); OLD-DB breach: key pre-set to yesterday', (function(){
    const specs = [
      ['T-V397-DB', 'open', false, [-27, -25], [-7, -5], 'open', '', '', ''],
      ['T-V397-OLD-DB', 'open', false, [-27, -25], [-7, -5], 'open', '', '', ''],
      ['T-V397-FB-FRESH', 'open', false, [-7, -5], [13, 15], 'open', '', '', ''],
      ['T-V397-B-FRESH', 'open', false, [-27, -25], [-7, -5], 'open', 'X', '', ''],
      ['T-V397-LF-CTRL', 'open', true, [-7, -5], [13, 15], 'open', 'X', '', ''],
      ['T-V397-RB-FRESH', 'resolved', false, [-27, -25], [-7, -5], 'resolved', '', 'X', ''],
      ['T-V397-RC-OK', 'closed', false, [-197, -195], [-177, -175], 'closed', 'X', 'X', 'X'],
    ];
    const bad = [];
    specs.forEach(function(s){
      const f = fx[s[0]], sv = srvFx[s[0]];
      const has = function(v, want){ return want === 'X' ? v !== '' : v === ''; };
      const ok = f.found === true && f.status === s[1] && f.firstLate === s[2] && f.firstDueInH >= s[3][0] && f.firstDueInH <= s[3][1] && f.dueInH >= s[4][0] && f.dueInH <= s[4][1] && sv.found === true && sv.status === s[5] && has(sv.firstResponseAt, s[6]) && has(sv.resolvedAt, s[7]) && has(sv.closedAt, s[8]);
      if (!ok) bad.push(s[0]);
    });
    return fx._oldDayKey === fx._yesterday && bad.length === 0;
  })(), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));

  // ================= baseline notifs (timers already stopped) =================
  const baseN = {};
  async function countAll(into, pairs) { for (const [id, frag] of pairs) into[id + '|' + frag] = (await notifCount(id, frag)).n; }
  const OPEN_FRAGS = ['مهلت حل را رد کرد', 'مهلت اولین پاسخ را رد کرد', 'اولین پاسخ را دیر داد', 'کمتر از ۴ ساعت تا مهلت حل دارد'];
  const OPEN_IDS = ['T-V397-DB', 'T-V397-OLD-DB', 'T-V397-FB-FRESH', 'T-V397-B-FRESH', 'T-V397-LF-CTRL'];
  const OPEN_PAIRS = [];
  OPEN_IDS.forEach(function(id){ OPEN_FRAGS.forEach(function(frag){ OPEN_PAIRS.push([id, frag]); }); });
  const SECOND_PAIRS = [['T-V397-RB-FRESH', 'با نقض SLA حل شد'], ['T-V397-RC-OK', 'با نقض SLA بسته شد']];
  await countAll(baseN, OPEN_PAIRS.concat(SECOND_PAIRS));
  const basePilotFirst = (await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد')).n;
  check('V397-5a baseline: no V397 notif yet for any fixture (load-time sweep ran before the fixtures existed); pilot T-1405-0001 first-breach baseline captured for the delta', Object.values(baseN).every(function(n){ return n === 0; }), 'base=' + JSON.stringify(baseN) + ' basePilotFirst=' + basePilotFirst);

  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V397-DB','T-V397-OLD-DB','T-V397-FB-FRESH','T-V397-B-FRESH','T-V397-LF-CTRL','T-V397-RB-FRESH','T-V397-RC-OK'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasDb = breached.indexOf('T-V397-DB') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V397-5 state: DB / OLD-DB (open, 6h past the resolve due, never answered) are breached; FB-FRESH (open, first due 6h past, never answered) is breached; B-FRESH (open, 6h past the resolve due, answered on time) is breached; LF-CTRL (open, first response 1h late) is breached; RB-FRESH (resolved 6h past the due, never answered) is breached; RC-OK (resolved on time, closed 100h after creation) stays ok; the breached set (what the «نقض SLA» queue + counts read) contains DB', ['T-V397-DB','T-V397-OLD-DB','T-V397-FB-FRESH','T-V397-B-FRESH','T-V397-LF-CTRL','T-V397-RB-FRESH'].every(function(id){ return st[id] === 'breached'; }) && st['T-V397-RC-OK'] === 'ok' && st._breachedHasDb === true, 'states=' + JSON.stringify(st));

  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterN = {};
  await countAll(afterN, OPEN_PAIRS.concat(SECOND_PAIRS));
  check('V397-6 sweep 1 (open notifs + regressions): one ticketSweeps() pushes exactly 1 breach notif for DB and for OLD-DB (v3.62 branch intact; OLD-DB breach: key is yesterday, so it does not guard today) with NO first-breach/late-first/warn notif for them, exactly 1 first-breach notif for FB-FRESH (v3.64 branch intact — the guard does not suppress a genuinely first-breach-only ticket) with NO breach/late-first/warn notif for it, exactly 1 breach notif for B-FRESH (v3.62 branch intact) with NO first-breach/late-first/warn notif for it, exactly 1 late-first notif for LF-CTRL (v3.76 branch intact) with NO breach/first-breach/warn notif for it, exactly 1 resolved-breach notif for RB-FRESH (v3.77 branch intact), NO notif for RC-OK (ok in state); warned >= 6 (the six fixture notifs)', sweep.warned >= 6 && ['T-V397-DB','T-V397-OLD-DB'].every(function(id){ return afterN[id + '|مهلت حل را رد کرد'] === 1 && afterN[id + '|مهلت اولین پاسخ را رد کرد'] === 0 && afterN[id + '|اولین پاسخ را دیر داد'] === 0 && afterN[id + '|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0; }) && afterN['T-V397-FB-FRESH|مهلت اولین پاسخ را رد کرد'] === 1 && afterN['T-V397-FB-FRESH|مهلت حل را رد کرد'] === 0 && afterN['T-V397-FB-FRESH|اولین پاسخ را دیر داد'] === 0 && afterN['T-V397-FB-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V397-B-FRESH|مهلت حل را رد کرد'] === 1 && afterN['T-V397-B-FRESH|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V397-B-FRESH|اولین پاسخ را دیر داد'] === 0 && afterN['T-V397-B-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V397-LF-CTRL|اولین پاسخ را دیر داد'] === 1 && afterN['T-V397-LF-CTRL|مهلت حل را رد کرد'] === 0 && afterN['T-V397-LF-CTRL|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V397-LF-CTRL|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V397-RB-FRESH|با نقض SLA حل شد'] === 1 && afterN['T-V397-RC-OK|با نقض SLA بسته شد'] === 0, 'sweep=' + JSON.stringify(sweep) + ' after=' + JSON.stringify(afterN));

  // ================= sweep 2 + sweep 3 (same day, no transitions) =================
  // DB / OLD-DB were notified 'breach:' on sweep 1 — a second sweep the same
  // day must NOT push a first-breach notif for them (pre-fix each gets one:
  // the breach branch is suppressed by its own per-day key and the chain
  // falls through to the first-breach branch). The pilot ticket T-1405-0001
  // is the same scenario in the seed data: the load-time sweep pushed its
  // 'breach:' notif today, so sweep 1 already pushed its first-breach
  // pre-fix — asserted as a delta from the baseline count.
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2N = {};
  await countAll(after2N, OPEN_PAIRS.concat(SECOND_PAIRS));
  const after2PilotFirst = (await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد')).n;
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3N = {};
  await countAll(after3N, OPEN_PAIRS.concat(SECOND_PAIRS));
  const after3PilotFirst = (await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد')).n;
  check('V397-6b THE BUG (second sweep, same day): a second ticketSweeps() pushes NO first-breach notif for DB or OLD-DB (the breach: key from sweep 1 guards the first-breach branch — pre-fix each gets 1 «مهلت اولین پاسخ را رد کرد» notif 60s after its «مهلت حل را رد کرد» notif); the pilot ticket T-1405-0001 gains NO first-breach notif over the baseline either (its load-time breach: notif guards it — pre-fix +1 on sweep 1); FB-FRESH still exactly 1 first-breach notif, B-FRESH still exactly 1 breach notif, LF-CTRL still exactly 1 late-first notif, RB-FRESH still exactly 1 resolved-breach notif, RC-OK still 0; a third sweep the same day still pushes nothing new (all counts unchanged — all per-day keys hold, pilot included)', after2N['T-V397-DB|مهلت اولین پاسخ را رد کرد'] === 0 && after2N['T-V397-OLD-DB|مهلت اولین پاسخ را رد کرد'] === 0 && after2PilotFirst === basePilotFirst && after2N['T-V397-FB-FRESH|مهلت اولین پاسخ را رد کرد'] === 1 && after2N['T-V397-B-FRESH|مهلت حل را رد کرد'] === 1 && after2N['T-V397-LF-CTRL|اولین پاسخ را دیر داد'] === 1 && after2N['T-V397-RB-FRESH|با نقض SLA حل شد'] === 1 && after2N['T-V397-RC-OK|با نقض SLA بسته شد'] === 0 && OPEN_PAIRS.concat(SECOND_PAIRS).every(function(p){ return after3N[p[0] + '|' + p[1]] === after2N[p[0] + '|' + p[1]]; }) && after3PilotFirst === after2PilotFirst, 'sweep2=' + JSON.stringify(sweep2) + ' after2=' + JSON.stringify(after2N) + ' after2PilotFirst=' + after2PilotFirst + ' basePilotFirst=' + basePilotFirst + ' sweep3=' + JSON.stringify(sweep3) + ' after3=' + JSON.stringify(after3N) + ' after3PilotFirst=' + after3PilotFirst);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= final: no console errors =================
  check('V397-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
