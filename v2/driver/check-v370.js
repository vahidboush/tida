// check-v370.js — v3.70 drivercheck (marker v3.70-SWEEP-PERIODIC):
// ticketSweeps() (v2/work/template-v2.html, ~line 10486) ran only ONCE,
// at load (line 27119) — in a session left open all day (the normal
// desktop use) a ticket resolved at 09:00 never auto-closed and an SLA
// breach at 11:00 never notified until the next reload. This cycle makes
// the sweep re-run every 60s (same cadence as pollAppVersion) and once
// more the moment a hidden tab becomes visible again (same pattern as
// checkAppVersion's visibilitychange listener). V370-5 is the check that
// proves the bug pre-fix (a breached ticket injected AFTER load gets no
// notif at all without a manual sweep); V370-7 proves the visibilitychange
// re-run; V370-6 proves the once-a-day gate still holds across ticks.
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so all
// fixtures are visible). Fixtures are injected locally AFTER load (so the
// load-time sweep cannot touch them) with fresh ages against tc-software
// (slaFirstH 4h, slaResolveH 24h): P-BREACH open, answered, created 30h
// ago (resolve due 6h ago — resolve-breach branch), P-FIRST open, NOT
// answered, created 5h ago (first due 1h ago, resolve due +19h —
// first-breach branch), P-WARN open, answered, created 21h ago (resolve
// due +3h — <4h warn branch), P-CLOSE resolved 5 days ago (auto-close,
// default autoCloseDays 4), P-OK open, created 1h ago (nothing fires).
// The pilot seed's T-1405-0001 (status new, tc-hardware, created
// 2026-11-10, never answered) gets its resolve-breach notif at load, so
// on tick 1 it takes the first-breach branch instead (+1 notif, counted
// explicitly in V370-6/V370-11); the pilot resolved tickets T-1405-0009 /
// 0010 / 0011 are still 'resolved' at baseline even though the load-time
// sweep closed them locally — the load-time save never reached the server
// (the client is not in network mode yet at load), so the pull reverts
// them to the server's 'resolved'; tick 1 closes them again and this
// time the save lands (proven on the server in V370-7).
// TIMING: the interval fires 60s after the final script block runs, so
// the baseline (V370-4) is read ~15s after load — well before tick 1 —
// and V370-5 waits up to 90s for the tick. The 5s periodic pull is
// stopped after the baseline so no background refresh can interfere; it
// is restarted at the end. NOTE (same as v364/v368): the baseline
// slaWarned read is empty while the server-side stats singleton retains
// the load-time breach keys — the once-a-day gate itself is proven by
// V370-6/V370-10; the stats-sync path is a note for a later cycle.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.70).
// Writes v370-results.json + v370-console.log
// Usage: EXPECTED_VER=3.69 bash v2/driver/run-one.sh v370 check-v370.js profile-v370
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v370');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.70';
const LOG = OUT + '/v370-console.log';
const JSON_OUT = OUT + '/v370-results.json';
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
  // ageH: created hours ago. answered: firstResponseAt set 1h after creation.
  // resolvedAgeH: resolvedAt hours ago (status resolved only).
  { id: 'T-V370-BREACH', code: 'T-V370-BREACH', ageH: 30, status: 'open', answered: true },
  { id: 'T-V370-FIRST', code: 'T-V370-FIRST', ageH: 5, status: 'open', answered: false },
  { id: 'T-V370-WARN', code: 'T-V370-WARN', ageH: 21, status: 'open', answered: true },
  { id: 'T-V370-CLOSE', code: 'T-V370-CLOSE', ageH: 121, status: 'resolved', answered: true, resolvedAgeH: 120 },
  { id: 'T-V370-OK', code: 'T-V370-OK', ageH: 1, status: 'open' },
];
const FIX2 = [
  { id: 'T-V370-BR2', code: 'T-V370-BR2', ageH: 30, status: 'open', answered: true },
  { id: 'T-V370-CL2', code: 'T-V370-CL2', ageH: 121, status: 'resolved', answered: true, resolvedAgeH: 120 },
];

