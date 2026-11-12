// Repro: blank users/tickets views + unopened delivery/user drawers seen in visual-fix run.
// Polls DOM state every 400ms and collects window.onerror / unhandledrejection.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-repro');
const LOG = OUT + '/repro.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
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
  // login as supervisor
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  log('LEVEL ' + await ev(`(function(){ return admin.level; })()`));

  // 1. users view render poll
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await poll('users-after-showView', `{len: document.getElementById('view-users').innerHTML.length, rows: document.querySelectorAll('#view-users table tbody tr').length, on: document.getElementById('view-users').classList.contains('on')}`, 8, 400);

  // 2. user drawer click poll
  await ev(`(function(){ var b=document.getElementById('userAddBtn'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  await poll('userDrawer-after-click', `{open: document.getElementById('userDrawer').classList.contains('open'), backdropHidden: document.getElementById('drawerBackdrop').hidden, title: document.getElementById('userDrawerTitle').textContent}`, 5, 400);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 3. tickets view render poll
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await poll('tickets-after-showView', `{len: document.getElementById('view-tickets').innerHTML.length, rows: document.querySelectorAll('#view-tickets table tbody tr').length, on: document.getElementById('view-tickets').classList.contains('on')}`, 8, 400);

  // 4. ticket detail drawer
  await ev(`(function(){ openTicketDetail(tickets[0].id); return 'ok'; })()`);
  await poll('ticketDetail-after-open', `{open: document.getElementById('ticketDrawer').classList.contains('open'), title: (document.getElementById('ticketDrawerTitle')||{}).textContent}`, 5, 400);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 5. delivery view + delivery drawer click
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var b=document.getElementById('delivAddBtn'); if(!b) return 'nobtn'; b.click(); return 'clicked'; })()`);
  await poll('delivDrawer-after-click', `{open: document.getElementById('delivDrawer').classList.contains('open'), backdropHidden: document.getElementById('drawerBackdrop').hidden, title: document.getElementById('delivDrawerTitle').textContent}`, 5, 400);
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);

  const errs = await evj(`(function(){ return JSON.stringify(window.__errs); })()`);
  log('WINDOW-ERRORS ' + JSON.stringify(errs));
  await app.quit();
}
app.whenReady().then(main);
