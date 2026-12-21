// check-v539.js — v5.39 driver (marker v5.39-RESREQ-NOTIF):
// registering a server resource-increase request (registerResourceRequest)
// created the routed ticket for the network expert with NO pushNotif —
// every sibling ticket creation path notifies (manual create, follow-up
// v4.03, auto-ticket from monitoring, setup ticket v5.38), and v5.33 gave
// this handler its change log + history, so the notification bell silently
// missed a fresh resource-request ticket. Fix: the handler pushNotif
// ('ticket', ...) like its siblings.
// Pre-fix: V539-0c/5/7 fail (9/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.38 pre, 5.39 post).
// Writes v539-results.json + v539-console.log
// Usage: EXPECTED_VER=5.39 bash v2/driver/run-one.sh v539 check-v539.js profile-v539
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v539');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.38';
const LOG = OUT + '/v539-console.log';
const JSON_OUT = OUT + '/v539-results.json';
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

// Local-only scenario: stub store.save + store._fetch, seed a fake server,
// open its form, register a resource request via the UI button (creates the
// routed ticket + log + history); then blank server name refused (no ticket,
// no log, no notification); fake records removed directly.
const scenario = () => evj(`(async function(){
  store.save = function(){ return Promise.resolve(); };
  store._fetch = function(){ return Promise.resolve({ json: function(){ return Promise.resolve({ ok: true }); } }); };
  changeLog = [];
  notifs = [];
  admin.level = 'sup';
  var sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
  var srv = normalizeServer({ id: 'zz539-srv', name: 'ZZ539 سرور منابع', kind: 'server', resourceRequests: [] });
  servers.unshift(srv);
  openServerForm('zz539-srv');
  document.getElementById('sResReqDetails').value = 'ZZ539 منابع: ۳۲ گیگ رم';
  document.getElementById('sResReqContractor').value = 'ZZ539 پیمانکار';
  document.getElementById('sResReqAdd').click();
  await sleep(400);
  var rec = servers.find(function(x){ return x.id === 'zz539-srv'; });
  var rr = rec && rec.resourceRequests[0];
  var tk = rr && tickets.find(function(x){ return x.id === rr.ticketId; });
  var out = { reg: { rrStatus: rr && rr.status, rrTicketId: rr && rr.ticketId,
      ticketStatus: tk && tk.status, origin: tk && tk.origin, categoryId: tk && tk.categoryId, priority: tk && tk.priority,
      assigneeIsNet: !!(tk && tk.assigneeId && tk.assigneeId === firstNetRosterId()),
      code: tk && tk.code, title: tk && tk.title,
      hist: tk ? tk.history.map(function(h){ return h.text; }).join(' | ') : '' },
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '), notifCount: notifs.length,
    tkId: tk ? tk.id : '' };
  // Regression: blank server name refused, no ticket/log/notification.
  var beforeLog = changeLog.length, beforeNotif = notifs.length, ticketsBefore = tickets.length;
  document.getElementById('sName').value = '';
  registerResourceRequest('ZZ539 نباید ثبت شود', 'ZZ539');
  await sleep(200);
  out.refused = { ticketsDelta: tickets.length - ticketsBefore,
    logDelta: changeLog.length - beforeLog, notifDelta: notifs.length - beforeNotif };
  // Cleanup fake records directly (no handlers, no extra log entries).
  servers = servers.filter(function(x){ return x.id !== 'zz539-srv'; });
  if (tk) tickets = tickets.filter(function(x){ return x.id !== tk.id; });
  srvEditId = null;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V539-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.39-RESREQ-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1 };
  check('V539-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V539-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function registerResourceRequest(');
  const j = tpl.indexOf('function decideResourceRequest(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V539-0c marker v5.39-RESREQ-NOTIF once in template, inside registerResourceRequest', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V539-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V539-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V539-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
    const fx = await evj(`(function(){ return JSON.stringify({ fn1: typeof registerResourceRequest, fn2: typeof decideResourceRequest, fn3: typeof renderResourceRequests, net: !!firstNetRosterId() }); })()`);
  check('V539-4 resreq handlers loaded, network expert available', fx.fn1 === 'function' && fx.fn2 === 'function' && fx.fn3 === 'function' && fx.net === true, JSON.stringify(fx));
  const r = await scenario();
  check('V539-5 THE BUG: registering a resource request creates the routed ticket + records ticket notification for it', !!r.reg && r.reg.ticketStatus === 'open' && r.reg.origin === 'resreq' && r.reg.categoryId === 'tc-network' && r.reg.priority === 'high' && r.reg.assigneeIsNet === true && r.notifs.indexOf('ticket:' + r.tkId + ':تیکت درخواست افزایش منابع تازه ' + r.reg.code + ' ثبت شد: درخواست افزایش منابع «ZZ539 سرور منابع»') >= 0, JSON.stringify(r));
  check('V539-6 resource request pending, linked to the new ticket, history + change log recorded', r.reg.rrStatus === 'pending' && r.reg.rrTicketId === r.tkId && r.reg.hist.indexOf('درخواست افزایش منابع ثبت شد') >= 0 && r.log.indexOf('add:ticket:تیکت ' + r.reg.code) >= 0, JSON.stringify(r));
  check('V539-7 exactly 1 notification and 1 change-log entry for the resource-request ticket', r.notifCount === 1 && r.logCount === 1, JSON.stringify(r));
  check('V539-8 regression: blank server name refused, no ticket, no log, no notification', r.refused.ticketsDelta === 0 && r.refused.logDelta === 0 && r.refused.notifDelta === 0, JSON.stringify({ refused: r.refused }));
  check('V539-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
