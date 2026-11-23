// Tiny probe: load scratch app, report state, log console messages.
const { app, BrowserWindow } = require('electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { console.log('[console:' + level + '] ' + String(message).slice(0, 300)); });
  win.webContents.on('did-fail-load', (e, code, desc) => console.log('FAIL-LOAD', code, desc));
  await win.loadURL('http://127.0.0.1:3391/');
  await sleep(3000);
  const ev = code => win.webContents.executeJavaScript(code);
  try {
    console.log('STEP1', await ev(`(function(){ return JSON.stringify({title: document.title, admin: typeof admin, store: typeof store, bodyLen: document.body.innerHTML.length, locked: document.body.classList.contains('v2-locked')}); })()`));
  } catch (e) { console.log('STEP1-ERR', e.message); }
  try {
    console.log('STEP2', await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`));
  } catch (e) { console.log('STEP2-ERR', e.message); }
  try {
    console.log('STEP3', await ev(`(function(){ admin.lock(); requireAdmin('probe', function(){}, 'sup'); return 'ok'; })()`));
  } catch (e) { console.log('STEP3-ERR', e.message); }
  await sleep(600);
  try {
    console.log('STEP4', await ev(`(function(){ var u=document.getElementById('adminUser'); return JSON.stringify({hasUser: !!u, hasPw: !!document.getElementById('adminPw'), hasOk: !!document.getElementById('adminOk')}); })()`));
  } catch (e) { console.log('STEP4-ERR', e.message); }
  await app.quit();
});
