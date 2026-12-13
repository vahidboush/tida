// check-v436.js — v4.36 drivercheck (marker v4.36-DETAIL-ARCHIVED-SKIP):
// the user-detail tickets pane (renderUserDetail, #udPane-tickets) and
// the delivery-detail tickets pane (renderDelivDetail, #ddPane-tickets)
// listed every ticket of that requester / linked to that delivery,
// including archived tickets (hidden from the ticket list unless
// show-archived is checked, ticketFilteredList) and merged duplicates
// (mergedInto stays set), unlike the server related-tickets lists
// (v4.34) and every queue/count surface in the archived-skip series.
// The fix adds !t.archived && !t.mergedInto to both pane filters;
// closed visible tickets still list (related history), and
// unarchiving lists the ticket again.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, then OP1 login; renderUserDetail/renderDelivDetail called
// directly. Pre-fix: V436-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.35 pre-bump, 4.36 post-bump).
// Writes v436-results.json + v436-console.log
// Usage: EXPECTED_VER=4.36 bash v2/driver/run-one.sh v436 check-v436.js profile-v436
// Usage: EXPECTED_VER=4.36 bash v2/driver/run-one.sh v436 check-v436.js profile-v436
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v436');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.35';
const LOG = OUT + '/v436-console.log';
const JSON_OUT = OUT + '/v436-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op
const CAT = 'tc-software';
const DELIVID = 'D-V436'; // fixture delivery the tickets link to
const RQ_A = 'U-P024'; // requester of the OP1 fixtures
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
    return JSON.stringify({found:true, status:d.status||'', archived:!!d.archived, mergedInto:d.mergedInto||''});
  })()`);
}
const FIX = [
  { id: 'T-V436-VIS', title: 'ZZV436 تیکت تستی', status: 'open', deliv: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V436-ARCH', title: 'ZZV436 تیکت تستی', status: 'open', deliv: true, archived: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V436-MERGED', title: 'ZZV436 تیکت تستی', status: 'closed', deliv: true, mergedInto: 'T-V436-VIS', assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V436-CLOSED', title: 'ZZV436 تیکت تستی', status: 'closed', deliv: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V436-OTHER', title: 'ZZV436 تیکت تستی', status: 'open', assignee: 'ME', ageH: 1, firstH: 0.5, requester: 'U-P025' },
];
const detailState = () => evj(`(function(){
  currentUserId = ${J(RQ_A)}; userDetailList = [${J(RQ_A)}]; renderUserDetail();
  var user = Array.prototype.map.call(document.querySelectorAll('#udPane-tickets [data-t]'), function(a){ return a.dataset.t; });
  currentDelivId = ${J(DELIVID)}; delivDetailList = [${J(DELIVID)}]; renderDelivDetail();
  var deliv = Array.prototype.map.call(document.querySelectorAll('#ddPane-tickets [data-t]'), function(a){ return a.dataset.t; });
  var ids = ${J(FIX.map(f => f.id))};
  return JSON.stringify({user: user, deliv: deliv,
    hasUser: ids.map(function(id){ return user.indexOf(id) >= 0; }),
    hasDeliv: ids.map(function(id){ return deliv.indexOf(id) >= 0; })});
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V436-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.36-DETAIL-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m362: 10, m377: 9 };
  check('V436-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.34 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V436-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const uGuard = 'tickets.filter(t => t.requesterId === u.id && !t.archived && !t.mergedInto)';
  const dGuard = 'tickets.filter(t => t.assetRef && t.assetRef.delivId === r.id && !t.archived && !t.mergedInto)';
  const uRaw = tpl.split('tickets.filter(t => t.requesterId === u.id)').length - 1;
  const dRaw = tpl.split('tickets.filter(t => t.assetRef && t.assetRef.delivId === r.id)').length - 1;
  check('V436-0c marker v4.36-DETAIL-ARCHIVED-SKIP once in template; both detail tickets-pane filters exclude archived/merged', cnt(marker) === 1 && cnt(uGuard) === 1 && cnt(dGuard) === 1 && uRaw === 0 && dRaw === 0, 'markerTpl=' + cnt(marker) + ' uGuard=' + cnt(uGuard) + ' dGuard=' + cnt(dGuard) + ' uRaw=' + uRaw + ' dRaw=' + dRaw);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V436-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V436-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V436-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    if (!deliveries.find(function(x){ return x.id === ${J(DELIVID)}; })) deliveries.push(normalizeDelivery({ id: ${J(DELIVID)}, firstName: 'ZZV436', lastName: 'تحویل تستی', nationalId: '0000000436', unit: 'تست', items: [] }));
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 1) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v436', type: 'incident', categoryId: d.cat || ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: '', closedAt: d.status === 'closed' ? created : '' };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) { base.mergedInto = d.mergedInto; }
      if (d.deliv) { base.assetRef = { delivId: ${J(DELIVID)}, itemId: 'IT-V436', label: 'ZZV436 قلم تستی' }; }
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.assetRef = base.assetRef || null; t.slaResolveDue = ''; t.slaPausedMs = 0; }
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
  check('V436-4 fixtures: delivery + 5 tickets on the server (VIS open linked, ARCH archived open linked, MERGED closed mergedInto VIS linked, CLOSED closed visible linked, OTHER open other-requester unlinked)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === OP1 && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '');
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const a = await detailState();
  check('V436-5 THE BUG: user-detail tickets pane lists VIS + CLOSED only (archived/merged hidden tickets not listed, other-requester OTHER excluded as before)', op.accountId === OP1 && JSON.stringify(a.hasUser) === '[true,false,false,true,false]', 'hasUser=' + JSON.stringify(a.hasUser) + ' user=' + a.user.length);
  check('V436-6 delivery-detail tickets pane lists VIS + CLOSED only, same hidden-ticket rule', JSON.stringify(a.hasDeliv) === '[true,false,false,true,false]', 'hasDeliv=' + JSON.stringify(a.hasDeliv) + ' deliv=' + a.deliv.length);
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V436-ARCH'; }); if (t) { t.archived = false; delete t.archivedAt; } return 'ok'; })()`);
  await sleep(300);
  const c = await detailState();
  check('V436-7 unarchiving ARCH lists it again in both detail panes; MERGED stays excluded', JSON.stringify(c.hasUser) === '[true,true,false,true,false]' && JSON.stringify(c.hasDeliv) === '[true,true,false,true,false]', 'hasUser=' + JSON.stringify(c.hasUser) + ' hasDeliv=' + JSON.stringify(c.hasDeliv));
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
  check('V436-8 show-archived history still carries MERGED, unchecked hides it (history untouched)', hist.shown.indexOf('T-V436-MERGED') >= 0 && hist.hidden.indexOf('T-V436-MERGED') < 0, 'shown=' + hist.shown.length + ' hidden=' + hist.hidden.length);
  check('V436-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
