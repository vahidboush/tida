// check-v364.js — v3.64 drivercheck (marker v3.64-FIRST-BREACH-NOTIF):
// ticketSweeps() (v2/work/template-v2.html, ~line 10486) warns once a
// day when an open ticket's resolve SLA is <4h away and notifies once a
// day when the resolve SLA has passed (v3.62) — but a ticket whose
// FIRST-RESPONSE SLA has passed (no firstResponseAt, now > first due)
// got NO notification at all: ticketSlaState() calls it 'breached' while
// the sweep stayed silent. This cycle adds the same once-a-day mechanism
// for the first-response breach: when !t.firstResponseAt and now is past
// ticketDue(t, 'first') the sweep pushes one «تیکت X مهلت اولین پاسخ را
// رد کرد» notif, keyed 'first-breach:' + id in stats.slaWarned so it
// never suppresses the <4h warn or the resolve-breach notif; the
// else-if chain gives a ticket at most one SLA notif per sweep
// (resolve breach first, then first-response breach), so a ticket
// breached on both counts gets the resolve notif on day 1 and the
// first-response notif on day 2. Pending pause (ticketDue) and
// auto-close untouched. V364-6 is the check that proves the bug
// pre-fix (first-breach notif missing); V364-7 proves the once-a-day
// gate + the deferred first-breach for the doubly-breached ticket;
// V364-11 proves the distinct key never suppresses the resolve breach.
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so
// all fixtures are visible). Fixtures are injected locally with
// createdAt ages chosen against tc-software (slaFirstH 4h,
// slaResolveH 24h): FIRSTBREACH created 5h ago (first due ~1h ago,
// resolve due in ~19h — first-breach fires, resolve does not),
// BREACH created 48h ago (resolve due 24h ago AND first due 44h ago —
// resolve breach fires on sweep 1, first-breach on sweep 2),
// WARN created 22h ago (resolve due in ~2h, <4h warn fires), answered
// 1h after creation so its first-response SLA is satisfied,
// OK created 1h ago (resolve due in ~23h, nothing fires),
// PEND status pending, pendingSince 48h ago, created 48h ago
// (ticketDue adds the 48h pending pause, so first due is ~4h away and
// resolve due ~24h away),
// AUTOCLOSE resolved 5 days ago by the sibling step (default
// autoCloseDays 4). The pilot seed also leaves T-P01 (status new,
// tc-hardware, created 2026-11-10, never answered): the load-time sweep
// (the standard build embeds the pilot tickets as __TICKETS_DATA__) warns
// its resolve breach at load together with T-P02..T-P08, so on sweep 1 it
// takes the first-breach branch instead (+1 notif, counted explicitly in
// V364-6, with its resolve-breach count unchanged from baseline);
// the other pilot tickets were all answered, so they take no branch.
// NOTE (observed, pre-existing): the baseline slaWarned read is empty
// while the server-side stats singleton retains the load-time breach keys
// (verified in kb-data.db) — the once-a-day gate itself is proven by
// V364-7/V364-11; the stats-sync path is a note for a later cycle.
// ticketSweeps() is called directly in-page (the
// U21 pattern) so the load-time sweep is not needed. The 5s periodic
// pull is stopped after the baseline so no background refresh can
// interfere; it is restarted at the end.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.64).
// Writes v364-results.json + v364-console.log
// Usage: EXPECTED_VER=3.63 bash v2/driver/run-one.sh v364 check-v364.js profile-v364
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v364');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.64';
const LOG = OUT + '/v364-console.log';
const JSON_OUT = OUT + '/v364-results.json';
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

