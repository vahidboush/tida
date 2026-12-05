// check-v335.js — v3.35 drivercheck (marker v3.35-TICKET-REOPEN-STALE-TIMESTAMPS):
// setTicketStatus in template-v2.html cleared only resolvedAt on reopen, and
// only when the previous status was 'resolved' — it never cleared closedAt.
// The single-ticket paths (tDetailReopen / tDetailReopenClosed) and
// ticketBulkReopen clear the stamps by hand, but bulkApply only calls
// setTicketStatus(t,'open'), so a closed ticket reopened from the bulk bar
// kept a stale closedAt, and a resolved→closed→open ticket kept BOTH stale
// stamps. Measurable effect: a stale resolvedAt on an open ticket was
// wrongly counted in the avg-solve metric (filter t => t.resolvedAt).
// This cycle clears BOTH stamps in setTicketStatus on ns==='open' (single
// source of truth); the manual clears elsewhere are now redundant and
// untouched. Server-side state is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.35).
// Writes v335-results.json + v335-console.log
// Usage: bash v2/driver/run-one.sh v335 check-v335.js profile-v335 [EXPECTED_VER=3.35]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v335');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.35';
const LOG = OUT + '/v335-console.log';
const JSON_OUT = OUT + '/v335-results.json';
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

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V335-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const markerIdx = tpl.indexOf('v3.35-TICKET-REOPEN-STALE-TIMESTAMPS');
  const fnIdx = tpl.indexOf('function setTicketStatus');
  const clearIdx = tpl.indexOf("if (ns === 'open') { t.resolvedAt = ''; t.closedAt = ''; }", fnIdx);
  // NOTE: the JS minifier strips comments, so the marker comment never lands
  // in built HTML (v332 checked its marker in the template only, same reason).
  check('V335-0 built HTML shows ' + EXPECTED_VER + ' + reopen marker (marker in template; setTicketStatus clears BOTH stamps on open; built HTML carries the call)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && markerIdx >= 0 && fnIdx >= 0 && clearIdx > fnIdx && built.indexOf('resolvedAt') >= 0, 'markerTpl=' + (markerIdx >= 0) + ' clearInFn=' + (clearIdx > fnIdx));
  check('V335-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V335-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V335-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V335-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // SW-scope fixture (same as v242/v310/v311/v314/v316/v317/v319/v320/v321/v328/v329/v331/v332/v334): scoped software expert R-P12.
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
  if (!sw) { check('V335-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V335-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: stale stamps planted on purpose =================
  // STALE = 2026-01-05T10:00:00.000Z (weeks old — any reopen must wipe it).
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V335-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var STALE = '2026-01-05T10:00:00.000Z';
    var mk = function(id, prio, status, stamps){ if (!tickets.some(function(t){ return t.id===id; })) { var t = normalizeTicket({ id: id, code: id, title: 'تیکت تستی v335 (' + id + ')', desc: 'فیکسچر درایور v335', type: 'incident', categoryId: 'tc-software', topicId: '', priority: prio, status: status, solution: status === 'resolved' ? 'راه‌حل تستی' : '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() }); if (stamps) { if (stamps.r) t.resolvedAt = STALE; if (stamps.c) t.closedAt = STALE; } tickets.push(t); } };
    mk('T-V335-CLOSED', 'medium', 'closed', {c:true});
    mk('T-V335-RESCLOSED', 'medium', 'closed', {r:true, c:true});
    mk('T-V335-RESOLVED', 'medium', 'resolved', {r:true});
    mk('T-V335-CLOSED2', 'medium', 'closed', {r:true, c:true});
    mk('T-V335-CLOSED3', 'medium', 'closed', {c:true});
    mk('T-V335-OPEN1', 'medium', 'open');
    mk('T-V335-OPEN2', 'medium', 'open');
    mk('T-V335-GATE', 'medium', 'open');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V335-CLOSED','T-V335-RESCLOSED','T-V335-RESOLVED','T-V335-CLOSED2','T-V335-CLOSED3','T-V335-OPEN1','T-V335-OPEN2','T-V335-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V335-CLOSED');
  const srvFx2 = await serverTicketState('T-V335-RESCLOSED');
  check('V335-5 fixtures created (2 closed + 1 resolved→closed + 1 resolved + 1 closed + 2 open + 1 gate) with stale stamps, and on the server', ids.all === true && srvFx.found === true && srvFx.status === 'closed' && srvFx.closedAt === '2026-01-05T10:00:00.000Z' && srvFx2.resolvedAt === '2026-01-05T10:00:00.000Z' && srvFx2.closedAt === '2026-01-05T10:00:00.000Z', JSON.stringify({ local: ids, serverClosed: srvFx.closedAt, serverResClosed: srvFx2.resolvedAt + '/' + srvFx2.closedAt }));

  // ================= gate (function level): bulk bar offers all four selects =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V335-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V335-OPEN1');
    return JSON.stringify({ hasStatus: h.indexOf('id="bulkStatus"') >= 0, hasPrio: h.indexOf('id="bulkPrio"') >= 0,
      hasCat: h.indexOf('id="bulkCat"') >= 0, hasAssignee: h.indexOf('id="bulkAssignee"') >= 0,
      hasEmpty: h.indexOf('— بدون تغییر —') >= 0, hasApply: h.indexOf('id="bulkApplyBtn"') >= 0 });
  })()`);
  check('V335-6 bulk bar offers all four selects (وضعیت/اولویت/دسته/مسئول) + «— بدون تغییر —» + apply button', gate.hasStatus === true && gate.hasPrio === true && gate.hasCat === true && gate.hasAssignee === true && gate.hasEmpty === true && gate.hasApply === true, JSON.stringify(gate));

  // ================= list view: select two fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V335-CLOSED');
  await clickRowCheckbox('T-V335-RESCLOSED');
  let bs = await bulkState();
  check('V335-7 selecting 2 fixtures shows the bulk bar (۲) with all four selects', bs.selSize === 2 && bs.bar === true && bs.statusSel === true && bs.prioSel === true && bs.catSel === true && bs.assigneeSel === true && bs.barText.indexOf('۲') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, statusSel: bs.statusSel, prioSel: bs.prioSel, catSel: bs.catSel, assigneeSel: bs.assigneeSel }));

  // ================= THE BUG: bulk reopen of a closed ticket must clear closedAt =================
  await setBulk('bulkStatus', 'open');
  await clickBulkApply();
  const afterC = await ticketState('T-V335-CLOSED');
  const svC = await serverTicketState('T-V335-CLOSED');
  const afterRC = await ticketState('T-V335-RESCLOSED');
  const svRC = await serverTicketState('T-V335-RESCLOSED');
  bs = await bulkState();
  let tt = await toastText();
  check('V335-8 bulk status → open reopens the CLOSED fixture: status open AND stale closedAt cleared (local + server)', afterC.status === 'open' && !afterC.closedAt && !afterC.resolvedAt && svC.status === 'open' && !svC.closedAt && bs.selSize === 0 && tt.indexOf('۲ تیکت به‌روز شد') >= 0, 'local=' + afterC.status + ' closedAt=' + afterC.closedAt + ' server=' + svC.status + '/' + svC.closedAt + ' toast=' + tt);
  check('V335-9 bulk status → open reopens the resolved→closed fixture: BOTH stale stamps cleared (local + server)', afterRC.status === 'open' && !afterRC.closedAt && !afterRC.resolvedAt && svRC.status === 'open' && !svRC.closedAt && !svRC.resolvedAt, 'local=' + afterRC.status + ' r=' + afterRC.resolvedAt + ' c=' + afterRC.closedAt + ' server r=' + svRC.resolvedAt + ' c=' + svRC.closedAt);

  // ================= single-ticket reopen from resolved (detail button, op gate) =================
  await queuePrompt(['دلیل تستی بازگشایی']);
  await openDetail('T-V335-RESOLVED');
  await clickDetailBtn('tDetailReopen');
  const afterR = await ticketState('T-V335-RESOLVED');
  const svR = await serverTicketState('T-V335-RESOLVED');
  tt = await toastText();
  check('V335-10 single-ticket reopen (detail «بازگشایی») of the resolved fixture clears resolvedAt (local + server)', afterR.status === 'open' && !afterR.resolvedAt && svR.status === 'open' && !svR.resolvedAt && tt.indexOf('تیکت بازگشایی شد') >= 0, 'local=' + afterR.status + '/' + afterR.resolvedAt + ' server=' + svR.status + '/' + svR.resolvedAt + ' toast=' + tt);

  // ================= single-ticket reopen from closed (detail button, sup gate) =================
  const sup3 = await loginAs('supervisor', '1234', 'sup');
  await openDetail('T-V335-CLOSED2');
  await clickDetailBtn('tDetailReopenClosed');
  const afterC2 = await ticketState('T-V335-CLOSED2');
  const svC2 = await serverTicketState('T-V335-CLOSED2');
  tt = await toastText();
  check('V335-11 single-ticket reopen (detail «بازگشایی (لغو بستن)») of the closed fixture clears BOTH stamps (local + server); supervisor still logged in', sup3.level === 'sup' && afterC2.status === 'open' && !afterC2.resolvedAt && !afterC2.closedAt && svC2.status === 'open' && !svC2.resolvedAt && !svC2.closedAt && tt.indexOf('تیکت بازگشایی شد') >= 0, 'local=' + afterC2.status + ' r=' + afterC2.resolvedAt + ' c=' + afterC2.closedAt + ' server=' + svC2.status + ' toast=' + tt);

  // ================= re-close / re-resolve stamp FRESH timestamps =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  const t0close = await ev(`(function(){ return new Date().toISOString(); })()`);
  await clickRowCheckbox('T-V335-OPEN1');
  await queuePrompt(['دلیل تستی بستن دوباره']);
  await setBulk('bulkStatus', 'closed');
  await clickBulkApply();
  const afterO1 = await ticketState('T-V335-OPEN1');
  const svO1 = await serverTicketState('T-V335-OPEN1');
  check('V335-12 re-closing the reopened OPEN1 via bulkApply stamps a FRESH closedAt (not the stale one, local + server)', afterO1.status === 'closed' && !!afterO1.closedAt && afterO1.closedAt >= t0close && afterO1.closedAt !== '2026-01-05T10:00:00.000Z' && svO1.status === 'closed' && svO1.closedAt === afterO1.closedAt, 'closedAt=' + afterO1.closedAt + ' t0=' + t0close + ' server=' + svO1.closedAt);
  const t0res = await ev(`(function(){ return new Date().toISOString(); })()`);
  await clickRowCheckbox('T-V335-OPEN2');
  await queuePrompt(['راه‌حل تستی دوباره']);
  await setBulk('bulkStatus', 'resolved');
  await clickBulkApply();
  const afterO2 = await ticketState('T-V335-OPEN2');
  const svO2 = await serverTicketState('T-V335-OPEN2');
  check('V335-13 re-resolving OPEN2 via bulkApply stamps a FRESH resolvedAt (local + server)', afterO2.status === 'resolved' && !!afterO2.resolvedAt && afterO2.resolvedAt >= t0res && afterO2.resolvedAt !== '2026-01-05T10:00:00.000Z' && svO2.status === 'resolved' && svO2.resolvedAt === afterO2.resolvedAt, 'resolvedAt=' + afterO2.resolvedAt + ' t0=' + t0res + ' server=' + svO2.resolvedAt);

  // ================= avg-solve metric: no reopened ticket carries a stale resolvedAt =================
  const metric = await evj(`(function(){
    var reopened = ['T-V335-CLOSED','T-V335-RESCLOSED','T-V335-RESOLVED','T-V335-CLOSED2'];
    var bad = reopened.filter(function(id){ var t=tickets.find(function(x){ return x.id===id; }); return t && (t.resolvedAt || t.closedAt); });
    var solvedOpen = tickets.filter(function(t){ return t.status==='open' && t.resolvedAt; }).length;
    return JSON.stringify({ bad: bad, solvedOpen: solvedOpen });
  })()`);
  check('V335-14 avg-solve metric: no reopened fixture carries any stamp, and zero open tickets carry resolvedAt (stale stamps no longer counted)', metric.bad.length === 0 && metric.solvedOpen === 0, JSON.stringify(metric));

  // ================= sibling guard: dedicated bulk-reopen button still clears closedAt =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V335-CLOSED3');
  await clickBulkReopenBtn();
  const afterC3 = await ticketState('T-V335-CLOSED3');
  const svC3 = await serverTicketState('T-V335-CLOSED3');
  bs = await bulkState();
  tt = await toastText();
  check('V335-15 dedicated «باز کردن دوبارهٔ انتخاب‌شده‌ها» button still reopens CLOSED3 with closedAt cleared (local + server)', afterC3.status === 'open' && !afterC3.closedAt && svC3.status === 'open' && !svC3.closedAt && bs.selSize === 0 && tt.indexOf('۱ تیکت باز شد') >= 0, 'local=' + afterC3.status + '/' + afterC3.closedAt + ' server=' + svC3.status + ' toast=' + tt);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v335', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V335-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V335-16 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.status === 'open' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateStatus: sG.status, level: sup2.level }));

  // ================= no selection -> no bulk bar / no selects; no console errors =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V335-17 with nothing selected there is no bulk bar and no bulk selects, and no console errors during the run', bs.selSize === 0 && bs.bar === false && bs.statusSel === false && bs.prioSel === false && bs.catSel === false && bs.assigneeSel === false && consoleErrors === 0, JSON.stringify(bs) + ' consoleErrors=' + consoleErrors);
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
