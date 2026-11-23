// qa-probe-ablagh4.js — ablagh form visual: disable the slide transition
// (frozen in the hidden test window) so capturePage shows the final state.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const SRV = process.env.SRV || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; store.setServerUrl(${JSON.stringify(SRV)}); return store.init(); })()`);
  await sleep(800);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  // Harness-only: jump the drawer to its final position for the screenshot.
  await ev(`(function(){ var d=document.getElementById('ablaghDrawer'); d.style.transition='none'; d.style.transform='translateX(0)'; return 'ok'; })()`);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(400);
  const img = await win.capturePage();
  fs.writeFileSync(OUT + '/qa-v227-ablagh-form.png', img.toPNG());
  console.log('shot saved qa-v227-ablagh-form.png');
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
