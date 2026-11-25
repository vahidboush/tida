// probe-v229-64b.js — replicate checks 57->58->64 exactly (login, AD lookup,
// save the test user, openAdUpdate) and capture the failure evidence:
// the personnel record's adDn, the direct adCall read result, the drawer
// state, and the toast text after openAdUpdate (the 'خواندن از AD ناموفق'
// message names the reason adCall threw).
// Run: TIMEOUT=300 bash driver/run-one.sh probe64b probe-v229-64b.js profile-probe-64b
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = process.env.PROFILE || OUT + '/profile-probe-64b';
const SRV = 'http://127.0.0.1:3323';
const t0 = Date.now();
const log = s => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's ' + s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  log('TIMEOUT waiting for ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 60000, 'loginAs ' + user);
  log('loginAs ' + user + ' ok=' + ok);
  return ok;
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:probe64b', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 'error') log('PAGE-ERROR: ' + String(msg).slice(0, 300)); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  if (!await loginAs('supervisor', '1234', 'sup')) { log('PROBE-64B RESULT: supervisor login FAILED'); try { app.quit(); } catch (e) {} return; }
  // --- check 57+58: open the user form, lookup 0099887721, save it ---
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var nid = document.getElementById('uNid'); nid.value = '0099887721'; nid.dispatchEvent(new Event('input', {bubbles: true})); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ document.getElementById('uAdLookupBtn').click(); return 'ok'; })()`);
  const lkFilled = await waitFor(async () => {
    const f = await evj(`(function(){ return JSON.stringify({ first: document.getElementById('uFirstName').value, last: document.getElementById('uLastName').value }); })()`);
    return f.first === 'تست' && f.last === 'ای‌دی';
  }, 20000, 'lookup fills the test AD user');
  const lkVals = await evj(`(function(){ return JSON.stringify({ unit: document.getElementById('uUnit').value, office: document.getElementById('uOffice').value, ou: document.getElementById('uOu').value, phone: document.getElementById('uInternalPhone').value, dn: document.getElementById('uAdDn').value, sam: document.getElementById('uAdSam').value }); })()`);
  log('lookup filled=' + lkFilled + ' ' + JSON.stringify(lkVals));
  await ev(`(function(){ var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : ''; document.getElementById('userSaveBtn').click(); return 'ok'; })()`);
  const lkSaved = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify({ id: x ? x.id : '', adDn: x ? (x.adDn||'') : '' }); })()`);
    return !!u.id;
  }, 15000, 'lookup-filled user saved');
  const rec = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887721'; }); return JSON.stringify(x ? { id: x.id, adDn: x.adDn || '', adSam: x.adSam || '', office: x.office || '' } : null); })()`);
  log('saved=' + lkSaved + ' record: ' + JSON.stringify(rec));
  await ev(`(function(){ var d = document.getElementById('adminDlg'); if (d && d.open) { var b = document.getElementById('v218Later'); if (b) b.click(); } return 'ok'; })()`);
  await sleep(1000);
  // --- check 64 (x3, like the driver): openAdUpdate, report drawer + toast ---
  for (let attempt = 1; attempt <= 3; attempt++) {
    await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
    const st = await evj(`(function(){
      var dr = document.getElementById('adUpdateDrawer');
      var t = document.getElementById('toast');
      return JSON.stringify({ open: dr ? dr.classList.contains('open') : null, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '', toast: t ? t.textContent : '', cache: !!adInfoCache[(users.find(function(x){ return (x.nationalId||'') === '0099887721'; })||{}).id] });
    })()`);
    log('openAdUpdate attempt ' + attempt + ': ' + JSON.stringify(st));
    if (st.open) break;
    await sleep(1000);
  }
  // Direct read with the record's DN (same call openAdUpdate makes).
  const read = await evj(`(function(){
    var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; });
    return adCall('/api/ad/user/read', { dn: u ? (u.adDn||'') : '' }).then(function(j){ return JSON.stringify({ ok: true, j: j }); }).catch(function(e){ return JSON.stringify({ ok: false, err: String(e && e.message || e) }); });
  })()`);
  log('direct adCall read: ' + JSON.stringify(read).slice(0, 400));
  log('PROBE-64B DONE');
  try { app.quit(); } catch (e) {}
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 280000);
