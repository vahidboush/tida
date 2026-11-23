// qa-probe-mizito.js — do board/list/gantt actually render different task views?
const { app, BrowserWindow } = require('electron');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-qa-v227');
const SRV = process.env.SRV || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; store.setServerUrl(${JSON.stringify(SRV)}); return store.init(); })()`);
  await sleep(800);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1000);
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(1200);
  const sig = async () => await evj(`(function(){
    var v = document.getElementById('view-mizito');
    var txt = v.innerText;
    return JSON.stringify({
      mode: (typeof mzViewMode !== 'undefined' ? mzViewMode : 'n/a'),
      boardChip: document.getElementById('mzViewBoard').classList.contains('on'),
      listChip: document.getElementById('mzViewList').classList.contains('on'),
      ganttChip: document.getElementById('mzViewGantt').classList.contains('on'),
      hasGanttEls: !!v.querySelector('.gantt, [class*="gantt"]'),
      hasBoardCols: v.querySelectorAll('.mz-col, [class*="mz-col"]').length,
      hasTaskRows: v.querySelectorAll('.mz-task, [class*="task-row"], .task-card').length,
      len: txt.length,
      sample: txt.slice(txt.indexOf('وظیفه'), txt.indexOf('وظیفه')+120).replace(/\\n/g,' | ')
    });
  })()`);
  console.log('BOARD:', JSON.stringify(await sig()));
  await ev(`(function(){ document.getElementById('mzViewList').click(); return 'ok'; })()`);
  await sleep(800);
  console.log('LIST:', JSON.stringify(await sig()));
  await ev(`(function(){ document.getElementById('mzViewGantt').click(); return 'ok'; })()`);
  await sleep(800);
  console.log('GANTT:', JSON.stringify(await sig()));
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
