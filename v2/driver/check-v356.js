// check-v356.js — v3.56 drivercheck (marker v3.56-IMPORT-BADGES):
// JSON import (doImport in v2/work/template-v2.html, ~line 16525) imports
// tickets via _impColl(d.tickets, tickets, ...) and ends with
// `store.save(); renderAll();` — but never updateNotifBadges(). Importing
// a fresh open ticket in scope (or importing a status change that closes
// one) moves the scoped open count at once — yet #ticketBadge keeps the
// old count until the user does something else local (renderAll never
// calls updateNotifBadges — v3.49 note). This cycle adds the same
// updateNotifBadges() call after renderAll() at the end of doImport,
// with the marker comment; other behaviors and gates untouched. V356-5
// (import new open ticket) is the check that proves the bug pre-fix;
// V356-6 (import the same ticket closed) proves the reverse direction.
// The other doImport-adjacent suspects do NOT move the ticket count:
// actEntry/actLesson delete + the entry/lesson dialog save only touch
// entries/lessons (no tickets), so they are not this piece.
// PULL TIMER: the 5s periodic pull is stopped (clearInterval +
// __v2PullTimer=null) after the sup login, so no background refresh can
// mask the stale badge; it is restarted at the end. (The post-save pull
// in v2RecordSave cannot rescue it either: the import's own records are
// skipped by the U19 guards, applied=0 — v3.53 note.)
// SYNC READ: the decisive badge read is taken IN THE SAME JS task as the
// doImport call (doImport is synchronous: it mutates tickets + renderAll
// before returning). doImport is the exact function the #importFile
// change handler calls after FileReader loads the file; driving it
// directly keeps the read in the same task (FileReader.onload is async
// and would let the post-save pull race the read).
// SCOPE: run as supervisor; the imported ticket's requester sits in
// UNIT_A (مالی و اقتصادی) and myUnit is empty, so the ticket is in scope.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.56).
// Writes v356-results.json + v356-console.log
// Usage: EXPECTED_VER=3.55 bash v2/driver/run-one.sh v356 check-v356.js profile-v356
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v356');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.56';
const LOG = OUT + '/v356-console.log';
const JSON_OUT = OUT + '/v356-results.json';
const UNIT_A = 'مالی و اقتصادی';
const UA = 'U-V356-A'; // requester in UNIT_A (imported ticket stays in scope)
const IMP = 'T-V356-IMP'; // ticket imported open, then imported closed
const SIB = 'T-V356-SIB'; // sibling bulk-close fixture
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

// Drive the REAL import function the #importFile change handler calls,
// and read the badge IN THE SAME JS task, before any async pull can run
// (see the SYNC READ note above). doImport is synchronous, so the badge
// must be right the moment doImport returns.
async function doImportSync(payload, lookupId) {
  await clearToastLog();
  return evj(`(function(){
    doImport(JSON.stringify(${J(payload)}));
    var b=document.getElementById('ticketBadge');
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    var imp=${J(lookupId)} ? tickets.find(function(x){ return x.id===${J(lookupId)}; }) : null;
    var _tel = document.getElementById('toast');
    return JSON.stringify({ok:true,
      badgeSync: n==='' ? 0 : parseInt(n,10),
      found: !!imp, status: imp ? imp.status : '', inScope: imp ? inScopeTicket(imp) : false,
      scopedOpen: scopedTickets().filter(function(x){ return x.status==='new'||x.status==='open'||x.status==='pending'; }).length,
      toastsSameTask: (window.__toastLog || []).slice(), toastElText: _tel ? (_tel.textContent || '') : '<no-toast-el>',
      alertsSameTask: (window.__alertLog || []).slice(),
      toastIsWrapper: String(window.toast).indexOf('__toastLog') >= 0});
  })()`);
}