// #ticketNotifBadge as the user sees it: visible text (Persian digits) + parsed count.
// NOTE: the badge stays empty until the first updateNotifBadges() (v334
// lesson) — badgeNow() syncs first, badgeVal() reads raw (so a missing
// refresh in the action under test is caught).
async function notifBadgeVal() {
  return evj(`(function(){
    var b=document.getElementById('ticketNotifBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function notifBadgeNow() {
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  return notifBadgeVal();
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

const FIX = [
  { id: 'T-V364-FIRSTBREACH', code: 'T-V364-FIRSTBREACH', ageH: 5, status: 'open' },
  { id: 'T-V364-BREACH', code: 'T-V364-BREACH', ageH: 48, status: 'open' },
  { id: 'T-V364-WARN', code: 'T-V364-WARN', ageH: 22, status: 'open' },
  { id: 'T-V364-OK', code: 'T-V364-OK', ageH: 1, status: 'open' },
  { id: 'T-V364-PEND', code: 'T-V364-PEND', ageH: 48, status: 'pending' },
  { id: 'T-V364-AUTOCLOSE', code: 'T-V364-AUTOCLOSE', ageH: 1, status: 'open' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V364-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.64-FIRST-BREACH-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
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
  check('V364-0 built HTML shows ' + EXPECTED_VER + '; v3.62-SLA-BREACH-NOTIF once, v3.59-AD-BADGES once, v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker362 === 1 && oldMarker359 === 1 && oldMarker358 === 1 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old362=' + oldMarker362 + ' old359=' + oldMarker359 + ' old358=' + oldMarker358 + ' old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V364-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and the
  // next top-level function ticketAutoCloseSweep), right next to the
  // breach pushNotif. Pre-fix this is 0 — the marker check itself fails
  // pre-fix, as expected; V364-6 is the bug proof.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf('مهلت اولین پاسخ را رد کرد', atFn) : -1;
  check('V364-0c marker v3.64-FIRST-BREACH-NOTIF once in template, inside ticketSweeps (next to the first-breach notif text)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' textInSweeps=' + (u1 > atFn && u1 < atEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V364-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V364-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V364-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // Upsert the six fixture tickets with FRESH ages (so a re-run on the
  // same seeded server cannot turn WARN into BREACH), clear any stale
  // V364 notifs + slaWarned keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v364 (' + d.id + ')', desc: 'فیکسچر درایور v364', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.status === 'pending') base.pendingSince = created;
      // WARN was answered 1h after creation (first response given, so no
      // first-breach for it) but its resolve due is still ~2h away.
      if (d.id === 'T-V364-WARN') base.firstResponseAt = new Date(now - (d.ageH - 1) * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V364') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V364-FIRSTBREACH','T-V364-BREACH','T-V364-WARN','T-V364-OK','T-V364-PEND','T-V364-AUTOCLOSE'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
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
  check('V364-4 fixtures: 6 tickets on the server (open, assignee OP1) with the right SLA math — FIRSTBREACH first-breached (first due ~-1h, resolve due ~19h), BREACH breached (resolve due ~-24h), WARN due in ~2h, OK due in ~23h, PEND due in ~+24h (pending pause), AUTOCLOSE open', fx['T-V364-FIRSTBREACH'].found === true && fx['T-V364-FIRSTBREACH'].sla === 'breached' && fx['T-V364-FIRSTBREACH'].firstDueInH <= 0 && fx['T-V364-FIRSTBREACH'].firstDueInH >= -2 && fx['T-V364-FIRSTBREACH'].dueInH >= 17 && fx['T-V364-FIRSTBREACH'].dueInH <= 21 && fx['T-V364-BREACH'].found === true && fx['T-V364-BREACH'].sla === 'breached' && fx['T-V364-BREACH'].dueInH <= -20 && fx['T-V364-WARN'].found === true && fx['T-V364-WARN'].sla === 'ok' && fx['T-V364-WARN'].dueInH >= 1 && fx['T-V364-WARN'].dueInH <= 3 && fx['T-V364-OK'].found === true && fx['T-V364-OK'].dueInH >= 20 && fx['T-V364-PEND'].found === true && fx['T-V364-PEND'].dueInH >= 20 && fx['T-V364-AUTOCLOSE'].found === true && srvFx['T-V364-FIRSTBREACH'].found === true && srvFx['T-V364-FIRSTBREACH'].status === 'open' && srvFx['T-V364-BREACH'].found === true && srvFx['T-V364-BREACH'].status === 'open' && srvFx['T-V364-WARN'].found === true && srvFx['T-V364-OK'].found === true && srvFx['T-V364-PEND'].found === true && srvFx['T-V364-AUTOCLOSE'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline; stop the 5s pull =================
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const baseBadge = await notifBadgeNow();
  const baseUnread = await unreadCount();
  const baseFirst = await notifCount('T-V364-FIRSTBREACH', 'مهلت اولین پاسخ را رد کرد');
  const baseBreach = await notifCount('T-V364-BREACH', 'مهلت حل را رد کرد');
  const baseWarn = await notifCount('T-V364-WARN', 'کمتر از ۴ ساعت');
  const basePilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  check('V364-5 baseline: no V364 first-breach/breach/warn notif yet; unread-notif badge synced to the unread count; 5s pull stopped', baseFirst.n === 0 && baseBreach.n === 0 && baseWarn.n === 0 && baseBadge.present === true && baseBadge.n === baseUnread.n, 'first=' + baseFirst.n + ' breach=' + baseBreach.n + ' warn=' + baseWarn.n + ' badge=' + baseBadge.n + ' unread=' + baseUnread.n);
  note('slaWarned keys at baseline: ' + JSON.stringify(Object.keys((typeof stats !== 'undefined' && stats.slaWarned) || {})));
  const basePilot = await ev(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf('T-1405-0001')>=0; });
    var dups = tickets.filter(function(x){ return x.id === 'T-P01'; }).length;
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return (x.ts||'?') + ' :: ' + x.text; }), dups:dups, ticketsN: tickets.length});
  })()`);
  note('T-1405-0001 notifs at baseline: ' + basePilot);
  const baseAll = await ev(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).slice(0, 12);
    return JSON.stringify(list.map(function(x){ return (x.ts||'?') + ' :: ' + (x.text||''); }));
  })()`);
  note('all notifs at baseline (newest 12): ' + baseAll);

  // ================= THE BUG (first sweep) =================
  const sweep1 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after1First = await notifCount('T-V364-FIRSTBREACH', 'مهلت اولین پاسخ را رد کرد');
  const after1Breach = await notifCount('T-V364-BREACH', 'مهلت حل را رد کرد');
  const after1BreachFirst = await notifCount('T-V364-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const after1Warn = await notifCount('T-V364-WARN', 'کمتر از ۴ ساعت');
  const after1PilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const after1PilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const after1Ok = await notifCount('T-V364-OK', 'مهلت حل');
  const after1Pend = await notifCount('T-V364-PEND', 'مهلت حل');
  const after1Auto = await notifCount('T-V364-AUTOCLOSE', 'مهلت حل');
  check('V364-6 THE BUG (first-response breach notifies): one ticketSweeps() pushes exactly 1 first-breach notif for T-V364-FIRSTBREACH («مهلت اولین پاسخ را رد کرد») + exactly 1 resolve-breach notif for T-V364-BREACH + exactly 1 <4h warn for T-V364-WARN, and none for OK / PEND / AUTOCLOSE; BREACH gets no first-breach notif on sweep 1 (one SLA notif per sweep — resolve breach first); the stale pilot ticket T-1405-0001 (never answered since 2026-11-10) already has exactly 1 resolve-breach notif from the load-time sweep (see baseline note) and sweep 1 adds NO second one, but pushes exactly 1 first-breach notif for it', sweep1.warned === 4 && after1First.n === 1 && after1Breach.n === 1 && after1BreachFirst.n === 0 && after1Warn.n === 1 && after1PilotFirst.n === 1 && after1PilotBreach.n === basePilotBreach.n && basePilotBreach.n === 1 && after1Ok.n === 0 && after1Pend.n === 0 && after1Auto.n === 0, 'sweep=' + JSON.stringify(sweep1) + ' first=' + after1First.n + ' breach=' + after1Breach.n + ' breachFirst=' + after1BreachFirst.n + ' warn=' + after1Warn.n + ' pilotFirst=' + after1PilotFirst.n + ' pilotBreach=' + after1PilotBreach.n + ' basePilotBreach=' + basePilotBreach.n + ' ok=' + after1Ok.n + ' pend=' + after1Pend.n + ' auto=' + after1Auto.n + ' texts=' + JSON.stringify(after1First.texts));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= once-a-day gate (second sweep) =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2First = await notifCount('T-V364-FIRSTBREACH', 'مهلت اولین پاسخ را رد کرد');
  const after2Breach = await notifCount('T-V364-BREACH', 'مهلت حل را رد کرد');
  const after2BreachFirst = await notifCount('T-V364-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const after2Warn = await notifCount('T-V364-WARN', 'کمتر از ۴ ساعت');
  const keys = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({firstKey: w['first-breach:T-V364-FIRSTBREACH'] || '', breachKey: w['breach:T-V364-BREACH'] || '', breachFirstKey: w['first-breach:T-V364-BREACH'] || '', warnKey: w['T-V364-WARN'] || '', today: today});
  })()`);
  check('V364-7 once-a-day gate: a second ticketSweeps() adds NO duplicate for FIRSTBREACH/breach/warn, but the doubly-breached BREACH gets its deferred first-breach notif (sweep warned exactly 1); all four slaWarned keys are today', sweep2.warned === 1 && after2First.n === 1 && after2Breach.n === 1 && after2BreachFirst.n === 1 && after2Warn.n === 1 && keys.firstKey === keys.today && keys.breachKey === keys.today && keys.breachFirstKey === keys.today && keys.warnKey === keys.today, 'sweep2=' + JSON.stringify(sweep2) + ' first=' + after2First.n + ' breach=' + after2Breach.n + ' breachFirst=' + after2BreachFirst.n + ' warn=' + after2Warn.n + ' keys=' + JSON.stringify(keys));

  // ================= unread badge grew by exactly 2, raw =================
  const rawBadge = await notifBadgeVal();
  const unreadNow = await unreadCount();
  check('V364-8 unread-notif badge grew by exactly 5 (first-breach + breach + warn + pilot T-1405-0001 first-breach on sweep 1, deferred first-breach on sweep 2) WITHOUT manual sync, and agrees with the unread count', rawBadge.present === true && rawBadge.n === baseBadge.n + 5 && unreadNow.n === baseUnread.n + 5, 'badge ' + baseBadge.n + '→' + rawBadge.n + ' (raw, no sync) unread=' + unreadNow.n + ' baselineUnread=' + baseUnread.n);

  // ================= sibling: auto-close still works =================
  const autoRes = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V364-AUTOCLOSE'; });
    if (!t) return JSON.stringify({found:false});
    setTicketStatus(t, 'resolved');
    t.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
    var r = ticketSweeps();
    var t2 = tickets.find(function(x){ return x.id === 'T-V364-AUTOCLOSE'; });
    return JSON.stringify({found:true, status: t2.status, closed: r.closed});
  })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvAuto = await serverRec('tickets', 'T-V364-AUTOCLOSE');
  const afterAuto = await notifCount('T-V364-AUTOCLOSE', 'مهلت حل');
  check('V364-9 sibling auto-close still works: AUTOCLOSE resolved 5 days ago closes on the sweep (default 4 days), no notif for it, closed on the server', autoRes.found === true && autoRes.status === 'closed' && autoRes.closed >= 1 && srvAuto.found === true && srvAuto.status === 'closed' && afterAuto.n === 0, 'local=' + JSON.stringify(autoRes) + ' server=' + srvAuto.status + ' notifs=' + afterAuto.n);

  // ================= gate: pending pause + healthy ticket =================
  const pendState = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V364-PEND'; });
    var o = tickets.find(function(x){ return x.id === 'T-V364-OK'; });
    return JSON.stringify({pendSla: t ? ticketSlaState(t) : '?', pendDueInH: t ? Math.round((ticketDue(t,'resolve') - Date.now())/3600000) : -999, okSla: o ? ticketSlaState(o) : '?'});
  })()`);
  const finalOk = await notifCount('T-V364-OK', 'مهلت حل');
  const finalPend = await notifCount('T-V364-PEND', 'مهلت حل');
  check('V364-10 gate: PEND still has its resolve due ~24h away (pending pause counted) and OK is still «ok» — neither got any notif after all sweeps', pendState.pendSla === 'ok' && pendState.pendDueInH >= 20 && pendState.okSla === 'ok' && finalOk.n === 0 && finalPend.n === 0, 'pend=' + JSON.stringify(pendState) + ' okNotifs=' + finalOk.n + ' pendNotifs=' + finalPend.n);

  // ================= distinct key: first-breach never suppresses resolve breach =================
  // BREACH is breached on both counts: it got its resolve-breach notif on
  // sweep 1 (V364-6) and its first-breach notif on sweep 2 (V364-7) —
  // exactly 1 of each, no duplicates, both keys present and distinct.
  const keysB = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({breachKey: w['breach:T-V364-BREACH'] || '', firstKey: w['first-breach:T-V364-BREACH'] || '', today: today});
  })()`);
  const bBreach = await notifCount('T-V364-BREACH', 'مهلت حل را رد کرد');
  const bFirst = await notifCount('T-V364-BREACH', 'مهلت اولین پاسخ را رد کرد');
  check('V364-11 distinct key: the first-breach key never suppresses the resolve-breach notif — BREACH has exactly 1 resolve-breach + 1 first-breach notif, both keys today and distinct', bBreach.n === 1 && bFirst.n === 1 && keysB.breachKey === keysB.today && keysB.firstKey === keysB.today && keysB.breachKey !== '' && keysB.firstKey !== '', 'breach=' + bBreach.n + ' first=' + bFirst.n + ' keys=' + JSON.stringify(keysB));

  // ================= final: badge agrees, no console errors =================
  const fin = await notifBadgeNow();
  const cntF = await unreadCount();
  const finFirst = await notifCount('T-V364-FIRSTBREACH', 'مهلت اولین پاسخ را رد کرد');
  const finBreach = await notifCount('T-V364-BREACH', 'مهلت حل را رد کرد');
  const finBreachFirst = await notifCount('T-V364-BREACH', 'مهلت اولین پاسخ را رد کرد');
  const finWarn = await notifCount('T-V364-WARN', 'کمتر از ۴ ساعت');
  check('V364-12 final: unread badge agrees with the unread count (baseline +5); first-breach + breach + warn notifs still exactly 1 each (BREACH first-breach 1)', fin.present === true && fin.n === cntF.n && fin.n === baseBadge.n + 5 && finFirst.n === 1 && finBreach.n === 1 && finBreachFirst.n === 1 && finWarn.n === 1, 'badge=' + fin.text + ' (' + fin.n + ') unread=' + cntF.n + ' baseline=' + baseBadge.n + ' first=' + finFirst.n + ' breach=' + finBreach.n + ' breachFirst=' + finBreachFirst.n + ' warn=' + finWarn.n);
  note('notif arithmetic: baseline unread ' + baseUnread.n + ' +1 (V364-6 first-breach) +1 (V364-6 breach) +1 (V364-6 warn) +1 (V364-6 pilot T-1405-0001 first-breach) +1 (V364-7 deferred first-breach for BREACH) +0 (V364-9 auto-close) +0 (V364-10 gates) +0 (V364-11 distinct key) = ' + (baseUnread.n + 5));
  check('V364-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
