// theme-probe.js — diagnose why dark screenshots came out light.
// Sets dark via the appearance API, logs data-theme + computed body bg at
// several moments, screenshots, then does the same for light.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver/clean-audit-v228';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2-clean.html';
const PROFILE = OUT + '/profile-themeprobe';
const SRV = 'http://127.0.0.1:3329';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function state(tag) {
  const s = await evj(`(function(){ var cs = getComputedStyle(document.body); return JSON.stringify({ tag: ${J(tag)}, dataTheme: document.documentElement.getAttribute('data-theme'), bodyBg: cs.backgroundColor, bodyColor: cs.color, kbTheme: localStorage.getItem('kb-theme-v3'), appearance: localStorage.getItem('kb-appearance-v1'), storeTheme: (typeof store !== 'undefined' ? store.getTheme() : 'n/a') }); })()`);
  console.log(JSON.stringify(s));
  return s;
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  console.log('shot ' + name);
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { partition: 'persist:themeprobe', nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(1500);
  await state('after-load');
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(1000);
  await state('after-set-dark');
  await shot('themeprobe-dark.png');
  await state('after-shot-dark');
  await sleep(2000);
  await state('after-2s-dark');
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await sleep(1000);
  await state('after-set-light');
  await shot('themeprobe-light.png');
  await state('after-shot-light');
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('probe uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 120000);
