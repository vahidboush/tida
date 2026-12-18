// check-v502.js — v5.02 driver (marker v5.02-ARCHIVE-HISTORY):
// archiving / unarchiving a ticket (tDetailArchive / tDetailUnarchive
// in renderTicketDetail) flipped t.archived (+archivedAt) with NO
// ticketHist entry and NO logChange — every sibling ticket action
// (create, take, resolve, close, reopen, escalate, merge, detail save)
// records history, but the action that hides the ticket from every
// surface (the whole archived-skip series) left no trace of who hid
// it or when, and unarchiving was equally silent. Fix: both handlers
// ticketHist + logChange like their siblings.
// Pre-fix: V502-0c/5/6 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.01 pre-bump, 5.02 post-bump).
// Writes v502-results.json + v502-console.log
// Usage: EXPECTED_VER=5.02 bash v2/driver/run-one.sh v502 check-v502.js profile-v502

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v502');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.01';
const LOG = OUT + '/v502-console.log';
const JSON_OUT = OUT + '/v502-results.json';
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
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'', requesterId:d.requesterId||''});
  })()`);
}
const FIX = [
  { id: 'T-V502-OPEN', title: 'ZZV502 تیکت تستی', min: 10, assignee: OP1, requester: RQ_A, status: 'open' },
  { id: 'T-V502-CLOSED', title: 'ZZV502 تیکت تستی', min: 20, assignee: OP1, requester: RQ_A, status: 'closed' },
  { id: 'T-V502-MERGED', title: 'ZZV502 تیکت تستی', min: 30, assignee: OP1, requester: RQ_A, status: 'closed' },
];
// Local-only scenario: reset fixtures, open detail, click archive or
// unarchive, report ticket + history + changeLog state.
const scenario = (id, btnId, preArchived) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  defs.forEach(function(d){
    var today = new Date().toISOString().slice(0, 10);
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v502', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = false; delete t.archivedAt;
    t.mergedInto = d.id === 'T-V502-MERGED' ? 'T-V502-OPEN' : '';
    t.origin = ''; t.messages = []; t.history = []; t.routingLog = []; t.title = d.title; t.priority = 'medium';
    t.assigneeId = d.assignee; t.requesterId = d.requester; t.slaResolveDue = '';
    t.closedAt = d.status === 'closed' ? today + 'T03:00:00.000Z' : '';
    t.resolvedAt = ''; t.firstResponseAt = ''; t.pendingSince = ''; t.slaPausedMs = 0; t.solution = '';
  });
  var t0 = tickets.find(function(x){ return x.id === ${J(id)}; });
  if (${J(preArchived)}) { t0.archived = true; t0.archivedAt = new Date().toISOString(); }
  openTicketDetail(${J(id)});
  admin.level = 'sup';
  var btn = document.getElementById(${J(btnId)});
  var btnShown = !!btn;
  if (btn) btn.click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  return JSON.stringify({ btnShown: btnShown, archived: !!t.archived, archivedAt: t.archivedAt || '', status: t.status, assigneeId: t.assigneeId || '', mergedInto: t.mergedInto || '',
    hist: (t.history || []).map(function(h){ return h.text; }).join(' | '), histActor: ((t.history || [])[0] || {}).actor || '',
    log: changeLog.map(function(c){ return c.kind + ':' + c.summary; }).join(' | '),
    unarchBtnShown: !!document.getElementById('tDetailUnarchive'), archBtnShown: !!document.getElementById('tDetailArchive') });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V502-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.02-ARCHIVE-HISTORY';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'),
    m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'), m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'),
    m497: cnt('v4.97-DETAIL-ORPHAN-SELECT'), m499: cnt('v4.99-FOLLOWUP-ATTACHMENTS'), m500: cnt('v5.00-INTERNAL-NOTE'),
  };
  const exp = { m488: 1, m490: 1, m491: 1, m493: 1, m494: 1, m496: 1, m497: 1, m499: 1, m500: 1 };
  check('V502-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V502-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderTicketDetail()');
  const j = tpl.indexOf('function setTicketStatus(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V502-0c marker v5.02-ARCHIVE-HISTORY once in template, inside renderTicketDetail', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V502-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V502-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V502-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v502', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: '', origin: '' };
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
  check('V502-4 fixtures: 3 tickets today on the server (OPEN/CLOSED/MERGED, OP1+U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.assigneeId === d.assignee && sv.requesterId === d.requester;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  // THE BUG 1: archive records history + change log.
  const arch = await scenario('T-V502-OPEN', 'tDetailArchive', false);
  check('V502-5 THE BUG: archiving records ticket history (actor) + change log', arch.btnShown === true && arch.archived === true && arch.archivedAt !== '' && arch.hist.indexOf('بایگانی شد') >= 0 && arch.histActor !== '' && arch.log.indexOf('ticket:') >= 0 && arch.log.indexOf('بایگانی شد') >= 0, JSON.stringify(arch));
  // THE BUG 2: unarchive records history + change log.
  const unarch = await scenario('T-V502-OPEN', 'tDetailUnarchive', true);
  check('V502-6 THE BUG: unarchiving records ticket history + change log, archivedAt cleared', unarch.btnShown === true && unarch.archived === false && unarch.archivedAt === '' && unarch.hist.indexOf('از بایگانی بیرون آمد') >= 0 && unarch.log.indexOf('از بایگانی بیرون آمد') >= 0, JSON.stringify(unarch));
  // Regression: archive/unarchive keep status + assignee; button flips.
  const archClosed = await scenario('T-V502-CLOSED', 'tDetailArchive', false);
  const unarchClosed = await scenario('T-V502-CLOSED', 'tDetailUnarchive', true);
  check('V502-7 regression: archive/unarchive keep status+assignee, drawer button flips', archClosed.archived === true && archClosed.status === 'closed' && archClosed.assigneeId === OP1 && archClosed.unarchBtnShown === true && archClosed.archBtnShown === false && unarchClosed.archived === false && unarchClosed.status === 'closed' && unarchClosed.assigneeId === OP1 && unarchClosed.archBtnShown === true && unarchClosed.unarchBtnShown === false, 'arch=' + JSON.stringify(archClosed) + ' unarch=' + JSON.stringify(unarchClosed));
  // Regression: merged ticket still cannot be archived (v4.78 guard).
  const merged = await scenario('T-V502-MERGED', 'tDetailArchive', false);
  check('V502-8 regression: merged ticket shows no archive button and stays unarchived', merged.btnShown === false && merged.archived === false && merged.mergedInto === 'T-V502-OPEN' && merged.hist === '' && merged.log === '', JSON.stringify(merged));
  check('V502-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
