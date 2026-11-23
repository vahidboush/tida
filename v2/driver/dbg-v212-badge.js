// Debug probe: why does the roster badge have a zero rect?
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v212-dbg');
const SRV = process.env.SRV || '';
fs.mkdirSync(PROFILE, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  const loginSt = await evj(`(function(){ return JSON.stringify({ level: admin.level, unlocked: admin.unlockedFor('sup'), token: !!admin.token }); })()`);
  console.log('LOGIN ' + JSON.stringify(loginSt));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.online = false; var i = document.getElementById('adminNewName'); i.value = 'راهبر چشمی'; document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const snap = async label => {
    const s = await evj(`(function(){ var e = admin.roster.find(function(r){ return r.name === 'راهبر چشمی'; }); return JSON.stringify({ online: store.online, lo: admin.rosterLocalOnly || [], isLO: e ? admin.isRosterLocalOnly(e.id) : null, lv: admin.rosterVersion }); })()`);
    console.log('SNAP ' + label + ' ' + JSON.stringify(s));
  };
  await snap('after-add');
  const addSt = await evj(`(function(){ var m = document.getElementById('v2TempModal'); var t = document.getElementById('toast'); return JSON.stringify({ tempOpen: !!m && !!m.open, tempTxt: m ? m.textContent.slice(0, 80) : '', toast: t ? t.textContent.slice(0, 120) : '' }); })()`);
  console.log('ADDSTATE ' + JSON.stringify(addSt));
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  await snap('after-temp-close');
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await snap('after-admins-refresh');
  const dbg = await evj(`(function(){
    var out = {};
    var dlg = document.getElementById('serverDlg');
    out.dlgOpen = dlg ? !!dlg.open : null;
    var list = document.getElementById('adminRosterList');
    out.listExists = !!list;
    if (list) {
      var lr = list.getBoundingClientRect();
      out.listRect = { x: Math.round(lr.x), y: Math.round(lr.y), w: Math.round(lr.width), h: Math.round(lr.height) };
      out.listDisplay = getComputedStyle(list).display;
      out.listChildren = list.children.length;
    }
    var e = admin.roster.find(function(r){ return r.name === 'راهبر چشمی'; });
    out.entryFound = !!e;
    if (e) {
      var row = document.querySelector('[data-roster-row="' + e.id + '"]');
      out.rowFound = !!row;
      if (row) {
        var rr = row.getBoundingClientRect();
        out.rowRect = { x: Math.round(rr.x), y: Math.round(rr.y), w: Math.round(rr.width), h: Math.round(rr.height) };
        out.rowDisplay = getComputedStyle(row).display;
        var b = row.querySelector('.badge-local-only');
        out.badgeFound = !!b;
        if (b) {
          var br = b.getBoundingClientRect();
          out.badgeRect = { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width), h: Math.round(br.height) };
          out.badgeDisplay = getComputedStyle(b).display;
          // Walk up: first hidden ancestor?
          var n = b, chain = [];
          while (n && n !== document.body) { var cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden') chain.push(n.id || n.className || n.tagName); n = n.parentElement; }
          out.hiddenChain = chain;
        }
      }
    }
    return JSON.stringify(out);
  })()`);
  console.log('DBG ' + JSON.stringify(dbg));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.loadURL(HTML);
  win.webContents.on('did-finish-load', () => { run().catch(e => { console.log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }); });
  setTimeout(() => { console.log('WATCHDOG quit'); try { app.quit(); } catch (e) {} }, 60000);
});
