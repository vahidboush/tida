// check-v412.js — v4.12 drivercheck (marker v4.12-TICKETPAGE-ARCHIVED-SKIP):
// the ticket-page queue counts still included ARCHIVED tickets (hidden
// from the list unless «نمایش بایگانی» is checked, ticketFilteredList)
// and MERGED duplicates, unlike the SLA sweep (v4.07), the nav badge
// (v4.09) and the dashboard live cards (v4.10): ticketKpis() backlog +
// breached, ticketOpenList() (feeds the region/org cards) and all five
// renderTicketStatusSummary() counts (openQ/doing/resolved/closed/
// breached) counted every scoped ticket, so clicking a card landed on
// a queue with fewer tickets than the card promised. The fix adds
// !t.archived && !t.mergedInto to exactly those counts; the historical
// KPIs (week/avgFirst/avgSolve/slaPct/done) are untouched.
// HARNESS: supervisor login, fixtures saved to the server, 5s pull +
// 60s sweep timer stopped after login, card numbers read from the DOM
// (#ticketKpis, #ticketStatusSummary [data-sstat], region cards) and
// compared with scopedTickets() counts computed in-page.
//   ARCH-OPEN archived open / OPEN open / MERGED-OPEN open+mergedInto /
//   ARCH-RESOLVED archived resolved / MERGED-CLOSED closed+mergedInto /
//   ARCH-BREACH archived open 48h (breached) / MERGED-BREACH open+
//   mergedInto 48h (breached) / BREACH open 48h (breached) /
//   RESOLVED resolved / CLOSED closed.
// Pre-fix: V412-0 + V412-0b (version) + V412-0c (marker absent) +
// V412-5 + V412-5b + V412-6 + V412-6b (cards count hidden) fail = 5/12.
// Post-fix pre-bump: 10/12 (only V412-0 + V412-0b — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323, PROFILE fresh, EXPECTED_VER (4.12).
// Writes v412-results.json + v412-console.log
// Usage: EXPECTED_VER=4.12 bash v2/driver/run-one.sh v412 check-v412.js profile-v412
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v412');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.12';
const LOG = OUT + '/v412-console.log';
const JSON_OUT = OUT + '/v412-results.json';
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
const FIX = [
  { id: 'T-V412-ARCH-OPEN', code: 'T-V412-ARCH-OPEN', status: 'open', archived: true, assignee: OP1, ageH: 1 },
  { id: 'T-V412-OPEN', code: 'T-V412-OPEN', status: 'open', assignee: OP1, ageH: 1 },
  { id: 'T-V412-MERGED-OPEN', code: 'T-V412-MERGED-OPEN', status: 'open', mergedInto: 'T-V412-OPEN', assignee: OP1, ageH: 1 },
  { id: 'T-V412-ARCH-RESOLVED', code: 'T-V412-ARCH-RESOLVED', status: 'resolved', archived: true, assignee: OP1, ageH: 1 },
  { id: 'T-V412-MERGED-CLOSED', code: 'T-V412-MERGED-CLOSED', status: 'closed', mergedInto: 'T-V412-OPEN', assignee: OP1, ageH: 1 },
  { id: 'T-V412-ARCH-BREACH', code: 'T-V412-ARCH-BREACH', status: 'open', archived: true, assignee: OP1, ageH: 48 },
  { id: 'T-V412-MERGED-BREACH', code: 'T-V412-MERGED-BREACH', status: 'open', mergedInto: 'T-V412-OPEN', assignee: OP1, ageH: 48 },
  { id: 'T-V412-BREACH', code: 'T-V412-BREACH', status: 'open', assignee: OP1, ageH: 48 },
  { id: 'T-V412-RESOLVED', code: 'T-V412-RESOLVED', status: 'resolved', assignee: OP1, ageH: 1 },
  { id: 'T-V412-CLOSED', code: 'T-V412-CLOSED', status: 'closed', assignee: OP1, ageH: 1 },
];
async function pageState() {
  return evj(`(function(){
    renderTicketKpis(); renderTicketStatusSummary(); ticketRegionView = 'region'; renderTicketRegionBox();
    var fa = function(txt){ var out=[], cur=''; String(txt||'').split('').forEach(function(c){ var k=c.charCodeAt(0); var d=(k>=0x6f0&&k<=0x6f9)?k-0x6f0:(k>=48&&k<=57)?k-48:-1; if(d>=0){cur+=d;}else if(cur){out.push(parseInt(cur,10));cur='';} }); if(cur)out.push(parseInt(cur,10)); return out; };
    var num = function(sel){ var el = document.querySelector(sel); if (!el) return -1; var nEl = el.querySelector('.k-n'); var v = fa(nEl ? nEl.textContent : ''); return v.length ? v[0] : -1; };
    var regionSum = 0;
    document.querySelectorAll('#ticketRegionCards [data-region-card]').forEach(function(el){ var v = fa((el.querySelector('.k-n')||{}).textContent || ''); regionSum += v.length ? v[0] : 0; });
    var scoped = scopedTickets();
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openish = function(t){ return t.status === 'new' || t.status === 'open' || t.status === 'pending'; };
    var br = function(t){ return ticketSlaState(t) === 'breached'; };
    var REGIONS = ['منطقه ۱', 'منطقه ۲', 'منطقه ۳', 'منطقه ۴', 'منطقه ۵', 'منطقه ۶', 'شهرداری مرکز'];
    var cnt = function(pred, excl){ return scoped.filter(function(t){ return pred(t) && (!excl || vis(t)); }).length; };
    var st = function(status){ return function(t){ return t.status === status; }; };
    return JSON.stringify({
      kpiBacklog: num('#ticketKpis [data-kpi="queue:open"]'),
      kpiBreached: num('#ticketKpis [data-kpi="queue:breached"]'),
      sOpenQ: num('#ticketStatusSummary [data-sstat="openQ"]'),
      sDoing: num('#ticketStatusSummary [data-sstat="doing"]'),
      sResolved: num('#ticketStatusSummary [data-sstat="resolved"]'),
      sClosed: num('#ticketStatusSummary [data-sstat="closed"]'),
      sBreached: num('#ticketStatusSummary [data-sstat="breached"]'),
      regionSum: regionSum,
      openList: ticketOpenList().length,
      backlogExcl: cnt(openish, true), backlogIncl: cnt(openish, false),
      breachExcl: cnt(br, true), breachIncl: cnt(br, false),
      doingExcl: cnt(st('open'), true), doingIncl: cnt(st('open'), false),
      resolvedExcl: cnt(st('resolved'), true), resolvedIncl: cnt(st('resolved'), false),
      closedExcl: cnt(st('closed'), true), closedIncl: cnt(st('closed'), false),
      regionExcl: scoped.filter(function(t){ return openish(t) && vis(t) && REGIONS.indexOf(ticketRegion(t)) >= 0; }).length,
      regionIncl: scoped.filter(function(t){ return openish(t) && REGIONS.indexOf(ticketRegion(t)) >= 0; }).length
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V412-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.12-TICKETPAGE-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m397: cnt('v3.97-DOUBLE-BREACH-FIRST-GUARD'), m398: cnt('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD'),
    m400: cnt('v4.00-FIRST-BREACH-LATE-FIRST-GUARD'), m401: cnt('v4.01-BREACH-FIRST-LATE-GUARD'),
    m403: cnt('v4.03-FOLLOWUP-NOTIF'), m404: cnt('v4.04-FIRST-WARN-BREACH-GUARD'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m364: cnt('v3.64-FIRST-BREACH-NOTIF'),
    m367: cnt('v3.67-FIRST-WARN'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
    m379: cnt('v3.79-CLOSED-BREACH-NOTIF'), m382: cnt('v3.82-CLOSED-RESOLVED-BREACH-NOTIF'),
    m395: cnt('v3.95-REOPEN-OPEN-BREACH-GUARD'), m388: cnt('v3.88-REOPEN-BREACH-GUARD'), m406: cnt('v4.06-RESOLVE-WARN-BREACH-GUARD'),
    m389: cnt('v3.89-REOPEN-FIRST-BREACH-GUARD'), m376: cnt('v3.76-LATE-FIRST-NOTIF'), m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'), m410: cnt('v4.10-DASH-ARCHIVED-SKIP'),
  };
  const exp = { m397: 5, m398: 4, m400: 1, m401: 2, m403: 1, m404: 2, m362: 10, m364: 9, m367: 2, m377: 9, m379: 10, m382: 11, m395: 4, m388: 9, m389: 8, m376: 7, m406: 1, m407: 1, m409: 1, m410: 1 };
  check('V412-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (incl. v4.07/v4.09/v4.10 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V412-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const markerCount = cnt(marker);
  const sliceOf = function(fn, nextFn){ const i = tpl.indexOf('function ' + fn + '('); const j = nextFn ? tpl.indexOf('function ' + nextFn + '(', i) : i + 400; return (i >= 0 && j > i) ? tpl.slice(i, j) : ''; };
  const kpiSlice = sliceOf('ticketKpis', 'ticketListHtml');
  const openSlice = sliceOf('ticketOpenList', 'renderTicketRegionBox');
  const sumSlice = sliceOf('renderTicketStatusSummary', 'renderTicketKpis');
  const guardIn = function(slice, key){ const i = slice.indexOf(key); if (i < 0) return false; const line = slice.slice(i, slice.indexOf('\n', i)); return line.indexOf('!t.archived') >= 0 && line.indexOf('!t.mergedInto') >= 0; };
  const guardLines = guardIn(kpiSlice, 'const backlog') && guardIn(kpiSlice, 'const breached') && guardIn(openSlice, 'function ticketOpenList') &&
    ['openQ', 'doing', 'resolved', 'closed', 'breached'].every(function(k){ return guardIn(sumSlice, "key: '" + k + "'"); });
  const histUntouched = ['const week', 'const withFirst', 'const solved', 'const done'].every(function(k){ const i = kpiSlice.indexOf(k); if (i < 0) return false; const line = kpiSlice.slice(i, kpiSlice.indexOf('\n', i)); return line.indexOf('archived') < 0 && line.indexOf('mergedInto') < 0; });
  check('V412-0c marker v4.12-TICKETPAGE-ARCHIVED-SKIP once in template, inside ticketKpis; backlog/breached + ticketOpenList + all 5 status-summary lines carry !t.archived && !t.mergedInto; week/withFirst/solved/done untouched', markerCount === 1 && kpiSlice.indexOf(marker) >= 0 && guardLines && histUntouched, 'markerTpl=' + markerCount + ' guardLines=' + guardLines + ' histUntouched=' + histUntouched);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V412-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V412-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V412-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v412 (' + d.id + ')', desc: 'فیکسچر درایور v412', type: 'incident', categoryId: 'tc-saman', topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [] };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
      if (d.status === 'pending') base.pendingSince = created;
      if (d.status === 'resolved' || d.status === 'closed') { base.firstResponseAt = created; base.resolvedAt = new Date(now - (d.ageH || 1) * 3600000 + 1800000).toISOString(); }
      if (d.status === 'closed') base.closedAt = base.resolvedAt;
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.resolvedAt = base.resolvedAt || ''; t.closedAt = base.closedAt || ''; t.firstResponseAt = base.firstResponseAt || ''; t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.pendingSince = base.pendingSince || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', inScope: inScopeTicket(t)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V412-4 fixtures: 10 tickets on the server — ARCH-OPEN/OPEN/MERGED-OPEN, ARCH-RESOLVED/MERGED-CLOSED, ARCH-BREACH/MERGED-BREACH/BREACH 48h breached, RESOLVED/CLOSED; all in supervisor scope', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.inScope === true && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const ds = await pageState();
  check('V412-5 THE BUG: ticket-page KPI backlog + breached cards count only visible tickets — cards == scoped excl archived/merged (pre-fix cards == incl: backlog >=4 higher ARCH-OPEN+MERGED-OPEN+ARCH-BREACH+MERGED-BREACH, breached >=2 higher)', ds.kpiBacklog === ds.backlogExcl && ds.backlogIncl >= ds.backlogExcl + 4 && ds.kpiBreached === ds.breachExcl && ds.breachIncl >= ds.breachExcl + 2, JSON.stringify(ds));
  check('V412-5b status-summary openQ/doing/resolved/closed/breached all exclude archived/merged (pre-fix all == incl: openQ/doing >=4 higher, resolved/closed >=1 higher, breached >=2 higher)', ds.sOpenQ === ds.backlogExcl && ds.sDoing === ds.doingExcl && ds.doingIncl >= ds.doingExcl + 4 && ds.sResolved === ds.resolvedExcl && ds.resolvedIncl >= ds.resolvedExcl + 1 && ds.sClosed === ds.closedExcl && ds.closedIncl >= ds.closedExcl + 1 && ds.sBreached === ds.breachExcl, JSON.stringify(ds));
  check('V412-6 ticketOpenList + region cards sum exclude archived/merged open tickets (pre-fix both == incl, >=4 higher)', ds.openList === ds.backlogExcl && ds.regionSum === ds.regionExcl && ds.regionIncl >= ds.regionExcl + 4, JSON.stringify(ds));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V412-ARCH-OPEN'; });
    if (a) { a.archived = false; delete a.archivedAt; a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ds2 = await pageState();
  check('V412-6b unarchive ARCH-OPEN: KPI backlog + status openQ/doing + openList + region sum each rise by exactly 1 and again equal the visible counts; resolved/closed/breached unchanged', ds2.kpiBacklog === ds.kpiBacklog + 1 && ds2.kpiBacklog === ds2.backlogExcl && ds2.sOpenQ === ds.sOpenQ + 1 && ds2.sDoing === ds.sDoing + 1 && ds2.openList === ds.openList + 1 && ds2.regionSum === ds.regionSum + 1 && ds2.sResolved === ds.sResolved && ds2.sClosed === ds.sClosed && ds2.kpiBreached === ds.kpiBreached && ds2.sBreached === ds.sBreached, 'before=' + JSON.stringify(ds) + ' after=' + JSON.stringify(ds2));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V412-ARCH-OPEN'; });
    if (a) { a.archived = true; a.archivedAt = new Date().toISOString(); a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V412-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
