// v2.15 checks: Windows auto-login (real SSO with Kerberos/SPNEGO).
// - The test server runs with a real MIT KDC (realm KB.TEST) and the
//   keytab for HTTP/127.0.0.1 (see run-v2.sh setup_server); the test user
//   is 2222222222 (national-ID SAM) with a roster entry added by the test.
// - Without a ticket the negotiate endpoint answers 401 Negotiate; with a
//   kinit ticket curl --negotiate gets a session token for the roster user.
// - The browser (Electron, --auth-server-whitelist=127.0.0.1) auto-logs in
//   on boot with the Windows session ticket — no password typed.
// - The manual login box stays: logout lands on it (no auto re-login),
//   «ورود با کاربر دیگر» works, and the «ورود خودکار ویندوزی» button
//   re-enters as the Windows user. Without a ticket the gate falls back
//   to the manual dialog — never a dead end.
// - All old login paths still work (supervisor 1234, op 1149495006 / 1234, manual
//   AD SSO, operator password); a disabled operator is refused by
//   negotiate too.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v215-results.json + v215-console.log + shots v215-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { execSync } = require('child_process');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v215');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v215-console.log';
const JSON_OUT = OUT + '/v215-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [], shots: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
// v2.15-KERBEROS-SSO: Chromium only sends the Windows/Kerberos ticket to
// allowlisted hosts (on Windows: the Intranet zone / AuthServerAllowlist
// policy). The test allowlists the test server the same way.
app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
// v2.13 harness lesson, v2.15 correction: /api/admin/verify* is rate-limited
// to 10/min per IP (see main.go withCORS). A SPNEGO exchange costs TWO
// limited requests (bare 401 + ticket), so counting "logins" understates
// the budget by 2x — that is what blocked V215-13/V215-16 in the first
// green run. paceAuth(n) tracks the requests themselves and never lets
// more than 9 land inside any trailing 60s window (n = 1 for a verify,
// 2 for a negotiate exchange with a ticket, 1 for a ticket-less 401).
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 9) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}

// Node-side HTTP helper (main process talks to the test server directly).
function srvCall(path, body, token, raw) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        if (raw) return resolve({ status: res.statusCode, headers: res.headers, body: buf });
        try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, headers: res.headers, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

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
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

// One login attempt that does NOT wait for success: returns the dialog
// error text (if any), the level, and whether the force-change dialog opened.
async function attemptLogin(user, pw) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'op'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1500);
  return await evj(`(function(){ var e=document.getElementById('adminErr'); return JSON.stringify({err: e ? e.textContent : '', level: admin.level, ran: !!window.__loginRan}); })()`);
}

async function closeLoginDlg() {
  await ev(`(function(){ var d=document.getElementById('adminDlg'); if(d && d.open) d.close(); admin._pending=null; return 'ok'; })()`);
  await sleep(300);
}

async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}

async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}

// Kerberos ticket helpers (real MIT KDC, realm KB.TEST — see run-v2.sh).
function kinit(user, pw) {
  try { execSync('kinit ' + user + '@KB.TEST', { input: pw + '\n', stdio: ['pipe', 'ignore', 'ignore'] }); return true; }
  catch (e) { return false; }
}
function kdestroy() {
  try { execSync('kdestroy', { stdio: 'ignore' }); return true; } catch (e) { return false; }
}
function curlNegotiate() {
  // Paced by the caller (paceAuth is async; curlNegotiate is sync) — the
  // call sites await paceAuth() before calling this.
  try {
    const out = execSync('curl -s --negotiate -u : ' + SRV + '/api/admin/verify-negotiate', { encoding: 'utf8', timeout: 15000 });
    return JSON.parse(out || '{}');
  } catch (e) { return { error: String(e && e.message || e) }; }
}

async function dlgState() {
  return await evj(`(function(){
    var d = document.getElementById('adminDlg');
    var u = document.getElementById('adminUser');
    var kb = document.getElementById('adminKerbBtn');
    var nm = document.getElementById('headUserName');
    var ns = document.getElementById('netStatus');
    return JSON.stringify({level: admin.level, dlgOpen: !!(d && d.open), hasUser: !!u, loginPage: document.body.classList.contains('v2-locked') && (function(){ var v=document.getElementById('loginView'); return !!v && getComputedStyle(v).display !== 'none'; })(), kerbBtn: !!kb, kerbVisible: !!(kb && kb.style.display !== 'none'), headName: nm ? nm.textContent : '', tried: !!window.__v2KerberosTried, avail: (typeof window.__v2KerberosAvailable === 'undefined' ? 'undef' : window.__v2KerberosAvailable), mode: (typeof store !== 'undefined' ? store.mode : '?'), online: (typeof store !== 'undefined' ? !!store.online : false), net: ns ? ns.textContent : '', netOn: ns ? ns.classList.contains('on') : false});
  })()`);
}

