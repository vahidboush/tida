// check-v424.js — v4.24 drivercheck (marker v4.24-TOPO-ARCHIVED-SKIP):
// the map node floating card «تیکت‌های باز» (topoNodeTickets, defined
// twice in the template — the second definition wins) still listed and
// counted archived tickets (hidden from the list unless show-archived
// is checked, ticketFilteredList) and merged duplicates as open queue
// work for a person/category/server/access/group/role/unit node —
// unlike the SLA sweep (v4.07), nav badge (v4.09), dashboard cards
// (v4.10), ticket-page counts (v4.12), my-tasks (v4.13), unified
// report (v4.15), urgent badge (v4.16), operator performance (v4.18),
// my-tickets widget (v4.19), ticket list (v4.21) and chat view
// (v4.24). So a node card promised more open tickets than the visible
// queue holds and archiving/merging never lowered it. The fix requires
// !t.archived && !t.mergedInto in rel() of BOTH definitions; history
// (show-archived list) stays complete. Unarchiving counts again.
// HARNESS: supervisor login, fixtures saved to the server, timers
// stopped, then OP1 login; topoNodeTickets person/category lists +
// rendered card HTML compared with the visible counts.
// Pre-fix: V424-0c/5/6/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.24).
// Writes v424-results.json + v424-console.log
// Usage: EXPECTED_VER=4.24 bash v2/driver/run-one.sh v424 check-v424.js profile-v424
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v424');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.24';
const LOG = OUT + '/v424-console.log';
const JSON_OUT = OUT + '/v424-results.json';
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
  { id: 'T-V424-VIS-OPEN', status: 'open', assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V424-ARCH-OPEN', status: 'open', archived: true, assignee: 'ME', ageH: 1, firstH: 0.5, requester: RQ_A },
  { id: 'T-V424-MERGED-OPEN', status: 'open', mergedInto: 'T-V424-VIS-OPEN', assignee: 'ME', ageH: 1, requester: RQ_A },
  { id: 'T-V424-ARCH-NEW', status: 'new', archived: true, assignee: 'ME', ageH: 1, requester: RQ_A },
  { id: 'T-V424-VIS-CLOSED', status: 'closed', assignee: 'ME', ageH: 30, firstH: 0.5, closedH: 29, requester: RQ_A },
  { id: 'T-V424-C-NEW', status: 'new', assignee: 'OP2', ageH: 1, requester: RQ_B },
  { id: 'T-V424-C-OPEN', status: 'open', assignee: 'OP2', ageH: 1, firstH: 0.5, requester: RQ_B },
];
async function topoState() {
  return evj(`(function(){
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = false;
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='';
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openSt = function(t){ return ['new','open','pending'].indexOf(t.status) >= 0; };
    var scoped = scopedTickets();
    var personMine = scoped.filter(function(t){ return openSt(t) && (t.assigneeId === ${J(OP1)} || t.requesterId === ${J(OP1)}); });
    var catMine = scoped.filter(function(t){ return openSt(t) && t.categoryId === ${J(CAT)}; });
    var ctrlMine = scoped.filter(function(t){ return openSt(t) && (t.assigneeId === ${J(OP2)} || t.requesterId === ${J(OP2)}); });
    var personList = topoNodeTickets({kind:'person', dataId:${J(OP1)}});
    var catList = topoNodeTickets({kind:'category', dataId:${J(CAT)}});
    var ctrlList = topoNodeTickets({kind:'person', dataId:${J(OP2)}});
    var cardHtml = topoCardTicketsHtml({kind:'person', dataId:${J(OP1)}});
    var codes = function(l){ return l.map(function(t){ return t.code; }); };
    var hiddenListCodes = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = true;
    var shownListCodes = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = false;
    return JSON.stringify({
      person: { list: personList.length, codes: codes(personList), visOpen: personMine.filter(vis).length, allOpen: personMine.length, hiddenOpen: personMine.filter(function(t){ return !vis(t); }).length },
      cat: { list: catList.length, codes: codes(catList), visOpen: catMine.filter(vis).length, allOpen: catMine.length, hiddenOpen: catMine.filter(function(t){ return !vis(t); }).length },
      ctrl: { list: ctrlList.length, codes: codes(ctrlList), visOpen: ctrlMine.filter(vis).length, allOpen: ctrlMine.length, hiddenOpen: ctrlMine.filter(function(t){ return !vis(t); }).length },
      cardHtml: cardHtml, hiddenListCodes: hiddenListCodes, shownListCodes: shownListCodes
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V424-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.24-TOPO-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m362: 10, m377: 9 };
  check('V424-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07/v4.09/v4.10/v4.12/v4.13/v4.15/v4.16/v4.18/v4.19/v4.21/v4.22 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V424-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const topoParts = tpl.split('function topoNodeTickets(').slice(1);
  check('V424-0c marker v4.24-TOPO-ARCHIVED-SKIP once in template; both topoNodeTickets definitions gate archived/mergedInto', cnt(marker) === 1 && topoParts.length === 2 && topoParts.every(p => p.slice(0, 900).indexOf('t.archived || t.mergedInto') >= 0), 'markerTpl=' + cnt(marker) + ' defs=' + topoParts.length);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V424-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V424-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V424-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var createdMs = now - (d.ageH || 1) * 3600000;
      var created = new Date(createdMs).toISOString();
      var at = function(h){ return h === undefined ? '' : new Date(createdMs + h * 3600000).toISOString(); };
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: 'تیکت تستی v424 (' + d.id + ')', desc: 'فیکسچر درایور v424', type: 'incident', categoryId: ${J(CAT)}, topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [], history: [], firstResponseAt: at(d.firstH), resolvedAt: '', closedAt: at(d.closedH) };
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
  check('V424-4 fixtures: 7 tickets on the server (OP1 visible/archived/merged open + archived new + visible closed, OP2 visible new/open control)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === (d.assignee === 'ME' ? OP1 : OP2) && f.requesterId === d.requester && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const op = await loginAs(OP1, '1234', 'op');
  note('OP1 login: ' + JSON.stringify(op));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await sleep(800);
  const st = await topoState();
  check('V424-5 THE BUG: topoNodeTickets person + category open lists equal the visible open counts (hidden-open >=3 excluded, OP2 control counted)', op.accountId === OP1 && st.person.list === st.person.visOpen && st.person.hiddenOpen >= 3 && st.person.allOpen === st.person.visOpen + st.person.hiddenOpen && st.cat.list === st.cat.visOpen && st.cat.hiddenOpen >= 3 && st.ctrl.list === st.ctrl.visOpen && st.ctrl.visOpen >= 2 && st.person.codes.indexOf('T-V424-ARCH-OPEN') < 0 && st.person.codes.indexOf('T-V424-MERGED-OPEN') < 0 && st.person.codes.indexOf('T-V424-ARCH-NEW') < 0 && st.person.codes.indexOf('T-V424-VIS-CLOSED') < 0, JSON.stringify({person: st.person, cat: st.cat, ctrl: st.ctrl}));
  const faDigits = n => String(n).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  check('V424-6 rendered node card: «تیکت‌های باز (N)» shows the visible count and no archived/merged fixture row', st.cardHtml.indexOf('تیکت‌های باز (' + faDigits(st.person.visOpen) + ')') >= 0 && st.cardHtml.indexOf('T-V424-ARCH-OPEN') < 0 && st.cardHtml.indexOf('T-V424-MERGED-OPEN') < 0 && st.cardHtml.indexOf('T-V424-ARCH-NEW') < 0, st.cardHtml.slice(0, 300));
  check('V424-7 history untouched: show-archived list still carries archived/merged fixtures; unchecked list hides them', st.shownListCodes.indexOf('T-V424-ARCH-OPEN') >= 0 && st.shownListCodes.indexOf('T-V424-MERGED-OPEN') >= 0 && st.shownListCodes.indexOf('T-V424-ARCH-NEW') >= 0 && st.hiddenListCodes.indexOf('T-V424-ARCH-OPEN') < 0 && st.hiddenListCodes.indexOf('T-V424-MERGED-OPEN') < 0, 'shown=' + st.shownListCodes.length + ' hidden=' + st.hiddenListCodes.length);
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V424-ARCH-OPEN'; }); if (t) t.archived = false; return 'ok'; })()`);
  const st2 = await topoState();
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V424-ARCH-OPEN'; }); if (t) t.archived = true; return 'ok'; })()`);
  const st3 = await topoState();
  check('V424-8 unarchiving ARCH-OPEN adds exactly one to the person node list; re-archiving removes it again', st2.person.list === st.person.list + 1 && st2.person.visOpen === st.person.visOpen + 1 && st3.person.list === st.person.list, 'before=' + st.person.list + ' unarchived=' + st2.person.list + ' rearchived=' + st3.person.list);
  check('V424-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
