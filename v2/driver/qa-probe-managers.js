// qa-probe-managers.js — do the reference-list managers render via the real
// settings opener (gear button -> renderSettingsManagers)?
const { app, BrowserWindow } = require('electron');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const SRV = process.env.SRV || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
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
  const lens = async () => await evj(`(function(){
    const L = id => { var e=document.getElementById(id); return e? e.innerHTML.length : -1; };
    return JSON.stringify({catsMgr: L('catsMgr'), cannedMgr: L('cannedMgr'), configMgr: L('configMgr'), unitsMgr: L('unitsMgr'), statusesMgr: L('statusesMgr'), accessMgr: L('accessMgr')});
  })()`);
  // Path A: showView only (audit driver path).
  await ev(`(function(){ showView('settings'); return 'ok'; })()`);
  await sleep(900);
  console.log('SHOWVIEW-ONLY:', JSON.stringify(await lens()));
  // Path B: real gear-button opener.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  console.log('GEAR-BUTTON:', JSON.stringify(await lens()));
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
