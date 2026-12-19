// check-v506.js — v5.06 driver (marker v5.06-FOLLOWUP-CHANGE-LOG):
// replying publicly to a closed ticket opens a follow-up ticket
// (sendTicketMessage) with ticketHist + pushNotif but NO logChange —
// every other ticket-creation path records the change log (manual
// create, auto-ticket from server monitoring), so the global change
// log silently missed follow-up tickets and their parent.
// Fix: the follow-up branch logChange('add','ticket',...) like siblings.
// Pre-fix: V506-0c/5/6 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.05 pre-bump, 5.06 post-bump).
// Writes v506-results.json + v506-console.log
// Usage: EXPECTED_VER=5.06 bash v2/driver/run-one.sh v506 check-v506.js profile-v506
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v506');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.05';
const LOG = OUT + '/v506-console.log';
const JSON_OUT = OUT + '/v506-results.json';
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
  { id: 'T-V506-CLOSED', title: 'ZZV506 تیکت تستی', min: 10, assignee: OP1, requester: RQ_A, status: 'closed' },
  { id: 'T-V506-OPEN', title: 'ZZV506 تیکت تستی', min: 20, assignee: OP1, requester: RQ_A, status: 'open' },
  { id: 'T-V506-ARCH', title: 'ZZV506 تیکت تستی', min: 30, assignee: OP1, requester: RQ_A, status: 'closed', archived: true },
];
// Local-only scenario: reset fixtures, open detail, reply, report state.
const scenario = (id, kind, text) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  tickets = tickets.filter(function(x){ return defs.some(function(d){ return x.id === d.id; }) || !(x.followUpOf || '').startsWith('T-V506-'); });
  defs.forEach(function(d){
    var today = new Date().toISOString().slice(0, 10);
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v506', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = !!d.archived; t.mergedInto = '';
    if (d.archived) t.archivedAt = today + 'T04:00:00.000Z'; else delete t.archivedAt;
    t.origin = ''; t.messages = []; t.history = []; t.routingLog = []; t.title = d.title; t.priority = 'medium';
    t.assigneeId = d.assignee; t.requesterId = d.requester; t.slaResolveDue = '';
    t.closedAt = d.status === 'closed' ? new Date().toISOString() : ''; t.resolvedAt = ''; t.firstResponseAt = ''; t.pendingSince = ''; t.slaPausedMs = 0; t.solution = '';
  });
  openTicketDetail(${J(id)});
  admin.level = 'sup';
  document.getElementById('tMsgKind').value = ${J(kind)};
  document.getElementById('tMsgText').value = ${J(text)};
  ticketMsgImages = [];
  document.getElementById('tMsgSendBtn').click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  var f = tickets.find(function(x){ return x.followUpOf === ${J(id)}; });
  return JSON.stringify({ status: t.status, ownMsgs: (t.messages || []).length,
    follow: f ? { code: f.code || '', title: f.title, status: f.status, assigneeId: f.assigneeId || '', requesterId: f.requesterId || '', hist: (f.history || []).map(function(h){ return h.text; }).join(' | ') } : null,
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '), logCount: changeLog.length });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V506-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.06-FOLLOWUP-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'),
    m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'), m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'),
    m497: cnt('v4.97-DETAIL-ORPHAN-SELECT'), m499: cnt('v4.99-FOLLOWUP-ATTACHMENTS'), m500: cnt('v5.00-INTERNAL-NOTE'), m502: cnt('v5.02-ARCHIVE-HISTORY'), m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
  };
  const exp = { m488: 1, m490: 1, m491: 1, m493: 1, m494: 1, m496: 1, m497: 1, m499: 1, m500: 1, m502: 1, m503: 1, m505: 1 };
  check('V506-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V506-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function sendTicketMessage(');
  const j = tpl.indexOf('function ticketExportRows(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V506-0c marker v5.06-FOLLOWUP-CHANGE-LOG once in template, inside sendTicketMessage', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V506-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V506-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V506-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v506', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: d.status === 'closed' ? created : '', origin: '' };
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
  check('V506-4 fixtures: 3 tickets today on the server (CLOSED/OPEN visible, ARCH archived closed, OP1+U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.archived === !!d.archived && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.assigneeId === d.assignee && sv.requesterId === d.requester;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  // THE BUG: public reply to closed ticket -> follow-up + change log.
  const closed = await scenario('T-V506-CLOSED', 'public', 'ZZV506 پاسخ پیگیری');
  check('V506-5 THE BUG: closed public reply opens follow-up (open, OP1) and records add/ticket change log naming follow-up + parent', !!closed.follow && closed.follow.status === 'open' && closed.follow.assigneeId === OP1 && closed.follow.requesterId === RQ_A && closed.follow.hist.indexOf('پیگیری') >= 0 && closed.status === 'closed' && closed.ownMsgs === 0 && closed.logCount === 1 && closed.log.indexOf('add:ticket:') >= 0 && closed.log.indexOf(closed.follow.code) >= 0 && closed.log.indexOf('T-V506-CLOSED') >= 0 && closed.log.indexOf('پیگیری') >= 0, JSON.stringify(closed));
  // THE BUG again (second follow-up also logs; no one-off).
  const closed2 = await scenario('T-V506-CLOSED', 'public', 'ZZV506 پاسخ دوم');
  check('V506-6 THE BUG: second closed public reply also opens follow-up with its own change-log entry', !!closed2.follow && closed2.follow.status === 'open' && closed2.logCount === 1 && closed2.log.indexOf('add:ticket:') >= 0 && closed2.log.indexOf('پیگیری') >= 0, JSON.stringify(closed2));
  // Regression: internal note on closed ticket: no follow-up, no log.
  const internal = await scenario('T-V506-CLOSED', 'internal', 'ZZV506 یادداشت داخلی');
  check('V506-7 regression: internal note on closed ticket stays on it, no follow-up, no change log', !internal.follow && internal.status === 'closed' && internal.ownMsgs === 1 && internal.logCount === 0, JSON.stringify(internal));
  // Regression: open public reply + archived closed reply.
  const open = await scenario('T-V506-OPEN', 'public', 'ZZV506 پاسخ عادی');
  const arch = await scenario('T-V506-ARCH', 'public', 'ZZV506 پاسخ بایگانی');
  check('V506-8 regression: open reply stays on ticket (no follow-up/log); archived closed refuses (no follow-up/log/message)', !open.follow && open.status === 'open' && open.ownMsgs === 1 && open.logCount === 0 && !arch.follow && arch.ownMsgs === 0 && arch.logCount === 0, 'open=' + JSON.stringify(open) + ' arch=' + JSON.stringify(arch));
  check('V506-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
