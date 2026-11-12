// debug driver 2: instrument R11 typing (sample inp.value + select mutations)
// and MZ5 archive timing (sample p.status after the click).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-debug-mz2');
const LOG = OUT + '/debug-mz2-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  await loginAs('supervisor', '1234', 'sup');

  // --- R11 typing, instrumented ---
  const r11 = await evj(`(function(){
    closeDrawers();
    showView('users');
    document.getElementById('userAddBtn').click();
    var sel = document.getElementById('uOu');
    var wrap = sel.closest('.person-picker-wrap');
    var inp = wrap.querySelector('.person-picker-input');
    var list = wrap.querySelector('.person-picker-list');
    window.__mzMut = [];
    new MutationObserver(function(m){ window.__mzMut.push({t: Date.now(), n: m.length, htmlLen: sel.innerHTML.length}); }).observe(sel, { childList: true, subtree: true });
    window.__mzSamples = [];
    function sample(tag){ window.__mzSamples.push({tag: tag, t: Date.now(), val: inp.value, active: document.activeElement === inp, opts: sel.options.length, listItems: list.querySelectorAll('.pp-item').length}); }
    sample('before-focus');
    inp.focus(); inp.click();
    sample('after-focus-click');
    inp.value = 'منطقه';
    sample('after-set');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    sample('after-input-ev');
    return new Promise(function(res){
      var i = 0;
      var iv = setInterval(function(){
        sample('t+' + (i * 50) + 'ms');
        i++;
        if (i > 8) { clearInterval(iv); res(JSON.stringify({samples: window.__mzSamples, muts: window.__mzMut})); }
      }, 50);
    });
  })()`);
  log('R11-SAMPLES: ' + JSON.stringify(r11));

  // --- MZ5 archive timing, exact MZ2->MZ5 sequence (shortened: direct create) ---
  const mz5 = await evj(`(function(){
    showView('mizito');
    var p = normalizeProject({ id: 'PJT-DBG', code: 'PJT-1405-900', name: 'پروژه دیباگ', desc: '', memberIds: [], units: [], status: 'active', createdBy: 'test', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });
    projects.push(p);
    var t = normalizeTask({ id: 'TSK-DBG', code: 'TSK-1405-900', projectId: 'PJT-DBG', title: 'وظیفه دیباگ', desc: '', assigneeId: '', due: '', priority: 'medium', labels: [], checklist: [], status: 'todo', createdBy: 'test', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [] });
    tasks.push(t);
    renderMizito();
    var btn = document.querySelector('[data-mzparch="PJT-DBG"][data-arch="1"]');
    if (!btn) return JSON.stringify({btn: false});
    var samples = [];
    function s(tag){ samples.push({tag: tag, t: Date.now(), status: p.status, cards: document.querySelectorAll('#mzBoard .mz-card').length, dlgOpen: document.getElementById('adminDlg') ? document.getElementById('adminDlg').open : 'nodlg'}); }
    s('before-click');
    btn.click();
    s('after-click-sync');
    return new Promise(function(res){
      var i = 0;
      var iv = setInterval(function(){ s('t+' + (i * 100) + 'ms'); i++; if (i > 12) { clearInterval(iv); res(JSON.stringify({samples: samples})); } }, 100);
    });
  })()`);
  log('MZ5-TIMING: ' + JSON.stringify(mz5));
  await app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { fs.appendFileSync(LOG, 'CONSOLE[' + level + '] ' + msg + '\n'); if (level >= 2) log('CONSOLE-ERROR ' + msg); });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); app.quit(); }, 120000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  await app.quit();
});
