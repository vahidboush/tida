// check-v410.js — v4.10 drivercheck (marker v4.10-DASH-ARCHIVED-SKIP):
// renderLiveBox() counted EVERY scoped ticket in the dashboard live
// cards — open (new/open/pending), SLA-breached and new-unassigned —
// including ARCHIVED tickets (hidden from the list unless
// «نمایش بایگانی» is checked) and MERGED duplicates. Clicking the
// open/unassigned card lands on a queue that hides the archived ones,
// so the card numbers never matched the visible queue, and the
// «نیازمند توجه» attention total (breached + unassigned + ...) kept
// demanding attention for hidden/merged-away tickets forever — the
// same "hidden ticket still acts" class v4.07 closed for SLA notifs
// and v4.09 for the nav badge. The fix adds !t.archived &&
// !t.mergedInto to the three counts in renderLiveBox (tOpen, tBreach,
// unassigned); attention derives from them.
// HARNESS: supervisor login, fixtures saved to the server, 5s pull +
// 60s sweep timer stopped after login, card numbers read from the DOM
// and compared with scopedTickets() counts computed in-page.
//   ARCH-OPEN archived open / OPEN open / MERGED-OPEN open+mergedInto /
//   ARCH-NEW-UN archived new unassigned / NEW-UN new unassigned /
//   ARCH-BREACH archived open 48h (breached) / MERGED-BREACH open+
//   mergedInto 48h (breached) / BREACH open 48h (breached).
// Pre-fix: V410-0 + V410-0b (version) + V410-0c (marker absent) +
// V410-5 + V410-5b + V410-6 + V410-6b (cards count hidden) fail = 5/12.
// Post-fix pre-bump: 10/12 (only V410-0 + V410-0b — version).
// Post-bump: 12/12.
// Env: SRV=http://127.0.0.1:3323, PROFILE fresh, EXPECTED_VER (4.10).
// Writes v410-results.json + v410-console.log
// Usage: EXPECTED_VER=4.10 bash v2/driver/run-one.sh v410 check-v410.js profile-v410
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v410');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '4.10';
const LOG = OUT + '/v410-console.log';
const JSON_OUT = OUT + '/v410-results.json';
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
  { id: 'T-V410-ARCH-OPEN', code: 'T-V410-ARCH-OPEN', status: 'open', archived: true, assignee: OP1, ageH: 1 },
  { id: 'T-V410-OPEN', code: 'T-V410-OPEN', status: 'open', assignee: OP1, ageH: 1 },
  { id: 'T-V410-MERGED-OPEN', code: 'T-V410-MERGED-OPEN', status: 'open', mergedInto: 'T-V410-OPEN', assignee: OP1, ageH: 1 },
  { id: 'T-V410-ARCH-NEW-UN', code: 'T-V410-ARCH-NEW-UN', status: 'new', archived: true, assignee: '', ageH: 1 },
  { id: 'T-V410-NEW-UN', code: 'T-V410-NEW-UN', status: 'new', assignee: '', ageH: 1 },
  { id: 'T-V410-ARCH-BREACH', code: 'T-V410-ARCH-BREACH', status: 'open', archived: true, assignee: OP1, ageH: 48 },
  { id: 'T-V410-MERGED-BREACH', code: 'T-V410-MERGED-BREACH', status: 'open', mergedInto: 'T-V410-OPEN', assignee: OP1, ageH: 48 },
  { id: 'T-V410-BREACH', code: 'T-V410-BREACH', status: 'open', assignee: OP1, ageH: 48 },
];
async function dashState() {
  return evj(`(function(){
    renderLiveBox();
    var fa = function(txt){ var out=[], cur=''; String(txt||'').split('').forEach(function(c){ var k=c.charCodeAt(0); var d=(k>=0x6f0&&k<=0x6f9)?k-0x6f0:(k>=48&&k<=57)?k-48:-1; if(d>=0){cur+=d;}else if(cur){out.push(parseInt(cur,10));cur='';} }); if(cur)out.push(parseInt(cur,10)); return out; };
    var card = function(k){ var el = document.querySelector('#ticketStatsBox [data-live="' + k + '"]'); if (!el) return {n:-1, sub:[]}; var nEl = el.querySelector('.lc-n'); var sEl = el.querySelector('.lc-s'); return {n: fa(nEl ? nEl.textContent : '')[0], sub: fa(sEl ? sEl.textContent : ''), txt: el.textContent}; };
    var openCard = card('tickets-open'), unCard = card('tickets-unassigned');
    var attnEl = document.querySelector('#attentionBox .live-attn');
    var attnNums = fa(attnEl ? attnEl.textContent : '');
    var scoped = scopedTickets();
    var vis = function(t){ return !t.archived && !t.mergedInto; };
    var openish = function(t){ return t.status === 'new' || t.status === 'open' || t.status === 'pending'; };
    var un = function(t){ return t.status === 'new' && !t.assigneeId; };
    var br = function(t){ return ticketSlaState(t) === 'breached'; };
    var srvDown = scopedServers().filter(function(s){ return !s.retired && s.status === 'down'; }).length;
    var reviews = myPendingReviews().length;
    var oE = scoped.filter(function(t){ return openish(t) && vis(t); }).length;
    var oI = scoped.filter(openish).length;
    var uE = scoped.filter(function(t){ return un(t) && vis(t); }).length;
    var uI = scoped.filter(un).length;
    var bE = scoped.filter(function(t){ return br(t) && vis(t); }).length;
    var bI = scoped.filter(br).length;
    return JSON.stringify({
      openCard: openCard.n, breachSub: openCard.sub.length ? openCard.sub[0] : 0, unCard: unCard.n,
      attn: attnNums.length ? attnNums[0] : 0, attnTxt: attnEl ? attnEl.textContent : '',
      openExcl: oE, openIncl: oI, unExcl: uE, unIncl: uI, breachExcl: bE, breachIncl: bI,
      srvDown: srvDown, reviews: reviews,
      attnExcl: bE + srvDown + reviews + uE, attnIncl: bI + srvDown + reviews + uI
    });
  })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V410-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v4.10-DASH-ARCHIVED-SKIP';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m397: cnt('v3.97-DOUBLE-BREACH-FIRST-GUARD'), m398: cnt('v3.98-DOUBLE-BREACH-LATE-FIRST-GUARD'),
    m400: cnt('v4.00-FIRST-BREACH-LATE-FIRST-GUARD'), m401: cnt('v4.01-BREACH-FIRST-LATE-GUARD'),
    m403: cnt('v4.03-FOLLOWUP-NOTIF'), m404: cnt('v4.04-FIRST-WARN-BREACH-GUARD'),
    m362: cnt('v3.62-SLA-BREACH-NOTIF'), m364: cnt('v3.64-FIRST-BREACH-NOTIF'),
    m367: cnt('v3.67-FIRST-WARN'), m377: cnt('v3.77-RESOLVED-BREACH-NOTIF'),
    m379: cnt('v3.79-CLOSED-BREACH-NOTIF'), m382: cnt('v3.82-CLOSED-RESOLVED-BREACH-NOTIF'),
    m395: cnt('v3.95-REOPEN-OPEN-BREACH-GUARD'), m388: cnt('v3.88-REOPEN-BREACH-GUARD'), m406: cnt('v4.06-RESOLVE-WARN-BREACH-GUARD'),
    m389: cnt('v3.89-REOPEN-FIRST-BREACH-GUARD'), m376: cnt('v3.76-LATE-FIRST-NOTIF'), m407: cnt('v4.07-SWEEP-ARCHIVED-MERGED-SKIP'), m409: cnt('v4.09-BADGE-ARCHIVED-SKIP'),
  };
  const exp = { m397: 5, m398: 4, m400: 1, m401: 2, m403: 1, m404: 2, m362: 10, m364: 9, m367: 2, m377: 9, m379: 10, m382: 11, m395: 4, m388: 9, m389: 8, m376: 7, m406: 1, m407: 1, m409: 1 };
  check('V410-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact (incl. v4.07/v4.09 1x)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V410-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const markerCount = cnt(marker);
  const atFn = tpl.indexOf('function renderLiveBox(');
  const atEnd = tpl.indexOf('function unifiedReportData(', atFn);
  const slice = (atFn >= 0 && atEnd > atFn) ? tpl.slice(atFn, atEnd) : '';
  let mOk = markerCount === 1 && slice.indexOf(marker) >= 0;
  const guardLines = ['const tOpen', 'const tBreach', 'const unassigned'].every(function(k){
    const i = slice.indexOf(k); if (i < 0) return false;
    const line = slice.slice(i, slice.indexOf('\n', i));
    return line.indexOf('!t.archived') >= 0 && line.indexOf('!t.mergedInto') >= 0;
  });
  check('V410-0c marker v4.10-DASH-ARCHIVED-SKIP once in template, inside renderLiveBox; tOpen/tBreach/unassigned lines each carry !t.archived && !t.mergedInto', mOk && guardLines, 'markerTpl=' + markerCount + ' guardLines=' + guardLines);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V410-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V410-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  const ops = await evj(`(function(){
    var r1=(admin.roster||[]).find(function(r){ return r.id===${J(OP1)}; });
    var r2=(admin.roster||[]).find(function(r){ return r.id===${J(OP2)}; });
    return JSON.stringify({o1: r1 ? (r1.roleId||'') + '/' + (r1.name||'') : '', o2: r2 ? (r2.roleId||'') + '/' + (r2.name||'') : ''});
  })()`);
  check('V410-3 roster synced (14 entries) + OP1/OP2 are role-op', ros === true && ops.o1 === 'role-op/نیما عسگری' && ops.o2 === 'role-op/بهروز کریمی', 'roster>=14: ' + ros + ' op1=' + ops.o1 + ' op2=' + ops.o2);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  await ev(`(function(){
    var now = Date.now();
    var defs = ${J(FIX)};
    defs.forEach(function(d){
      var created = new Date(now - (d.ageH || 1) * 3600000).toISOString();
      var t = tickets.find(function(x){ return x.id === d.id; });
      var base = { id: d.id, code: d.code, title: 'تیکت تستی v410 (' + d.id + ')', desc: 'فیکسچر درایور v410', type: 'incident', categoryId: 'tc-saman', topicId: '', priority: 'medium', status: d.status, requesterId: ${J(RQ)}, assigneeId: d.assignee, createdAt: created, updatedAt: created, messages: [], history: [] };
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
  check('V410-4 fixtures: 8 tickets on the server — ARCH-OPEN/OPEN/MERGED-OPEN, ARCH-NEW-UN/NEW-UN unassigned, ARCH-BREACH/MERGED-BREACH/BREACH 48h breached; all in supervisor scope', FIX.every(function(d){
    const f = fx[d.id], sv = srvFx[d.id];
    return f.found === true && f.status === d.status && f.archived === !!d.archived && f.mergedInto === (d.mergedInto || '') && f.inScope === true && sv.found === true && sv.status === d.status;
  }), 'local=' + JSON.stringify(fx) + ' server=' + Object.keys(srvFx).map(function(k){ return k + ':' + srvFx[k].found + '/' + srvFx[k].status; }).join(' '));
  const ds = await dashState();
  check('V410-5 THE BUG: dashboard open card counts only visible open tickets — card == scoped new/open/pending excluding archived/merged (pre-fix card == incl, >=5 higher: ARCH-OPEN+MERGED-OPEN+ARCH-NEW-UN+ARCH-BREACH+MERGED-BREACH)', ds.openCard === ds.openExcl && ds.openIncl >= ds.openExcl + 5, JSON.stringify(ds));
  check('V410-5b unassigned card excludes the archived new-unassigned fixture — card == scoped new+unassigned excluding archived/merged (pre-fix card == incl)', ds.unCard === ds.unExcl && ds.unIncl >= ds.unExcl + 1, JSON.stringify(ds));
  check('V410-6 breach note + attention total exclude archived/merged breached — breachSub == breached excl, attention == breachExcl+srvDown+reviews+unExcl (pre-fix both == incl)', ds.breachSub === ds.breachExcl && ds.breachIncl >= ds.breachExcl + 2 && ds.attn === ds.attnExcl && ds.attnIncl > ds.attnExcl, JSON.stringify(ds));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V410-ARCH-OPEN'; });
    if (a) { a.archived = false; delete a.archivedAt; a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ds2 = await dashState();
  check('V410-6b unarchive ARCH-OPEN: open card rises by exactly 1 and again equals the visible-open count; unassigned/breach/attention unchanged', ds2.openCard === ds.openCard + 1 && ds2.openCard === ds2.openExcl && ds2.unCard === ds.unCard && ds2.breachSub === ds.breachSub && ds2.attn === ds.attn, 'before=' + JSON.stringify(ds) + ' after=' + JSON.stringify(ds2));
  await ev(`(function(){
    var a = tickets.find(function(x){ return x.id === 'T-V410-ARCH-OPEN'; });
    if (a) { a.archived = true; a.archivedAt = new Date().toISOString(); a.updatedAt = new Date().toISOString(); }
    return 'ok'; })()`);
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  check('V410-7 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
