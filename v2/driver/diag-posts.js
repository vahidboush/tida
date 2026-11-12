/* Diagnostic: do the posts load in Electron, and does each carry accessKeys?
   Loads built-v2.html headless and logs POSTS (id, name, accessKeys count). */
const { app, BrowserWindow } = require('electron');
const PROFILE = '/home/hatch/workspace/kb-app/v2/driver/profile-v2tests';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 800, height: 600, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await new Promise(r => setTimeout(r, 2000));
  const out = await win.webContents.executeJavaScript(`(function(){
    return JSON.stringify(posts.map(function(p){ return {id: p.id, name: p.name, keys: Array.isArray(p.accessKeys) ? p.accessKeys.length : 'MISSING'}; }));
  })()`);
  console.log('POSTS ' + out);
  app.quit();
});
