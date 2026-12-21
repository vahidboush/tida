// check-v530.js — v5.30 driver (marker v5.30-NOTIF-CHANNEL-CHANGE-LOG):
// saving the org SMTP settings (smtpSet, via smtpSaveBtn/
// smtpSaveFromSettings) and the org SMS settings (smsSet, via smsSaveBtn/
// smsSaveFromSettings) changed global notification-channel settings with NO
// logChange — every sibling settings manager (posts/roles/departments/
// categories/routing/access types/user statuses/employment types/neteq
// types/sysref/asset tags/canned/units/supervisor username/unified config/
// org name/org logo) records logRefChange, so the global change log silently
// missed who repointed the org email/SMS channels (password/API key are
// server-only and never in these records or the log summary).
// Fix: smtpSet and smsSet logRefChange with before/after summaries like
// their siblings.
// Pre-fix: V530-0c/5/6/7 fail (8/12). Post-bump 12/12.
// Env: SRV, EXPECTED_VER (5.29 pre, 5.30 post).
// Writes v530-results.json + v530-console.log
// Usage: EXPECTED_VER=5.30 bash v2/driver/run-one.sh v530 check-v530.js profile-v530
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v530');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '5.29';
const LOG = OUT + '/v530-console.log';
const JSON_OUT = OUT + '/v530-results.json';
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

