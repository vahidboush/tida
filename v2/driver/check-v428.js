// check-v428.js — v4.28 drivercheck (marker v4.28-AUTOTICKET-ARCHIVED-SKIP):
// autoTicketForDownServer still treated an archived open ticket (hidden
// from the list unless show-archived is checked, ticketFilteredList) or a
// merged duplicate reopened afterwards as «an open ticket for this server
// already exists» and returned null — unlike the SLA sweep (v4.07), nav
// badge (v4.09), dashboard cards (v4.10), ticket-page counts (v4.12),
// my-tasks (v4.13), unified report (v4.15), urgent badge (v4.16),
// operator performance (v4.18), my-tickets widget (v4.19), ticket list
// (v4.21), chat view (v4.22), map node card (v4.24), global search
// (v4.25) and duplicate warning (v4.27) — so a down server whose only
// open ticket was archived/merged got NO new ticket and the outage was
// silently lost. The fix requires !t.archived && !t.mergedInto in the
// existing-open guard; a visible open ticket still suppresses a second
// auto ticket, a closed one never did, unarchiving suppresses again,
// show-archived history stays complete.
// HARNESS: supervisor login, fixtures (servers SV-V428-A..D + tickets)
// saved to the server, timers stopped, then OP1 login;
// autoTicketForDownServer driven directly per fixture server.
// Pre-fix: V428-0c/5/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.27 pre-bump, 4.28 post-bump).
// Writes v428-results.json + v428-console.log
// Usage: EXPECTED_VER=4.28 bash v2/driver/run-one.sh v428 check-v428.js profile-v428
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v428');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.27';
const LOG = OUT + '/v428-console.log';
const JSON_OUT = OUT + '/v428-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op
const CAT = 'tc-saman'; // first 4h, resolve 24h
const RQ_A = 'U-P024'; // requester of the OP1 fixtures
const RQ_B = 'U-P001';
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
// Server-side state of one record (proves what the server holds, not a local mutation).
async function serverRec(coll, id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === ${J(coll)} && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', firstResponseAt:d.firstResponseAt||'', resolvedAt:d.resolvedAt||'', closedAt:d.closedAt||'', cat:d.categoryId||'', due:d.slaResolveDue||''});
  })()`);
}
// assignee 'ME' = OP1 (always in scope); ageH = created hours ago;
// firstH/closedH = hours after creation.
const FIX = [
  { id: 'T-V428-A-ARCH', title: 'ZZV428A تیکت تستی', status: 'open', archived: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A, serverId: 'SV-V428-A' },
  { id: 'T-V428-A-MERGED', title: 'ZZV428A تیکت تستی', status: 'open', mergedInto: 'T-V428-B-VIS', assignee: 'ME', ageH: 1, requester: RQ_A, serverId: 'SV-V428-A' },
  { id: 'T-V428-B-VIS', title: 'ZZV428B تیکت تستی', status: 'open', assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A, serverId: 'SV-V428-B' },
  { id: 'T-V428-C-ARCH', title: 'ZZV428C تیکت تستی', status: 'open', archived: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A, serverId: 'SV-V428-C' },
  { id: 'T-V428-D-CLOSED', title: 'ZZV428D تیکت تستی', status: 'closed', assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29, requester: RQ_A, serverId: 'SV-V428-D' },
];
const SRVS = ['SV-V428-A','SV-V428-B','SV-V428-C','SV-V428-D'];
async function autoAttempt(serverId) {
  return evj(`(function(){
    var s = servers.find(function(x){ return x.id === ${J(serverId)}; });
    var before = tickets.filter(function(t){ return t.serverId === ${J(serverId)}; }).length;
    var r = s ? autoTicketForDownServer(s) : null;
    var after = tickets.filter(function(t){ return t.serverId === ${J(serverId)}; }).length;
    return JSON.stringify({ created: !!r, code: r ? (r.code||'') : '', status: r ? (r.status||'') : '', serverId: r ? (r.serverId||'') : '', before: before, after: after });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V428-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.28-AUTOTICKET-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m362: 10, m377: 9 };
  check('V428-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.27 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V428-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const stParts = tpl.split('function autoTicketForDownServer(s)').slice(1);
  check('V428-0c marker v4.28-AUTOTICKET-ARCHIVED-SKIP once in template; autoTicket guard gates archived/mergedInto', cnt(marker) === 1 && stParts.length === 1 && stParts[0].slice(0, 900).indexOf('!t.archived && !t.mergedInto') >= 0, 'markerTpl=' + cnt(marker) + ' defs=' + stParts.length);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V428-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V428-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V428-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 1) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v428', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: '', closedAt: at(d.closedH), serverId: d.serverId };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; t.serverId = d.serverId; }
    });
    ${J(SRVS)}.forEach(function(sid){
      var sv = servers.find(function(x){ return x.id === sid; });
      var sbase = { id: sid, name: 'ZZV428 ' + sid, kind: 'server', host: '', unit: '', ownerId: ${J(RQ_A)}, status: 'down' };
      if (!sv) servers.push(normalizeServer(sbase)); else Object.keys(sbase).forEach(function(k){ sv[k] = sbase[k]; });
    });
    // drop auto tickets a previous run created for fixture servers
    var fixIds = defs.map(function(d){ return d.id; });
    tickets = tickets.filter(function(t){ return ${J(SRVS)}.indexOf(t.serverId) < 0 || fixIds.indexOf(t.id) >= 0; });
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const fx = await evj(`(function(){
    var out = {};
    ${J(FIX)}.forEach(function(d){
      var t = tickets.find(function(x){ return x.id === d.id; });
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || '', serverId: t.serverId || ''} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V428-4 fixtures: 5 tickets on the server (A archived+merged open, B visible open, C archived open, D visible closed, each on its fixture server)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === OP1 && f.requesterId === d.requester && f.title === d.title && f.serverId === d.serverId && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const a = await autoAttempt('SV-V428-A');
  check('V428-5 THE BUG: down server with only archived+merged open tickets gets a fresh auto ticket', op.accountId === OP1 && a.created === true && a.serverId === 'SV-V428-A' && a.after === a.before + 1, JSON.stringify(a));
  const a2 = await autoAttempt('SV-V428-A');
  check('V428-6 visible open ticket still suppresses a second auto ticket (A again, and B)', a2.created === false && a2.after === a2.before, JSON.stringify(a2));
  const b = await autoAttempt('SV-V428-B');
  const d = await autoAttempt('SV-V428-D');
  const hist = await evj(`(function(){
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='';
    if (cb) cb.checked = false;
    var hidden = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = true;
    var shown = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = false;
    return JSON.stringify({hidden: hidden, shown: shown});
  })()`);
  check('V428-7 B visible open suppresses; D closed-only creates; show-archived history still carries A fixtures, unchecked hides them', b.created === false && b.after === b.before && d.created === true && d.after === d.before + 1 && hist.shown.indexOf('T-V428-A-ARCH') >= 0 && hist.shown.indexOf('T-V428-A-MERGED') >= 0 && hist.hidden.indexOf('T-V428-A-ARCH') < 0 && hist.hidden.indexOf('T-V428-A-MERGED') < 0, 'B=' + JSON.stringify(b) + ' D=' + JSON.stringify(d) + ' shown=' + hist.shown.length + ' hidden=' + hist.hidden.length);
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V428-C-ARCH'; }); if (t) t.archived = false; return 'ok'; })()`);
  const c1 = await autoAttempt('SV-V428-C');
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V428-C-ARCH'; }); if (t) t.archived = true; return 'ok'; })()`);
  const c2 = await autoAttempt('SV-V428-C');
  check('V428-8 unarchiving C suppresses again (no auto ticket); re-archiving lets the outage create one', c1.created === false && c1.after === c1.before && c2.created === true && c2.after === c2.before + 1, 'unarchived=' + JSON.stringify(c1) + ' rearchived=' + JSON.stringify(c2));
  check('V428-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
