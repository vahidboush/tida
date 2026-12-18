// check-v497.js — v4.97 driver (marker v4.97-DETAIL-ORPHAN-SELECT):
// the detail-drawer selects (assignee/category/topic/requester) only
// listed current roster/category/topic/user entries. When a ticket's
// stored value was no longer among the options (assignee removed from
// the roster or a role-guest, deleted category/topic, removed
// requester, or an empty category/requester), the <select> fell back
// to its first option, so an otherwise-unchanged save silently
// rewrote the field (first category / first user / topic cleared,
// each with a history entry) or, for the assignee, demanded a
// reassign reason and unassigned the ticket. Fix: renderTicketDetail
// and fillDetailTopics add a selected option carrying the current
// orphan value, so an unchanged save preserves it and only an
// explicit change rewrites it. Guards v4.88/v4.90/v4.91/v4.93/v4.96
// untouched.
// Pre-fix: V497-0c/5/6 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.96 pre-bump, 4.97 post-bump).
// Writes v497-results.json + v497-console.log
// Usage: EXPECTED_VER=4.97 bash v2/driver/run-one.sh v497 check-v497.js profile-v497
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v497');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.96';
const LOG = OUT + '/v497-console.log';
const JSON_OUT = OUT + '/v497-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const GHOST = 'ghost-v497'; // assignee id not in the roster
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
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'', categoryId:d.categoryId||'', requesterId:d.requesterId||''});
  })()`);
}
const FIX = [
  { id: 'T-V497-ORPHAN', title: 'ZZV497 تیکت تستی', min: 10, assignee: GHOST, category: 'tc-ghost-v497', topic: 'topic-ghost-v497', requester: 'U-GHOST-V497' },
  { id: 'T-V497-NORMAL', title: 'ZZV497 تیکت تستی', min: 20, assignee: OP1, category: '', topic: '', requester: RQ_A },
];
// Local-only scenario: reset fixtures (NORMAL gets the first real
// category), apply the given stored fields, open detail, optionally
// set select values, retitle, click save, report resulting state.
const scenario = (id, stored, sets, newTitle) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  defs.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { var today = new Date().toISOString().slice(0, 10); t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v497', type: 'incident', categoryId: d.category, serverId: '', topicId: d.topic, priority: 'medium', status: 'open', requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = 'open'; t.archived = false; t.mergedInto = ''; t.origin = '';
    t.categoryId = d.category || (ticketCats[0] || {}).id || ''; t.topicId = d.topic;
    t.closedAt = ''; t.resolvedAt = ''; t.pendingSince = ''; t.slaPausedMs = 0;
    t.messages = []; t.history = []; t.routingLog = []; t.firstResponseAt = ''; t.title = d.title; t.priority = 'medium'; t.solution = 'پیش‌نویس راه‌حل';
    t.assigneeId = d.assignee; t.requesterId = d.requester; t.slaResolveDue = '';
  });
  var t0 = tickets.find(function(x){ return x.id === ${J(id)}; });
  var stored = ${J(stored)};
  Object.keys(stored).forEach(function(k){ t0[k] = stored[k]; });
  window.__promptQueue = [];
  window.__promptCount = 0;
  openTicketDetail(${J(id)});
  admin.level = 'sup';
  var selBefore = {
    assignee: document.getElementById('tDetailAssignee').value,
    cat: document.getElementById('tDetailCat').value,
    topic: document.getElementById('tDetailTopic').value,
    rq: document.getElementById('tDetailRequester').value
  };
  var sets = ${J(sets)};
  Object.keys(sets).forEach(function(k){ document.getElementById(k).value = sets[k]; });
  if (${J(newTitle)}) document.getElementById('tDetailTitle').value = ${J(newTitle)};
  document.getElementById('tDetailSave').click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  return JSON.stringify({ title: t.title, assigneeId: t.assigneeId || '', categoryId: t.categoryId || '',
    topicId: t.topicId || '', requesterId: t.requesterId || '', routing: (t.routingLog || []).length,
    firstCat: (ticketCats[0] || {}).id || '', firstUser: (users[0] || {}).id || '', selBefore: selBefore,
    hist: (t.history || []).map(function(h){ return h.text || ''; }).join(' | ') });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V497-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.97-DETAIL-ORPHAN-SELECT';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'),
    m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'), m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'),
  };
  const exp = { m488: 1, m490: 1, m491: 1, m493: 1, m494: 1, m496: 1 };
  check('V497-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V497-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function fillDetailTopics(');
  const j = tpl.indexOf('function setTicketStatus(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V497-0c marker v4.97-DETAIL-ORPHAN-SELECT once in template, inside detail render', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V497-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V497-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V497-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v497', type: 'incident', categoryId: d.category || (ticketCats[0] || {}).id || '', serverId: '', topicId: d.topic, priority: 'medium', status: 'open', requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: '', origin: '' };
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
  check('V497-4 fixtures: 2 tickets today on the server (ORPHAN ghost fields / NORMAL OP1+U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === 'open' && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === 'open' && sv.assigneeId === d.assignee && sv.requesterId === d.requester;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  // THE BUG 1: orphan assignee — a title-only save must go through
  // without a reassign reason and keep the ghost assignee.
  const orphanAssignee = await scenario('T-V497-ORPHAN', {}, {}, 'ZZV497 عنوان تازه');
  check('V497-5 THE BUG: title-only save on orphan-assignee ticket succeeds, assignee preserved, no assignee history/routing', orphanAssignee.title === 'ZZV497 عنوان تازه' && orphanAssignee.assigneeId === GHOST && orphanAssignee.selBefore.assignee === GHOST && orphanAssignee.hist.indexOf('مسئول از') < 0 && orphanAssignee.routing === 0, JSON.stringify(orphanAssignee));
  // THE BUG 2: orphan category/topic/requester — unchanged save
  // must not rewrite them to the first option / clear the topic.
  check('V497-6 THE BUG: unchanged save preserves orphan category, topic and requester (no silent first-option rewrite)', orphanAssignee.categoryId === 'tc-ghost-v497' && orphanAssignee.topicId === 'topic-ghost-v497' && orphanAssignee.requesterId === 'U-GHOST-V497' && orphanAssignee.selBefore.cat === 'tc-ghost-v497' && orphanAssignee.selBefore.topic === 'topic-ghost-v497' && orphanAssignee.selBefore.rq === 'U-GHOST-V497' && orphanAssignee.hist.indexOf('دسته از') < 0 && orphanAssignee.hist.indexOf('موضوع به') < 0 && orphanAssignee.hist.indexOf('درخواست‌کننده از') < 0, JSON.stringify(orphanAssignee));
  // Explicit change away from orphan values still works.
  const realCat = orphanAssignee.firstCat;
  const explicit = await scenario('T-V497-ORPHAN', {}, { tDetailAssignee: OP1, tDetailReassignReason: 'دلیل ارجاع v497', tDetailCat: realCat, tDetailRequester: RQ_A }, '');
  check('V497-7 explicit change from orphan assignee/category/requester applies with history', explicit.assigneeId === OP1 && explicit.categoryId === realCat && explicit.requesterId === RQ_A && explicit.hist.indexOf('مسئول از «—» به «نیما عسگری» تغییر کرد') >= 0 && explicit.hist.indexOf('دسته از') >= 0 && explicit.hist.indexOf('درخواست‌کننده از') >= 0 && explicit.routing === 1, JSON.stringify(explicit));
  // Regression: normal ticket unchanged save + normal explicit change.
  const normalUnchanged = await scenario('T-V497-NORMAL', {}, {}, 'ZZV497 عنوان عادی');
  const normalChange = await scenario('T-V497-NORMAL', {}, { tDetailAssignee: '', tDetailReassignReason: 'دلیل بی‌مسئول v497' }, '');
  check('V497-8 regression: normal unchanged save keeps assignee/category/requester; explicit unassign still logs بدون مسئول', normalUnchanged.title === 'ZZV497 عنوان عادی' && normalUnchanged.assigneeId === OP1 && normalUnchanged.categoryId === normalUnchanged.firstCat && normalUnchanged.requesterId === RQ_A && normalUnchanged.hist.indexOf('مسئول از') < 0 && normalChange.assigneeId === '' && normalChange.hist.indexOf('مسئول از «نیما عسگری» به «بدون مسئول» تغییر کرد') >= 0, JSON.stringify({normalUnchanged: normalUnchanged, normalChange: normalChange}));
  check('V497-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
