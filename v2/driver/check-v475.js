// check-v475.js — v4.75 driver (marker v4.75-EDIT-ARCHIVED-SKIP):
// single-ticket detail edit («ذخیره تغییرها», tDetailSave in the
// detail drawer) had no archived/merged guard — the save button
// rendered unconditionally and its handler applied status /
// assignee / title / category / topic / priority / requester /
// due-date / solution edits unconditionally, so an archived open
// ticket (hidden from the list unless show-archived is checked)
// and a merged duplicate reopened afterwards (mergedInto stays
// set) could be edited singly — status flipped (bypassing the
// close/resolve/reopen guards), priority raised, title rewritten
// — unlike single take/refer/close/resolve/reopen/escalate/merge/
// reply (v4.63/v4.64/v4.66/v4.67/v4.69/v4.70/v4.72/v4.73) and
// bulk apply (v4.61). The fix adds canEditTicket (exists, not
// archived, not merged; any status stays editable so a visible
// closed ticket can still be corrected): the save button renders
// only when canEditTicket and the handler refuses archived/merged
// with a Persian toast before any change; visible tickets edit
// as before, unarchiving lets the next edit through, the
// show-archived history list is untouched.
// HARNESS: supervisor login, fixtures saved to the server (own
// requester U-P024, assigned to OP1), timers stopped, then in memory
// only: store.save neutralised, fixture state reset per scenario
// (title/priority/status restored), detail drawer opened per
// ticket, title+priority+status changed in the form and
// tDetailSave clicked when present; canEditTicket read directly.
// Handler guard probed by rendering while visible, then
// archiving/merging before the click.
// Pre-fix: V475-0c/5/6/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.74 pre-bump, 4.75 post-bump).
// Writes v475-results.json + v475-console.log
// Usage: EXPECTED_VER=4.75 bash v2/driver/run-one.sh v475 check-v475.js profile-v475
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v475');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.74';
const LOG = OUT + '/v475-console.log';
const JSON_OUT = OUT + '/v475-results.json';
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
  { id: 'T-V475-VIS-OPEN', title: 'ZZV475 تیکت تستی', status: 'open', assignee: 'ME', min: 10, requester: RQ_A },
  { id: 'T-V475-ARCH-OPEN', title: 'ZZV475 تیکت تستی', status: 'open', archived: true, assignee: 'ME', min: 20, requester: RQ_A },
  { id: 'T-V475-MERGED-OPEN', title: 'ZZV475 تیکت تستی', status: 'open', mergedInto: 'T-V475-VIS-OPEN', assignee: 'ME', min: 30, requester: RQ_A },
  { id: 'T-V475-VIS-RESOLVED', title: 'ZZV475 تیکت تستی', status: 'resolved', assignee: 'ME', min: 40, requester: RQ_A },
  { id: 'T-V475-VIS-CLOSED', title: 'ZZV475 تیکت تستی', status: 'closed', assignee: 'ME', min: 50, requester: RQ_A },
  { id: 'T-V475-ARCH-CLOSED', title: 'ZZV475 تیکت تستی', status: 'closed', archived: true, assignee: 'ME', min: 55, requester: RQ_A },
  { id: 'T-V475-MERGED-CLOSED', title: 'ZZV475 تیکت تستی', status: 'closed', mergedInto: 'T-V475-VIS-OPEN', assignee: 'ME', min: 58, requester: RQ_A },
];
const ALL_IDS = FIX.map(d => d.id);
const resetDefs = `
  var defs = DEFSJ;
  store.save = function(){ return Promise.resolve(); };
  for (var i = tickets.length - 1; i >= 0; i--) {
    if (tickets[i].followUpOf && defs.some(function(d){ return d.id === tickets[i].followUpOf; })) tickets.splice(i, 1);
  }
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) return;
    t.status = d.status; t.archived = !!d.archived; t.mergedInto = d.mergedInto || '';
    t.closedAt = d.status === 'closed' ? t.createdAt : ''; t.resolvedAt = d.status === 'resolved' ? t.createdAt : ''; t.solution = '';
    t.messages = []; t.history = []; t.firstResponseAt = ''; t.title = d.title; t.priority = 'medium'; t.solution = '';
    t.assigneeId = d.assignee === 'NONE' ? '' : OP1J;
  });`;