async function run() {
  // setup_server already spent 2 auth requests (setup + sup verify) a few
  // seconds before this driver starts — count them so the first window
  // does not overflow (see paceAuth).
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V215-0 SRV is set (test server required)', false); return; }

  // ---- negotiate endpoint without a ticket: 401 + WWW-Authenticate ----
  kdestroy();
  await paceAuth();
  const noTicket = await srvCall('/api/admin/verify-negotiate', null, null, true);
  check('V215-1 negotiate without a ticket: 401 + WWW-Authenticate Negotiate',
    noTicket.status === 401 && String((noTicket.headers || {})['www-authenticate'] || '').indexOf('Negotiate') === 0,
    'status=' + noTicket.status + ' www-auth=' + ((noTicket.headers || {})['www-authenticate'] || ''));

  // ---- server + supervisor, add the Kerberos roster user ----
  // v2.40-FIX-BOOTGATE: store.init() now runs v2BootGate(), which spends one
  // auth request on a (ticket-less) Kerberos attempt — pace for it, or the
  // auth bucket (10/min, fixed window) is exhausted by V215-11's button
  // exchange and the negotiate fetch gets 429 (PROBE-B proved it).
  await paceAuth(1);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V215-2 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  check('V215-3 supervisor session token issued', !!tok, 'tok=' + tok.substring(0, 8));
  // v2.25-REALISTIC-ROSTER: push the pilot roster explicitly so the server
  // has 1149495006 before the operator login (V215-10) — the background
  // push on sup login is async and races the test.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  const salt = crypto.randomBytes(16).toString('hex');
  const pw = 'KrbOpPass123';
  const hash = crypto.createHash('sha256').update(salt + '\n' + pw).digest('hex');
  const addOp = await srvCall('/api/admin/roster/add', { token: tok, entry: { id: 'op-krb-test', name: 'راهبر کربرس', username: '2222222222', roleId: 'role-op', salt: salt, hash: hash }, password: pw, pwLen: pw.length });
  check('V215-4 roster: Kerberos user 2222222222 added', addOp.status === 200 && addOp.body.ok === true, JSON.stringify(addOp.body).slice(0, 160));
  // The manual-AD SSO check below needs its user in the roster too (the
  // fresh test server only has sup + the realistic roster) — same setup as check-v213.js.
  const opSalt = crypto.randomBytes(16).toString('hex');
  const opPw = 'MhmdianPass123';
  const opHash = crypto.createHash('sha256').update(opSalt + '\n' + opPw).digest('hex');
  const addMh = await srvCall('/api/admin/roster/add', { token: tok, entry: { id: 'op-mhmdian', name: 'مسعود محمدیان', username: 'm.mhmdian', roleId: 'role-op', salt: opSalt, hash: opHash }, password: opPw, pwLen: opPw.length });
  check('V215-4b roster: m.mhmdian added for manual AD SSO', addMh.status === 200 && addMh.body.ok === true, JSON.stringify(addMh.body).slice(0, 160));
  await ev(`(async function(){ await admin.syncWithServer(); return 'ok'; })()`);
  await sleep(800);

  // ---- real ticket: curl --negotiate gets a session token ----
  check('V215-5 kinit as 2222222222 works', kinit('2222222222', 'krb-test-215'));
  await paceAuth(2);
  const neg = curlNegotiate();
  check('V215-6 curl --negotiate: token for the roster user',
    neg.ok === true && !!neg.token && neg.username === '2222222222' && neg.name === 'راهبر کربرس' && neg.via === 'kerberos',
    JSON.stringify({ ok: neg.ok, username: neg.username, name: neg.name, via: neg.via, hasToken: !!neg.token }));

  // ---- browser auto-login on boot (fresh gate, ticket present) ----
  await ev(`(function(){ admin.lock(); window.__v2KerberosTried=false; window.__v2KerberosSkip=false; return 'ok'; })()`);
  await sleep(500);
  await paceAuth(2);
  await ev(`(async function(){ await window.v2BootGate(); return 'ok'; })()`);
  const autoOk = await waitFor(async () => {
    const st = await dlgState();
    return st.level === 'op' && !st.dlgOpen && st.headName.indexOf('راهبر کربرس') >= 0;
  }, 20000, 'browser auto-login');
  const stAuto = await dlgState();
  check('V215-7 browser auto-login: lands on the Windows user page, no dialog', autoOk, JSON.stringify(stAuto));
  await shot('v215-auto-login.png');

  // ---- logout lands on the manual box (no auto re-login) ----
  await ev(`(function(){ document.getElementById('headLogoutBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const stOut = await dlgState();
  check('V215-8 logout: manual login dialog opens, no auto re-login',
    stOut.level === 'none' && (stOut.dlgOpen || stOut.loginPage) && stOut.hasUser, JSON.stringify(stOut));
  check('V215-9 dialog has the «ورود خودکار ویندوزی» button', stOut.kerbBtn && stOut.kerbVisible, JSON.stringify(stOut));
  await shot('v215-manual-after-logout.png');

  // ---- «ورود با کاربر دیگر»: manual login as op 1149495006 ----
  const asOp = await loginAs('1149495006', '1234', 'op');
  check('V215-10 manual login as another user (1149495006) works', asOp.level === 'op', JSON.stringify(asOp));

  // ---- the auto-login button re-enters as the Windows user ----
  await ev(`(function(){ document.getElementById('headLogoutBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await shot('v215-kerb-button.png');
  await paceAuth(2);
  await ev(`(function(){ var b=document.getElementById('adminKerbBtn'); if(b) b.click(); return 'ok'; })()`);
  const backOk = await waitFor(async () => {
    const st = await dlgState();
    return st.level === 'op' && !st.dlgOpen && st.headName.indexOf('راهبر کربرس') >= 0;
  }, 20000, 'kerb button re-login');
  check('V215-11 «ورود خودکار ویندوزی» button logs back in as the Windows user', backOk, JSON.stringify(await dlgState()));

  // ---- fallback: no ticket -> manual dialog, never a dead end ----
  kdestroy();
  await ev(`(function(){ admin.lock(); window.__v2KerberosTried=false; window.__v2KerberosSkip=false; return 'ok'; })()`);
  await sleep(500);
  await paceAuth();
  await ev(`(async function(){ await window.v2BootGate(); return 'ok'; })()`);
  await sleep(1500);
  const stFb = await dlgState();
  check('V215-12 fallback without a ticket: manual dialog appears', stFb.level === 'none' && (stFb.dlgOpen || stFb.loginPage) && stFb.hasUser, JSON.stringify(stFb));
  await shot('v215-fallback.png');

  // ---- old paths: supervisor, manual AD SSO ----
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V215-13 old path: supervisor 1234 login', sup2.level === 'sup', JSON.stringify(sup2));
  await paceAuth();
  const sso = await srvCall('/api/admin/verify-ad', { username: 'm.mhmdian', password: 'UserPass123!' });
  check('V215-14 old path: manual AD SSO still works', sso.status === 200 && sso.body.ok === true && !!sso.body.token, JSON.stringify({ ok: sso.body.ok, fromAD: sso.body.fromAD }));
  await paceAuth();
  const ssoBad = await srvCall('/api/admin/verify-ad', { username: 'm.mhmdian', password: 'WrongPass123!' });
  check('V215-15 old path: manual AD SSO refuses a wrong password', ssoBad.body.ok === false && !ssoBad.body.token, JSON.stringify(ssoBad.body).slice(0, 120));

  // ---- disabled operator is refused by negotiate too ----
  const supD = await loginAs('supervisor', '1234', 'sup');
  check('V215-16 supervisor re-login (to disable the Kerberos user)', supD.level === 'sup', JSON.stringify(supD));
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '2222222222'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tokD = await ev(`(function(){ return admin.token || ''; })()`);
  const disOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tokD);
    const e = (r.body && r.body.roster || []).find(x => x.username === '2222222222');
    return e && e.disabled === true;
  }, 15000, 'server roster marks Kerberos user disabled');
  const rosterD = await srvCall('/api/admin/roster', null, tokD);
  const disSrv = (rosterD.body && rosterD.body.roster || []).find(r => r.username === '2222222222');
  check('V215-17 disabling the Kerberos user sets disabled:true on the server', disOk && disSrv && disSrv.disabled === true, JSON.stringify(disSrv || {}));
  await closeSettings();
  check('V215-18 kinit again works', kinit('2222222222', 'krb-test-215'));
  await paceAuth(2);
  const negDis = curlNegotiate();
  check('V215-19 negotiate refuses the disabled operator', negDis.ok === false && negDis.code === 'kerberos_failed' && !negDis.token, JSON.stringify(negDis));
  // Re-enable for the next runs (the test server is fresh each battery run,
  // but leave the roster clean anyway).
  await openRosterSettings();
  await ev(`(function(){
    var e = admin.roster.find(function(r){ return r.username === '2222222222'; });
    if (!e) return 'noentry';
    pickRosterEntry(e.id); /* v2.17-ROSTER-DROPDOWN: only the picked row is rendered */
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    var btn = row ? row.querySelector('[data-toggle-disabled]') : null;
    if (!btn) return 'nobtn';
    btn.click();
    return 'ok';
  })()`);
  await sleep(1200);
  const tokE = await ev(`(function(){ return admin.token || ''; })()`);
  const enOk = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, tokE);
    const e = (r.body && r.body.roster || []).find(x => x.username === '2222222222');
    return e && e.disabled !== true;
  }, 15000, 'server roster clears Kerberos user disabled');
  check('V215-20 re-enabling the Kerberos user clears disabled on the server', enOk, 'see v215-console.log');
  await closeSettings();

  // ---- not-in-roster principal gets the generic failure ----
  check('V215-21 kinit as 3333333333 works', kinit('3333333333', 'krb-test-215'));
  await paceAuth(2);
  const negNo = curlNegotiate();
  check('V215-22 negotiate refuses a principal not in the roster (generic code)',
    negNo.ok === false && negNo.code === 'kerberos_failed' && !negNo.token, JSON.stringify(negNo));
  kdestroy();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level >= 2 && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('did-fail-load', (e, code, desc) => { log('FAIL-LOAD ' + code + ' ' + desc); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify({ size: results.size, passes: passes, failures: failures + 1, consoleErrors: consoleErrors, tests: results.tests, notes: results.notes, shots: results.shots }, null, 2)); app.quit(); return; }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
});
