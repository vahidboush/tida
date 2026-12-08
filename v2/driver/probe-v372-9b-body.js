// probe-v372-9b-body.js — capture the request BODIES of /api/state POSTs
// around the 9b sequence, and read store.online after each reload.
// Run via run-one.sh (fresh server + fresh profile).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html');
const PROFILE = process.env.PROFILE || OUT + '/profile-probe9bbody';
const SRV = 'http://127.0.0.1:3323';
const BODYLOG = OUT + '/probe-9b-body.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(BODYLOG, '');
const T0 = Date.now();
const t = () => ((Date.now() - T0) / 1000).toFixed(1) + 's';
const log = s => console.log('[' + t() + '] ' + s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function online(tag) {
  const d = await evj(`(function(){ return JSON.stringify({ online: store.online, mode: store.mode, level: admin.level, version: store.version, savePending: !!store._savePending }); })()`);
  log('ONLINE ' + tag + ' ' + JSON.stringify(d));
  return d;
}
async function loginOnce() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(3000);
  const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  log('login submit ' + filled);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 30000, 'loginOnce sup');
  log('RESULT loginOnce ' + ok);
  return ok;
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await loginOnce();
  await online('after-first-login');
  await win.loadURL(HTML);
  await sleep(3000);
  await online('after-reload-1 (session restored)');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await win.loadURL(HTML);
  await sleep(4000);
  await online('after-lock+reload (NO bogus yet)');
  await ev(`(function(){ try { localStorage.setItem('kb-session-v1', JSON.stringify({ token: 'bogus-token-xyz', ts: Date.now(), level: 'sup', roleId: 'role-sup', username: 'supervisor', name: 'سرپرست', scopes: [], accountId: null })); } catch(e){} return 'ok'; })()`);
  await win.loadURL(HTML);
  await sleep(4000);
  await online('after-bogus-reload');
  const ok = await loginOnce();
  await online('after-relogin-attempt');
  log('RESULT relogin ' + ok);
  log('BODY-DUMP:');
  log(fs.readFileSync(BODYLOG, 'utf8') || '(no state POST bodies captured)');
  log('PROBE-DONE variant=body');
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe9bbody', nodeIntegration: false, contextIsolation: true } });
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => {
    try {
      if (d.url.indexOf('/api/state') >= 0 && d.method === 'POST') {
        let body = '';
        if (d.uploadData) for (const u of d.uploadData) { if (u.bytes) body += Buffer.from(u.bytes).toString('utf8'); else if (u.file) body += '[file:' + u.file + ']'; }
        fs.appendFileSync(BODYLOG, JSON.stringify({ t: Date.now() - T0, url: d.url, bodyLen: body.length, bodyHead: body.slice(0, 400), bodyTail: body.slice(-200) }) + '\n');
        try { fs.writeFileSync(OUT + '/probe-9b-body-full.json', body); } catch (e) {}
      }
    } catch (e) {}
    cb({});
  });
  win.webContents.session.webRequest.onCompleted((d) => {
    try {
      if (d.url.indexOf('/api/state') >= 0 || d.url.indexOf('/api/records') >= 0) {
        fs.appendFileSync(BODYLOG, JSON.stringify({ t: Date.now() - T0, done: true, url: d.url, method: d.method, status: d.statusCode }) + '\n');
      }
    } catch (e) {}
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); return 'ok'; })()`);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('PROBE uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
