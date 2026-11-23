// Focused retest: global search (#headLookup) — correct trigger.
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron smoke2-f9.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/unified-v1/smoke2';
const SHOTS = OUT + '/shots';
const HTML = process.env.HTML;
const PROFILE = process.env.PROFILE || (OUT + '/profile-f9');
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function run() {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  let cerr = 0;
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { cerr++; log('CONSOLE-ERR: ' + String(msg).slice(0, 200)); } });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; return 'ok'; })()`);
  // login supervisor
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  const lv = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
  log('LOGIN ' + JSON.stringify(lv));
  // query 1: پرینتر
  const r1 = await evj(`(function(){
    var inp = document.getElementById('headLookup');
    inp.value = 'پرینتر';
    inp.dispatchEvent(new Event('input', {bubbles: true}));
    return new Promise(res => setTimeout(() => {
      var box = document.getElementById('globalSearchResults');
      res(JSON.stringify({text: (box ? (box.innerText||'').slice(0, 300) : null), kids: box ? box.childElementCount : -1, visible: box ? (box.style.display !== 'none') : false}));
    }, 600));
  })()`);
  log('Q1 پرینتر ' + JSON.stringify(r1));
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  let img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/12b-search-printer.png', img.toPNG());
  // query 2: ticket code T-1405-0002
  const r2 = await evj(`(function(){
    var inp = document.getElementById('headLookup');
    inp.value = 'T-1405-0002';
    inp.dispatchEvent(new Event('input', {bubbles: true}));
    return new Promise(res => setTimeout(() => {
      var box = document.getElementById('globalSearchResults');
      res(JSON.stringify({text: (box ? (box.innerText||'').slice(0, 300) : null), kids: box ? box.childElementCount : -1, visible: box ? (box.style.display !== 'none') : false}));
    }, 600));
  })()`);
  log('Q2 T-1405-0002 ' + JSON.stringify(r2));
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/12c-search-ticket.png', img.toPNG());
  const pass = r1.kids > 0 && (r1.text || '').indexOf('پرینتر') >= 0 && r2.kids > 0 && (r2.text || '').indexOf('T-1405-0002') >= 0;
  log((pass ? 'PASS' : 'FAIL') + ' F9-retest global search via #headLookup | consoleErrors=' + cerr);
  fs.writeFileSync(OUT + '/smoke2-f9-results.json', JSON.stringify({ pass, q1: r1, q2: r2, consoleErrors: cerr }, null, 1));
  app.quit();
}
app.whenReady().then(run);
setTimeout(() => { try { app.quit(); } catch (e) {} }, 60000);
