// probe-v240-emp-sync.js — after the employee creates a ticket via the UI,
// dump v2RecDiff(store) immediately and check whether the ticket reaches
// the server (the V240-17 run4 gap: local list OK, server missing).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v240-probe2';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}

async function main() {
  console.log('=== probe2 start ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { (win.__errs = win.__errs || []).push(msg); } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ window.v2SsoLogin('test', function(){}); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var u=document.getElementById('v2SsoUser'); if(!u) return 'nodlg'; u.value='0099887721'; document.getElementById('v2SsoPw').value='UserPass123!'; document.getElementById('v2SsoOk').click(); return 'ok'; })()`);
  const empIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
    return st.level === 'op' && st.roleId === 'role-emp' && st.accountId === 'U-AD240';
  }, 30000, 'employee SSO login');
  console.log('PROBE2 empIn=' + empIn);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(function(){ document.getElementById('tTitle').value='تست پروب سینک'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('tCategory').value='tc-internet'; document.getElementById('tCategory').dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('ticketSaveBtn').click(); return 'ok'; })()`);
  await sleep(1000);
  const diff = await evj(`(function(){ try { var d = v2RecDiff(store); var snapKeys = Object.keys(store._recSnap || {}).filter(function(k){ return k.indexOf('tickets:') === 0; }); var myT = tickets.find(function(t){ return t.title === 'تست پروب سینک'; }); return JSON.stringify({ itemsN: d.items.length, needWhole: d.needWhole, items: d.items.map(function(it){ return it.collection + ':' + it.id; }), snapHasMyTicket: myT ? !!store._recSnap['tickets:' + myT.id] : null, myId: myT ? myT.id : null, snapTicketsN: snapKeys.length, ticketsN: tickets.length }); } catch(e){ return JSON.stringify({ err: String(e && e.stack || e) }); } })()`);
  console.log('PROBE2 diff=' + JSON.stringify(diff));
  await sleep(6000);
  const after = await evj(`(function(){ return JSON.stringify({ ticketsN: tickets.length, hasProbe: tickets.some(function(t){ return t.title === 'تست پروب سینک'; }) }); })()`);
  console.log('PROBE2 after=' + JSON.stringify(after));
  console.log('PROBE2 done');
  app.quit();
}
main();
