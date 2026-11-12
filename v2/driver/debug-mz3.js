// debug driver 3: (a) trap value-setter on the OU picker input to catch who
// resets it; (b) exact MZ2->MZ5 sequence with p.status sampled every 100ms.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-debug-mz3');
const LOG = OUT + '/debug-mz3-console.log';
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

  // --- (a) value-setter trap on the OU picker input ---
  const trap = await evj(`(function(){
    closeDrawers();
    showView('users');
    document.getElementById('userAddBtn').click();
    var sel = document.getElementById('uOu');
    var wrap = sel.closest('.person-picker-wrap');
    var inp = wrap.querySelector('.person-picker-input');
    var list = wrap.querySelector('.person-picker-list');
    window.__mzSets = [];
    var desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(inp, 'value', {
      get: function() { return desc.get.call(this); },
      set: function(v) { window.__mzSets.push({v: v, at: Date.now(), stack: (new Error().stack || '').split('\\n').slice(1, 4).join(' | ')}); desc.set.call(this, v); },
      configurable: true
    });
    function probe(id) {
      var s2 = document.getElementById(id);
      var w2 = s2.closest('.person-picker-wrap');
      var i2 = w2.querySelector('.person-picker-input');
      i2.focus(); i2.click();
    }
    probe('uOu'); probe('uOffice'); probe('uUnit');
    inp.focus(); inp.value = 'منطقه';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(function(res){ setTimeout(function(){
      res(JSON.stringify({sets: window.__mzSets, finalVal: inp.value, items: Array.prototype.map.call(list.querySelectorAll('.pp-item'), function(b){ return b.textContent; })}));
    }, 400); });
  })()`);
  log('TRAP: ' + JSON.stringify(trap));

  // --- (b) exact MZ2->MZ5 sequence, sampling p.status ---
  const mz = await evj(`(function(){
    showView('mizito');
    document.getElementById('mzProjectAddBtn').click();
    return new Promise(function(res){ setTimeout(function(){
      document.getElementById('pName').value = 'پروژه تست میزیتو';
      var m = document.querySelector('#pMembers input[value="U-P002"]'); if (m) m.checked = true;
      var u = document.querySelector('#pUnits input[value="فناوری اطلاعات و ارتباطات"]'); if (u) u.checked = true;
      document.getElementById('projectSaveBtn').click();
      setTimeout(function(){
        var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
        var samples = [];
        function s(tag){ samples.push({tag: tag, t: Date.now(), status: p.status, sameObj: projects.find(function(x){ return x.id === p.id; }) === p, cards: document.querySelectorAll('#mzBoard .mz-card').length}); }
        var btn = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="1"]');
        if (!btn) return res(JSON.stringify({btn: false, samples: samples}));
        s('before-click');
        btn.click();
        s('after-click-sync');
        var i = 0;
        var iv = setInterval(function(){ s('t+' + (i * 100) + 'ms'); i++; if (i > 10) { clearInterval(iv); res(JSON.stringify({samples: samples, code: p.code})); } }, 100);
      }, 900);
    }, 400); });
  })()`);
  log('MZ5-EXACT: ' + JSON.stringify(mz));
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
