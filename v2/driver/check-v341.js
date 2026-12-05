// check-v341.js — v3.41 drivercheck (marker v3.41-TRASH-RESTORE-BADGES):
// trashRestore(id) puts a trashed ticket back into `tickets` (an open ticket
// restores the open count +1; a restored down server likewise changes the
// down count) but NEVER called updateNotifBadges(), while every sibling
// ticket path (delete-to-trash, tDetailResolve, tDetailReopen /
// tDetailReopenClosed, ticketCloseWithReason, ticketBulkClose/Reopen/
// Resolve, bulkApply, tDetailSave, mergeTickets) refreshes the badges.
// Restoring an open ticket therefore left #ticketBadge stale until the next
// reload/refresh. This cycle adds the same updateNotifBadges() call inside
// trashRestore, right after the save + render (one save + one render +
// badge refresh). Server-side state is verified via /api/records after each
// restore; badge deltas are measured against a re-synced baseline before
// each action (everything runs as supervisor, so the scope never changes).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.41).
// Writes v341-results.json + v341-console.log
// Usage: bash v2/driver/run-one.sh v341 check-v341.js profile-v341 [EXPECTED_VER=3.41]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v341');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.41';
const LOG = OUT + '/v341-console.log';
const JSON_OUT = OUT + '/v341-results.json';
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, id:t.id, status:t.status, title:t.title||'', priority:t.priority||'', categoryId:t.categoryId||'', topicId:t.topicId||'', assigneeId:t.assigneeId||'',
      solution:t.solution||'', closedAt:t.closedAt||'', resolvedAt:t.resolvedAt||'',
      mergedInto:t.mergedInto||'', updatedAt:t.updatedAt||'', histLen:(t.history||[]).length,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,6)});
  })()`);
}

// Server-side ticket state (proves the restore pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', title:d.title||'', priority:d.priority||'', categoryId:d.categoryId||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', closedAt:d.closedAt||'', resolvedAt:d.resolvedAt||'', mergedInto:d.mergedInto||'',
      updatedAt:d.updatedAt||'', histLen:(d.history||[]).length,
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,5)});
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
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
    return JSON.stringify({n:n, badgeText: (function(){ var b=document.getElementById('ticketBadge'); return b ? b.textContent : ''; })()});
  })()`);
}
async function trashBadgeVal() {
  return evj(`(function(){
    var b=document.getElementById('trashBadge');
    if(!b) return JSON.stringify({present:false, text:'', visible:false, n:-1});
    var t=(b.textContent||'').trim();
    var n=t.replace(/[۰-۹]/g, function(d){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return JSON.stringify({present:true, text:t, visible:b.style.display!=='none', n: n==='' ? 0 : parseInt(n,10)});
  })()`);
}
async function trashItemFor(ticketId) {
  return evj(`(function(){
    var it=(trash||[]).find(function(x){ return x.data && x.data.id===${J(ticketId)}; });
    if(!it) return JSON.stringify({found:false, n: (trash||[]).length});
    return JSON.stringify({found:true, id:it.id, kind:it.kind||'', n: (trash||[]).length});
  })()`);
}
async function ticketsCount() {
  return evj(`(function(){ return JSON.stringify({n: tickets.length}); })()`);
}

async function openDetail(id) {
  await ev(`(function(){ openTicketDetail(${J(id)}); return 'ok'; })()`);
  await sleep(900);
}

