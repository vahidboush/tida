// Diagnostic: dump the operator login dialog fields and row data-attrs.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'http://127.0.0.1:3323/';
const PROFILE = OUT + '/profile-diag3';
fs.mkdirSync(PROFILE, { recursive: true });
const LOG = OUT + '/diag3-console.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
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
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'op'); return 'ok'; })()`);
  await sleep(800);
  const dlg = await evj(`(function(){
    var d = document.getElementById('adminDlg') || document.body;
    var fields = [];
    d.querySelectorAll('input,select,button').forEach(function(el){ fields.push(el.tagName + '#' + (el.id||'') + (el.name ? (' name=' + el.name) : '') + (el.tagName==='SELECT' ? (' opts=' + el.options.length + ' first=' + (el.options[0] ? el.options[0].value : '')) : '')); });
    return JSON.stringify({dlgText: (d.textContent||'').slice(0, 300), fields: fields});
  })()`);
  log('OP-DLG ' + JSON.stringify(dlg));
  // login as sup to inspect row attrs
  await ev(`(function(){ var c = document.getElementById('adminCancel'); if (c) c.click(); admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(u){ u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); } return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const srv = await evj(`(function(){ var tr = document.querySelector('#serverList tbody tr'); return JSON.stringify({rowAttrs: tr ? tr.outerHTML.slice(0, 200) : 'none', btn: tr ? (tr.querySelector('button[data-sact]')||{}).outerHTML : 'none'}); })()`);
  log('SRV-ROW ' + JSON.stringify(srv));
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  const ne = await evj(`(function(){ var tr = document.querySelector('#netEqList tbody tr'); return JSON.stringify({rowAttrs: tr ? tr.outerHTML.slice(0, 200) : 'none', btn: tr ? (tr.querySelector('button[data-neact]')||{}).outerHTML : 'none'}); })()`);
  log('NE-ROW ' + JSON.stringify(ne));
  await app.quit();
});
