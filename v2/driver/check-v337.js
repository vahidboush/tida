// check-v337.js — v3.37 drivercheck (marker v3.37-TICKET-REOPEN-BADGES):
// The two single-ticket reopen buttons in the ticket detail view
// (tDetailReopen — reopen a resolved ticket with a reason, op gate;
// tDetailReopenClosed — supervisor reopen of a closed ticket, sup gate)
// called setTicketStatus(t,'open') then store.save() + renderTicketDetail()
// + renderTicketList() but NEVER updateNotifBadges(), while every sibling
// status path (tDetailResolve, ticketCloseWithReason, ticketBulkClose /
// ticketBulkReopen / ticketBulkResolve, bulkApply) refreshes the badges.
// Reopening moves a ticket into the open set (open count +1), so
// #ticketBadge went stale until the next reload/refresh. This cycle adds
// the same updateNotifBadges() call to both reopen handlers (one save +
// one render + badge refresh). Server-side state is verified via
// /api/records after the save; badge deltas are measured against a
// re-synced baseline before each action (the scoped set changes when the
// role switches from role-sw to sup).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.37).
// Writes v337-results.json + v337-console.log
// Usage: bash v2/driver/run-one.sh v337 check-v337.js profile-v337 [EXPECTED_VER=3.37]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v337');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.37';
const LOG = OUT + '/v337-console.log';
const JSON_OUT = OUT + '/v337-results.json';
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
    return JSON.stringify({found:true, status:t.status, priority:t.priority||'', categoryId:t.categoryId||'', topicId:t.topicId||'', assigneeId:t.assigneeId||'',
      solution:t.solution||'', closedAt:t.closedAt||'', resolvedAt:t.resolvedAt||'',
      updatedAt:t.updatedAt||'', histLen:(t.history||[]).length,
      hist:(t.history||[]).map(h=>h.text||'').slice(0,6)});
  })()`);
}

// Server-side ticket state (proves the save pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', priority:d.priority||'', categoryId:d.categoryId||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', closedAt:d.closedAt||'', resolvedAt:d.resolvedAt||'',
      updatedAt:d.updatedAt||'', histLen:(d.history||[]).length,
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,5)});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      statusSel: !!document.getElementById('bulkStatus'),
      prioSel: !!document.getElementById('bulkPrio'),
      catSel: !!document.getElementById('bulkCat'),
      assigneeSel: !!document.getElementById('bulkAssignee') });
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

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkApply() {
  await ev(`(function(){ var b=document.getElementById('bulkApplyBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function clickBulkReopenBtn() {
  await ev(`(function(){ var b=document.getElementById('bulkReopenBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setBulk(selId, val) {
  await ev(`(function(){ var s=document.getElementById(${J(selId)}); if(s) s.value=${J(val)}; return 'ok'; })()`);
  await sleep(300);
}

async function queuePrompt(answers) {
  await ev(`(function(){ window.__promptQueue = ${J(answers)}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
}

async function clearSelection() {
  await ev(`(function(){ ticketBulkSel.clear(); renderTicketList(); return 'ok'; })()`);
  await sleep(600);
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

async function showTicketList() {
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V337-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.37-TICKET-REOPEN-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const reopenIdx = tpl.indexOf("id=\"tDetailReopen\"");
  const reopenClosedIdx = tpl.indexOf("id=\"tDetailReopenClosed\"");
  // Both reopen handlers must call updateNotifBadges() after renderTicketList():
  // marker occurs once per handler, each after its handler's renderTicketList.
  const m1 = tpl.indexOf(marker);
  const m2 = tpl.indexOf(marker, m1 + 1);
  const r1 = tpl.indexOf('renderTicketList(); updateNotifBadges();', reopenIdx);
  const r2 = tpl.indexOf('renderTicketList(); updateNotifBadges();', reopenClosedIdx);
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V337-0 built HTML shows ' + EXPECTED_VER + ' + reopen-badge marker twice in template (one per reopen handler, each after renderTicketList)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 2 && m1 > reopenIdx && m2 > reopenClosedIdx && r1 > 0 && r1 < m1 && r2 > 0 && r2 < m2, 'markerTpl=' + markerCount + ' m1=' + (m1 > reopenIdx) + ' m2=' + (m2 > reopenClosedIdx) + ' r1=' + (r1 > 0) + ' r2=' + (r2 > 0));
  check('V337-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V337-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V337-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V337-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // SW-scope fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329/v331/v332/v334/v335): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    var tok = admin.token; // capture BEFORE lock() (lock clears the token)
    admin.lock();
    admin.unlock('op', e.name, tok, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level, hasToken: !!admin.token });
  })()`);
  if (!sw) { check('V337-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V337-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V337-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var STALE = '2026-01-05T10:00:00.000Z';
    var mk = function(id, prio, status, stamps){ if (!tickets.some(function(t){ return t.id===id; })) { var t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v337 (' + id + ')', desc: 'فیکسچر درایور v337', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() }); if (stamps) { if (stamps.r) t.resolvedAt = STALE; if (stamps.c) t.closedAt = STALE; } tickets.push(t); } };
    mk('T-V337-RESOLVED', 'medium', 'resolved', {r:true});
    mk('T-V337-RESOLVED2', 'medium', 'resolved', {r:true});
    mk('T-V337-CLOSED', 'medium', 'closed', {c:true});
    mk('T-V337-CLOSED2', 'medium', 'closed', {c:true});
    mk('T-V337-OPEN1', 'medium', 'open');
    mk('T-V337-OPEN2', 'medium', 'open');
    mk('T-V337-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V337-RESOLVED','T-V337-RESOLVED2','T-V337-CLOSED','T-V337-CLOSED2','T-V337-OPEN1','T-V337-OPEN2','T-V337-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V337-RESOLVED');
  const srvFx2 = await serverTicketState('T-V337-CLOSED');
  check('V337-5 fixtures created (2 resolved + 2 closed + 2 open + 1 gate) with stale stamps, and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'resolved' && srvFx.resolvedAt === '2026-01-05T10:00:00.000Z' && srvFx2.found === true && srvFx2.status === 'closed' && srvFx2.closedAt === '2026-01-05T10:00:00.000Z', JSON.stringify({ local: ids, serverResolved: srvFx.resolvedAt, serverClosed: srvFx2.closedAt }));

  // ================= baseline badge (role-sw scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  check('V337-6 baseline badge (role-sw): #ticketBadge shows the scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 3, 'badge=' + base.text + ' (' + base.n + ') scopedOpen=' + cnt0.n);

  // ================= THE BUG: single-ticket reopen (resolved) must refresh the badge +1 =================
  let before = await badgeNow();
  await queuePrompt(['دلیل تستی بازگشایی']);
  await openDetail('T-V337-RESOLVED');
  await clickDetailBtn('tDetailReopen');
  const afterR = await ticketState('T-V337-RESOLVED');
  const svR = await serverTicketState('T-V337-RESOLVED');
  const badgeR = await badgeVal();
  let tt = await toastText();
  check('V337-7 single-ticket reopen (detail «بازگشایی») of the resolved fixture: status open, stamp cleared (local + server), badge +1', afterR.status === 'open' && !afterR.resolvedAt && svR.status === 'open' && !svR.resolvedAt && badgeR.n === before.n + 1 && tt.indexOf('تیکت بازگشایی شد') >= 0, 'local=' + afterR.status + '/' + afterR.resolvedAt + ' server=' + svR.status + ' badge ' + before.n + '→' + badgeR.n + ' toast=' + tt);

  // ================= single-ticket reopen (closed, sup gate) must refresh the badge +1 =================
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  before = await badgeNow(); // re-sync: sup sees a wider scope than role-sw
  await openDetail('T-V337-CLOSED');
  await clickDetailBtn('tDetailReopenClosed');
  const afterC = await ticketState('T-V337-CLOSED');
  const svC = await serverTicketState('T-V337-CLOSED');
  const badgeC = await badgeVal();
  tt = await toastText();
  check('V337-8 single-ticket reopen (detail «بازگشایی (لغو بستن)») of the closed fixture: status open, BOTH stamps cleared (local + server), badge +1; supervisor still logged in', sup3.level === 'sup' && afterC.status === 'open' && !afterC.resolvedAt && !afterC.closedAt && svC.status === 'open' && !svC.resolvedAt && !svC.closedAt && badgeC.n === before.n + 1 && tt.indexOf('تیکت بازگشایی شد') >= 0, 'local=' + afterC.status + ' r=' + afterC.resolvedAt + ' c=' + afterC.closedAt + ' server=' + svC.status + ' badge ' + before.n + '→' + badgeC.n + ' toast=' + tt);
  const supBaseline = before.n; // badge as sup, before the closed-reopen

  // ================= negative: empty reopen reason changes nothing, badge unchanged =================
  before = await badgeNow();
  await queuePrompt([]); // prompt returns '' -> reason required, abort
  await openDetail('T-V337-RESOLVED2');
  await clickDetailBtn('tDetailReopen');
  const afterR2 = await ticketState('T-V337-RESOLVED2');
  const badgeR2 = await badgeVal();
  tt = await toastText();
  check('V337-9 cancelled reopen (empty reason) of RESOLVED2: still resolved, badge unchanged', afterR2.status === 'resolved' && !!afterR2.resolvedAt && badgeR2.n === before.n && tt.indexOf('دلیل بازگشایی را بنویس') >= 0, 'local=' + afterR2.status + '/' + afterR2.resolvedAt + ' badge ' + before.n + '→' + badgeR2.n + ' toast=' + tt);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  before = await badgeNow();
  await openDetail('T-V337-OPEN1');
  await setDetailSolution('راه‌حل تستی v337');
  await clickDetailBtn('tDetailResolve');
  const afterO1 = await ticketState('T-V337-OPEN1');
  const svO1 = await serverTicketState('T-V337-OPEN1');
  const badgeO1 = await badgeVal();
  tt = await toastText();
  check('V337-10 sibling: detail «حل تیکت» of OPEN1 still refreshes the badge -1 (status resolved, local + server)', afterO1.status === 'resolved' && !!afterO1.resolvedAt && svO1.status === 'resolved' && badgeO1.n === before.n - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterO1.status + ' badge ' + before.n + '→' + badgeO1.n + ' toast=' + tt);

  // ================= sibling still fresh: dedicated bulk-reopen button +1 =================
  await showTicketList();
  before = await badgeNow();
  await clickRowCheckbox('T-V337-CLOSED2');
  await clickBulkReopenBtn();
  const afterC2 = await ticketState('T-V337-CLOSED2');
  const svC2 = await serverTicketState('T-V337-CLOSED2');
  const badgeC2 = await badgeVal();
  tt = await toastText();
  check('V337-11 sibling: dedicated «باز کردن دوبارهٔ انتخاب‌شده‌ها» button still reopens CLOSED2 with badge +1 (local + server)', afterC2.status === 'open' && !afterC2.closedAt && svC2.status === 'open' && !svC2.closedAt && badgeC2.n === before.n + 1 && tt.indexOf('۱ تیکت باز شد') >= 0, 'local=' + afterC2.status + '/' + afterC2.closedAt + ' server=' + svC2.status + ' badge ' + before.n + '→' + badgeC2.n + ' toast=' + tt);

  // ================= sibling still fresh: bulkApply close -1 (v3.34 path) =================
  await showTicketList();
  before = await badgeNow();
  await clickRowCheckbox('T-V337-OPEN2');
  await queuePrompt(['دلیل تستی بستن']);
  await setBulk('bulkStatus', 'closed');
  await clickBulkApply();
  const afterO2 = await ticketState('T-V337-OPEN2');
  const svO2 = await serverTicketState('T-V337-OPEN2');
  const badgeO2 = await badgeVal();
  tt = await toastText();
  check('V337-12 sibling: bulkApply status → closed still refreshes the badge -1 (local + server)', afterO2.status === 'closed' && !!afterO2.closedAt && svO2.status === 'closed' && badgeO2.n === before.n - 1 && tt.indexOf('۱ تیکت به‌روز شد') >= 0, 'local=' + afterO2.status + ' badge ' + before.n + '→' + badgeO2.n + ' toast=' + tt);

  // ================= re-close the reopened ticket via detail close (sup gate) =================
  // The detail «بستن تیکت» button only renders for a resolved ticket, so the
  // reopened ticket is resolved first (badge -1), then closed (badge
  // unchanged: resolved→closed leaves the open set); the close must stamp
  // a FRESH closedAt.
  before = await badgeNow();
  await openDetail('T-V337-RESOLVED'); // reopened in V337-7, now open
  await setDetailSolution('راه‌حل تستی v337 دوباره');
  await clickDetailBtn('tDetailResolve');
  const afterReRes = await ticketState('T-V337-RESOLVED');
  const badgeReRes = await badgeVal();
  const t0close = await ev(`(function(){ return new Date().toISOString(); })()`);
  await queuePrompt(['دلیل تستی بستن دوباره']);
  await clickDetailBtn('tDetailClose');
  const afterRC = await ticketState('T-V337-RESOLVED');
  const svRC = await serverTicketState('T-V337-RESOLVED');
  const badgeRC = await badgeVal();
  tt = await toastText();
  check('V337-13 re-closing the reopened RESOLVED via detail: resolve drops the badge -1, then «بستن تیکت» stamps a FRESH closedAt (local + server), badge unchanged (resolved→closed)', afterReRes.status === 'resolved' && badgeReRes.n === before.n - 1 && afterRC.status === 'closed' && !!afterRC.closedAt && afterRC.closedAt >= t0close && afterRC.closedAt !== '2026-01-05T10:00:00.000Z' && svRC.status === 'closed' && svRC.closedAt === afterRC.closedAt && badgeRC.n === before.n - 1 && tt.indexOf('تیکت بسته شد') >= 0, 'resolved=' + afterReRes.status + ' badge ' + before.n + '→' + badgeReRes.n + ' closedAt=' + afterRC.closedAt + ' t0=' + t0close + ' badgeAfterClose=' + badgeRC.n + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v337', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V337-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V337-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'open' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateStatus: sG.status, level: sup2.level }));

  // ================= final: badge agrees with the scoped open count; net delta from sup baseline -1 =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from supBaseline: +1 (V337-8) +0 (V337-9) -1 (V337-10) +1 (V337-11) -1 (V337-12) -1 (V337-13) = -1
  check('V337-15 final badge agrees with the scoped open count and equals the sup baseline -1 (net of all +1/-1 moves)', fin.present === true && fin.n === cntF.n && fin.n === supBaseline - 1, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline);
  check('V337-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