async function clickDetailBtn(btnId) {
  await ev(`(function(){ var b=document.getElementById(${J(btnId)}); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setDetailSolution(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailSolution'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function openTrashView() {
  await ev(`(function(){ showView('trash'); return 'ok'; })()`);
  await sleep(900);
}

async function clickRestore(trashId) {
  await ev(`(function(){ var b=document.querySelector('[data-tract="restore"][data-id="'+${J(trashId)}+'"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V341-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.41-TRASH-RESTORE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const trIdx = tpl.indexOf('function trashRestore(');
  const utbIdx = tpl.indexOf('updateTrashBadge();', trIdx);
  const updIdx = tpl.indexOf('updateNotifBadges();', utbIdx);
  const m1 = tpl.indexOf(marker);
  // The restore must call updateNotifBadges() after renderTrash/updateTrashBadge,
  // before the marker comment on the same statement.
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V341-0 built HTML shows ' + EXPECTED_VER + ' + restore-badge marker once in template (in trashRestore, after updateTrashBadge)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && trIdx > 0 && utbIdx > trIdx && updIdx > utbIdx && updIdx < m1 && m1 > trIdx, 'markerTpl=' + markerCount + ' tr=' + (trIdx > 0) + ' utb=' + (utbIdx > trIdx) + ' upd=' + (updIdx > utbIdx) + ' upd<m1=' + (updIdx < m1));
  check('V341-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V341-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V341-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V341-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // ================= fixtures (supervisor scope: every ticket is in scope) =================
  const fx = await evj(`(function(){
    var u = users[0];
    return JSON.stringify({ requesterId: u ? u.id : null });
  })()`);
  if (!fx.requesterId) { check('V341-4 fixture: a requester exists', false, 'no users'); return; }
  await ev(`(function(){
    var STALE = '2026-01-05T10:00:00.000Z';
    var mk = function(id, prio, status, stamps){ if (!tickets.some(function(t){ return t.id===id; })) { var t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v341 (' + id + ')', desc: 'فیکسچر درایور v341', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.requesterId)}, assigneeId: '', createdAt: new Date().toISOString() }); if (stamps) { if (stamps.r) t.resolvedAt = STALE; if (stamps.c) t.closedAt = STALE; } tickets.push(t); } };
    mk('T-V341-OPEN', 'medium', 'open');
    mk('T-V341-CLOSED', 'medium', 'closed', {c:true});
    mk('T-V341-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V341-OPEN','T-V341-CLOSED','T-V341-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V341-CLOSED');
  const srvFx2 = await serverTicketState('T-V341-OPEN');
  check('V341-4 fixtures created (OPEN + GATE open, CLOSED closed with stale stamp) and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'closed' && srvFx.closedAt === '2026-01-05T10:00:00.000Z' && srvFx2.found === true && srvFx2.status === 'open', JSON.stringify({ local: ids, serverClosed: srvFx.closedAt, serverOpen: srvFx2.status }));

  // ================= baseline badge (supervisor scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  check('V341-5 baseline badge (sup): #ticketBadge shows the scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 3, 'badge=' + base.text + ' (' + base.n + ') scopedOpen=' + cnt0.n);
  const baseline = base.n;

  // ================= delete OPEN to trash: badge -1, ticket in trash =================
  let before = await badgeNow();
  await openDetail('T-V341-OPEN');
  await clickDetailBtn('tDetailDel');
  const afterDel = await ticketState('T-V341-OPEN');
  const trashDel = await trashItemFor('T-V341-OPEN');
  const badgeDel = await badgeVal();
  const tbDel = await trashBadgeVal();
  let tt = await toastText();
  check('V341-6 delete OPEN ticket to trash (detail «حذف»): ticket gone, in trash, badge -1, trash badge 1', afterDel.found === false && trashDel.found === true && trashDel.kind === 'ticket' && badgeDel.n === before.n - 1 && tbDel.visible === true && tbDel.n === 1 && tt.indexOf('سطل بازیافت') >= 0, 'found=' + afterDel.found + ' trash=' + trashDel.found + '/' + trashDel.kind + ' badge ' + before.n + '→' + badgeDel.n + ' trashBadge=' + tbDel.n + ' toast=' + tt);

  // ================= THE BUG: restoring the OPEN ticket must refresh the badge +1 =================
  before = await badgeNow();
  await openTrashView();
  const trashViewOn = await ev(`(function(){ var v=document.getElementById('view-trash'); return v ? v.classList.contains('on') : false; })()`);
  await clickRestore(trashDel.id);
  const afterRes = await ticketState('T-V341-OPEN');
  const trashRes = await trashItemFor('T-V341-OPEN');
  const badgeRes = await badgeVal();
  const tbRes = await trashBadgeVal();
  tt = await toastText();
  // Settle the save on the server, then verify server-side too.
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svRes = await serverTicketState('T-V341-OPEN');
  check('V341-7 restore OPEN ticket from trash: ticket back open (local + server), badge +1 WITHOUT manual sync, trash empty, toast «برگردانده شد»', trashViewOn === true && afterRes.found === true && afterRes.status === 'open' && svRes.found === true && svRes.status === 'open' && trashRes.found === false && badgeRes.n === before.n + 1 && tbRes.n === 0 && tt.indexOf('برگردانده شد') >= 0, 'trashView=' + trashViewOn + ' local=' + afterRes.status + ' server=' + svRes.status + ' inTrash=' + trashRes.found + ' badge ' + before.n + '→' + badgeRes.n + ' trashBadge=' + tbRes.n + ' toast=' + tt);

  // ================= delete CLOSED to trash: badge unchanged =================
  before = await badgeNow();
  await openDetail('T-V341-CLOSED');
  await clickDetailBtn('tDetailDel');
  const afterDelC = await ticketState('T-V341-CLOSED');
  const trashDelC = await trashItemFor('T-V341-CLOSED');
  const badgeDelC = await badgeVal();
  tt = await toastText();
  check('V341-8 delete CLOSED ticket to trash: ticket gone, in trash, badge unchanged (closed is not counted)', afterDelC.found === false && trashDelC.found === true && badgeDelC.n === before.n && tt.indexOf('سطل بازیافت') >= 0, 'found=' + afterDelC.found + ' trash=' + trashDelC.found + ' badge ' + before.n + '→' + badgeDelC.n + ' toast=' + tt);

  // ================= restore CLOSED: still closed with STALE closedAt, badge unchanged =================
  before = await badgeNow();
  await openTrashView();
  await clickRestore(trashDelC.id);
  const afterResC = await ticketState('T-V341-CLOSED');
  const trashResC = await trashItemFor('T-V341-CLOSED');
  const badgeResC = await badgeVal();
  tt = await toastText();
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const svResC = await serverTicketState('T-V341-CLOSED');
  check('V341-9 restore CLOSED ticket from trash: still closed with STALE closedAt (local + server), badge unchanged', afterResC.found === true && afterResC.status === 'closed' && afterResC.closedAt === '2026-01-05T10:00:00.000Z' && svResC.found === true && svResC.status === 'closed' && svResC.closedAt === '2026-01-05T10:00:00.000Z' && trashResC.found === false && badgeResC.n === before.n && tt.indexOf('برگردانده شد') >= 0, 'local=' + afterResC.status + '/' + afterResC.closedAt + ' server=' + svResC.status + ' badge ' + before.n + '→' + badgeResC.n + ' toast=' + tt);

  // ================= negative: restoring a missing trash item is refused =================
  before = await badgeNow();
  const cntBefore = await ticketsCount();
  await ev(`(function(){ trashRestore('TR-NOPE'); return 'ok'; })()`);
  await sleep(800);
  const cntAfter = await ticketsCount();
  const badgeNope = await badgeVal();
  tt = await toastText();
  check('V341-10 restore of missing trash item refused: toast «این مورد در سطل نیست», tickets unchanged, badge unchanged', cntAfter.n === cntBefore.n && badgeNope.n === before.n && tt.indexOf('این مورد در سطل نیست') >= 0, 'tickets ' + cntBefore.n + '→' + cntAfter.n + ' badge ' + before.n + '→' + badgeNope.n + ' toast=' + tt);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  before = await badgeNow();
  await openDetail('T-V341-GATE');
  await setDetailSolution('راه‌حل تستی v341');
  await clickDetailBtn('tDetailResolve');
  const afterG = await ticketState('T-V341-GATE');
  const svG = await serverTicketState('T-V341-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V341-11 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG.status === 'resolved' && !!afterG.resolvedAt && svG.status === 'resolved' && badgeG.n === before.n - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG.status + ' badge ' + before.n + '→' + badgeG.n + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v341', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sC = await ticketState('T-V341-CLOSED');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  const supBaseline = (await badgeNow()).n; // re-sync: sup scope, same as before
  check('V341-12 gate negative: locked requireAdmin(op) does not run and opens the login dialog; restored fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sC.status === 'closed' && sC.closedAt === '2026-01-05T10:00:00.000Z' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, closedStatus: sC.status, closedAt: sC.closedAt, level: sup2.level }));

  // ================= final: badge agrees with the scoped open count (sup scope) =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the sup baseline: -1 (V341-6) +1 (V341-7) +0 (V341-8) +0 (V341-9) +0 (V341-10) -1 (V341-11) = -1.
  check('V341-13 final badge agrees with the scoped open count (sup scope) and equals baseline -1 (delete -1, restore +1, resolve -1) and the sup baseline (no moves after re-login)', fin.present === true && fin.n === cntF.n && fin.n === baseline - 1 && fin.n === supBaseline, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline + ' baseline=' + baseline);
  check('V341-14 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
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
