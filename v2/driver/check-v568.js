// check-v568.js — v5.68 driver (marker v5.68-UNARCHIVE-NOTIF):
// unarchiving a ticket (tDetailUnarchive in renderTicketDetail)
// returned it to the queues with ticketHist + logChange (v5.02)
// but NO pushNotif; every sibling ticket action notifies and an
// unarchived ticket is visible again (notifVisible hides only
// archived/merged, v4.31), so the notification bell silently
// missed the ticket coming back. Fix: only in the unarchive
// handler, after archived=false, pushNotif naming the ticket
// code + «از بایگانی بیرون آمد». The archive handler is left
// alone on purpose: an archive notification would stay hidden
// by notifVisible while archived and then surface confusingly
// on unarchive. archived/archivedAt/history/log/toast/badge
// behaviour is untouched; a merged archived ticket still cannot
// unarchive (canArchiveTicket=false, no button, no change, no
// notification) and archiving a visible ticket notifies nothing.
// Driven live: archived open/resolved/closed tickets unarchived
// through the real detail-drawer button, one merged+archived
// ticket, one visible ticket archived through its button.
// Pre-fix: V568-0c/5/6/8 fail (notifs empty). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.67 pre, 5.68 post).
// Writes v568-results.json + v568-console.log
// Usage: EXPECTED_VER=5.68 bash v2/driver/run-one.sh v568 check-v568.js profile-v568
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v568');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.67';
const LOG = OUT + '/v568-console.log';
const JSON_OUT = OUT + '/v568-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op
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

