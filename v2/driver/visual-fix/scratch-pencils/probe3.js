const { app, BrowserWindow } = require('electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { console.log('[console:' + level + '] ' + String(message).slice(0, 400)); });
  await win.loadURL('http://127.0.0.1:3391/');
  await sleep(2500);
  const ev = code => win.webContents.executeJavaScript(code);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ admin.lock(); requireAdmin('t', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  console.log(await ev(`(function(){ try { showView('lessons'); return 'ok'; } catch(e){ return 'THREW: ' + e.message + ' || ' + (e.stack||'').split('\\n').slice(0,4).join(' | '); } })()`));
  console.log(await ev(`(function(){ return JSON.stringify({lessons: typeof lessons, n: (typeof lessons!=='undefined'?lessons.length:-1), list2: !!document.getElementById('list2')}); })()`));
  await app.quit();
});
