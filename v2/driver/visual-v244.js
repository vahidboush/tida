// v2.4.4 visual QA: fresh-machine login dialog + dashboard after login —
// 1914x1020, dark theme. Modelled on visual-v242.js.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=... ./electron visual-v244.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual-v244');
const SRV = process.env.SRV || '';
const SHOTS = OUT + '/1914x1020';
const LOG = OUT + '/visual-v244-console.log';
const JSON_OUT = OUT + '/visual-v244-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0 };
const check = (name, ok, extra) => {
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
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}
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
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  // v2.4.3b: wait for the pending action too (see check-v244 loginAs).
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'sup') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);

  // 1. fresh-machine login dialog (boot gate, no cache yet)
  // v2.13: without a server the app shows the «server down» dialog, not
  // the login dialog — connect to the test server FIRST, then the boot gate
  // is the login dialog. A driver-side store.init() does NOT run the boot
  // chain (the gate is called from the page-load chain), so invoke the
  // gate explicitly once init has completed, then wait for the dialog.
  if (SRV) {
    await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
    await ev(`(function(){ if (window.v2BootGate) window.v2BootGate(); return 'ok'; })()`);
    await waitFor(async () => {
      const s = await evj(`(function(){ var d = document.getElementById('adminDlg'); var v = document.getElementById('loginView'); return JSON.stringify({open: !!(d && d.open), loginPage: !!(v && getComputedStyle(v).display !== 'none')}); })()`);
      return s.open === true || s.loginPage === true;
    }, 15000, 'boot gate login dialog opens'); /* v2.25-LOGIN-PAGE: the boot gate is the login page now, not the dialog */
  }
  const gate = await evj(`(function(){
    var dlg = document.getElementById('adminDlg');
    var v = document.getElementById('loginView');
    return JSON.stringify({locked: document.body.classList.contains('v2-locked'), dlgOpen: !!(dlg && dlg.open), loginPage: !!(v && getComputedStyle(v).display !== 'none'), hasUser: !!document.getElementById('adminUser') || !!document.getElementById('loginAdUser'), level: admin.level}); /* v2.25-LOGIN-PAGE: #adminUser only exists once requireAdmin renders the dialog; the login page's #loginAdUser is in the DOM at boot */
  })()`);
  check('visual-v244: boot gate shows the login dialog on a fresh machine', gate.locked === true && (gate.dlgOpen === true || gate.loginPage === true) && gate.hasUser === true, JSON.stringify(gate));
  await shot('27-v244-login-fresh.png');

  // 2. supervisor login (against the test server when SRV is set)
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('visual-v244: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(600);
  await ev(`(function(){ window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(300);

  // 3. dashboard after login: version + official name
  const hd = await evj(`(function(){
    var logo = (document.querySelector('.logo') || {}).textContent || '';
    var foot = (document.querySelector('.main-footer') || {}).textContent || '';
    var ver = (document.querySelector('.side-ver') || {}).textContent || '';
    return JSON.stringify({title: document.title, logo: logo.trim(), foot: foot.trim(), ver: ver.trim()});
  })()`);
  check('visual-v244: side version is v2.46', hd.ver.indexOf('v2.46') >= 0, hd.ver);
  check('visual-v244: footer has new name + v2.46', hd.foot.indexOf('سامانه جامع راهبری') >= 0 && hd.foot.indexOf('v2.46') >= 0, hd.foot.slice(0, 120));
  check('visual-v244: document.title has the official name', hd.title.indexOf('سامانه جامع راهبری و پشتیبانی سیستم‌های رایانه‌ای') >= 0, hd.title);
  check('visual-v244: brand is تیدا (title + header logo + footer)', hd.title.indexOf('تیدا') === 0 && hd.logo.indexOf('تیدا') >= 0 && hd.foot.indexOf('تیدا') >= 0, hd.title.slice(0, 40) + ' | ' + hd.logo.slice(0, 40));
  await shot('28-v244-dashboard.png');

  // 4. Mizito board («میزکار») still renders after the cache changes
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(700);
  const mz = await evj(`(function(){
    var h2 = (document.querySelector('#view-mizito h2') || {}).textContent || '';
    return JSON.stringify({h2: h2.trim(), projects: projects.length});
  })()`);
  check('visual-v244: Mizito view still renders («میزکار (در حال توسعه)»)', mz.h2 === 'میزکار (در حال توسعه)' && mz.projects >= 3, JSON.stringify(mz));
  await shot('29-v244-mizkar.png');

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level >= 2 && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('did-fail-load', (e, code, desc) => { log('FAIL-LOAD ' + code + ' ' + desc); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); app.quit(); }
});
