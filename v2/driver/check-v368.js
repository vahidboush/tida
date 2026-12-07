// check-v368.js — v3.68 drivercheck (marker v3.68-MANUAL-DUE-PAUSE):
// ticketDue(t, 'resolve') (v2/work/template-v2.html, ~line 7432) honours
// a manual slaResolveDue (v2.33: the manager-set deadline takes
// precedence over the category deadline) — but it early-returns the
// manual due BEFORE adding the pending pause, so a ticket with a manual
// resolve due never sees its SLA clock stop while pending: neither the
// live pause (status pending + pendingSince) nor the accumulated
// slaPausedMs that setTicketStatus banks on resume. A category-derived
// due and the first-response due both count the pause, so the manual due
// is the odd one out. Effect: the sweep sends a WRONG <4h resolve warn
// (or a wrong resolve-breach notif) for a paused ticket with a manual
// due, and ticketSlaState() reports it 'breached' while it is paused.
// This cycle makes the manual-due branch add the same pause offsets
// (accumulated slaPausedMs + live pendingSince pause) before returning,
// so the manual deadline is still the deadline — just paused like every
// other resolve due. V368-6 is the check that proves the bug pre-fix
// (wrong warn/breach notifs for the paused manual-due tickets);
// V368-4 proves it in the SLA math (ticketDue/ticketSlaState) itself;
// V368-7 proves the once-a-day gate + that no key is ever set for the
// paused tickets; V368-11 proves the manual due is still honoured
// (MANOK still warns) and the first-warn key never sets the plain key.
// HARNESS: the actor is the SUPERVISOR (scope inactive for sup, so all
// fixtures are visible). Fixtures are injected locally with createdAt
// ages chosen against tc-software (slaFirstH 4h, slaResolveH 24h):
// MANWARN manual due +2h, pending 3h, answered (pre-fix due +2h —
// wrong <4h warn fires; post-fix due +5h — nothing fires), MANBREACH
// manual due -1h, pending 3h, answered (pre-fix due past — wrong
// resolve-breach fires and sla is 'breached'; post-fix due +2h, sla
// 'ok' — so it gets a <4h warn instead of a breach notif), MANPAUSED manual due +1h, open, slaPausedMs 4h banked,
// answered (pre-fix due +1h — wrong warn; post-fix due +5h — nothing),
// MANOK manual due +2h, open, no pause, answered (control: the manual
// due is still honoured — <4h warn fires pre- AND post-fix), MANFIRST
// manual due +2h, pending 3h, NOT answered, created 6.5h ago (first due
// +30min: pre-fix the resolve warn wins on sweep 1 and the first-warn
// is deferred to sweep 2; post-fix the first-warn fires on sweep 1 and
// no resolve warn ever fires), CATPEND no manual due, pending 48h,
// created 48h ago (control: category due +24h, first due +4h —
// nothing fires either way), OK created 1h ago (nothing fires),
// AUTOCLOSE resolved 5 days ago by the sibling step (default
// autoCloseDays 4). The pilot seed also leaves T-P01 (status new,
// tc-hardware, created 2026-11-10, never answered): the load-time sweep
// (the standard build embeds the pilot tickets as __TICKETS_DATA__) warns
// its resolve breach at load, so on sweep 1 it takes the first-breach
// branch instead (+1 notif, counted explicitly in V368-6, with its
// resolve-breach count unchanged from baseline); the other pilot tickets
// were all answered, so they take no branch.
// NOTE (observed, pre-existing, same as v364): the baseline slaWarned
// read is empty while the server-side stats singleton retains the
// load-time breach keys (verified in kb-data.db) — the once-a-day gate
// itself is proven by V368-7/V368-11; the stats-sync path is a note for
// a later cycle. ticketSweeps() is called directly in-page (the U21
// pattern) so the load-time sweep is not needed. The 5s periodic pull is
// stopped after the baseline so no background refresh can interfere; it
// is restarted at the end.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.68).
// Writes v368-results.json + v368-console.log
// Usage: EXPECTED_VER=3.67 bash v2/driver/run-one.sh v368 check-v368.js profile-v368
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v368');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.68';
const LOG = OUT + '/v368-console.log';
const JSON_OUT = OUT + '/v368-results.json';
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
  // manualDueH: manual slaResolveDue, hours from now (negative = past).
  // pendingH: live pending pause, hours (pendingSince = now - pendingH).
  // pausedH: banked slaPausedMs, hours (accumulated on an earlier resume).
  // answered: firstResponseAt set 1h after creation (first-response SLA met).
  { id: 'T-V368-MANWARN', code: 'T-V368-MANWARN', ageH: 5, status: 'pending', manualDueH: 2, pendingH: 3, answered: true },
  { id: 'T-V368-MANBREACH', code: 'T-V368-MANBREACH', ageH: 6, status: 'pending', manualDueH: -1, pendingH: 3, answered: true },
  { id: 'T-V368-MANPAUSED', code: 'T-V368-MANPAUSED', ageH: 6, status: 'open', manualDueH: 1, pausedH: 4, answered: true },
  { id: 'T-V368-MANOK', code: 'T-V368-MANOK', ageH: 5, status: 'open', manualDueH: 2, answered: true },
  { id: 'T-V368-MANFIRST', code: 'T-V368-MANFIRST', ageH: 6.5, status: 'pending', manualDueH: 2, pendingH: 3, answered: false },
  { id: 'T-V368-CATPEND', code: 'T-V368-CATPEND', ageH: 48, status: 'pending', pendingH: 48 },
  { id: 'T-V368-OK', code: 'T-V368-OK', ageH: 1, status: 'open' },
  { id: 'T-V368-AUTOCLOSE', code: 'T-V368-AUTOCLOSE', ageH: 1, status: 'open' },
];

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V368-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.68-MANUAL-DUE-PAUSE';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker367 = tpl.split('v3.67-FIRST-WARN').length - 1;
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
  check('V368-0 built HTML shows ' + EXPECTED_VER + '; v3.67-FIRST-WARN once, v3.64-FIRST-BREACH-NOTIF once, v3.62-SLA-BREACH-NOTIF once, v3.59-AD-BADGES once, v3.58-TRIAGE-BADGES once, v3.56-IMPORT-BADGES once, v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker367 === 1 && oldMarker364 === 1 && oldMarker362 === 1 && oldMarker359 === 1 && oldMarker358 === 1 && oldMarker356 === 1 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old367=' + oldMarker367 + ' old364=' + oldMarker364 + ' old362=' + oldMarker362 + ' old359=' + oldMarker359 + ' old358=' + oldMarker358 + ' old356=' + oldMarker356 + ' old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V368-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside ticketDue (between function ticketDue and the
  // next top-level function ticketSlaState), right next to the
  // slaResolveDue early-return. Pre-fix this is 0 — the marker check
  // itself fails pre-fix, as expected; V368-6 is the bug proof.
  const atFn = tpl.indexOf('function ticketDue(');
  const atEnd = tpl.indexOf('function ticketSlaState(', atFn);
  const m1 = atFn >= 0 ? tpl.indexOf(marker, atFn) : -1;
  const u1 = atFn >= 0 ? tpl.indexOf('slaResolveDue', atFn) : -1;
  check('V368-0c marker v3.68-MANUAL-DUE-PAUSE once in template, inside ticketDue (next to the slaResolveDue early-return)', markerCount === 1 && atFn > 0 && atEnd > atFn && m1 > atFn && m1 < atEnd && u1 > atFn && u1 < atEnd && Math.abs(m1 - u1) < 1200, 'markerTpl=' + markerCount + ' inTicketDue=' + (m1 > atFn && m1 < atEnd) + ' textInTicketDue=' + (u1 > atFn && u1 < atEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V368-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V368-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V368-3 roster synced (14 entries) + OP1/OP2 are role-op (نیما عسگری / بهروز کریمی)', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);

  // ================= fixtures (as sup) =================
  // Upsert the eight fixture tickets with FRESH ages (so a re-run on the
  // same seeded server cannot turn WARN into BREACH), clear any stale
  // V368 notifs + slaWarned keys from an earlier run in this profile.
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - d.ageH * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v368 (' + d.id + ')', desc: 'فیکسچر درایور v368', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.status === 'pending' && d.pendingH) base.pendingSince = new Date(now - d.pendingH * 3600000).toISOString();
      // Answered fixtures met their first-response SLA 1h after creation.
      if (d.answered) base.firstResponseAt = new Date(now - (d.ageH - 1) * 3600000).toISOString();
      // Manual resolve due (v2.33 override) + banked pause, per fixture.
      if (typeof d.manualDueH === 'number') base.slaResolveDue = new Date(now + d.manualDueH * 3600000).toISOString();
      if (d.pausedH) base.slaPausedMs = d.pausedH * 3600000;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = ''; t.closedAt = ''; t.firstResponseAt = base.firstResponseAt || ''; t.slaPausedMs = base.slaPausedMs || 0; t.pendingSince = base.pendingSince || ''; t.slaResolveDue = base.slaResolveDue || ''; }
    });
    if (typeof notifs !== 'undefined') { notifs = notifs.filter(function(n){ return (n.text || '').indexOf('V368') < 0; }); saveColl(KEY_NOTIF, notifs); }
    if (typeof stats !== 'undefined') { stats.slaWarned = stats.slaWarned || {}; ['T-V368-MANWARN','T-V368-MANBREACH','T-V368-MANPAUSED','T-V368-MANOK','T-V368-MANFIRST','T-V368-CATPEND','T-V368-OK','T-V368-AUTOCLOSE'].forEach(function(id){ delete stats.slaWarned[id]; delete stats.slaWarned['breach:' + id]; delete stats.slaWarned['first-breach:' + id]; delete stats.slaWarned['first-warn:' + id]; }); }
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
  check('V368-4 fixtures: 8 tickets on the server (assignee OP1) with the right SLA math — MANWARN manual due +2h + 3h live pause = due ~+5h, sla ok; MANBREACH manual due -1h + 3h pause = due ~+2h, sla ok (NOT breached); MANPAUSED manual due +1h + 4h banked pause = due ~+5h; MANOK manual due +2h, no pause, due ~+2h (control: manual due still honoured); MANFIRST first due ~+30min AND resolve due ~+5h (manual + pause); CATPEND category due ~+24h, first due ~+4h (pending pause counted); OK due ~+23h; AUTOCLOSE open', fx['T-V368-MANWARN'].found === true && fx['T-V368-MANWARN'].status === 'pending' && fx['T-V368-MANWARN'].sla === 'ok' && fx['T-V368-MANWARN'].dueInH >= 4 && fx['T-V368-MANWARN'].dueInH <= 6 && fx['T-V368-MANBREACH'].found === true && fx['T-V368-MANBREACH'].status === 'pending' && fx['T-V368-MANBREACH'].sla === 'ok' && fx['T-V368-MANBREACH'].dueInH >= 1 && fx['T-V368-MANBREACH'].dueInH <= 3 && fx['T-V368-MANPAUSED'].found === true && fx['T-V368-MANPAUSED'].sla === 'ok' && fx['T-V368-MANPAUSED'].dueInH >= 4 && fx['T-V368-MANPAUSED'].dueInH <= 6 && fx['T-V368-MANOK'].found === true && fx['T-V368-MANOK'].sla === 'ok' && fx['T-V368-MANOK'].dueInH >= 1 && fx['T-V368-MANOK'].dueInH <= 3 && fx['T-V368-MANFIRST'].found === true && fx['T-V368-MANFIRST'].status === 'pending' && fx['T-V368-MANFIRST'].sla === 'ok' && fx['T-V368-MANFIRST'].firstDueInH >= 0 && fx['T-V368-MANFIRST'].firstDueInH <= 1 && fx['T-V368-MANFIRST'].dueInH >= 4 && fx['T-V368-MANFIRST'].dueInH <= 6 && fx['T-V368-CATPEND'].found === true && fx['T-V368-CATPEND'].dueInH >= 20 && fx['T-V368-CATPEND'].firstDueInH >= 3 && fx['T-V368-CATPEND'].firstDueInH <= 5 && fx['T-V368-OK'].found === true && fx['T-V368-OK'].dueInH >= 20 && fx['T-V368-AUTOCLOSE'].found === true && srvFx['T-V368-MANWARN'].found === true && srvFx['T-V368-MANWARN'].status === 'pending' && srvFx['T-V368-MANBREACH'].found === true && srvFx['T-V368-MANBREACH'].status === 'pending' && srvFx['T-V368-MANPAUSED'].found === true && srvFx['T-V368-MANPAUSED'].status === 'open' && srvFx['T-V368-MANOK'].found === true && srvFx['T-V368-MANOK'].status === 'open' && srvFx['T-V368-MANFIRST'].found === true && srvFx['T-V368-MANFIRST'].status === 'pending' && srvFx['T-V368-CATPEND'].found === true && srvFx['T-V368-OK'].found === true && srvFx['T-V368-AUTOCLOSE'].found === true, 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));

  // ================= baseline; stop the 5s pull =================
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const baseBadge = await notifBadgeNow();
  const baseUnread = await unreadCount();
  const baseManWarn = await notifCount('T-V368-MANWARN', 'کمتر از ۴ ساعت');
  const baseManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const baseManPaused = await notifCount('T-V368-MANPAUSED', 'کمتر از ۴ ساعت');
  const baseManOk = await notifCount('T-V368-MANOK', 'کمتر از ۴ ساعت');
  const baseManFirstWarn = await notifCount('T-V368-MANFIRST', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد');
  const baseManFirstWarn2 = await notifCount('T-V368-MANFIRST', 'کمتر از ۴ ساعت');
  const basePilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  check('V368-5 baseline: no V368 warn/breach/first-warn notif yet; unread-notif badge synced to the unread count; 5s pull stopped', baseManWarn.n === 0 && baseManBreach.n === 0 && baseManPaused.n === 0 && baseManOk.n === 0 && baseManFirstWarn.n === 0 && baseManFirstWarn2.n === 0 && baseBadge.present === true && baseBadge.n === baseUnread.n, 'manWarn=' + baseManWarn.n + ' manBreach=' + baseManBreach.n + ' manPaused=' + baseManPaused.n + ' manOk=' + baseManOk.n + ' manFirstWarn=' + baseManFirstWarn.n + ' manFirstWarn2=' + baseManFirstWarn2.n + ' badge=' + baseBadge.n + ' unread=' + baseUnread.n);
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
  const after1ManWarn = await notifCount('T-V368-MANWARN', 'کمتر از ۴ ساعت');
  const after1ManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const after1ManBreachWarn = await notifCount('T-V368-MANBREACH', 'کمتر از ۴ ساعت');
  const after1ManPaused = await notifCount('T-V368-MANPAUSED', 'کمتر از ۴ ساعت');
  const after1ManOk = await notifCount('T-V368-MANOK', 'کمتر از ۴ ساعت');
  const after1ManFirstWarn = await notifCount('T-V368-MANFIRST', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد');
  const after1ManFirstWarn2 = await notifCount('T-V368-MANFIRST', 'کمتر از ۴ ساعت');
  const after1PilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  const after1PilotBreach = await notifCount('T-1405-0001', 'مهلت حل را رد کرد');
  const after1Ok = await notifCount('T-V368-OK', 'مهلت حل');
  const after1CatPend = await notifCount('T-V368-CATPEND', 'مهلت حل');
  const after1Auto = await notifCount('T-V368-AUTOCLOSE', 'مهلت حل');
  check('V368-6 THE BUG (manual due must count the pending pause): one ticketSweeps() pushes NO <4h warn for T-V368-MANWARN (manual due +2h + 3h live pause = +5h), NO resolve-breach notif for T-V368-MANBREACH (manual due -1h + 3h pause = +2h — it gets a <4h warn instead, exactly 1) and NO <4h warn for T-V368-MANPAUSED (manual due +1h + 4h banked pause = +5h) — but exactly 1 <4h warn for the unpaused control T-V368-MANOK (manual due +2h, still honoured) and exactly 1 first-warn for T-V368-MANFIRST (first due ~+30min; resolve due ~+5h so NO resolve warn for it on sweep 1), and none for OK / CATPEND / AUTOCLOSE; the stale pilot ticket T-1405-0001 (never answered since 2026-11-10) already has exactly 1 resolve-breach notif from the load-time sweep (see baseline note) and sweep 1 adds NO second one, but pushes exactly 1 first-breach notif for it', sweep1.warned === 4 && after1ManWarn.n === 0 && after1ManBreach.n === 0 && after1ManBreachWarn.n === 1 && after1ManPaused.n === 0 && after1ManOk.n === 1 && after1ManFirstWarn.n === 1 && after1ManFirstWarn2.n === 0 && after1PilotFirst.n === 1 && after1PilotBreach.n === basePilotBreach.n && basePilotBreach.n === 1 && after1Ok.n === 0 && after1CatPend.n === 0 && after1Auto.n === 0, 'sweep=' + JSON.stringify(sweep1) + ' manWarn=' + after1ManWarn.n + ' manBreach=' + after1ManBreach.n + ' manBreachWarn=' + after1ManBreachWarn.n + ' manPaused=' + after1ManPaused.n + ' manOk=' + after1ManOk.n + ' manFirstWarn=' + after1ManFirstWarn.n + ' manFirstWarn2=' + after1ManFirstWarn2.n + ' pilotFirst=' + after1PilotFirst.n + ' pilotBreach=' + after1PilotBreach.n + ' basePilotBreach=' + basePilotBreach.n + ' ok=' + after1Ok.n + ' catPend=' + after1CatPend.n + ' auto=' + after1Auto.n);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);

  // ================= once-a-day gate (second sweep) =================
  const sweep2 = await evj(`(function(){ var r = ticketSweeps(); return JSON.stringify(r); })()`);
  await sleep(800);
  const after2ManWarn = await notifCount('T-V368-MANWARN', 'کمتر از ۴ ساعت');
  const after2ManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const after2ManBreachWarn = await notifCount('T-V368-MANBREACH', 'کمتر از ۴ ساعت');
  const after2ManPaused = await notifCount('T-V368-MANPAUSED', 'کمتر از ۴ ساعت');
  const after2ManOk = await notifCount('T-V368-MANOK', 'کمتر از ۴ ساعت');
  const after2ManFirstWarn = await notifCount('T-V368-MANFIRST', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد');
  const after2ManFirstWarn2 = await notifCount('T-V368-MANFIRST', 'کمتر از ۴ ساعت');
  const keys = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({manWarnKey: w['T-V368-MANWARN'] || '', manBreachKey: w['breach:T-V368-MANBREACH'] || '', manBreachWarnKey: w['T-V368-MANBREACH'] || '', manPausedKey: w['T-V368-MANPAUSED'] || '', manOkKey: w['T-V368-MANOK'] || '', manFirstWarnKey: w['first-warn:T-V368-MANFIRST'] || '', manFirstPlainKey: w['T-V368-MANFIRST'] || '', today: today});
  })()`);
  check('V368-7 once-a-day gate: a second ticketSweeps() warns NOTHING (sweep warned exactly 0) — MANOK/MANFIRST/MANBREACH are already keyed today so no duplicates, and the paused tickets (MANWARN/MANPAUSED) still take no branch at all; MANOK has its plain warn key today, MANBREACH its plain warn key today (NOT a breach key) and MANFIRST its first-warn key today, while MANWARN has NO plain key and MANPAUSED has NO plain key (the pause suppressed the warn — not the once-a-day gate, which would have left a key behind)', sweep2.warned === 0 && after2ManWarn.n === 0 && after2ManBreach.n === 0 && after2ManBreachWarn.n === 1 && after2ManPaused.n === 0 && after2ManOk.n === 1 && after2ManFirstWarn.n === 1 && after2ManFirstWarn2.n === 0 && keys.manOkKey === keys.today && keys.manBreachWarnKey === keys.today && keys.manFirstWarnKey === keys.today && keys.manWarnKey === '' && keys.manBreachKey === '' && keys.manPausedKey === '', 'sweep2=' + JSON.stringify(sweep2) + ' manWarn=' + after2ManWarn.n + ' manBreach=' + after2ManBreach.n + ' manBreachWarn=' + after2ManBreachWarn.n + ' manPaused=' + after2ManPaused.n + ' manOk=' + after2ManOk.n + ' manFirstWarn=' + after2ManFirstWarn.n + ' manFirstWarn2=' + after2ManFirstWarn2.n + ' keys=' + JSON.stringify(keys));

  // ================= unread badge grew by exactly 4, raw =================
  const rawBadge = await notifBadgeVal();
  const unreadNow = await unreadCount();
  check('V368-8 unread-notif badge grew by exactly 4 (sweep 1: <4h warn for MANOK + first-warn for MANFIRST + <4h warn for MANBREACH + pilot T-1405-0001 first-breach; sweep 2: nothing) WITHOUT manual sync, and agrees with the unread count', rawBadge.present === true && rawBadge.n === baseBadge.n + 4 && unreadNow.n === baseUnread.n + 4, 'badge ' + baseBadge.n + '→' + rawBadge.n + ' (raw, no sync) unread=' + unreadNow.n + ' baselineUnread=' + baseUnread.n);

  // ================= sibling: auto-close still works =================
  const autoRes = await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === 'T-V368-AUTOCLOSE'; });
    if (!t) return JSON.stringify({found:false});
    setTicketStatus(t, 'resolved');
    t.resolvedAt = new Date(Date.now() - 5 * 86400000).toISOString();
    var r = ticketSweeps();
    var t2 = tickets.find(function(x){ return x.id === 'T-V368-AUTOCLOSE'; });
    return JSON.stringify({found:true, status: t2.status, closed: r.closed});
  })()`);
  await sleep(1500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvAuto = await serverRec('tickets', 'T-V368-AUTOCLOSE');
  const afterAuto = await notifCount('T-V368-AUTOCLOSE', 'مهلت حل');
  check('V368-9 sibling auto-close still works: AUTOCLOSE resolved 5 days ago closes on the sweep (default 4 days), no notif for it, closed on the server', autoRes.found === true && autoRes.status === 'closed' && autoRes.closed >= 1 && srvAuto.found === true && srvAuto.status === 'closed' && afterAuto.n === 0, 'local=' + JSON.stringify(autoRes) + ' server=' + srvAuto.status + ' notifs=' + afterAuto.n);

  // ================= gate: pending pause + healthy ticket =================
  const pendState = await evj(`(function(){
    var mw = tickets.find(function(x){ return x.id === 'T-V368-MANWARN'; });
    var mb = tickets.find(function(x){ return x.id === 'T-V368-MANBREACH'; });
    var mp = tickets.find(function(x){ return x.id === 'T-V368-MANPAUSED'; });
    var cp = tickets.find(function(x){ return x.id === 'T-V368-CATPEND'; });
    var o = tickets.find(function(x){ return x.id === 'T-V368-OK'; });
    return JSON.stringify({mwSla: mw ? ticketSlaState(mw) : '?', mwDueInH: mw ? Math.round((ticketDue(mw,'resolve') - Date.now())/3600000) : -999, mbSla: mb ? ticketSlaState(mb) : '?', mbDueInH: mb ? Math.round((ticketDue(mb,'resolve') - Date.now())/3600000) : -999, mpSla: mp ? ticketSlaState(mp) : '?', mpDueInH: mp ? Math.round((ticketDue(mp,'resolve') - Date.now())/3600000) : -999, cpSla: cp ? ticketSlaState(cp) : '?', cpDueInH: cp ? Math.round((ticketDue(cp,'resolve') - Date.now())/3600000) : -999, cpFirstDueInH: cp ? Math.round((ticketDue(cp,'first') - Date.now())/3600000) : -999, okSla: o ? ticketSlaState(o) : '?'});
  })()`);
  const finalOk = await notifCount('T-V368-OK', 'مهلت حل');
  const finalCatPend = await notifCount('T-V368-CATPEND', 'مهلت حل');
  const finalManWarn = await notifCount('T-V368-MANWARN', 'مهلت حل');
  const finalManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const finalManBreachWarn = await notifCount('T-V368-MANBREACH', 'کمتر از ۴ ساعت');
  const finalManPaused = await notifCount('T-V368-MANPAUSED', 'مهلت حل');
  check('V368-10 gate: MANWARN still has its resolve due ~+5h away, MANBREACH ~+2h (and exactly 1 <4h warn, 0 breach notifs), MANPAUSED ~+5h (pauses still counted after all sweeps) and CATPEND still ~+24h / first due ~+4h, OK still «ok» — MANWARN/MANPAUSED/CATPEND/OK got no notif at all after all sweeps', pendState.mwSla === 'ok' && pendState.mwDueInH >= 4 && pendState.mbSla === 'ok' && pendState.mbDueInH >= 1 && pendState.mpSla === 'ok' && pendState.mpDueInH >= 4 && pendState.cpSla === 'ok' && pendState.cpDueInH >= 20 && pendState.cpFirstDueInH >= 3 && pendState.okSla === 'ok' && finalOk.n === 0 && finalCatPend.n === 0 && finalManWarn.n === 0 && finalManBreach.n === 0 && finalManBreachWarn.n === 1 && finalManPaused.n === 0, 'pend=' + JSON.stringify(pendState) + ' okNotifs=' + finalOk.n + ' catPendNotifs=' + finalCatPend.n + ' manWarnNotifs=' + finalManWarn.n + ' manBreachNotifs=' + finalManBreach.n + ' manBreachWarnNotifs=' + finalManBreachWarn.n + ' manPausedNotifs=' + finalManPaused.n);

  // ================= distinct key: manual due still honoured, first-warn key never sets the plain key =================
  // MANOK is the unpaused manual-due control: exactly 1 <4h warn, plain
  // key today. MANFIRST got its first-warn on sweep 1: exactly 1
  // first-warn notif, first-warn key today, but NO plain warn key (it
  // never took the resolve-warn branch). MANBREACH got its <4h warn on
  // sweep 1 (plain key today, NO breach key, NO breach notif).
  // MANWARN/MANPAUSED took no branch at all: no notifs, no keys.
  const keysB = await evj(`(function(){
    var w = (typeof stats !== 'undefined' && stats.slaWarned) ? stats.slaWarned : {};
    var today = new Date().toISOString().slice(0, 10);
    return JSON.stringify({manOkKey: w['T-V368-MANOK'] || '', manFirstWarnKey: w['first-warn:T-V368-MANFIRST'] || '', manFirstPlainKey: w['T-V368-MANFIRST'] || '', manWarnKey: w['T-V368-MANWARN'] || '', manBreachKey: w['breach:T-V368-MANBREACH'] || '', manBreachWarnKey: w['T-V368-MANBREACH'] || '', manPausedKey: w['T-V368-MANPAUSED'] || '', today: today});
  })()`);
  const bManOk = await notifCount('T-V368-MANOK', 'کمتر از ۴ ساعت');
  const bManFirstWarn = await notifCount('T-V368-MANFIRST', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد');
  const bManFirstWarn2 = await notifCount('T-V368-MANFIRST', 'کمتر از ۴ ساعت');
  const bManWarn = await notifCount('T-V368-MANWARN', 'کمتر از ۴ ساعت');
  const bManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const bManBreachWarn = await notifCount('T-V368-MANBREACH', 'کمتر از ۴ ساعت');
  const bManPaused = await notifCount('T-V368-MANPAUSED', 'کمتر از ۴ ساعت');
  check('V368-11 distinct key: the manual due is still honoured (MANOK has exactly 1 <4h warn, plain key today; MANBREACH has exactly 1 <4h warn, plain warn key today, and NO breach key and NO breach notif) and the first-warn key never sets the plain key (MANFIRST has exactly 1 first-warn notif + first-warn key today but NO plain warn key and NO resolve warn); the paused tickets MANWARN/MANPAUSED have no notifs and no keys at all', bManOk.n === 1 && bManFirstWarn.n === 1 && bManFirstWarn2.n === 0 && bManWarn.n === 0 && bManBreach.n === 0 && bManBreachWarn.n === 1 && bManPaused.n === 0 && keysB.manOkKey === keysB.today && keysB.manFirstWarnKey === keysB.today && keysB.manFirstPlainKey === '' && keysB.manWarnKey === '' && keysB.manBreachKey === '' && keysB.manBreachWarnKey === keysB.today && keysB.manPausedKey === '', 'manOk=' + bManOk.n + ' manFirstWarn=' + bManFirstWarn.n + ' manFirstWarn2=' + bManFirstWarn2.n + ' manWarn=' + bManWarn.n + ' manBreach=' + bManBreach.n + ' manBreachWarn=' + bManBreachWarn.n + ' manPaused=' + bManPaused.n + ' keys=' + JSON.stringify(keysB));

  // ================= final: badge agrees, no console errors =================
  const fin = await notifBadgeNow();
  const cntF = await unreadCount();
  const finManOk = await notifCount('T-V368-MANOK', 'کمتر از ۴ ساعت');
  const finManFirstWarn = await notifCount('T-V368-MANFIRST', 'کمتر از ۱ ساعت تا مهلت اولین پاسخ دارد');
  const finManFirstWarn2 = await notifCount('T-V368-MANFIRST', 'کمتر از ۴ ساعت');
  const finManWarn = await notifCount('T-V368-MANWARN', 'کمتر از ۴ ساعت');
  const finManBreach = await notifCount('T-V368-MANBREACH', 'مهلت حل را رد کرد');
  const finManBreachWarn = await notifCount('T-V368-MANBREACH', 'کمتر از ۴ ساعت');
  const finManPaused = await notifCount('T-V368-MANPAUSED', 'کمتر از ۴ ساعت');
  const finPilotFirst = await notifCount('T-1405-0001', 'مهلت اولین پاسخ را رد کرد');
  check('V368-12 final: unread badge agrees with the unread count (baseline +4); MANOK warn 1, MANFIRST first-warn 1 and no resolve warn, MANBREACH warn 1 and breach 0, MANWARN/MANPAUSED still 0, pilot T-1405-0001 first-breach 1', fin.present === true && fin.n === cntF.n && fin.n === baseBadge.n + 4 && finManOk.n === 1 && finManFirstWarn.n === 1 && finManFirstWarn2.n === 0 && finManWarn.n === 0 && finManBreach.n === 0 && finManBreachWarn.n === 1 && finManPaused.n === 0 && finPilotFirst.n === 1, 'badge=' + fin.text + ' (' + fin.n + ') unread=' + cntF.n + ' baseline=' + baseBadge.n + ' manOk=' + finManOk.n + ' manFirstWarn=' + finManFirstWarn.n + ' manFirstWarn2=' + finManFirstWarn2.n + ' manWarn=' + finManWarn.n + ' manBreach=' + finManBreach.n + ' manBreachWarn=' + finManBreachWarn.n + ' manPaused=' + finManPaused.n + ' pilotFirst=' + finPilotFirst.n);
  note('notif arithmetic: baseline unread ' + baseUnread.n + ' +1 (V368-6 MANOK <4h warn) +1 (V368-6 MANFIRST first-warn) +1 (V368-6 MANBREACH <4h warn, not a breach) +1 (V368-6 pilot T-1405-0001 first-breach) +0 (V368-7 second sweep) +0 (V368-9 auto-close) +0 (V368-10 gates) +0 (V368-11 distinct key) = ' + (baseUnread.n + 4));
  check('V368-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
