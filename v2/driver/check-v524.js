// check-v524.js — v5.24 driver (marker v5.24-ASSET-REF-DELETE-CHANGE-LOG):
// deleting a network-equipment type (renderNetEqTypesMgr), a delivery
// item or delivery group (renderDelivItemsMgr) or an asset tag
// (renderAssetTagsMgr) removed the record with NO logChange — saving/
// adding all four records logRefChange, and deleting a pool/category/
// canned/routing-rule/absence/role/department/post/access type/user
// status/employment type logs logRefChange(..., 'حذف شد'), so the global
// change log silently missed who deleted these asset references.
// Fix: all four delete handlers logRefChange like their siblings.
// Pre-fix: V524-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.23 pre, 5.24 post).
// Writes v524-results.json + v524-console.log
// Usage: EXPECTED_VER=5.24 bash v2/driver/run-one.sh v524 check-v524.js profile-v524
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v524');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.23';
const LOG = OUT + '/v524-console.log';
const JSON_OUT = OUT + '/v524-results.json';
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

// Local-only scenario: stub store.save, fixture neteq type + delivery
// group/item + asset tag, click the real delete buttons; then
// regressions (confirm-cancel neteq-type delete, non-supervisor asset
// tag delete refused).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  admin.level = 'sup';
  window.__confirmVal = true;
  NETEQ_TYPES = NETEQ_TYPES.filter(function(x){ return x.indexOf('ZZنوع524') !== 0; });
  DELIVERY_GROUPS = DELIVERY_GROUPS.filter(function(g){ return g.group.indexOf('ZZگروه524') !== 0; });
  ASSET_TAGS = ASSET_TAGS.filter(function(t){ return t.id.indexOf('TG-v524') !== 0; });
  NETEQ_TYPES.push('ZZنوع524');
  DELIVERY_GROUPS.push({ group: 'ZZگروه524', items: ['ZZقلم524'] });
  DELIVERY_GROUPS.push({ group: 'ZZگروه524خالی', items: [] });
  syncDelivItems();
  ASSET_TAGS.push({ id: 'TG-v524', name: 'ZZبرچسب524' });
  renderNetEqTypesMgr(); renderDelivItemsMgr(); renderAssetTagsMgr();
  document.querySelector('#netEqTypesMgr [data-ntdel="ZZنوع524"]').click();
  document.querySelector('#delivItemsMgr [data-didel="ZZقلم524"]').click();
  document.querySelector('#delivItemsMgr [data-dgdel="ZZگروه524خالی"]').click();
  document.querySelector('#assetTagsMgr [data-atdel="TG-v524"]').click();
  var out = {
    ntGone: NETEQ_TYPES.indexOf('ZZنوع524') < 0,
    itemGone: DELIVERY_ITEMS.indexOf('ZZقلم524') < 0,
    groupGone: !DELIVERY_GROUPS.some(function(g){ return g.group === 'ZZگروه524خالی'; }),
    tagGone: !ASSET_TAGS.some(function(t){ return t.id === 'TG-v524'; }),
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression 1: confirm-cancel neteq-type delete keeps it, no log entry.
  NETEQ_TYPES.push('ZZنوع524نگه');
  renderNetEqTypesMgr();
  window.__confirmVal = false;
  var beforeLog = changeLog.length;
  document.querySelector('#netEqTypesMgr [data-ntdel="ZZنوع524نگه"]').click();
  out.cancel = { kept: NETEQ_TYPES.indexOf('ZZنوع524نگه') >= 0, logDelta: changeLog.length - beforeLog };
  window.__confirmVal = true;
  // Regression 2: non-supervisor asset-tag delete refused, no log entry.
  ASSET_TAGS.push({ id: 'TG-v524-keep', name: 'ZZبرچسب524نگه' });
  renderAssetTagsMgr();
  admin.level = 'op';
  beforeLog = changeLog.length;
  document.querySelector('#assetTagsMgr [data-atdel="TG-v524-keep"]').click();
  out.opRefused = { kept: ASSET_TAGS.some(function(t){ return t.id === 'TG-v524-keep'; }), logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  NETEQ_TYPES = NETEQ_TYPES.filter(function(x){ return x.indexOf('ZZنوع524') !== 0; });
  DELIVERY_GROUPS = DELIVERY_GROUPS.filter(function(g){ return g.group.indexOf('ZZگروه524') !== 0; });
  ASSET_TAGS = ASSET_TAGS.filter(function(t){ return t.id.indexOf('TG-v524') !== 0; });
  syncDelivItems();
  renderNetEqTypesMgr(); renderDelivItemsMgr(); renderAssetTagsMgr();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V524-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.24-ASSET-REF-DELETE-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1 };
  check('V524-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V524-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderNetEqTypesMgr(');
  const j = tpl.indexOf('function renderCannedMgr(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V524-0c marker v5.24-ASSET-REF-DELETE-CHANGE-LOG once in template, inside renderNetEqTypesMgr..renderCannedMgr', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V524-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V524-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V524-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
    const fx = await evj(`(function(){ return JSON.stringify({ cats: NETEQ_TYPES.length, rules: DELIVERY_GROUPS.length, routingEl: !!document.getElementById('netEqTypesMgr') && !!document.getElementById('delivItemsMgr') && !!document.getElementById('assetTagsMgr'), fn1: typeof renderNetEqTypesMgr }); })()`);
  check('V524-4 neteq-type/delivery-item/asset-tag managers present, reference lists loaded', fx.cats > 0 && fx.routingEl === true && fx.fn1 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V524-5 THE BUG: neteq-type delete + delivery-item delete record edit settings change log naming the record', r.ntGone === true && r.itemGone === true && r.log.indexOf('edit:settings:نوع تجهیز شبکه «ZZنوع524»:') >= 0 && r.log.indexOf('edit:settings:قلم تحویل «ZZقلم524»:') >= 0 && r.log.indexOf('حذف شد') >= 0, JSON.stringify(r));
  check('V524-6 THE BUG: delivery-group delete + asset-tag delete record their own settings change log naming the record', r.groupGone === true && r.tagGone === true && r.log.indexOf('edit:settings:گروه تحویل «ZZگروه524خالی»:') >= 0 && r.log.indexOf('edit:settings:برچسب «ZZبرچسب524»:') >= 0, JSON.stringify(r));
  check('V524-7 exactly 4 change-log entries for the four delete operations', r.logCount === 4, JSON.stringify(r));
  check('V524-8 regression: confirm-cancel neteq-type delete kept/no log; non-supervisor asset-tag delete refused/no log', r.cancel.kept === true && r.cancel.logDelta === 0 && r.opRefused.kept === true && r.opRefused.logDelta === 0, JSON.stringify({ cancel: r.cancel, opRefused: r.opRefused }));
  check('V524-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
