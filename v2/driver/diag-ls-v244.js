// One-shot diagnostic: list localStorage keys + envelope version in the
// existing profile-v244 (left by the crashed v244 driver run).
// Usage: DISPLAY=:99 electron diag-ls-v244.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const PROFILE = '/home/hatch/workspace/kb-app/v2/driver/profile-v244';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 800, height: 600, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await new Promise(r => setTimeout(r, 2500));
  const out = await win.webContents.executeJavaScript(`(function(){
    var rows = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i), v = localStorage.getItem(k) || '';
      var ver = (v.indexOf('"v":2') >= 0) ? 'v2' : (v.indexOf('"v":1') >= 0) ? 'v1' : (v.length > 200 ? 'PLAIN?' : 'plain/other');
      rows.push(k + ' :: ' + ver + ' :: len=' + v.length + ' :: ' + v.slice(0, 12));
    }
    return JSON.stringify(rows);
  })()`);
  JSON.parse(out).forEach(r => console.log(r));
  app.quit();
});
