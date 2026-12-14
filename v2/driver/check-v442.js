// check-v442.js — v4.42 drivercheck (marker v4.42-REASSIGN-ARCHIVED-SKIP):
// reassignTicketsForUser() (requester unit change -> round-robin
// reassignment of their open tickets) had no archived/merged guard,
// so an archived open ticket (hidden from the list unless
// show-archived is checked, ticketFilteredList) and a merged
// duplicate reopened afterwards were silently reassigned and gained
// a unit-change history entry, unlike every queue/action surface in
// the archived-skip series. The fix skips archived/merged tickets;
// unarchiving lets the next unit change reassign as usual.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, reassignTicketsForUser() called by hand. Pre-fix:
// V442-0c/5/7 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.41 pre-bump, 4.42 post-bump).
// Writes v442-results.json + v442-console.log
// Usage: EXPECTED_VER=4.42 bash v2/driver/run-one.sh v442 check-v442.js profile-v442
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v442');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.41';
const LOG = OUT + '/v442-console.log';
const JSON_OUT = OUT + '/v442-results.json';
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
  { id: 'T-V442-VIS-OPEN', title: 'ZZV442 تیکت تستی', status: 'open', assignee: 'ME', ageD: 1, requester: RQ_A },
  { id: 'T-V442-ARCH-OPEN', title: 'ZZV442 تیکت تستی', status: 'open', archived: true, assignee: 'ME', ageD: 1, requester: RQ_A },
  { id: 'T-V442-MERGED-OPEN', title: 'ZZV442 تیکت تستی', status: 'open', mergedInto: 'T-V442-VIS-OPEN', assignee: 'ME', ageD: 1, requester: RQ_A },
  { id: 'T-V442-VIS-CLOSED', title: 'ZZV442 تیکت تستی', status: 'closed', assignee: 'ME', ageD: 5, requester: RQ_A },
  { id: 'T-V442-ARCH-PENDING', title: 'ZZV442 تیکت تستی', status: 'pending', archived: true, assignee: 'ME', ageD: 1, requester: RQ_A },
];
const UNIT = 'واحد تستی v442';
const fixState = () => evj(`(function(){
  var out = {};
  ${J(FIX)}.forEach(function(d){
    var t = tickets.find(function(x){ return x.id === d.id; });
    out[d.id] = t ? {status: t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', unitHist: (t.history || []).filter(function(h){ return (h.text || '').indexOf('واحد درخواست‌کننده') === 0; }).length} : {status: 'missing'};
  });
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V442-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.42-REASSIGN-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m362: 10, m377: 9 };
  check('V442-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.40 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V442-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard = 'if (t.archived || t.mergedInto) return; /*' + marker;
  check('V442-0c marker v4.42-REASSIGN-ARCHIVED-SKIP once in template; reassignTicketsForUser skips archived/merged', cnt(marker) === 1 && cnt(guard) === 1, 'markerTpl=' + cnt(marker) + ' guard=' + cnt(guard));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V442-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V442-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V442-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageD || 1) * 86400000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v442', type: 'incident', categoryId: d.cat || ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: created, resolvedAt: '', closedAt: d.status === 'closed' ? created : '' };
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
  check('V442-4 fixtures: 5 tickets on the server (VIS-OPEN/VIS-CLOSED visible, ARCH-OPEN/ARCH-PENDING archived, MERGED-OPEN mergedInto VIS-OPEN)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : OP2;
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const n1 = await evj(`(function(){ return JSON.stringify({n: reassignTicketsForUser(${J(RQ_A)}, ${J(UNIT)})}); })()`);
  await sleep(300);
  const a = await fixState();
  check('V442-5 THE BUG: unit change reassigns VIS-OPEN (history entry) but ARCH-OPEN, ARCH-PENDING and MERGED-OPEN stay untouched (no history, assignee unchanged)', a['T-V442-VIS-OPEN'].unitHist === 1 && a['T-V442-ARCH-OPEN'].unitHist === 0 && a['T-V442-ARCH-OPEN'].assigneeId === OP1 && a['T-V442-ARCH-PENDING'].unitHist === 0 && a['T-V442-ARCH-PENDING'].assigneeId === OP1 && a['T-V442-MERGED-OPEN'].unitHist === 0 && a['T-V442-MERGED-OPEN'].assigneeId === OP1, 'n=' + JSON.stringify(n1) + ' state=' + JSON.stringify(a));
  check('V442-6 VIS-CLOSED untouched and transfer count covers only the visible open ticket', a['T-V442-VIS-CLOSED'].unitHist === 0 && a['T-V442-VIS-CLOSED'].assigneeId === OP1 && n1.n === (a['T-V442-VIS-OPEN'].assigneeId !== OP1 ? 1 : 0), 'n=' + JSON.stringify(n1) + ' state=' + JSON.stringify(a));
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V442-ARCH-OPEN'; }); if (t) { t.archived = false; delete t.archivedAt; } return 'ok'; })()`);
  const n2 = await evj(`(function(){ return JSON.stringify({n: reassignTicketsForUser(${J(RQ_A)}, ${J(UNIT)})}); })()`);
  await sleep(300);
  const c = await fixState();
  check('V442-7 unarchiving ARCH-OPEN lets the next unit change reassign it; MERGED-OPEN and ARCH-PENDING still untouched', a['T-V442-ARCH-OPEN'].unitHist === 0 && c['T-V442-ARCH-OPEN'].unitHist === 1 && c['T-V442-MERGED-OPEN'].unitHist === 0 && c['T-V442-MERGED-OPEN'].assigneeId === OP1 && c['T-V442-ARCH-PENDING'].unitHist === 0, 'n2=' + JSON.stringify(n2) + ' before=' + JSON.stringify(a) + ' after=' + JSON.stringify(c));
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
  check('V442-8 show-archived history still carries MERGED-OPEN and ARCH-PENDING, unchecked hides them (history untouched)', hist.shown.indexOf('T-V442-MERGED-OPEN') >= 0 && hist.shown.indexOf('T-V442-ARCH-PENDING') >= 0 && hist.hidden.indexOf('T-V442-MERGED-OPEN') < 0 && hist.hidden.indexOf('T-V442-ARCH-PENDING') < 0, 'shown=' + hist.shown.length + ' hidden=' + hist.hidden.length);
  check('V442-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
