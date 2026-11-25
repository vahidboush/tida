// probe-v240-emp-ticket.js — reproduce the V240-17 employee ticket save with
// diagnostics: calls saveTicket() in try/catch and dumps #ticketErr,
// window.__errs, the local tickets array and the form defaults.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v240-probe';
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
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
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
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  return { ok: ok, level: level || 'op', token: tok };
}

async function main() {
  console.log('=== probe start ===');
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
  // SSO login as the employee (same as V240-15).
  await ev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ window.v2SsoLogin('test', function(){}); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var u=document.getElementById('v2SsoUser'); if(!u) return 'nodlg'; u.value='0099887721'; document.getElementById('v2SsoPw').value='UserPass123!'; document.getElementById('v2SsoOk').click(); return 'ok'; })()`);
  const empIn = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
    return st.level === 'op' && st.roleId === 'role-emp' && st.accountId === 'U-AD240';
  }, 30000, 'employee SSO login');
  console.log('PROBE empIn=' + empIn);
  // Open the ticket form and dump its defaults.
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const form = await evj(`(function(){ return JSON.stringify({ tTitle: document.getElementById('tTitle') ? document.getElementById('tTitle').value : null, tType: document.getElementById('tType') ? document.getElementById('tType').value : null, tCategory: document.getElementById('tCategory') ? document.getElementById('tCategory').value : null, tCatOptions: document.getElementById('tCategory') ? document.getElementById('tCategory').options.length : -1, tRequester: document.getElementById('tRequester') ? document.getElementById('tRequester').value : null, ticketsN: (typeof tickets !== 'undefined' ? tickets.length : -1), usersHasEmp: (typeof users !== 'undefined' ? users.some(function(u){ return u.id === 'U-AD240'; }) : null) }); })()`);
  console.log('PROBE form=' + JSON.stringify(form));
  // Fill + CLICK the save button (the real V240-17 path: onclick goes through
  // requireAdmin) and dump what happened: dialog? error? ticket?
  await ev(`(function(){ document.getElementById('tTitle').value='تست پروب کلیک'; document.getElementById('tDesc').value='اینترنت قطع است'; document.getElementById('ticketSaveBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const clicked = await evj(`(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({ dlgOpen: !!(d && d.open), dlgTitle: (document.getElementById('adminDlgTitle')||{}).textContent || '', err: (document.getElementById('ticketErr')||{}).textContent || '', ticketsN: tickets.length, hasClick: tickets.some(function(t){ return t.title === 'تست پروب کلیک'; }), level: admin.level, roleId: admin.roleId||'', errs: (window.__errs || []) }); })()`);
  console.log('PROBE clicked=' + JSON.stringify(clicked));
  // If a login dialog opened, the click went through requireAdmin's dialog path.
  const saved = await evj(`(function(){ try { document.getElementById('tTitle').value='تست پروب کارمند'; document.getElementById('tDesc').value='اینترنت قطع است'; saveTicket(); return JSON.stringify({ threw: false, err: (document.getElementById('ticketErr')||{}).textContent || '', ticketsN: tickets.length, lastTitle: tickets.length ? tickets[0].title : null, lastRequester: tickets.length ? tickets[0].requesterId : null }); } catch(e){ return JSON.stringify({ threw: true, err: String(e && e.stack || e) }); } })()`);
  console.log('PROBE saved=' + JSON.stringify(saved));
  await sleep(3000);
  const after = await evj(`(function(){ return JSON.stringify({ ticketsN: tickets.length, hasProbe: tickets.some(function(t){ return t.title === 'تست پروب کارمند'; }), errs: (window.__errs || []) }); })()`);
  console.log('PROBE after=' + JSON.stringify(after));
  console.log('PROBE done');
  app.quit();
}
main();
