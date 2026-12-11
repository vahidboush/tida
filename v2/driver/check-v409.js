// check-v409.js — v4.09 drivercheck (marker v4.09-BADGE-ARCHIVED-SKIP):
// updateNotifBadges() counted EVERY scoped new/open/pending ticket in
// the nav ticketBadge — including ARCHIVED tickets (hidden from the
// list unless «نمایش بایگانی» is checked) and a MERGED duplicate that
// was reopened (mergedInto stays set; setTicketStatus('open') never
// clears it). So archiving an open ticket never lowered the badge and
// the badge number never matched the visible open queue — the same
// "hidden ticket still acts" class the sweep fix closed for SLA
// notifs. The fix adds !t.archived && !t.mergedInto to the badge count
// and refreshes badges in the archive/unarchive detail handlers (they
// only re-rendered detail+list, so the badge stayed stale until the
// next unrelated updateNotifBadges call).
// HARNESS: supervisor login, fixtures saved to the server, 5s pull +
// 60s sweep timer stopped after login, badge read from the DOM and
// compared with scopedTickets() counts computed in-page.
//   A: ARCH-OPEN archived open / B: OPEN open / C: ARCH-PEND archived
//      pending / D: MERGED-OPEN open+mergedInto / E: NEW new /
//      F: ARCH-NEW archived new.
// Pre-fix: V409-0 + V409-0b (version) + V409-0c (marker absent) +
// V409-5 + V409-6 + V409-6b (badge counts hidden tickets) fail = 6/12.
// Post-fix pre-bump: 10/12 (only V409-0 + V409-0b — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323, PROFILE fresh, EXPECTED_VER (4.09).
// Writes v409-results.json + v409-console.log
// Usage: EXPECTED_VER=4.09 bash v2/driver/run-one.sh v409 check-v409.js profile-v409
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v409');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.09';
const LOG = OUT + '/v409-console.log';
const JSON_OUT = OUT + '/v409-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (fixture assignee)
const OP2 = '2442925281'; // بهروز کریمی — role-op (roster check)
const CAT = 'tc-saman'; // first 4h, resolve 24h
const CAT2 = 'tc-training'; // first 8h, resolve 72h
const RQ = 'U-P046';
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
// Notifs mentioning one fixture ticket (by code + text fragment).
async function notifCount(code, frag) {
  return evj(`(function(){
    var list=(typeof notifs!=='undefined'?notifs:[]).filter(function(n){ return (n.text||'').indexOf(${J(code)})>=0 && (n.text||'').indexOf(${J(frag)})>=0; });
    return JSON.stringify({n:list.length, texts:list.map(function(x){ return x.text; })});
  })()`);
}
const FIX = [
  { id: 'T-V409-ARCH-OPEN', code: 'T-V409-ARCH-OPEN', status: 'open', archived: true },
  { id: 'T-V409-OPEN', code: 'T-V409-OPEN', status: 'open' },
  { id: 'T-V409-ARCH-PEND', code: 'T-V409-ARCH-PEND', status: 'pending', archived: true },
  { id: 'T-V409-MERGED-OPEN', code: 'T-V409-MERGED-OPEN', status: 'open', mergedInto: 'T-V409-OPEN' },
  { id: 'T-V409-NEW', code: 'T-V409-NEW', status: 'new' },
  { id: 'T-V409-ARCH-NEW', code: 'T-V409-ARCH-NEW', status: 'new', archived: true },
];
async function badgeState() {
  return evj(`(function(){
    updateNotifBadges();
    var tb = document.getElementById('ticketBadge');
    var txt = tb ? (tb.textContent || '') : '';
    var num = parseInt(txt.replace(/[۰-۹]/g, function(c){ return '۰۱۲۳۴۵۶۷۸۹'.indexOf(c); }), 10);
    var openish = function(t){ return t.status === 'new' || t.status === 'open' || t.status === 'pending'; };
    var scoped = scopedTickets();
    return JSON.stringify({
      badge: isNaN(num) ? -1 : num, badgeTxt: txt, display: tb ? tb.style.display : '?',
      excl: scoped.filter(function(t){ return openish(t) && !t.archived && !t.mergedInto; }).length,
      incl: scoped.filter(openish).length,
      hiddenArch: scoped.filter(function(t){ return openish(t) && (t.archived || t.mergedInto); }).length
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V409-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.09-BADGE-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m397: cnt('v3.97-DOUBLE-BREACH-FIRST-GUARD'), m398: cnt('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD'),
    m400: cnt('v4.00-FIRST-BREACH-LATE-FIRST-GUARD'), m401: cnt('v4.01-BREACH-FIRST-LATE-GUARD'),
    m403: cnt('v4.03-FOLLOWUP-NOTIF'), m404: cnt('v4.04-FIRST-WARN-BREACH-GUARD'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m364: cnt('v3.64-FIRST-BREACH-NOTIF'),
    m367: cnt('v3.67-FIRST-WARN'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
    m379: cnt('v3.79-CLOSED-BREACH-NOTIF'), m382: cnt('v3.82-CLOSED-RESOLVED-BREACH-NOTIF'),
    m395: cnt('v3.95-REOPEN-OPEN-BREACH-GUARD'), m388: cnt('v3.88-REOPEN-BREACH-GUARD'), m406: cnt('v4.06-RESOLVE-WARN-BREACH-GUARD'),
    m389: cnt('v3.89-REOPEN-FIRST-BREACH-GUARD'), m376: cnt('v3.76-LATE-FIRST-NOTIF'), m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'),
  };
  const exp = { m397: 5, m398: 4, m400: 1, m401: 2, m403: 1, m404: 2, m362: 10, m364: 9, m367: 2, m377: 9, m379: 10, m382: 11, m395: 4, m388: 9, m389: 8, m376: 7, m406: 1, m407: 1 };
  check('V409-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (incl. v4.07 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V409-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const markerCount = cnt(marker);
  const atFn = tpl.indexOf('function updateNotifBadges(');
  const atEnd = tpl.indexOf('async function pushRoster(', atFn);
  let mOk = markerCount === 1;
  const mPos = tpl.indexOf(marker);
  if (mPos < atFn || mPos > atEnd) mOk = false;
  const ls = tpl.lastIndexOf('\n', mPos), le = tpl.indexOf('\n', mPos);
  const ml = (ls >= 0 && le > ls) ? tpl.slice(ls, le) : '';
  if (ml.indexOf('!t.archived') < 0 || ml.indexOf('!t.mergedInto') < 0) mOk = false;
  const archSlice = tpl.slice(tpl.indexOf("getElementById('tDetailArchive')"), tpl.indexOf("getElementById('tDetailEscalate')"));
  const handlerRefresh = (archSlice.split('updateNotifBadges()').length - 1) >= 2;
  check('V409-0c marker v4.09-BADGE-ARCHIVED-SKIP once in template, inside updateNotifBadges, on the badge-count line carrying !t.archived && !t.mergedInto; archive/unarchive handlers refresh badges', mOk && handlerRefresh, 'markerTpl=' + markerCount + ' handlerRefresh=' + handlerRefresh);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V409-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V409-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V409-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v409 (' + d.id + ')', desc: 'فیکسچر درایور v409', type: 'incident', categoryId: 'tc-saman', topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: ${J(OP1)}, createdAt: created, updatedAt: created, messages: [], history: [] };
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
      out[d.id] = t ? {found:true, status:t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', inScope: inScopeTicket(t)} : {found:false};
    });
    return JSON.stringify(out);
  })()`);
  const srvFx = {};
  for (const d of FIX) srvFx[d.id] = await serverRec('tickets', d.id);
  check('V409-4 fixtures: 6 tickets on the server — ARCH-OPEN archived open, OPEN open, ARCH-PEND archived pending, MERGED-OPEN open+mergedInto, NEW new, ARCH-NEW archived new; all in supervisor scope', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.inScope === true && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const bs = await badgeState();
  check('V409-5 THE BUG: ticketBadge counts only visible open tickets — badge == scoped new/open/pending excluding archived/merged (pre-fix badge == incl, 4 higher: ARCH-OPEN+ARCH-PEND+MERGED-OPEN+ARCH-NEW)', bs.badge === bs.excl && bs.incl === bs.excl + bs.hiddenArch && bs.hiddenArch >= 4, JSON.stringify(bs));
  const listIds = await evj(`(function(){
    var ids = ticketFilteredList().map(function(t){ return t.id; });
    return JSON.stringify({archOpen: ids.indexOf('T-V409-ARCH-OPEN') >= 0, archPend: ids.indexOf('T-V409-ARCH-PEND') >= 0, archNew: ids.indexOf('T-V409-ARCH-NEW') >= 0, open: ids.indexOf('T-V409-OPEN') >= 0, fresh: ids.indexOf('T-V409-NEW') >= 0});
  })()`);
  check('V409-5b list consistency: ticketFilteredList hides the archived fixtures and shows OPEN/NEW (the badge must match this visible set)', listIds.archOpen === false && listIds.archPend === false && listIds.archNew === false && listIds.open === true && listIds.fresh === true, JSON.stringify(listIds));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V409-ARCH-OPEN'; });
    if (a) { a.archived = false; delete a.archivedAt; a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const bs2 = await badgeState();
  check('V409-6 unarchive ARCH-OPEN: badge rises by exactly 1 and again equals the visible-open count', bs2.badge === bs.badge + 1 && bs2.badge === bs2.excl && bs2.hiddenArch === bs.hiddenArch - 1, 'before=' + JSON.stringify(bs) + ' after=' + JSON.stringify(bs2));
  await ev(`(function(){
    var b = tickets.find(function(x){ return x.id === 'T-V409-OPEN'; });
    if (b) { b.archived = true; b.archivedAt = new Date().toISOString(); b.updatedAt = new Date().toISOString(); }
    var a = tickets.find(function(x){ return x.id === 'T-V409-ARCH-OPEN'; });
    if (a) { a.archived = true; a.archivedAt = new Date().toISOString(); a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const bs3 = await badgeState();
  check('V409-6b archive OPEN + re-archive ARCH-OPEN: badge falls by 2 back to the original visible-open count; MERGED-OPEN still excluded', bs3.badge === bs.badge - 1 && bs3.badge === bs3.excl && bs3.hiddenArch === bs.hiddenArch + 1, 'orig=' + JSON.stringify(bs) + ' after=' + JSON.stringify(bs3));
  check('V409-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
