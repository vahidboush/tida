// check-v496.js — v4.96 driver (marker v4.96-DETAIL-UNASSIGN-HISTORY):
// the detail-drawer save (tDetailSave) built the assignee-change history
// as old = ticketAssigneeName(prev) and new = (roster.find(na)||{}).name.
// Unassigning (na = '', the '— بدون مسئول —' option) logged
// 'مسئول از «X» به «undefined» تغییر کرد', and assigning an unassigned
// ticket logged the old side as '—' (ticketAssigneeName of '') instead
// of 'بدون مسئول'. Fix: both sides read 'بدون مسئول' when the assignee
// is empty, and an unknown roster name falls back to '—', never
// undefined. Mandatory reassign reason, routingLog and the
// v4.88/v4.90/v4.91/v4.93/v4.94 guards are untouched.
// Pre-fix: V496-0c/5/6/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.95 pre-bump, 4.96 post-bump).
// Writes v496-results.json + v496-console.log
// Usage: EXPECTED_VER=4.96 bash v2/driver/run-one.sh v496 check-v496.js profile-v496
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v496');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.95';
const LOG = OUT + '/v496-console.log';
const JSON_OUT = OUT + '/v496-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (second assignee)
const GHOST = 'ghost-v496'; // assignee id not in the roster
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
  { id: 'T-V496-ASSIGNED', title: 'ZZV496 تیکت تستی', status: 'open', min: 10, requester: RQ_A, assignee: OP1 },
  { id: 'T-V496-UNASSIGNED', title: 'ZZV496 تیکت تستی', status: 'open', min: 20, requester: RQ_A, assignee: '' },
  { id: 'T-V496-GHOST', title: 'ZZV496 تیکت تستی', status: 'open', min: 30, requester: RQ_A, assignee: GHOST },
];
// Local-only scenario: reset fixtures, open detail, set assignee select
// + reassign reason, click save, report resulting state.
const scenario = (id, startAssignee, targetAssignee, reason) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { var today = new Date().toISOString().slice(0, 10); t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v496', type: 'incident', categoryId: 'tc-v496', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = 'open'; t.archived = false; t.mergedInto = ''; t.origin = ''; t.categoryId = (ticketCats[0] || {}).id || 'tc-v496'; t.topicId = '';
    t.closedAt = ''; t.resolvedAt = ''; t.pendingSince = ''; t.slaPausedMs = 0;
    t.messages = []; t.history = []; t.routingLog = []; t.firstResponseAt = ''; t.title = d.title; t.priority = 'medium'; t.solution = 'پیش‌نویس راه‌حل';
    t.assigneeId = d.assignee; t.slaResolveDue = '';
  });
  var t0 = tickets.find(function(x){ return x.id === ${J(id)}; });
  t0.assigneeId = ${J(startAssignee)};
  window.__promptQueue = [];
  window.__promptCount = 0;
  openTicketDetail(${J(id)});
  admin.level = 'sup';
  document.getElementById('tDetailAssignee').value = ${J(targetAssignee)};
  document.getElementById('tDetailReassignReason').value = ${J(reason)};
  document.getElementById('tDetailSave').click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  var rl = t.routingLog || [];
  return JSON.stringify({ status: t.status, assigneeId: t.assigneeId || '', routing: rl.length,
    routingLast: rl.length ? { assigneeId: rl[rl.length - 1].assigneeId || '', how: rl[rl.length - 1].how || '' } : null,
    hist: (t.history || []).map(function(h){ return h.text || ''; }).join(' | ') });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V496-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.96-DETAIL-UNASSIGN-HISTORY';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m464: cnt('v4.64-REFER-ARCHIVED-SKIP'), m466: cnt('v4.66-CLOSE-ARCHIVED-SKIP'),
    m467: cnt('v4.67-RESOLVE-ARCHIVED-SKIP'), m469: cnt('v4.69-REOPEN-ARCHIVED-SKIP'),
    m475: cnt('v4.75-EDIT-ARCHIVED-SKIP'), m484: cnt('v4.84-BULKSEL-ARCHIVED-SKIP'),
    m485: cnt('v4.85-AITRIAGE-ARCHIVED-SKIP'), m487: cnt('v4.87-REFERBOX-ARCHIVED-SKIP'),
    m332: cnt('v3.32-TICKET-BULK-STATUS-REASON-SOLUTION'), m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'), m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'), m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'),
  };
  const exp = { m464: 1, m466: 1, m467: 1, m469: 1, m475: 1, m484: 1, m485: 1, m487: 1, m332: 2, m488: 1, m490: 1, m491: 1, m493: 1, m494: 1 };
  check('V496-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V496-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderTicketDetail()');
  const j = tpl.indexOf('function setTicketStatus(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V496-0c marker v4.96-DETAIL-UNASSIGN-HISTORY once in template, inside renderTicketDetail', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V496-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V496-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V496-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v496', type: 'incident', categoryId: 'tc-v496', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: '', origin: '' };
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
  check('V496-4 fixtures: 3 tickets today on the server (ASSIGNED OP1 / UNASSIGNED / GHOST, requester U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.assigneeId === d.assignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const unassign = await scenario('T-V496-ASSIGNED', OP1, '', 'دلیل بی‌مسئول‌کردن v496');
  check('V496-5 THE BUG: unassign with reason logs old name -> بدون مسئول (never undefined), assigneeId cleared, routingLog kept', unassign.assigneeId === '' && unassign.hist.indexOf('مسئول از «نیما عسگری» به «بدون مسئول» تغییر کرد — دلیل: دلیل بی‌مسئول‌کردن v496') >= 0 && unassign.hist.indexOf('undefined') < 0 && unassign.routing === 1 && unassign.routingLast.assigneeId === '' && unassign.routingLast.how.indexOf('دلیل بی‌مسئول‌کردن v496') >= 0, JSON.stringify(unassign));
  const assign = await scenario('T-V496-UNASSIGNED', '', OP1, 'دلیل ارجاع v496');
  check('V496-6 THE BUG: assign from unassigned logs بدون مسئول -> new name (old side is not —), routingLog kept', assign.assigneeId === OP1 && assign.hist.indexOf('مسئول از «بدون مسئول» به «نیما عسگری» تغییر کرد — دلیل: دلیل ارجاع v496') >= 0 && assign.hist.indexOf('undefined') < 0 && assign.routing === 1 && assign.routingLast.assigneeId === OP1, JSON.stringify(assign));
  const swap = await scenario('T-V496-ASSIGNED', OP1, OP2, 'دلیل جابه‌جایی v496');
  const swapBack = await scenario('T-V496-ASSIGNED', OP2, OP1, 'دلیل برگشت v496');
  const unchanged = await scenario('T-V496-ASSIGNED', OP1, OP1, 'دلیل بی‌اثر v496');
  const stillUnassigned = await scenario('T-V496-UNASSIGNED', '', '', '');
  check('V496-7 regression: person->person both ways logs both names; unchanged assignee (assigned or unassigned) makes no assignee history/routingLog', swap.assigneeId === OP2 && swap.hist.indexOf('مسئول از «نیما عسگری» به «بهروز کریمی» تغییر کرد') >= 0 && swapBack.assigneeId === OP1 && swapBack.hist.indexOf('مسئول از «بهروز کریمی» به «نیما عسگری» تغییر کرد') >= 0 && unchanged.assigneeId === OP1 && unchanged.hist.indexOf('مسئول از') < 0 && unchanged.routing === 0 && stillUnassigned.assigneeId === '' && stillUnassigned.hist.indexOf('مسئول از') < 0 && stillUnassigned.routing === 0, JSON.stringify({swap: swap, swapBack: swapBack, unchanged: unchanged, stillUnassigned: stillUnassigned}));
  const unassignNoReason = await scenario('T-V496-ASSIGNED', OP1, '', '');
  const assignNoReason = await scenario('T-V496-UNASSIGNED', '', OP1, '   ');
  const ghost = await scenario('T-V496-GHOST', GHOST, '', 'دلیل پاک‌سازی v496');
  check('V496-8 guards: unassign/assign without a reason refused untouched; unknown old assignee logs — -> بدون مسئول, never undefined', unassignNoReason.assigneeId === OP1 && unassignNoReason.hist === '' && unassignNoReason.routing === 0 && assignNoReason.assigneeId === '' && assignNoReason.hist === '' && assignNoReason.routing === 0 && ghost.assigneeId === '' && ghost.hist.indexOf('مسئول از «—» به «بدون مسئول» تغییر کرد — دلیل: دلیل پاک‌سازی v496') >= 0 && ghost.hist.indexOf('undefined') < 0 && ghost.routing === 1, JSON.stringify({unassignNoReason: unassignNoReason, assignNoReason: assignNoReason, ghost: ghost}));
  check('V496-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
