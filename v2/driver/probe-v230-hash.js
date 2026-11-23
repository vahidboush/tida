// probe-v230-hash.js — ردیابی گم‌شدن هش #supervisorLog در مسیر ورود سرپرست.
// V230-105 در full5 با view=topomap خورد (هش به unlock نرسید) ولی در ایزوله
// سبز است. این پروب در هر قدم هش + نصب wrapper + view را لاگ می‌کند.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-probe-v230-hash';
const SRV = 'http://127.0.0.1:3323';
fs.mkdirSync(PROFILE, { recursive: true });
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
    await sleep(200);
  }
  console.log('TIMEOUT ' + label);
  return false;
}
async function loginAs(user, pw, level) {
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
async function snap(tag) {
  const s = await evj(`(function(){ return JSON.stringify({ hash: location.hash, view: (typeof view !== 'undefined' ? view : '?'), level: admin.level, wrapped: !!admin._v2GateWrapped, dlgOpen: !!(document.getElementById('adminDlg') && document.getElementById('adminDlg').open) }); })()`);
  console.log('SNAP ' + tag + ' ' + JSON.stringify(s));
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:probe-v230-hash', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML + '#supervisorLog');
  await sleep(500);
  await snap('after-load');
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await snap('after-init');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await snap('after-lock');
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('LOGIN ' + JSON.stringify(sup));
  await snap('after-login');
  await sleep(2000);
  await snap('after-login+2s');
  try { app.quit(); } catch (e) {}
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 120000);
