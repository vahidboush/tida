// check-v523.js — v5.23 driver (marker v5.23-USER-REF-CHANGE-LOG):
// deleting a user status (renderUserStatusesMgr) or an employment type
// (renderEmploymentTypesMgr), adding a user status
// (openUserStatusEditor add branch) and saving an employment type
// (openEmploymentTypeEditor etSave, add and edit) changed records with
// NO logChange — renaming a user status logs logRefChange, and deleting
// a pool/category/canned/routing-rule/absence/role/department/post/
// access type logs logRefChange(..., 'حذف شد'), so the global change log
// silently missed who deleted/added/saved these user references.
// Fix: all four handlers logRefChange like their siblings.
// Pre-fix: V523-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.22 pre, 5.23 post).
// Writes v523-results.json + v523-console.log
// Usage: EXPECTED_VER=5.23 bash v2/driver/run-one.sh v523 check-v523.js profile-v523
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v523');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.22';
const LOG = OUT + '/v523-console.log';
const JSON_OUT = OUT + '/v523-results.json';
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

// Local-only scenario: stub store.save, fixture user status + employment
// types, click the real delete buttons, add a user status and save
// (edit + add) employment types through the real editor dialogs; then
// regressions (confirm-cancel employment-type delete, non-supervisor
// user-status delete refused).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  admin.level = 'sup';
  window.__confirmVal = true;
  USER_STATUSES = USER_STATUSES.filter(function(x){ return x.indexOf('ZZوضعیت523') !== 0; });
  USER_STATUS_WITH_RETURN = USER_STATUS_WITH_RETURN.filter(function(x){ return x.indexOf('ZZوضعیت523') !== 0; });
  employmentTypes = employmentTypes.filter(function(t){ return t.id.indexOf('et-v523') !== 0; });
  USER_STATUSES.push('ZZوضعیت523');
  employmentTypes.push({ id: 'et-v523', name: 'ZZاستخدام523', canAblagh: true, canDeliver: false });
  employmentTypes.push({ id: 'et-v523e', name: 'ZZاستخدام523ویرایش', canAblagh: true, canDeliver: false });
  renderUserStatusesMgr(); renderEmploymentTypesMgr();
  document.querySelector('#userStatusesMgr [data-sdel="ZZوضعیت523"]').click();
  document.querySelector('#employmentTypesMgr [data-etdel="et-v523"]').click();
  openUserStatusEditor(null);
  document.getElementById('usName').value = 'ZZوضعیت523تازه';
  document.getElementById('usSave').click();
  openEmploymentTypeEditor('et-v523e');
  document.getElementById('etName').value = 'ZZاستخدام523ویرایشتازه';
  document.getElementById('etDeliver').checked = true;
  document.getElementById('etSave').click();
  openEmploymentTypeEditor(null);
  document.getElementById('etName').value = 'ZZاستخدام523تازه';
  document.getElementById('etSave').click();
  var out = {
    statusGone: USER_STATUSES.indexOf('ZZوضعیت523') < 0,
    statusAdded: USER_STATUSES.indexOf('ZZوضعیت523تازه') >= 0,
    etGone: !employmentTypes.some(function(t){ return t.id === 'et-v523'; }),
    etEdited: employmentTypes.some(function(t){ return t.id === 'et-v523e' && t.name === 'ZZاستخدام523ویرایشتازه' && t.canDeliver === true; }),
    etAdded: employmentTypes.some(function(t){ return t.name === 'ZZاستخدام523تازه'; }),
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression 1: confirm-cancel employment-type delete keeps it, no log entry.
  employmentTypes.push({ id: 'et-v523-keep', name: 'ZZاستخدام523نگه', canAblagh: false, canDeliver: false });
  renderEmploymentTypesMgr();
  window.__confirmVal = false;
  var beforeLog = changeLog.length;
  document.querySelector('#employmentTypesMgr [data-etdel="et-v523-keep"]').click();
  out.cancel = { kept: employmentTypes.some(function(t){ return t.id === 'et-v523-keep'; }), logDelta: changeLog.length - beforeLog };
  window.__confirmVal = true;
  // Regression 2: non-supervisor user-status delete refused, no log entry.
  USER_STATUSES.push('ZZوضعیت523نگه');
  renderUserStatusesMgr();
  admin.level = 'op';
  beforeLog = changeLog.length;
  document.querySelector('#userStatusesMgr [data-sdel="ZZوضعیت523نگه"]').click();
  out.opRefused = { kept: USER_STATUSES.indexOf('ZZوضعیت523نگه') >= 0, logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  USER_STATUSES = USER_STATUSES.filter(function(x){ return x.indexOf('ZZوضعیت523') !== 0; });
  USER_STATUS_WITH_RETURN = USER_STATUS_WITH_RETURN.filter(function(x){ return x.indexOf('ZZوضعیت523') !== 0; });
  employmentTypes = employmentTypes.filter(function(t){ return t.id.indexOf('et-v523') !== 0 && t.name.indexOf('ZZاستخدام523') !== 0; });
  renderUserStatusesMgr(); renderEmploymentTypesMgr();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V523-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.23-USER-REF-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1 };
  check('V523-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V523-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderUserStatusesMgr(');
  const j = tpl.indexOf('function renderNetEqTypesMgr(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V523-0c marker v5.23-USER-REF-CHANGE-LOG once in template, inside renderUserStatusesMgr..renderNetEqTypesMgr', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V523-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V523-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V523-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ cats: USER_STATUSES.length, rules: employmentTypes.length, routingEl: !!document.getElementById('userStatusesMgr') && !!document.getElementById('employmentTypesMgr'), fn1: typeof renderUserStatusesMgr }); })()`);
  check('V523-4 user-status/employment-type managers present, reference lists loaded', fx.cats > 0 && fx.routingEl === true && fx.fn1 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V523-5 THE BUG: user-status delete + add record edit/add settings change log naming the status', r.statusGone === true && r.statusAdded === true && r.log.indexOf('edit:settings:وضعیت کاربر «ZZوضعیت523»:') >= 0 && r.log.indexOf('حذف شد') >= 0 && r.log.indexOf('add:settings:وضعیت کاربر «ZZوضعیت523تازه»:') >= 0, JSON.stringify(r));
  check('V523-6 THE BUG: employment-type delete + save (edit and add) record their own settings change log naming the type', r.etGone === true && r.etEdited === true && r.etAdded === true && r.log.indexOf('edit:settings:نوع استخدام «ZZاستخدام523»:') >= 0 && r.log.indexOf('edit:settings:نوع استخدام «ZZاستخدام523ویرایشتازه»:') >= 0 && r.log.indexOf('add:settings:نوع استخدام «ZZاستخدام523تازه»:') >= 0, JSON.stringify(r));
  check('V523-7 exactly 5 change-log entries for the delete/add/save operations', r.logCount === 5, JSON.stringify(r));
  check('V523-8 regression: confirm-cancel employment-type delete kept/no log; non-supervisor user-status delete refused/no log', r.cancel.kept === true && r.cancel.logDelta === 0 && r.opRefused.kept === true && r.opRefused.logDelta === 0, JSON.stringify({ cancel: r.cancel, opRefused: r.opRefused }));
  check('V523-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
