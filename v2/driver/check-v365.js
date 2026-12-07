// check-v365.js — v3.65 drivercheck (marker v3.65-SWEEP-BADGES):
// ticketSweeps() (v2/work/template-v2.html, ~line 10486) closes resolved
// tickets and warns/breaches open ones — but its tail
//   if (closed || warned) { store.save(); if (view === 'tickets') renderTicketList(); }
// never called updateNotifBadges(). The warn/breach half was covered by
// accident: pushNotif (line ~7145) refreshes the badges itself. The
// auto-close half was not: a sweep that only closes (closed>0, warned=0)
// runs no pushNotif at all, and renderTicketList never calls
// updateNotifBadges, so #ticketBadge kept the pre-sweep open count. In a
// mixed sweep the mid-loop pushNotif refreshes the badge BEFORE the later
// closes in the same loop, so closes after it were uncovered too. This
// cycle adds one updateNotifBadges() at the end of that branch (same one
// save + one render + badge refresh). V365-6 is the check that proves the
// bug pre-fix (pure auto-close sweep leaves a corrupted #ticketBadge
// untouched and calls updateNotifBadges 0 times); V365-7 proves the mixed
// sweep (warn refreshes mid-loop, the final refresh covers the closes
// after it — 2 refresh calls, not 1).
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so all
// fixtures are visible). Fixtures are injected locally with createdAt ages
// chosen against tc-software (slaFirstH 4h, slaResolveH 24h): AUTOCLOSE
// (open, then resolved 5 days ago by the check step — default
// autoCloseDays 4), OK created 1h ago (resolve due in ~23h, nothing
// fires), PEND status pending, pendingSince 48h ago, created 48h ago
// (ticketDue adds the 48h pending pause, so first due is ~4h away and
// resolve due ~24h away), WARN created 22h ago (resolve due in ~2h, <4h
// warn fires), answered 1h after creation so its first-response SLA is
// satisfied, AUTOCLOSE2 like AUTOCLOSE. The pilot seed also leaves T-P01
// (status new, tc-hardware, created 2026-11-10, never answered): the
// load-time sweep sets its resolve-breach key, so the first explicit
// sweep takes its first-breach branch — a BURN sweep runs first to
// exhaust that once-a-day notif, so sweep 1 is a pure auto-close sweep
// (warned==0). The badge proof corrupts #ticketBadge to a bogus value
// ('۹۹۹') right before the sweep: pre-fix the sweep leaves it bogus,
// post-fix it shows the true live open count. A spy wrapper around
// updateNotifBadges counts refresh calls during each sweep (pre-fix:
// pure 0, mixed 1; post-fix: pure >=1, mixed 2). ticketSweeps() is
// called directly in-page (the U21 pattern) so the load-time sweep is
// not needed. The 5s periodic pull is stopped after the baseline so no
// background refresh can interfere; it is restarted at the end.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.65).
// Writes v365-results.json + v365-console.log
// Usage: EXPECTED_VER=3.64 bash v2/driver/run-one.sh v365 check-v365.js profile-v365
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v365');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.65';
const LOG = OUT + '/v365-console.log';
const JSON_OUT = OUT + '/v365-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const RQ = 'U-P023'; // pilot requester (v242 fixture style)
const CAT = 'tc-software'; // slaFirstH 4h, slaResolveH 24h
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
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'',
      requesterId:d.requesterId||'', createdAt:d.createdAt||''});
  })()`);
}

// #ticketBadge as the user sees it: visible text (Persian digits) + parsed count.
// NOTE: the badge stays empty until the first updateNotifBadges() (v334
// lesson) — badgeNow() syncs first, badgeVal() reads raw (so a missing
// refresh in the action under test is caught).
async function ticketBadgeVal() {
  return evj(`(function(){
    var b=document.getElementById('ticketBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function ticketBadgeNow() {
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  return ticketBadgeVal();
}
async function openCount() {
  return evj(`(function(){ return JSON.stringify({n: scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length}); })()`);
}
async function unreadCount() {
  return evj(`(function(){ return JSON.stringify({n: unreadNotifCount()}); })()`);
}

// Notifs mentioning one fixture ticket (by code + text fragment).
async function notifCount(code, frag) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(code)})>=0 && (n.text||'').indexOf(${J(frag)})>=0; });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}

