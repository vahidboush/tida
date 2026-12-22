// check-v541.js — v5.41 driver (marker v5.41-AD-TRANSFER-NOTIF):
// saveAdUpdate creates two tickets on an AD Office/OU transfer — the
// destination work ticket (origin ad-update) and the source departure
// notice (origin transfer-notice) — with ticketHist + logChange (v5.15)
// but NO pushNotif; every sibling ticket creation path notifies (manual
// create, follow-up v4.03, auto-ticket from monitoring, setup v5.38,
// resource request v5.39), so the notification bell silently missed both
// AD transfer tickets. Fix: both creations pushNotif('ticket', ...)
// like their siblings.
// Pre-fix: V541-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.40 pre, 5.41 post).
// Writes v541-results.json + v541-console.log
// Usage: EXPECTED_VER=5.41 bash v2/driver/run-one.sh v541 check-v541.js profile-v541
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v541');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.40';
const LOG = OUT + '/v541-console.log';
const JSON_OUT = OUT + '/v541-results.json';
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
// Local-only scenario: stub the AD write (adCall/adWritesLocked), a
// controlled roster (source + destination operators) and one fixture
// person moving ZZواحد قدیم541 -> ZZواحد تازه541, then run the real
// saveAdUpdate; then a no-change run (changed:[]) as regression.
const scenario = () => evj(`(async function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  notifs = [];
  tickets = tickets.filter(function(x){ return (x.ablaghRef || '').indexOf('ZZ541') !== 0; });
  users = users.filter(function(x){ return x.id !== 'U-V541'; });
  var OLD = 'ZZواحد قدیم541', NEW = 'ZZواحد تازه541';
  users.push({ id: 'U-V541', firstName: 'ZZ', lastName: 'منتقل541', nationalId: '0000000541', unit: OLD, office: OLD, ou: OLD, adDn: 'CN=ZZ541,OU=old,DC=am,DC=local', status: 'در حال کار' });
  var rosterBak = admin.roster;
  admin.roster = [
    { id: 'OP-V541-OLD', name: 'ZZراهبر مبدأ541', roleId: 'role-op', scopes: [OLD] },
    { id: 'OP-V541-NEW', name: 'ZZراهبر مقصد541', roleId: 'role-op', scopes: [NEW] }
  ];
  adInfoCache['U-V541'] = { dn: 'CN=ZZ541,OU=old,DC=am,DC=local', office: OLD, ou: 'OU=old,DC=am,DC=local', cn: 'ZZ منتقل541', sam: '' };
  adStatusCache = { ouMap: {} };
  adStatusCache.ouMap[OLD] = 'OU=old,DC=am,DC=local';
  adStatusCache.ouMap[NEW] = 'OU=new,DC=am,DC=local';
  adUpdatingUserId = 'U-V541';
  ['adUpdOffice', 'adUpdOu'].forEach(function(id){
    var sel = document.getElementById(id);
    [OLD, NEW].forEach(function(v){ var o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
    sel.value = NEW;
  });
  document.getElementById('adUpdAblagh').value = 'ZZ541-1';
  document.getElementById('adUpdErr').textContent = '';
  adWritesLocked = function(){ return false; };
  adCall = async function(){ return { changed: ['office', 'ou'] }; };
  renderUserDetail = function(){};
  admin.level = 'sup';
  await saveAdUpdate();
  var created = tickets.filter(function(x){ return (x.ablaghRef || '') === 'ZZ541-1'; });
  var work = created.find(function(x){ return x.origin === 'ad-update'; }) || {};
  var notice = created.find(function(x){ return x.origin === 'transfer-notice'; }) || {};
  var out = {
    work: { id: work.id || '', code: work.code || '', assigneeId: work.assigneeId || '', status: work.status || '', hist: (work.history || []).map(function(h){ return h.text; }).join(' | ') },
    notice: { id: notice.id || '', code: notice.code || '', assigneeId: notice.assigneeId || '', status: notice.status || '', hist: (notice.history || []).map(function(h){ return h.text; }).join(' | ') },
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length,
    addTicket: changeLog.filter(function(c){ return c.action === 'add' && c.kind === 'ticket'; }).length,
    notifs: notifs.map(function(n){ return n.kind + ':' + n.ref + ':' + n.text; }).join(' | '),
    notifCount: notifs.length,
    err: document.getElementById('adUpdErr').textContent
  };
  // Regression: no AD change -> no tickets, no add:ticket entries.
  changeLog = [];
  var before = tickets.length, beforeNotif = notifs.length;
  document.getElementById('adUpdAblagh').value = 'ZZ541-2';
  adCall = async function(){ return { changed: [] }; };
  await saveAdUpdate();
  out.noChange = { newTickets: tickets.length - before, notifDelta: notifs.length - beforeNotif,
    addTicket: changeLog.filter(function(c){ return c.action === 'add' && c.kind === 'ticket'; }).length };
  admin.roster = rosterBak;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V541-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.41-AD-TRANSFER-NOTIF';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'), m530: cnt('v5.30-NOTIF-CHANNEL-CHANGE-LOG'), m531: cnt('v5.31-AUDIT'), m532: cnt('v5.32-LOGINBG-DEVTAG-CHANGE-LOG'), m533: cnt('v5.33-RESREQ-CHANGE-LOG'), m535: cnt('v5.35-SETUPTICKET-CHANGE-LOG'), m536: cnt('v5.36-FIRSTREPLY-CHANGE-LOG'), m538: cnt('v5.38-SETUPTICKET-NOTIF'), m539: cnt('v5.39-RESREQ-NOTIF'), m540: cnt('v5.40-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1, m530: 1, m531: 0, m532: 1, m533: 1, m535: 1, m536: 1, m538: 1, m539: 1, m540: 0 };
  check('V541-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V541-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('async function saveAdUpdate(');
  const j = tpl.indexOf('async function adResetForUser(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V541-0c marker v5.41-AD-TRANSFER-NOTIF once in template, inside saveAdUpdate', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V541-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V541-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V541-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ users: users.length, drawer: !!document.getElementById('adUpdOffice') && !!document.getElementById('adUpdOu') && !!document.getElementById('adUpdAblagh'), fn: typeof saveAdUpdate }); })()`);
  check('V541-4 AD update drawer + saveAdUpdate present, users loaded', fx.users > 0 && fx.drawer === true && fx.fn === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V541-5 THE BUG: destination work ticket created for the new-unit operator and records ticket notification for it', r.work.assigneeId === 'OP-V541-NEW' && r.work.hist.indexOf('از تغییر Office/OU در AD ساخته شد') >= 0 && r.work.code !== '' && r.notifs.indexOf('ticket:' + r.work.id + ':تیکت انتقال تازه ' + r.work.code + ' ثبت شد: انتقال در AD:') >= 0, JSON.stringify(r));
  check('V541-6 THE BUG: departure notice created for the source operator and records its own ticket notification', r.notice.assigneeId === 'OP-V541-OLD' && r.notice.hist.indexOf('اطلاع‌رسانی انتقال') >= 0 && r.notice.code !== '' && r.notifs.indexOf('ticket:' + r.notice.id + ':تیکت اطلاع‌رسانی انتقال تازه ' + r.notice.code + ' ثبت شد: انتقال ') >= 0, JSON.stringify(r));
  check('V541-7 exactly 2 notifications, 2 add/ticket entries plus the user-edit entry (3 log total), no AD error', r.notifCount === 2 && r.addTicket === 2 && r.logCount === 3 && r.log.indexOf('edit:user:') >= 0 && r.err === '', JSON.stringify(r));
  check('V541-8 regression: no-change AD save creates no tickets, no add/ticket entries, no notifications', r.noChange.newTickets === 0 && r.noChange.addTicket === 0 && r.noChange.notifDelta === 0, JSON.stringify(r.noChange));
  check('V541-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
