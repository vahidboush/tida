// visual-v229.js — visual pass for v2.29 (U-1..U-4), both themes.
// Runs via run-one.sh against a fresh pilot-seeded server (:3323, built-v2.html).
// Supervisor login (supervisor / 1234, test-only). Shots land in driver/.
// Every shot: 2 rAF + 600ms first (capturePage frame-lag trap, v2.22).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const PROFILE = OUT + '/profile-visual-v229';
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const LOG = OUT + '/visual-v229.log';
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
    if (ok) return { ok: true };
    return { ok: false, reason: 'level-never-' + level };
  }
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function setTheme(t) {
  // The app's own way (saveAppearance + applyAppearance): store.setTheme only
  // writes localStorage and never applies (driver comment at V229-96).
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
  await sleep(600);
}
async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}
async function run() {
  const health = await api('/api/health', '');
  log('health: ' + JSON.stringify(health.body));
  if (!health.body || health.body.appVersion !== '2.30') { log('FATAL: server is not v2.30'); app.quit(); return; }
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup: ' + JSON.stringify(sup));
  if (!sup.ok) { app.quit(); return; }

  // ---- U-1: dashboard KPI cards, dark + light (pilot data = real numbers) ----
  await setTheme('dark');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await waitFor(async () => (await ev(`(function(){ var n=document.querySelectorAll('.live-card .lc-n'); return n.length>=4 && Array.from(n).every(function(e){ return (e.textContent||'').trim()!==''; }); })()`)) === true, 15000, 'live cards with numbers');
  const kpi = await evj(`(function(){ var n=Array.from(document.querySelectorAll('.live-card .lc-n')).map(function(e){ return e.textContent.trim(); }); var k=Array.from(document.querySelectorAll('#userStatusCards .kpi .k-n')).slice(0,4).map(function(e){ return e.textContent.trim(); }); return JSON.stringify({live:n, chips:k}); })()`);
  log('KPI values: ' + JSON.stringify(kpi));
  await top();
  await shot('v229-vis-u1-dark.png');
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  await top();
  await shot('v229-vis-u1-chips.png');
  await setTheme('light');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);
  await top();
  await shot('v229-vis-u1-light.png');

  // ---- U-2: short pages, footer pinned at viewport bottom ----
  await setTheme('dark');
  await ev(`(function(){ showView('quiz'); return 'ok'; })()`);
  await sleep(1200);
  const quizInfo = await evj(`(function(){ var v=document.getElementById('view-quiz'); return JSON.stringify({on: v && v.classList.contains('on'), kids: v ? v.children.length : -1, text: v ? (v.textContent||'').trim().slice(0,80) : ''}); })()`);
  log('quiz view: ' + JSON.stringify(quizInfo));
  await top();
  await shot('v229-vis-u2-quiz.png');
  await setTheme('light');
  await ev(`(function(){ showView('book'); return 'ok'; })()`);
  await sleep(1200);
  await top();
  await shot('v229-vis-u2-book.png');

  // ---- U-3: appearance — bg select in dark vs light ----
  await setTheme('dark');
  await openSettings('appearance');
  await waitFor(async () => (await ev(`(function(){ return !!document.getElementById('apBg'); })()`)) === true, 10000, 'apBg select');
  await top();
  await shot('v229-vis-u3-dark.png');
  await closeSettings();
  await setTheme('light');
  await openSettings('appearance');
  await sleep(600);
  await top();
  await shot('v229-vis-u3-light.png');
  await closeSettings();

  // ---- U-4: help buttons with margin from the card edge ----
  await setTheme('dark');
  await ev(`(function(){ showView('delivery'); renderDelivGroupCards(); return 'ok'; })()`);
  await waitFor(async () => (await ev(`(function(){ var b=document.querySelector('[data-help="delivImport"]'); return !!b; })()`)) === true, 15000, 'delivImport help button');
  await ev(`(function(){ var b=document.querySelector('[data-help="delivImport"]'); if (b) b.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(900);
  await shot('v229-vis-u4-delivery.png');
  await ev(`(function(){ showView('quiz'); return 'ok'; })()`);
  await waitFor(async () => (await ev(`(function(){ var b=document.querySelector('[data-help="quiz"]'); return !!b; })()`)) === true, 15000, 'quiz help button');
  await ev(`(function(){ var b=document.querySelector('[data-help="quiz"]'); if (b) b.scrollIntoView({block:'center'}); return 'ok'; })()`);
  await sleep(900);
  await shot('v229-vis-u4-quiz.png');

  log('VISUAL-V229-DONE');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.setMenu(null);
  await win.loadURL(SRV + '/');
  await sleep(1500);
  try { await run(); } catch (e) { log('VISUAL ERROR ' + (e && e.stack || e)); app.quit(); }
});
