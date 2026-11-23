// qa-probe-login.js — diagnose the supervisor login step.
const { app, BrowserWindow } = require('electron');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  const r1 = await evj(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return JSON.stringify({dlgOpen: !!((document.getElementById('adminDlg')||{}).open), hasUser: !!document.getElementById('adminUser')}); })()`);
  console.log('R1:', JSON.stringify(r1));
  await sleep(600);
  const r2 = await evj(`(function(){ var u=document.getElementById('adminUser'); if(!u) return JSON.stringify({why:'nodlg'}); u.value='supervisor'; document.getElementById('adminPw').value='1234'; return JSON.stringify({u: u.value, p: document.getElementById('adminPw').value, dlgOpen: document.getElementById('adminDlg').open}); })()`);
  console.log('R2:', JSON.stringify(r2));
  await ev(`(function(){ document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1500);
  const r3 = await evj(`(function(){ var e=document.getElementById('adminErr'); return JSON.stringify({level: admin.level, err: e? e.textContent: 'no-el', dlgOpen: (document.getElementById('adminDlg')||{}).open}); })()`);
  console.log('R3:', JSON.stringify(r3));
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
