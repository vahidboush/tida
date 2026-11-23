// probe-ds-input.js — tiny check: delivery-settings text inputs in light theme.
// Are the values present in the DOM? What color do they render in?
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3399';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { partition: 'persist:probe-ds', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('t', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  console.log('level:', await ev(`(function(){ return admin.level; })()`));
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var b = document.querySelector('[data-setsec="delivery"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  const st = await evj(`(function(){
    var ids = ['dsWarnCorp','dsWarnOffText','dsWarnRetText','dsWarnCorpAblaghText'];
    var out = {};
    ids.forEach(function(id){ var el = document.getElementById(id); if (!el) { out[id] = 'MISSING'; return; } var cs = getComputedStyle(el); out[id] = { value: el.value, color: cs.color, bg: cs.backgroundColor, fontSize: cs.fontSize }; });
    out.theme = document.documentElement.getAttribute('data-theme');
    out.cache = (typeof deliverySettingsCache !== 'undefined' && deliverySettingsCache) ? { corp: deliverySettingsCache.warnCorpCustodianText, ablagh: deliverySettingsCache.warnCorpAblaghText } : null;
    return JSON.stringify(out);
  })()`);
  console.log('DS-INPUT-LIGHT:', JSON.stringify(st, null, 1));
  // Settle shot: only capture once the input value is really in the DOM.
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 900); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync('/home/hatch/workspace/kb-app/v2/driver/probe-v228-delivery-settings-light-settled.png', img.toPNG());
  console.log('shot settled light delivery settings');
  console.log('PROBE-DONE');
  app.quit();
}).catch(e => { console.log('PROBE-ERROR: ' + (e && e.stack || e)); try { app.quit(); } catch (err) {} });
setTimeout(() => { console.log('PROBE-TIMEOUT'); try { app.quit(); } catch (e) {} }, 120000);
