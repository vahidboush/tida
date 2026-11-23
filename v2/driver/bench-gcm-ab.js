// TEMPORARY A/B probe: run the exact V244-37 in-page benchmark 3x against
// a given built HTML (env HTML) + test server (env SRV). Prints 3 medians.
// Usage: HTML=file://... SRV=http://127.0.0.1:3323 PROFILE=... OUT=...
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || '';
const PROFILE = process.env.PROFILE || (OUT + '/bench-ab-profile');
const SRV = process.env.SRV || '';
const LOG = OUT + '/bench-ab.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const t0 = Date.now();
const log = s => { const l = ((Date.now() - t0) / 1000).toFixed(1) + 's ' + s; fs.appendFileSync(LOG, l + '\n'); console.log(l); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function waitFor(fn, timeoutMs, label) {
  const s0 = Date.now();
  while (Date.now() - s0 < timeoutMs) { try { if (await fn()) return true; } catch (e) {} await sleep(400); }
  log('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}
const BENCH = `(async function(){
    var frag = '{"id":"T-1405-0001","title":"نصب رک تازه در اتاق سرور","desc":"مستندسازی کابل‌کشی و بررسی سلامت لینک فیبر","status":"open","priority":2},';
    var s = '[';
    while (new Blob([s]).size < 360 * 1024) s += frag;
    s = s.slice(0, 360 * 1024) + ']';
    function med(a) { a.sort(function(x, y){ return x - y; }); return a[Math.floor(a.length / 2)]; }
    await kbCache.writeAsync(s); kbCache.write(s); // warmup
    var gE = [], vE = [], gD = [], vD = [], env2 = null, env1 = null, back2 = null, back1 = null;
    for (var i = 0; i < 5; i++) {
      var t0 = performance.now(); env2 = await kbCache.writeAsync(s); gE.push(performance.now() - t0);
      var t1 = performance.now(); env1 = kbCache.write(s); vE.push(performance.now() - t1);
      var t2 = performance.now(); back2 = await kbCache.readAsync(env2); gD.push(performance.now() - t2);
      var t3 = performance.now(); back1 = kbCache.read(env1); vD.push(performance.now() - t3);
    }
    return JSON.stringify({ bytes: new Blob([s]).size, gcmEncMs: +med(gE).toFixed(2), v1EncMs: +med(vE).toFixed(1), gcmDecMs: +med(gD).toFixed(2), v1DecMs: +med(vD).toFixed(1), isV2: env2.indexOf('\\"v\\":2') >= 0, isV1: env1.indexOf('\\"v\\":1') >= 0, rt2: back2 === s, rt1: back1 === s });
  })()`;
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(function(){ return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login: ' + JSON.stringify(sup));
  for (let r = 0; r < 3; r++) {
    const b = await evj(BENCH);
    const ratio = (b.v1EncMs / Math.max(b.gcmEncMs, 0.01)).toFixed(1);
    log('round ' + (r + 1) + ': gcmEnc=' + b.gcmEncMs + 'ms v1Enc=' + b.v1EncMs + 'ms ratio=' + ratio + 'x gcmDec=' + b.gcmDecMs + 'ms v1Dec=' + b.v1DecMs + 'ms');
    await sleep(1000);
  }
  log('DONE');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }
});
