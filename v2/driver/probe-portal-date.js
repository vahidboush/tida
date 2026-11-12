// Probe: a ticket with numeric createdAt (portal style) must not crash
// the ticket list render (PORTAL-DATE-v2.4.3d).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-portal-date-probe';
const LOG = OUT + '/portal-date-probe.log';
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
let consoleErrors = 0;

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  await loginAs('supervisor', '1234', 'sup');
  const r = await evj(`(function(){
    var t = { id: 'T-PORTAL-PROBE', code: 'T-1405-0999', title: 'تست پورتال', desc: 'اینترنت قطع است', type: 'portal', categoryId: '', priority: 'normal', requesterId: 'U-P002', assigneeId: '', status: 'new', createdAt: 1794439529389, updatedAt: 1794439529389, messages: [{from: 'requester', text: 'اینترنت قطع است', ts: 1794439529389}], history: [{ts: 1794439529389, action: 'تیکت از پورتال ثبت شد'}] };
    tickets.push(t);
    tickets = tickets.map(normalizeTicket);
    var after = tickets.find(function(x){ return x.id === 'T-PORTAL-PROBE'; });
    showView('tickets');
    try { renderAll(); } catch (e) { return JSON.stringify({ ok: false, err: 'renderAll threw: ' + e }); }
    var row = (document.getElementById('ticketTableBody') || {}).textContent || '';
    return JSON.stringify({ ok: true, createdAtType: typeof after.createdAt, createdAt: after.createdAt, rowHasTitle: row.indexOf('تست پورتال') >= 0 });
  })()`);
  log('probe: ' + JSON.stringify(r));
  await sleep(800);
  log('consoleErrors=' + consoleErrors);
  log('PROBE-DONE');
  await app.quit();
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => {
    fs.appendFileSync(LOG, '[console level=' + level + '] ' + msg + '\n');
    if (level >= 2 || /error/i.test(msg)) consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); app.quit(); }, 120000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  await app.quit();
}
app.whenReady().then(main);
