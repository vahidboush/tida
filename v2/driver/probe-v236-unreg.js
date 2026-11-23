// پروب خطای V236-26: renderTopoMap بعد از ست‌کردن اسکوپ «کوه مستوفی»
const fs = require('fs');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const SRC = path.join(__dirname, '..', 'work', 'built-v2.html');
let w, logLines = [];
function log(s) { logLines.push(s); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
app.whenReady().then(async () => {
  w = new BrowserWindow({ width: 1600, height: 900, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  w.webContents.on('console-message', (e, level, msg) => { if (level >= 2) log('CONSOLE-ERR: ' + msg); });
  await w.loadFile(SRC);
  await sleep(3000);
  const ev = (code) => w.webContents.executeJavaScript(code).catch(e => 'ERR:' + e.message);
  await ev(`(function(){
    var s = document.getElementById('loginNational').value = '0610045709';
    document.getElementById('loginPass').value = '1234';
    document.querySelector('[data-act="login-admin"]').click();
    return 'login';
  })()`);
  await sleep(4000);
  await ev(`showView('topomap')`);
  await sleep(2500);
  const r1 = await ev(`(function(){
    try {
      var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
      op.scopes = ['کوه مستوفی'];
      renderTopoMap();
      return 'render-ok nodes=' + document.querySelectorAll('.topo-node').length;
    } catch(e) { return 'THROW render: ' + e.message + ' | ' + (e.stack || '').split('\\n')[1]; }
  })()`);
  log('R1: ' + r1);
  const r2 = await ev(`(function(){
    try {
      var g = topoBuildGraph();
      var node = g.nodes.find(function(x){ return x.id === 'unreg:کوه مستوفی'; });
      topoOpenCard('unreg:کوه مستوفی');
      var c = document.getElementById('topoCard');
      return 'card display=' + (c ? c.style.display : 'nocard') + ' txt=' + (c ? c.textContent.slice(0, 120) : '');
    } catch(e) { return 'THROW card: ' + e.message + ' | ' + (e.stack || '').split('\\n')[1]; }
  })()`);
  log('R2: ' + r2);
  fs.writeFileSync(path.join(__dirname, 'probe-v236-unreg.log'), logLines.join('\n') + '\n');
  console.log(logLines.join('\n'));
  app.quit();
});
