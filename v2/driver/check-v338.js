// check-v338.js — v3.38 drivercheck (marker v3.38-TICKET-DETAIL-SAVE-BADGES):
// The detail «ذخیره تغییرها» button (tDetailSave) changes the ticket status
// via the #tDetailStatus dropdown (setTicketStatus) then store.save() +
// renderTicketDetail() + renderTicketList() but NEVER updateNotifBadges(),
// while every sibling status path (tDetailResolve, tDetailReopen /
// tDetailReopenClosed, ticketCloseWithReason, ticketBulkClose/Reopen/
// Resolve, bulkApply) refreshes the badges. Saving a status change that
// moves a ticket in/out of the open set (open/resolved/closed/pending)
// left #ticketBadge stale until the next reload/refresh. This cycle adds
// the same updateNotifBadges() call to the save handler (one save + one
// render + badge refresh). Server-side state is verified via /api/records
// after the save; badge deltas are measured against a re-synced baseline
// before each action (all saves run as role-sw, so the scope never changes).
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.38).
// Writes v338-results.json + v338-console.log
// Usage: bash v2/driver/run-one.sh v338 check-v338.js profile-v338 [EXPECTED_VER=3.38]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v338');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.38';
const LOG = OUT + '/v338-console.log';
const JSON_OUT = OUT + '/v338-results.json';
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
    return JSON.stringify({found:true, status:t.status, title:t.title||'', priority:t.priority||'', categoryId:t.categoryId||'', topicId:t.topicId||'', assigneeId:t.assigneeId||'',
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
    return JSON.stringify({found:true, status:d.status||'', title:d.title||'', priority:d.priority||'', categoryId:d.categoryId||'', assigneeId:d.assigneeId||'',
      solution:d.solution||'', closedAt:d.closedAt||'', resolvedAt:d.resolvedAt||'',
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

async function openDetail(id) {
  await ev(`(function(){ openTicketDetail(${J(id)}); return 'ok'; })()`);
  await sleep(900);
}

async function clickDetailBtn(btnId) {
  await ev(`(function(){ var b=document.getElementById(${J(btnId)}); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setDetailStatus(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailStatus'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function setDetailTitle(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailTitle'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function setDetailAssignee(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailAssignee'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function setDetailSolution(v) {
  await ev(`(function(){ var s=document.getElementById('tDetailSolution'); if(s) s.value=${J(v)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V338-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v3.38-TICKET-DETAIL-SAVE-BADGES';
  const markerCount = tpl.split(marker).length - 1;
  const saveIdx = tpl.indexOf("saveBtn.onclick"); // handler binds via saveBtn (getElementById anchor went stale)
  const m1 = tpl.indexOf(marker);
  // The save handler must call updateNotifBadges() after renderTicketList(),
  // before the marker comment on the same statement.
  const r1 = tpl.indexOf('renderTicketList(); updateNotifBadges();', saveIdx);
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V338-0 built HTML shows ' + EXPECTED_VER + ' + save-badge marker once in template (in tDetailSave, after renderTicketList)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerCount === 1 && saveIdx > 0 && m1 > saveIdx && r1 > saveIdx && r1 < m1, 'markerTpl=' + markerCount + ' saveIdx=' + (saveIdx > 0) + ' m1>save=' + (m1 > saveIdx) + ' r1=' + (r1 > saveIdx) + ' r1<m1=' + (r1 < m1));
  check('V338-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V338-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V338-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V338-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // SW-scope fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329/v331/v332/v334/v335/v337): scoped software expert R-P12.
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
  if (!sw) { check('V338-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V338-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V338-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var STALE = '2026-01-05T10:00:00.000Z';
    var mk = function(id, prio, status, stamps){ if (!tickets.some(function(t){ return t.id===id; })) { var t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v338 (' + id + ')', desc: 'فیکسچر درایور v338', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() }); if (stamps) { if (stamps.r) t.resolvedAt = STALE; if (stamps.c) t.closedAt = STALE; } tickets.push(t); } };
    mk('T-V338-OPEN1', 'medium', 'open');
    mk('T-V338-OPEN2', 'medium', 'open');
    mk('T-V338-RESOLVED', 'medium', 'resolved', {r:true});
    mk('T-V338-CLOSED', 'medium', 'closed', {c:true});
    mk('T-V338-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V338-OPEN1','T-V338-OPEN2','T-V338-RESOLVED','T-V338-CLOSED','T-V338-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V338-RESOLVED');
  const srvFx2 = await serverTicketState('T-V338-CLOSED');
  check('V338-5 fixtures created (2 open + 1 resolved + 1 closed + 1 gate) with stale stamps, and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'resolved' && srvFx.resolvedAt === '2026-01-05T10:00:00.000Z' && srvFx2.found === true && srvFx2.status === 'closed' && srvFx2.closedAt === '2026-01-05T10:00:00.000Z', JSON.stringify({ local: ids, serverResolved: srvFx.resolvedAt, serverClosed: srvFx2.closedAt }));

  // ================= baseline badge (role-sw scope) =================
  const base = await badgeNow();
  const cnt0 = await scopedOpenCount();
  check('V338-6 baseline badge (role-sw): #ticketBadge shows the scoped open count', base.present === true && base.visible === true && base.n === cnt0.n && cnt0.n >= 3, 'badge=' + base.text + ' (' + base.n + ') scopedOpen=' + cnt0.n);
  const baseline = base.n;

  // ================= THE BUG: detail save open→resolved via dropdown must refresh the badge -1 =================
  let before = await badgeNow();
  let t0 = await ev(`(function(){ return new Date().toISOString(); })()`);
  await openDetail('T-V338-OPEN1');
  await setDetailStatus('resolved');
  await setDetailSolution('راه‌حل تستی v338');
  await clickDetailBtn('tDetailSave');
  const afterO1 = await ticketState('T-V338-OPEN1');
  const svO1 = await serverTicketState('T-V338-OPEN1');
  const badgeO1 = await badgeVal();
  let tt = await toastText();
  check('V338-7 detail save (dropdown open→resolved) of OPEN1: status resolved with FRESH resolvedAt, badge -1 (local + server)', afterO1.status === 'resolved' && !!afterO1.resolvedAt && afterO1.resolvedAt >= t0 && afterO1.resolvedAt !== '2026-01-05T10:00:00.000Z' && svO1.status === 'resolved' && svO1.resolvedAt === afterO1.resolvedAt && badgeO1.n === before.n - 1 && tt.indexOf('ذخیره شد') >= 0, 'local=' + afterO1.status + '/' + afterO1.resolvedAt + ' server=' + svO1.status + ' badge ' + before.n + '→' + badgeO1.n + ' toast=' + tt);

  // ================= detail save resolved→open via dropdown must refresh the badge +1 =================
  before = await badgeNow();
  await openDetail('T-V338-RESOLVED');
  await setDetailStatus('open');
  await ev(`(function(){ window.__promptQueue = ['دلیل بازگشایی v338']; return 'ok'; })()`); // v4.88-DETAIL-STATUS-GUARD: dropdown reopen prompts for a reason
  await clickDetailBtn('tDetailSave');
  const afterR = await ticketState('T-V338-RESOLVED');
  const svR = await serverTicketState('T-V338-RESOLVED');
  const badgeR = await badgeVal();
  tt = await toastText();
  check('V338-8 detail save (dropdown resolved→open) of RESOLVED: status open, BOTH stamps cleared, badge +1 (local + server)', afterR.status === 'open' && !afterR.resolvedAt && !afterR.closedAt && svR.status === 'open' && !svR.resolvedAt && !svR.closedAt && badgeR.n === before.n + 1 && tt.indexOf('ذخیره شد') >= 0, 'local=' + afterR.status + ' r=' + afterR.resolvedAt + ' c=' + afterR.closedAt + ' server=' + svR.status + ' badge ' + before.n + '→' + badgeR.n + ' toast=' + tt);

  // ================= save with no status change: title-only edit, badge unchanged =================
  before = await badgeNow();
  await openDetail('T-V338-OPEN2');
  await setDetailTitle('عنوان تازه v338');
  await clickDetailBtn('tDetailSave');
  const afterO2 = await ticketState('T-V338-OPEN2');
  const svO2 = await serverTicketState('T-V338-OPEN2');
  const badgeO2 = await badgeVal();
  tt = await toastText();
  check('V338-9 detail save with NO status change (title-only edit) of OPEN2: title changed, still open, badge unchanged (local + server)', afterO2.status === 'open' && afterO2.title === 'عنوان تازه v338' && svO2.status === 'open' && svO2.title === 'عنوان تازه v338' && badgeO2.n === before.n && tt.indexOf('ذخیره شد') >= 0, 'local=' + afterO2.status + '/' + afterO2.title + ' server=' + svO2.title + ' badge ' + before.n + '→' + badgeO2.n + ' toast=' + tt);

  // ================= detail save open→closed via dropdown must refresh the badge -1 =================
  before = await badgeNow();
  t0 = await ev(`(function(){ return new Date().toISOString(); })()`);
  await openDetail('T-V338-OPEN2');
  await setDetailStatus('closed');
  await ev(`(function(){ window.__promptQueue = ['دلیل بستن v338']; return 'ok'; })()`); // v4.88-DETAIL-STATUS-GUARD: dropdown close prompts for a reason
  await clickDetailBtn('tDetailSave');
  const afterO2c = await ticketState('T-V338-OPEN2');
  const svO2c = await serverTicketState('T-V338-OPEN2');
  const badgeO2c = await badgeVal();
  tt = await toastText();
  check('V338-10 detail save (dropdown open→closed) of OPEN2: status closed with FRESH closedAt, badge -1 (local + server)', afterO2c.status === 'closed' && !!afterO2c.closedAt && afterO2c.closedAt >= t0 && afterO2c.closedAt !== '2026-01-05T10:00:00.000Z' && svO2c.status === 'closed' && svO2c.closedAt === afterO2c.closedAt && badgeO2c.n === before.n - 1 && tt.indexOf('ذخیره شد') >= 0, 'local=' + afterO2c.status + '/' + afterO2c.closedAt + ' server=' + svO2c.status + ' badge ' + before.n + '→' + badgeO2c.n + ' toast=' + tt);

  // ================= detail save open→pending: still in the open set, badge unchanged =================
  before = await badgeNow();
  await openDetail('T-V338-RESOLVED'); // reopened in V338-8, now open
  await setDetailStatus('pending');
  await clickDetailBtn('tDetailSave');
  const afterRp = await ticketState('T-V338-RESOLVED');
  const svRp = await serverTicketState('T-V338-RESOLVED');
  const badgeRp = await badgeVal();
  tt = await toastText();
  check('V338-11 detail save (dropdown open→pending) of RESOLVED: status pending (still in the open set), badge unchanged (local + server)', afterRp.status === 'pending' && svRp.status === 'pending' && badgeRp.n === before.n && tt.indexOf('ذخیره شد') >= 0, 'local=' + afterRp.status + ' server=' + svRp.status + ' badge ' + before.n + '→' + badgeRp.n + ' toast=' + tt);

  // ================= negative: empty title aborts the save, nothing changes =================
  before = await badgeNow();
  await openDetail('T-V338-GATE');
  await setDetailTitle('');
  await clickDetailBtn('tDetailSave');
  const afterG = await ticketState('T-V338-GATE');
  const badgeG = await badgeVal();
  tt = await toastText();
  check('V338-12 cancelled save (empty title) of GATE: still open, title unchanged, badge unchanged', afterG.status === 'open' && afterG.title === 'تیکت تستی v338 (T-V338-GATE)' && badgeG.n === before.n && tt.indexOf('عنوان تیکت را بنویس') >= 0, 'local=' + afterG.status + '/' + afterG.title + ' badge ' + before.n + '→' + badgeG.n + ' toast=' + tt);

  // ================= negative: assignee change without a reason aborts the save =================
  before = await badgeNow();
  await openDetail('T-V338-GATE');
  await setDetailAssignee('R-P12');
  await clickDetailBtn('tDetailSave');
  const afterG2 = await ticketState('T-V338-GATE');
  const badgeG2 = await badgeVal();
  tt = await toastText();
  check('V338-13 cancelled save (assignee change without reason) of GATE: still open, assignee unchanged, badge unchanged', afterG2.status === 'open' && afterG2.assigneeId === '' && badgeG2.n === before.n && tt.indexOf('دلیل جابه‌جایی مسئول را بنویس') >= 0, 'local=' + afterG2.status + '/' + afterG2.assigneeId + ' badge ' + before.n + '→' + badgeG2.n + ' toast=' + tt);

  // ================= sibling still fresh: detail resolve drops the badge -1 =================
  before = await badgeNow();
  await openDetail('T-V338-GATE');
  await setDetailSolution('راه‌حل تستی v338');
  await clickDetailBtn('tDetailResolve');
  const afterG3 = await ticketState('T-V338-GATE');
  const svG3 = await serverTicketState('T-V338-GATE');
  const badgeG3 = await badgeVal();
  tt = await toastText();
  check('V338-14 sibling: detail «حل تیکت» of GATE still refreshes the badge -1 (status resolved, local + server)', afterG3.status === 'resolved' && !!afterG3.resolvedAt && svG3.status === 'resolved' && badgeG3.n === before.n - 1 && tt.indexOf('تیکت حل شد') >= 0, 'local=' + afterG3.status + ' badge ' + before.n + '→' + badgeG3.n + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v338', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V338-CLOSED');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  const supBaseline = (await badgeNow()).n; // re-sync: sup sees a wider scope than role-sw
  check('V338-15 gate negative: locked requireAdmin(op) does not run and opens the login dialog; closed fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'closed' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, closedStatus: sG.status, level: sup2.level }));

  // ================= final: badge agrees with the scoped open count (as sup); net delta from role-sw baseline -2 =================
  const fin = await badgeNow();
  const cntF = await scopedOpenCount();
  // Net from the role-sw baseline: -1 (V338-7) +1 (V338-8) +0 (V338-9) -1 (V338-10) +0 (V338-11) +0 (V338-12) +0 (V338-13) -1 (V338-14) = -2;
  // the final check runs as supervisor (wider scope), so it compares against supBaseline captured after the V338-15 re-login.
  check('V338-16 final badge agrees with the scoped open count (sup scope) and equals the sup baseline (no moves after re-login)', fin.present === true && fin.n === cntF.n && fin.n === supBaseline, 'badge=' + fin.text + ' (' + fin.n + ') scopedOpen=' + cntF.n + ' supBaseline=' + supBaseline + ' roleSwBaseline=' + baseline);
  check('V338-17 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
