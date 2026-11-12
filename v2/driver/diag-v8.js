// V8 probe: reproduce the settings-render TypeError with a stack trace.
// Loads the v2 driver's profile (full state from the last run), logs in
// as supervisor against a fresh 3323 server, clicks #serverBtn and prints
// window.onerror stacks.
// Usage: DISPLAY=:99 SRV=http://127.0.0.1:3323 electron diag-v8.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const PROFILE = '/home/hatch/workspace/kb-app/v2/driver/profile-v2tests';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { console.log('[console:' + level + '] ' + message); });
  await win.loadURL(HTML);
  await sleep(1500);
  const ev = code => win.webContents.executeJavaScript(code);
  const evj = async code => JSON.parse(await ev(code));
  // capture error stacks in-page
  await ev(`(function(){ window.__errs = []; window.addEventListener('error', function(e){ window.__errs.push((e.message||'') + ' @ ' + (e.filename||'') + ':' + (e.lineno||'') + ' :: ' + (e.error && e.error.stack ? e.error.stack.split('\\n').slice(0,6).join(' | ') : '')); }); return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${JSON.stringify(SRV)}); return store.init(); })()`);
  await sleep(1200);
  // login as supervisor via the UI (same as the drivers' loginAs)
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan, posts: posts.map(function(p){ return {id: p.id, name: p.name, keys: Array.isArray(p.accessKeys) ? p.accessKeys.length : 'MISSING'}; }), roles: roles.length, rolesNoCaps: roles.filter(function(r){ return !r.caps; }).length}); })()`);
  console.log('LOGIN-STATE ' + JSON.stringify(st));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const adf = await evj(`(function(){ var sel = document.getElementById('adTlsMode'); return JSON.stringify({vals: sel ? Array.prototype.map.call(sel.options, function(o){ return o.value; }) : [], errs: window.__errs || []}); })()`);
  console.log('AD-FORM ' + JSON.stringify(adf));
  app.quit();
});
