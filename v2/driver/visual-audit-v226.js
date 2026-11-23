// v2.26 visual audit: full eye-review pass, dark + light, 1914x1020.
// Logs in as supervisor, visits every main view and dialog, captures PNGs
// for a human (eye) review. Also operator dashboard + mytasks.
// Env: SRV (test server, required), PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Shots: driver/audit-v226/dark/*.png and driver/audit-v226/light/*.png.
// Writes audit-v226-results.json.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-audit-v226');
const SRV = process.env.SRV || '';
const SHOTS = OUT + '/audit-v226';
const LOG = OUT + '/audit-v226-console.log';
const JSON_OUT = OUT + '/audit-v226-results.json';
fs.mkdirSync(SHOTS + '/dark', { recursive: true });
fs.mkdirSync(SHOTS + '/light', { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, shots: [], passes: 0, failures: 0, consoleErrors: 0, tests: {} };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(theme, name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  let img = await win.capturePage();
  let buf = img.toPNG();
  for (let i = 0; i < 3 && buf.length < 30000; i++) {
    await sleep(500);
    const img2 = await win.capturePage();
    const buf2 = img2.toPNG();
    if (buf2.length > buf.length) { img = img2; buf = buf2; }
  }
  const p = SHOTS + '/' + theme + '/' + name;
  fs.writeFileSync(p, buf);
  results.shots.push(theme + '/' + name + ' ' + buf.length + 'B');
  log('SHOT ' + theme + '/' + name + ' ' + buf.length + ' bytes');
  return buf.length;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function setTheme(t) {
  await ev(`(function(){ try { store.setTheme('${t}'); } catch(e){} document.documentElement.setAttribute('data-theme','${t}'); return 'ok'; })()`);
  await sleep(500);
}
async function view(v, ms) {
  await ev(`(function(){ showView('${v}'); return 'ok'; })()`);
  await sleep(ms || 700);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  // 0. login page shot is taken after connect (below) so no
  // "server unavailable" dialog pollutes it (v2.26 re-audit fix).
  await sleep(500);

  // connect + dark theme + supervisor login
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  check('audit: connected to server', await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`) === 'online', SRV);
  await shot('dark', '00-login.png');
  check('audit: login page captured', true);
  await setTheme('dark');
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('audit: supervisor login', sup.level === 'sup', JSON.stringify(sup));

  // DARK pass — home needs a longer wait: the live box renders async
  // (v2.26 re-audit fix; 700ms gave a blank shot in the first audit)
  await view('home', 2500); await shot('dark', '01-home-dashboard.png');
  await view('tickets'); await shot('dark', '02-tickets-chat.png');
  await ev(`(function(){ var b=document.getElementById('ticketAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  await shot('dark', '03-ticket-new-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  await view('delivery'); await shot('dark', '04-delivery-list.png');
  await view('users'); await shot('dark', '05-users-list.png');
  await view('servers'); await shot('dark', '06-servers-list.png');
  await ev(`(function(){ var el=document.querySelector('button[data-sact="detail"]'); if(el) el.click(); return 'ok'; })()`);
  await sleep(700);
  await shot('dark', '07-server-card.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  await view('netequip'); await shot('dark', '08-netequip-list.png');
  await view('settings'); await shot('dark', '09-settings-cards.png');
  await ev(`(function(){ showSettingsSection('admins'); return 'ok'; })()`);
  await sleep(700);
  await shot('dark', '10-settings-admins.png');
  await ev(`(function(){ var b=document.getElementById('unitsMgrBtn2'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const unitsOpen = await evj(`(function(){ var d=document.getElementById('unitsDlg'); return JSON.stringify({open: !!(d && d.open)}); })()`);
  check('audit: units dialog opens', unitsOpen.open === true, JSON.stringify(unitsOpen));
  await shot('dark', '11-units-dlg.png');
  await ev(`(function(){ var d=document.getElementById('unitsDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await view('home');
  await ev(`(function(){ openUnifiedReport(); return 'ok'; })()`);
  await sleep(900);
  const repOpen = await evj(`(function(){ var d=document.getElementById('reportDlg'); return JSON.stringify({open: !!(d && d.open)}); })()`);
  check('audit: unified report opens', repOpen.open === true, JSON.stringify(repOpen));
  await shot('dark', '12-report-dlg.png');
  await ev(`(function(){ var d=document.getElementById('reportDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  await view('mizito'); await shot('dark', '13-mizito-board.png');
  await view('book'); await shot('dark', '14-book.png');
  await view('diag'); await shot('dark', '15-diag.png');

  // operator: dashboard + mytasks
  const op = await loginAs('1149495006', '1234', 'op');
  check('audit: operator login', op.level === 'op', JSON.stringify(op));
  await view('home'); await shot('dark', '16-home-operator.png');
  await view('mytasks'); await shot('dark', '17-mytasks-operator.png');

  // LIGHT pass (supervisor again)
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('audit: supervisor re-login for light pass', sup2.level === 'sup', JSON.stringify(sup2));
  await setTheme('light');
  await view('home'); await shot('light', '01-home-dashboard.png');
  await view('tickets'); await shot('light', '02-tickets-chat.png');
  await view('delivery'); await shot('light', '03-delivery-list.png');
  await view('users'); await shot('light', '04-users-list.png');
  await view('servers'); await shot('light', '05-servers-list.png');
  await view('settings'); await shot('light', '06-settings-cards.png');
  await view('mizito'); await shot('light', '07-mizito-board.png');
  await view('book'); await shot('light', '08-book.png');

  check('no console errors during audit run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('AUDIT-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: audit hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
