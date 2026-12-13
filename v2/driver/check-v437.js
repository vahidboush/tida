// check-v437.js — v4.37 drivercheck (marker v4.37-PERF-CLOSED-ARCHIVED-SKIP):
// operatorPerformance() counted only the open queue with the
// archived/merged rule (v4.18-PERF-ARCHIVED-SKIP); closed/resolved,
// avgRespH/respN and the sort still counted archived tickets and
// merged duplicates (closed by the merge), so the performance table
// (report body/print/PDF, XLSX sheet and JSON, all fed by
// unifiedReportData().performance) credited operators for hidden/dead
// tickets. The fix filters mine itself:
// tickets.filter(t => t.assigneeId === r.id && !t.archived && !t.mergedInto)
// — the v4.18 open filter stays untouched; unarchiving counts again.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, then OP1 login; expected values computed in-page from
// tickets with the visible rule (!archived && !mergedInto) because
// the seed also has OP1 tickets, compared to the operatorPerformance
// row for OP1. Pre-fix: V437-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.36 pre-bump, 4.37 post-bump).
// Writes v437-results.json + v437-console.log
// Usage: EXPECTED_VER=4.37 bash v2/driver/run-one.sh v437 check-v437.js profile-v437
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v437');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.36';
const LOG = OUT + '/v437-console.log';
const JSON_OUT = OUT + '/v437-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op
const CAT = 'tc-software';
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
  { id: 'T-V437-VIS-CLOSED', title: 'ZZV437 تیکت تستی', status: 'closed', assignee: 'ME', ageH: 48, firstH: 1, requester: RQ_A },
  { id: 'T-V437-VIS-RESOLVED', title: 'ZZV437 تیکت تستی', status: 'resolved', assignee: 'ME', ageH: 48, firstH: 3, requester: RQ_A },
  { id: 'T-V437-ARCH-CLOSED', title: 'ZZV437 تیکت تستی', status: 'closed', archived: true, assignee: 'ME', ageH: 48, firstH: 10, requester: RQ_A },
  { id: 'T-V437-MERGED', title: 'ZZV437 تیکت تستی', status: 'closed', mergedInto: 'T-V437-VIS-CLOSED', assignee: 'ME', ageH: 48, firstH: 10, requester: RQ_A },
  { id: 'T-V437-ARCH-RESOLVED', title: 'ZZV437 تیکت تستی', status: 'resolved', archived: true, assignee: 'ME', ageH: 48, firstH: 10, requester: RQ_A },
  { id: 'T-V437-OTHER', title: 'ZZV437 تیکت تستی', status: 'closed', assignee: 'OTHER', ageH: 48, firstH: 10, requester: RQ_A },
];
const perfState = () => evj(`(function(){
  var mine = tickets.filter(function(t){ return t.assigneeId === ${J(OP1)} && !t.archived && !t.mergedInto; });
  var resp = mine.filter(function(t){ return t.firstResponseAt && t.createdAt; })
    .map(function(t){ return (Date.parse(t.firstResponseAt) - Date.parse(t.createdAt)) / 3600000; })
    .filter(function(h){ return h >= 0; });
  var exp = {
    open: mine.filter(function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; }).length,
    closed: mine.filter(function(t){ return t.status === 'closed'; }).length,
    resolved: mine.filter(function(t){ return t.status === 'resolved'; }).length,
    respN: resp.length,
    avgRespH: resp.length ? resp.reduce(function(a,b){ return a+b; }, 0) / resp.length : null
  };
  var row = operatorPerformance().find(function(p){ return p.id === ${J(OP1)}; }) || null;
  return JSON.stringify({exp: exp, row: row});
})()`);
const avgEq = (a, b) => (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 1e-9);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V437-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.37-PERF-CLOSED-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m362: 10, m377: 9 };
  check('V437-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.36 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V437-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const mineGuard = 'const mine = tickets.filter(t => t.assigneeId === r.id && !t.archived && !t.mergedInto);';
  const mineRaw = tpl.split('const mine = tickets.filter(t => t.assigneeId === r.id);').length - 1;
  const openGuard = "mine.filter(t => !t.archived && !t.mergedInto && ['new', 'open', 'pending'].indexOf(t.status) >= 0)";
  check('V437-0c marker v4.37-PERF-CLOSED-ARCHIVED-SKIP once in template; operatorPerformance mine filter excludes archived/merged; v4.18 open filter intact', cnt(marker) === 1 && cnt(mineGuard) === 1 && mineRaw === 0 && cnt(openGuard) === 1, 'markerTpl=' + cnt(marker) + ' mineGuard=' + cnt(mineGuard) + ' mineRaw=' + mineRaw + ' openGuard=' + cnt(openGuard));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V437-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V437-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V437-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 48) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v437', type: 'incident', categoryId: d.cat || ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: d.status === 'resolved' ? created : '', closedAt: d.status === 'closed' ? created : '' };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) { base.mergedInto = d.mergedInto; }
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', requesterId: t.requesterId || '', title: t.title || ''} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V437-4 fixtures: 6 tickets on the server (VIS-CLOSED/VIS-RESOLVED visible OP1, ARCH-CLOSED/ARCH-RESOLVED archived OP1, MERGED closed mergedInto VIS-CLOSED OP1, OTHER closed OP2)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : OP2;
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const a = await perfState();
  check('V437-5 THE BUG: operatorPerformance closed/resolved for OP1 match the visible rule (archived/merged closed+resolved not credited)', op.accountId === OP1 && a.row && a.row.closed === a.exp.closed && a.row.resolved === a.exp.resolved && a.row.open === a.exp.open, 'row=' + JSON.stringify(a.row) + ' exp=' + JSON.stringify(a.exp));
  check('V437-6 operatorPerformance respN/avgRespH for OP1 match the visible rule (archived/merged first responses excluded)', a.row && a.row.respN === a.exp.respN && avgEq(a.row.avgRespH, a.exp.avgRespH), 'rowRespN=' + (a.row && a.row.respN) + ' expRespN=' + a.exp.respN + ' rowAvg=' + (a.row && a.row.avgRespH) + ' expAvg=' + a.exp.avgRespH);
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V437-ARCH-CLOSED'; }); if (t) { t.archived = false; delete t.archivedAt; } return 'ok'; })()`);
  await sleep(300);
  const c = await perfState();
  check('V437-7 unarchiving ARCH-CLOSED raises closed and respN by 1 (visible rule again); MERGED stays excluded', c.row && c.exp.closed === a.exp.closed + 1 && c.exp.respN === a.exp.respN + 1 && c.row.closed === c.exp.closed && c.row.resolved === c.exp.resolved && c.row.respN === c.exp.respN && avgEq(c.row.avgRespH, c.exp.avgRespH), 'before=' + JSON.stringify(a) + ' after=' + JSON.stringify(c));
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
  check('V437-8 show-archived history still carries MERGED and ARCH-RESOLVED, unchecked hides them (history untouched)', hist.shown.indexOf('T-V437-MERGED') >= 0 && hist.shown.indexOf('T-V437-ARCH-RESOLVED') >= 0 && hist.hidden.indexOf('T-V437-MERGED') < 0 && hist.hidden.indexOf('T-V437-ARCH-RESOLVED') < 0, 'shown=' + hist.shown.length + ' hidden=' + hist.hidden.length);
  check('V437-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
