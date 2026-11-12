// Diagnostic: dump row-button labels/titles + activity box id on the live build.
const { app, BrowserWindow } = require('electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  const ev = c => win.webContents.executeJavaScript(c);
  const evj = async c => JSON.parse(await ev(c));
  await win.loadURL('http://127.0.0.1:3323/');
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1000);
  const dump = async (view, rootSel) => {
    await ev(`(function(){ showView(${JSON.stringify(view)}); return 'ok'; })()`);
    await sleep(900);
    return await evj(`(function(){
      var root = document.querySelector(${JSON.stringify(rootSel)});
      if (!root) return JSON.stringify({root: false});
      var out = [];
      root.querySelectorAll('tbody > tr:first-child button, tbody > tr:first-child a').forEach(function(b){
        out.push({tag: b.tagName, text: (b.textContent||'').trim().slice(0,30), title: b.getAttribute('title')||'', cls: (b.className||'').toString().slice(0,40), data: b.getAttribute('data-tact')||b.getAttribute('data-sact')||b.getAttribute('data-uact')||b.getAttribute('data-neact')||b.getAttribute('data-dact')||''});
      });
      return JSON.stringify({root: true, btns: out});
    })()`);
  };
  console.log('TICKETS', JSON.stringify(await dump('tickets', '#ticketList')));
  console.log('USERS', JSON.stringify(await dump('users', '#userList')));
  console.log('SERVERS', JSON.stringify(await dump('servers', '#serverList')));
  console.log('NETEQ', JSON.stringify(await dump('netequip', '#netEqList')));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);
  console.log('ACTIVITY', JSON.stringify(await evj(`(function(){
    var cands = ['#recentActivityBox', '#activityBox', '.activity-box', '#recentChanges', '#homeActivity'];
    var found = {};
    cands.forEach(function(s){ var n = document.querySelector(s); if (n) found[s] = (n.textContent||'').trim().slice(0, 200); });
    var hist = (window.changeLog || window.historyLog || []);
    return JSON.stringify({found: found, histLen: Array.isArray(hist) ? hist.length : -1});
  })()`)));
  await app.quit();
  console.log('DIAG-DONE');
});
setTimeout(() => { console.log('HARD-TIMEOUT'); process.exit(3); }, 90000);
