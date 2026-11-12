/* Diagnostic: does built-v2.html load in Electron at all? Logs load events. */
const { app, BrowserWindow } = require('electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('did-finish-load', () => console.log('EV did-finish-load'));
  win.webContents.on('did-fail-load', (e, code, desc) => console.log('EV did-fail-load', code, desc));
  win.webContents.on('crashed', () => console.log('EV crashed'));
  win.webContents.on('render-process-gone', (e, d) => console.log('EV render-process-gone', JSON.stringify(d)));
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) console.log('CONSOLE', level, String(msg).slice(0, 200)); });
  console.log('loading...');
  const t0 = Date.now();
  const p = win.loadURL('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
  const to = new Promise(r => setTimeout(() => r('TIMEOUT-60s'), 60000));
  const res = await Promise.race([p.then(() => 'LOADURL-RESOLVED'), to]);
  console.log(res, 'after', Date.now() - t0, 'ms');
  await sleep(3000);
  try {
    const st = await win.webContents.executeJavaScript(`(function(){ return JSON.stringify({title: document.title, bodyClass: document.body.className, locked: document.body.classList.contains('v2-locked'), hasAdmin: !!window.admin, users: (window.users||[]).length}); })()`);
    console.log('STATE', st);
  } catch (e) { console.log('EVAL-ERR', String(e).slice(0, 200)); }
  await app.quit();
  console.log('DONE');
});
setTimeout(() => { console.log('HARD-TIMEOUT'); process.exit(3); }, 90000);
