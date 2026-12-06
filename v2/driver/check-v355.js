// check-v355.js — v3.55 drivercheck (marker v3.55-MYUNIT-BADGES):
// The «من کجام» (myUnit) select change handler in v2/work/template-v2.html
// (initMyUnit ~line 20208) sets myUnit, saves it and calls renderAll() —
// but never updateNotifBadges(). myUnit narrows EVERY scope: inScopeVals
// returns v.indexOf(myUnit) >= 0 when myUnit is set, so scopedTickets()
// (and the #ticketBadge open count) changes the moment the place changes
// — yet the badge keeps the old count until the user does something else
// local (renderAll never calls updateNotifBadges — v3.49 note; it refreshes
// updateMyTasksBadge/updateMzBadge/updateTrashBadge/updateAgentsBadge but
// not the notification badges). This cycle adds the same
// updateNotifBadges() call after renderAll() in that handler, with the
// marker comment; other behaviors and gates untouched. V355-5 (narrow) is
// the check that proves the bug pre-fix; V355-6 (widen back) proves the
// reverse direction too.
// PULL TIMER: the 5s periodic pull is stopped (clearInterval +
// __v2PullTimer=null) after the sup login, so no background refresh can
// mask the stale badge; it is restarted at the end. (The myUnit change
// itself does no store.save, so no post-POST pull is involved at all.)
// SYNC READ: the decisive badge read is taken IN THE SAME JS task as the
// change dispatch (setMyUnit returns badgeSync): the handler is
// synchronous, so the badge must be right the moment the change event
// returns. badgeNow() is used only for baselines / the final read.
// SCOPE: run as supervisor (unrestricted: coverageUnits() === null, so
// the select offers every unit + «همه واحدها»); narrowing to UNIT_A keeps
// only tickets whose requester sits in UNIT_A (plus unattributed ones,
// which inScopeTicket always keeps visible).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.55).
// Writes v355-results.json + v355-console.log
// Usage: EXPECTED_VER=3.54 bash v2/driver/run-one.sh v355 check-v355.js profile-v355
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v355');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.55';
const LOG = OUT + '/v355-console.log';
const JSON_OUT = OUT + '/v355-results.json';
const UNIT_A = 'مالی و اقتصادی';
const UNIT_B = 'منطقه ۱';
const UA = 'U-V355-A'; // requester in UNIT_A (stays in scope when narrowed to UNIT_A)
const UB = 'U-V355-B'; // requester in UNIT_B (drops out of scope when narrowed to UNIT_A)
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

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'',
      assigneeId:t.assigneeId||'', requesterId:t.requesterId||'', inScope: inScopeTicket(t), closedAt:t.closedAt||''});
  })()`);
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
      requesterId:d.requesterId||'', unit:d.unit||''});
  })()`);
}

async function toastLog() {
  return evj(`(function(){ return JSON.stringify(window.__toastLog || []); })()`);
}
async function clearToastLog() {
  await ev(`(function(){ window.__toastLog.length = 0; return 'ok'; })()`);
}

