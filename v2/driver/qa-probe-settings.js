// qa-probe-settings.js — do the ai/agents/appearance/delivery/debug sections
// render via the card click (real user path) vs showSettingsSection alone?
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
  await ev(`(function(){ showView('settings'); return 'ok'; })()`);
  await sleep(900);
  const len = async (id) => await ev(`(function(){ var b=document.getElementById('${id}'); return b? b.innerHTML.length : -1; })()`);
  const boxes = { ai: 'aiSettingsBox', agents: 'agentSettingsBox', appearance: 'appearanceSettingsBox', delivery: 'deliverySettingsBox' };
  // Path A: showSettingsSection alone (what the audit driver did).
  for (const s of Object.keys(boxes)) {
    await ev(`(function(){ showSettingsSection('${s}'); return 'ok'; })()`);
    await sleep(1200);
    console.log('DIRECT ' + s + ': boxLen=' + await len(boxes[s]));
    await ev(`(function(){ showSettingsSection(''); return 'ok'; })()`);
    await sleep(300);
  }
  // Path B: real card click.
  for (const s of Object.keys(boxes)) {
    await ev(`(function(){ var c=document.querySelector('.set-card[data-setsec="${s}"]'); if(c) c.click(); return 'ok'; })()`);
    await sleep(1500);
    const l = await len(boxes[s]);
    const txt = await ev(`(function(){ var b=document.getElementById('${boxes[s]}'); return b? b.innerText.slice(0,80) : ''; })()`);
    console.log('CARD ' + s + ': boxLen=' + l + ' :: ' + JSON.stringify(txt));
    await ev(`(function(){ showSettingsSection(''); return 'ok'; })()`);
    await sleep(300);
  }
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
