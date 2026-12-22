// check-v545.js — v5.45 driver (marker v5.45-CLOSE-NOTIF):
// closing a ticket (ticketCloseWithReason + ticketBulkClose) closed it
// with ticketHist + logChange but NO pushNotif; every sibling ticket
// action that changes who must act notifies (creation paths, follow-up
// v4.03, escalate, reply, setup v5.38, resource request v5.39, AD
// transfer v5.41, merge v5.42, take v5.44), so the notification bell
// silently missed a close — the requester/assignee never learned the
// ticket was closed or why. Fix: both close paths pushNotif('ticket',
// ..., t.id) naming the reason, bulk with the (دسته‌جمعی) suffix.
// Pre-fix: V545-0c/5/6/7/8 fail. Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.44 pre, 5.45 post).
// Writes v545-results.json + v545-console.log
// Usage: EXPECTED_VER=5.45 bash v2/driver/run-one.sh v545 check-v545.js profile-v545
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v545');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.44';
const LOG = OUT + '/v545-console.log';
const JSON_OUT = OUT + '/v545-results.json';
const OP1 = '1149495006'; // نیما عسگری — role-op (closer)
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
// Local-only scenario: unlock OP1, close fixture tickets single + bulk,
// verify already-closed/archived/merged refusals leave no notification.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  window.__promptQueue = ['دلیل تستی بستن', 'دلیل دسته‌ای بستن'];
  tickets = tickets.filter(function(x){ return (x.id || '').indexOf('T-V545') !== 0; });
  var mk = function(id, code, status, archived){
    var t = normalizeTicket({ id: id, code: code, title: 'ZZتیکت ' + code, status: status, assigneeId: '', messages: [], history: [] });
    if (archived) { t.archived = true; t.archivedAt = new Date().toISOString(); }
    tickets.unshift(t); return t;
  };
  var a = mk('T-V545-OPEN', 'T-545-OPEN', 'open', false);
  var b = mk('T-V545-BULK', 'T-545-BULK', 'open', false);
  var c = mk('T-V545-ARCH', 'T-545-ARCH', 'open', true);
  ticketCloseWithReason(a);
  var afterSingle = notifs.length;
  ticketBulkSel = new Set(['T-V545-BULK', 'T-V545-ARCH']);
  var bulk = ticketBulkClose();
  var afterBulk = notifs.length;
  ticketCloseWithReason(a);
  ticketCloseWithReason(c);
  var d = mk('T-V545-MERGED', 'T-545-MERGED', 'open', false);
  d.mergedInto = a.id;
  ticketCloseWithReason(d);
  var info = function(t){ return { id: t.id, code: t.code, status: t.status, archived: !!t.archived, mergedInto: t.mergedInto || '', hist: (t.history || []).map(function(h){ return h.text; }).join(' | ') }; };
  var out = {
    bulk: bulk, afterSingle: afterSingle, afterBulk: afterBulk,
    promptLeft: (window.__promptQueue || []).length,
    a: info(a), b: info(b), c: info(c), d: info(d),
    log: changeLog.map(function(x){ return x.action + ':' + x.kind + ':' + x.summary; }).join(' | '),
    logCount: changeLog.length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    notifVisibleCount: notifs.filter(function(n){ return notifVisible(n); }).length
  };
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V545-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.45-CLOSE-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'), m541: cnt('v5.41-AD-TRANSFER-NOTIF'), m542: cnt('v5.42-MERGE-NOTIF'), m543: cnt('v5.43-AUDIT'), m544: cnt('v5.44-TAKE-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0, m541: 1, m542: 1, m543: 0, m544: 1 };
  check('V545-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V545-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function ticketCloseWithReason(');
  const j = tpl.indexOf('function mergeTickets(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  const bi = tpl.indexOf('function ticketBulkClose(');
  const bj = tpl.indexOf('function ticketBulkReopen(', bi);
  const bslice = (bi >= 0 && bj > bi) ? tpl.slice(bi, bj) : '';
  check('V545-0c marker v5.45-CLOSE-NOTIF once in template, inside close paths (single+bulk pushNotif)', cnt(marker) === 1 && slice.indexOf(marker) >= 0 && slice.indexOf("pushNotif('ticket'") >= 0 && bslice.indexOf("pushNotif('ticket'") >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V545-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V545-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V545-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){
    var e = (admin.roster || []).find(function(r){ return r.id === '${'1149495006'}'; });
    if (!e) return JSON.stringify({ tickets: tickets.length, fn: typeof ticketCloseWithReason, bulkFn: typeof ticketBulkClose, op: null });
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId || 'role-op', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ tickets: tickets.length, fn: typeof ticketCloseWithReason, bulkFn: typeof ticketBulkClose, op: admin.accountId || '', level: admin.level });
  })()`);
  check('V545-4 close paths present, OP1 unlocked as op, tickets loaded', fx.tickets > 0 && fx.fn === 'function' && fx.bulkFn === 'function' && fx.op === OP1 && fx.level === 'op', JSON.stringify(fx));
  const r = await scenario();
  check('V545-5 THE BUG: single close open->closed records a ticket notification naming the reason', r.a.status === 'closed' && r.afterSingle === 1 && r.notifs.indexOf('ticket:' + r.a.id + ':تیکت ' + r.a.code + ' بسته شد — دلیل: دلیل تستی بستن') >= 0, JSON.stringify(r));
  check('V545-6 THE BUG: bulk close closes BULK, skips ARCH, records 1 more notification (دسته‌جمعی)', r.bulk === 1 && r.b.status === 'closed' && r.c.status === 'open' && r.c.archived === true && r.afterBulk === 2 && r.notifs.indexOf('ticket:' + r.b.id + ':تیکت ' + r.b.code + ' بسته شد — دلیل: دلیل دسته‌ای بستن (دسته‌جمعی)') >= 0, JSON.stringify(r));
  check('V545-7 exactly 2 visible notifications and exactly 2 edit/ticket log entries, history on both closes', r.notifCount === 2 && r.notifVisibleCount === 2 && r.logCount === 2 && r.a.hist.indexOf('بسته شد — دلیل: دلیل تستی بستن') >= 0 && r.b.hist.indexOf('بسته شد — دلیل: دلیل دسته‌ای بستن (دسته‌جمعی)') >= 0, JSON.stringify(r));
  check('V545-8 regression: already-closed/archived/merged close refuses (no prompt consumed), no extra notification/log', r.c.status === 'open' && r.d.status === 'open' && r.promptLeft === 0 && r.notifCount === 2 && r.logCount === 2, JSON.stringify(r));
  check('V545-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
