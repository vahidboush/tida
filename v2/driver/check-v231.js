// check-v231.js — v2.31 acceptance checks.
// Items: 41 remove «حذف اتصال» (clearing the address + save is the only
// disconnect path, back to single mode); 42 public phonebook link on the
// login page (no login, live search by name/unit/phone, back to login).
// Harness copied from check-v230.js (electron 1914x1020, light + dark).
// Run via run-v2.sh (SRV=http://127.0.0.1:3323, fresh server).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const PROFILE = process.env.PROFILE || OUT + '/profile-v231'; /* v2.89-AUDIT: run-one.sh پروفایل را با env می‌دهد — هاردکد OUT به kb-app باعث می‌شد پروفایل کهنه (بلاب kb-admin-v3 از ممیزی‌های پیشین: فیكسچرها/permDeny/اسکوپ‌ها) روی سرور تازه push شود و v217/v220 در ممیزی v3.90 بخورند */
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/v231-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
let passes = 0, fails = 0, consoleErrors = 0;
const failedNames = [];
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name); }
  else { fails++; failedNames.push(name); console.log('FAIL ' + name + (extra !== undefined ? ' :: ' + extra : '')); }
}
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
let authReqTimes = [];
async function paceAuth(n) {
  const now = Date.now();
  authReqTimes = authReqTimes.filter(t => now - t < 60000);
  if (authReqTimes.length >= n) {
    const wait = 61000 - (now - authReqTimes[0]);
    if (wait > 0) await sleep(wait);
  }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await paceAuth(8);
    await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(600);
    const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    if (filled !== 'ok') return { ok: false, reason: filled };
    const ok = await waitFor(async () => {
      const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
      return st.level === (level || 'op') && st.ran === true;
    }, 20000, 'loginAs ' + user + ' (attempt ' + attempt + ')');
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||'', locked: admin.isLockedOut(), lockLeft: admin.lockoutLeftSec()}); })()`);
    if (ok) return { ok: true, level: st.level, roleId: st.roleId, accountId: st.accountId, token: st.token };
    if (attempt === 1 && st.locked) {
      log('loginAs ' + user + ' hit the client lockout; waiting ' + (st.lockLeft + 2) + 's and retrying');
      await sleep((st.lockLeft + 2) * 1000);
      continue;
    }
    return { ok: false, reason: 'level-never-' + level, level: st.level, roleId: st.roleId, token: st.token };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('shot ' + name);
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(600);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
// Create a user through the real user form; returns {promptShown, id, emp}.
// The v2.18 ablagh prompt after a NEW user is dismissed with «فعلا نه».
async function createUserViaUI(nid, first, last, empType) {
  await ev(`(function(){ showView('users'); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = ${J(nid)};
    document.getElementById('uFirstName').value = ${J(first)};
    document.getElementById('uLastName').value = ${J(last)};
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = ${J(empType)};
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt for ' + nid);
  if (promptShown) {
    await ev(`(function(){ var b = document.getElementById('v218AblaghLater'); if (b) b.click(); return 'ok'; })()`);
    await sleep(500);
  }
  const rec = await evj(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === ${J(nid)}; }); return JSON.stringify({ id: u ? u.id : '', emp: u ? employmentTypeEffective(u) : '' }); })()`);
  return { promptShown, id: rec.id, emp: rec.emp };
}

async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V231-0 SRV is set (test server required)', false); return; }

  // ---- static: built HTML + health ----
  const built = fs.readFileSync(BUILT, 'utf8');
  check('V231-1 built HTML shows v3.90', built.indexOf('v3.90 • شبکه‌ای') >= 0 && built.indexOf('APP_VERSION="3.90"') >= 0);
  check('V231-2 built HTML has the phonebook view, no static data (v2.32 live source), no clearServer leftovers', built.indexOf('v2.32-PHONEBOOK') >= 0 && built.indexOf('id="phonebookView"') >= 0 && built.indexOf('__PHONEBOOK_DATA__') === -1 && built.indexOf('clearServerBtn') === -1 && built.indexOf('clearServerSettings') === -1);
  const health = await api('/api/health', '');
  check('V231-3 /api/health returns appVersion 3.90 + AD domain am.local', health.status === 200 && health.body && health.body.appVersion === '3.90' && String(health.body.adDomain || '').toLowerCase() === 'am.local', JSON.stringify(health.body));

  const loginState = async () => await evj(`(function(){ var v=document.getElementById('loginView'); var cs=v?getComputedStyle(v):null; var b=document.getElementById('loginPhonebookBtn'); var bcs=b?getComputedStyle(b):null; return JSON.stringify({ locked: document.body.classList.contains('v2-locked'), disp: cs ? cs.display : '', theme: document.documentElement.getAttribute('data-theme'), ver: (document.getElementById('loginVer')||{}).textContent || '', pbBtn: !!b, pbVisible: !!(b && bcs && bcs.display !== 'none' && b.offsetParent !== null), pbText: b ? b.textContent : '' }); })()`);

  // ---- light theme: login page + phonebook (pre-login) ----
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','light'); return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const lightShown = await waitFor(async () => {
    const st = await loginState();
    return st.locked === true && st.disp === 'flex' && st.theme === 'light';
  }, 15000, 'login page (light)');
  const lpLight = await loginState();
  check('V231-4 login page is shown while locked (light theme)', lightShown === true && lpLight.ver.indexOf('3.90') >= 0, JSON.stringify(lpLight));
  check('V231-5 phonebook link is on the login page (light)', lpLight.pbBtn === true && lpLight.pbVisible === true && lpLight.pbText.indexOf('دفترچه تلفن') >= 0, JSON.stringify(lpLight));
  await shot('v231-login-light.png');

  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const pbOpen = await evj(`(function(){ var v=document.getElementById('phonebookView'); var rows=document.querySelectorAll('#pbList .pb-row'); return JSON.stringify({ disp: v ? getComputedStyle(v).display : '', rows: rows.length, count: (document.getElementById('pbCount')||{}).textContent || '', first: rows.length ? rows[0].textContent : '', empty: !!document.querySelector('#pbList .pb-empty') }); })()`);
  // v2.68-AUDIT: since v2.64-PHONEBOOK the phonebook opens with the first 50
  // contacts by default (pbDefaultRows via GET /api/directory?list=1) —
  // the v2.33 "empty by default" behaviour is superseded.
  check('V231-6 phonebook opens from the login page without login (v2.64: first 50 contacts by default)', pbOpen.disp === 'flex' && pbOpen.rows === 50 && pbOpen.empty === false, JSON.stringify(pbOpen));
  await shot('v231-phonebook-light.png');

  const search = async (q) => {
    await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value=${J(q)}; s.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
    await sleep(400);
    return await evj(`(function(){ var rows=document.querySelectorAll('#pbList .pb-row'); return JSON.stringify({ n: rows.length, text: Array.prototype.map.call(rows, function(r){ return r.textContent; }).join(' | ').slice(0, 300), count: (document.getElementById('pbCount')||{}).textContent || '', empty: !!document.querySelector('#pbList .pb-empty') }); })()`);
  };
  const sName = await search('حسین همدانی');
  check('V231-7 search by name finds حسین همدانی (2101)', sName.n === 1 && sName.text.indexOf('2101') >= 0 && sName.text.indexOf('مدیر واحد') >= 0, JSON.stringify(sName));
  const sPhone = await search('۲۱۰۱');
  check('V231-8 search by Persian-digit phone finds nothing in v2.33 (no reverse search)', sPhone.n === 0 && sPhone.empty === true, JSON.stringify(sPhone));
  const sUnit = await search('مالی و اقتصادی');
  check('V231-9 search by unit filters the list', sUnit.n >= 1 && sUnit.n < 100 && sUnit.text.indexOf('مالی و اقتصادی') >= 0, JSON.stringify(sUnit));
  const sNone = await search('zzz-no-match');
  check('V231-10 no-match search shows the empty message', sNone.n === 0 && sNone.empty === true, JSON.stringify(sNone));

  await ev(`(function(){ document.getElementById('pbBackBtn').click(); return 'ok'; })()`);
  await sleep(500);
  const pbBack = await evj(`(function(){ var v=document.getElementById('phonebookView'); var lv=document.getElementById('loginView'); return JSON.stringify({ pbDisp: v ? getComputedStyle(v).display : '', loginDisp: lv ? getComputedStyle(lv).display : '' }); })()`);
  check('V231-11 «برگشت به ورود» closes the phonebook, login page is back', pbBack.pbDisp === 'none' && pbBack.loginDisp === 'flex', JSON.stringify(pbBack));

  const pbKeys = await evj(`(function(){ var keys = {}; (typeof PHONEBOOK_DATA !== 'undefined' ? PHONEBOOK_DATA : []).forEach(function(e){ Object.keys(e).forEach(function(k){ keys[k] = 1; }); }); return JSON.stringify({ n: (typeof PHONEBOOK_DATA !== 'undefined' ? PHONEBOOK_DATA.length : 0), keys: Object.keys(keys).sort() }); })()`);
  check('V231-12 no static phonebook data in the build (v2.32 live source; rows come from the server)', pbKeys.n === 0, JSON.stringify(pbKeys));

  // ---- dark theme: login page + phonebook ----
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const darkShown = await waitFor(async () => {
    const st = await loginState();
    return st.locked === true && st.disp === 'flex' && st.theme === 'dark';
  }, 15000, 'login page (dark)');
  check('V231-13 login page is shown while locked (dark theme)', darkShown === true);
  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const pbDark = await evj(`(function(){ var v=document.getElementById('phonebookView'); var rows=document.querySelectorAll('#pbList .pb-row'); return JSON.stringify({ disp: v ? getComputedStyle(v).display : '', rows: rows.length }); })()`);
  check('V231-14 phonebook opens in dark theme (v2.64: first 50 contacts by default)', pbDark.disp === 'flex' && pbDark.rows === 50, JSON.stringify(pbDark));
  await shot('v231-phonebook-dark.png');
  await ev(`(function(){ document.getElementById('pbBackBtn').click(); return 'ok'; })()`);
  await sleep(500);

  // ---- sup login still works after the phonebook round-trips ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V231-15 supervisor login via UI after phonebook round-trips', sup.ok === true && sup.level === 'sup', JSON.stringify(sup));
  const pbAfterLogin = await evj(`(function(){ var v=document.getElementById('phonebookView'); return JSON.stringify({ disp: v ? getComputedStyle(v).display : '', locked: document.body.classList.contains('v2-locked') }); })()`);
  check('V231-16 phonebook is closed after login', pbAfterLogin.disp === 'none' && pbAfterLogin.locked === false, JSON.stringify(pbAfterLogin));

  // ---- item 41: no «حذف اتصال» anywhere; clearing the address + save -> single mode ----
  await openSettings('server');
  const srvSec = await evj(`(function(){ var u=document.getElementById('serverUrl'); return JSON.stringify({ clearBtn: !!document.getElementById('clearServerBtn'), url: u ? u.value : '', saveBtn: !!document.getElementById('saveServerBtn') }); })()`);
  check('V231-17 «حذف اتصال» button is gone from the server settings', srvSec.clearBtn === false && srvSec.saveBtn === true, JSON.stringify(srvSec));
  check('V231-18 server address field holds the test server URL', srvSec.url === SRV, JSON.stringify(srvSec));
  await shot('v231-server-settings.png');
  await ev(`(function(){ window.confirm = () => true; document.getElementById('serverUrl').value = ''; document.getElementById('saveServerBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const single = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ mode: store.mode, url: store.serverUrl, view: (typeof view !== 'undefined' ? view : '') }); })()`);
    return !st.url && st.mode === 'offline';
  }, 15000, 'single mode after clearing the address + save');
  const singleSt = await evj(`(function(){ return JSON.stringify({ mode: store.mode, url: store.serverUrl, view: (typeof view !== 'undefined' ? view : '') }); })()`);
  check('V231-19 clearing the address + save returns to single mode (offline, no server)', single === true, JSON.stringify(singleSt));
  check('V231-20 home view is shown after disconnecting', singleSt.view === 'home', JSON.stringify(singleSt));

  check('V231-21 zero console errors', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
  log('RESULT v231 passes=' + passes + ' fails=' + fails + ' consoleErrors=' + consoleErrors + (failedNames.length ? ' FAILED: ' + failedNames.join(', ') : ''));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:v231', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg, line, sourceId) => {
    fs.appendFileSync(LOG, JSON.stringify({ level, msg, line, sourceId }) + '\n');
    if (level === 'error') consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('V231 ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('V231 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