const editScenario = (ids, unarchiveId) => evj(`(function(){
  ${resetDefs}
  if (UNARCHJ) { var u = tickets.find(function(x){ return x.id === UNARCHJ; }); if (u) { u.archived = false; delete u.archivedAt; } }
  var out = {};
  IDSJ.forEach(function(id){
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { out[id] = { missing: true }; return; }
    var can = (typeof canEditTicket === 'function') ? canEditTicket(t) : null;
    openTicketDetail(id);
    var btn = document.getElementById('tDetailSave');
    var btnPresent = !!btn;
    document.getElementById('tDetailTitle').value = 'ZZV475 ویرایش‌شده';
    document.getElementById('tDetailPrio').value = 'urgent';
    document.getElementById('tDetailStatus').value = t.status === 'closed' ? 'closed' : 'pending';
    if (btn) btn.click();
    out[id] = { can: can, btnPresent: btnPresent, title: t.title, priority: t.priority, status: t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', hist: (t.history || []).length };
    closeDrawers();
  });
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace(/UNARCHJ/g, J(unarchiveId || '')).replace('IDSJ', J(ids)).replace('OP1J', J(OP1)));
const handlerScenario = () => evj(`(function(){
  ${resetDefs}
  var out = {};
  var a = tickets.find(function(x){ return x.id === 'T-V475-ARCH-OPEN'; });
  a.archived = false;
  openTicketDetail(a.id);
  var btnA = !!document.getElementById('tDetailSave');
  a.archived = true;
  document.getElementById('tDetailTitle').value = 'ZZV475 ویرایش‌شده';
  document.getElementById('tDetailPrio').value = 'urgent';
  document.getElementById('tDetailStatus').value = 'pending';
  document.getElementById('tDetailSave').click();
  out.archOpen = { btnPresent: btnA, archived: !!a.archived, title: a.title, priority: a.priority, status: a.status, hist: (a.history || []).length };
  closeDrawers();
  var m = tickets.find(function(x){ return x.id === 'T-V475-MERGED-OPEN'; });
  m.mergedInto = '';
  openTicketDetail(m.id);
  var btnM = !!document.getElementById('tDetailSave');
  m.mergedInto = 'T-V475-VIS-OPEN';
  document.getElementById('tDetailTitle').value = 'ZZV475 ویرایش‌شده';
  document.getElementById('tDetailPrio').value = 'urgent';
  document.getElementById('tDetailStatus').value = 'pending';
  document.getElementById('tDetailSave').click();
  out.mergedOpen = { btnPresent: btnM, mergedInto: m.mergedInto || '', title: m.title, priority: m.priority, status: m.status, hist: (m.history || []).length };
  closeDrawers();
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace('OP1J', J(OP1)));
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V475-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.75-EDIT-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'), m442: cnt('v4.42-REASSIGN-ARCHIVED-SKIP'), m443: cnt('v4.43-CHATPREVIEW-ARCHIVED-SKIP'), m445: cnt('v4.45-MAPEDGE-ARCHIVED-SKIP'), m446: cnt('v4.46-TIMELINE-ARCHIVED-SKIP'), m448: cnt('v4.48-REPLAY-ARCHIVED-SKIP'), m449: cnt('v4.49-MAPDEP-ARCHIVED-SKIP'), m451: cnt('v4.51-FOOTSTATS-ARCHIVED-SKIP'), m452: cnt('v4.52-REPORTCOUNT-ARCHIVED-SKIP'), m454: cnt('v4.54-BULKREOPEN-ARCHIVED-SKIP'), m455: cnt('v4.55-BULKCLOSE-ARCHIVED-SKIP'), m457: cnt('v4.57-BULKRESOLVE-ARCHIVED-SKIP'), m458: cnt('v4.58-BULKTAKE-ARCHIVED-SKIP'), m460: cnt('v4.60-BULKREFER-ARCHIVED-SKIP'), m461: cnt('v4.61-BULKAPPLY-ARCHIVED-SKIP'), m463: cnt('v4.63-TAKE-ARCHIVED-SKIP'), m464: cnt('v4.64-REFER-ARCHIVED-SKIP'), m466: cnt('v4.66-CLOSE-ARCHIVED-SKIP'), m467: cnt('v4.67-RESOLVE-ARCHIVED-SKIP'), m469: cnt('v4.69-REOPEN-ARCHIVED-SKIP'), m470: cnt('v4.70-ESCALATE-ARCHIVED-SKIP'), m472: cnt('v4.72-MERGE-TARGET-ARCHIVED-SKIP'), m473: cnt('v4.73-REPLY-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m442: 1, m443: 1, m445: 1, m446: 1, m448: 1, m449: 1, m451: 1, m452: 1, m454: 2, m455: 2, m457: 2, m458: 2, m460: 1, m461: 1, m463: 1, m464: 1, m466: 1, m467: 1, m469: 1, m470: 1, m472: 1, m473: 1, m362: 10, m377: 9 };
  check('V475-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.73 archived-skip)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V475-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard = "if (t.archived || t.mergedInto) return false;";
  check('V475-0c marker v4.75-EDIT-ARCHIVED-SKIP once in template; canReferTicket+canTakeTicket+canCloseTicket+canResolveTicket+canReopenTicket+canEscalateTicket+canMergeTicket+canReplyTicket+canEditTicket refuse archived/merged (guard x9)', cnt(marker) === 1 && cnt(guard) === 9, 'markerTpl=' + cnt(marker) + ' guard=' + cnt(guard));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V475-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V475-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V475-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v475', type: 'incident', categoryId: 'tc-v475', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : (d.assignee === 'NONE' ? '' : ${J(OP2)}), createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: d.status === 'resolved' ? created : '', closedAt: d.status === 'closed' ? created : '' };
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
  check('V475-4 fixtures: 7 tickets today on the server (VIS-OPEN/ARCH-OPEN/MERGED-OPEN open OP1-assigned, VIS-RESOLVED/VIS-CLOSED/ARCH-CLOSED/MERGED-CLOSED)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : (d.assignee === 'NONE' ? '' : OP2);
    return f.found === true && f.today === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const a = await editScenario(['T-V475-VIS-OPEN', 'T-V475-ARCH-OPEN', 'T-V475-MERGED-OPEN']);
  check('V475-5 THE BUG: visible open ticket edits singly (can=true, save button present, title/priority/status applied); ARCH-OPEN/MERGED-OPEN refused (can=false, no save button, title/priority/status untouched, no history)', a['T-V475-VIS-OPEN'].can === true && a['T-V475-VIS-OPEN'].btnPresent === true && a['T-V475-VIS-OPEN'].title === 'ZZV475 ویرایش‌شده' && a['T-V475-VIS-OPEN'].priority === 'urgent' && a['T-V475-VIS-OPEN'].status === 'pending' && a['T-V475-ARCH-OPEN'].can === false && a['T-V475-ARCH-OPEN'].btnPresent === false && a['T-V475-ARCH-OPEN'].title === 'ZZV475 تیکت تستی' && a['T-V475-ARCH-OPEN'].priority === 'medium' && a['T-V475-ARCH-OPEN'].status === 'open' && a['T-V475-ARCH-OPEN'].archived === true && a['T-V475-ARCH-OPEN'].hist === 0 && a['T-V475-MERGED-OPEN'].can === false && a['T-V475-MERGED-OPEN'].btnPresent === false && a['T-V475-MERGED-OPEN'].title === 'ZZV475 تیکت تستی' && a['T-V475-MERGED-OPEN'].priority === 'medium' && a['T-V475-MERGED-OPEN'].status === 'open' && a['T-V475-MERGED-OPEN'].mergedInto === 'T-V475-VIS-OPEN' && a['T-V475-MERGED-OPEN'].hist === 0, JSON.stringify(a));
  const b = await handlerScenario();
  check('V475-6 handler guard: save button rendered while visible then archived/merged before the click is refused (title/priority/status untouched, no history)', b.archOpen.btnPresent === true && b.archOpen.archived === true && b.archOpen.title === 'ZZV475 تیکت تستی' && b.archOpen.priority === 'medium' && b.archOpen.status === 'open' && b.archOpen.hist === 0 && b.mergedOpen.btnPresent === true && b.mergedOpen.mergedInto === 'T-V475-VIS-OPEN' && b.mergedOpen.title === 'ZZV475 تیکت تستی' && b.mergedOpen.priority === 'medium' && b.mergedOpen.status === 'open' && b.mergedOpen.hist === 0, JSON.stringify(b));
  const c = await editScenario(['T-V475-ARCH-OPEN', 'T-V475-MERGED-OPEN'], 'T-V475-ARCH-OPEN');
  check('V475-7 unarchiving ARCH-OPEN lets single edit through (can=true, button present, edits applied); MERGED-OPEN still refused (can=false, no button, untouched)', c['T-V475-ARCH-OPEN'].can === true && c['T-V475-ARCH-OPEN'].btnPresent === true && c['T-V475-ARCH-OPEN'].title === 'ZZV475 ویرایش‌شده' && c['T-V475-ARCH-OPEN'].priority === 'urgent' && c['T-V475-ARCH-OPEN'].status === 'pending' && c['T-V475-MERGED-OPEN'].can === false && c['T-V475-MERGED-OPEN'].btnPresent === false && c['T-V475-MERGED-OPEN'].title === 'ZZV475 تیکت تستی' && c['T-V475-MERGED-OPEN'].status === 'open', JSON.stringify(c));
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
    var q=document.getElementById('ticketQ'); if (q) q.value='ZZV475';
    var shownList = ticketFilteredList().map(function(t){ return t.code; });
    if (q) q.value='';
    return JSON.stringify({ shownList: shownList });
  })()`);
  await ev(`(function(){ var cb = document.getElementById('v2ShowArchived'); if (cb) cb.checked = false; return 'ok'; })()`);
  const d = await editScenario(['T-V475-VIS-CLOSED', 'T-V475-ARCH-CLOSED', 'T-V475-MERGED-CLOSED']);
  check('V475-8 show-archived history list still carries ARCH-OPEN/MERGED-OPEN/ARCH-CLOSED/MERGED-CLOSED; visible closed ticket still edits (can=true, button present, title/priority applied, stays closed); ARCH-CLOSED/MERGED-CLOSED refused (can=false, no button, untouched)', hist.shownList.indexOf('T-V475-ARCH-OPEN') >= 0 && hist.shownList.indexOf('T-V475-MERGED-OPEN') >= 0 && hist.shownList.indexOf('T-V475-ARCH-CLOSED') >= 0 && hist.shownList.indexOf('T-V475-MERGED-CLOSED') >= 0 && d['T-V475-VIS-CLOSED'].can === true && d['T-V475-VIS-CLOSED'].btnPresent === true && d['T-V475-VIS-CLOSED'].title === 'ZZV475 ویرایش‌شده' && d['T-V475-VIS-CLOSED'].priority === 'urgent' && d['T-V475-VIS-CLOSED'].status === 'closed' && d['T-V475-ARCH-CLOSED'].can === false && d['T-V475-ARCH-CLOSED'].btnPresent === false && d['T-V475-ARCH-CLOSED'].title === 'ZZV475 تیکت تستی' && d['T-V475-ARCH-CLOSED'].status === 'closed' && d['T-V475-MERGED-CLOSED'].can === false && d['T-V475-MERGED-CLOSED'].btnPresent === false && d['T-V475-MERGED-CLOSED'].title === 'ZZV475 تیکت تستی' && d['T-V475-MERGED-CLOSED'].status === 'closed', 'hist=' + JSON.stringify(hist) + ' closed=' + JSON.stringify(d));
  check('V475-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
