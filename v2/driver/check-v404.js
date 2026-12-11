// check-v404.js — v4.04 drivercheck (marker v4.04-FIRST-WARN-BREACH-GUARD):
// ticketSweeps() warned twice for the same ticket the same day: a ticket
// NEVER answered (first due 4h, resolve due 24h) whose first-response
// deadline passed got its «مهلت اولین پاسخ را رد کرد» notif today from the
// v3.64 first-breach branch; when its category was changed the same day
// (detail save / bulk apply / AI triage — ticketDue reads the category's
// slaFirstH live, so the first deadline jumps to the new window) with the
// new firstDue landing inside the <1h window, the chain reached the v3.67
// first-warn branch, which only checked its own 'first-warn:' key — never
// set for a ticket notified for a breach — and pushed a second «کمتر از ۱
// ساعت تا مهلت اولین پاسخ دارد» notif the same day, a warning AFTER the
// breach notif for the same first-response SLA (the same class of bug as
// the v3.97-DOUBLE-BREACH-FIRST-GUARD and v3.98-DOUBLE-BREACH-LATE-FIRST-
// GUARD fixes, which guarded the first-breach and late-first branches the
// symmetric way, and the v4.01-BREACH-FIRST-LATE-GUARD fix, which guarded
// the breach branch against first-breach/late-first keys). The same for a
// doubly-breached ticket whose «مهلت حل را رد کرد» notif came from the
// v3.62 breach branch: after the same category change the first-warn
// branch fired too (the breach branch never fires for it again — the
// v3.97 guard suppresses the first-breach branch, not the first-warn
// branch). The fix adds five guards to the first-warn branch:
// stats.slaWarned['first-breach:' + t.id] !== today &&
// stats.slaWarned['breach:' + t.id] !== today &&
// stats.slaWarned['resolved-breach:' + t.id] !== today &&
// stats.slaWarned['closed-breach:' + t.id] !== today &&
// stats.slaWarned['closed-resolved-breach:' + t.id] !== today.
// The 'late-first:' key is deliberately NOT required — it needs
// firstResponseAt, which this branch requires empty and no code ever
// clears (the same reason the first-breach branch omits it). The v4.01
// design statement that warnings «do NOT guard» runs the other way — a
// warning never suppresses a breach notif — but a breach notif DOES
// suppress a later warning about the same SLA.
// HARNESS: supervisor login, tc-saman fixtures (first 4h, resolve 24h),
// saved to the server like v401, 5s pull + 60s sweep timer stopped after
// login, direct ticketSweeps() calls — the notif is checked by direct sweeps.
//   A: FW-DB — open, tc-saman, created 7.5h ago, NEVER answered (first due
//      ~-3.5h, resolve due ~+16.5h) -> sweep 1 pushes exactly 1
//      'first-breach:' notif; the ticket's category is then changed the
//      same day to tc-training (first 8h, resolve 72h — the new firstDue
//      lands ~+30min ahead) and sweep 2 pushes NO first-warn notif (THE
//      BUG: pre-fix 1 «کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد»).
//   B: FW-B-DB — open, tc-saman, created 7.5h ago, NEVER answered, manual
//      slaResolveDue = createdAt+1h (resolve due ~-6.5h, first due ~-3.5h)
//      -> sweep 1 pushes exactly 1 'breach:' notif (the v3.97 guard keeps
//      the first-breach branch silent); category changed the same day to
//      tc-training (manual resolve due stays past; new firstDue ~+30min
//      ahead) and sweep 2 pushes NO first-warn notif (THE BUG: pre-fix 1
//      «کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد»). The 'breach:' key from
//      sweep 1 guards the first-warn branch.
//   C: FW-FRESH — open, tc-saman, created 3.5h ago, NEVER answered (first
//      due ~+30min, resolve due ~+20.5h) -> sweep 1 pushes exactly 1
//      'first-warn:' notif (regression: the v3.67 branch is intact —
//      the guard must not suppress a genuinely first-warn-only ticket,
//      no breach key is ever set for it); sweep 2 pushes nothing.
//   D: FB-FRESH — open, tc-saman, created 10h ago, NEVER answered (first
//      due ~-6h, resolve due ~+14h) -> sweep 1 pushes exactly 1
//      'first-breach:' notif (regression: the v3.64 branch is intact);
//      sweep 2 pushes nothing.
//   E: FW-YDAY — open, tc-training, created 7.5h ago, NEVER answered
//      (first due ~+30min, resolve due ~+64.5h), 'first-breach:' key
//      pre-set to YESTERDAY -> sweep 1 pushes exactly 1 'first-warn:'
//      notif (yesterday's key does not guard); sweep 2 pushes nothing.
//   F: W-FRESH — open, tc-saman, created 21h ago, NEVER answered (first
//      due ~-17h, resolve due ~+3h) -> sweep 1 pushes exactly 1 <4h
//      resolve warn (regression: the resolve-warn branch is intact);
//      sweep 2 pushes exactly 1 'first-breach:' notif (the warn key is a
//      warning, not a breach key — the v3.67 deferral survives).
//   (No pilot-ticket delta: the seed ticket T-1405-0001 was never answered,
//    so it cannot reach the late-first branch; the DB fixtures carry the
//    bug scenario.)
// Pre-fix: V404-0 fails (version 4.03 + old counts) + V404-0b fails
// (version) + V404-0c fails (marker absent) + V404-6b fails (FW-DB +
// FW-B-DB get a first-warn notif on sweep 2) = 8/12.
// Post-fix pre-bump: 10/12 (only V404-0 + V404-0b fail — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 4.04).
// Writes v404-results.json + v404-console.log
// Usage: EXPECTED_VER=4.04 bash v2/driver/run-one.sh v404 check-v404.js profile-v404
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v404');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.04';
const LOG = OUT + '/v404-console.log';
const JSON_OUT = OUT + '/v404-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const CAT2 = 'tc-training'; // first 8h, resolve 72h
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
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||'', closedAt:d.closedAt||'', cat:d.categoryId||'', due:d.slaResolveDue||''});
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
  { id: 'T-V404-FW-DB', code: 'T-V404-FW-DB', ageH: 7.5, cat: CAT, status: 'open' },
  { id: 'T-V404-FW-B-DB', code: 'T-V404-FW-B-DB', ageH: 7.5, cat: CAT, dueH: 1, status: 'open' },
  { id: 'T-V404-FW-FRESH', code: 'T-V404-FW-FRESH', ageH: 3.5, cat: CAT, status: 'open' },
  { id: 'T-V404-FB-FRESH', code: 'T-V404-FB-FRESH', ageH: 10, cat: CAT, status: 'open' },
  { id: 'T-V404-FW-YDAY', code: 'T-V404-FW-YDAY', ageH: 7.5, cat: CAT2, status: 'open' },
  { id: 'T-V404-W-FRESH', code: 'T-V404-W-FRESH', ageH: 21, cat: CAT, status: 'open' },
];
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V404-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.04-FIRST-WARN-BREACH-GUARD';
  const oldMarker397 = tpl.split('v3.97-DOUBLE-BREACH-FIRST-GUARD').length - 1;
  const oldMarker398 = tpl.split('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD').length - 1;
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker400 = tpl.split('v4.00-FIRST-BREACH-LATE-FIRST-GUARD').length - 1;
  const oldMarker395 = tpl.split('v3.95-REOPEN-OPEN-BREACH-GUARD').length - 1;
  const oldMarker394 = tpl.split('v3.94-REOPEN-RESOLVED-BREACH-GUARD-2').length - 1;
  const oldMarker392r = tpl.split('v3.92-REOPEN-RESOLVED-BREACH-GUARD').length - 1;
  const oldMarker392c = tpl.split('v3.92-REOPEN-CLOSED-BREACH-GUARD-3').length - 1;
  const oldMarker391 = tpl.split('v3.91-REOPEN-CLOSED-BREACH-GUARD-2').length - 1;
  const oldMarker389 = tpl.split('v3.89-REOPEN-FIRST-BREACH-GUARD').length - 1;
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
  const oldMarker401 = tpl.split('v4.01-BREACH-FIRST-LATE-GUARD').length - 1;
  const oldMarker403 = tpl.split('v4.03-FOLLOWUP-NOTIF').length - 1;
  check('V404-0 built HTML shows ' + EXPECTED_VER + '; v3.97-DOUBLE-BREACH-FIRST-GUARD 5x (own branch + cited in the v3.98 marker comment + cited in the v4.00 marker comment + cited in the v4.01 marker comment + cited in the v4.04 marker comment), v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD 4x (own branch + cited in the v4.00 marker comment + cited in the v4.01 marker comment + cited in the v4.04 marker comment), v4.00-FIRST-BREACH-LATE-FIRST-GUARD once (own branch), v3.95-REOPEN-OPEN-BREACH-GUARD 4x (own branches + cited in the v3.97 marker comment), v3.94-REOPEN-RESOLVED-BREACH-GUARD-2 once, v3.92-REOPEN-RESOLVED-BREACH-GUARD twice (own branch + cited in the v3.94 marker comment), v3.92-REOPEN-CLOSED-BREACH-GUARD-3 once (own branch), v3.91-REOPEN-CLOSED-BREACH-GUARD-2 4x (own branch + cited in both v3.92 marker comments + cited in the v3.94 marker comment), v3.89-REOPEN-FIRST-BREACH-GUARD 8x (own branch + cited in the three v3.95 marker comments + cited in the v3.97 marker comment + cited in the v3.98 marker comment + cited in the v4.00 marker comment + cited in the v4.01 marker comment), v3.88-REOPEN-BREACH-GUARD 9x (own branch + cited in the v3.89 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment + cited in the v3.98 marker comment + cited in the v4.00 marker comment + cited in the v4.01 marker comment), v3.86-REOPEN-CLOSED-LATE-FIRST-GUARD thrice (own branch + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.85-REOPEN-CLOSED-BREACH-GUARD 7x (own branch + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited twice in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment), v3.83-REOPEN-LATE-FIRST-GUARD 5x (own branch + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment), v3.82-CLOSED-RESOLVED-BREACH-NOTIF 11x (branch + helper + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in the v3.92 closed-resolved marker comment + cited in the v3.94 marker comment + cited in the v3.95 closed-resolved marker comment), v3.80-CLOSED-LATE-RESOLVE twice (own branch + cited in the v3.89 marker comment), v3.79-CLOSED-BREACH-NOTIF 10x (own branch + cited in the v3.82 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.91 marker comment + cited in both v3.92 marker comments + cited in the v3.95 closed marker comment), v3.77-RESOLVED-BREACH-NOTIF 9x (own branch + cited in the v3.82 marker comment + cited in the v3.83 marker comment + cited in the v3.85 marker comment + cited in the v3.86 marker comment + cited in the v3.88 marker comment + cited in the v3.89 marker comment + cited in the v3.92 resolved marker comment + cited in the v3.94 marker comment + cited in the v3.95 resolved marker comment), v3.76-LATE-FIRST-NOTIF 7x (own branch + cited in the three v3.95 marker comments + cited in the v3.98 marker comment + cited in the v4.00 marker comment + cited in the v4.01 marker comment), v3.74-LATE-FIRST once, v3.73-RESOLVED-NO-DATE once, v3.71-SWEEP-BOOT once, v3.70-SWEEP-PERIODIC 4x (two own-branch comments + cited in the v3.97 marker comment + cited in the v3.98 marker comment), v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN twice (own branch + cited in the v4.04 marker comment), v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF 9x (own branch + cited in the v3.89 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment + cited in the v4.00 marker comment + cited in the v4.01 marker comment + cited in the v4.04 marker comment), v3.62-SLA-BREACH-NOTIF 9x (own branch + cited in the v3.88 marker comment + cited in the three v3.95 marker comments + cited in the v3.97 marker comment + cited in the v3.98 marker comment + cited in the v4.01 marker comment + cited in the v4.04 marker comment), v4.01-BREACH-FIRST-LATE-GUARD twice (own branch + cited in the v4.04 marker comment), v4.03-FOLLOWUP-NOTIF once (own branch)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker397 === 5 && oldMarker398 === 4 && oldMarker400 === 1 && oldMarker395 === 4 && oldMarker394 === 1 && oldMarker392r === 2 && oldMarker392c === 1 && oldMarker391 === 4 && oldMarker389 === 8 && oldMarker388 === 9 && oldMarker386 === 3 && oldMarker385 === 7 && oldMarker383 === 5 && oldMarker382 === 11 && oldMarker380 === 2 && oldMarker379 === 10 && oldMarker377 === 9 && oldMarker376 === 7 && oldMarker374 === 1 && oldMarker373 === 1 && oldMarker371 === 1 && oldMarker370 === 4 && oldMarker368 === 1 && oldMarker367 === 2 && oldMarker365 === 1 && oldMarker364 === 9 && oldMarker362 === 9 && oldMarker401 === 2 && oldMarker403 === 1, 'old397=' + oldMarker397 + ' old398=' + oldMarker398 + ' old400=' + oldMarker400 + ' old395=' + oldMarker395 + ' old394=' + oldMarker394 + ' old392r=' + oldMarker392r + ' old392c=' + oldMarker392c + ' old391=' + oldMarker391 + ' old389=' + oldMarker389 + ' old388=' + oldMarker388 + ' old386=' + oldMarker386 + ' old385=' + oldMarker385 + ' old383=' + oldMarker383 + ' old382=' + oldMarker382 + ' old380=' + oldMarker380 + ' old379=' + oldMarker379 + ' old377=' + oldMarker377 + ' old376=' + oldMarker376 + ' old374=' + oldMarker374 + ' old373=' + oldMarker373 + ' old371=' + oldMarker371 + ' old370=' + oldMarker370 + ' old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362 + ' old401=' + oldMarker401 + ' old403=' + oldMarker403);
  check('V404-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker appears ONCE in the template by design: on the first-warn
  // branch line inside ticketSweeps (the line carries the five new guards +
  // its own 'first-warn:' key + firstDue - now < 3600000). Pre-fix it is 0.
  const atSweep = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atSweep);
  let mOk = markerCount === 1;
  let mPos = tpl.indexOf(marker);
  if (mPos < atSweep || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf("stats.slaWarned['first-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['resolved-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['closed-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['closed-resolved-breach:' + t.id] !== today") < 0 || ml.indexOf("stats.slaWarned['first-warn:' + t.id] !== today") < 0 || ml.indexOf('firstDue - now < 3600000') < 0) mOk = false;
  check('V404-0c marker v4.04-FIRST-WARN-BREACH-GUARD once in template, inside ticketSweeps, on the first-warn branch line: the marker line carries the five new guards stats.slaWarned[\'first-breach:\' + t.id] !== today + stats.slaWarned[\'breach:\' + t.id] !== today + stats.slaWarned[\'resolved-breach:\' + t.id] !== today + stats.slaWarned[\'closed-breach:\' + t.id] !== today + stats.slaWarned[\'closed-resolved-breach:\' + t.id] !== today + its own first-warn key + firstDue - now < 3600000', mOk, 'markerTpl=' + markerCount);
  // ================= connect + login =================
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V404-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V404-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V404-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  // Stop the 5s pull + the 60s sweep timer BEFORE injecting fixtures, so
  // no background pass can push a notif for them before the baseline
  // (the pull would also revert the injected fixtures, not on the server yet).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  // ================= fixtures (as sup) =================
  // Upsert the six fixture tickets with FRESH ages (a re-run on the same
  // seeded server resets them), clear any stale V404 notifs + slaWarned
  // keys from an earlier run in this profile, then pre-set FW-YDAY's
  // 'first-breach:' key to YESTERDAY (it was first-breach-notified
  // yesterday — the guard must not suppress today).
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v404 (' + d.id + ')', desc: 'فیکسچر درایور v404', type: 'incident', categoryId: d.cat, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.dueH !== null && d.dueH !== undefined) base.slaResolveDue = new Date(now - (d.ageH - d.dueH) * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaResolveDue = base.slaResolveDue || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V404') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V404-FW-DB','T-V404-FW-B-DB','T-V404-FW-FRESH','T-V404-FB-FRESH','T-V404-FW-YDAY','T-V404-W-FRESH'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; delete stats.slaWarned['late-first:' + id]; delete stats.slaWarned['resolved-breach:' + id]; delete stats.slaWarned['closed-breach:' + id]; delete stats.slaWarned['closed-resolved-breach:' + id]; }); stats.slaWarned['first-breach:T-V404-FW-YDAY'] = new Date(now - 86400000).toISOString().slice(0, 10); /* FW-YDAY was first-breach-notified yesterday — the guard must not suppress today */ }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, firstLate: !!t.firstResponseAt && new Date(t.firstResponseAt).getTime() > ticketDue(t,'first'), firstDueMin: Math.round((ticketDue(t,'first') - Date.now())/60000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), cat: t.categoryId || ''} : {found:false};
    });
    out._oldDayKey = (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['first-breach:T-V404-FW-YDAY'] || '') : '';
    out._yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    out._today = new Date().toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V404-4 fixtures: 6 tickets on the server (assignee OP1) with the right SLA math — FW-DB open, NEVER answered (firstLate false, first due ~-210min, resolve due ~+16.5h, cat tc-saman); FW-B-DB open, NEVER answered (firstLate false, first due ~-210min, resolve due ~-6.5h, manual slaResolveDue set, cat tc-saman); FW-FRESH open, NEVER answered (firstLate false, first due ~+30min, resolve due ~+20.5h, cat tc-saman); FB-FRESH open, NEVER answered (firstLate false, first due ~-360min, resolve due ~+14h, cat tc-saman); FW-YDAY open, NEVER answered (firstLate false, first due ~+30min, resolve due ~+64.5h, cat tc-training); W-FRESH open, NEVER answered (firstLate false, first due ~-1020min, resolve due ~+3h, cat tc-saman); FW-YDAY first-breach: key pre-set to yesterday', (function(){
    const specs = [
      ['T-V404-FW-DB', 'open', false, [-240, -180], [15, 18], 'open', '', '', '', 'tc-saman', ''],
      ['T-V404-FW-B-DB', 'open', false, [-240, -180], [-8, -5], 'open', '', '', '', 'tc-saman', 'X'],
      ['T-V404-FW-FRESH', 'open', false, [15, 45], [19, 22], 'open', '', '', '', 'tc-saman', ''],
      ['T-V404-FB-FRESH', 'open', false, [-390, -330], [13, 15], 'open', '', '', '', 'tc-saman', ''],
      ['T-V404-FW-YDAY', 'open', false, [15, 45], [63, 66], 'open', '', '', '', 'tc-training', ''],
      ['T-V404-W-FRESH', 'open', false, [-1050, -990], [2, 4], 'open', '', '', '', 'tc-saman', ''],
    ];
    const bad = [];
    specs.forEach(function(s){
      const f = fx[s[0]], sv = srvFx[s[0]];
      const has = function(v, want){ return want === 'X' ? v !== '' : v === ''; };
      const ok = f.found === true && f.status === s[1] && f.firstLate === s[2] && f.firstDueMin >= s[3][0] && f.firstDueMin <= s[3][1] && f.dueInH >= s[4][0] && f.dueInH <= s[4][1] && f.cat === s[9] && sv.found === true && sv.status === s[5] && has(sv.firstResponseAt, s[6]) && has(sv.resolvedAt, s[7]) && has(sv.closedAt, s[8]) && sv.cat === s[9] && has(sv.due, s[10]);
      if (!ok) bad.push(s[0]);
    });
    return fx._oldDayKey === fx._yesterday && bad.length === 0;
  })(), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status + '/cat=' + srvFx[k].cat + '/due=' + (srvFx[k].due ? 'Y' : '-') + '/first=' + (srvFx[k].firstResponseAt ? 'Y' : '-') + '/res=' + (srvFx[k].resolvedAt ? 'Y' : '-') + '/cl=' + (srvFx[k].closedAt ? 'Y' : '-'); }).join(' '));
  // ================= baseline notifs (timers already stopped) =================
  const baseN = {};
  async function countAll(into, pairs) { for (const [id, frag] of pairs) into[id + '|' + frag] = (await notifCount(id, frag)).n; }
  const FRAGS = ['مهلت حل را رد کرد', 'مهلت اولین پاسخ را رد کرد', 'اولین پاسخ را دیر داد', 'کمتر از ۴ ساعت تا مهلت حل دارد', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'];
  const IDS = ['T-V404-FW-DB', 'T-V404-FW-B-DB', 'T-V404-FW-FRESH', 'T-V404-FB-FRESH', 'T-V404-FW-YDAY', 'T-V404-W-FRESH'];
  const PAIRS = [];
  IDS.forEach(function(id){ FRAGS.forEach(function(frag){ PAIRS.push([id, frag]); }); });
  await countAll(baseN, PAIRS);
  check('V404-5a baseline: no V404 notif yet for any fixture (load-time sweep ran before the fixtures existed)', Object.values(baseN).every(function(n){ return n === 0; }), 'base=' + JSON.stringify(baseN));
  // ================= state regression (v3.74 still holds) =================
  const st = await evj(`(function(){
    var out = {};
    ['T-V404-FW-DB','T-V404-FW-B-DB','T-V404-FW-FRESH','T-V404-FB-FRESH','T-V404-FW-YDAY','T-V404-W-FRESH'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? ticketSlaState(t) : '?';
    });
    var breached = tickets.filter(function(t){ return ticketSlaState(t) === 'breached'; }).map(function(t){ return t.id; });
    out._breachedHasDb = breached.indexOf('T-V404-FW-DB') >= 0;
    out._breachedN = breached.length;
    return JSON.stringify(out);
  })()`);
  check('V404-5 state: FW-DB (open, first due 3.5h past, never answered) is breached; FW-B-DB (open, resolve due 6.5h past, never answered) is breached; FW-FRESH (open, first due 30min ahead, never answered) is ok; FB-FRESH (open, first due 6h past, never answered) is breached; FW-YDAY (open, first due 30min ahead, never answered) is ok; W-FRESH (open, first due 17h past, never answered) is breached; the breached set (what the «نقض SLA» queue + counts read) contains FW-DB', ['T-V404-FW-DB','T-V404-FW-B-DB','T-V404-FB-FRESH','T-V404-W-FRESH'].every(function(id){ return st[id] === 'breached'; }) && st['T-V404-FW-FRESH'] === 'ok' && st['T-V404-FW-YDAY'] === 'ok' && st._breachedHasDb === true, 'states=' + JSON.stringify(st));
  // ================= sweep 1 (fixtures as injected) =================
  const sweep = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const afterN = {};
  await countAll(afterN, PAIRS);
  check('V404-6 sweep 1 (open notifs + regressions): one ticketSweeps() pushes exactly 1 first-breach notif for FW-DB (v3.64 branch intact — never answered, first due 3.5h past, resolve due still in future) with NO breach/late-first/warn notif for it, exactly 1 breach notif for FW-B-DB (v3.62 branch intact — manual resolve due 6.5h past; the v3.97 guard keeps its first-breach branch silent) with NO first-breach/late-first/warn notif for it, exactly 1 first-warn notif for FW-FRESH (v3.67 branch intact — genuinely first-warn-only, no breach key ever set) with NO breach/first-breach/late-first/resolve-warn notif for it, exactly 1 first-breach notif for FB-FRESH (v3.64 branch intact) with NO breach/late-first/warn notif for it, exactly 1 first-warn notif for FW-YDAY (v3.67 branch intact — yesterday\'s first-breach: key does not guard today) with NO breach/first-breach/late-first/resolve-warn notif for it, exactly 1 resolve warn for W-FRESH (resolve-warn branch intact — resolve due 3h ahead) with NO breach/first-breach/late-first/first-warn notif for it; warned >= 6 (the six fixture notifs)', sweep.warned >= 6 && afterN['T-V404-FW-DB|مهلت اولین پاسخ را رد کرد'] === 1 && afterN['T-V404-FW-DB|مهلت حل را رد کرد'] === 0 && afterN['T-V404-FW-DB|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-FW-DB|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V404-FW-DB|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0 && afterN['T-V404-FW-B-DB|مهلت حل را رد کرد'] === 1 && afterN['T-V404-FW-B-DB|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V404-FW-B-DB|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-FW-B-DB|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V404-FW-B-DB|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0 && afterN['T-V404-FW-FRESH|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 1 && afterN['T-V404-FW-FRESH|مهلت حل را رد کرد'] === 0 && afterN['T-V404-FW-FRESH|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V404-FW-FRESH|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-FW-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V404-FB-FRESH|مهلت اولین پاسخ را رد کرد'] === 1 && afterN['T-V404-FB-FRESH|مهلت حل را رد کرد'] === 0 && afterN['T-V404-FB-FRESH|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-FB-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V404-FB-FRESH|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0 && afterN['T-V404-FW-YDAY|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 1 && afterN['T-V404-FW-YDAY|مهلت حل را رد کرد'] === 0 && afterN['T-V404-FW-YDAY|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V404-FW-YDAY|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-FW-YDAY|کمتر از ۴ ساعت تا مهلت حل دارد'] === 0 && afterN['T-V404-W-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 1 && afterN['T-V404-W-FRESH|مهلت حل را رد کرد'] === 0 && afterN['T-V404-W-FRESH|مهلت اولین پاسخ را رد کرد'] === 0 && afterN['T-V404-W-FRESH|اولین پاسخ را دیر داد'] === 0 && afterN['T-V404-W-FRESH|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0, 'sweep=' + JSON.stringify(sweep) + ' after=' + JSON.stringify(afterN));
  // ================= sweep 2 + sweep 3 (same day, after category change) =================
  // Change FW-DB + FW-B-DB to tc-training the same day (the same change
  // the detail save / bulk apply / AI triage make: categoryId moves, so
  // ticketDue reads the new 8h first window and the new firstDue lands
  // ~+30min ahead): their first-response deadline is now in the future,
  // so the chain reaches the v3.67 first-warn branch on sweep 2. The
  // first-breach: key (FW-DB) and the breach: key (FW-B-DB) from sweep 1
  // must guard it (pre-fix each gets 1 «کمتر از ۱ ساعت تا مهلت اولین
  // پاسخ دارد» notif after its breach notif). The transition is verified
  // inside the V404-6b check below (server categoryId + firstDueMin +
  // keys in its extras), so a failed transition fails loudly instead of
  // silently passing pre-fix.
  await ev(`(function(){
    ['T-V404-FW-DB','T-V404-FW-B-DB'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      if (!t) return;
      ticketHist(t, 'دسته از «سامان شهر» به «آموزش» تغییر کرد');
      t.categoryId = ${J(CAT2)};
      t.updatedAt = new Date().toISOString();
    });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const chgFx = {};
  for (const id of ['T-V404-FW-DB', 'T-V404-FW-B-DB']) chgFx[id] = await serverRec('tickets', id);
  const chgKeys = await evj(`(function(){
    var out = {};
    ['T-V404-FW-DB','T-V404-FW-B-DB'].forEach(function(id){
      var t = tickets.find(function(x){ return x.id === id; });
      out[id] = t ? {cat: t.categoryId || '', firstDueMin: Math.round((ticketDue(t,'first') - Date.now())/60000), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), fbKey: (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['first-breach:' + id] || '') : '', bKey: (typeof stats !== 'undefined' && stats.slaWarned) ? (stats.slaWarned['breach:' + id] || '') : ''} : {cat:'', firstDueMin:0, dueInH:0, fbKey:'', bKey:''};
    });
    out._today = new Date().toISOString().slice(0, 10);
    return JSON.stringify(out);
  })()`);
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2N = {};
  await countAll(after2N, PAIRS);
  // A third sweep the same day pushes nothing new anywhere (once-a-day keys).
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after3N = {};
  await countAll(after3N, PAIRS);
  check('V404-6b THE BUG (second sweep, same day, after category change): a second ticketSweeps() pushes NO first-warn notif for FW-DB or FW-B-DB (the first-breach: key from sweep 1 guards the first-warn branch for FW-DB — pre-fix it gets 1 «کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد» notif after its «مهلت اولین پاسخ را رد کرد» notif, once its category changes to tc-training and the new firstDue lands ~+30min ahead; the breach: key from sweep 1 guards it for FW-B-DB — pre-fix it gets 1 «کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد» notif after its «مهلت حل را رد کرد» notif); the transition itself is verified here too (FW-DB + FW-B-DB categoryId tc-training on the server, firstDueMin ~+30min, first-breach: key still today for FW-DB, breach: key still today for FW-B-DB); W-FRESH gets exactly 1 first-breach notif on sweep 2 (the warn key is a warning, not a breach key — the v3.67 deferral survives) and its resolve warn stays 1; FW-FRESH still exactly 1 first-warn notif, FB-FRESH still exactly 1 first-breach notif, FW-YDAY still exactly 1 first-warn notif; a third sweep the same day still pushes nothing new (all counts unchanged — all per-day keys hold)', ['T-V404-FW-DB','T-V404-FW-B-DB'].every(function(id){ return chgFx[id].found === true && chgFx[id].cat === 'tc-training' && chgKeys[id].cat === 'tc-training' && chgKeys[id].firstDueMin >= 15 && chgKeys[id].firstDueMin <= 45; }) && chgKeys['T-V404-FW-DB'].fbKey === chgKeys._today && chgKeys['T-V404-FW-B-DB'].bKey === chgKeys._today && after2N['T-V404-FW-DB|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0 && after2N['T-V404-FW-B-DB|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 0 && after2N['T-V404-FW-DB|مهلت اولین پاسخ را رد کرد'] === 1 && after2N['T-V404-FW-B-DB|مهلت حل را رد کرد'] === 1 && after2N['T-V404-W-FRESH|مهلت اولین پاسخ را رد کرد'] === 1 && after2N['T-V404-W-FRESH|کمتر از ۴ ساعت تا مهلت حل دارد'] === 1 && after2N['T-V404-FW-FRESH|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 1 && after2N['T-V404-FB-FRESH|مهلت اولین پاسخ را رد کرد'] === 1 && after2N['T-V404-FW-YDAY|کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد'] === 1 && PAIRS.every(function(p){ return after3N[p[0] + '|' + p[1]] === after2N[p[0] + '|' + p[1]]; }), 'changed=' + JSON.stringify(chgFx) + ' keys=' + JSON.stringify(chgKeys) + ' sweep2=' + JSON.stringify(sweep2) + ' after2=' + JSON.stringify(after2N) + ' sweep3=' + JSON.stringify(sweep3) + ' after3=' + JSON.stringify(after3N));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  // ================= final: no console errors =================
  check('V404-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
