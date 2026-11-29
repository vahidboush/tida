// check-v268-appearance.js — v2.68 FULL AUDIT appearance review.
// Logs in as supervisor, visits the main views and captures PNGs for a
// human (eye) appearance review: dashboard, mizito, tickets, assets,
// live map, servers, settings, AI assistant (+ users, netequip).
// Usage: bash v2/driver/run-one.sh v268-appearance check-v268-appearance.js profile-v268-appearance
// Shots land in /home/hatch/workspace/v268-shots/ (NOT the driver dir).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = '/home/hatch/workspace/v268-shots';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v268-appearance');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
const log = s => console.log(s);
let failures = 0, passes = 0, consoleErrors = 0;
const check = (name, ok, extra) => { log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : '')); if (ok) passes++; else failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(500);
  const img = await win.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name + ' ' + fs.statSync(OUT + '/' + name).size + ' bytes');
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function viewShot(view, name) {
  await ev(`(function(){ try { closeDrawers(); } catch(e){} showView('${view}'); return 'ok'; })()`);
  await sleep(900);
  const st = await evj(`(function(){ var v=document.querySelector('.view.active, [data-view].active'); return JSON.stringify({title: document.title, h: document.body ? document.body.scrollHeight : -1}); })()`);
  log('VIEW ' + view + ' ' + JSON.stringify(st));
  await shot(name);
}
async function run() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { if (level === 2 || level === 3) { log('CONSOLE-ERR: ' + message); consoleErrors++; } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  check('appearance: connected to server', await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`) === 'online', SRV);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); document.documentElement.setAttribute('dir','rtl'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('appearance: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await pushRoster(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);

  await viewShot('home', '01-home-dashboard.png');
  await viewShot('mizito', '02-mizito.png');
  await viewShot('tickets', '03-tickets.png');
  // new-ticket drawer (presentation flow)
  await ev(`(function(){ var b=document.getElementById('ticketAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);
  await shot('04-ticket-new-drawer.png');
  await viewShot('delivery', '05-assets-delivery.png');
  await viewShot('topomap', '06-live-map.png');
  await viewShot('servers', '07-servers.png');
  await viewShot('settings', '08-settings.png');
  await viewShot('ai', '09-ai-assistant.png');
  await viewShot('users', '10-users.png');
  await viewShot('netequip', '11-netequip.png');

  log('APPEARANCE-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
  await app.quit();
}
app.whenReady().then(() => { run().catch(e => { log('APPEARANCE-ERROR ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} }); });