// Probe: does renderAll() + updateNotifBadges() throw in the current state?
// (doImport catches its own exceptions and alerts, so a throw inside the
// new badge call would silently swallow the import toast.)
async function probeBadges() {
  return evj(`(function(){
    try { renderAll(); updateNotifBadges(); return JSON.stringify({ok:true}); }
    catch(e){ return JSON.stringify({ok:false, err: String(e && (e.stack || e.message || e))}); }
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

function impTicket(status) {
  return { entries: [], lessons: [], deliveries: [], users: [], tickets: [
    { id: IMP, code: IMP, title: 'تیکت تستی v356 (واردشده)', desc: 'فیکسچر درایور v356', type: 'incident',
      categoryId: 'tc-software', topicId: '', priority: 'medium', status: status,
      requesterId: UA, assigneeId: '', createdAt: new Date().toISOString(),
      closedAt: status === 'closed' ? new Date().toISOString() : '' } ] };
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){
    window.__toastLog = [];
    var _t = window.toast;
    window.toast = function(m){ try { window.__toastLog.push(String(m)); } catch(e){} return _t(m); };
    return 'ok'; })()`);
  if (!SRV) { check('V356-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.56-IMPORT-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const oldMarker355 = tpl.split('v3.55-MYUNIT-BADGES').length - 1;
  const oldMarker353 = tpl.split('v3.53-REASSIGN-BADGES').length - 1;
  const oldMarker352 = tpl.split('v3.52-PULL-BADGES').length - 1;
  const oldMarker350 = tpl.split('v3.50-TAKE-BADGES').length - 1;
  const oldMarker349 = tpl.split('v3.49-TIMELINE-REFER-BADGES').length - 1;
  const oldMarker347 = tpl.split('v3.47-REFER-BADGES').length - 1;
  check('V356-0 built HTML shows ' + EXPECTED_VER + '; v3.55-MYUNIT-BADGES once, v3.53-REASSIGN-BADGES once, v3.52-PULL-BADGES twice, v3.50-TAKE-BADGES twice, v3.49-TIMELINE-REFER-BADGES once, v3.47-REFER-BADGES twice', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && oldMarker355 === 1 && oldMarker353 === 1 && oldMarker352 === 2 && oldMarker350 === 2 && oldMarker349 === 1 && oldMarker347 === 2, 'old355=' + oldMarker355 + ' old353=' + oldMarker353 + ' old352=' + oldMarker352 + ' old350=' + oldMarker350 + ' old349=' + oldMarker349 + ' old347=' + oldMarker347);
  check('V356-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  // One marker inside doImport (between function doImport and /*PURE2-START*/),
  // right next to its updateNotifBadges(). Pre-fix this is 0 — the marker
  // check itself fails pre-fix, as expected; V356-5/V356-6 are the bug proof.
  const diFn = tpl.indexOf('function doImport(');
  const diEnd = tpl.indexOf('/*PURE2-START*/', diFn);
  const m1 = diFn >= 0 ? tpl.indexOf(marker, diFn) : -1;
  const u1 = diFn >= 0 ? tpl.indexOf('updateNotifBadges();', diFn) : -1;
  check('V356-0c marker v3.56-IMPORT-BADGES once in template, inside doImport (next to updateNotifBadges)', markerCount === 1 && diFn > 0 && diEnd > diFn && m1 > diFn && m1 < diEnd && u1 > diFn && u1 < diEnd && Math.abs(m1 - u1) < 1000, 'markerTpl=' + markerCount + ' inDoImport=' + (m1 > diFn && m1 < diEnd) + ' updInDoImport=' + (u1 > diFn && u1 < diEnd));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V356-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V356-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  // Stop the 5s periodic pull so no background refresh can mask the
  // stale badge in the bug steps (restarted at the end).
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } return 'ok'; })()`);
  const impUi = await evj(`(function(){
    var b=document.getElementById('importBtn');
    var f=document.getElementById('importFile');
    return JSON.stringify({btn: !!b, file: !!f});
  })()`);
  check('V356-3 import UI present (importBtn + importFile input)', impUi.btn === true && impUi.file === true, JSON.stringify(impUi));

  // ================= fixtures (as sup) =================
  // Requester UA in UNIT_A — the imported ticket stays in scope.
  await ev(`(function(){
    if (!users.some(function(u){ return u.id===${J(UA)}; })) {
      users.push({ id: ${J(UA)}, firstName: 'کاربر', lastName: 'تستی v356 (' + ${J(UA)} + ')', nationalId: '5555555555', unit: ${J(UNIT_A)}, ou: '', office: '', status: 'در حال کار' });
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvUA = await serverRec('users', UA);
  const ids = await evj(`(function(){
    var uA=users.find(function(x){ return x.id===${J(UA)}; });
    return JSON.stringify({ a: !!uA, aUnit: uA ? (uA.unit||'') : '?',
      impT: tickets.some(function(t){ return t.id===${J(IMP)}; }) });
  })()`);
  check('V356-4 fixtures: requester A on UNIT_A on the server; imported ticket not present yet', ids.a === true && ids.aUnit === UNIT_A && ids.impT === false && srvUA.found === true && srvUA.unit === UNIT_A, JSON.stringify({ local: ids, server: 'UA=' + srvUA.unit }));

  // ================= baseline: badge == scoped open count =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  check('V356-5 baseline: badge == scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 1, 'badge=' + base.n + ' scopedOpen=' + cnt0.n);

  // ================= THE BUG (import new open ticket) =================
  // doImport with a fresh open ticket (requester UA, in scope). The scoped
  // open count grows by 1; the badge is read IN THE SAME TASK as the
  // doImport call: pre-fix it stays at the baseline (stale).
  const imp5 = await doImportSync(impTicket('open'), IMP);
  const tl5 = await toastLog();
  const probe5 = await probeBadges();
  check('V356-6 THE BUG (import): import a fresh OPEN ticket via doImport — ticket lands open + in scope, toast «رکورد یکپارچه», ticket badge grows to the scoped open count in the SAME task as the import', imp5.found === true && imp5.status === 'open' && imp5.inScope === true && imp5.toastsSameTask.some(function (m) { return m.indexOf('رکورد یکپارچه') >= 0; }) && imp5.badgeSync === imp5.scopedOpen && imp5.scopedOpen === base.n + 1, 'badgeSync ' + base.n + '→' + imp5.badgeSync + ' (same task) scopedOpen=' + imp5.scopedOpen + ' toastsSameTask=' + JSON.stringify(imp5.toastsSameTask) + ' toastEl=' + JSON.stringify(imp5.toastElText) + ' wrapper=' + imp5.toastIsWrapper + ' alertsSameTask=' + JSON.stringify(imp5.alertsSameTask) + ' probeBadges=' + JSON.stringify(probe5) + ' toastsLater=' + JSON.stringify(tl5));
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvImp5 = await serverRec('tickets', IMP);
  check('V356-7 server proof: imported ticket is open on the server', srvImp5.found === true && srvImp5.status === 'open' && srvImp5.requesterId === UA, 'server=' + srvImp5.status + '/' + srvImp5.requesterId);

  // ================= reverse (import the same ticket closed) =================
  // Import the same id with status closed: the scoped open count drops
  // back to the baseline; same-task read again — pre-fix the badge stays
  // at baseline+1.
  const imp6 = await doImportSync(impTicket('closed'), IMP);
  const tl6 = await toastLog();
  check('V356-8 reverse (import closed): import the same ticket with status closed via doImport — ticket lands closed, ticket badge drops back to the baseline in the SAME task as the import', imp6.found === true && imp6.status === 'closed' && imp6.badgeSync === imp6.scopedOpen && imp6.scopedOpen === base.n, 'badgeSync ' + (base.n + 1) + '→' + imp6.badgeSync + ' (same task) scopedOpen=' + imp6.scopedOpen + ' toasts=' + JSON.stringify(tl6));
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const srvImp6 = await serverRec('tickets', IMP);
  check('V356-9 server proof: imported ticket is closed on the server', srvImp6.found === true && srvImp6.status === 'closed', 'server=' + srvImp6.status);

  // ================= gate: import with no tickets (entry only) =================
  // Import a JSON with no tickets key at all: the scoped open count does
  // not move — the badge must stay exactly put in the same task.
  const bBefore10 = (await badgeNow()).n;
  const gate = await doImportSync({ entries: [{ code: 'E-V356-GATE', problem: 'ورودی تستی درایور v356', category: 'شبکه' }], lessons: [], deliveries: [], users: [] }, null);
  const cnt10 = await scopedOpenCount();
  check('V356-10 gate: import an entry-only JSON (no tickets) — scope unchanged, badge UNCHANGED in the same task as the import', gate.badgeSync === bBefore10 && cnt10.n === bBefore10, 'badgeSync ' + bBefore10 + '→' + gate.badgeSync + ' (same task) scopedOpen=' + cnt10.n);

  // ================= sibling (bulk close): still refreshes the badge -1 =================
  // Create SIB open directly, let the pull refresh the badge (+1), then
  // bulk-close it as sup — the v3.16 sibling path must refresh the badge
  // itself.
  await ev(`(function(){
    if (!tickets.some(function(t){ return t.id===${J(SIB)}; })) {
      tickets.push(normalizeTicket({ id: ${J(SIB)}, code: ${J(SIB)}, title: 'تیکت تستی v356 (خواهر)', desc: 'فیکسچر درایور v356', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: ${J(UA)}, assigneeId: '', createdAt: new Date().toISOString(), closedAt: '' }));
    }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const bBefore11 = (await badgeNow()).n;
  const cntBefore11 = await scopedOpenCount();
  await clearToastLog();
  const bulk11 = await bulkClose([SIB], 'بسته شد — تست v356');
  await sleep(1500);
  const tAfter11 = await ticketState(SIB);
  const rawAfter11 = await badgeVal();
  const cntAfter11 = await scopedOpenCount();
  const tlog11 = await toastLog();
  check('V356-11 sibling bulk close still refreshes the badge: bulk-close SIB (open -> closed), badge -1 WITHOUT manual sync, toast «۱ تیکت بسته شد»', bulk11.closed === 1 && tAfter11.found === true && tAfter11.status === 'closed' && !!tAfter11.closedAt && bBefore11 === cntBefore11.n && bBefore11 === base.n + 1 && rawAfter11.n === bBefore11 - 1 && cntAfter11.n === bBefore11 - 1 && tlog11.some(function (m) { return m.indexOf('۱ تیکت بسته شد') >= 0; }), 'bulk=' + JSON.stringify(bulk11) + ' local=' + tAfter11.status + ' badge ' + bBefore11 + '→' + rawAfter11.n + ' (raw, no sync) scopedOpen=' + cntAfter11.n + ' toasts=' + JSON.stringify(tlog11));

  // ================= final badge agrees with the scoped open count =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  const srvSibFin = await serverRec('tickets', SIB);
  check('V356-12 final badge agrees with the scoped open count and equals the baseline (import +1, import-closed -1, entry-only +0, sibling bulk close -1); SIB closed on the server', fin.present === true && fin.n === cntF.n && fin.n === base.n && srvSibFin.found === true && srvSibFin.status === 'closed', 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' baseline=' + base.n + ' serverSIB=' + srvSibFin.status);
  note('badge arithmetic: baseline ' + base.n + ' +1 (V356-6 import open) -1 (V356-8 import closed) +0 (V356-10 entry-only gate) -1 (V356-11 sibling bulk close, after +1 SIB fixture) = ' + base.n);
  check('V356-13 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
