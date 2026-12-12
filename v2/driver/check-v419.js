// check-v419.js — v4.19 drivercheck (marker v4.19-MYWIDGET-ARCHIVED-SKIP):
// the dashboard "my tickets" widget (renderMyTicketsWidget, max 8)
// still listed ARCHIVED tickets (hidden from the ticket list unless
// show-archived is checked) and MERGED duplicates assigned to me —
// unlike my-tasks/myOpenTickets (v4.13), the nav badge (v4.09),
// dashboard cards (v4.10), ticket-page counts (v4.12), unified
// report (v4.15), urgent badge (v4.16) and operator performance
// (v4.18) — so archiving my open ticket never removed it from the
// dashboard widget and the widget disagreed with my-tasks. The fix
// guards the widget filter with !t.archived && !t.mergedInto.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, then OP1 login; fixture tickets are moved to the front
// of the local array (not saved) so the max-8 slice is exercised
// deterministically; widget DOM compared with visible counts.
// Pre-fix: V419-0/0b/0c/5/6/8 fail. Post-fix pre-bump only version
// checks fail. Post-bump 12/12. Env: SRV, EXPECTED_VER (4.19).
// Writes v419-results.json + v419-console.log
// Usage: EXPECTED_VER=4.19 bash v2/driver/run-one.sh v419 check-v419.js profile-v419
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v419');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.19';
const LOG = OUT + '/v419-console.log';
const JSON_OUT = OUT + '/v419-results.json';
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
  { id: 'T-V419-ARCH-OPEN', status: 'open', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-OPEN', status: 'open', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-MERGED-OPEN', status: 'open', mergedInto: 'T-V419-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-ARCH-PENDING', status: 'pending', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-MERGED-NEW', status: 'new', mergedInto: 'T-V419-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-PENDING', status: 'pending', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-NEW', status: 'new', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-RESOLVED', status: 'resolved', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-ARCH-RESOLVED', status: 'resolved', archived: true, assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-CLOSED', status: 'closed', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-MERGED-CLOSED', status: 'closed', mergedInto: 'T-V419-OPEN', assignee: 'ME', ageH: 1, priority: 'medium' },
  { id: 'T-V419-OTHER-OPEN', status: 'open', assignee: 'OTHER', ageH: 1, priority: 'medium' },
];
async function pageState() {
  return evj(`(function(){
    var fixIds = ${J(FIX)}.map(function(d){ return d.id; });
    tickets.sort(function(a,b){ return (fixIds.indexOf(b.id)>=0?1:0) - (fixIds.indexOf(a.id)>=0?1:0); });
    renderMyTicketsWidget();
    var me = admin.accountId || '';
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openSt = function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; };
    var mine = tickets.filter(function(t){ return t.assigneeId === me && openSt(t) && inScopeTicket(t); });
    var box = document.getElementById('myTicketsBox');
    var rows = box ? Array.prototype.map.call(box.querySelectorAll('tr[data-tgo]'), function(tr){ return tr.getAttribute('data-tgo'); }) : [];
    var text = box ? box.textContent : '';
    return JSON.stringify({
      me: me, rows: rows, rowCount: rows.length,
      excl: mine.filter(vis).length, incl: mine.length,
      myOpen: myOpenTickets().length,
      hasVisible: ['T-V419-OPEN','T-V419-PENDING','T-V419-NEW'].every(function(id){ return rows.indexOf(id) >= 0; }),
      hasHidden: ['T-V419-ARCH-OPEN','T-V419-MERGED-OPEN','T-V419-ARCH-PENDING','T-V419-MERGED-NEW'].some(function(id){ return rows.indexOf(id) >= 0; }),
      hasArchOpen: rows.indexOf('T-V419-ARCH-OPEN') >= 0,
      hasHiddenOther: ['T-V419-MERGED-OPEN','T-V419-ARCH-PENDING','T-V419-MERGED-NEW'].some(function(id){ return rows.indexOf(id) >= 0; }),
      hasNonOpen: ['T-V419-RESOLVED','T-V419-CLOSED','T-V419-OTHER-OPEN'].some(function(id){ return rows.indexOf(id) >= 0; }),
      textHasHidden: text.indexOf('T-V419-ARCH-OPEN') >= 0 || text.indexOf('T-V419-MERGED-OPEN') >= 0
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V419-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.19-MYWIDGET-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m362: 10, m377: 9 };
  check('V419-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07/v4.09/v4.10/v4.12/v4.13/v4.15/v4.16/v4.18 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V419-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const sliceOf = function(fn, nextFn){ const i = tpl.indexOf('function ' + fn + '('); const j = tpl.indexOf('function ' + nextFn + '(', i); return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const urgSlice = sliceOf('renderMyTicketsWidget', 'renderServerStatusWidget');
  check('V419-0c marker v4.19-MYWIDGET-ARCHIVED-SKIP once in template, inside renderMyTicketsWidget, which carries !t.archived && !t.mergedInto', cnt(marker) === 1 && urgSlice.indexOf(marker) >= 0 && urgSlice.indexOf('!t.archived') >= 0 && urgSlice.indexOf('!t.mergedInto') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V419-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V419-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V419-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now(); var me = '1149495006';
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: 'تیکت تستی v419 (' + d.id + ')', desc: 'فیکسچر درایور v419', type: 'incident', categoryId: 'tc-saman', topicId: '', priority: d.priority || 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: d.assignee === 'ME' ? me : d.assignee === 'OTHER' ? '2442925281' : '', createdAt: created, updatedAt: created, messages: [], history: [] };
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
  check('V419-4 fixtures: 12 tickets on the server (open-queue ARCH-OPEN/OPEN/MERGED-OPEN/ARCH-PENDING/MERGED-NEW/PENDING/NEW + historical RESOLVED/ARCH-RESOLVED/CLOSED/MERGED-CLOSED + OTHER-OPEN control); all in supervisor scope', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && (d.assignee === 'ME' ? f.assigneeId === OP1 : d.assignee === 'OTHER' ? f.assigneeId === OP2 : f.assigneeId === '') && f.inScope === true && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const ds = await pageState();
  check('V419-5 THE BUG: dashboard my-tickets widget lists only visible tickets — visible fixtures present, no archived/merged fixture row (pre-fix hidden rows appear)', op.accountId === OP1 && ds.hasVisible === true && ds.hasHidden === false && ds.textHasHidden === false && ds.incl >= ds.excl + 4, JSON.stringify(ds));
  check('V419-6 widget row count equals min(8, visible open queue) and agrees with myOpenTickets (v4.13)', ds.rowCount === Math.min(8, ds.excl) && ds.myOpen === ds.excl, JSON.stringify(ds));
  check('V419-7 controls untouched: resolved/closed/other-operator fixtures never in widget; visible queue below the 8-row cap so unarchive is observable', ds.hasNonOpen === false && ds.excl < 8, JSON.stringify(ds));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V419-ARCH-OPEN'; });
    if (a) { a.archived = false; delete a.archivedAt; a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ds2 = await pageState();
  check('V419-8 unarchive ARCH-OPEN: widget gains exactly that row (+1) and again equals the visible queue', ds2.hasArchOpen === true && ds2.rowCount === ds.rowCount + 1 && ds2.rowCount === Math.min(8, ds2.excl) && ds2.hasHiddenOther === false, 'before=' + JSON.stringify(ds) + ' after=' + JSON.stringify(ds2));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V419-ARCH-OPEN'; });
    if (a) { a.archived = true; a.archivedAt = new Date().toISOString(); a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V419-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
