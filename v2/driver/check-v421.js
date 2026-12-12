// check-v421.js — v4.21 drivercheck (marker v4.21-LIST-MERGED-SKIP):
// ticketFilteredList() hid ARCHIVED tickets unless show-archived
// (v2ShowArchived) was checked, but always listed MERGED duplicates
// (mergedInto) — while every count already excludes them (nav badge
// v4.09, dashboard cards v4.10, ticket-page counts + status summary
// v4.12, my-tasks v4.13, unified report v4.15, urgent badge v4.16,
// operator performance v4.18, my-tickets widget v4.19). So the
// breached/open/mine queues and the closed/resolved status filters
// showed rows the cards never counted (a merged ticket is closed;
// reopened, mergedInto stays set). The fix hides mergedInto tickets
// in ticketFilteredList exactly like archived ones — the same
// show-archived checkbox reveals both, so history stays one toggle
// away. The list feeds the table, the chat view (renderTicketChat)
// and the Excel export (ticketExportRows); all three must agree.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, then OP1 login; list/queues/filters/export/chat compared
// with the visible counts, show-archived off and on.
// Pre-fix: V421-0/0b/0c/5/6/8 fail. Post-fix pre-bump only version
// checks fail. Post-bump 12/12. Env: SRV, EXPECTED_VER (4.21).
// Writes v421-results.json + v421-console.log
// Usage: EXPECTED_VER=4.21 bash v2/driver/run-one.sh v421 check-v421.js profile-v421
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v421');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.21';
const LOG = OUT + '/v421-console.log';
const JSON_OUT = OUT + '/v421-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const RQ = 'U-P024'; // منطقه ۳ — fixture requester
const RQ_MERGED = 'U-P001'; // no pilot tickets — MERGED-CLOSED is its only conversation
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
// firstH/resolvedH/closedH = hours after creation (breached = past the
// tc-saman 24h resolve deadline / no first response past the 4h one).
const FIX = [
  { id: 'T-V421-OPEN', status: 'open', assignee: 'ME', ageH: 1, firstH: 0.5 },
  { id: 'T-V421-MERGED-CLOSED', status: 'closed', mergedInto: 'T-V421-OPEN', assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29, requester: RQ_MERGED },
  { id: 'T-V421-MERGED-OPEN', status: 'open', mergedInto: 'T-V421-OPEN', assignee: 'ME', ageH: 30 },
  { id: 'T-V421-ARCH-OPEN', status: 'open', archived: true, assignee: 'ME', ageH: 1, firstH: 0.5 },
  { id: 'T-V421-ARCH-CLOSED', status: 'closed', archived: true, assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29 },
  { id: 'T-V421-CLOSED', status: 'closed', assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29 },
  { id: 'T-V421-RESOLVED', status: 'resolved', assignee: 'ME', ageH: 1, firstH: 0.5, resolvedH: 0.75 },
  { id: 'T-V421-MERGED-RESOLVED', status: 'resolved', mergedInto: 'T-V421-OPEN', assignee: 'ME', ageH: 1, firstH: 0.5, resolvedH: 0.75 },
  { id: 'T-V421-NEW', status: 'new', assignee: 'ME', ageH: 1 },
  { id: 'T-V421-MERGED-NEW', status: 'new', mergedInto: 'T-V421-OPEN', assignee: 'ME', ageH: 1 },
  { id: 'T-V421-PENDING', status: 'pending', assignee: 'ME', ageH: 1, firstH: 0.5 },
  { id: 'T-V421-OTHER-OPEN', status: 'open', assignee: 'OTHER', ageH: 1, firstH: 0.5 },
];
const MERGED_IDS = FIX.filter(d => d.mergedInto).map(d => d.id);
const ARCH_IDS = FIX.filter(d => d.archived).map(d => d.id);
const VIS_IDS = ['T-V421-OPEN', 'T-V421-CLOSED', 'T-V421-RESOLVED', 'T-V421-NEW', 'T-V421-PENDING'];
async function listState(showArchived) {
  return evj(`(function(){
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = ${showArchived ? 'true' : 'false'};
    var reset = function(){ ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all'; var q=document.getElementById('ticketQ'); if (q) q.value=''; };
    var ids = function(list){ return list.map(function(t){ return t.id; }); };
    var me = admin.accountId || '';
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openSt = function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; };
    var scoped = scopedTickets();
    reset();
    var all = ticketFilteredList();
    var exportCodes = ticketExportRows(all).slice(1).map(function(r){ return r[1]; });
    ticketViewMode = 'chat'; renderTicketChat();
    var chatEl = document.getElementById('ticketChatList');
    var chatText = chatEl ? chatEl.textContent : '';
    ticketQueue = 'open'; var qOpen = ticketFilteredList();
    ticketQueue = 'breached'; var qBreach = ticketFilteredList();
    ticketQueue = 'mine'; var qMine = ticketFilteredList();
    reset(); ticketStatusFilter = 'closed'; var fClosed = ticketFilteredList();
    ticketStatusFilter = 'resolved'; var fResolved = ticketFilteredList();
    reset();
    var k = ticketKpis();
    return JSON.stringify({
      me: me, cbExists: !!cb, cbChecked: cb ? !!cb.checked : null,
      all: ids(all), allLen: all.length,
      visLen: scoped.filter(vis).length,
      hiddenLen: scoped.filter(function(t){ return !vis(t); }).length,
      exportCodes: exportCodes,
      chatHasMergedClosed: chatText.indexOf('T-V421-MERGED-CLOSED') >= 0,
      qOpen: ids(qOpen), qOpenLen: qOpen.length, backlog: k.backlog,
      hiddenOpenLen: scoped.filter(function(t){ return !vis(t) && openSt(t); }).length,
      qBreach: ids(qBreach), qBreachLen: qBreach.length, breached: k.breached,
      qMine: ids(qMine),
      mineVisLen: scoped.filter(function(t){ return vis(t) && t.assigneeId === me; }).length,
      fClosed: ids(fClosed),
      closedVisLen: scoped.filter(function(t){ return vis(t) && t.status === 'closed'; }).length,
      fResolved: ids(fResolved),
      resolvedVisLen: scoped.filter(function(t){ return vis(t) && t.status === 'resolved'; }).length
    });
  })()`);
}
const hasNone = (list, ids) => ids.every(id => list.indexOf(id) < 0);
const hasAll = (list, ids) => ids.every(id => list.indexOf(id) >= 0);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V421-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.21-LIST-MERGED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m362: 10, m377: 9 };
  check('V421-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07/v4.09/v4.10/v4.12/v4.13/v4.15/v4.16/v4.18/v4.19 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V421-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = function(fn, nextFn){ const i = tpl.indexOf('function ' + fn + '('); const j = tpl.indexOf('function ' + nextFn + '(', i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const listSlice = sliceOf('ticketFilteredList', 'ticketKpis');
  check('V421-0c marker v4.21-LIST-MERGED-SKIP once in template, inside ticketFilteredList, which gates mergedInto on v2ShowArchived', cnt(marker) === 1 && listSlice.indexOf(marker) >= 0 && listSlice.indexOf('t.mergedInto') >= 0 && listSlice.indexOf('v2ShowArchived') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V421-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V421-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V421-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now(); var me = ${J(OP1)};
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 1) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: 'تیکت تستی v421 (' + d.id + ')', desc: 'فیکسچر درایور v421', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester || ${J(RQ)}, assigneeId: d.assignee === 'ME' ? me : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: at(d.resolvedH), closedAt: at(d.closedH) };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
      if (d.status === 'pending') base.pendingSince = created;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.pendingSince = base.pendingSince || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', sla: ticketSlaState(t)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V421-4 fixtures: 12 tickets on the server (merged closed/open/resolved/new, archived open/closed, visible open/closed/resolved/new/pending, other-operator control); breached ones read breached', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantSla = ['T-V421-MERGED-CLOSED', 'T-V421-MERGED-OPEN', 'T-V421-ARCH-CLOSED', 'T-V421-CLOSED'].indexOf(d.id) >= 0 ? 'breached' : 'ok';
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && (d.assignee === 'ME' ? f.assigneeId === OP1 : f.assigneeId === OP2) && f.sla === wantSla && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const off = await listState(false);
  check('V421-5 THE BUG: show-archived OFF — ticket list, Excel export rows and chat view carry no merged/archived fixture; list length equals the visible scoped count (pre-fix merged rows appear)', op.accountId === OP1 && off.cbExists === true && off.cbChecked === false && hasNone(off.all, MERGED_IDS.concat(ARCH_IDS)) && hasAll(off.all, VIS_IDS) && off.allLen === off.visLen && hasNone(off.exportCodes, MERGED_IDS.concat(ARCH_IDS)) && off.exportCodes.length === off.allLen && off.chatHasMergedClosed === false && off.hiddenLen >= 6, JSON.stringify(off));
  check('V421-6 queues/filters agree with the counts (show-archived OFF): open queue == backlog KPI, breached queue == breached KPI, mine == visible mine, closed/resolved filters == visible status counts; no merged/archived row anywhere', off.qOpenLen === off.backlog && off.qBreachLen === off.breached && off.qMine.length === off.mineVisLen && off.fClosed.length === off.closedVisLen && off.fResolved.length === off.resolvedVisLen && hasNone(off.qOpen.concat(off.qBreach, off.qMine, off.fClosed, off.fResolved), MERGED_IDS.concat(ARCH_IDS)), JSON.stringify(off));
  check('V421-7 controls untouched: visible fixtures sit in their queues (OPEN open+mine, CLOSED closed+breached, RESOLVED resolved, NEW/PENDING open+mine); other-operator ticket never in mine', hasAll(off.qOpen, ['T-V421-OPEN', 'T-V421-NEW', 'T-V421-PENDING']) && hasAll(off.qMine, ['T-V421-OPEN', 'T-V421-NEW', 'T-V421-PENDING']) && off.qMine.indexOf('T-V421-OTHER-OPEN') < 0 && off.fClosed.indexOf('T-V421-CLOSED') >= 0 && off.qBreach.indexOf('T-V421-CLOSED') >= 0 && off.fResolved.indexOf('T-V421-RESOLVED') >= 0, JSON.stringify(off));
  const on = await listState(true);
  const off2 = await listState(false);
  check('V421-8 show-archived ON reveals archived AND merged fixtures (list + export + chat; open queue = backlog + hidden-open); toggling OFF hides exactly the hidden set again', on.cbChecked === true && hasAll(on.all, MERGED_IDS.concat(ARCH_IDS)) && on.allLen === on.visLen + on.hiddenLen && hasAll(on.exportCodes, MERGED_IDS) && on.chatHasMergedClosed === true && on.qOpenLen === on.backlog + on.hiddenOpenLen && off2.allLen === off.allLen && hasNone(off2.all, MERGED_IDS.concat(ARCH_IDS)), 'on=' + JSON.stringify(on) + ' off2len=' + off2.allLen);
  check('V421-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
