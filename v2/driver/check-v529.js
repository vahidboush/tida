// check-v529.js — v5.29 driver (marker v5.29-ORG-IDENTITY-CHANGE-LOG):
// saving/resetting the org name (orgNameSet, via orgNameSaveBtn/
// orgNameResetBtn) and setting/resetting the org logo (orgLogoSet, via
// orgLogoFileChanged/orgLogoResetBtn) in the org-identity settings changed
// global settings with NO logChange — every sibling settings manager
// (posts/roles/departments/categories/routing/access types/user statuses/
// employment types/neteq types/sysref/asset tags/canned/units/supervisor
// username/unified config) records logRefChange, so the global change log
// silently missed who renamed the organization or swapped its logo.
// Fix: orgNameSet and orgLogoSet logRefChange with before/after summaries
// like their siblings (reset paths inherit it through the same setters).
// Pre-fix: V529-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.28 pre, 5.29 post).
// Writes v529-results.json + v529-console.log
// Usage: EXPECTED_VER=5.29 bash v2/driver/run-one.sh v529 check-v529.js profile-v529
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v529');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.28';
const LOG = OUT + '/v529-console.log';
const JSON_OUT = OUT + '/v529-results.json';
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

// Local-only scenario: stub store.save + store._fetch, save a ZZ org name
// through the real settings inputs, set a ZZ org logo and reset it through
// the real setters, then regression (non-supervisor org-name save refused,
// no log entry; invalid logo refused, no log entry); originals restored
// by direct assignment afterwards.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  store._fetch = function(){ return Promise.resolve({ json: function(){ return Promise.resolve({ ok: true }); } }); };
  changeLog = [];
  admin.level = 'sup';
  renderOrgNameSettings(); renderOrgLogoSettings();
  var origName = orgNameGet();
  var origLogo = orgLogoGet();
  document.getElementById('orgFullInput').value = 'سازمان آزمایشی ZZ529';
  document.getElementById('orgShortInput').value = 'ZZ529';
  document.getElementById('orgNameSaveBtn').click();
  var nameSaved = orgNameGet().full === 'سازمان آزمایشی ZZ529' && orgNameGet().short === 'ZZ529';
  var zzLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  var logoSet = orgLogoSet(zzLogo) === true && orgLogoGet() === zzLogo;
  var logoReset = orgLogoReset() === true && orgLogoGet() === '';
  var out = {
    nameSaved: nameSaved, origFull: origName.full, origShort: origName.short,
    logoSet: logoSet, logoReset: logoReset, origLogoLen: origLogo.length,
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression: non-supervisor org-name save refused/kept/no log;
  // invalid (non-image) logo refused/kept/no log.
  admin.level = 'op';
  var beforeLog = changeLog.length;
  var refused = orgNameSet('نام غیرمجاز ZZ529', 'ZZ529X') === false;
  out.nonSupRefused = { refused: refused, kept: orgNameGet().full === 'سازمان آزمایشی ZZ529', logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  beforeLog = changeLog.length;
  var badLogo = orgLogoSet('data:text/html;base64,PHNjcmlwdD4=') === false;
  out.badLogoRefused = { refused: badLogo, kept: orgLogoGet() === '', logDelta: changeLog.length - beforeLog };
  // Restore originals directly (no setters, no extra log entries).
  var nrec = orgNamePrefs.find(function(p){ return p.id === 'orgname'; });
  if (nrec) { nrec.full = origName.full; nrec.short = origName.short; }
  var lrec = orgLogoPrefs.find(function(p){ return p.id === 'orglogo'; });
  if (lrec) lrec.data = origLogo;
  applyOrgName(); applyOrgLogo(); renderOrgNameSettings(); renderOrgLogoSettings();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V529-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.29-ORG-IDENTITY-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0 };
  check('V529-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V529-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function orgNameSet(');
  const j = tpl.indexOf('function orgLogoResetFromSettings(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V529-0c marker v5.29-ORG-IDENTITY-CHANGE-LOG once in template, inside orgNameSet..orgLogoResetFromSettings', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V529-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V529-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V529-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
    const fx = await evj(`(function(){ return JSON.stringify({ orgEl: !!document.getElementById('orgFullInput') && !!document.getElementById('orgShortInput') && !!document.getElementById('orgNameSaveBtn') && !!document.getElementById('orgLogoFileInput'), fn1: typeof orgNameSet, fn2: typeof orgLogoSet, full: orgNameGet().full }); })()`);
  check('V529-4 org-identity inputs present, org name/logo setters loaded', fx.orgEl === true && fx.fn1 === 'function' && fx.fn2 === 'function' && fx.full.length > 0, JSON.stringify(fx));
  const r = await scenario();
  check('V529-5 THE BUG: org name save records settings change log old -> new', r.nameSaved === true && r.log.indexOf('edit:settings:نام سازمان:') >= 0 && r.log.indexOf('سازمان آزمایشی ZZ529') >= 0 && r.log.indexOf(r.origFull) >= 0, JSON.stringify(r));
  check('V529-6 THE BUG: org logo set + reset record settings change log (default -> custom -> default)', r.logoSet === true && r.logoReset === true && r.log.indexOf('edit:settings:لوگوی سازمان:') >= 0 && r.log.indexOf('پیش‌فرض داخلی') >= 0 && r.log.indexOf('لوگوی سفارشی') >= 0, JSON.stringify(r));
  check('V529-7 exactly 3 change-log entries for name save + logo set + logo reset', r.logCount === 3, JSON.stringify(r));
  check('V529-8 regression: non-supervisor org-name save and invalid logo refused/kept/no log', r.nonSupRefused.refused === true && r.nonSupRefused.kept === true && r.nonSupRefused.logDelta === 0 && r.badLogoRefused.refused === true && r.badLogoRefused.kept === true && r.badLogoRefused.logDelta === 0, JSON.stringify({ nonSupRefused: r.nonSupRefused, badLogoRefused: r.badLogoRefused }));
  check('V529-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