async function injectFixtures(defs) {
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(defs)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v370 (' + d.id + ')', desc: 'فیکسچر درایور v370', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.answered) base.firstResponseAt = new Date(now - (d.ageH - 1) * 3600000).toISOString();
      if (d.resolvedAgeH) base.resolvedAt = new Date(now - d.resolvedAgeH * 3600000).toISOString();
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = 0; t.pendingSince = ''; t.slaResolveDue = ''; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return !defs.some(function(d){ return (n.text || '').indexOf(d.code) >= 0; }); }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; defs.forEach(function(d){ delete stats.slaWarned[d.id]; delete stats.slaWarned['breach:' + d.id]; delete stats.slaWarned['first-breach:' + d.id]; delete stats.slaWarned['first-warn:' + d.id]; }); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V370-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.70-SWEEP-PERIODIC';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker368 = tpl.split('v3.68-MANUAL-DUE-PAUSE').length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
  const oldMarker365 = tpl.split('v3.65-SWEEP-BADGES').length - 1;
  const oldMarker364 = tpl.split('v3.64-FIRST-BREACH-NOTIF').length - 1;
  const oldMarker362 = tpl.split('v3.62-SLA-BREACH-NOTIF').length - 1;
  check('V370-0 built HTML shows ' + EXPECTED_VER + '; v3.68-MANUAL-DUE-PAUSE once, v3.67-FIRST-WARN once, v3.65-SWEEP-BADGES once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker368 === 1 && oldMarker367 === 1 && oldMarker365 === 1 && oldMarker364 === 1 && oldMarker362 === 1, 'old368=' + oldMarker368 + ' old367=' + oldMarker367 + ' old365=' + oldMarker365 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362);
  check('V370-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // The marker sits twice in the template: the 60s interval line and the
  // visibilitychange line, both right after the load-time ticketSweeps()
  // call (UNIFIED-v1). Pre-fix this is 0 — the marker check itself fails
  // pre-fix, as expected; V370-5 is the bug proof.
  const atCall = tpl.indexOf('ticketSweeps(); /*UNIFIED-v1');
  const atTimer = tpl.indexOf('window.__v2SweepTimer = setInterval(ticketSweeps, 60000)', atCall);
  const atVis = tpl.indexOf("document.addEventListener('visibilitychange'", atCall);
  check('V370-0c marker v3.70-SWEEP-PERIODIC twice in template, both right after the load-time ticketSweeps() call: a 60s setInterval (stored on window.__v2SweepTimer) + a visibilitychange re-run', markerCount === 2 && atCall > 0 && atTimer > atCall && atTimer - atCall < 3000 && atVis > atCall && atVis - atCall < 3000, 'markerTpl=' + markerCount + ' atCall=' + atCall + ' atTimer=' + atTimer + ' atVis=' + atVis);

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V370-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V370-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V370-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup, AFTER load) =================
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
  check('V370-4 fixtures: 5 tickets on the server (assignee OP1) with the right SLA math — BREACH resolve due ~-6h, sla breached; FIRST first due ~-1h, resolve due ~+19h, sla breached; WARN resolve due ~+3h, sla ok; CLOSE resolved 5 days ago; OK due ~+23h, sla ok', fx['T-V370-BREACH'].found === true && fx['T-V370-BREACH'].status === 'open' && fx['T-V370-BREACH'].sla === 'breached' && fx['T-V370-BREACH'].dueInH >= -7 && fx['T-V370-BREACH'].dueInH <= -5 && fx['T-V370-FIRST'].found === true && fx['T-V370-FIRST'].status === 'open' && fx['T-V370-FIRST'].sla === 'breached' && fx['T-V370-FIRST'].firstDueInH >= -2 && fx['T-V370-FIRST'].firstDueInH <= 0 && fx['T-V370-FIRST'].dueInH >= 18 && fx['T-V370-FIRST'].dueInH <= 20 && fx['T-V370-WARN'].found === true && fx['T-V370-WARN'].status === 'open' && fx['T-V370-WARN'].sla === 'ok' && fx['T-V370-WARN'].dueInH >= 2 && fx['T-V370-WARN'].dueInH <= 4 && fx['T-V370-CLOSE'].found === true && fx['T-V370-CLOSE'].status === 'resolved' && fx['T-V370-OK'].found === true && fx['T-V370-OK'].sla === 'ok' && fx['T-V370-OK'].dueInH >= 20 && srvFx['T-V370-BREACH'].found === true && srvFx['T-V370-BREACH'].status === 'open' && srvFx['T-V370-FIRST'].found === true && srvFx['T-V370-FIRST'].status === 'open' && srvFx['T-V370-WARN'].found === true && srvFx['T-V370-WARN'].status === 'open' && srvFx['T-V370-CLOSE'].found === true && srvFx['T-V370-CLOSE'].status === 'resolved' && srvFx['T-V370-OK'].found === true && srvFx['T-V370-OK'].status === 'open', 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline; stop the 5s pull (the 60s sweep keeps running) =================
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const timerOn = await evj(`(function(){ return JSON.stringify({timer: typeof window.__v2SweepTimer !== 'undefined' && !!window.__v2SweepTimer, hidden: document.hidden}); })()`);
  const baseBadge = await notifBadgeNow();
  const baseUnread = await unreadCount();
  const baseBreach = await notifCount('T-V370-BREACH', 'مهلت حل را رد کرد');
  const baseFirst = await notifCount('T-V370-FIRST', 'مهلت اولین پاسخ را رد کرد');
  const baseWarn = await notifCount('T-V370-WARN', 'کمتر از ۴ ساعت');
  const baseClose = await notifCount('T-V370-CLOSE', 'مهلت حل');
  const baseOk = await notifCount('T-V370-OK', 'مهلت حل');
  const basePilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const basePilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const basePilotClosed = await evj(`(function(){
    var out = {};
    ['T-1405-0009', 'T-1405-0010', 'T-1405-0011'].forEach(function(id){
      var t = tickets.find(function(x){ return x.code === id; });
      out[id] = t ? t.status : '?';
    });
    var c = tickets.find(function(x){ return x.id === 'T-V370-CLOSE'; });
    out['V370-CLOSE'] = c ? c.status : '?';
    return JSON.stringify(out);
  })()`);
  check('V370-5 baseline (read ~15s after load, before the first 60s tick): no V370 notif yet; the 60s sweep timer is registered; the pilot resolved tickets T-1405-0009/0010/0011 are still resolved at baseline (the load-time sweep closed them locally but its save never reached the server — the client is not in network mode yet at load — so the pull reverted them to the server\'s resolved; tick 1 closes them again and the save lands, V370-6/V370-7) while the post-load fixture T-V370-CLOSE is still resolved; the pilot T-1405-0001 already has exactly 1 resolve-breach notif from the load-time sweep and 0 first-breach notifs', baseBreach.n === 0 && baseFirst.n === 0 && baseWarn.n === 0 && baseClose.n === 0 && baseOk.n === 0 && timerOn.timer === true && basePilotClosed['T-1405-0009'] === 'resolved' && basePilotClosed['T-1405-0010'] === 'resolved' && basePilotClosed['T-1405-0011'] === 'resolved' && basePilotClosed['V370-CLOSE'] === 'resolved' && basePilotBreach.n === 1 && basePilotFirst.n === 0, 'timer=' + JSON.stringify(timerOn) + ' breach=' + baseBreach.n + ' first=' + baseFirst.n + ' warn=' + baseWarn.n + ' close=' + baseClose.n + ' ok=' + baseOk.n + ' pilot=' + JSON.stringify(basePilotClosed) + ' pilotBreach=' + basePilotBreach.n + ' pilotFirst=' + basePilotFirst.n + ' badge=' + baseBadge.n + ' unread=' + baseUnread.n);
  note('slaWarned keys at baseline: ' + JSON.stringify(Object.keys((typeof stats !== 'undefined' && stats.slaWarned) || {})));

  // ================= THE BUG (first 60s tick) =================
  const tick1 = await waitFor(async () => { const c = await notifCount('T-V370-BREACH', 'مهلت حل را رد کرد'); return c.n === 1; }, 90000, 'first 60s tick pushes the BREACH notif');
  await sleep(1500);
  const after1Breach = await notifCount('T-V370-BREACH', 'مهلت حل را رد کرد');
  const after1First = await notifCount('T-V370-FIRST', 'مهلت اولین پاسخ را رد کرد');
  const after1Warn = await notifCount('T-V370-WARN', 'کمتر از ۴ ساعت');
  const after1Ok = await notifCount('T-V370-OK', 'مهلت حل');
  const after1PilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const after1PilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const after1Close = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V370-CLOSE'; });
    var p = {};
    ['T-1405-0009', 'T-1405-0010', 'T-1405-0011'].forEach(function(id){
      var pt = tickets.find(function(x){ return x.code === id; });
      p[id] = pt ? pt.status : '?';
    });
    return JSON.stringify({status: t ? t.status : '?', pilot: p});
  })()`);
  check('V370-6 THE BUG (the sweep must re-run without a reload): the first 60s tick pushes exactly 1 resolve-breach notif for T-V370-BREACH, exactly 1 first-breach notif for T-V370-FIRST, exactly 1 <4h warn for T-V370-WARN, auto-closes T-V370-CLOSE (resolved 5 days ago, default 4 days) and the three pilot resolved tickets T-1405-0009/0010/0011 (still resolved at baseline — the load-time close was reverted by the pull) and pushes exactly 1 first-breach notif for the pilot T-1405-0001 (its resolve-breach was already keyed at load, so tick 1 takes the first-breach branch) — and nothing for T-V370-OK; pre-fix the wait times out and every count stays 0', tick1 === true && after1Breach.n === 1 && after1First.n === 1 && after1Warn.n === 1 && after1Close.status === 'closed' && after1Close.pilot['T-1405-0009'] === 'closed' && after1Close.pilot['T-1405-0010'] === 'closed' && after1Close.pilot['T-1405-0011'] === 'closed' && after1PilotFirst.n === 1 && after1PilotBreach.n === 1 && after1Ok.n === 0, 'tick1=' + tick1 + ' breach=' + after1Breach.n + ' first=' + after1First.n + ' warn=' + after1Warn.n + ' close=' + JSON.stringify(after1Close) + ' pilotFirst=' + after1PilotFirst.n + ' pilotBreach=' + after1PilotBreach.n + ' ok=' + after1Ok.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvClose = await serverRec('tickets', 'T-V370-CLOSE');
  const srvBreach = await serverRec('tickets', 'T-V370-BREACH');
  const srvPilot9 = await serverRec('tickets', 'T-P09');
  check('V370-7 server state after tick 1: T-V370-CLOSE is closed on the server (the periodic sweep saved it) and the pilot T-1405-0009 is closed on the server too (the tick-1 save lands, unlike the load-time save); T-V370-BREACH is still open (a breach notif never changes status)', srvClose.found === true && srvClose.status === 'closed' && srvPilot9.found === true && srvPilot9.status === 'closed' && srvBreach.found === true && srvBreach.status === 'open', 'close=' + srvClose.status + ' pilot9=' + srvPilot9.status + ' breach=' + srvBreach.status);

  // ================= once-a-day gate (second 60s tick) =================
  await sleep(70000);
  const after2Breach = await notifCount('T-V370-BREACH', 'مهلت حل را رد کرد');
  const after2First = await notifCount('T-V370-FIRST', 'مهلت اولین پاسخ را رد کرد');
  const after2Warn = await notifCount('T-V370-WARN', 'کمتر از ۴ ساعت');
  const after2PilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const after2PilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const after2Ok = await notifCount('T-V370-OK', 'مهلت حل');
  check('V370-8 once-a-day gate: after a second 60s tick every count is unchanged (BREACH 1, FIRST 1, WARN 1, pilot first-breach 1, pilot resolve-breach 1, OK 0) — the periodic sweep never duplicates a notif', after2Breach.n === 1 && after2First.n === 1 && after2Warn.n === 1 && after2PilotFirst.n === 1 && after2PilotBreach.n === 1 && after2Ok.n === 0, 'breach=' + after2Breach.n + ' first=' + after2First.n + ' warn=' + after2Warn.n + ' pilotFirst=' + after2PilotFirst.n + ' pilotBreach=' + after2PilotBreach.n + ' ok=' + after2Ok.n);

  // ================= visibilitychange re-run =================
  await injectFixtures(FIX2);
  const visBase = await notifCount('T-V370-BR2', 'مهلت حل را رد کرد');
  const visCloseBase = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V370-CL2'; });
    return JSON.stringify({status: t ? t.status : '?'});
  })()`);
  await ev(`(function(){ document.dispatchEvent(new Event('visibilitychange')); return 'ok'; })()`);
  await sleep(2000);
  const visBreach = await notifCount('T-V370-BR2', 'مهلت حل را رد کرد');
  const visClose = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V370-CL2'; });
    return JSON.stringify({status: t ? t.status : '?'});
  })()`);
  check('V370-9 visibilitychange re-run: a breached ticket injected after tick 2 has no notif yet (baseline 0, still resolved for CL2) but a synthetic visibilitychange (tab visible again) pushes exactly 1 resolve-breach notif for T-V370-BR2 and auto-closes T-V370-CL2 — without waiting for the next 60s tick; pre-fix nothing happens', visBase.n === 0 && visCloseBase.status === 'resolved' && visBreach.n === 1 && visClose.status === 'closed', 'base=' + visBase.n + '/' + visCloseBase.status + ' after=' + visBreach.n + '/' + visClose.status);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvClose2 = await serverRec('tickets', 'T-V370-CL2');
  check('V370-10 server state after visibilitychange: T-V370-CL2 is closed on the server', srvClose2.found === true && srvClose2.status === 'closed', 'close2=' + srvClose2.status);

  // ================= unread badge grew by exactly 5, raw =================
  const rawBadge = await notifBadgeVal();
  const unreadNow = await unreadCount();
  check('V370-11 unread-notif badge grew by exactly 5 (tick 1: BREACH breach + FIRST first-breach + WARN <4h warn + pilot T-1405-0001 first-breach; tick 2: nothing; visibilitychange: BR2 breach) WITHOUT manual sync, and agrees with the unread count', rawBadge.present === true && rawBadge.n === baseBadge.n + 5 && unreadNow.n === baseUnread.n + 5, 'badge ' + baseBadge.n + '→' + rawBadge.n + ' (raw, no sync) unread=' + unreadNow.n + ' baselineUnread=' + baseUnread.n);

  // ================= keys + healthy ticket =================
  const keys = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({breachKey: w['breach:T-V370-BREACH'] || '', firstKey: w['first-breach:T-V370-FIRST'] || '', warnKey: w['T-V370-WARN'] || '', breach2Key: w['breach:T-V370-BR2'] || '', pilotFirstKey: w['first-breach:T-P01'] || '', pilotBreachKey: w['breach:T-P01'] || '', okKey: w['T-V370-OK'] || '', okBreachKey: w['breach:T-V370-OK'] || '', today: today});
  })()`);
  const finOk = await notifCount('T-V370-OK', 'مهلت حل');
  const finClose = await notifCount('T-V370-CLOSE', 'مهلت حل');
  const finClose2 = await notifCount('T-V370-CL2', 'مهلت حل');
  check('V370-12 distinct keys: BREACH has its breach key today, FIRST its first-breach key, WARN its plain warn key, BR2 its breach key, pilot T-P01 its first-breach key (tick 1) and its breach key (load-time; both keyed by ticket id T-P01, not the code T-1405-0001) — while OK has no key at all; the auto-closed CLOSE/CL2 got no notif', keys.breachKey === keys.today && keys.firstKey === keys.today && keys.warnKey === keys.today && keys.breach2Key === keys.today && keys.pilotFirstKey === keys.today && keys.pilotBreachKey === keys.today && keys.okKey === '' && keys.okBreachKey === '' && finOk.n === 0 && finClose.n === 0 && finClose2.n === 0, 'keys=' + JSON.stringify(keys) + ' ok=' + finOk.n + ' close=' + finClose.n + ' close2=' + finClose2.n);

  // ================= final: badge agrees, no console errors =================
  const fin = await notifBadgeNow();
  const cntF = await unreadCount();
  const finBreach = await notifCount('T-V370-BREACH', 'مهلت حل را رد کرد');
  const finFirst = await notifCount('T-V370-FIRST', 'مهلت اولین پاسخ را رد کرد');
  const finWarn = await notifCount('T-V370-WARN', 'کمتر از ۴ ساعت');
  const finBreach2 = await notifCount('T-V370-BR2', 'مهلت حل را رد کرد');
  const finPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const finPilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  check('V370-13 final: unread badge agrees with the unread count (baseline +5); BREACH breach 1, FIRST first-breach 1, WARN warn 1, BR2 breach 1, pilot first-breach 1 and pilot resolve-breach still 1 (the visibility sweep did not duplicate it)', fin.present === true && fin.n === cntF.n && fin.n === baseBadge.n + 5 && finBreach.n === 1 && finFirst.n === 1 && finWarn.n === 1 && finBreach2.n === 1 && finPilotFirst.n === 1 && finPilotBreach.n === 1, 'badge=' + fin.text + ' (' + fin.n + ') unread=' + cntF.n + ' baseline=' + baseBadge.n + ' breach=' + finBreach.n + ' first=' + finFirst.n + ' warn=' + finWarn.n + ' breach2=' + finBreach2.n + ' pilotFirst=' + finPilotFirst.n + ' pilotBreach=' + finPilotBreach.n);
  note('notif arithmetic: baseline unread ' + baseUnread.n + ' +1 (V370-6 BREACH breach) +1 (V370-6 FIRST first-breach) +1 (V370-6 WARN <4h warn) +1 (V370-6 pilot T-1405-0001 first-breach) +0 (V370-8 second tick) +1 (V370-9 BR2 breach) +0 (V370-10 auto-close) = ' + (baseUnread.n + 5));
  check('V370-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
