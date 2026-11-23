// Probe: does the v2.11 built HTML boot cleanly? (fresh profile, no server)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v211-probe2';
fs.mkdirSync(PROFILE, { recursive: true });
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    console.log('[console:' + level + '] ' + String(message).slice(0, 300));
  });
  await win.loadURL(HTML);
  await sleep(2500);
  const r = await win.webContents.executeJavaScript(`(function(){
    var errs = window.__bootErrors || [];
    return JSON.stringify({
      hasApplyAppearance: typeof applyAppearance === 'function',
      hasLoadAppearance: typeof loadAppearance === 'function',
      theme: document.documentElement.getAttribute('data-theme'),
      adminUser: !!document.getElementById('adminUser'),
      adminLoginBtn: !!document.getElementById('adminLoginBtn'),
      footer: (document.querySelector('.main-footer')||{textContent:''}).textContent.slice(0,60),
      title: document.title
    });
  })()`);
  console.log('PROBE ' + r);
  // try the login dialog path
  try {
    await win.webContents.executeJavaScript(`(function(){ admin.lock(); requireAdmin('probe', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
    await sleep(800);
    const r2 = await win.webContents.executeJavaScript(`(function(){
      return JSON.stringify({ adminUser: !!document.getElementById('adminUser'), adminLoginBtn: !!document.getElementById('adminLoginBtn'), dlgOpen: !!(document.getElementById('adminDlg') && document.getElementById('adminDlg').open) });
    })()`);
    console.log('PROBE2 ' + r2);
  } catch (e) { console.log('PROBE2-ERR ' + (e && e.stack || e)); }
  app.quit();
});
