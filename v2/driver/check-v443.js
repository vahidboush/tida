// check-v443.js — v4.43 drivercheck (marker v4.43-CHATPREVIEW-ARCHIVED-SKIP):
// the ticket chat conversation row still took its last-activity
// preview text and timestamp/sort key from archived tickets (hidden
// from the list unless show-archived is checked, ticketFilteredList)
// and merged duplicates — ticketConversations accumulated lastTs over
// every ticket and renderTicketChat picked the newest ticket of the
// conversation for the preview, so a hidden ticket's message showed
// as the conversation preview and bumped it to the top, unlike the
// chat open count + fresh dot (v4.22) and every queue surface in the
// archived-skip series. The fix accumulates lastTs and picks the
// preview ticket from visible tickets only; the person timeline
// stays complete (history), unarchiving restores the preview.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, ticketConversations()/renderTicketChat() read by hand.
// Pre-fix: V443-0c/5 fail (10/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.42 pre-bump, 4.43 post-bump).
// Writes v443-results.json + v443-console.log
// Usage: EXPECTED_VER=4.43 bash v2/driver/run-one.sh v443 check-v443.js profile-v443
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v443');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.42';
const LOG = OUT + '/v443-console.log';
const JSON_OUT = OUT + '/v443-results.json';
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
  { id: 'T-V443-VIS-OPEN', title: 'ZZV443 تیکت تستی', status: 'open', assignee: 'ME', ageH: 0.5, requester: RQ_A },
  { id: 'T-V443-ARCH-OPEN', title: 'ZZV443 تیکت تستی', status: 'open', archived: true, assignee: 'ME', ageH: 0.1, requester: RQ_A },
  { id: 'T-V443-MERGED-OPEN', title: 'ZZV443 تیکت تستی', status: 'open', mergedInto: 'T-V443-VIS-OPEN', assignee: 'ME', ageH: 0.2, requester: RQ_A },
  { id: 'T-V443-VIS-CLOSED', title: 'ZZV443 تیکت تستی', status: 'closed', assignee: 'ME', ageH: 120, requester: RQ_A },
  { id: 'T-V443-ARCH-PENDING', title: 'ZZV443 تیکت تستی', status: 'pending', archived: true, assignee: 'ME', ageH: 0.3, requester: RQ_A },
];
const convState = () => evj(`(function(){
  ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
  var q=document.getElementById('ticketQ'); if (q) q.value='';
  var cq=document.getElementById('ticketChatQ'); if (cq) cq.value='';
  window.v2InitArchiveToggle();
  var cb=document.getElementById('v2ShowArchived'); if (cb) cb.checked=false;
  var conv = ticketConversations().find(function(c){ return c.person.id === ${J(RQ_A)}; });
  var mine = tickets.filter(function(t){ return t.requesterId === ${J(RQ_A)}; });
  var vis = mine.filter(function(t){ return !t.archived && !t.mergedInto; });
  var visMaxTs = '';
  vis.forEach(function(t){ [t.createdAt, t.updatedAt].concat((t.messages||[]).map(function(m){return m.ts;}), (t.history||[]).map(function(h){return h.ts;})).forEach(function(ts){ if (ts && ts > visMaxTs) visMaxTs = ts; }); });
  var lastVis = vis.slice().sort(function(a,b){ return String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||'')); })[0];
  var lastVisMsg = lastVis ? (lastVis.messages||[]).slice().sort(function(a,b){ return String(b.ts||'').localeCompare(String(a.ts||'')); })[0] : null;
  var visOpen = vis.filter(function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; }).length;
  renderTicketChat();
  var row = document.querySelector('[data-person="' + ${J(RQ_A)} + '"]');
  var arch = tickets.find(function(t){ return t.id === 'T-V443-ARCH-OPEN'; });
  return JSON.stringify({found: !!conv, lastTs: conv ? conv.lastTs : '', open: conv ? conv.open : -1, visMaxTs: visMaxTs, visOpen: visOpen, openLabel: faNum(visOpen) + ' باز', previewWant: lastVisMsg && lastVisMsg.text ? lastVisMsg.text : (lastVis ? lastVis.title : ''), archTs: arch ? arch.updatedAt : '', rowText: row ? row.textContent : ''});
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V443-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.43-CHATPREVIEW-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'), m442: cnt('v4.42-REASSIGN-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m442: 1, m362: 10, m377: 9 };
  check('V443-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.42 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V443-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard1 = 'if (!t.archived && !t.mergedInto) [t.createdAt';
  const guard2 = 'c.tickets.filter(t => !t.archived && !t.mergedInto)';
  check('V443-0c marker v4.43-CHATPREVIEW-ARCHIVED-SKIP once in template; chat lastTs + preview pick visible tickets only', cnt(marker) === 1 && cnt(guard1) === 1 && cnt(guard2) === 1, 'markerTpl=' + cnt(marker) + ' guard1=' + cnt(guard1) + ' guard2=' + cnt(guard2));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V443-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V443-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V443-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v443', type: 'incident', categoryId: d.cat || ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [{ ts: created, text: 'ZZV443-MSG-' + d.id, author: 'تست' }], history: [], firstResponseAt: created, resolvedAt: '', closedAt: d.status === 'closed' ? created : '' };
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
  check('V443-4 fixtures: 5 tickets on the server (VIS-OPEN/VIS-CLOSED visible, ARCH-OPEN/ARCH-PENDING archived, MERGED-OPEN mergedInto VIS-OPEN)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : OP2;
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const a = await convState();
  check('V443-5 THE BUG: conversation lastTs + row preview come from visible tickets only (archived ARCH-OPEN is newest overall, MERGED-OPEN second; neither message previews, lastTs is the visible max)', a.found && a.lastTs === a.visMaxTs && a.lastTs !== a.archTs && a.rowText.indexOf(a.previewWant) >= 0 && a.rowText.indexOf('ZZV443-MSG-T-V443-ARCH-OPEN') < 0 && a.rowText.indexOf('ZZV443-MSG-T-V443-MERGED-OPEN') < 0 && a.rowText.indexOf('ZZV443-MSG-T-V443-ARCH-PENDING') < 0, JSON.stringify(a));
  check('V443-6 conversation open count + row label still count visible open tickets only (v4.22 regression)', a.open === a.visOpen && a.rowText.indexOf(a.openLabel) >= 0, JSON.stringify(a));
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V443-ARCH-OPEN'; }); if (t) { t.archived = false; delete t.archivedAt; } return 'ok'; })()`);
  const c = await convState();
  check('V443-7 unarchiving ARCH-OPEN restores its preview + lastTs; MERGED-OPEN and ARCH-PENDING messages still never preview', c.lastTs === c.archTs && c.rowText.indexOf('ZZV443-MSG-T-V443-ARCH-OPEN') >= 0 && c.rowText.indexOf('ZZV443-MSG-T-V443-MERGED-OPEN') < 0 && c.rowText.indexOf('ZZV443-MSG-T-V443-ARCH-PENDING') < 0, JSON.stringify(c));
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
  check('V443-8 show-archived history still carries MERGED-OPEN and ARCH-PENDING, unchecked hides them (history untouched)', hist.shown.indexOf('T-V443-MERGED-OPEN') >= 0 && hist.shown.indexOf('T-V443-ARCH-PENDING') >= 0 && hist.hidden.indexOf('T-V443-MERGED-OPEN') < 0 && hist.hidden.indexOf('T-V443-ARCH-PENDING') < 0, 'shown=' + hist.shown.length + ' hidden=' + hist.hidden.length);
  check('V443-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
