// check-v566.js — v5.66 driver (marker v5.66-RESREQ-DECIDE-NOTIF):
// decideResourceRequest (approve/reject a server resource-increase
// request) resolved the linked ticket directly, recording
// ticketHist + logChange (v5.33) but NO pushNotif; every sibling
// resolve path notifies (single v5.47, bulk, detail-drawer status
// v5.54) and registering the request itself notifies (v5.39), and a
// resolved ticket stays visible (notifVisible hides only
// archived/merged), so the notification bell silently missed the
// ticket being resolved by the resource-request decision.
// Fix: only when a linked ticket exists and is neither archived
// nor merged, after resolving it pushNotif naming the ticket code
// and «با تصمیم درخواست افزایش منابع حل شد — درخواست تأیید شد/رد شد»
// (+ the decision note when present); status/solution/resolvedAt/
// history/log behaviour is untouched, and an archived/merged
// linked ticket still resolves exactly as before but notifies
// nothing (notifVisible would hide it; siblings skip those).
// Driven live: server fixture with 5 resourceRequests (linked
// tickets open/pending/archived/merged + one with no ticketId),
// decideResourceRequest for each (note element only for the first).
// Pre-fix: V566-0c/5/6/7/8 fail (notifs empty). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.65 pre, 5.66 post).
// Writes v566-results.json + v566-console.log
// Usage: EXPECTED_VER=5.66 bash v2/driver/run-one.sh v566 check-v566.js profile-v566
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v566');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.65';
const LOG = OUT + '/v566-console.log';
const JSON_OUT = OUT + '/v566-results.json';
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
// Local-only scenario: server fixture with 5 resourceRequests
// (linked tickets open/pending/archived/merged + one ticketless),
// decideResourceRequest for each, report state.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  renderResourceRequests = function(){};
  changeLog = [];
  notifs = [];
  users = [];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V566') === 0; });
  servers = servers.filter(function(x){ return (x.id || '').indexOf('SRV-V566') === 0; });
  var cat = ticketCats[0];
  var mk = function(id, code, extra){
    var t = tickets.find(function(x){ return x.id === id; });
    if (!t) { t = normalizeTicket(Object.assign({ id: id, code: code, title: 'ZZدرخواست‌منابع ' + code, status: 'open', origin: 'resreq', requesterId: 'REQ-V566', assigneeId: admin.accountId || '', categoryId: cat.id, topicId: '', priority: 'high', messages: [], history: [] }, extra || {})); tickets.push(t); }
    t.history = [];
    t.solution = '';
    t.resolvedAt = '';
    t.status = (extra && extra.status) || 'open';
    t.archived = !!(extra && extra.archived);
    t.mergedInto = (extra && extra.mergedInto) || '';
    return t;
  };
  var a = mk('T-V566-A', 'T-566-A', {});
  var b = mk('T-V566-B', 'T-566-B', { status: 'pending' });
  var c = mk('T-V566-C', 'T-566-C', { archived: true });
  var d = mk('T-V566-D', 'T-566-D', { mergedInto: 'T-V566-A' });
  var rr = function(id, ticketId){
    return { id: id, contractor: 'ZZ566 پیمانکار', details: 'ZZ566 منابع ' + id, status: 'pending', note: '', requestedBy: 'REQ-V566', requestedByName: 'ZZ566', createdAt: new Date().toISOString(), decidedBy: '', decidedAt: '', ticketId: ticketId, ticketStatus: 'open' };
  };
  var srv = servers.find(function(x){ return x.id === 'SRV-V566'; });
  if (!srv) { srv = normalizeServer({ id: 'SRV-V566', name: 'ZZ566 سرور', resourceRequests: [] }); servers.push(srv); }
  srv.resourceRequests = [rr('RR-V566-A', 'T-V566-A'), rr('RR-V566-B', 'T-V566-B'), rr('RR-V566-C', 'T-V566-C'), rr('RR-V566-D', 'T-V566-D'), rr('RR-V566-E', '')];
  srvEditId = 'SRV-V566';
  var oldNote = document.getElementById('rrNote-RR-V566-A');
  if (oldNote) oldNote.remove();
  var noteEl = document.createElement('input');
  noteEl.id = 'rrNote-RR-V566-A';
  noteEl.value = 'توضیح ۵۶۶';
  document.body.appendChild(noteEl);
  decideResourceRequest('RR-V566-A', 'approved');
  decideResourceRequest('RR-V566-B', 'rejected');
  decideResourceRequest('RR-V566-C', 'approved');
  decideResourceRequest('RR-V566-D', 'rejected');
  decideResourceRequest('RR-V566-E', 'approved');
  noteEl.remove();
  var rec = servers.find(function(x){ return x.id === 'SRV-V566'; });
  var rrSt = function(id){ var r = (rec.resourceRequests || []).find(function(x){ return x.id === id; }); return r ? r.status : ''; };
  var hist = function(t){ return (t.history || []).map(function(x){ return x.text; }).join(' | '); };
  var out = {
    aStatus: a.status, bStatus: b.status, cStatus: c.status, dStatus: d.status,
    aSolution: a.solution, bSolution: b.solution, cSolution: c.solution, dSolution: d.solution,
    aResolvedAt: !!a.resolvedAt, bResolvedAt: !!b.resolvedAt,
    aCode: a.code, bCode: b.code, aId: a.id, bId: b.id,
    rrA: rrSt('RR-V566-A'), rrB: rrSt('RR-V566-B'), rrC: rrSt('RR-V566-C'), rrD: rrSt('RR-V566-D'), rrE: rrSt('RR-V566-E'),
    histA: hist(a), histB: hist(b), histC: hist(c), histD: hist(d),
    logCount: changeLog.length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  srvEditId = null;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V566-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.66-RESREQ-DECIDE-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'), m545: cnt('v5.45-CLOSE-NOTIF'), m546: cnt('v5.46-AUDIT'), m547: cnt('v5.47-RESOLVE-NOTIF'), m548: cnt('v5.48-REOPEN-NOTIF'), m549: cnt('v5.49-AUDIT'), m550: cnt('v5.50-REASSIGN-NOTIF'), m551: cnt('v5.51-PRIORITY-NOTIF'), m552: cnt('v5.52-AUDIT'), m553: cnt('v5.53-CATEGORY-NOTIF'), m554: cnt('v5.54-STATUS-NOTIF'), m555: cnt('v5.55-AUDIT'), m556: cnt('v5.56-DUE-NOTIF'), m557: cnt('v5.57-REQUESTER-NOTIF'), m558: cnt('v5.58-AUDIT'), m559: cnt('v5.59-TITLE-NOTIF'), m560: cnt('v5.60-TOPIC-NOTIF'), m561: cnt('v5.61-AUDIT'), m562: cnt('v5.62-SOLUTION-NOTIF'), m563: cnt('v5.63-AUTOCLOSE-NOTIF'), m564: cnt('v5.64-AUDIT'), m565: cnt('v5.65-UNIT-REASSIGN-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1, m545: 1, m546: 0, m547: 1, m548: 1, m549: 0, m550: 1, m551: 1, m552: 0, m553: 1, m554: 1, m555: 0, m556: 1, m557: 1, m558: 0, m559: 1, m560: 1, m561: 0, m562: 1, m563: 1, m564: 0, m565: 1 };
  check('V566-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V566-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function decideResourceRequest(');
  const j = tpl.indexOf('function serverKindFa(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V566-0c marker v5.66-RESREQ-DECIDE-NOTIF once in template, inside decideResourceRequest (pushNotif naming با تصمیم درخواست افزایش منابع حل شد)', cnt(marker) === 1 && slice.indexOf(marker) >= 0 && slice.indexOf('با تصمیم درخواست افزایش منابع حل شد') >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V566-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V566-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V566-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof decideResourceRequest, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof decideResourceRequest, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V566-4 decideResourceRequest present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V566-5 THE BUG: approving the resource request resolves open ticket A and records a ticket notification naming code + approved + decision note', r.aStatus === 'resolved' && r.aResolvedAt && r.rrA === 'approved' && r.aSolution === 'درخواست افزایش منابع تأیید شد — توضیح ۵۶۶' && r.notifs.indexOf('ticket:' + r.aId + ':تیکت ' + r.aCode + ' با تصمیم درخواست افزایش منابع حل شد — درخواست تأیید شد — توضیح ۵۶۶') >= 0, JSON.stringify(r));
  check('V566-6 THE BUG: rejecting the resource request resolves pending ticket B and records a ticket notification naming code + rejected (no note)', r.bStatus === 'resolved' && r.bResolvedAt && r.rrB === 'rejected' && r.bSolution === 'درخواست افزایش منابع رد شد' && r.notifs.indexOf('ticket:' + r.bId + ':تیکت ' + r.bCode + ' با تصمیم درخواست افزایش منابع حل شد — درخواست رد شد') >= 0, JSON.stringify(r));
  check('V566-7 archived and merged linked tickets still resolve exactly as before (status/solution/history untouched) but notify nothing (total exactly 2)', r.cStatus === 'resolved' && r.dStatus === 'resolved' && r.rrC === 'approved' && r.rrD === 'rejected' && r.cSolution === 'درخواست افزایش منابع تأیید شد' && r.dSolution === 'درخواست افزایش منابع رد شد' && r.histC.indexOf('حل شد') >= 0 && r.histD.indexOf('حل شد') >= 0 && r.notifCount === 2 && r.notifs.indexOf('T-V566-C') < 0 && r.notifs.indexOf('T-V566-D') < 0, JSON.stringify(r));
  check('V566-8 ticketless request E is decided with no notification; exactly 2 visible notifications, 5 log entries, resolve history on A and B', r.rrE === 'approved' && r.notifCount === 2 && r.notifVisibleCount === 2 && r.logCount === 5 && r.histA.indexOf('حل شد • راه‌حل: درخواست افزایش منابع تأیید شد — توضیح ۵۶۶') >= 0 && r.histB.indexOf('حل شد • راه‌حل: درخواست افزایش منابع رد شد') >= 0, JSON.stringify(r));
  check('V566-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
