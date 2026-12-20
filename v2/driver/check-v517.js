// check-v517.js — v5.17 driver (marker v5.17-TICKET-REF-DELETE-CHANGE-LOG):
// deleting a ticket category (renderCatsMgr) or a canned reply
// (renderCannedMgr) removed the record with NO logChange — saving either
// one records logRefChange, and deleting a coverage pool logs
// logRefChange(..., 'حذف شد'), so the global change log silently missed
// who deleted a ticket category (SLA/routing reference) or canned reply.
// Fix: both delete handlers logRefChange like the pool delete.
// Pre-fix: V517-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.16 pre, 5.17 post).
// Writes v517-results.json + v517-console.log
// Usage: EXPECTED_VER=5.17 bash v2/driver/run-one.sh v517 check-v517.js profile-v517
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v517');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.16';
const LOG = OUT + '/v517-console.log';
const JSON_OUT = OUT + '/v517-results.json';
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
// Local-only scenario: stub store.save, fixture category + canned reply,
// click the real delete buttons; then regressions (in-use category
// refused, confirm-cancel canned delete).
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  changeLog = [];
  admin.level = 'sup';
  window.__confirmVal = true;
  ticketCats = ticketCats.filter(function(c){ return c.id.indexOf('TC-V517') !== 0; });
  cannedReplies = cannedReplies.filter(function(c){ return c.id.indexOf('CR-V517') !== 0; });
  tickets = tickets.filter(function(t){ return t.id !== 'T-V517'; });
  ticketCats.push({ id: 'TC-V517', name: 'ZZدسته517', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [] });
  cannedReplies.push({ id: 'CR-V517', title: 'ZZپاسخ517', text: 'متن پاسخ آماده تستی' });
  renderCatsMgr(); renderCannedMgr();
  document.querySelector('[data-cdel="TC-V517"]').click();
  document.querySelector('[data-cr-del="CR-V517"]').click();
  var out = {
    catGone: !ticketCats.some(function(c){ return c.id === 'TC-V517'; }),
    cannedGone: !cannedReplies.some(function(c){ return c.id === 'CR-V517'; }),
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression 1: in-use category delete is refused, no log entry.
  ticketCats.push({ id: 'TC-V517-USE', name: 'ZZدسته درگیر517', slaFirstH: 4, slaResolveH: 24, defaultAssigneeId: '', requiresAsset: false, topics: [] });
  tickets.push({ id: 'T-V517', code: 'T-V517', title: 'ZZتیکت517', categoryId: 'TC-V517-USE', status: 'open' });
  renderCatsMgr();
  var beforeLog = changeLog.length;
  document.querySelector('[data-cdel="TC-V517-USE"]').click();
  out.inUse = { kept: ticketCats.some(function(c){ return c.id === 'TC-V517-USE'; }), logDelta: changeLog.length - beforeLog };
  // Regression 2: confirm-cancel canned delete keeps it, no log entry.
  cannedReplies.push({ id: 'CR-V517-KEEP', title: 'ZZپاسخ ماندنی517', text: 'متن' });
  renderCannedMgr();
  window.__confirmVal = false;
  beforeLog = changeLog.length;
  document.querySelector('[data-cr-del="CR-V517-KEEP"]').click();
  out.cancel = { kept: cannedReplies.some(function(c){ return c.id === 'CR-V517-KEEP'; }), logDelta: changeLog.length - beforeLog };
  window.__confirmVal = true;
  ticketCats = ticketCats.filter(function(c){ return c.id.indexOf('TC-V517') !== 0; });
  cannedReplies = cannedReplies.filter(function(c){ return c.id.indexOf('CR-V517') !== 0; });
  tickets = tickets.filter(function(t){ return t.id !== 'T-V517'; });
  renderCatsMgr(); renderCannedMgr();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V517-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.17-TICKET-REF-DELETE-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1 };
  check('V517-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V517-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function renderCatsMgr(');
  const j = tpl.indexOf('function renderAccessTypesMgr(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V517-0c marker v5.17-TICKET-REF-DELETE-CHANGE-LOG once in template, inside renderCatsMgr..renderAccessTypesMgr', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V517-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V517-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V517-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
  const fx = await evj(`(function(){ return JSON.stringify({ cats: ticketCats.length, canned: cannedReplies.length, catsEl: !!document.getElementById('catsMgr'), cannedEl: !!document.getElementById('cannedMgr'), fn1: typeof renderCatsMgr, fn2: typeof renderCannedMgr }); })()`);
  check('V517-4 category/canned managers present, reference lists loaded', fx.cats > 0 && fx.catsEl === true && fx.cannedEl === true && fx.fn1 === 'function' && fx.fn2 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V517-5 THE BUG: category delete removes it and records edit/settings change log naming it + حذف شد', r.catGone === true && r.log.indexOf('edit:settings:دسته تیکت «ZZدسته517»') >= 0 && r.log.indexOf('حذف شد') >= 0, JSON.stringify(r));
  check('V517-6 THE BUG: canned-reply delete removes it and records its own edit/settings change log naming it', r.cannedGone === true && r.log.indexOf('edit:settings:پاسخ آماده «ZZپاسخ517»') >= 0, JSON.stringify(r));
  check('V517-7 exactly 2 change-log entries for the two deletes', r.logCount === 2, JSON.stringify(r));
  check('V517-8 regression: in-use category delete refused (kept, no log); confirm-cancel canned delete kept, no log', r.inUse.kept === true && r.inUse.logDelta === 0 && r.cancel.kept === true && r.cancel.logDelta === 0, JSON.stringify({ inUse: r.inUse, cancel: r.cancel }));
  check('V517-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