// Local-only scenario: 5 tickets (archived open/resolved/closed,
// archived+merged, visible open); unarchive A/B/C and archive E
// through the real detail-drawer buttons, report state.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  renderTicketList = function(){};
  changeLog = [];
  notifs = [];
  users = [];
  window.__toasts = [];
  toast = function(m){ window.__toasts.push(String(m)); };
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V568') === 0; });
  var cat = ticketCats[0];
  var mk = function(id, code, extra){
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { t = normalizeTicket(Object.assign({ id: id, code: code, title: 'ZZبایگانی ' + code, status: 'open', origin: 'manual', requesterId: 'REQ-V568', assigneeId: admin.accountId || '', categoryId: cat.id, topicId: '', priority: 'high', messages: [], history: [] }, extra || {})); tickets.push(t); }
    t.history = [];
    t.status = (extra && extra.status) || 'open';
    t.solution = (extra && extra.solution) || '';
    t.archived = !!(extra && extra.archived);
    t.archivedAt = t.archived ? new Date().toISOString() : undefined;
    t.mergedInto = (extra && extra.mergedInto) || '';
    return t;
  };
  var a = mk('T-V568-A', 'T-568-A', { archived: true });
  var b = mk('T-V568-B', 'T-568-B', { archived: true, status: 'resolved', solution: 'راه‌حل ۵۶۸' });
  var c = mk('T-V568-C', 'T-568-C', { archived: true, status: 'closed', solution: 'راه‌حل ۵۶۸' });
  var d = mk('T-V568-D', 'T-568-D', { archived: true, status: 'closed', mergedInto: 'T-V568-A' });
  var e = mk('T-V568-E', 'T-568-E', {});
  var clickDetail = function(t, btnId){
    currentTicketId = t.id;
    renderTicketDetail();
    var btn = document.getElementById(btnId);
    if (!btn) return false;
    btn.click();
    return true;
  };
  var clickedA = clickDetail(a, 'tDetailUnarchive');
  var clickedB = clickDetail(b, 'tDetailUnarchive');
  var clickedC = clickDetail(c, 'tDetailUnarchive');
  currentTicketId = d.id;
  renderTicketDetail();
  var dBtn = !!document.getElementById('tDetailUnarchive');
  var dCan = canArchiveTicket(d);
  var clickedE = clickDetail(e, 'tDetailArchive');
  var hist = function(t){ return (t.history || []).map(function(x){ return x.text; }).join(' | '); };
  var out = {
    clickedA: clickedA, clickedB: clickedB, clickedC: clickedC, clickedE: clickedE,
    aArchived: !!a.archived, bArchived: !!b.archived, cArchived: !!c.archived,
    dArchived: !!d.archived, eArchived: !!e.archived,
    aArchivedAt: !!a.archivedAt, eArchivedAt: !!e.archivedAt,
    aStatus: a.status, bStatus: b.status, cStatus: c.status, dStatus: d.status, eStatus: e.status,
    dMergedInto: d.mergedInto, dBtn: dBtn, dCan: dCan,
    aCode: a.code, bCode: b.code, cCode: c.code, aId: a.id, bId: b.id, cId: c.id,
    histA: hist(a), histB: hist(b), histC: hist(c), histD: hist(d), histE: hist(e),
    logCount: changeLog.length,
    toasts: window.__toasts.join(' | '),
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  currentTicketId = null;
  return JSON.stringify(out);
})()`);

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V568-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.68-UNARCHIVE-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'), m566: cnt('v5.66-RESREQ-DECIDE-NOTIF'), m567: cnt('v5.67-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1, m566: 1, m567: 0 };
  check('V568-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V568-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf("getElementById('tDetailArchive')");
  const j = tpl.indexOf("getElementById('tDetailUnarchive')", i);
  const k = tpl.indexOf("getElementById('tDetailEscalate')", j);
  const archSlice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  const unarchSlice = (j >= 0 && k > j) ? tpl.slice(j, k) : '';
  check('V568-0c marker v5.68-UNARCHIVE-NOTIF once in template, inside the unarchive handler (pushNotif «از بایگانی بیرون آمد»); archive handler has no pushNotif', cnt(marker) === 1 && unarchSlice.indexOf(marker) >= 0 && unarchSlice.indexOf("pushNotif('ticket', 'تیکت ' + t.code + ' از بایگانی بیرون آمد', t.id)") >= 0 && archSlice.indexOf('pushNotif') < 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V568-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V568-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V568-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof renderTicketDetail, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof renderTicketDetail, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V568-4 renderTicketDetail present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V568-5 THE BUG: unarchiving archived open ticket A via the detail button returns it (archived/archivedAt cleared, history+log) and records a visible ticket notification naming the code', r.clickedA && !r.aArchived && !r.aArchivedAt && r.aStatus === 'open' && r.histA.indexOf('از بایگانی بیرون آمد') >= 0 && r.notifs.indexOf('ticket:' + r.aId + ':تیکت ' + r.aCode + ' از بایگانی بیرون آمد') >= 0, JSON.stringify(r));
  check('V568-6 THE BUG: unarchiving archived resolved B and closed C keeps their statuses and records a ticket notification for each', r.clickedB && r.clickedC && !r.bArchived && !r.cArchived && r.bStatus === 'resolved' && r.cStatus === 'closed' && r.histB.indexOf('از بایگانی بیرون آمد') >= 0 && r.histC.indexOf('از بایگانی بیرون آمد') >= 0 && r.notifs.indexOf('ticket:' + r.bId + ':تیکت ' + r.bCode + ' از بایگانی بیرون آمد') >= 0 && r.notifs.indexOf('ticket:' + r.cId + ':تیکت ' + r.cCode + ' از بایگانی بیرون آمد') >= 0, JSON.stringify(r));
  check('V568-7 merged+archived D cannot unarchive: canArchiveTicket false, no unarchive button rendered, ticket unchanged (still archived+merged, no history), no notification for D', r.dCan === false && r.dBtn === false && r.dArchived && r.dMergedInto === 'T-V568-A' && r.histD === '' && r.notifs.indexOf('T-V568-D') < 0, JSON.stringify(r));
  check('V568-8 archiving visible E works as before (archived+archivedAt, history, toast) with NO notification; exactly 3 notifications, all 3 visible, 4 log entries', r.clickedE && r.eArchived && r.eArchivedAt && r.histE.indexOf('بایگانی شد') >= 0 && r.toasts.indexOf('تیکت بایگانی شد.') >= 0 && r.notifs.indexOf('T-V568-E') < 0 && r.notifCount === 3 && r.notifVisibleCount === 3 && r.logCount === 4, JSON.stringify(r));
  check('V568-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  await ev(`(function(){ if (!window.__v2PullTimer) window.v2StartRecPull(); return 'ok'; })()`);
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
