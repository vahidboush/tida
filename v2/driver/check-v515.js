// check-v515.js — v5.15 driver (marker v5.15-AD-TRANSFER-CHANGE-LOG):
// saveAdUpdate creates two tickets on an AD Office/OU transfer — the
// destination work ticket (origin ad-update) and the source departure
// notice (origin transfer-notice) — with ticketHist but NO logChange;
// every other ticket-creation path records logChange('add','ticket')
// (manual create v5.06 follow-up, auto-ticket), so the global change
// log silently missed AD transfer tickets (only the user edit was
// logged). Fix: both creations logChange like their siblings.
// Pre-fix: V515-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.14 pre, 5.15 post).
// Writes v515-results.json + v515-console.log
// Usage: EXPECTED_VER=5.15 bash v2/driver/run-one.sh v515 check-v515.js profile-v515
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v515');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.14';
const LOG = OUT + '/v515-console.log';
const JSON_OUT = OUT + '/v515-results.json';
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
// person moving ZZواحد قدیم515 -> ZZواحد تازه515, then run the real
// saveAdUpdate; then a no-change run (changed:[]) as regression.
const scenario = () => evj(`(async function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  tickets = tickets.filter(function(x){ return (x.ablaghRef || '').indexOf('ZZ515') !== 0; });
  users = users.filter(function(x){ return x.id !== 'U-V515'; });
  var OLD = 'ZZواحد قدیم515', NEW = 'ZZواحد تازه515';
  users.push({ id: 'U-V515', firstName: 'ZZ', lastName: 'منتقل515', nationalId: '0000000515', unit: OLD, office: OLD, ou: OLD, adDn: 'CN=ZZ515,OU=old,DC=am,DC=local', status: 'در حال کار' });
  var rosterBak = admin.roster;
  admin.roster = [
    { id: 'OP-V515-OLD', name: 'ZZراهبر مبدأ515', roleId: 'role-op', scopes: [OLD] },
    { id: 'OP-V515-NEW', name: 'ZZراهبر مقصد515', roleId: 'role-op', scopes: [NEW] }
  ];
  adInfoCache['U-V515'] = { dn: 'CN=ZZ515,OU=old,DC=am,DC=local', office: OLD, ou: 'OU=old,DC=am,DC=local', cn: 'ZZ منتقل515', sam: '' };
  adStatusCache = { ouMap: {} };
  adStatusCache.ouMap[OLD] = 'OU=old,DC=am,DC=local';
  adStatusCache.ouMap[NEW] = 'OU=new,DC=am,DC=local';
  adUpdatingUserId = 'U-V515';
  ['adUpdOffice', 'adUpdOu'].forEach(function(id){
    var sel = document.getElementById(id);
    [OLD, NEW].forEach(function(v){ var o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
    sel.value = NEW;
  });
  document.getElementById('adUpdAblagh').value = 'ZZ515-1';
  document.getElementById('adUpdErr').textContent = '';
  adWritesLocked = function(){ return false; };
  adCall = async function(){ return { changed: ['office', 'ou'] }; };
  renderUserDetail = function(){};
  admin.level = 'sup';
  await saveAdUpdate();
  var created = tickets.filter(function(x){ return (x.ablaghRef || '') === 'ZZ515-1'; });
  var work = created.find(function(x){ return x.origin === 'ad-update'; }) || {};
  var notice = created.find(function(x){ return x.origin === 'transfer-notice'; }) || {};
  var out = {
    work: { code: work.code || '', assigneeId: work.assigneeId || '', status: work.status || '', hist: (work.history || []).map(function(h){ return h.text; }).join(' | ') },
    notice: { code: notice.code || '', assigneeId: notice.assigneeId || '', status: notice.status || '', hist: (notice.history || []).map(function(h){ return h.text; }).join(' | ') },
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length,
    addTicket: changeLog.filter(function(c){ return c.action === 'add' && c.kind === 'ticket'; }).length,
    err: document.getElementById('adUpdErr').textContent
  };
  // Regression: no AD change -> no tickets, no add:ticket entries.
  changeLog = [];
  var before = tickets.length;
  document.getElementById('adUpdAblagh').value = 'ZZ515-2';
  adCall = async function(){ return { changed: [] }; };
  await saveAdUpdate();
  out.noChange = { newTickets: tickets.length - before,
    addTicket: changeLog.filter(function(c){ return c.action === 'add' && c.kind === 'ticket'; }).length };
  admin.roster = rosterBak;
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V515-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.15-AD-TRANSFER-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1 };
  check('V515-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V515-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('async function saveAdUpdate(');
  const j = tpl.indexOf('async function adResetForUser(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V515-0c marker v5.15-AD-TRANSFER-CHANGE-LOG once in template, inside saveAdUpdate', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V515-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V515-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V515-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ users: users.length, drawer: !!document.getElementById('adUpdOffice') && !!document.getElementById('adUpdOu') && !!document.getElementById('adUpdAblagh'), fn: typeof saveAdUpdate }); })()`);
  check('V515-4 AD update drawer + saveAdUpdate present, users loaded', fx.users > 0 && fx.drawer === true && fx.fn === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V515-5 THE BUG: destination work ticket created for the new-unit operator and records add/ticket change log naming it + ablagh', r.work.assigneeId === 'OP-V515-NEW' && r.work.hist.indexOf('از تغییر Office/OU در AD ساخته شد') >= 0 && r.log.indexOf('add:ticket:') >= 0 && r.work.code !== '' && r.log.indexOf(r.work.code) >= 0 && r.log.indexOf('ZZ515-1') >= 0, JSON.stringify(r));
  check('V515-6 THE BUG: departure notice created for the source operator and records its own add/ticket change log naming it', r.notice.assigneeId === 'OP-V515-OLD' && r.notice.hist.indexOf('اطلاع‌رسانی انتقال') >= 0 && r.notice.code !== '' && r.log.indexOf(r.notice.code) >= 0 && r.log.indexOf('اطلاع‌رسانی انتقال') >= 0, JSON.stringify(r));
  check('V515-7 exactly 2 add/ticket entries plus the user-edit entry (3 total), no AD error', r.addTicket === 2 && r.logCount === 3 && r.log.indexOf('edit:user:') >= 0 && r.err === '', JSON.stringify(r));
  check('V515-8 regression: no-change AD save creates no tickets and no add/ticket entries', r.noChange.newTickets === 0 && r.noChange.addTicket === 0, JSON.stringify(r.noChange));
  check('V515-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
