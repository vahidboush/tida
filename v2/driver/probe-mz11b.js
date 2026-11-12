// Probe: MZ11 task persistence across reload+login (offline, like check-v2 Part A).
// Dumps LS tasks key + in-memory tasks at each step to find where the task is lost.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-mz11b-probe';
const LOG = OUT + '/mz11b-probe.log';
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan, key: !!kbCache.key}); })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  const l1 = await loginAs('supervisor', '1234', 'sup');
  log('login1: ' + JSON.stringify(l1));
  const kf1 = await evj(`(function(){ return JSON.stringify({ keyfp: kbCache.key ? CacheCrypto.bytesToHex(kbCache.key.slice(0, 8)) : null, salt: localStorage.getItem('kb-cache-salt-v3'), subtle: !!(window.crypto && window.crypto.subtle) }); })()`);
  log('key1: ' + JSON.stringify(kf1));
  // Create a task directly (same shape as MZ11) + save.
  const mk = await evj(`(function(){
    var t = { id: 't-probe-1', code: 'TSK-PROBE-1', title: 'وظیفه تست مدل میزیتو', projectId: 'PJT-1405-001', assigneeId: 'U-P002', approverId: 'U-P001', phase: 'آماده‌سازی', startDate: '1405/09/01', due: '1405/09/20', priority: 'high', status: 'todo', dependsOn: ['TSK-1405-001'], labels: ['فنی'], checklist: [], desc: 'probe', createdAt: new Date().toISOString(), createdBy: 'U-P001' };
    tasks.push(t);
    store.save();
    return JSON.stringify({ n: tasks.length, has: !!tasks.find(function(x){ return x.id === 't-probe-1'; }) });
  })()`);
  log('after push+save: ' + JSON.stringify(mk));
  await sleep(2000);
  const ls1 = await evj(`(function(){
    var raw = localStorage.getItem('kb-tasks-v3') || '';
    var dec = null;
    try { dec = kbCacheRead(raw); } catch (e) { dec = 'ERR:' + e; }
    var n = -1;
    try { var a = JSON.parse(dec || '[]'); n = Array.isArray(a) ? a.length : -2; } catch (e) { n = -3; }
    var has = false;
    try { has = (JSON.parse(dec || '[]') || []).some(function(x){ return x && x.id === 't-probe-1'; }); } catch (e) {}
    return JSON.stringify({ rawLen: raw.length, rawHead: raw.slice(0, 10), decLen: (dec || '').length, decCount: n, decHas: has, key: !!kbCache.key });
  })()`);
  log('LS after save: ' + JSON.stringify(ls1));
  await win.loadURL(HTML);
  await sleep(2500);
  const boot = await evj(`(function(){
    var raw = localStorage.getItem('kb-tasks-v3') || '';
    return JSON.stringify({ tasksInMem: tasks.length, rawLen: raw.length, rawHead: raw.slice(0, 10), level: admin.level, key: !!kbCache.key });
  })()`);
  log('after reload (no login): ' + JSON.stringify(boot));
  const l2 = await loginAs('supervisor', '1234', 'sup');
  log('login2: ' + JSON.stringify(l2));
  const kf2 = await evj(`(function(){
    var raw = localStorage.getItem('kb-tasks-v3') || '';
    var dec = null; try { dec = kbCacheRead(raw); } catch (e) { dec = 'ERR'; }
    return JSON.stringify({ keyfp: kbCache.key ? CacheCrypto.bytesToHex(kbCache.key.slice(0, 8)) : null, salt: localStorage.getItem('kb-cache-salt-v3'), subtle: !!(window.crypto && window.crypto.subtle), decNull: dec === null, decLen: (dec || '').length });
  })()`);
  log('key2+decrypt: ' + JSON.stringify(kf2));
  const after = await evj(`(function(){
    var t = tasks.find(function(x){ return x.id === 't-probe-1'; });
    var raw = localStorage.getItem('kb-tasks-v3') || '';
    return JSON.stringify({ tasksInMem: tasks.length, found: !!t, start: t ? t.startDate : '', phase: t ? t.phase : '', rawLen: raw.length, rawHead: raw.slice(0, 10), key: !!kbCache.key });
  })()`);
  log('after re-login: ' + JSON.stringify(after));
  log('PROBE-DONE');
  await app.quit();
}

async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { fs.appendFileSync(LOG, '[console level=' + level + '] ' + msg + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); app.quit(); }, 120000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  await app.quit();
}
app.whenReady().then(main);