// #ticketBadge as the user sees it: visible text (Persian digits) + parsed count.
// NOTE: the badge stays empty until the first updateNotifBadges() (v334
// lesson) — badgeNow() syncs first, badgeVal() reads raw (so a missing
// refresh in the action under test is caught).
async function badgeVal() {
  return evj(`(function(){
    var b=document.getElementById('ticketBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function badgeNow() {
  await ev(`(function(){ updateNotifBadges(); return 'ok'; })()`);
  await sleep(400);
  return badgeVal();
}
async function scopedOpenCount() {
  return evj(`(function(){
    var n=scopedTickets().filter(function(t){ return t.status==='new'||t.status==='open'||t.status==='pending'; }).length;
    return JSON.stringify({n:n});
  })()`);
}

// Drive the REAL myUnit path: set the #myUnitSel value and dispatch the
// change event the user triggers by picking a place — and read the badge
// IN THE SAME JS task, before any async pull can run (see the SYNC READ
// note above). The handler is synchronous (set myUnit + saveMyUnit +
// toast + renderAll), so the badge must be right the moment the change
// event returns.
async function setMyUnit(unit) {
  await clearToastLog();
  return evj(`(function(){
    var sel=document.getElementById('myUnitSel');
    if(!sel) return JSON.stringify({ok:false, err:'nosel'});
    sel.value=${J(unit)};
    sel.dispatchEvent(new Event('change', {bubbles:true}));
    var b=document.getElementById('ticketBadge');
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({ok:true, myUnit: (typeof myUnit !== 'undefined' ? myUnit : null), selValue: sel.value,
      badgeSync: n==='' ? 0 : parseInt(n,10)});
  })()`);
}

async function bulkClose(ids, reason) {
  await ev(`(function(){ window.__promptQueue=[${J(reason)}]; return 'ok'; })()`);
  return evj(`(function(){
    ticketBulkSel.clear();
    ${J(ids)}.forEach(function(id){ ticketBulkSel.add(id); });
    var n=ticketBulkClose();
    return JSON.stringify({closed:n});
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V355-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.55-MYUNIT-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V355-0 built HTML shows ' + EXPECTED_VER + '; v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V355-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside initMyUnit's change handler (between function
  // initMyUnit and the unitsMgrBtn binding), right next to its
  // updateNotifBadges(). Pre-fix this is 0 — the marker check itself
  // fails pre-fix, as expected; V355-5/V355-6 are the bug proof.
  const imFn = tpl.indexOf('function initMyUnit()');
  const imEnd = tpl.indexOf("document.getElementById('unitsMgrBtn').onclick", imFn);
  const m1 = imFn >= 0 ? tpl.indexOf(marker, imFn) : -1;
  const u1 = imFn >= 0 ? tpl.indexOf('updateNotifBadges();', imFn) : -1;
  check('V355-0c marker v3.55-MYUNIT-BADGES once in template, inside initMyUnit change handler (next to updateNotifBadges)', markerCount === 1 && imFn > 0 && imEnd > imFn && m1 > imFn && m1 < imEnd && u1 > imFn && u1 < imEnd && Math.abs(m1 - u1) < 400, 'markerTpl=' + markerCount + ' inInitMyUnit=' + (m1 > imFn && m1 < imEnd) + ' updInInitMyUnit=' + (u1 > imFn && u1 < imEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V355-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V355-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  // Stop the 5s periodic pull so no background refresh can mask the
  // stale badge in the bug steps (restarted at the end).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const selOpts = await evj(`(function(){
    var sel=document.getElementById('myUnitSel');
    if(!sel) return JSON.stringify({present:false, opts:[]});
    var opts=Array.from(sel.options).map(function(o){ return o.value; });
    return JSON.stringify({present:true, disabled: !!sel.disabled, opts: opts, myUnit: (typeof myUnit !== 'undefined' ? myUnit : null)});
  })()`);
  check('V355-3 myUnit select present + enabled, offers UNIT_A + UNIT_B, place starts empty (fresh profile)', selOpts.present === true && selOpts.disabled === false && selOpts.opts.indexOf(UNIT_A) >= 0 && selOpts.opts.indexOf(UNIT_B) >= 0 && (selOpts.myUnit === '' || selOpts.myUnit === null), 'opts=' + selOpts.opts.length + ' hasA=' + (selOpts.opts.indexOf(UNIT_A) >= 0) + ' hasB=' + (selOpts.opts.indexOf(UNIT_B) >= 0) + ' myUnit="' + selOpts.myUnit + '"');

  // ================= fixtures (as sup) =================
  // A: open + requester UA (UNIT_A) — stays in scope when narrowed to UNIT_A.
  // B: open + requester UB (UNIT_B) — drops out of scope when narrowed to UNIT_A.
  await ev(`(function(){
    var mkUser = function(id, nid, unit){ if (!users.some(function(u){ return u.id===id; })) { users.push({ id: id, firstName: 'کاربر', lastName: 'تستی v355 (' + id + ')', nationalId: nid, unit: unit, ou: '', office: '', status: 'در حال کار' }); } };
    mkUser(${J(UA)}, '5555555555', ${J(UNIT_A)});
    mkUser(${J(UB)}, '6666666666', ${J(UNIT_B)});
    var mk = function(id, status, requester){ if (!tickets.some(function(t){ return t.id===id; })) { tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v355 (' + id + ')', desc: 'فیکسچر درایور v355', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: status, requesterId: requester, assigneeId: '', createdAt: new Date().toISOString(), closedAt: status === 'closed' ? new Date().toISOString() : '' })); } };
    mk('T-V355-A', 'open', ${J(UA)});
    mk('T-V355-B', 'open', ${J(UB)});
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var uA=users.find(function(x){ return x.id===${J(UA)}; });
    var uB=users.find(function(x){ return x.id===${J(UB)}; });
    return JSON.stringify({ a: !!uA, aUnit: uA ? (uA.unit||'') : '?', b: !!uB, bUnit: uB ? (uB.unit||'') : '?',
      aT: tickets.some(function(t){ return t.id==='T-V355-A'; }), bT: tickets.some(function(t){ return t.id==='T-V355-B'; }) });
  })()`);
  const srvA = await serverRec('tickets', 'T-V355-A');
  const srvB = await serverRec('tickets', 'T-V355-B');
  const srvUA = await serverRec('users', UA);
  const srvUB = await serverRec('users', UB);
  check('V355-4 fixtures: requesters A on UNIT_A / B on UNIT_B + A (open/UA) / B (open/UB) tickets on the server', ids.a === true && ids.aUnit === UNIT_A && ids.b === true && ids.bUnit === UNIT_B && ids.aT === true && ids.bT === true && srvA.found === true && srvA.status === 'open' && srvA.requesterId === UA && srvB.found === true && srvB.status === 'open' && srvB.requesterId === UB && srvUA.found === true && srvUA.unit === UNIT_A && srvUB.found === true && srvUB.unit === UNIT_B, JSON.stringify({ local: ids, server: 'A=' + srvA.requesterId + '/' + srvA.status + ' B=' + srvB.requesterId + '/' + srvB.status }));

  // ================= baseline: place empty, badge == scoped open count =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  const tA0 = await ticketState('T-V355-A');
  const tB0 = await ticketState('T-V355-B');
  check('V355-5 baseline (place empty): A + B both in scope, badge == scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 2 && tA0.found === true && tA0.inScope === true && tB0.found === true && tB0.inScope === true, 'badge=' + base.n + ' scopedOpen=' + cnt0.n + ' A.inScope=' + tA0.inScope + ' B.inScope=' + tB0.inScope);

  // ================= THE BUG (narrow): place -> UNIT_A =================
  // The real select change. After it, B (requester in UNIT_B) is out of
  // scope and the scoped open count drops; the badge is read IN THE SAME
  // TASK as the change dispatch: pre-fix it stays at the baseline (stale).
  const narrow = await setMyUnit(UNIT_A);
  const tA5 = await ticketState('T-V355-A');
  const tB5 = await ticketState('T-V355-B');
  const cnt5 = await scopedOpenCount();
  const tl5 = await toastLog();
  check('V355-6 THE BUG (narrow): pick place UNIT_A via the real select — myUnit lands, toast «محل تو: مالی و اقتصادی», B out of scope, ticket badge drops to the scoped open count in the SAME task as the change', narrow.ok === true && narrow.myUnit === UNIT_A && narrow.selValue === UNIT_A && tl5.some(function (m) { return m.indexOf('محل تو: ' + UNIT_A) >= 0; }) && tA5.found === true && tA5.inScope === true && tB5.found === true && tB5.inScope === false && narrow.badgeSync === cnt5.n && cnt5.n < base.n, 'myUnit=' + narrow.myUnit + ' badgeSync ' + base.n + '→' + narrow.badgeSync + ' (same task) scopedOpen=' + cnt5.n + ' A.inScope=' + tA5.inScope + ' B.inScope=' + tB5.inScope + ' toasts=' + JSON.stringify(tl5));

  // ================= reverse (widen): place -> '' (all units) =================
  // Same-task read again: pre-fix the badge stays at the narrowed value.
  const widen = await setMyUnit('');
  const tA6 = await ticketState('T-V355-A');
  const tB6 = await ticketState('T-V355-B');
  const cnt6 = await scopedOpenCount();
  const tl6 = await toastLog();
  check('V355-7 reverse (widen): pick «همه واحدها» via the real select — myUnit cleared, B back in scope, ticket badge back to the baseline in the SAME task as the change', widen.ok === true && widen.myUnit === '' && widen.selValue === '' && tl6.some(function (m) { return m.indexOf('همه واحدها') >= 0; }) && tA6.found === true && tA6.inScope === true && tB6.found === true && tB6.inScope === true && widen.badgeSync === cnt6.n && cnt6.n === base.n, 'myUnit="' + widen.myUnit + '" badgeSync ' + narrow.badgeSync + '→' + widen.badgeSync + ' (same task) scopedOpen=' + cnt6.n + ' baseline=' + base.n + ' toasts=' + JSON.stringify(tl6));

  // ================= gate: same place re-dispatched (no scope change) =================
  // Dispatch change with the same (empty) value: the handler runs again
  // but the scope does not move — the badge must stay exactly put.
  const bBefore8 = (await badgeNow()).n;
  const same = await setMyUnit('');
  const cnt8 = await scopedOpenCount();
  check('V355-8 gate: re-dispatch change with the same place (empty) — scope unchanged, badge UNCHANGED in the same task as the change', same.ok === true && same.myUnit === '' && same.badgeSync === bBefore8 && cnt8.n === bBefore8, 'badgeSync ' + bBefore8 + '→' + same.badgeSync + ' (same task) scopedOpen=' + cnt8.n);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Bulk-close B (open -> closed) as sup — the v3.16 sibling path must
  // refresh the badge itself.
  const bBefore9 = (await badgeNow()).n;
  await clearToastLog();
  const bulk9 = await bulkClose(['T-V355-B'], 'بسته شد — تست v355');
  await sleep(1500);
  const tAfter9 = await ticketState('T-V355-B');
  const rawAfter9 = await badgeVal();
  const cntAfter9 = await scopedOpenCount();
  const tlog9 = await toastLog();
  check('V355-9 sibling bulk close still refreshes the badge: bulk-close B (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk9.closed === 1 && tAfter9.found === true && tAfter9.status === 'closed' && !!tAfter9.closedAt && rawAfter9.n === bBefore9 - 1 && cntAfter9.n === bBefore9 - 1 && tlog9.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk9) + ' local=' + tAfter9.status + ' badge ' + bBefore9 + '→' + rawAfter9.n + ' (raw, no sync) scopedOpen=' + cntAfter9.n + ' toasts=' + JSON.stringify(tlog9));

  // ================= final badge agrees with the scoped open count =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  const srvBFin = await serverRec('tickets', 'T-V355-B');
  check('V355-10 final badge agrees with the scoped open count and equals baseline-1 (narrow/widen +0, same-place +0, sibling bulk close -1); B closed on the server', fin.present === true && fin.n === cntF.n && fin.n === base.n - 1 && srvBFin.found === true && srvBFin.status === 'closed', 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + base.n + ' serverB=' + srvBFin.status);
  note('badge arithmetic: baseline ' + base.n + ' +0 (V355-6 narrow, then V355-7 widen back) +0 (V355-8 same-place gate) -1 (V355-9 sibling bulk close) = ' + (base.n - 1));
  check('V355-11 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
