// qa-probe-drawers2.js — visual check of server-add + netequip-add drawers
// (frozen CSS transition in the hidden window; jump to final position).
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
  const snap = async (drawerId, file) => {
    await ev(`(function(){ var d=document.getElementById('${drawerId}'); d.style.transition='none'; d.style.transform='translateX(0)'; return 'ok'; })()`);
    await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await sleep(400);
    const img = await win.capturePage();
    fs.writeFileSync(OUT + '/' + file, img.toPNG());
    console.log('shot', file);
  };
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('serverAddBtn').click(); return 'ok'; })()`);
  await sleep(900);
  console.log('SRV-DRAWER:', JSON.stringify(await evj(`(function(){ var d=document.getElementById('serverDrawer'); return JSON.stringify({open: d.classList.contains('open')}); })()`)));
  await snap('serverDrawer', 'qa-v227-server-add.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('netEqAddBtn').click(); return 'ok'; })()`);
  await sleep(900);
  console.log('NETEQ-DRAWER:', JSON.stringify(await evj(`(function(){ var d=document.getElementById('netEqDrawer'); return JSON.stringify({open: d.classList.contains('open')}); })()`)));
  await snap('netEqDrawer', 'qa-v227-netequip-add.png');
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