// Spy: count updateNotifBadges() calls during a sweep. Installed on
// window so the page's own callers (pushNotif, the sweep tail) go through it.
async function installSpy() {
  await ev(`(function(){
    window.__origUB = window.updateNotifBadges;
    window.__ubCalls = 0;
    window.updateNotifBadges = function(){ window.__ubCalls++; return window.__origUB(); };
    return 'ok'; })()`);
}
async function resetSpy() {
  await ev(`(function(){ window.__ubCalls = 0; return 'ok'; })()`);
}
async function ubCalls() {
  return evj(`(function(){ return JSON.stringify({n: window.__ubCalls || 0}); })()`);
}
async function restoreSpy() {
  await ev(`(function(){ if (window.__origUB) window.updateNotifBadges = window.__origUB; return 'ok'; })()`);
}
// Corrupt #ticketBadge to a bogus value the sweep must repair.
async function corruptBadge() {
  await ev(`(function(){ var b=document.getElementById('ticketBadge'); if(b){ b.textContent='۹۹۹'; b.style.display=''; } return 'ok'; })()`);
}

const FIX = [
  { id: 'T-V365-AUTOCLOSE', code: 'T-V365-AUTOCLOSE', ageH: 1, status: 'open' },
  { id: 'T-V365-OK', code: 'T-V365-OK', ageH: 1, status: 'open' },
  { id: 'T-V365-PEND', code: 'T-V365-PEND', ageH: 48, status: 'pending' },
];
const FIX2 = [
  { id: 'T-V365-WARN', code: 'T-V365-WARN', ageH: 22, status: 'open' },
  { id: 'T-V365-AUTOCLOSE2', code: 'T-V365-AUTOCLOSE2', ageH: 1, status: 'open' },
];

