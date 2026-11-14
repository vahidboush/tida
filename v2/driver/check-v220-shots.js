// check-v220-shots.js — visual pass for v2.20 (departments + perms +
// coordination row): 3 shots at 1914x1020, dark theme, with explicit
// visibility diagnostics before each capture (a shot that misses its
// dialog/drawer is a diagnosable failure, not a silent one).
// Usage: SRV=http://127.0.0.1:3323 SRV_DIR=... PROFILE=... HTML=... OUT=...
//   electron driver/check-v220-shots.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const SRV = process.env.SRV || '';
const SRV_DIR = process.env.SRV_DIR || '';
const HTML = process.env.HTML || '';
const OUT = process.env.OUT || '';
const PROFILE = process.env.PROFILE || '';
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let win, passes = 0, failures = 0;
function check(name, ok, detail) {
  if (ok) { passes++; log('PASS ' + name); }
  else { failures++; log('FAIL ' + name + ' :: ' + (detail || '')); }
}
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
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(300); }
  log('TIMEOUT waiting for: ' + label);
  return false;
}
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 8) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - authReqTimes[0] < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
}
async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}
async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  app.commandLine.appendSwitch('no-sandbox');
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: true });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(OUT + '/v220-shots-console.log', 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('dir','rtl'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('SHOTS-0 SRV is set', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('SHOTS-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);

  // ---- shot 1: dashboard (supervisor) ----
  const dash = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '', h: document.body.scrollHeight }); })()`);
  check('SHOTS-2 dashboard renders, footer + sidebar show v2.22', dash.side.indexOf('v2.22') >= 0 && dash.foot.indexOf('v2.22') >= 0, JSON.stringify(dash));
  await shot('v220-dashboard.png');

  // ---- rebuild the pilot roster (v2.18 flow) so the coordination row has names ----
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'pilot rebuild toast');
  check('SHOTS-3 pilot roster rebuild completes', rebuilt);
  await sleep(1000);

  // ---- shot 2: departments manager (renamed card) ----
  const mgr = await evj(`(function(){
    var el = document.getElementById('departmentsMgr');
    if (el) el.scrollIntoView({ block: 'center' });
    var h4s = Array.from(document.querySelectorAll('#serverDlg h4')).map(h => h.textContent);
    var r = el ? el.getBoundingClientRect() : null;
    return JSON.stringify({ rows: el ? el.querySelectorAll('.mgr-row').length : -1,
      renamed: h4s.some(t => t.indexOf('کارشناسان و راهبرها') >= 0),
      rect: r ? { y: Math.round(r.y), h: Math.round(r.height) } : null, winH: window.innerHeight,
      text: el ? el.textContent.slice(0, 120) : '' });
  })()`);
  await sleep(400);
  check('SHOTS-4 departments manager visible in viewport (2 seeds, renamed card)', mgr.rows === 2 && mgr.renamed === true && mgr.rect && mgr.rect.y > 0 && mgr.rect.y < mgr.winH && mgr.rect.h > 40, JSON.stringify(mgr));
  await shot('v220-departments-mgr.png');

  // ---- shot 3: server detail with the coordination row ----
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(500);
  const coord = await evj(`(function(){
    var s = servers.find(x => x.kind === 'server');
    if (!s) return JSON.stringify({ none: true });
    openServerDetail(s.id);
    var body = document.getElementById('serverDetailBody');
    var r = body ? body.getBoundingClientRect() : null;
    return JSON.stringify({ open: currentServerId === s.id, name: s.name,
      text: body ? body.textContent.slice(0, 400) : '',
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null });
  })()`);
  await sleep(600);
  check('SHOTS-5 server detail open, coordination row present', coord.open === true && coord.text.indexOf('هماهنگی مشترک:') >= 0 && coord.rect && coord.rect.w > 300 && coord.rect.h > 200, JSON.stringify(coord));
  await shot('v220-coordination.png');

  log('SHOTS RESULT passes=' + passes + ' fails=' + failures);
  app.quit();
}
app.whenReady().then(() => { run().catch(e => { log('SHOTS ERROR ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} }); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 600000);
