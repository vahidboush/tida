// probe-v229-64.js — isolate the V229-64 AD drawer failure.
// Lean: fresh server, login as supervisor, dump the personnel record for
// 0099887721 (adDn? id? office?), call openAdUpdate(u) once, report the
// drawer state + toast + a direct adCall('/api/ad/user/read') result.
// If the drawer opens here, 64's failure depends on state built by checks
// 1-63 (adDn missing / token stale). If it fails here too, it's standalone.
// Run: TIMEOUT=300 bash driver/run-one.sh probe64 probe-v229-64.js profile-probe-64
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = process.env.PROFILE || OUT + '/profile-probe-64';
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
  const st = await evj(`(function(){ return JSON.stringify({level: admin.level, token: (admin.token||'').slice(0,8), online: store.online}); })()`);
  log('loginAs ' + user + ' ok=' + ok + ' ' + JSON.stringify(st));
  return ok;
}
app.whenReady().then(async () => {
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:probe64', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 'error') log('PAGE-ERROR: ' + String(msg).slice(0, 300)); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const supOk = await loginAs('supervisor', '1234', 'sup');
  if (!supOk) { log('PROBE-64 RESULT: supervisor login FAILED'); try { app.quit(); } catch (e) {} return; }
  // The personnel record for the AD test user: does it exist, and is adDn set?
  const rec = await evj(`(function(){
    var list = (typeof users !== 'undefined' ? users : []).filter(function(x){ return (x.nationalId||'') === '0099887721'; });
    var u = list[0] || null;
    return JSON.stringify({ n: list.length, rec: u ? { id: u.id, adDn: u.adDn || '', adSam: u.adSam || '', office: u.office || '', ou: u.ou || '', unit: u.unit || '' } : null, token8: (admin.token||'').slice(0,8), online: store.online });
  })()`);
  log('personnel 0099887721: ' + JSON.stringify(rec));
  // Direct adCall read (same call openAdUpdate makes), with its outcome.
  const read = await evj(`(function(){
    return adCall('/api/ad/user/read', { dn: ${J(rec.rec ? rec.rec.adDn : '')} }).then(function(j){ return JSON.stringify({ ok: true, j: j }); }).catch(function(e){ return JSON.stringify({ ok: false, err: String(e && e.message || e) }); });
  })()`);
  log('direct adCall read: ' + JSON.stringify(read).slice(0, 400));
  // Now the real openAdUpdate path, exactly as check 64 does it.
  await ev(`(function(){ var u = users.find(function(x){ return (x.nationalId||'') === '0099887721'; }); openAdUpdate(u); return 'ok'; })()`);
  await sleep(2000);
  const st = await evj(`(function(){
    var dr = document.getElementById('adUpdateDrawer');
    var t = document.getElementById('toast');
    return JSON.stringify({ open: dr ? dr.classList.contains('open') : null, cur: (document.getElementById('adUpdCurrent')||{}).textContent || '', toast: t ? t.textContent : '' });
  })()`);
  log('after openAdUpdate: ' + JSON.stringify(st));
  log('PROBE-64 RESULT drawerOpen=' + st.open + ' toast=' + JSON.stringify(st.toast));
  try { app.quit(); } catch (e) {}
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 280000);
