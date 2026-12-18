// check-v500.js — v5.00 driver (marker v5.00-INTERNAL-NOTE):
// an internal note (یادداشت داخلی, operators only) in sendTicketMessage
// had every side effect of a public reply: it stamped firstResponseAt
// (stopping the first-response SLA clock and hiding the breach from
// ticketSlaState / the sweep / avg-first), reopened a resolved ticket
// (clearing resolvedAt), flipped new -> open, spawned a follow-up
// ticket when posted on a closed ticket, and quoted the note text in
// the «پاسخ تازه» notification. Fix: only a public reply stamps
// firstResponseAt / reopens resolved / flips new -> open / spawns the
// closed-ticket follow-up; an internal note only records the message
// (+ history) on the ticket itself, whatever its status, and its
// notification does not quote the note.
// Pre-fix: V500-0c/5/6/7 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.99 pre-bump, 5.00 post-bump).
// Writes v500-results.json + v500-console.log
// Usage: EXPECTED_VER=5.00 bash v2/driver/run-one.sh v500 check-v500.js profile-v500
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v500');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.99';
const LOG = OUT + '/v500-console.log';
const JSON_OUT = OUT + '/v500-results.json';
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
  { id: 'T-V500-OPEN', title: 'ZZV500 تیکت تستی', min: 10, assignee: OP1, requester: RQ_A, status: 'open' },
  { id: 'T-V500-NEW', title: 'ZZV500 تیکت تستی', min: 20, assignee: OP1, requester: RQ_A, status: 'new' },
  { id: 'T-V500-RESOLVED', title: 'ZZV500 تیکت تستی', min: 30, assignee: OP1, requester: RQ_A, status: 'resolved' },
  { id: 'T-V500-CLOSED', title: 'ZZV500 تیکت تستی', min: 40, assignee: OP1, requester: RQ_A, status: 'closed' },
];
// Local-only scenario: reset fixtures, open detail, set kind/text/image
// queue, click send, report ticket + follow-up + queue + notif state.
const scenario = (id, kind, text, withImage) => evj(`(function(){
  var defs = ${J(FIX)};
  store.save = function(){ return Promise.resolve(); };
  tickets = tickets.filter(function(x){ return defs.some(function(d){ return x.id === d.id; }) || !(x.followUpOf || '').startsWith('T-V500-'); });
  notifs = [];
  defs.forEach(function(d){
    var today = new Date().toISOString().slice(0, 10);
    var t = tickets.find(function(x){ return x.id === d.id; });
    if (!t) { t = normalizeTicket({ id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v500', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', updatedAt: today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z', messages: [], history: [] }); tickets.push(t); }
    t.status = d.status; t.archived = false; t.mergedInto = ''; t.origin = '';
    t.firstResponseAt = (d.status === 'resolved' || d.status === 'closed') ? today + 'T01:00:00.000Z' : '';
    t.resolvedAt = (d.status === 'resolved' || d.status === 'closed') ? today + 'T02:00:00.000Z' : '';
    t.closedAt = d.status === 'closed' ? today + 'T03:00:00.000Z' : '';
    t.pendingSince = ''; t.slaPausedMs = 0;
    t.messages = []; t.history = []; t.routingLog = []; t.title = d.title; t.priority = 'medium';
    t.solution = (d.status === 'resolved' || d.status === 'closed') ? 'راه‌حل قبلی' : '';
    t.assigneeId = d.assignee; t.requesterId = d.requester; t.slaResolveDue = '';
  });
  openTicketDetail(${J(id)});
  admin.level = 'sup';
  document.getElementById('tMsgKind').value = ${J(kind)};
  document.getElementById('tMsgText').value = ${J(text)};
  ticketMsgImages = ${J(withImage)} ? [{ name: 'v500.png', data: 'data:image/png;base64,iVBORw0KGgo=' }] : [];
  document.getElementById('tMsgImgHint').textContent = ticketMsgImages.length ? '۱ عکس پیوست شد.' : '';
  document.getElementById('tMsgSendBtn').click();
  var t = tickets.find(function(x){ return x.id === ${J(id)}; });
  var f = tickets.find(function(x){ return x.followUpOf === ${J(id)}; });
  var m = (t.messages || [])[0];
  return JSON.stringify({ status: t.status, firstResponseAt: t.firstResponseAt || '', resolvedAt: t.resolvedAt || '', closedAt: t.closedAt || '',
    msgs: (t.messages || []).length, msgKind: m ? m.kind : '', msgText: m ? m.text : '', msgAtt: m ? (m.attachments || []).length : 0,
    hist: (t.history || []).map(function(h){ return h.text; }).join(' | '),
    follow: f ? { status: f.status, msgs: (f.messages || []).length, msgAtt: ((f.messages || [])[0] && (f.messages[0].attachments || []).length) || 0 } : null,
    notifs: notifs.map(function(n){ return n.text; }).join(' | '),
    queue: ticketMsgImages.length, hint: document.getElementById('tMsgImgHint').textContent, textLeft: document.getElementById('tMsgText').value });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V500-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.00-INTERNAL-NOTE';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m490: cnt('v4.90-DETAIL-SUP-GUARD'),
    m491: cnt('v4.91-DETAIL-SOLUTION-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m494: cnt('v4.94-REOPEN-STALE-TIMESTAMPS'), m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'),
    m497: cnt('v4.97-DETAIL-ORPHAN-SELECT'), m499: cnt('v4.99-FOLLOWUP-ATTACHMENTS'),
  };
  const exp = { m488: 1, m490: 1, m491: 1, m493: 1, m494: 1, m496: 1, m497: 1, m499: 1 };
  check('V500-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V500-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function sendTicketMessage(');
  const j = tpl.indexOf('function ticketExportRows(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V500-0c marker v5.00-INTERNAL-NOTE once in template, inside sendTicketMessage', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V500-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V500-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V500-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var today = new Date().toISOString().slice(0, 10);
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = today + 'T00:' + String(d.min).padStart(2, '0') + ':00.000Z';
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v500', type: 'incident', categoryId: (ticketCats[0] || {}).id || '', serverId: '', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: '', resolvedAt: '', closedAt: '', origin: '' };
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
  check('V500-4 fixtures: 4 tickets today on the server (OPEN/NEW/RESOLVED/CLOSED, OP1+U-P024)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.today === true && f.status === d.status && f.assigneeId === d.assignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.assigneeId === d.assignee && sv.requesterId === d.requester;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  // THE BUG 1: internal note on open/new — no firstResponseAt stamp,
  // new stays new, notif does not quote the note.
  const intOpen = await scenario('T-V500-OPEN', 'internal', 'ZZV500 یادداشت داخلی باز', false);
  const intNew = await scenario('T-V500-NEW', 'internal', 'ZZV500 یادداشت داخلی تازه', false);
  check('V500-5 THE BUG: internal note records message only — no firstResponseAt, new stays new, notif unquoted', intOpen.msgs === 1 && intOpen.msgKind === 'internal' && intOpen.firstResponseAt === '' && intOpen.status === 'open' && intOpen.notifs.indexOf('یادداشت داخلی') >= 0 && intOpen.notifs.indexOf('ZZV500') < 0 && intNew.msgs === 1 && intNew.msgKind === 'internal' && intNew.firstResponseAt === '' && intNew.status === 'new', 'open=' + JSON.stringify(intOpen) + ' new=' + JSON.stringify(intNew));
  // THE BUG 2: internal note on resolved — no reopen.
  const intRes = await scenario('T-V500-RESOLVED', 'internal', 'ZZV500 یادداشت داخلی حل‌شده', false);
  check('V500-6 THE BUG: internal note on resolved ticket does not reopen it (resolvedAt kept)', intRes.msgs === 1 && intRes.msgKind === 'internal' && intRes.status === 'resolved' && intRes.resolvedAt !== '' && intRes.hist.indexOf('بازگشایی') < 0, JSON.stringify(intRes));
  // THE BUG 3: internal note (+image) on closed — no follow-up ticket,
  // note lands on the closed ticket itself, queue cleared.
  const intClosed = await scenario('T-V500-CLOSED', 'internal', 'ZZV500 یادداشت داخلی بسته', true);
  check('V500-7 THE BUG: internal note on closed ticket spawns no follow-up; note+image on the ticket, queue cleared', !intClosed.follow && intClosed.status === 'closed' && intClosed.msgs === 1 && intClosed.msgKind === 'internal' && intClosed.msgAtt === 1 && intClosed.queue === 0 && intClosed.hint === '' && intClosed.textLeft === '', JSON.stringify(intClosed));
  // Regression: public replies keep every side effect.
  const pubOpen = await scenario('T-V500-OPEN', 'public', 'ZZV500 پاسخ عمومی', false);
  const pubNew = await scenario('T-V500-NEW', 'public', 'ZZV500 پاسخ عمومی تازه', false);
  const pubRes = await scenario('T-V500-RESOLVED', 'public', 'ZZV500 پاسخ عمومی حل‌شده', false);
  const pubClosed = await scenario('T-V500-CLOSED', 'public', 'ZZV500 پاسخ عمومی بسته', true);
  check('V500-8 regression: public reply stamps firstResponseAt, new->open, resolved reopens, closed spawns follow-up with image', pubOpen.msgs === 1 && pubOpen.msgKind === 'public' && pubOpen.firstResponseAt !== '' && pubOpen.status === 'open' && pubNew.status === 'open' && pubNew.firstResponseAt !== '' && pubRes.status === 'open' && pubRes.resolvedAt === '' && !!pubClosed.follow && pubClosed.follow.status === 'open' && pubClosed.follow.msgAtt === 1 && pubClosed.status === 'closed' && pubClosed.queue === 0, 'open=' + JSON.stringify(pubOpen) + ' new=' + JSON.stringify(pubNew) + ' res=' + JSON.stringify(pubRes) + ' closed=' + JSON.stringify(pubClosed));
  check('V500-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
