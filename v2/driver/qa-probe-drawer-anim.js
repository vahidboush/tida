// qa-probe-drawer-anim.js — sample drawer transform over time for ablagh vs delivery.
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
  const sample = async (id, label) => {
    const t0 = Date.now();
    const out = [];
    for (let i = 0; i < 8; i++) {
      const v = await ev(`(function(){ var d=document.getElementById('${id}'); var cs=getComputedStyle(d); return JSON.stringify({t: Date.now()-${t0}, open: d.classList.contains('open'), tr: cs.transform}); })()`);
      out.push(JSON.parse(v));
      await sleep(200);
    }
    console.log(label, JSON.stringify(out.map(o => o.t + 'ms:' + (o.open?'open':'closed') + ':' + o.tr)));
  };
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('ablaghAddBtn').click(); return 'ok'; })()`);
  await sample('ablaghDrawer', 'ABLAGH');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sample('delivDrawer', 'DELIV');
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
