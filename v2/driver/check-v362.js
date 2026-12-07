// check-v362.js — v3.62 drivercheck (marker v3.62-SLA-BREACH-NOTIF):
// ticketSweeps() (v2/work/template-v2.html, ~line 10486) runs on every
// load: it auto-closes resolved tickets older than autoCloseDays and
// warns once a day when an open ticket's resolve SLA is less than 4
// hours away — but a ticket whose resolve SLA has ALREADY passed got
// NO notification at all. The <4h warn only fires while the deadline
// is still ahead (due > now), so a breached ticket landed silently in
// the «breached» queue with no notif and no unread-badge bump. This
// cycle adds the same once-a-day mechanism for the breach: when the
// resolve due is past (due <= now) the sweep pushes one
// «تیکت X مهلت حل را رد کرد» notif, keyed 'breach:' + id in
// stats.slaWarned so it never suppresses the <4h warn; other
// behaviors and gates untouched. V362-6 is the check that proves the
// bug pre-fix (breach notif missing); V362-7 proves the once-a-day
// gate; V362-11 proves a pending ticket's paused SLA is not treated
// as breached (ticketDue adds the pending pause).
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so
// all fixtures are visible). Fixtures are injected locally with
// createdAt ages chosen against tc-software (slaFirstH 4h,
// slaResolveH 24h): BREACH created 48h ago (resolve due 24h ago),
// WARN created 22h ago (resolve due in ~2h, <4h warn fires),
// OK created 1h ago (resolve due in ~23h, nothing fires),
// PEND status pending, pendingSince 48h ago, created 48h ago
// (ticketDue adds the 48h pending pause, so due is ~24h away),
// AUTOCLOSE resolved 5 days ago by the sibling step (default
// autoCloseDays 4). ticketSweeps() is called directly in-page (the
// U21 pattern) so the load-time sweep is not needed. The 5s periodic
// pull is stopped after the baseline so no background refresh can
// interfere; it is restarted at the end.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.62).
// Writes v362-results.json + v362-console.log
// Usage: EXPECTED_VER=3.61 bash v2/driver/run-one.sh v362 check-v362.js profile-v362
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v362');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.62';
const LOG = OUT + '/v362-console.log';
const JSON_OUT = OUT + '/v362-results.json';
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
  { id: 'T-V362-BREACH', code: 'T-V362-BREACH', ageH: 48, status: 'open' },
  { id: 'T-V362-WARN', code: 'T-V362-WARN', ageH: 22, status: 'open' },
  { id: 'T-V362-OK', code: 'T-V362-OK', ageH: 1, status: 'open' },
  { id: 'T-V362-PEND', code: 'T-V362-PEND', ageH: 48, status: 'pending' },
  { id: 'T-V362-AUTOCLOSE', code: 'T-V362-AUTOCLOSE', ageH: 1, status: 'open' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V362-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.62-SLA-BREACH-NOTIF';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker359 = tpl.split('v3.59-AD-BADGES').length - 1;
  const oldMarker358 = tpl.split('v3.58-TRIAGE-BADGES').length - 1;
  const oldMarker356 = tpl.split('v3.56-IMPORT-BADGES').length - 1;
  const oldMarker355 = tpl.split('v3.55-MYUNIT-BADGES').length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V362-0 built HTML shows ' + EXPECTED_VER + '; v3.59-AD-BADGES once, v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker359 === 1 && oldMarker358 === 1 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old359=' + oldMarker359 + ' old358=' + oldMarker358 + ' old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V362-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketSweeps (between function ticketSweeps and the
  // next top-level function ticketAutoCloseSweep), right next to the
  // breach pushNotif. Pre-fix this is 0 — the marker check itself fails
  // pre-fix, as expected; V362-6 is the bug proof.
  const atFn = tpl.indexOf('function ticketSweeps(');
  const atEnd = tpl.indexOf('function ticketAutoCloseSweep(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf('مهلت حل را رد کرد', atFn) : -1;
  check('V362-0c marker v3.62-SLA-BREACH-NOTIF once in template, inside ticketSweeps (next to the breach notif text)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inSweeps=' + (m1 > atFn && m1 < atEnd) + ' textInSweeps=' + (u1 > atFn && u1 < atEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V362-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V362-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V362-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // Upsert the five fixture tickets with FRESH ages (so a re-run on the
  // same seeded server cannot turn WARN into BREACH), clear any stale
  // V362 notifs + slaWarned keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v362 (' + d.id + ')', desc: 'فیکسچر درایور v362', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.status === 'pending') base.pendingSince = created;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = ''; t.closedAt = ''; t.firstResponseAt = ''; t.slaPausedMs = 0; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V362') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V362-BREACH','T-V362-WARN','T-V362-OK','T-V362-PEND','T-V362-AUTOCLOSE','T-V362-FIRSTRESP'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, sla:ticketSlaState(t), dueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V362-4 fixtures: 5 tickets on the server (open, assignee OP1) with the right SLA math — BREACH breached (due ~-24h), WARN due in ~2h, OK due in ~23h, PEND due in ~+24h (pending pause), AUTOCLOSE open', fx['T-V362-BREACH'].found === true && fx['T-V362-BREACH'].sla === 'breached' && fx['T-V362-BREACH'].dueInH <= -20 && fx['T-V362-WARN'].found === true && fx['T-V362-WARN'].dueInH >= 1 && fx['T-V362-WARN'].dueInH <= 3 && fx['T-V362-OK'].found === true && fx['T-V362-OK'].dueInH >= 20 && fx['T-V362-PEND'].found === true && fx['T-V362-PEND'].dueInH >= 20 && fx['T-V362-AUTOCLOSE'].found === true && srvFx['T-V362-BREACH'].found === true && srvFx['T-V362-BREACH'].status === 'open' && srvFx['T-V362-WARN'].found === true && srvFx['T-V362-OK'].found === true && srvFx['T-V362-PEND'].found === true && srvFx['T-V362-AUTOCLOSE'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline; stop the 5s pull =================
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const baseBadge = await notifBadgeNow();
  const baseUnread = await unreadCount();
  const baseBreach = await notifCount('T-V362-BREACH', 'مهلت حل را رد کرد');
  const baseWarn = await notifCount('T-V362-WARN', 'کمتر از ۴ ساعت');
  check('V362-5 baseline: no V362 breach/warn notif yet; unread-notif badge synced to the unread count; 5s pull stopped', baseBreach.n === 0 && baseWarn.n === 0 && baseBadge.present === true && baseBadge.n === baseUnread.n, 'breach=' + baseBreach.n + ' warn=' + baseWarn.n + ' badge=' + baseBadge.n + ' unread=' + baseUnread.n);

  // ================= THE BUG (first sweep) =================
  const sweep1 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after1Breach = await notifCount('T-V362-BREACH', 'مهلت حل را رد کرد');
  const after1Warn = await notifCount('T-V362-WARN', 'کمتر از ۴ ساعت');
  const after1Ok = await notifCount('T-V362-OK', 'مهلت حل');
  const after1Pend = await notifCount('T-V362-PEND', 'مهلت حل');
  const after1Auto = await notifCount('T-V362-AUTOCLOSE', 'مهلت حل');
  check('V362-6 THE BUG (breached ticket notifies): one ticketSweeps() pushes exactly 1 breach notif for T-V362-BREACH («مهلت حل را رد کرد») + exactly 1 <4h warn for T-V362-WARN, and none for OK / PEND / AUTOCLOSE', sweep1.warned >= 2 && after1Breach.n === 1 && after1Warn.n === 1 && after1Ok.n === 0 && after1Pend.n === 0 && after1Auto.n === 0, 'sweep=' + JSON.stringify(sweep1) + ' breach=' + after1Breach.n + ' warn=' + after1Warn.n + ' ok=' + after1Ok.n + ' pend=' + after1Pend.n + ' auto=' + after1Auto.n + ' texts=' + JSON.stringify(after1Breach.texts));
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= once-a-day gate (second sweep) =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2Breach = await notifCount('T-V362-BREACH', 'مهلت حل را رد کرد');
  const after2Warn = await notifCount('T-V362-WARN', 'کمتر از ۴ ساعت');
  const keys = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({breachKey: w['breach:T-V362-BREACH'] || '', warnKey: w['T-V362-WARN'] || '', today: today});
  })()`);
  check('V362-7 once-a-day gate: a second ticketSweeps() adds NO duplicate (breach still 1, warn still 1; second sweep warned 0) and both slaWarned keys are today', sweep2.warned === 0 && after2Breach.n === 1 && after2Warn.n === 1 && keys.breachKey === keys.today && keys.warnKey === keys.today, 'sweep2=' + JSON.stringify(sweep2) + ' breach=' + after2Breach.n + ' warn=' + after2Warn.n + ' keys=' + JSON.stringify(keys));

  // ================= unread badge grew by exactly 2, raw =================
  const rawBadge = await notifBadgeVal();
  const unreadNow = await unreadCount();
  check('V362-8 unread-notif badge grew by exactly 2 (breach + warn) WITHOUT manual sync, and agrees with the unread count', rawBadge.present === true && rawBadge.n === baseBadge.n + 2 && unreadNow.n === baseUnread.n + 2, 'badge ' + baseBadge.n + '→' + rawBadge.n + ' (raw, no sync) unread=' + unreadNow.n + ' baselineUnread=' + baseUnread.n);

  // ================= sibling: auto-close still works =================
  const autoRes = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V362-AUTOCLOSE'; });
    if (!t) return JSON.stringify({found:false});
    setTicketStatus(t, 'resolved');
    t.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
    var r = ticketSweeps();
    var t2 = tickets.find(function(x){ return x.id === 'T-V362-AUTOCLOSE'; });
    return JSON.stringify({found:true, status: t2.status, closed: r.closed});
  })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvAuto = await serverRec('tickets', 'T-V362-AUTOCLOSE');
  const afterAuto = await notifCount('T-V362-AUTOCLOSE', 'مهلت حل');
  check('V362-9 sibling auto-close still works: AUTOCLOSE resolved 5 days ago closes on the sweep (default 4 days), no notif for it, closed on the server', autoRes.found === true && autoRes.status === 'closed' && autoRes.closed >= 1 && srvAuto.found === true && srvAuto.status === 'closed' && afterAuto.n === 0, 'local=' + JSON.stringify(autoRes) + ' server=' + srvAuto.status + ' notifs=' + afterAuto.n);

  // ================= gate: pending pause + healthy ticket =================
  const pendState = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V362-PEND'; });
    var o = tickets.find(function(x){ return x.id === 'T-V362-OK'; });
    return JSON.stringify({pendSla: t ? ticketSlaState(t) : '?', pendDueInH: t ? Math.round((ticketDue(t,'resolve') - Date.now())/3600000) : -999, okSla: o ? ticketSlaState(o) : '?'});
  })()`);
  const finalOk = await notifCount('T-V362-OK', 'مهلت حل');
  const finalPend = await notifCount('T-V362-PEND', 'مهلت حل');
  check('V362-10 gate: PEND still has its resolve due ~24h away (pending pause counted) and OK is still «ok» — neither got any notif after all sweeps', pendState.pendSla === 'ok' && pendState.pendDueInH >= 20 && pendState.okSla === 'ok' && finalOk.n === 0 && finalPend.n === 0, 'pend=' + JSON.stringify(pendState) + ' okNotifs=' + finalOk.n + ' pendNotifs=' + finalPend.n);

  // ================= first-response breach is still silent (noted, not fixed) =================
  // A ticket 5h old (tc-software first 4h) with no response is breached
  // by ticketSlaState, but its resolve due is 19h away: this cycle's
  // fix is resolve-breach only, so the sweep must NOT notify for it.
  // (Recorded here as the next piece, not as a failure.)
  const fr = await evj(`(function(){
    var now = Date.now();
    var created = new Date(now - 5 * 3600000).toISOString();
    var t = tickets.find(function(x){ return x.id === 'T-V362-FIRSTRESP'; });
    if (!t) { t = normalizeTicket({ id: 'T-V362-FIRSTRESP', code: 'T-V362-FIRSTRESP', title: 'تیکت تستی v362 (first-response)', desc: 'فیکسچر درایور v362', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: 'open', requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] }); tickets.push(t); }
    else { t.createdAt = created; t.updatedAt = created; }
    var r = ticketSweeps();
    return JSON.stringify({sla: ticketSlaState(t), resolveDueInH: Math.round((ticketDue(t,'resolve') - Date.now())/3600000), warned: r.warned});
  })()`);
  await sleep(800);
  const frNotif = await notifCount('T-V362-FIRSTRESP', 'مهلت حل');
  note('first-response breach (not fixed this cycle): 5h-old open ticket, sla=' + fr.sla + ', resolve due in ' + fr.resolveDueInH + 'h, notifs=' + frNotif.n + ' — the next piece is a first-response-breach notif');
  check('V362-11 first-response breach stays silent this cycle (resolve-breach fix only): no notif for T-V362-FIRSTRESP', frNotif.n === 0, 'sla=' + fr.sla + ' resolveDueInH=' + fr.resolveDueInH + ' notifs=' + frNotif.n);

  // ================= final: badge agrees, no console errors =================
  const fin = await notifBadgeNow();
  const cntF = await unreadCount();
  const finBreach = await notifCount('T-V362-BREACH', 'مهلت حل را رد کرد');
  const finWarn = await notifCount('T-V362-WARN', 'کمتر از ۴ ساعت');
  check('V362-12 final: unread badge agrees with the unread count (baseline +2); breach + warn notifs still exactly 1 each', fin.present === true && fin.n === cntF.n && fin.n === baseBadge.n + 2 && finBreach.n === 1 && finWarn.n === 1, 'badge=' + fin.text + ' (' + fin.n + ') unread=' + cntF.n + ' baseline=' + baseBadge.n + ' breach=' + finBreach.n + ' warn=' + finWarn.n);
  note('notif arithmetic: baseline unread ' + baseUnread.n + ' +1 (V362-6 breach) +1 (V362-6 warn) +0 (V362-7 gate) +0 (V362-9 auto-close) +0 (V362-10 gates) +0 (V362-11 first-response) = ' + (baseUnread.n + 2));
  check('V362-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
