// check-v520.js — v5.20 driver (marker v5.20-ROUTING-DEST-DELETE-CHANGE-LOG):
// deleting a role or a department (renderRolesMgr/renderDepartmentsMgr)
// removed the record with NO logChange — saving either records
// logRefChange, both are routing-rule destinations (destKind role/dept),
// and deleting a pool/category/canned/routing-rule/absence logs
// logRefChange(..., 'حذف شد'), so the global change log silently missed
// who deleted a routing destination.
// Fix: both delete handlers logRefChange like their siblings.
// Pre-fix: V520-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.19 pre, 5.20 post).
// Writes v520-results.json + v520-console.log
// Usage: EXPECTED_VER=5.20 bash v2/driver/run-one.sh v520 check-v520.js profile-v520
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v520');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.19';
const LOG = OUT + '/v520-console.log';
const JSON_OUT = OUT + '/v520-results.json';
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

// Local-only scenario: stub store.save, fixture routing rule + absence,
// click the real delete buttons; then regressions (confirm-cancel rule
// delete, non-supervisor absence delete refused).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  admin.level = 'sup';
  window.__confirmVal = true;
  roles = roles.filter(function(r){ return r.id.indexOf('ROLE-V520') !== 0; });
  departments = departments.filter(function(d){ return d.id.indexOf('DEPT-V520') !== 0; });
  roles.push({ id: 'ROLE-V520', name: 'ZZنقش520', level: 'op', caps: ['tickets'] });
  departments.push({ id: 'DEPT-V520', name: 'ZZاداره520', parentId: '' });
  window.__rolePickId = 'ROLE-V520';
  renderRolesMgr(); renderDepartmentsMgr();
  document.querySelector('[data-rdel="ROLE-V520"]').click();
  document.querySelector('[data-ddel="DEPT-V520"]').click();
  var out = {
    roleGone: !roles.some(function(r){ return r.id === 'ROLE-V520'; }),
    deptGone: !departments.some(function(d){ return d.id === 'DEPT-V520'; }),
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression 1: confirm-cancel department delete keeps it, no log entry.
  departments.push({ id: 'DEPT-V520-KEEP', name: 'ZZاداره520نگه', parentId: '' });
  renderDepartmentsMgr();
  window.__confirmVal = false;
  var beforeLog = changeLog.length;
  document.querySelector('[data-ddel="DEPT-V520-KEEP"]').click();
  out.cancel = { kept: departments.some(function(d){ return d.id === 'DEPT-V520-KEEP'; }), logDelta: changeLog.length - beforeLog };
  window.__confirmVal = true;
  // Regression 2: non-supervisor role delete refused, no log entry.
  roles.push({ id: 'ROLE-V520-KEEP', name: 'ZZنقش520نگه', level: 'op', caps: ['tickets'] });
  window.__rolePickId = 'ROLE-V520-KEEP';
  renderRolesMgr();
  admin.level = 'op';
  beforeLog = changeLog.length;
  document.querySelector('[data-rdel="ROLE-V520-KEEP"]').click();
  out.opRefused = { kept: roles.some(function(r){ return r.id === 'ROLE-V520-KEEP'; }), logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  roles = roles.filter(function(r){ return r.id.indexOf('ROLE-V520') !== 0; });
  departments = departments.filter(function(d){ return d.id.indexOf('DEPT-V520') !== 0; });
  renderRolesMgr(); renderDepartmentsMgr();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V520-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.20-ROUTING-DEST-DELETE-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1 };
  check('V520-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V520-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderRolesMgr(');
  const j = tpl.indexOf('function renderRoutingMgr(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V520-0c marker v5.20-ROUTING-DEST-DELETE-CHANGE-LOG once in template, inside renderRolesMgr..renderRoutingMgr', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V520-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V520-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V520-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ cats: roles.length, rules: departments.length, routingEl: !!document.getElementById('rolesMgr') && !!document.getElementById('departmentsMgr'), fn1: typeof renderRolesMgr }); })()`);
  check('V520-4 role/department managers present, reference lists loaded', fx.cats > 0 && fx.routingEl === true && fx.fn1 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V520-5 THE BUG: role delete removes it and records edit/settings change log naming role + حذف شد', r.roleGone === true && r.log.indexOf('edit:settings:نقش «ZZنقش520»:') >= 0 && r.log.indexOf('حذف شد') >= 0, JSON.stringify(r));
  check('V520-6 THE BUG: department delete removes it and records its own edit/settings change log naming department', r.deptGone === true && r.log.indexOf('edit:settings:اداره «ZZاداره520»:') >= 0, JSON.stringify(r));
  check('V520-7 exactly 2 change-log entries for the two deletes', r.logCount === 2, JSON.stringify(r));
  check('V520-8 regression: confirm-cancel department delete kept/no log; non-supervisor role delete refused/no log', r.cancel.kept === true && r.cancel.logDelta === 0 && r.opRefused.kept === true && r.opRefused.logDelta === 0, JSON.stringify({ cancel: r.cancel, opRefused: r.opRefused }));
  check('V520-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