async function injectFixtures(defs) {
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(defs)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v365 (' + d.id + ')', desc: 'فیکسچر درایور v365', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.status === 'pending') base.pendingSince = created;
      // WARN was answered 1h after creation (first response given, so no
      // first-breach for it) but its resolve due is still ~2h away.
      if (d.id === 'T-V365-WARN') base.firstResponseAt = new Date(now - (d.ageH - 1) * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V365') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V365-AUTOCLOSE','T-V365-OK','T-V365-PEND','T-V365-WARN','T-V365-AUTOCLOSE2'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V365-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.65-SWEEP-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  const oldMarker359 = tpl.split('v3.59-AD-BADGES').length - 1;
  const oldMarker358 = tpl.split('v3.58-TRIAGE-BADGES').length - 1;
  const oldMarker356 = tpl.split('v3.56-IMPORT-BADGES').length - 1;
  const oldMarker355 = tpl.split('v3.55-MYUNIT-BADGES').length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V365-0 built HTML shows ' + EXPECTED_VER + '; v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once, v3.59-AD-BADGES once, v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker364 === 1 && oldMarker362 === 1 && oldMarker359 === 1 && oldMarker358 === 1 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old364=' + oldMarker364 + ' old362=' + oldMarker362 + ' old359=' + oldMarker359 + ' old358=' + oldMarker358 + ' old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V365-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and the
  // next top-level function ticketAutoCloseSweep), right next to the tail
  // updateNotifBadges() in the `if (closed || warned)` branch. Pre-fix
  // this is 0 — the marker check itself fails pre-fix, as expected;
  // V365-6 is the bug proof.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const tailIf = atFn >= 0 ? tpl.indexOf('if (closed || warned)', atFn) : -1;
  const tailUb = tailIf >= 0 ? tpl.indexOf('updateNotifBadges();', tailIf) : -1;
  check('V365-0c marker v3.65-SWEEP-BADGES once in template, inside ticketSweeps next to the tail updateNotifBadges() in the `if (closed || warned)` branch', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && tailIf > atFn && tailIf < atEnd && tailUb > tailIf && tailUb < atEnd && Math.abs(m1 - tailUb) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' tailUbInSweeps=' + (tailUb > tailIf && tailUb < atEnd) + ' dist=' + Math.abs(m1 - tailUb));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V365-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V365-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V365-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  await injectFixtures(FIX);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, sla:ticketSlaState(t), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), firstDueInH: Math.round((ticketDue(t,'first') - Date.now())/3600000)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V365-4 fixtures: 3 tickets on the server (open/pending, assignee OP1) with the right SLA math — AUTOCLOSE open (resolve due ~23h), OK due in ~23h, PEND due in ~+24h (pending pause)', fx['T-V365-AUTOCLOSE'].found === true && fx['T-V365-AUTOCLOSE'].status === 'open' && fx['T-V365-AUTOCLOSE'].dueInH >= 20 && fx['T-V365-OK'].found === true && fx['T-V365-OK'].dueInH >= 20 && fx['T-V365-PEND'].found === true && fx['T-V365-PEND'].status === 'pending' && fx['T-V365-PEND'].dueInH >= 20 && srvFx['T-V365-AUTOCLOSE'].found === true && srvFx['T-V365-AUTOCLOSE'].status === 'open' && srvFx['T-V365-OK'].found === true && srvFx['T-V365-PEND'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= burn sweep + baseline; stop the 5s pull =================
  // The load-time sweep set T-P01's resolve-breach key but not its
  // first-breach key, so the first explicit sweep takes the first-breach
  // branch for it — burn that once-a-day notif here so sweep 1 is pure.
  const burn = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const burnPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const baseBadge = await ticketBadgeNow();
  const baseOpen = await openCount();
  const baseUnread = await unreadCount();
  const baseWarn = await notifCount('T-V365-WARN', 'کمتر از ۴ ساعت');
  const baseAuto = await notifCount('T-V365-AUTOCLOSE', 'مهلت حل');
  check('V365-5 baseline: burn sweep exhausted the pilot T-P01 first-breach (warned>=1, exactly 1 first-breach notif for T-1405-0001); #ticketBadge synced to the live open count; 5s pull stopped; no V365 warn/auto-close notif yet', burn.warned >= 1 && burnPilotFirst.n === 1 && baseBadge.present === true && baseBadge.n === baseOpen.n && baseWarn.n === 0 && baseAuto.n === 0, 'burn=' + JSON.stringify(burn) + ' pilotFirst=' + burnPilotFirst.n + ' badge=' + baseBadge.n + ' open=' + baseOpen.n + ' unread=' + baseUnread.n + ' warn=' + baseWarn.n + ' auto=' + baseAuto.n);
  note('open count at baseline: ' + baseOpen.n + ' (badge ' + baseBadge.text + ')');

  // ================= THE BUG (pure auto-close sweep) =================
  await ev(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V365-AUTOCLOSE'; });
    if (!t) return 'notfound';
    setTicketStatus(t, 'resolved');
    t.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await installSpy();
  await corruptBadge();
  const sweep1 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const rawBadge1 = await ticketBadgeVal();
  const calls1 = await ubCalls();
  const unread1 = await unreadCount();
  const open1 = await openCount();
  const after1Auto = await notifCount('T-V365-AUTOCLOSE', 'مهلت حل');
  check('V365-6 THE BUG (auto-close-only sweep refreshes #ticketBadge): one ticketSweeps() with closed>=1 and warned==0 (no notif at all) repairs the corrupted #ticketBadge to the true live open count — pre-fix the badge stays bogus (۹۹۹) and updateNotifBadges() is never called during the sweep', sweep1.closed >= 1 && sweep1.warned === 0 && unread1.n === baseUnread.n && after1Auto.n === 0 && rawBadge1.present === true && rawBadge1.n === open1.n && calls1.n >= 1, 'sweep=' + JSON.stringify(sweep1) + ' badgeRaw=' + rawBadge1.text + ' (' + rawBadge1.n + ') open=' + open1.n + ' ubCalls=' + calls1.n + ' unread=' + unread1.n + ' (baseline ' + baseUnread.n + ') autoNotifs=' + after1Auto.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= mixed sweep (warn + auto-close) =================
  await injectFixtures(FIX2);
  await ev(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V365-AUTOCLOSE2'; });
    if (!t) return 'notfound';
    setTicketStatus(t, 'resolved');
    t.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(1500);
  await corruptBadge();
  await resetSpy();
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const rawBadge2 = await ticketBadgeVal();
  const calls2 = await ubCalls();
  const unread2 = await unreadCount();
  const open2 = await openCount();
  const after2Warn = await notifCount('T-V365-WARN', 'کمتر از ۴ ساعت');
  const after2Auto2 = await notifCount('T-V365-AUTOCLOSE2', 'مهلت حل');
  check('V365-7 mixed sweep (warn + auto-close): one ticketSweeps() warns exactly 1 (WARN <4h) and closes >=1 (AUTOCLOSE2); the badge ends correct WITHOUT manual sync; updateNotifBadges() runs exactly twice during the sweep — once mid-loop via the warn pushNotif and once at the end covering the closes after it (pre-fix: exactly once)', sweep2.warned === 1 && sweep2.closed >= 1 && after2Warn.n === 1 && after2Auto2.n === 0 && rawBadge2.present === true && rawBadge2.n === open2.n && calls2.n === 2 && unread2.n === unread1.n + 1, 'sweep=' + JSON.stringify(sweep2) + ' warn=' + after2Warn.n + ' badgeRaw=' + rawBadge2.text + ' (' + rawBadge2.n + ') open=' + open2.n + ' ubCalls=' + calls2.n + ' unread=' + unread1.n + '→' + unread2.n + ' auto2Notifs=' + after2Auto2.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= once-a-day gate (third sweep) =================
  // No badge corruption here: sweep 3 changes nothing (all gated), so
  // the branch does not run and the badge must simply STAY correct.
  await resetSpy();
  const sweep3 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const rawBadge3 = await ticketBadgeVal();
  const calls3 = await ubCalls();
  const after3Warn = await notifCount('T-V365-WARN', 'کمتر از ۴ ساعت');
  const open3 = await openCount();
  check('V365-8 once-a-day gate: a third ticketSweeps() adds NO duplicate warn (warned==0, closed==0, WARN notif still exactly 1) and the badge stays correct without manual sync', sweep3.warned === 0 && sweep3.closed === 0 && after3Warn.n === 1 && rawBadge3.present === true && rawBadge3.n === open3.n, 'sweep=' + JSON.stringify(sweep3) + ' warn=' + after3Warn.n + ' badgeRaw=' + rawBadge3.text + ' (' + rawBadge3.n + ') open=' + open3.n + ' ubCalls=' + calls3.n);

  // ================= unread badge grew by exactly 1, raw =================
  const unreadNow = await unreadCount();
  const finBadgeRaw = await ticketBadgeVal();
  const finOpen = await openCount();
  check('V365-9 unread-notif count grew by exactly 1 (the sweep-2 warn; sweeps 1 and 3 added none) and #ticketBadge still agrees with the live open count, raw with no manual sync', unreadNow.n === baseUnread.n + 1 && finBadgeRaw.present === true && finBadgeRaw.n === finOpen.n, 'unread=' + unreadNow.n + ' (baseline ' + baseUnread.n + ') badgeRaw=' + finBadgeRaw.text + ' (' + finBadgeRaw.n + ') open=' + finOpen.n);

  // ================= server: both auto-closes landed =================
  const srvAuto = await serverRec('tickets', 'T-V365-AUTOCLOSE');
  const srvAuto2 = await serverRec('tickets', 'T-V365-AUTOCLOSE2');
  check('V365-10 server: AUTOCLOSE + AUTOCLOSE2 are both closed on the server', srvAuto.found === true && srvAuto.status === 'closed' && srvAuto2.found === true && srvAuto2.status === 'closed', 'auto=' + srvAuto.status + ' auto2=' + srvAuto2.status);

  // ================= gate: pending pause + healthy ticket =================
  const pendState = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V365-PEND'; });
    var o = tickets.find(function(x){ return x.id === 'T-V365-OK'; });
    return JSON.stringify({pendSla: t ? ticketSlaState(t) : '?', pendDueInH: t ? Math.round((ticketDue(t,'resolve') - Date.now())/3600000) : -999, okSla: o ? ticketSlaState(o) : '?'});
  })()`);
  const finalOk = await notifCount('T-V365-OK', 'مهلت حل');
  const finalPend = await notifCount('T-V365-PEND', 'مهلت حل');
  check('V365-11 gate: PEND still has its resolve due ~24h away (pending pause counted) and OK is still «ok» — neither got any notif after all sweeps', pendState.pendSla === 'ok' && pendState.pendDueInH >= 20 && pendState.okSla === 'ok' && finalOk.n === 0 && finalPend.n === 0, 'pend=' + JSON.stringify(pendState) + ' okNotifs=' + finalOk.n + ' pendNotifs=' + finalPend.n);

  // ================= final: badge agrees, no console errors =================
  const fin = await ticketBadgeNow();
  const cntF = await unreadCount();
  const finWarn = await notifCount('T-V365-WARN', 'کمتر از ۴ ساعت');
  check('V365-12 final: #ticketBadge agrees with the live open count after a manual sync; unread count is baseline +1; WARN notif still exactly 1', fin.present === true && fin.n === finOpen.n && cntF.n === baseUnread.n + 1 && finWarn.n === 1, 'badge=' + fin.text + ' (' + fin.n + ') open=' + finOpen.n + ' unread=' + cntF.n + ' baseline=' + baseUnread.n + ' warn=' + finWarn.n);
  note('notif arithmetic: baseline unread ' + baseUnread.n + ' +0 (V365-6 pure auto-close) +1 (V365-7 mixed warn) +0 (V365-8 gate) +0 (V365-10 server) +0 (V365-11 gates) = ' + (baseUnread.n + 1));
  check('V365-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await restoreSpy();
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
