// qa-probe-ablagh.js — live probe: is the ablagh drawer really visible
// when open? (run-3 shot 09-ablagh.png shows no drawer despite the
// .open check passing.) Run via run-one.sh like the audit driver.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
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
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var b=document.getElementById('ablaghAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
  const st = await evj(`(function(){
    var d = document.getElementById('ablaghDrawer');
    if (!d) return JSON.stringify({drawer:'missing'});
    var r = d.getBoundingClientRect();
    var cs = getComputedStyle(d);
    return JSON.stringify({
      cls: d.className, open: d.classList.contains('open'),
      rect: {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)},
      display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
      transform: cs.transform, position: cs.position, left: cs.left, right: cs.right,
      zIndex: cs.zIndex, pointerEvents: cs.pointerEvents,
      title: (d.querySelector('h2,h3')||{}).textContent || ''
    });
  })()`);
  console.log('ABLAGH-DRAWER:', JSON.stringify(st));
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  const img = await win.capturePage();
  fs.writeFileSync(OUT + '/qa-v227-ablagh-live.png', img.toPNG());
  console.log('shot saved qa-v227-ablagh-live.png');
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
