// check-v418.js — v4.18 drivercheck (marker v4.18-PERF-ARCHIVED-SKIP):
// operatorPerformance() per-operator «تیکت باز» (open) count still
// counted ARCHIVED tickets (hidden from the ticket list unless
// show-archived is checked) and MERGED duplicates assigned to the
// operator — unlike the SLA sweep (v4.07), nav badge (v4.09),
// dashboard cards (v4.10), ticket-page counts (v4.12), my-tasks
// (v4.13), unified report queue counts (v4.15) and header urgent
// badge (v4.16) — so the performance table (report body/print/PDF,
// XLSX sheet, JSON) showed an open queue larger than the visible
// one and archiving never lowered it. The fix guards only the open
// filter with !t.archived && !t.mergedInto; resolved/closed/avgResp
// stay historical. HARNESS: supervisor login, fixtures saved to the
// server, timers stopped, operatorPerformance + unifiedReportData
// performance compared with in-page visible counts. Pre-fix:
// V418-0/0b/0c/5/6/8 fail. Post-fix pre-bump only version checks
// fail. Post-bump 12/12. Env: SRV, EXPECTED_VER (4.18).
// Writes v418-results.json + v418-console.log
// Usage: EXPECTED_VER=4.18 bash v2/driver/run-one.sh v418 check-v418.js profile-v418
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v418');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.18';
const LOG = OUT + '/v418-console.log';
const JSON_OUT = OUT + '/v418-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const CAT2 = 'tc-training'; // first 8h, resolve 72h
const RQ = 'U-P024'; // منطقه ۳ — fixture requester sits on a region card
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
// assignee 'ME' resolves to the supervisor accountId after login; '' = unassigned.
const FIX = [
  { id: 'T-V418-ARCH-OPEN', status: 'open', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-OPEN', status: 'open', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-MERGED-OPEN', status: 'open', mergedInto: 'T-V418-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-ARCH-PENDING', status: 'pending', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-MERGED-NEW', status: 'new', mergedInto: 'T-V418-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-PENDING', status: 'pending', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-NEW', status: 'new', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-RESOLVED', status: 'resolved', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-ARCH-RESOLVED', status: 'resolved', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-CLOSED', status: 'closed', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-MERGED-CLOSED', status: 'closed', mergedInto: 'T-V418-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V418-OTHER-OPEN', status: 'open', assignee: 'OTHER', ageH: 1, priority: 'medium' },
];
async function pageState() {
  return evj(`(function(){
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openSt = function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; };
    var mine = tickets.filter(function(t){ return t.assigneeId === '1149495006'; });
    var perf = operatorPerformance();
    var row = perf.find(function(p){ return p.id === '1149495006'; }) || {};
    var other = perf.find(function(p){ return p.id === '2442925281'; }) || {};
    var rep = (unifiedReportData().performance || []).find(function(p){ return p.id === '1149495006'; }) || {};
    return JSON.stringify({
      perfOpen: row.open, perfResolved: row.resolved, perfClosed: row.closed,
      reportOpen: rep.open,
      excl: mine.filter(function(t){ return vis(t) && openSt(t); }).length,
      incl: mine.filter(openSt).length,
      resolvedIncl: mine.filter(function(t){ return t.status === 'resolved'; }).length,
      closedIncl: mine.filter(function(t){ return t.status === 'closed'; }).length,
      otherOpen: other.open,
      otherExcl: tickets.filter(function(t){ return t.assigneeId === '2442925281' && vis(t) && openSt(t); }).length
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V418-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.18-PERF-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m362: 10, m377: 9 };
  check('V418-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07/v4.09/v4.10/v4.12/v4.13/v4.15/v4.16 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V418-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = function(fn, nextFn){ const i = tpl.indexOf('function ' + fn + '('); const j = tpl.indexOf('function ' + nextFn + '(', i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const urgSlice = sliceOf('operatorPerformance', 'unifiedXlsxSheets');
  check('V418-0c marker v4.18-PERF-ARCHIVED-SKIP once in template, inside operatorPerformance, which carries !t.archived && !t.mergedInto', cnt(marker) === 1 && urgSlice.indexOf(marker) >= 0 && urgSlice.indexOf('!t.archived') >= 0 && urgSlice.indexOf('!t.mergedInto') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V418-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V418-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V418-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now(); var me = '1149495006';
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: 'تیکت تستی v418 (' + d.id + ')', desc: 'فیکسچر درایور v418', type: 'incident', categoryId: 'tc-saman', topicId: '', priority: d.priority || 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: d.assignee === 'ME' ? me : d.assignee === 'OTHER' ? '2442925281' : '', createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
      if (d.status === 'pending') base.pendingSince = created;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = ''; t.closedAt = ''; t.firstResponseAt = ''; t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.pendingSince = base.pendingSince || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', inScope: inScopeTicket(t)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V418-4 fixtures: 12 tickets on the server (open-queue ARCH-OPEN/OPEN/MERGED-OPEN/ARCH-PENDING/MERGED-NEW/PENDING/NEW + historical RESOLVED/ARCH-RESOLVED/CLOSED/MERGED-CLOSED + OTHER-OPEN control); all in supervisor scope', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && (d.assignee === 'ME' ? f.assigneeId === OP1 : d.assignee === 'OTHER' ? f.assigneeId === OP2 : f.assigneeId === '') && f.inScope === true && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const ds = await pageState();
  check('V418-5 THE BUG: operatorPerformance open count for the fixture operator equals the visible open queue (pre-fix perfOpen == incl, 4 higher)', ds.perfOpen === ds.excl && ds.incl >= ds.excl + 4, JSON.stringify(ds));
  check('V418-6 unified report performance row open count equals the visible open queue too', ds.reportOpen === ds.excl, JSON.stringify(ds));
  check('V418-7 historical controls untouched: resolved/closed still count archived/merged; other operator row equals its visible queue', ds.perfResolved === ds.resolvedIncl && ds.perfClosed === ds.closedIncl && ds.otherOpen === ds.otherExcl && ds.otherExcl >= 1, JSON.stringify(ds));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V418-ARCH-OPEN'; });
    if (a) { a.archived = false; delete a.archivedAt; a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ds2 = await pageState();
  check('V418-8 unarchive ARCH-OPEN: performance open count rises by exactly 1 and again equals the visible queue', ds2.perfOpen === ds.perfOpen + 1 && ds2.perfOpen === ds2.excl && ds2.reportOpen === ds2.excl, 'before=' + JSON.stringify(ds) + ' after=' + JSON.stringify(ds2));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V418-ARCH-OPEN'; });
    if (a) { a.archived = true; a.archivedAt = new Date().toISOString(); a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V418-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
