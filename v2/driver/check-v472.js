// check-v472.js — v4.72 driver (marker v4.72-MERGE-TARGET-ARCHIVED-SKIP):
// single-ticket merge target («ادغام با تیکت دیگر», tDetailMerge in
// renderTicketDetail) had only a half archived/merged guard — the
// button rendered for every non-closed non-archived ticket and the
// handler refused an archived source/target only AFTER the code
// prompt, but never checked the target's mergedInto, so a merged
// duplicate reopened afterwards (mergedInto stays set) could be the
// merge target singly: another ticket's messages/history moved into
// the hidden duplicate and it was closed as merged into it — unlike
// single take/refer/close/resolve/reopen/escalate
// (v4.63/v4.64/v4.66/v4.67/v4.69/v4.70) and the v4.30 source guard.
// The fix adds canMergeTicket (exists, not closed, not archived, not
// merged): the button renders only when canMergeTicket and the
// handler refuses archived/merged with a Persian toast before the
// code prompt; visible tickets still merge, unarchiving lets the
// next merge take it, the show-archived history list is untouched.
// HARNESS: supervisor login, fixtures saved to the server (own
// requester U-P024, assigned to OP1, plus an OTHER duplicate that is
// reset in memory before every merge attempt), timers stopped, then
// in memory only: store.save neutralised, fixture state reset per
// scenario, detail drawer opened per ticket, merge button clicked
// when present (prompt queue supplies the OTHER code, prompt calls
// counted); canMergeTicket read directly.
// Handler guard probed by rendering the button while visible, then
// archiving/merging before the click.
// Pre-fix: V472-0c/5/6/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.71 pre-bump, 4.72 post-bump).
// Writes v472-results.json + v472-console.log
// Usage: EXPECTED_VER=4.72 bash v2/driver/run-one.sh v472 check-v472.js profile-v472
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v472');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.71';
const LOG = OUT + '/v472-console.log';
const JSON_OUT = OUT + '/v472-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op
const RQ_A = 'U-P024'; // requester of the fixtures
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
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', archived:!!d.archived, mergedInto:d.mergedInto||'', assigneeId:d.assigneeId||''});
  })()`);
}

const FIX = [
  { id: 'T-V472-VIS-OPEN', title: 'ZZV472 تیکت تستی', status: 'open', assignee: 'ME', min: 10, requester: RQ_A },
  { id: 'T-V472-ARCH-OPEN', title: 'ZZV472 تیکت تستی', status: 'open', archived: true, assignee: 'ME', min: 20, requester: RQ_A },
  { id: 'T-V472-MERGED-OPEN', title: 'ZZV472 تیکت تستی', status: 'open', mergedInto: 'T-V472-VIS-OPEN', assignee: 'ME', min: 30, requester: RQ_A },
  { id: 'T-V472-VIS-RESOLVED', title: 'ZZV472 تیکت تستی', status: 'resolved', assignee: 'ME', min: 40, requester: RQ_A },
  { id: 'T-V472-VIS-CLOSED', title: 'ZZV472 تیکت تستی', status: 'closed', assignee: 'ME', min: 50, requester: RQ_A },
  { id: 'T-V472-OTHER', title: 'ZZV472 تیکت تکراری', status: 'open', assignee: 'ME', min: 55, requester: RQ_A },
];
const ALL_IDS = FIX.map(d => d.id);
const resetDefs = `
  var defs = DEFSJ;
  store.save = function(){ return Promise.resolve(); };
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) return;
    t.status = d.status; t.archived = !!d.archived; t.mergedInto = d.mergedInto || '';
    t.closedAt = d.status === 'closed' ? t.createdAt : ''; t.resolvedAt = d.status === 'resolved' ? t.createdAt : ''; t.solution = '';
    t.assigneeId = d.assignee === 'NONE' ? '' : OP1J;
  });`;
const mergeScenario = (ids, unarchiveId) => evj(`(function(){
  ${resetDefs}
  if (UNARCHJ) { var u = tickets.find(function(x){ return x.id === UNARCHJ; }); if (u) { u.archived = false; delete u.archivedAt; } }
  var out = {};
  IDSJ.forEach(function(id){
    var other = tickets.find(function(x){ return x.id === 'T-V472-OTHER'; });
    if (other) { other.status = 'open'; other.archived = false; other.mergedInto = ''; other.closedAt = ''; }
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { out[id] = { missing: true }; return; }
    var can = (typeof canMergeTicket === 'function') ? canMergeTicket(t) : null;
    openTicketDetail(id);
    var btn = document.getElementById('tDetailMerge');
    var hasBtn = !!btn;
    window.__promptQueue = ['T-V472-OTHER'];
    window.__promptCount = 0;
    if (btn) btn.click();
    out[id] = { can: can, hasBtn: hasBtn, prompts: window.__promptCount, archived: !!t.archived, mergedInto: t.mergedInto || '', otherMergedInto: other ? (other.mergedInto || '') : '', otherStatus: other ? other.status : '' };
    closeDrawers();
  });
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace(/UNARCHJ/g, J(unarchiveId || '')).replace('IDSJ', J(ids)).replace('OP1J', J(OP1)));
const handlerScenario = () => evj(`(function(){
  ${resetDefs}
  var out = {};
  function resetOther(){ var o = tickets.find(function(x){ return x.id === 'T-V472-OTHER'; }); if (o) { o.status = 'open'; o.archived = false; o.mergedInto = ''; o.closedAt = ''; } return o; }
  var a = tickets.find(function(x){ return x.id === 'T-V472-ARCH-OPEN'; });
  a.archived = false;
  openTicketDetail(a.id);
  var btnA = document.getElementById('tDetailMerge');
  a.archived = true;
  var oA = resetOther();
  window.__promptQueue = ['T-V472-OTHER']; window.__promptCount = 0;
  if (btnA) btnA.click();
  out.archOpen = { hadBtn: !!btnA, prompts: window.__promptCount, archived: !!a.archived, otherMergedInto: oA ? (oA.mergedInto || '') : '', otherStatus: oA ? oA.status : '' };
  closeDrawers();
  var m = tickets.find(function(x){ return x.id === 'T-V472-MERGED-OPEN'; });
  m.mergedInto = '';
  openTicketDetail(m.id);
  var btnM = document.getElementById('tDetailMerge');
  m.mergedInto = 'T-V472-VIS-OPEN';
  var oM = resetOther();
  window.__promptQueue = ['T-V472-OTHER']; window.__promptCount = 0;
  if (btnM) btnM.click();
  out.mergedOpen = { hadBtn: !!btnM, prompts: window.__promptCount, mergedInto: m.mergedInto || '', otherMergedInto: oM ? (oM.mergedInto || '') : '', otherStatus: oM ? oM.status : '' };
  closeDrawers();
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace('OP1J', J(OP1)));
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V472-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.72-MERGE-TARGET-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'), m442: cnt('v4.42-REASSIGN-ARCHIVED-SKIP'), m443: cnt('v4.43-CHATPREVIEW-ARCHIVED-SKIP'), m445: cnt('v4.45-MAPEDGE-ARCHIVED-SKIP'), m446: cnt('v4.46-TIMELINE-ARCHIVED-SKIP'), m448: cnt('v4.48-REPLAY-ARCHIVED-SKIP'), m449: cnt('v4.49-MAPDEP-ARCHIVED-SKIP'), m451: cnt('v4.51-FOOTSTATS-ARCHIVED-SKIP'), m452: cnt('v4.52-REPORTCOUNT-ARCHIVED-SKIP'), m454: cnt('v4.54-BULKREOPEN-ARCHIVED-SKIP'), m455: cnt('v4.55-BULKCLOSE-ARCHIVED-SKIP'), m457: cnt('v4.57-BULKRESOLVE-ARCHIVED-SKIP'), m458: cnt('v4.58-BULKTAKE-ARCHIVED-SKIP'), m460: cnt('v4.60-BULKREFER-ARCHIVED-SKIP'), m461: cnt('v4.61-BULKAPPLY-ARCHIVED-SKIP'), m463: cnt('v4.63-TAKE-ARCHIVED-SKIP'), m464: cnt('v4.64-REFER-ARCHIVED-SKIP'), m466: cnt('v4.66-CLOSE-ARCHIVED-SKIP'), m467: cnt('v4.67-RESOLVE-ARCHIVED-SKIP'), m469: cnt('v4.69-REOPEN-ARCHIVED-SKIP'), m470: cnt('v4.70-ESCALATE-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m442: 1, m443: 1, m445: 1, m446: 1, m448: 1, m449: 1, m451: 1, m452: 1, m454: 2, m455: 2, m457: 2, m458: 2, m460: 1, m461: 1, m463: 1, m464: 1, m466: 1, m467: 1, m469: 1, m470: 1, m362: 10, m377: 9 };
  check('V472-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.70 archived-skip)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V472-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard = "if (t.archived || t.mergedInto) return false;";
  check('V472-0c marker v4.72-MERGE-TARGET-ARCHIVED-SKIP once in template; canReferTicket+canTakeTicket+canCloseTicket+canResolveTicket+canReopenTicket+canEscalateTicket+canMergeTicket refuse archived/merged (guard x7)', cnt(marker) === 1 && cnt(guard) === 7, 'markerTpl=' + cnt(marker) + ' guard=' + cnt(guard));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V472-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V472-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V472-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v472', type: 'incident', categoryId: 'tc-v472', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : (d.assignee === 'NONE' ? '' : ${J(OP2)}), createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: created, resolvedAt: d.status === 'resolved' ? created : '', closedAt: d.status === 'closed' ? created : '' };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) { base.mergedInto = d.mergedInto; }
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
    });
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = false;
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || '', today: (t.createdAt || '').slice(0,10) === new Date().toISOString().slice(0,10)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V472-4 fixtures: 6 tickets today on the server (VIS-OPEN/ARCH-OPEN/MERGED-OPEN open OP1-assigned, VIS-RESOLVED/VIS-CLOSED, OTHER duplicate)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : (d.assignee === 'NONE' ? '' : OP2);
    return f.found === true && f.today === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const a = await mergeScenario(['T-V472-VIS-OPEN', 'T-V472-ARCH-OPEN', 'T-V472-MERGED-OPEN']);
  check('V472-5 THE BUG: visible open ticket is a merge target singly (can=true, button present, OTHER merged into it + closed, 1 prompt); ARCH-OPEN/MERGED-OPEN refused (can=false, no button, OTHER untouched, 0 prompts)', a['T-V472-VIS-OPEN'].can === true && a['T-V472-VIS-OPEN'].hasBtn === true && a['T-V472-VIS-OPEN'].prompts === 1 && a['T-V472-VIS-OPEN'].otherMergedInto === 'T-V472-VIS-OPEN' && a['T-V472-VIS-OPEN'].otherStatus === 'closed' && a['T-V472-ARCH-OPEN'].can === false && a['T-V472-ARCH-OPEN'].hasBtn === false && a['T-V472-ARCH-OPEN'].prompts === 0 && a['T-V472-ARCH-OPEN'].archived === true && a['T-V472-ARCH-OPEN'].otherMergedInto === '' && a['T-V472-ARCH-OPEN'].otherStatus === 'open' && a['T-V472-MERGED-OPEN'].can === false && a['T-V472-MERGED-OPEN'].hasBtn === false && a['T-V472-MERGED-OPEN'].prompts === 0 && a['T-V472-MERGED-OPEN'].mergedInto === 'T-V472-VIS-OPEN' && a['T-V472-MERGED-OPEN'].otherMergedInto === '' && a['T-V472-MERGED-OPEN'].otherStatus === 'open', JSON.stringify(a));
  const b = await handlerScenario();
  check('V472-6 handler guard: button rendered while visible then archived/merged before the click is refused before the prompt (OTHER untouched, 0 prompts)', b.archOpen.hadBtn === true && b.archOpen.prompts === 0 && b.archOpen.archived === true && b.archOpen.otherMergedInto === '' && b.archOpen.otherStatus === 'open' && b.mergedOpen.hadBtn === true && b.mergedOpen.prompts === 0 && b.mergedOpen.mergedInto === 'T-V472-VIS-OPEN' && b.mergedOpen.otherMergedInto === '' && b.mergedOpen.otherStatus === 'open', JSON.stringify(b));
  const c = await mergeScenario(['T-V472-ARCH-OPEN', 'T-V472-MERGED-OPEN'], 'T-V472-ARCH-OPEN');
  check('V472-7 unarchiving ARCH-OPEN lets single merge take it as target (can=true, button present, OTHER merged into it); MERGED-OPEN still refused (can=false, no button, OTHER untouched)', c['T-V472-ARCH-OPEN'].can === true && c['T-V472-ARCH-OPEN'].hasBtn === true && c['T-V472-ARCH-OPEN'].otherMergedInto === 'T-V472-ARCH-OPEN' && c['T-V472-ARCH-OPEN'].otherStatus === 'closed' && c['T-V472-MERGED-OPEN'].can === false && c['T-V472-MERGED-OPEN'].hasBtn === false && c['T-V472-MERGED-OPEN'].otherMergedInto === '' && c['T-V472-MERGED-OPEN'].otherStatus === 'open', JSON.stringify(c));
  const hist = await evj(`(function(){
    var defs = ${J(FIX)};
    store.save = function(){ return Promise.resolve(); };
    defs.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      if (!t) return;
      t.status = d.status; t.archived = !!d.archived; t.mergedInto = d.mergedInto || '';
      t.assigneeId = d.assignee === 'NONE' ? '' : '1149495006';
    });
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = true;
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='ZZV472';
    var shownList = ticketFilteredList().map(function(t){ return t.code; });
    function probe(id){ var t = tickets.find(function(x){ return x.id === id; }); openTicketDetail(id); var r = { can: (typeof canMergeTicket === 'function') ? canMergeTicket(t) : null, btn: !!document.getElementById('tDetailMerge') }; closeDrawers(); return r; }
    var out = { shownList: shownList, arch: probe('T-V472-ARCH-OPEN'), merged: probe('T-V472-MERGED-OPEN'), vis: probe('T-V472-VIS-OPEN'), resolved: probe('T-V472-VIS-RESOLVED'), closed: probe('T-V472-VIS-CLOSED'), other: probe('T-V472-OTHER') };
    if (q) q.value='';
    return JSON.stringify(out);
  })()`);
  await ev(`(function(){ var cb = document.getElementById('v2ShowArchived'); if (cb) cb.checked = false; return 'ok'; })()`);
  check('V472-8 show-archived history list still carries ARCH-OPEN/MERGED-OPEN with no merge button on them; visible open/resolved tickets keep it; closed refused (can=false, no button)', hist.shownList.indexOf('T-V472-ARCH-OPEN') >= 0 && hist.shownList.indexOf('T-V472-MERGED-OPEN') >= 0 && hist.arch.can === false && hist.arch.btn === false && hist.merged.can === false && hist.merged.btn === false && hist.vis.can === true && hist.vis.btn === true && hist.resolved.can === true && hist.resolved.btn === true && hist.closed.can === false && hist.closed.btn === false && hist.other.can === true && hist.other.btn === true, JSON.stringify(hist));
  check('V472-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
