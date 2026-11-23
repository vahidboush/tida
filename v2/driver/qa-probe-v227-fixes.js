// qa-probe-v227-fixes.js — verify the five v2.27 fixes on the rebuilt HTML.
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
  // 1. Q-TICKETS-01: chat rows must shrink when the status filter is set.
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const chatRows = () => ev(`(function(){ return document.querySelectorAll('#ticketChatList .msg.tk-row').length; })()`);
  const base = await chatRows();
  await ev(`(function(){ var s=document.getElementById('ticketStatusSel'); s.value='new'; s.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })()`);
  await sleep(800);
  const filtered = await chatRows();
  console.log('Q-TICKETS-01 chat rows: base=' + base + ' status=new => ' + filtered + ' (expect < base)');
  await ev(`(function(){ var s=document.getElementById('ticketStatusSel'); s.value=''; s.dispatchEvent(new Event('change',{bubbles:true})); return 'ok'; })()`);
  await sleep(600);
  // 2. Q-SEARCH-03: click a server result -> navigates to userdetail.
  await ev(`(function(){ showView('home'); var i=document.getElementById('headLookup'); i.value='حسین'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
  await sleep(2500);
  const v2go = await evj(`(function(){ var b=document.querySelector('#globalSearchResults .gs-row[data-v2go]'); return JSON.stringify(b? {go:b.dataset.v2go, id:b.dataset.v2id} : null); })()`);
  console.log('Q-SEARCH-03 first server row: ' + JSON.stringify(v2go) + ' (expect go=user, not undefined)');
  await ev(`(function(){ var b=document.querySelector('#globalSearchResults .gs-row[data-v2go]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(900);
  const viewAfter = await ev(`(function(){ var v=document.querySelector('.view.on'); return v? v.id : 'none'; })()`);
  console.log('Q-SEARCH-03 view after click: ' + viewAfter + ' (expect view-userdetail)');
  // 3. Q-SEARCH-02: Enter jump hides the dropdown box.
  await ev(`(function(){ showView('home'); var i=document.getElementById('headLookup'); i.value='حسین'; i.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
  await sleep(2000);
  await ev(`(function(){ var i=document.getElementById('headLookup'); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); return 'ok'; })()`);
  await sleep(900);
  const boxVis = await ev(`(function(){ var b=document.getElementById('globalSearchResults'); return b? (b.style.display!=='none' && b.offsetParent!==null) : false; })()`);
  const viewAfterEnter = await ev(`(function(){ var v=document.querySelector('.view.on'); return v? v.id : 'none'; })()`);
  console.log('Q-SEARCH-02 after Enter: boxVisible=' + boxVis + ' view=' + viewAfterEnter + ' (expect boxVisible=false, view=view-delivery)');
  // 4. Q-UI-01: user-detail equip tab label.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ var r=document.querySelector('#view-users tbody tr'); if(r){ var b=r.querySelector('[onclick*="openUserDetail"], .eye, button'); } return 'ok'; })()`);
  const tabLabel = await ev(`(function(){ openUserDetail((users||[])[0].id); return 'ok'; })()`);
  await sleep(900);
  const label = await ev(`(function(){ var b=document.querySelector('#udTabs [data-tab="equip"]'); return b? b.textContent.trim() : 'no-tab'; })()`);
  console.log('Q-UI-01 equip tab label: ' + JSON.stringify(label) + ' (expect «تجهیزات تحویل‌شده»)');
  // 5. Q-SETTINGS-01: direct showSettingsSection now renders the boxes.
  await ev(`(function(){ showView('settings'); showSettingsSection('ai'); return 'ok'; })()`);
  await sleep(1500);
  const aiLen = await ev(`(function(){ var b=document.getElementById('aiSettingsBox'); return b? b.innerHTML.length : -1; })()`);
  await ev(`(function(){ showSettingsSection('appearance'); return 'ok'; })()`);
  await sleep(700);
  const apLen = await ev(`(function(){ var b=document.getElementById('appearanceSettingsBox'); return b? b.innerHTML.length : -1; })()`);
  console.log('Q-SETTINGS-01 DIRECT ai boxLen=' + aiLen + ' appearance boxLen=' + apLen + ' (expect both > 0)');
  app.quit();
}).catch(e => { console.error('ERR', e); app.quit(); });
