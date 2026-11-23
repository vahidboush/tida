// qa-probe-ablagh2.js — diagnose why the ablagh drawer did not open.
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
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1000);
  const lv = await evj(`(function(){ return JSON.stringify({level: admin.level, canAblagh: (typeof canAblagh==='function'? canAblagh(): 'n/a'), pencilSup: (typeof pencilIsSup==='function'? pencilIsSup(): 'n/a')}); })()`);
  console.log('LOGIN-STATE:', JSON.stringify(lv));
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  const btn = await evj(`(function(){ var b=document.getElementById('ablaghAddBtn'); return JSON.stringify({exists: !!b, display: b? getComputedStyle(b).display : 'n/a', visible: b? b.offsetParent!==null : false}); })()`);
  console.log('BTN:', JSON.stringify(btn));
  await ev(`(function(){ var b=document.getElementById('ablaghAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
  const st = await evj(`(function(){
    var d = document.getElementById('ablaghDrawer');
    var dg=[...document.querySelectorAll('dialog')].find(x=>x.open);
    var dr=document.querySelector('.drawer.open');
    return JSON.stringify({drawerOpen: d? d.classList.contains('open'): 'missing', openDrawer: dr? dr.id: null, openDialog: dg? dg.id: null, dlgTitle: dg? (dg.querySelector('h2,h3')||{}).textContent||'': ''});
  })()`);
  console.log('AFTER-CLICK:', JSON.stringify(st));
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
