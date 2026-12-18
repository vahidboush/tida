// check-v493.js — v4.93 driver (marker v4.93-DETAIL-EDIT-HISTORY):
// the detail-drawer save (tDetailSave) applied two edits silently with
// no ticketHist, unlike every other field of the same save
// (title/category/topic/priority/requester/assignee/status all log):
// (1) rewriting the recorded solution text of a resolved/closed ticket
// on a no-status-change save (the v4.91 guard only catches clearing),
// and (2) changing/clearing the resolve deadline slaResolveDue —
// extending it hides an SLA breach with no trace. Fix: a changed
// recorded solution (saved status resolved/closed, not the transition
// into resolved, which already logs 'حل شد • راه‌حل') and any
// set/change/clear of the resolve deadline now log old -> new history
// (empty deadline = 'مهلت دسته'); open-ticket drafts, unchanged saves
// and the v4.88/v4.90/v4.91 guards are untouched.
// Pre-fix: V493-0c/5/6/7 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.92 pre-bump, 4.93 post-bump).
// Writes v493-results.json + v493-console.log
// Usage: EXPECTED_VER=4.93 bash v2/driver/run-one.sh v493 check-v493.js profile-v493
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v493');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.92';
const LOG = OUT + '/v493-console.log';
const JSON_OUT = OUT + '/v493-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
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
  { id: 'T-V493-OPEN', title: 'ZZV493 تیکت تستی', status: 'open', min: 10, requester: RQ_A },
  { id: 'T-V493-RESOLVED', title: 'ZZV493 تیکت تستی', status: 'resolved', min: 20, requester: RQ_A },
  { id: 'T-V493-CLOSED', title: 'ZZV493 تیکت تستی', status: 'closed', min: 30, requester: RQ_A },
];
// Local-only scenario: reset fixtures, open detail, set dropdown +
// solution + prompt queue, click save, report resulting state.
const DUE0 = '2026-12-20T07:30:00.000Z';
const scenario = (id, ns, sol, prompts, level, dueIso) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { var today = new Date().toISOString().slice(0, 10); t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v493', type: 'incident', categoryId: 'tc-v493', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: ${J(OP1)}, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = false; t.mergedInto = ''; t.origin = ''; t.categoryId = (ticketCats[0] || {}).id || 'tc-v493'; t.topicId = '';
    t.closedAt = d.status === 'closed' ? t.createdAt : ''; t.resolvedAt = d.status === 'resolved' ? t.createdAt : '';
    t.messages = []; t.history = []; t.firstResponseAt = ''; t.title = d.title; t.priority = 'medium'; t.solution = d.status === 'open' ? 'پیش‌نویس راه‌حل' : 'راه‌حل قبلی';
    t.assigneeId = ${J(OP1)}; t.slaResolveDue = ${J(DUE0)};
  });
  window.__promptQueue = ${J(prompts)};
  window.__promptCount = 0;
  openTicketDetail(${J(id)});
  admin.level = ${J(level || 'sup')}; // set after open: scope checks stay supervisor, save gate sees the test rank
  document.getElementById('tDetailStatus').value = ${J(ns)};
  document.getElementById('tDetailSolution').value = ${J(sol)};
  if (${J(dueIso === undefined ? null : dueIso)} !== null) document.getElementById('tDetailDue').dataset.iso = ${J(dueIso || '')};
  document.getElementById('tDetailSave').click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  admin.level = 'sup';
  return JSON.stringify({ status: t.status, solution: t.solution || '', due: t.slaResolveDue || '', prompts: window.__promptCount || 0,
    hist: (t.history || []).map(function(h){ return h.text || ''; }).join(' | ') });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V493-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.93-DETAIL-EDIT-HISTORY';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m464: cnt('v4.64-REFER-ARCHIVED-SKIP'), m466: cnt('v4.66-CLOSE-ARCHIVED-SKIP'),
    m467: cnt('v4.67-RESOLVE-ARCHIVED-SKIP'), m469: cnt('v4.69-REOPEN-ARCHIVED-SKIP'),
    m475: cnt('v4.75-EDIT-ARCHIVED-SKIP'), m484: cnt('v4.84-BULKSEL-ARCHIVED-SKIP'),
    m485: cnt('v4.85-AITRIAGE-ARCHIVED-SKIP'), m487: cnt('v4.87-REFERBOX-ARCHIVED-SKIP'),
    m332: cnt('v3.32-TICKET-BULK-STATUS-REASON-SOLUTION'), m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'), m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'),
  };
  const exp = { m464: 1, m466: 1, m467: 1, m469: 1, m475: 1, m484: 1, m485: 1, m487: 1, m332: 2, m488: 1, m490: 1, m491: 1 };
  check('V493-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V493-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderTicketDetail(');
  const j = tpl.indexOf('function setTicketStatus(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V493-0c marker v4.93-DETAIL-EDIT-HISTORY once in template, inside renderTicketDetail save handler', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V493-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V493-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V493-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v493', type: 'incident', categoryId: 'tc-v493', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: d.status === 'resolved' ? created : '', closedAt: d.status === 'closed' ? created : '', origin: '' };
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = false; t.mergedInto = ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
    });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || '', today: (t.createdAt || '').slice(0,10) === new Date().toISOString().slice(0,10)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V493-4 fixtures: 3 tickets today on the server (OPEN/RESOLVED/CLOSED, OP1-assigned)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.assigneeId === OP1 && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.assigneeId === OP1;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const resRewrite = await scenario('T-V493-RESOLVED', 'resolved', 'راه‌حل اصلاح‌شده v493', [], 'op');
  const closedRewrite = await scenario('T-V493-CLOSED', 'closed', 'راه‌حل اصلاح‌شده v493', [], 'sup');
  const resSame = await scenario('T-V493-RESOLVED', 'resolved', 'راه‌حل قبلی', [], 'op');
  check('V493-5 THE BUG: rewriting a resolved/closed recorded solution logs old->new history; unchanged save logs nothing', resRewrite.solution === 'راه‌حل اصلاح‌شده v493' && resRewrite.hist.indexOf('راه‌حل از «راه‌حل قبلی» به «راه‌حل اصلاح‌شده v493»') >= 0 && closedRewrite.hist.indexOf('راه‌حل از «راه‌حل قبلی» به «راه‌حل اصلاح‌شده v493»') >= 0 && resSame.hist.indexOf('راه‌حل از') < 0 && resSame.hist === '', JSON.stringify({resRewrite: resRewrite, closedRewrite: closedRewrite, resSame: resSame}));
  const dueChange = await scenario('T-V493-OPEN', 'open', 'پیش‌نویس راه‌حل', [], 'op', '2026-12-25T10:00');
  const dueClear = await scenario('T-V493-OPEN', 'open', 'پیش‌نویس راه‌حل', [], 'op', '');
  const dueSame = await scenario('T-V493-OPEN', 'open', 'پیش‌نویس راه‌حل', [], 'op');
  check('V493-6 THE BUG: changing/clearing the resolve deadline logs old->new history (empty = category deadline); unchanged deadline logs nothing and is kept', dueChange.due !== DUE0 && dueChange.due !== '' && dueChange.hist.indexOf('مهلت حل از') >= 0 && dueClear.due === '' && dueClear.hist.indexOf('مهلت حل از') >= 0 && dueClear.hist.indexOf('مهلت دسته') >= 0 && dueSame.due === DUE0 && dueSame.hist === '', JSON.stringify({dueChange: dueChange, dueClear: dueClear, dueSame: dueSame}));
  const draftEdit = await scenario('T-V493-OPEN', 'open', 'پیش‌نویس تازه v493', [], 'op');
  const openResolve = await scenario('T-V493-OPEN', 'resolved', 'راه‌حل نهایی v493', [], 'op');
  const supCloseEdit = await scenario('T-V493-RESOLVED', 'closed', 'راه‌حل اصلاح‌شده v493', ['دلیل بستن v493'], 'sup');
  check('V493-7 regression: open draft edit logs nothing; open->resolved logs only the resolve entry; sup resolved->closed with edited solution logs both', draftEdit.solution === 'پیش‌نویس تازه v493' && draftEdit.hist === '' && openResolve.status === 'resolved' && openResolve.hist.indexOf('حل شد • راه‌حل: راه‌حل نهایی v493') >= 0 && openResolve.hist.indexOf('راه‌حل از') < 0 && supCloseEdit.status === 'closed' && supCloseEdit.hist.indexOf('دلیل بستن v493') >= 0 && supCloseEdit.hist.indexOf('راه‌حل از «راه‌حل قبلی» به «راه‌حل اصلاح‌شده v493»') >= 0, JSON.stringify({draftEdit: draftEdit, openResolve: openResolve, supCloseEdit: supCloseEdit}));
  const resClear = await scenario('T-V493-RESOLVED', 'resolved', '', [], 'op');
  const closedResolved = await scenario('T-V493-CLOSED', 'resolved', 'راه‌حل قبلی', [], 'sup');
  const reopen = await scenario('T-V493-RESOLVED', 'open', 'راه‌حل قبلی', ['دلیل بازگشایی v493'], 'op');
  check('V493-8 regression v4.88/v4.90/v4.91: clearing resolved solution still refused; closed->resolved still refused; reopen with reason still works', resClear.status === 'resolved' && resClear.solution === 'راه‌حل قبلی' && closedResolved.status === 'closed' && reopen.status === 'open' && reopen.hist.indexOf('دلیل بازگشایی v493') >= 0, JSON.stringify({resClear: resClear, closedResolved: closedResolved, reopen: reopen}));
  check('V493-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
