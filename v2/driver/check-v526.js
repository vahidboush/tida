// check-v526.js — v5.26 driver (marker v5.26-UNIT-SYSREF-CHANGE-LOG):
// adding a unit (addUnitBtn in initMyUnit), editing a unit and deleting
// a unit (renderUnitsList save/del branches) and deleting a system
// reference-list item (renderSysRefMgr data-srdel) changed records with
// NO logChange — adding/editing the same sysref list (openSysRefEditor)
// records logRefChange, and deleting a pool/category/canned/routing-
// rule/absence/role/department/post/access type/user status/employment
// type/asset reference logs logRefChange(..., 'حذف شد'), so the global
// change log silently missed who added/edited/deleted a unit (ticket
// referral destination / coverage scope / round-robin) or deleted a
// sysref item. Fix: all four handlers logRefChange like their siblings.
// Pre-fix: V526-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.25 pre, 5.26 post).
// Writes v526-results.json + v526-console.log
// Usage: EXPECTED_VER=5.26 bash v2/driver/run-one.sh v526 check-v526.js profile-v526
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v526');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.25';
const LOG = OUT + '/v526-console.log';
const JSON_OUT = OUT + '/v526-results.json';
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

// Local-only scenario: stub store.save, add a ZZ unit through the real
// unitsDlg inputs, edit it, delete a second ZZ unit, delete a ZZ sysref
// item; then regressions (confirm-cancel unit delete, non-supervisor
// sysref delete refused).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  admin.level = 'sup';
  window.__confirmVal = true;
  units = units.filter(function(u){ return u.n.indexOf('ZZواحد526') !== 0; });
  sysRefLists = sysRefLists.filter(function(x){ return x.id.indexOf('sr-zz526') !== 0; });
  fillUnitGroupSelect();
  document.getElementById('newUnitName').value = 'ZZواحد526';
  document.getElementById('newUnitGroup').value = 'اداره‌ها';
  document.getElementById('newUnitBuilding').value = 'ZZساختمان526';
  document.getElementById('addUnitBtn').click();
  var added = units.some(function(u){ return u.n === 'ZZواحد526' && u.g === 'اداره‌ها' && u.b === 'ZZساختمان526'; });
  var idx = units.findIndex(function(u){ return u.n === 'ZZواحد526'; });
  document.querySelector('#unitsList [data-uact="rename"][data-idx="' + idx + '"]').click();
  var row = document.querySelector('#unitsList .u-edit-name').closest('.unit-row');
  row.querySelector('.u-edit-name').value = 'ZZواحد526ویرایش';
  row.querySelector('.u-edit-building').value = 'ZZساختمان526ب';
  row.querySelector('[data-uact="save"]').click();
  var edited = units.some(function(u){ return u.n === 'ZZواحد526ویرایش' && u.b === 'ZZساختمان526ب'; });
  units.push({ g: 'اداره‌ها', n: 'ZZواحد526حذف', b: 'ZZساختمان526حذف' });
  renderUnitsList();
  var didx = units.findIndex(function(u){ return u.n === 'ZZواحد526حذف'; });
  document.querySelector('#unitsList [data-uact="del"][data-idx="' + didx + '"]').click();
  sysRefLists.push(normalizeSysRefList({ id: 'sr-zz526', list: 'category', name: 'ZZمرجع526' }));
  renderSysRefMgr();
  document.querySelector('#sysRefMgr [data-srdel="sr-zz526"]').click();
  var out = {
    added: added,
    edited: edited,
    unitGone: !units.some(function(u){ return u.n === 'ZZواحد526حذف'; }),
    sysrefGone: !sysRefLists.some(function(x){ return x.id === 'sr-zz526'; }),
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression 1: confirm-cancel unit delete keeps it, no log entry.
  units.push({ g: 'اداره‌ها', n: 'ZZواحد526نگه', b: '' });
  renderUnitsList();
  window.__confirmVal = false;
  var beforeLog = changeLog.length;
  var kidx = units.findIndex(function(u){ return u.n === 'ZZواحد526نگه'; });
  document.querySelector('#unitsList [data-uact="del"][data-idx="' + kidx + '"]').click();
  out.cancel = { kept: units.some(function(u){ return u.n === 'ZZواحد526نگه'; }), logDelta: changeLog.length - beforeLog };
  window.__confirmVal = true;
  // Regression 2: non-supervisor sysref delete refused, no log entry.
  sysRefLists.push(normalizeSysRefList({ id: 'sr-zz526-keep', list: 'category', name: 'ZZمرجع526نگه' }));
  renderSysRefMgr();
  admin.level = 'op';
  beforeLog = changeLog.length;
  document.querySelector('#sysRefMgr [data-srdel="sr-zz526-keep"]').click();
  out.opRefused = { kept: sysRefLists.some(function(x){ return x.id === 'sr-zz526-keep'; }), logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  units = units.filter(function(u){ return u.n.indexOf('ZZواحد526') !== 0; });
  sysRefLists = sysRefLists.filter(function(x){ return x.id.indexOf('sr-zz526') !== 0; });
  renderUnitsList(); renderSysRefMgr();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V526-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.26-UNIT-SYSREF-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0 };
  check('V526-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V526-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderSysRefMgr(');
  const j = tpl.indexOf('function openSysRefEditor(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V526-0c marker v5.26-UNIT-SYSREF-CHANGE-LOG once in template, inside renderSysRefMgr..openSysRefEditor', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V526-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V526-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V526-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
    const fx = await evj(`(function(){ return JSON.stringify({ cats: units.length, rules: sysRefLists.length, routingEl: !!document.getElementById('unitsList') && !!document.getElementById('sysRefMgr') && !!document.getElementById('addUnitBtn'), fn1: typeof renderUnitsList }); })()`);
  check('V526-4 units/sysref managers present, reference lists loaded', fx.cats > 0 && fx.rules > 0 && fx.routingEl === true && fx.fn1 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V526-5 THE BUG: unit add + unit edit record settings change log naming the unit (add before=null, edit before=old summary)', r.added === true && r.edited === true && r.log.indexOf('add:settings:واحد «ZZواحد526»:') >= 0 && r.log.indexOf('edit:settings:واحد «ZZواحد526ویرایش»:') >= 0 && r.log.indexOf('ZZساختمان526') >= 0, JSON.stringify(r));
  check('V526-6 THE BUG: unit delete + sysref-item delete record their own settings change log naming the record, حذف شد', r.unitGone === true && r.sysrefGone === true && r.log.indexOf('edit:settings:واحد «ZZواحد526حذف»:') >= 0 && r.log.indexOf('edit:settings:فهرست مرجع «دسته‌بندی»:') >= 0 && r.log.indexOf('ZZمرجع526') >= 0 && r.log.indexOf('حذف شد') >= 0, JSON.stringify(r));
  check('V526-7 exactly 4 change-log entries for the four operations', r.logCount === 4, JSON.stringify(r));
  check('V526-8 regression: confirm-cancel unit delete kept/no log; non-supervisor sysref delete refused/no log', r.cancel.kept === true && r.cancel.logDelta === 0 && r.opRefused.kept === true && r.opRefused.logDelta === 0, JSON.stringify({ cancel: r.cancel, opRefused: r.opRefused }));
  check('V526-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
