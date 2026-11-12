// Repro 2: does opening+closing the settings dialog (serverDlg) break later
// drawer opens / view renders? Same sequence as visual-fix steps 22-26.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-repro2');
const LOG = OUT + '/repro2.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function poll(label, expr, n, stepMs) {
  const out = [];
  for (let i = 0; i < n; i++) {
    try { out.push(await evj(`(function(){ try { return JSON.stringify(${expr}); } catch(e) { return JSON.stringify({err: String(e)}); } })()`)); }
    catch (e) { out.push({ evErr: String(e) }); }
    await sleep(stepMs);
  }
  log('POLL ' + label + ' :: ' + JSON.stringify(out));
  return out;
}
async function main() {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  await win.loadURL(HTML);
  await sleep(2000);
  await ev(`(function(){
    window.__errs = [];
    window.onerror = function(m, s, l, c, e) { window.__errs.push('onerror: ' + m + ' @' + s + ':' + l); return false; };
    window.addEventListener('unhandledrejection', function(ev) { window.__errs.push('rejection: ' + (ev.reason && ev.reason.message || ev.reason)); });
    window.confirm = () => true; window.alert = () => {};
    try { store.setTheme('dark'); } catch(e){}
    document.documentElement.setAttribute('data-theme','dark');
    return 'ok';
  })()`);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  log('LEVEL ' + await ev(`(function(){ return admin.level; })()`));

  // settings dialog exactly like visual-fix step 22
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  log('SETTINGS-OPEN ' + await ev(`(function(){ return document.getElementById('serverDlg').open; })()`));
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);
  log('SETTINGS-CLOSED ' + await ev(`(function(){ return document.getElementById('serverDlg').open; })()`));

  // delivery + drawer
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await poll('delivDrawer-after-settings', `{open: document.getElementById('delivDrawer').classList.contains('open'), backdropHidden: document.getElementById('drawerBackdrop').hidden}`, 5, 400);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // users
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await poll('users-after-settings', `{len: document.getElementById('view-users').innerHTML.length, rows: document.querySelectorAll('#view-users table tbody tr').length}`, 5, 400);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await poll('userDrawer-after-settings', `{open: document.getElementById('userDrawer').classList.contains('open')}`, 5, 400);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // tickets + detail drawer (correct id this time)
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await poll('tickets-after-settings', `{len: document.getElementById('view-tickets').innerHTML.length, rows: document.querySelectorAll('#view-tickets table tbody tr').length}`, 5, 400);
  await ev(`(function(){ openTicketDetail(tickets[0].id); return 'ok'; })()`);
  await poll('ticketDetailDrawer-after-settings', `{open: document.getElementById('ticketDetailDrawer').classList.contains('open'), title: document.getElementById('ticketDetailTitle').textContent, msgW: (function(){ var t=document.getElementById('tMsgText'); if(!t) return -1; return Math.round(t.getBoundingClientRect().width); })()}`, 5, 400);

  const errs = await evj(`(function(){ return JSON.stringify(window.__errs); })()`);
  log('WINDOW-ERRORS ' + JSON.stringify(errs));
  await app.quit();
}
app.whenReady().then(main);
