// Re-shot driver: netEq view (shot 01 came out blank = headless compositor artifact)
// + user-detail access tab, with long waits so the hidden window composites a frame.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver/visual-fix/layouts';
const SHOTS = OUT + '/shots';
const PROFILE = OUT + '/profile-reshot';
const HTML = process.env.HTML || 'http://127.0.0.1:3323/';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const J = o => JSON.stringify(o);
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(1200);
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(500);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  console.log('SHOT ' + name);
}
async function main() {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1200);
  // netEq full view
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(2500);
  await shot('01b-neteq-all.png');
  // click سوییچ
  await ev(`(function(){ var card = Array.from(document.querySelectorAll('#netEqTypeCards .kpi')).find(c => (c.querySelector('.k-l')||{}).textContent.trim() === 'سوییچ'); if (card) card.click(); return 'ok'; })()`);
  await sleep(2000);
  await shot('01c-neteq-switch.png');
  // user detail access tab
  await ev(`(function(){
    var u = users.filter(x => x.status !== 'در حال کار' && userCheckedCount(x) > 0).sort((a,b) => userCheckedCount(b) - userCheckedCount(a))[0];
    openUserDetail(u.id); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ setUserTab('access'); return 'ok'; })()`);
  await sleep(1500);
  await shot('06b-user-access-groups.png');
  console.log('RESHOT-DONE');
  await app.quit();
}
app.whenReady().then(main);
