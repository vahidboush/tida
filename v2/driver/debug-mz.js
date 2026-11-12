// debug driver: reproduce R11 typing, MZ5 archive, MZ6 pencil click.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron debug-mz.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-debug-mz');
const LOG = OUT + '/debug-mz-console.log';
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
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan}); })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('login: ' + JSON.stringify(sup));

  // --- 1. R11 typing repro ---
  const r11 = await evj(`(function(){
    closeDrawers();
    showView('users');
    document.getElementById('userAddBtn').click();
    function probe(id) {
      var sel = document.getElementById(id);
      var wrap = sel.closest('.person-picker-wrap');
      var inp = wrap.querySelector('.person-picker-input');
      var list = wrap.querySelector('.person-picker-list');
      inp.focus(); inp.click();
      return { id: id, items: Array.prototype.map.call(list.querySelectorAll('.pp-item'), function(b){ return b.textContent; }) };
    }
    var out = { ou: probe('uOu'), off: probe('uOffice'), unit: probe('uUnit') };
    var selOu = document.getElementById('uOu');
    var wrapOu = selOu.closest('.person-picker-wrap');
    var inpOu = wrapOu.querySelector('.person-picker-input');
    var listOu = wrapOu.querySelector('.person-picker-list');
    inpOu.focus(); inpOu.value = 'منطقه';
    inpOu.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(function(res){ setTimeout(function(){
      out.typed = Array.prototype.map.call(listOu.querySelectorAll('.pp-item'), function(b){ return b.textContent; });
      out.inpValue = inpOu.value;
      out.normQ = norm('منطقه');
      out.listOpen = listOu.classList.contains('open');
      out.listHTML = listOu.innerHTML.slice(0, 300);
      closeDrawers();
      res(JSON.stringify(out));
    }, 350); });
  })()`);
  log('R11-REPRO: ' + JSON.stringify(r11));

  // --- 2. MZ5 archive: direct call first, then via button ---
  const mz5a = await evj(`(function(){
    showView('mizito');
    var p = projects[0];
    var before = p.status;
    try { mzArchiveProject(p, true); } catch (e) { return JSON.stringify({err: String(e && e.stack || e)}); }
    return JSON.stringify({before: before, after: p.status, level: admin.level, canEdit: canEditProject(p)});
  })()`);
  log('MZ5-DIRECT: ' + JSON.stringify(mz5a));
  const mz5b = await evj(`(function(){
    var p = projects.find(function(x){ return x.status === 'archived'; }) || projects[0];
    if (p.status === 'archived') { mzArchiveProject(p, false); }
    var btn = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="1"]');
    if (!btn) return JSON.stringify({btn: false});
    btn.click();
    return new Promise(function(res){ setTimeout(function(){
      res(JSON.stringify({afterClick: p.status, boardCards: document.querySelectorAll('#mzBoard .mz-card').length}));
    }, 500); });
  })()`);
  log('MZ5-BUTTON: ' + JSON.stringify(mz5b));

  // --- 3. MZ6 pencil click with error capture ---
  const mz6 = await evj(`(function(){
    return new Promise(function(res){ setTimeout(function(){
      try {
        var dlgBefore = document.getElementById('adminDlg') ? document.getElementById('adminDlg').open : 'nodlg';
        document.getElementById('mzLabelPencil').click();
        setTimeout(function(){
          var ta = document.getElementById('mzLabelText');
          res(JSON.stringify({dlgBefore: dlgBefore, ta: !!ta, dlgOpen: document.getElementById('adminDlg') ? document.getElementById('adminDlg').open : 'nodlg'}));
        }, 400);
      } catch (e) { res(JSON.stringify({err: String(e && e.stack || e)})); }
    }, 200); });
  })()`);
  log('MZ6-PENCIL: ' + JSON.stringify(mz6));
  // also try the label save path
  const mz6b = await evj(`(function(){
    return new Promise(function(res){ setTimeout(function(){
      try {
        var ta = document.getElementById('mzLabelText');
        if (!ta) return res(JSON.stringify({ta: false}));
        ta.value = ta.value + '\nتست‌برچسب';
        document.getElementById('mzLabelSave').click();
        setTimeout(function(){ res(JSON.stringify({has: loadTaskLabels().indexOf('تست‌برچسب') >= 0, labels: loadTaskLabels()})); }, 400);
      } catch (e) { res(JSON.stringify({err: String(e && e.stack || e)})); }
    }, 200); });
  })()`);
  log('MZ6-SAVE: ' + JSON.stringify(mz6b));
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
