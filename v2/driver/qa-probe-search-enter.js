// qa-probe-search-enter.js — focused repro for the run-2 Q-SEARCH-01 surprise:
// in run 2 the view changed home -> delivery around the Enter dispatch.
// Wraps showView to log every call with a stack trace, then types 'حسین',
// dispatches Enter, and dumps the view + box state + the showView log.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227-enter');
const SRV = process.env.SRV || '';
const LOG = OUT + '/qa-v227-enter.log';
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
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  // wrap showView
  await ev(`(function(){ window.__svLog=[]; var _sv=showView; window.showView=function(v,p){ window.__svLog.push(v+' @'+new Date().toISOString().slice(17,23)+' :: '+(new Error().stack||'').split('\\n').slice(2,5).join(' | ')); return _sv(v,p); }; return 'ok'; })()`);
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const state = async tag => {
    const s = await evj(`(function(){ var v=document.querySelector('.view.on'); var b=document.getElementById('globalSearchResults'); return JSON.stringify({view:v?v.id:'none', hash:location.hash, boxVis:!!(b&&b.style.display!=='none'), boxTxt:(b?b.innerText:'').slice(0,150), svLog:window.__svLog||[]}); })()`);
    log(tag + ' ' + JSON.stringify(s));
  };
  await state('BEFORE-TYPE');
  await ev(`(function(){ var i=document.getElementById('headLookup'); i.value='حسین'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
  await sleep(800);
  await state('AFTER-TYPE');
  await ev(`(function(){ var i=document.getElementById('headLookup'); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 'ok'; })()`);
  await sleep(800);
  await state('AFTER-ENTER');
  await sleep(2000);
  await state('AFTER-ENTER+2s');
  log('PROBE-DONE');
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  await app.quit();
}
app.whenReady().then(main);
