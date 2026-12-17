// check-v484.js — v4.84 driver (marker v4.84-BULKSEL-ARCHIVED-SKIP):
// the ticket-list bulk-selection checkbox (.tkt-bulk in
// renderTicketList) rendered enabled for archived/merged rows in
// the show-archived list and select-all (bindTicketBulkBar)
// selected them too, so the bulk bar count and bulk prompts
// counted hidden tickets every bulk action then skips
// (v4.54-v4.61). Fix: archived/merged row checkbox disabled +
// never checked, stale selections pruned on render, select-all
// covers enabled rows only, row change handler refuses
// archived/merged. Visible tickets (any status) stay selectable,
// detail/eye and show-archived history untouched, unarchiving
// re-enables the checkbox.
// Pre-fix: V484-0c/5/6/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.83 pre-bump, 4.84 post-bump).
// Writes v484-results.json + v484-console.log
// Usage: EXPECTED_VER=4.84 bash v2/driver/run-one.sh v484 check-v484.js profile-v484
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v484');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.83';
const LOG = OUT + '/v484-console.log';
const JSON_OUT = OUT + '/v484-results.json';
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
  { id: 'T-V484-VIS-OPEN', title: 'ZZV484 تیکت تستی', status: 'open', assignee: 'ME', min: 10, requester: RQ_A, origin: '' },
  { id: 'T-V484-ARCH-OPEN', title: 'ZZV484 تیکت تستی', status: 'open', archived: true, assignee: 'ME', min: 20, requester: RQ_A, origin: '' },
  { id: 'T-V484-MERGED-OPEN', title: 'ZZV484 تیکت تستی', status: 'open', mergedInto: 'T-V484-VIS-OPEN', assignee: 'ME', min: 30, requester: RQ_A, origin: '' },
  { id: 'T-V484-VIS-CLOSED', title: 'ZZV484 تیکت تستی', status: 'closed', assignee: 'ME', min: 40, requester: RQ_A, origin: '' },
  { id: 'T-V484-ARCH-CLOSED', title: 'ZZV484 تیکت تستی', status: 'closed', archived: true, assignee: 'ME', min: 50, requester: RQ_A, origin: '' },
  { id: 'T-V484-MERGED-CLOSED', title: 'ZZV484 تیکت تستی', status: 'closed', mergedInto: 'T-V484-VIS-OPEN', assignee: 'ME', min: 55, requester: RQ_A, origin: '' },
];
const ALL_IDS = FIX.map(d => d.id);
const resetDefs = `
  var defs = DEFSJ;
  store.save = function(){ return Promise.resolve(); };
  ticketBulkSel.clear();
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { var today = new Date().toISOString().slice(0, 10); t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v484', type: 'incident', categoryId: 'tc-v484', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: OP1J, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = !!d.archived; t.mergedInto = d.mergedInto || '';
    t.origin = d.origin || '';
    t.closedAt = d.status === 'closed' ? t.createdAt : ''; t.resolvedAt = '';
    t.messages = []; t.history = []; t.firstResponseAt = ''; t.title = d.title; t.priority = 'medium'; t.solution = '';
    t.assigneeId = OP1J;
  });`;
const listRender = `
  window.v2InitArchiveToggle();
  var cb = document.getElementById('v2ShowArchived');
  if (cb) cb.checked = true;
  ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
  var q=document.getElementById('ticketQ'); if (q) q.value='ZZV484';
  ticketViewMode='table';
  renderTicketList();
  var probe = function(id){
    var row = document.querySelector('tr[data-ticket="' + id + '"]');
    if (!row) return { row:false, cb:false, disabled:false, checked:false, detail:false };
    var cb = row.querySelector('.tkt-bulk');
    return {
      row: true,
      cb: !!cb,
      disabled: !!(cb && cb.disabled),
      checked: !!(cb && cb.checked),
      detail: !!row.querySelector('[data-tact="detail"]')
    };
  };`;
