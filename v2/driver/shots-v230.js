// shots-v230.js — visual pass for v2.30: screenshots of every new/fixed area,
// dark + light themes. Harness copied from check-v230.js (electron 1914x1020).
// Run via: bash driver/run-one.sh v230shots shots-v230.js profile-v230-shots
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v230-shots';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/shots-v230.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { console.log(s); fs.appendFileSync(LOG, s + '\n'); };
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
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => { let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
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
  if (authReqTimes.length >= n) { const wait = 61000 - (now - authReqTimes[0]); if (wait > 0) await sleep(wait); }
  authReqTimes.push(Date.now());
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await paceAuth(8);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  if (filled !== 'ok') return { ok: false, reason: filled };
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return { ok };
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function setTheme(t) {
  await ev(`(function(){ try { var a = loadAppearance(); a.theme = ${J(t)}; saveAppearance(a); applyAppearance(); } catch(e){} return 'ok'; })()`);
  await sleep(800);
  const got = await ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  log('theme now=' + got + ' (wanted ' + t + ')');
  return got === t;
}
async function top() {
  await ev(`(function(){ var w = document.querySelector('.content-wrapper'); if (w) w.scrollTop = 0; window.scrollTo(0, 0); return 'ok'; })()`);
  await sleep(300);
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(700);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function closeDrawers() {
  await ev(`(function(){ try { closeDrawers(); } catch(e){} return 'ok'; })()`);
  await sleep(400);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const health = await api('/api/health', '');
  log('health: ' + JSON.stringify(health.body));
  if (!health.body || health.body.appVersion !== '2.30') { log('FATAL: server is not v2.30'); app.quit(); return; }
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(sup));
  if (!sup.ok) { app.quit(); return; }
  // Push the seeded 14-account roster so the server is fully ready.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);

  // ---- dark theme ----
  await setTheme('dark');

  // 1. Quiz: first question with the «فصل N — عنوان» label.
  await ev(`(function(){ showView('quiz'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('quizStartBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const q1 = await evj(`(function(){ var s = document.querySelector('#quizBox .qstep'); return JSON.stringify({ step: s ? s.textContent : '' }); })()`);
  log('quiz q1: ' + JSON.stringify(q1));
  await top();
  await shot('v230-shot-quiz-dark.png');

  // 2. Employment-types manager (settings > users).
  await openSettings('users');
  const et = await evj(`(function(){ return JSON.stringify({ n: document.querySelectorAll('#employmentTypesMgr .mgr-row').length }); })()`);
  log('emptype rows: ' + JSON.stringify(et));
  await top();
  await shot('v230-shot-emptype-dark.png');
  await closeSettings();

  // 3. Delivery multi-select filter: موس + کیبورد on.
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var b = document.querySelector('#delivTypeChips .chip[data-type="موس"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ var b = document.querySelector('#delivTypeChips .chip[data-type="کیبورد"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(600);
  const df = await evj(`(function(){ return JSON.stringify({ types: delivTypeFilters, groups: delivGroupFilters }); })()`);
  log('deliv filters: ' + JSON.stringify(df));
  await top();
  await shot('v230-shot-deliv-dark.png');

  // 4. User form: post pencil + employment-type hint (شرکتی).
  await ev(`(function(){ showView('users'); document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var s = document.getElementById('uEmploymentType'); if (s) { s.value = 'et-sherkati'; s.dispatchEvent(new Event('change', {bubbles:true})); } return 'ok'; })()`);
  await sleep(500);
  const uf = await evj(`(function(){ var p = document.getElementById('uPostPencil'); var h = document.getElementById('uEmpHint'); return JSON.stringify({ pencil: !!p && p.style.display !== 'none', hint: h ? h.textContent : '' }); })()`);
  log('userform: ' + JSON.stringify(uf));
  await shot('v230-shot-userform-dark.png');
  await closeDrawers();

  // 5. Login-bg card + self-sufficiency config (settings > config).
  await openSettings('config');
  const cfg = await evj(`(function(){ return JSON.stringify({ hasBg: !!document.getElementById('loginBgResetBtn'), hasPoll: !!document.getElementById('cfgPollSec'), hasPrio: !!document.getElementById('cfgTicketPrio'), hasSess: !!document.getElementById('cfgSessionMin') }); })()`);
  log('config: ' + JSON.stringify(cfg));
  await top();
  await shot('v230-shot-loginbg-dark.png');
  await closeSettings();

  // 6. AD settings (settings > ad).
  await openSettings('ad');
  await waitFor(() => ev(`!!document.getElementById('adDomain')`), 15000, 'adDomain field rendered');
  const ad = await evj(`(function(){ return JSON.stringify({ dom: (document.getElementById('adDomain')||{value:''}).value, base: (document.getElementById('adBaseDN')||{value:''}).value }); })()`);
  log('ad: ' + JSON.stringify(ad));
  await top();
  await shot('v230-shot-ad-dark.png');
  await closeSettings();

  // 7. Supervisor log panel with chips.
  await ev(`(function(){ showView('supervisorLog'); return 'ok'; })()`);
  await waitFor(async () => (await ev(`(function(){ var v=document.getElementById('view-supervisorLog'); return !!(v && v.classList.contains('on')); })()`)) === true, 15000, 'supervisorLog view');
  await sleep(800);
  const sl = await evj(`(function(){ var v=document.getElementById('view-supervisorLog'); return JSON.stringify({ rows: v ? v.querySelectorAll('tbody tr').length : -1, chips: document.querySelectorAll('#view-supervisorLog .chip').length }); })()`);
  log('suplog: ' + JSON.stringify(sl));
  await top();
  await shot('v230-shot-suplog-dark.png');

  // 8. Ablagh form: employment-type select + post pencil.
  await ev(`(function(){ openAblaghForUser(users[0].id); return 'ok'; })()`);
  await sleep(800);
  const ab = await evj(`(function(){ var p = document.getElementById('abPostPencil'); var s = document.getElementById('abEmploymentType'); return JSON.stringify({ pencil: !!p && p.style.display !== 'none', hasEmp: !!s, empVal: s ? s.value : '' }); })()`);
  log('ablagh: ' + JSON.stringify(ab));
  await shot('v230-shot-ablagh-dark.png');
  await closeDrawers();

  // ---- light theme (key views) ----
  await setTheme('light');
  await ev(`(function(){ showView('quiz'); return 'ok'; })()`);
  await sleep(800);
  await top();
  await shot('v230-shot-quiz-light.png');
  await openSettings('users');
  await sleep(500);
  await top();
  await shot('v230-shot-emptype-light.png');
  await closeSettings();
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  await top();
  await shot('v230-shot-deliv-light.png');

  log('SHOTS-V230-DONE');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.setMenu(null);
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('SHOTS ERROR ' + (e && e.stack || e)); app.quit(); }
});
