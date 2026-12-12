// check-v425.js — v4.25 drivercheck (marker v4.25-SEARCH-ARCHIVED-SKIP):
// the header global search (globalSearchLocal) still listed and counted
// archived tickets (hidden from the list unless show-archived is
// checked, ticketFilteredList) and merged duplicates in its «تیکت‌ها (N)»
// group — unlike the SLA sweep (v4.07), nav badge (v4.09), dashboard
// cards (v4.10), ticket-page counts (v4.12), my-tasks (v4.13), unified
// report (v4.15), urgent badge (v4.16), operator performance (v4.18),
// my-tickets widget (v4.19), ticket list (v4.21), chat view (v4.22) and
// map node card (v4.24). Worse, the 5-row slice ran AFTER collecting
// hidden tickets, so archived/merged matches crowded visible tickets
// out of the results, and the group's «همه» button landed on a list
// that hides exactly those rows. The fix requires !t.archived &&
// !t.mergedInto in the ticket branch of globalSearchLocal; closed
// visible tickets still match (search is not a queue) and the
// show-archived list history stays complete. Unarchiving lists again.
// HARNESS: supervisor login, fixtures (unique ZZV425 title token) saved
// to the server, timers stopped, then OP1 login; globalSearchLocal
// results + rendered dropdown HTML compared with the visible matches.
// Pre-fix: V425-0c/5/6/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.25).
// Writes v425-results.json + v425-console.log
// Usage: EXPECTED_VER=4.25 bash v2/driver/run-one.sh v425 check-v425.js profile-v425
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v425');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.25';
const LOG = OUT + '/v425-console.log';
const JSON_OUT = OUT + '/v425-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (visible-new control requester)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const RQ_A = 'U-P024'; // requester of the OP1 fixtures
const RQ_B = 'U-P001'; // requester of the OP2 control fixtures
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
  { id: 'T-V425-VIS-OPEN', status: 'open', assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V425-ARCH-OPEN', status: 'open', archived: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V425-MERGED-OPEN', status: 'open', mergedInto: 'T-V425-VIS-OPEN', assignee: 'ME', ageH: 1, requester: RQ_A },
  { id: 'T-V425-ARCH-NEW', status: 'new', archived: true, assignee: 'ME', ageH: 1, requester: RQ_A },
  { id: 'T-V425-VIS-CLOSED', status: 'closed', assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29, requester: RQ_A },
  { id: 'T-V425-C-NEW', status: 'new', assignee: 'OP2', ageH: 1, requester: RQ_B },
  { id: 'T-V425-C-OPEN', status: 'open', assignee: 'OP2', ageH: 1, firstH: 0.5, requester: RQ_B },
];
async function searchState() {
  return evj(`(function(){
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = false;
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='';
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var match = scopedTickets().filter(function(t){ return (t.title || '').indexOf('ZZV425') >= 0; });
    var res = globalSearchLocal('ZZV425');
    var inp = document.getElementById('headLookup');
    if (inp) inp.value = 'ZZV425';
    renderGlobalSearchLocal('ZZV425');
    var box = document.getElementById('globalSearchResults');
    var html = box ? box.innerHTML : '';
    if (inp) inp.value = '';
    if (box) { box.innerHTML = ''; box.style.display = 'none'; }
    var codes = function(l){ return l.map(function(t){ return t.code; }); };
    var hiddenListCodes = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = true;
    var shownListCodes = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = false;
    return JSON.stringify({
      search: { list: res.tickets.length, codes: codes(res.tickets), visMatch: match.filter(vis).length, allMatch: match.length, hiddenMatch: match.filter(function(t){ return !vis(t); }).length },
      html: html, hiddenListCodes: hiddenListCodes, shownListCodes: shownListCodes
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V425-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.25-SEARCH-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m362: 10, m377: 9 };
  check('V425-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07/v4.09/v4.10/v4.12/v4.13/v4.15/v4.16/v4.18/v4.19/v4.21/v4.22/v4.24 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V425-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const gsParts = tpl.split('function globalSearchLocal(').slice(1);
  check('V425-0c marker v4.25-SEARCH-ARCHIVED-SKIP once in template; globalSearchLocal ticket branch gates archived/mergedInto', cnt(marker) === 1 && gsParts.length === 1 && gsParts[0].slice(0, 1400).indexOf('!t.archived && !t.mergedInto') >= 0, 'markerTpl=' + cnt(marker) + ' defs=' + gsParts.length);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V425-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V425-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V425-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 1) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: 'ZZV425 تیکت تستی (' + d.id + ')', desc: 'فیکسچر درایور v425', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: '', closedAt: at(d.closedH) };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) base.mergedInto = d.mergedInto;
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', assigneeId: t.assigneeId || '', requesterId: t.requesterId || ''} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V425-4 fixtures: 7 tickets on the server (OP1 visible/archived/merged open + archived new + visible closed, OP2 visible new/open control)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === (d.assignee === 'ME' ? OP1 : OP2) && f.requesterId === d.requester && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const st = await searchState();
  check('V425-5 THE BUG: global search ticket group equals the visible ZZV425 matches (hidden >=3 excluded, visible closed + OP2 control still found)', op.accountId === OP1 && st.search.list === st.search.visMatch && st.search.hiddenMatch >= 3 && st.search.allMatch === st.search.visMatch + st.search.hiddenMatch && st.search.codes.indexOf('T-V425-ARCH-OPEN') < 0 && st.search.codes.indexOf('T-V425-MERGED-OPEN') < 0 && st.search.codes.indexOf('T-V425-ARCH-NEW') < 0 && st.search.codes.indexOf('T-V425-VIS-OPEN') >= 0 && st.search.codes.indexOf('T-V425-VIS-CLOSED') >= 0 && st.search.codes.indexOf('T-V425-C-NEW') >= 0 && st.search.codes.indexOf('T-V425-C-OPEN') >= 0, JSON.stringify(st.search));
  const faDigits = n => String(n).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  check('V425-6 rendered dropdown: «تیکت‌ها (N)» shows the visible count and no archived/merged fixture row', st.html.indexOf('تیکت‌ها (' + faDigits(st.search.visMatch) + ')') >= 0 && st.html.indexOf('T-V425-ARCH-OPEN') < 0 && st.html.indexOf('T-V425-MERGED-OPEN') < 0 && st.html.indexOf('T-V425-ARCH-NEW') < 0, st.html.slice(0, 300));
  check('V425-7 history untouched: show-archived list still carries archived/merged fixtures; unchecked list hides them', st.shownListCodes.indexOf('T-V425-ARCH-OPEN') >= 0 && st.shownListCodes.indexOf('T-V425-MERGED-OPEN') >= 0 && st.shownListCodes.indexOf('T-V425-ARCH-NEW') >= 0 && st.hiddenListCodes.indexOf('T-V425-ARCH-OPEN') < 0 && st.hiddenListCodes.indexOf('T-V425-MERGED-OPEN') < 0, 'shown=' + st.shownListCodes.length + ' hidden=' + st.hiddenListCodes.length);
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V425-ARCH-OPEN'; }); if (t) t.archived = false; return 'ok'; })()`);
  const st2 = await searchState();
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V425-ARCH-OPEN'; }); if (t) t.archived = true; return 'ok'; })()`);
  const st3 = await searchState();
  check('V425-8 unarchiving ARCH-OPEN adds exactly one to the search group; re-archiving removes it again', st2.search.list === st.search.list + 1 && st2.search.visMatch === st.search.visMatch + 1 && st3.search.list === st.search.list, 'before=' + st.search.list + ' unarchived=' + st2.search.list + ' rearchived=' + st3.search.list);
  check('V425-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
