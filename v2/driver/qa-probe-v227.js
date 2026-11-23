// qa-probe-v227.js — DOM map probe for the v2.27 comprehensive audit.
// Logs in as supervisor, visits every sidebar view + settings section and
// dumps the visible filter controls (selects/inputs), buttons, tables,
// dialogs and overflow flags into qa-v227-probe.json (durable, driver/).
// Env: SRV, HTML, OUT, PROFILE (run-one.sh sets them).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const SRV = process.env.SRV || '';
const LOG = OUT + '/qa-v227-probe.log';
const JSON_OUT = OUT + '/qa-v227-probe.json';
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
const VIEWS = ['home','delivery','agents','users','mizito','tickets','messenger','servers','netequip','mytasks','ai','trash','diag','faq','les','quiz','book','history','supervisorLog','settings'];
const SETSECS = ['','ad','admins','agents','ai','appearance','backup','config','conn','debug','delivery','security','server','tickets','users'];
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
const PROBE_JS = `(function(){
  function vis(el){ if(!el) return false; var r=el.getBoundingClientRect(); var cs=getComputedStyle(el); return r.width>0 && r.height>0 && cs.display!=='none' && cs.visibility!=='hidden'; }
  function scope(){ var v=document.querySelector('.view.active')||document.querySelector('main')||document.body; return v; }
  var v=scope();
  var sels=[...v.querySelectorAll('select')].filter(vis).map(s=>({id:s.id||'',cls:(s.className||'').toString().slice(0,40),opts:[...s.options].map(o=>o.value||o.text).slice(0,12),val:s.value}));
  var inputs=[...v.querySelectorAll('input')].filter(vis).map(i=>({id:i.id||'',type:i.type||'',ph:(i.placeholder||'').slice(0,40),val:(i.value||'').slice(0,30)}));
  var btns=[...v.querySelectorAll('button')].filter(vis).map(b=>({id:b.id||'',txt:(b.textContent||'').trim().slice(0,30)})).slice(0,40);
  var tables=[...v.querySelectorAll('table')].filter(vis).map(t=>({rows:t.querySelectorAll('tbody tr').length,cols:(t.querySelectorAll('thead th')||[]).length}));
  var dlgs=[...document.querySelectorAll('dialog')].filter(d=>d.open).map(d=>d.id);
  var cards=[...v.querySelectorAll('.card,.box,.mgr-card,.set-card,.kpi')].filter(vis).length;
  return JSON.stringify({view:(document.querySelector('.view.active')||{}).id||'',title:(document.querySelector('.view.active h1,.view.active h2')||{}).textContent||'',sels:sels,inputs:inputs,btns:btns,tables:tables,dlgs:dlgs,cards:cards,scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,bodyTxt:(v.innerText||'').length});
})()`;
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  log('online=' + await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`));
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login sup level=' + sup.level);
  const out = { views: {}, settings: {}, nav: {} };
  out.nav = await evj(`(function(){ return JSON.stringify([...document.querySelectorAll('.sidebar-menu [data-view]')].map(b=>({view:b.dataset.view,vis:getComputedStyle(b).display!=='none'&&b.offsetParent!==null,txt:(b.textContent||'').trim().slice(0,25)}))); })()`);
  log('NAV ' + JSON.stringify(out.nav));
  for (const v of VIEWS) {
    try {
      await ev(`(function(){ showView('${v}'); return 'ok'; })()`);
      await sleep(900);
      out.views[v] = await evj(PROBE_JS);
      log('VIEW ' + v + ' :: ' + JSON.stringify(out.views[v]).slice(0, 900));
    } catch (e) { log('VIEW-ERR ' + v + ' ' + (e && e.message)); out.views[v] = { error: String(e && e.message) }; }
  }
  // settings sections
  await ev(`(function(){ showView('settings'); return 'ok'; })()`);
  await sleep(800);
  for (const s of SETSECS) {
    try {
      await ev(`(function(){ showSettingsSection('${s}'); return 'ok'; })()`);
      await sleep(700);
      out.settings[s || '(all)'] = await evj(PROBE_JS);
      log('SETSEC ' + (s || '(all)') + ' :: ' + JSON.stringify(out.settings[s || '(all)']).slice(0, 900));
    } catch (e) { log('SETSEC-ERR ' + s + ' ' + (e && e.message)); }
  }
  // search box
  try {
    await ev(`(function(){ var i=document.getElementById('headLookup'); if(i){ i.value='2101'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); } return 'ok'; })()`);
    await sleep(900);
    out.search = await evj(`(function(){ var b=document.getElementById('globalSearchResults'); return JSON.stringify({vis:!!(b&&b.style.display!=='none'),txt:(b?b.innerText:'').slice(0,300)}); })()`);
    log('SEARCH ' + JSON.stringify(out.search));
  } catch (e) { log('SEARCH-ERR ' + (e && e.message)); }
  fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
  log('PROBE-DONE');
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: probe hung — quitting'); try { fs.writeFileSync(JSON_OUT, '{}'); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  await app.quit();
}
app.whenReady().then(main);
