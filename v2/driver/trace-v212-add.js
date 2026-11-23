// Trace probe: instrument rosterVersion / rosterLocalOnly mutations around add.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v212-trace');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v212-trace.log';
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
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  log('LOGIN ' + JSON.stringify(await evj(`(function(){ return JSON.stringify({level: admin.level, unlocked: admin.unlockedFor('sup')}); })()`)));
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  // Install the trace BEFORE the add.
  await ev(`(function(){
    window.__trace = [];
    var origMark = admin.markRosterLocalOnly.bind(admin);
    admin.markRosterLocalOnly = function(id){ window.__trace.push('mark:' + id); return origMark(id); };
    var origClear = admin.clearRosterLocalOnly.bind(admin);
    admin.clearRosterLocalOnly = function(){ window.__trace.push('clear <- ' + new Error().stack.split('\\n').slice(1,4).join(' | ')); return origClear(); };
    var origLoad = admin.loadLocal.bind(admin);
    admin.loadLocal = function(){ window.__trace.push('loadLocal <- ' + new Error().stack.split('\\n').slice(1,4).join(' | ')); return origLoad(); };
    var origSave = admin.saveLocal.bind(admin);
    admin.saveLocal = function(){ window.__trace.push('saveLocal lv=' + admin.rosterVersion + ' lo=' + JSON.stringify(admin.rosterLocalOnly)); return origSave(); };
    var _lv = admin.rosterVersion;
    Object.defineProperty(admin, 'rosterVersion', { get: function(){ return _lv; }, set: function(v){ window.__trace.push('lv ' + _lv + ' -> ' + v + ' <- ' + new Error().stack.split('\\n').slice(1,3).join(' | ')); _lv = v; }, configurable: true });
    var desc = Object.getOwnPropertyDescriptor(admin, 'rosterVersion');
    window.__trace.push('desc: get=' + !!desc.get + ' set=' + !!desc.set + ' configurable=' + desc.configurable);
    admin.rosterVersion = 99;
    window.__trace.push('setter-test readback=' + admin.rosterVersion);
    admin.rosterVersion = 2; // restore the pre-test value (setter logs it; ignore)
    return 'ok';
  })()`);
  await ev(`(function(){ store.online = false; var i = document.getElementById('adminNewName'); i.value = 'راهبر ردیابی'; document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  await sleep(2500);
  const trace = await evj(`(function(){ return JSON.stringify(window.__trace || []); })()`);
  trace.forEach(t => log('TRACE ' + t));
  log('FINAL ' + JSON.stringify(await evj(`(function(){ var e = admin.roster.find(function(r){ return r.name === 'راهبر ردیابی'; }); return JSON.stringify({ lv: admin.rosterVersion, lo: admin.rosterLocalOnly, isLO: e ? admin.isRosterLocalOnly(e.id) : null, found: !!e }); })()`)));
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.loadURL(HTML);
  win.webContents.on('did-finish-load', () => { run().catch(e => { console.log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }); });
  setTimeout(() => { console.log('WATCHDOG quit'); try { app.quit(); } catch (e) {} }, 60000);
});
