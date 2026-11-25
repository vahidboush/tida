// probe-v240-emp-shot.js — retake the employee tickets screenshot cleanly.
// The run5 v240-emp-tickets.png caught a stale compositor frame (AD dialog
// over the dashboard) although the DOM checks passed; this probe waits for
// the tickets view to be stable for 3s before capturing. Run AFTER the full
// battery, against the live test server on 3323 (do NOT run during a battery:
// it creates a ticket as the employee).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v240-shot';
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
  console.log('=== shot probe start ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } }); /* show:true — a hidden window starves the compositor and capturePage returns the pre-login frame (the run5/full2b emp-tickets shot was byte-identical stale: AD dialog over the dashboard) */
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
  console.log('SHOT empIn=' + empIn);
  const empView = await waitFor(async () => {
    const v = await ev(`(function(){ var t=document.getElementById('view-tickets'); return t ? getComputedStyle(t).display : ''; })()`);
    return v !== 'none';
  }, 10000, 'employee lands on tickets');
  console.log('SHOT empView=' + empView);
  const dlg = await ev(`(function(){ var d=document.getElementById('v2SsoDlg'); return d ? getComputedStyle(d).display : 'nodlg'; })()`);
  console.log('SHOT ssoDlgDisplay=' + dlg);
  await sleep(3000);
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v240-emp-tickets.png'), img.toPNG());
    console.log('SHOT saved v240-emp-tickets.png');
  } catch (e) { console.log('SHOT failed: ' + e.message); }
  console.log('SHOT done');
  app.quit();
}
main();