const listScenario = (ids) => evj(`(function(){
  ${resetDefs}
  ${listRender}
  var out = {};
  IDSJ.forEach(function(id){ out[id] = probe(id); });
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace('IDSJ', J(ids)).replace(/OP1J/g, J(OP1)));
const handlerScenario = () => evj(`(async function(){
  ${resetDefs}
  ${listRender}
  var out = {};
  var all = document.getElementById('tktBulkAll');
  all.checked = true; all.dispatchEvent(new Event('change'));
  await new Promise(function(r){ setTimeout(r, 300); });
  out.selAfterAll = Array.from(ticketBulkSel).sort();
  out.allChecked = document.getElementById('tktBulkAll').checked;
  out.allIndet = document.getElementById('tktBulkAll').indeterminate;
  var bar = document.getElementById('ticketBulkBar');
  out.barText = bar ? bar.textContent.slice(0, 40) : '';
  ticketBulkSel.clear(); renderTicketList();
  var v = tickets.find(function(x){ return x.id === 'T-V484-VIS-OPEN'; });
  var cb = document.querySelector('tr[data-ticket="' + v.id + '"] .tkt-bulk');
  cb.checked = true; cb.dispatchEvent(new Event('change'));
  await new Promise(function(r){ setTimeout(r, 200); });
  out.visSel = Array.from(ticketBulkSel);
  ticketBulkSel.clear(); renderTicketList();
  v.archived = true;
  cb = document.querySelector('tr[data-ticket="' + v.id + '"] .tkt-bulk');
  cb.checked = true; cb.dispatchEvent(new Event('change'));
  await new Promise(function(r){ setTimeout(r, 200); });
  out.afterArchSel = Array.from(ticketBulkSel);
  var c = tickets.find(function(x){ return x.id === 'T-V484-VIS-CLOSED'; });
  renderTicketList();
  c.mergedInto = 'T-V484-VIS-OPEN';
  cb = document.querySelector('tr[data-ticket="' + c.id + '"] .tkt-bulk');
  cb.checked = true; cb.dispatchEvent(new Event('change'));
  await new Promise(function(r){ setTimeout(r, 200); });
  out.afterMergedSel = Array.from(ticketBulkSel);
  ticketBulkSel.clear(); renderTicketList();
  return JSON.stringify(out);
})()`.replace(/DEFSJ/g, J(FIX)).replace(/OP1J/g, J(OP1)));const unarchiveScenario = () => evj(`(function(){
  ${resetDefs}
  ${listRender}
  var out = {};
  out.arch = probe('T-V484-ARCH-OPEN');
  out.merged = probe('T-V484-MERGED-OPEN');
  ticketBulkSel.add('T-V484-ARCH-OPEN'); ticketBulkSel.add('T-V484-MERGED-OPEN'); ticketBulkSel.add('T-V484-VIS-OPEN');
  renderTicketList();
  out.prunedSel = Array.from(ticketBulkSel).sort();
  out.archAfterPrune = probe('T-V484-ARCH-OPEN');
  ticketBulkSel.clear();
  var a = tickets.find(function(x){ return x.id === 'T-V484-ARCH-OPEN'; });
  a.archived = false;
  renderTicketList();
  out.after = probe('T-V484-ARCH-OPEN');
  return JSON.stringify(out);
})()`.replace('DEFSJ', J(FIX)).replace(/OP1J/g, J(OP1)));
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V484-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.84-BULKSEL-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'), m442: cnt('v4.42-REASSIGN-ARCHIVED-SKIP'), m443: cnt('v4.43-CHATPREVIEW-ARCHIVED-SKIP'), m445: cnt('v4.45-MAPEDGE-ARCHIVED-SKIP'), m446: cnt('v4.46-TIMELINE-ARCHIVED-SKIP'), m448: cnt('v4.48-REPLAY-ARCHIVED-SKIP'), m449: cnt('v4.49-MAPDEP-ARCHIVED-SKIP'), m451: cnt('v4.51-FOOTSTATS-ARCHIVED-SKIP'), m452: cnt('v4.52-REPORTCOUNT-ARCHIVED-SKIP'), m454: cnt('v4.54-BULKREOPEN-ARCHIVED-SKIP'), m455: cnt('v4.55-BULKCLOSE-ARCHIVED-SKIP'), m457: cnt('v4.57-BULKRESOLVE-ARCHIVED-SKIP'), m458: cnt('v4.58-BULKTAKE-ARCHIVED-SKIP'), m460: cnt('v4.60-BULKREFER-ARCHIVED-SKIP'), m461: cnt('v4.61-BULKAPPLY-ARCHIVED-SKIP'), m463: cnt('v4.63-TAKE-ARCHIVED-SKIP'), m464: cnt('v4.64-REFER-ARCHIVED-SKIP'), m466: cnt('v4.66-CLOSE-ARCHIVED-SKIP'), m467: cnt('v4.67-RESOLVE-ARCHIVED-SKIP'), m469: cnt('v4.69-REOPEN-ARCHIVED-SKIP'), m470: cnt('v4.70-ESCALATE-ARCHIVED-SKIP'), m472: cnt('v4.72-MERGE-TARGET-ARCHIVED-SKIP'), m473: cnt('v4.73-REPLY-ARCHIVED-SKIP'), m475: cnt('v4.75-EDIT-ARCHIVED-SKIP'), m476: cnt('v4.76-DELETE-ARCHIVED-SKIP'), m478: cnt('v4.78-ARCHIVE-MERGED-SKIP'), m479: cnt('v4.79-ABLAGH-ARCHIVED-SKIP'), m481: cnt('v4.81-TIMELINE-ABLAGH-ARCHIVED-SKIP'), m482: cnt('v4.82-ROWEDIT-ARCHIVED-SKIP'), m483: cnt('v4.83-AUDIT'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m442: 1, m443: 1, m445: 1, m446: 1, m448: 1, m449: 1, m451: 1, m452: 1, m454: 2, m455: 2, m457: 2, m458: 2, m460: 1, m461: 1, m463: 1, m464: 1, m466: 1, m467: 1, m469: 1, m470: 1, m472: 1, m473: 1, m475: 1, m476: 1, m478: 1, m479: 1, m481: 1, m482: 1, m483: 0, m362: 10, m377: 9 };
  check('V484-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.83 archived-skip)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V484-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard = "if (t.archived || t.mergedInto) return false;";
  check('V484-0c marker v4.84-BULKSEL-ARCHIVED-SKIP once in template; bulk checkbox disabled for archived/merged, guard count stays x11', cnt(marker) === 1 && cnt(guard) === 11 && tpl.indexOf("class=\"tkt-bulk\"") >= 0 && /tkt-bulk[^']*disabled/.test(tpl), 'markerTpl=' + cnt(marker) + ' guard=' + cnt(guard));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V484-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V484-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V484-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v484', type: 'incident', categoryId: 'tc-v484', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: d.status === 'closed' ? created : '', origin: d.origin || '' };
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || '', origin: t.origin || '', today: (t.createdAt || '').slice(0,10) === new Date().toISOString().slice(0,10)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V484-4 fixtures: 6 tickets today on the server (VIS-OPEN/ARCH-OPEN/MERGED-OPEN/VIS-CLOSED/ARCH-CLOSED/MERGED-CLOSED, OP1-assigned)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === OP1 && f.requesterId === d.requester && f.title === d.title && f.origin === (d.origin || '') && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === OP1;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const a = await listScenario(['T-V484-VIS-OPEN', 'T-V484-ARCH-OPEN', 'T-V484-MERGED-OPEN', 'T-V484-VIS-CLOSED']);
  check('V484-5 THE BUG: list rows (show-archived on) visible open/closed checkbox enabled; ARCH-OPEN/MERGED-OPEN checkbox disabled+unchecked, detail stays', a['T-V484-VIS-OPEN'].cb === true && a['T-V484-VIS-OPEN'].disabled === false && a['T-V484-VIS-OPEN'].detail === true && a['T-V484-VIS-CLOSED'].disabled === false && a['T-V484-ARCH-OPEN'].row === true && a['T-V484-ARCH-OPEN'].disabled === true && a['T-V484-ARCH-OPEN'].checked === false && a['T-V484-ARCH-OPEN'].detail === true && a['T-V484-MERGED-OPEN'].row === true && a['T-V484-MERGED-OPEN'].disabled === true && a['T-V484-MERGED-OPEN'].checked === false && a['T-V484-MERGED-OPEN'].detail === true, JSON.stringify(a));
  const b = await handlerScenario();
  check('V484-6 select-all selects only visible rows (bar counts them); visible checkbox selects; rendered-visible then archived/merged before change is refused', JSON.stringify(b.selAfterAll) === JSON.stringify(['T-V484-VIS-CLOSED','T-V484-VIS-OPEN']) && b.allChecked === true && b.allIndet === false && JSON.stringify(b.visSel) === JSON.stringify(['T-V484-VIS-OPEN']) && b.afterArchSel.length === 0 && b.afterMergedSel.length === 0, JSON.stringify(b));
  const c = await listScenario(['T-V484-ARCH-CLOSED', 'T-V484-MERGED-CLOSED', 'T-V484-VIS-CLOSED']);
  check('V484-7 archived/merged closed rows checkbox disabled (detail stays); visible closed stays selectable', c['T-V484-ARCH-CLOSED'].row === true && c['T-V484-ARCH-CLOSED'].disabled === true && c['T-V484-ARCH-CLOSED'].detail === true && c['T-V484-MERGED-CLOSED'].row === true && c['T-V484-MERGED-CLOSED'].disabled === true && c['T-V484-MERGED-CLOSED'].detail === true && c['T-V484-VIS-CLOSED'].disabled === false, JSON.stringify(c));
  const hist = await evj(`(function(){
    ${resetDefs}
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = true;
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='ZZV484';
    var shownList = ticketFilteredList().map(function(t){ return t.code; });
    if (q) q.value='';
    return JSON.stringify({ shownList: shownList });
  })()`.replace('DEFSJ', J(FIX)).replace(/OP1J/g, J(OP1)));
  await ev(`(function(){ var cb = document.getElementById('v2ShowArchived'); if (cb) cb.checked = false; return 'ok'; })()`);
  const ua = await unarchiveScenario();
  check('V484-8 show-archived history still carries ARCH/MERGED rows; stale selection pruned on render; unarchiving re-enables checkbox', hist.shownList.indexOf('T-V484-ARCH-OPEN') >= 0 && hist.shownList.indexOf('T-V484-MERGED-OPEN') >= 0 && ua.arch.disabled === true && ua.merged.disabled === true && JSON.stringify(ua.prunedSel) === JSON.stringify(['T-V484-VIS-OPEN']) && ua.archAfterPrune.checked === false && ua.after.disabled === false && ua.after.detail === true, 'hist=' + JSON.stringify(hist) + ' unarchive=' + JSON.stringify(ua));
  check('V484-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
