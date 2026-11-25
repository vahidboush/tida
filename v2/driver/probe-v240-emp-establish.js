// probe-v240-emp-establish.js — after the employee SSO login, run
// v2EstablishSnapshot(true) then dump v2RecDiff(store): does the diff still
// carry the 15 foreign pilot tickets (hash mismatch seed vs server)?
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v240-probe3';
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
  try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; }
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
  console.log('=== probe3 start ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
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
  console.log('PROBE3 empIn=' + empIn);
  const before = await evj(`(function(){ var d = v2RecDiff(store); var tk = Object.keys(store._recSnap || {}).filter(function(k){ return k.indexOf('tickets:') === 0; }); return JSON.stringify({ snapFull: !!store._recSnapFull, snapTicketsN: tk.length, diffN: d.items.length, diffTickets: d.items.filter(function(it){ return it.collection === 'tickets'; }).map(function(it){ return it.id + '@bv' + it.baseVersion; }) }); })()`);
  console.log('PROBE3 beforeEstablish=' + JSON.stringify(before));
  const est = await evj(`(function(){ return window.v2EstablishSnapshot(true).then(function(ok){ var d = v2RecDiff(store); var tk = Object.keys(store._recSnap || {}).filter(function(k){ return k.indexOf('tickets:') === 0; }); var p01 = tickets.find(function(t){ return t.id === 'T-P01'; }); var snapH = p01 ? (store._recSnap['tickets:T-P01'] || {}).h : null; var locH = p01 ? v2Hash(JSON.stringify(p01)) : null; return JSON.stringify({ estOk: ok, snapFull: !!store._recSnapFull, snapTicketsN: tk.length, diffN: d.items.length, diffTickets: d.items.filter(function(it){ return it.collection === 'tickets'; }).map(function(it){ return it.id + '@bv' + it.baseVersion; }), p01HashEqual: snapH === locH, p01LocalKeys: p01 ? Object.keys(p01).sort().join(',') : null }); }).catch(function(e){ return JSON.stringify({ err: String(e) }); }); })()`);
  console.log('PROBE3 afterEstablish=' + JSON.stringify(est));
  console.log('PROBE3 done');
  app.quit();
}
main();
