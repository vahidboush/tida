// v2 responsive matrix: 6 sizes x 8 views, overflow + screenshots.
// Usage: DISPLAY=:99 W=1366 H=768 PROFILE=... HTML=... OUT=... ./electron check-matrix.js --no-sandbox
// Results: console-<WxH>.log, measurements-<WxH>.json, shots/<WxH>/<view>.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1366', 10);
const H = parseInt(process.env.H || '768', 10);
const SIZE = W + 'x' + H;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/matrix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
// v2.13-SERVER-FIRST: the app works server-only now — connect before the
// supervisor login (the matrix measures the full views, which need a session).
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const PROFILE = process.env.PROFILE || (OUT + '/profile-' + SIZE);
const SHOTS = OUT + '/shots/' + SIZE;
const LOG = OUT + '/console-' + SIZE + '.log';
const JSON_OUT = OUT + '/measurements-' + SIZE + '.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: SIZE, W, H, views: {}, consoleErrors: 0, passes: 0, failures: 0 };
const check = (name, ok, extra) => {
  results.tests = results.tests || {};
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
const VIEWS = ['home', 'delivery', 'users', 'mizito', 'tickets', 'servers', 'netequip', 'mytasks', 'trash']; /*v2.3: Mizito — 60 -> 66 checks*/

async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(200);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  log('SHOT ' + name);
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  // v2.13-SERVER-FIRST: connect to the server before the login.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  check('matrix: connected to the server before login', await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`) === 'online', SRV);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('matrix: supervisor login for full views', sup.level === 'sup', JSON.stringify(sup));
  for (const v of VIEWS) {
    await ev(`(function(){ showView(${J(v)}); return 'ok'; })()`);
    await sleep(600);
    const m = await evj(`(function(){ var cw=document.querySelector('.content-wrapper'); var sb=document.querySelector('.main-sidebar'); var de=document.documentElement; return JSON.stringify({docOver: de.scrollHeight-de.clientHeight, docHOver: de.scrollWidth-de.clientWidth, bodyOver: document.body.scrollHeight-document.body.clientHeight, wrapOver: cw ? cw.scrollHeight-cw.clientHeight : -1, sideOver: sb ? sb.scrollHeight-sb.clientHeight : -1, winW: window.innerWidth, winH: window.innerHeight}); })()`);
    log('SCROLL ' + v + ' ' + JSON.stringify(m));
    results.views[v] = m;
    check('scroll ' + v + ': no outer page scrollbar (v+h), sidebar fits (' + SIZE + ')', m.docOver <= 0 && m.docHOver <= 0 && m.bodyOver <= 0 && m.sideOver <= 0, JSON.stringify(m) + ' wrapOver=' + m.wrapOver);
    await shot(v + '.png');
  }
  check('no console errors during run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: matrix hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
