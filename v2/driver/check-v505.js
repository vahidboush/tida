// check-v505.js — v5.05 driver (marker v5.05-TAKE-CHANGE-LOG):
// taking a ticket (ticketTakeByMe + ticketBulkTakeByMe) recorded
// ticketHist + routingLog but NO logChange — every sibling ticket
// action records the change log (create, resolve, close, reopen,
// bulk close/reopen/resolve, detail save, archive, merge, escalate),
// so the global change log silently missed who took a ticket.
// Fix: both take paths logChange like their siblings.
// Pre-fix: V505-0c/5/6 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.04 pre-bump, 5.05 post-bump).
// Writes v505-results.json + v505-console.log
// Usage: EXPECTED_VER=5.05 bash v2/driver/run-one.sh v505 check-v505.js profile-v505
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v505');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.04';
const LOG = OUT + '/v505-console.log';
const JSON_OUT = OUT + '/v505-results.json';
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
    return JSON.stringify({found:true, status:d.status||'', archived:!!d.archived, assigneeId:d.assigneeId||'', requesterId:d.requesterId||''});
  })()`);
}
const FIX = [
  { id: 'T-V505-NEW', title: 'ZZV505 تیکت تستی', min: 10, assignee: '', requester: RQ_A, status: 'new' },
  { id: 'T-V505-OPEN', title: 'ZZV505 تیکت تستی', min: 20, assignee: '', requester: RQ_A, status: 'open' },
  { id: 'T-V505-ARCH', title: 'ZZV505 تیکت تستی', min: 30, assignee: '', requester: RQ_A, status: 'open', archived: true },
];
// Local-only scenario: reset fixtures, run a take action, report state.
const scenario = (action, opts) => evj(`(function(){
  var defs = ${J(FIX)};
  var opts = ${J(opts || {})};
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  defs.forEach(function(d){
    var today = new Date().toISOString().slice(0, 10);
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v505', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = !!d.archived; t.mergedInto = '';
    if (d.archived) t.archivedAt = today + 'T04:00:00.000Z'; else delete t.archivedAt;
    t.origin = ''; t.messages = []; t.history = []; t.routingLog = []; t.title = d.title; t.priority = 'medium';
    t.assigneeId = d.assignee; t.requesterId = d.requester; t.slaResolveDue = '';
    t.closedAt = ''; t.resolvedAt = ''; t.firstResponseAt = ''; t.pendingSince = ''; t.slaPausedMs = 0; t.solution = '';
  });
  var byId = function(id){ return tickets.find(function(x){ return x.id === id; }); };
  var result = null;
  if (${J(action)} === 'single') result = ticketTakeByMe(byId(opts.id));
  else if (${J(action)} === 'bulk') { ticketBulkSel = new Set(opts.ids); result = ticketBulkTakeByMe(); }
  else if (${J(action)} === 'singleAssigned') { byId(opts.id).assigneeId = ${J(OP1)}; result = ticketTakeByMe(byId(opts.id)); }
  else if (${J(action)} === 'singleResolved') { byId(opts.id).status = 'resolved'; result = ticketTakeByMe(byId(opts.id)); }
  var out = { result: result, log: changeLog.map(function(c){ return c.kind + ':' + c.target + ':' + c.summary; }).join(' | '), logCount: changeLog.length, tickets: {} };
  defs.forEach(function(d){ var t = byId(d.id); out.tickets[d.id] = { status: t.status, assigneeId: t.assigneeId || '', archived: !!t.archived,
    hist: (t.history || []).map(function(h){ return h.text; }).join(' | '), routing: (t.routingLog || []).length }; });
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V505-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.05-TAKE-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'),
    m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'), m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'),
    m497: cnt('v4.97-DETAIL-ORPHAN-SELECT'), m499: cnt('v4.99-FOLLOWUP-ATTACHMENTS'), m500: cnt('v5.00-INTERNAL-NOTE'), m502: cnt('v5.02-ARCHIVE-HISTORY'), m503: cnt('v5.03-REOPEN-CHANGE-LOG'),
  };
  const exp = { m488: 1, m490: 1, m491: 1, m493: 1, m494: 1, m496: 1, m497: 1, m499: 1, m500: 1, m502: 1, m503: 1 };
  check('V505-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V505-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function ticketTakeByMe(');
  const j = tpl.indexOf('function ticketBulkClose(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V505-0c marker v5.05-TAKE-CHANGE-LOG once in template, inside take paths', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V505-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V505-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V505-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v505', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: '', origin: '' };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!d.archived; t.mergedInto = ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || '', today: (t.createdAt || '').slice(0,10) === new Date().toISOString().slice(0,10)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V505-4 fixtures: 3 unassigned tickets today on the server (NEW/OPEN visible, ARCH archived, U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.archived === !!d.archived && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.assigneeId === d.assignee && sv.requesterId === d.requester;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const op = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === ${J(OP1)});
    if (!e) return JSON.stringify(null);
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, roleId: admin.roleId, level: admin.level, accountId: admin.accountId || '' });
  })()`);
  note('unlock OP1: ' + JSON.stringify(op));
  // THE BUG (single): taking a ticket records the change log.
  const single = await scenario('single', { id: 'T-V505-NEW' });
  const sNew = single.tickets['T-V505-NEW'];
  check('V505-5 THE BUG: single take new->open, assignee OP1, history + routing + change log', single.result === true && sNew.status === 'open' && sNew.assigneeId === OP1 && sNew.hist.indexOf('تیکت را برداشت') >= 0 && sNew.routing === 1 && single.logCount === 1 && single.log.indexOf('ticket:') >= 0 && single.log.indexOf('T-V505-NEW') >= 0 && single.log.indexOf('برداشته شد') >= 0, JSON.stringify(single));
  // THE BUG (bulk): bulk take records one change-log entry per ticket.
  const bulk = await scenario('bulk', { ids: ['T-V505-NEW', 'T-V505-OPEN', 'T-V505-ARCH'] });
  const bNew = bulk.tickets['T-V505-NEW'], bOpen = bulk.tickets['T-V505-OPEN'], bArch = bulk.tickets['T-V505-ARCH'];
  check('V505-6 THE BUG: bulk take takes NEW+OPEN (2), skips ARCH, 2 change-log entries (دسته‌جمعی)', bulk.result === 2 && bNew.status === 'open' && bNew.assigneeId === OP1 && bOpen.assigneeId === OP1 && bArch.assigneeId === '' && bArch.archived === true && bArch.hist === '' && bulk.logCount === 2 && (bulk.log.match(/دسته‌جمعی/g) || []).length === 2, JSON.stringify(bulk));
  // Regression: archived / already-assigned single take refuses, no log.
  const arch = await scenario('single', { id: 'T-V505-ARCH' });
  const assigned = await scenario('singleAssigned', { id: 'T-V505-OPEN' });
  check('V505-7 regression: archived/assigned take refuses, unassigned/unchanged, no history/log', arch.result === false && arch.tickets['T-V505-ARCH'].assigneeId === '' && arch.tickets['T-V505-ARCH'].hist === '' && arch.logCount === 0 && assigned.result === false && assigned.tickets['T-V505-OPEN'].hist === '' && assigned.logCount === 0, 'arch=' + JSON.stringify(arch) + ' assigned=' + JSON.stringify(assigned));
  // Regression: resolved single take refuses, no log.
  const resolved = await scenario('singleResolved', { id: 'T-V505-OPEN' });
  check('V505-8 regression: resolved take refuses, stays resolved unassigned, no history/log', resolved.result === false && resolved.tickets['T-V505-OPEN'].status === 'resolved' && resolved.tickets['T-V505-OPEN'].assigneeId === '' && resolved.tickets['T-V505-OPEN'].hist === '' && resolved.logCount === 0, JSON.stringify(resolved));
  check('V505-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
