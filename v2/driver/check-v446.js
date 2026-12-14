// check-v446.js — v4.46 drivercheck (marker v4.46-TIMELINE-ARCHIVED-SKIP):
// the person timeline (chat thread) still listed archived tickets
// (hidden from the list unless show-archived is checked,
// ticketFilteredList) and merged duplicates — personTimelineEvents
// had no hidden-ticket guard, so opening a conversation showed the
// archived/merged ticket events, their messages and referral
// entries, counted them in the timeline summary KPIs, exported
// them in the timeline CSV and even offered inline refer /
// pending-ablagh actions on them, unlike the chat row itself
// (v4.22 open count, v4.43 preview) and every queue surface in the
// archived-skip series. The fix applies the same show-archived
// toggle as the ticket list inside personTimelineEvents; a closed
// visible ticket still shows (history), unarchiving shows again,
// and checking show-archived reveals the full history.
// HARNESS: supervisor login, fixtures saved to the server (own
// requester U-P024), timers stopped, personTimelineEvents() and
// renderPersonTimeline() read by hand. Pre-fix: V446-0c/5/6/7 fail
// (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (4.45 pre-bump, 4.46 post-bump).
// Writes v446-results.json + v446-console.log
// Usage: EXPECTED_VER=4.46 bash v2/driver/run-one.sh v446 check-v446.js profile-v446
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v446');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.45';
const LOG = OUT + '/v446-console.log';
const JSON_OUT = OUT + '/v446-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op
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
  { id: 'T-V446-VIS-OPEN', title: 'ZZV446 تیکت تستی', status: 'open', assignee: 'ME', ageH: 0.5, requester: RQ_A },
  { id: 'T-V446-ARCH-OPEN', title: 'ZZV446 تیکت تستی', status: 'open', archived: true, assignee: 'ME', ageH: 0.1, requester: RQ_A },
  { id: 'T-V446-MERGED-OPEN', title: 'ZZV446 تیکت تستی', status: 'open', mergedInto: 'T-V446-VIS-OPEN', assignee: 'ME', ageH: 0.2, requester: RQ_A },
  { id: 'T-V446-VIS-CLOSED', title: 'ZZV446 تیکت تستی', status: 'closed', assignee: 'ME', ageH: 120, requester: RQ_A },
  { id: 'T-V446-ARCH-PENDING', title: 'ZZV446 تیکت تستی', status: 'pending', archived: true, assignee: 'ME', ageH: 0.3, requester: RQ_A },
];
const tlState = () => evj(`(function(){
  window.v2InitArchiveToggle();
  var p = ticketPersonById(${J(RQ_A)});
  var evs = p ? personTimelineEvents(p) : [];
  var fix = evs.filter(function(e){ return (e.reg || '').indexOf('T-V446-') === 0; });
  var byKind = {};
  fix.forEach(function(e){ (byKind[e.kind] = byKind[e.kind] || []).push(e.reg); });
  Object.keys(byKind).forEach(function(k){ byKind[k].sort(); });
  return JSON.stringify({person: !!p, fix: fix.map(function(e){ return e.kind + ':' + e.reg; }), byKind: byKind});
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V446-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.46-TIMELINE-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
    m410: cnt('v4.10-DASH-ARCHIVED-SKIP'), m412: cnt('v4.12-TICKETPAGE-ARCHIVED-SKIP'), m413: cnt('v4.13-MYTASKS-ARCHIVED-SKIP'), m415: cnt('v4.15-REPORT-ARCHIVED-SKIP'), m416: cnt('v4.16-URGENT-ARCHIVED-SKIP'), m418: cnt('v4.18-PERF-ARCHIVED-SKIP'), m419: cnt('v4.19-MYWIDGET-ARCHIVED-SKIP'), m421: cnt('v4.21-LIST-MERGED-SKIP'), m422: cnt('v4.22-CHAT-ARCHIVED-SKIP'), m424: cnt('v4.24-TOPO-ARCHIVED-SKIP'), m425: cnt('v4.25-SEARCH-ARCHIVED-SKIP'), m427: cnt('v4.27-DUP-ARCHIVED-SKIP'), m428: cnt('v4.28-AUTOTICKET-ARCHIVED-SKIP'), m430: cnt('v4.30-MERGE-ARCHIVED-GUARD'), m431: cnt('v4.31-NOTIF-ARCHIVED-SKIP'), m433: cnt('v4.33-SETUPTICKET-ARCHIVED-SKIP'), m434: cnt('v4.34-SERVER-ARCHIVED-SKIP'), m436: cnt('v4.36-DETAIL-ARCHIVED-SKIP'), m437: cnt('v4.37-PERF-CLOSED-ARCHIVED-SKIP'), m439: cnt('v4.39-KPI-ARCHIVED-SKIP'), m440: cnt('v4.40-AUTOCLOSE-ARCHIVED-SKIP'), m442: cnt('v4.42-REASSIGN-ARCHIVED-SKIP'), m443: cnt('v4.43-CHATPREVIEW-ARCHIVED-SKIP'), m445: cnt('v4.45-MAPEDGE-ARCHIVED-SKIP'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
  };
  const exp = { m407: 1, m409: 1, m410: 1, m412: 1, m413: 1, m415: 1, m416: 1, m418: 1, m419: 1, m421: 1, m422: 1, m424: 1, m425: 1, m427: 1, m428: 1, m430: 1, m431: 1, m433: 1, m434: 1, m436: 1, m437: 1, m439: 1, m440: 1, m442: 1, m443: 1, m445: 1, m362: 10, m377: 9 };
  check('V446-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (v4.07..v4.45 archived-skip 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V446-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const guard1 = "const showArchivedTl = !!((document.getElementById('v2ShowArchived') || {}).checked);";
  const guard2 = '.filter(t => showArchivedTl || (!t.archived && !t.mergedInto));';
  check('V446-0c marker v4.46-TIMELINE-ARCHIVED-SKIP once in template; personTimelineEvents honours the show-archived toggle', cnt(marker) === 1 && cnt(guard1) === 1 && cnt(guard2) === 1, 'markerTpl=' + cnt(marker) + ' guard1=' + cnt(guard1) + ' guard2=' + cnt(guard2));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V446-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V446-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V446-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.id, title: d.title, desc: 'فیکسچر درایور v446', type: 'incident', categoryId: 'tc-v446', topicId: '', priority: 'medium', status: d.status, requesterId: d.requester, assigneeId: d.assignee === 'ME' ? ${J(OP1)} : ${J(OP2)}, createdAt: created, updatedAt: created, messages: [{ ts: created, text: 'ZZV446-MSG-' + d.id, author: 'تست' }], history: [{ ts: created, text: 'ارجاع شد: تست ZZV446', actor: 'تست' }], firstResponseAt: created, resolvedAt: '', closedAt: d.status === 'closed' ? created : '' };
      if (d.archived) { base.archived = true; base.archivedAt = created; }
      if (d.mergedInto) { base.mergedInto = d.mergedInto; }
      if (!t) { tickets.push(normalizeTicket(base)); }
      else { Object.keys(base).forEach(function(k){ t[k] = base[k]; }); t.archived = !!base.archived; t.mergedInto = base.mergedInto || ''; t.slaResolveDue = ''; t.slaPausedMs = 0; }
    });
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = false;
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
  check('V446-4 fixtures: 5 tickets on the server (VIS-OPEN/VIS-CLOSED visible, ARCH-OPEN/ARCH-PENDING archived, MERGED-OPEN mergedInto VIS-OPEN)', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    const wantAssignee = d.assignee === 'ME' ? OP1 : OP2;
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.assigneeId === wantAssignee && f.requesterId === d.requester && f.title === d.title && sv.found === true && sv.status === d.status && sv.archived === !!d.archived && sv.mergedInto === (d.mergedInto || '') && sv.assigneeId === wantAssignee;
  }), 'local=' + JSON.stringify(fx) + ' server=' + JSON.stringify(srvFx));
  const a = await tlState();
  check('V446-5 THE BUG: timeline events (ticket/message/refer) come from visible tickets only (VIS-OPEN + VIS-CLOSED; ARCH-OPEN/ARCH-PENDING/MERGED-OPEN excluded, closed visible still shows)', a.person && JSON.stringify(a.byKind.ticket || []) === JSON.stringify(['T-V446-VIS-CLOSED', 'T-V446-VIS-OPEN']) && JSON.stringify(a.byKind.message || []) === JSON.stringify(['T-V446-VIS-CLOSED', 'T-V446-VIS-OPEN']) && JSON.stringify(a.byKind.refer || []) === JSON.stringify(['T-V446-VIS-CLOSED', 'T-V446-VIS-OPEN']), JSON.stringify(a));
  const rendered = await evj(`(function(){
    renderPersonTimeline(${J(RQ_A)});
    var body = document.getElementById('personTimelineBody').innerHTML;
    return JSON.stringify({
      visOpen: body.indexOf('T-V446-VIS-OPEN') >= 0,
      visClosed: body.indexOf('T-V446-VIS-CLOSED') >= 0,
      archOpen: body.indexOf('T-V446-ARCH-OPEN') >= 0,
      archPending: body.indexOf('T-V446-ARCH-PENDING') >= 0,
      merged: body.indexOf('T-V446-MERGED-OPEN') >= 0,
      archMsg: body.indexOf('ZZV446-MSG-T-V446-ARCH-OPEN') >= 0,
      mergedMsg: body.indexOf('ZZV446-MSG-T-V446-MERGED-OPEN') >= 0
    });
  })()`);
  check('V446-6 rendered timeline thread shows visible fixture tickets only (no archived/merged codes or messages)', rendered.visOpen && rendered.visClosed && !rendered.archOpen && !rendered.archPending && !rendered.merged && !rendered.archMsg && !rendered.mergedMsg, JSON.stringify(rendered));
  await ev(`(function(){ var t = tickets.find(function(x){ return x.id === 'T-V446-ARCH-OPEN'; }); if (t) { t.archived = false; delete t.archivedAt; } return 'ok'; })()`);
  const c = await tlState();
  check('V446-7 unarchiving ARCH-OPEN shows its timeline events again; MERGED-OPEN and ARCH-PENDING still excluded', JSON.stringify(c.byKind.ticket || []) === JSON.stringify(['T-V446-ARCH-OPEN', 'T-V446-VIS-CLOSED', 'T-V446-VIS-OPEN']) && c.fix.every(function(x){ return x.indexOf('MERGED') < 0 && x.indexOf('ARCH-PENDING') < 0; }), JSON.stringify(c));
  const hist = await evj(`(function(){
    window.v2InitArchiveToggle();
    var cb = document.getElementById('v2ShowArchived');
    if (cb) cb.checked = true;
    var p = ticketPersonById(${J(RQ_A)});
    var shown = personTimelineEvents(p).filter(function(e){ return e.kind === 'ticket' && (e.reg || '').indexOf('T-V446-') === 0; }).map(function(e){ return e.reg; }).sort();
    ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; ticketDateFrom=''; ticketDateTo=''; ticketUnitFilter=''; ticketRegionFilter=''; ticketQueue='all';
    var q=document.getElementById('ticketQ'); if (q) q.value='';
    var shownList = ticketFilteredList().map(function(t){ return t.code; });
    if (cb) cb.checked = false;
    var hiddenList = ticketFilteredList().map(function(t){ return t.code; });
    return JSON.stringify({shown: shown, shownList: shownList, hiddenList: hiddenList});
  })()`);
  check('V446-8 show-archived history still carries all 5 fixture tickets in the timeline and the list; unchecked hides MERGED-OPEN/ARCH-PENDING from the list (history untouched)', JSON.stringify(hist.shown) === JSON.stringify(['T-V446-ARCH-OPEN', 'T-V446-ARCH-PENDING', 'T-V446-MERGED-OPEN', 'T-V446-VIS-CLOSED', 'T-V446-VIS-OPEN']) && hist.shownList.indexOf('T-V446-MERGED-OPEN') >= 0 && hist.shownList.indexOf('T-V446-ARCH-PENDING') >= 0 && hist.hiddenList.indexOf('T-V446-MERGED-OPEN') < 0 && hist.hiddenList.indexOf('T-V446-ARCH-PENDING') < 0, 'shown=' + JSON.stringify(hist.shown));
  check('V446-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
