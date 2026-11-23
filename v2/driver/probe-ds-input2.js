// probe-ds-input2.js — decisive: set ASCII value + red color on dsWarnCorp,
// screenshot clipped to that input, in light theme.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3399';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { partition: 'persist:probe-ds2', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('t', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var b = document.querySelector('[data-setsec="delivery"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(1500);
  const r = await evj(`(function(){ var el = document.getElementById('dsWarnCorp'); var rc = el.getBoundingClientRect(); el.value = 'TEST-123-ABC'; el.style.color = 'red'; el.style.fontSize = '20px'; el.focus(); el.select(); return JSON.stringify({ rect: { x: rc.x, y: rc.y, w: rc.width, h: rc.height }, value: el.value, scrollW: el.scrollWidth }); })()`);
  console.log('INPUT-RECT:', JSON.stringify(r));
  await sleep(1200);
  const img = await win.webContents.capturePage({ x: Math.floor(r.rect.x) - 5, y: Math.floor(r.rect.y) - 5, width: Math.floor(r.rect.w) + 10, height: Math.floor(r.rect.h) + 10 });
  fs.writeFileSync('/home/hatch/workspace/kb-app/v2/driver/probe-ds-input-clip.png', img.toPNG());
  console.log('shot clip');
  console.log('PROBE-DONE');
  app.quit();
}).catch(e => { console.log('PROBE-ERROR: ' + (e && e.stack || e)); try { app.quit(); } catch (err) {} });
setTimeout(() => { console.log('PROBE-TIMEOUT'); try { app.quit(); } catch (e) {} }, 120000);