// Local-only scenario: stub store.save + store._fetch, save ZZ SMTP and ZZ
// SMS settings through the real settings inputs/buttons, then regression
// (non-supervisor smtpSet/smsSet refused, no log entry); originals restored
// by direct assignment afterwards.
const scenario = () => evj(`(function(){
  store.save = function(){ return Promise.resolve(); };
  store._fetch = function(){ return Promise.resolve({ json: function(){ return Promise.resolve({ ok: true }); } }); };
  changeLog = [];
  admin.level = 'sup';
  renderSmtpSettings(); renderSmsSettings();
  var origSmtp = smtpGet();
  var origSms = smsGet();
  document.getElementById('smtpHostInput').value = 'mail-zz530.example.ir';
  document.getElementById('smtpPortInput').value = '587';
  document.getElementById('smtpSecurityInput').value = 'starttls';
  document.getElementById('smtpUserInput').value = 'zz530';
  document.getElementById('smtpFromInput').value = 'zz530@example.ir';
  document.getElementById('smtpChannelEmailInput').checked = true;
  document.getElementById('smtpSaveBtn').click();
  var smtpSaved = smtpGet().host === 'mail-zz530.example.ir' && smtpGet().channelEmail === true;
  document.getElementById('smsProviderInput').value = 'zz530sms';
  document.getElementById('smsEndpointInput').value = 'https://sms-zz530.example.ir/send';
  document.getElementById('smsSenderInput').value = '3000ZZ530';
  document.getElementById('smsChannelSmsInput').checked = true;
  document.getElementById('smsSaveBtn').click();
  var smsSaved = smsGet().provider === 'zz530sms' && smsGet().channelSms === true;
  var out = {
    smtpSaved: smtpSaved, origHost: origSmtp.host,
    smsSaved: smsSaved, origProvider: origSms.provider,
    log: changeLog.map(function(c){ return c.action + ':' + c.kind + ':' + c.target + ':' + c.summary; }).join(' | '),
    logCount: changeLog.length
  };
  // Regression: non-supervisor smtpSet/smsSet refused/kept/no log.
  admin.level = 'op';
  var beforeLog = changeLog.length;
  var refusedSmtp = smtpSet({ host: 'evil-zz530.example.ir', channelEmail: true }) === false;
  var refusedSms = smsSet({ provider: 'evilzz530', endpoint: 'https://evil.example.ir', channelSms: true }) === false;
  out.nonSupRefused = { refusedSmtp: refusedSmtp, refusedSms: refusedSms,
    keptSmtp: smtpGet().host === 'mail-zz530.example.ir', keptSms: smsGet().provider === 'zz530sms',
    logDelta: changeLog.length - beforeLog };
  admin.level = 'sup';
  // Restore originals directly (no setters, no extra log entries).
  smtpPrefs = origSmtp.host || origSmtp.username || origSmtp.from ? [origSmtp] : [];
  smsPrefs = origSms.provider || origSms.endpoint || origSms.sender ? [origSms] : [];
  renderSmtpSettings(); renderSmsSettings();
  return JSON.stringify(out);
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => window.__confirmVal !== false; window.alert = function(m){ try { (window.__alertLog = window.__alertLog || []).push(String(m)); } catch(e){} }; window.print = function(){}; window.prompt = function(){ window.__promptCount = (window.__promptCount||0) + 1; return (window.__promptQueue||[]).shift(); }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V530-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  const marker = 'v5.30-NOTIF-CHANNEL-CHANGE-LOG';
  const cnt = m => tpl.split(m).length - 1;
  const counts = {
    m488: cnt('v4.88-DETAIL-STATUS-GUARD'), m493: cnt('v4.93-DETAIL-EDIT-HISTORY'),
    m496: cnt('v4.96-DETAIL-UNASSIGN-HISTORY'), m502: cnt('v5.02-ARCHIVE-HISTORY'),
    m503: cnt('v5.03-REOPEN-CHANGE-LOG'), m505: cnt('v5.05-TAKE-CHANGE-LOG'),
    m506: cnt('v5.06-FOLLOWUP-CHANGE-LOG'), m508: cnt('v5.08-REPLY-REOPEN-CHANGE-LOG'),
    m509: cnt('v5.09-AUTOCLOSE-CHANGE-LOG'), m511: cnt('v5.11-REASSIGN-CHANGE-LOG'),
    m512: cnt('v5.12-AI-TRIAGE-CHANGE-LOG'), m514: cnt('v5.14-REASSIGN-KEEP-CHANGE-LOG'),
    m515: cnt('v5.15-AD-TRANSFER-CHANGE-LOG'), m517: cnt('v5.17-TICKET-REF-DELETE-CHANGE-LOG'), m518: cnt('v5.18-ROUTING-REF-DELETE-CHANGE-LOG'), m520: cnt('v5.20-ROUTING-DEST-DELETE-CHANGE-LOG'), m521: cnt('v5.21-POST-ACCESS-DELETE-CHANGE-LOG'), m523: cnt('v5.23-USER-REF-CHANGE-LOG'), m524: cnt('v5.24-ASSET-REF-DELETE-CHANGE-LOG'), m525: cnt('v5.25-AUDIT'), m526: cnt('v5.26-UNIT-SYSREF-CHANGE-LOG'), m527: cnt('v5.27-CONFIG-SUPUSER-CHANGE-LOG'), m528: cnt('v5.28-AUDIT'), m529: cnt('v5.29-ORG-IDENTITY-CHANGE-LOG'),
  };
  const exp = { m488: 1, m493: 1, m496: 1, m502: 1, m503: 1, m505: 1, m506: 1, m508: 1, m509: 1, m511: 1, m512: 1, m514: 1, m515: 1, m517: 1, m518: 1, m520: 1, m521: 1, m523: 1, m524: 1, m525: 0, m526: 1, m527: 1, m528: 0, m529: 1 };
  check('V530-0 built HTML shows ' + EXPECTED_VER + '; historical marker counts intact', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && Object.keys(exp).every(k => counts[k] === exp[k]), JSON.stringify(counts));
  check('V530-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));
  const i = tpl.indexOf('function smtpSet(');
  const j = tpl.indexOf('function smsSaveFromSettings(', i);
  const slice = (i >= 0 && j > i) ? tpl.slice(i, j) : '';
  check('V530-0c marker v5.30-NOTIF-CHANNEL-CHANGE-LOG once in template, inside smtpSet..smsSaveFromSettings', cnt(marker) === 1 && slice.indexOf(marker) >= 0, 'markerTpl=' + cnt(marker));
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V530-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V530-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V530-3 roster synced (14 entries)', ros === true, 'roster>=14: ' + ros);
  await ev(`(function(){ if (window.__v2PullTimer) { clearInterval(window.__v2PullTimer); window.__v2PullTimer = null; } if (window.__v2SweepTimer) { clearInterval(window.__v2SweepTimer); window.__v2SweepTimer = null; } return 'ok'; })()`);
    const fx = await evj(`(function(){ return JSON.stringify({ chEl: !!document.getElementById('smtpHostInput') && !!document.getElementById('smtpSaveBtn') && !!document.getElementById('smsProviderInput') && !!document.getElementById('smsSaveBtn'), fn1: typeof smtpSet, fn2: typeof smsSet }); })()`);
  check('V530-4 smtp/sms inputs present, smtp/sms setters loaded', fx.chEl === true && fx.fn1 === 'function' && fx.fn2 === 'function', JSON.stringify(fx));
  const r = await scenario();
  check('V530-5 THE BUG: SMTP save records settings change log old -> new', r.smtpSaved === true && r.log.indexOf('edit:settings:ایمیل سازمانی (SMTP):') >= 0 && r.log.indexOf('mail-zz530.example.ir') >= 0 && (r.origHost ? r.log.indexOf(r.origHost) >= 0 : r.log.indexOf('تنظیم نشده') >= 0), JSON.stringify(r));
  check('V530-6 THE BUG: SMS save records settings change log old -> new', r.smsSaved === true && r.log.indexOf('edit:settings:پیامک سازمانی (SMS):') >= 0 && r.log.indexOf('zz530sms') >= 0 && (r.origProvider ? r.log.indexOf(r.origProvider) >= 0 : r.log.indexOf('تنظیم نشده') >= 0), JSON.stringify(r));
  check('V530-7 exactly 2 change-log entries for SMTP save + SMS save', r.logCount === 2, JSON.stringify(r));
  check('V530-8 regression: non-supervisor smtpSet/smsSet refused/kept/no log', r.nonSupRefused.refusedSmtp === true && r.nonSupRefused.refusedSms === true && r.nonSupRefused.keptSmtp === true && r.nonSupRefused.keptSms === true && r.nonSupRefused.logDelta === 0, JSON.stringify({ nonSupRefused: r.nonSupRefused }));
  check('V530-9 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
