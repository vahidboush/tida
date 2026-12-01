// probe-v230-33.js — replicate V230-33 exactly (شرکتی user -> ablagh with
// type changed to رسمی -> confirm=true -> saveAblagh) and dump the user
// record (local + server) at each step, to find where the type change
// (et-sherkati -> et-rasmi) gets lost.
// Run: TIMEOUT=300 bash driver/run-one.sh probe23033 probe-v230-33.js profile-probe-23033
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = process.env.PROFILE || OUT + '/profile-probe-23033';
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
function api(path, token) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers: token ? { 'X-KB-Token': token } : {} }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */ res.on('data', c => chunks.push(c));
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch (e) { resolve({ status: res.statusCode, body: null }); } });
    });
    req.on('error', e => resolve({ status: 0, body: null }));
    req.end();
  });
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
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:probe23033', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 'error') log('PAGE-ERROR: ' + String(msg).slice(0, 200)); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ localStorage.setItem('kb-theme-v3','dark'); window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  if (!await loginAs('supervisor', '1234', 'sup')) { log('PROBE-23033 RESULT: supervisor login FAILED'); try { app.quit(); } catch (e) {} return; }
  const tok = await evj(`(function(){ return JSON.stringify({ t: admin.token || '' }); })()`);
  const token = tok.t;
  // Create a شرکتی user via the UI (same as the v230 section's uCorp setup:
  // create user 0099887701 with employmentType et-sherkati).
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887701';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'شرکتی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = 'et-sherkati';
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const created = await waitFor(async () => {
    const u = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887701'; }); return JSON.stringify({ id: x ? x.id : '', emp: x ? (x.employmentType||'') : '' }); })()`);
    return !!u.id;
  }, 15000, 'corp user created');
  const u0 = await evj(`(function(){ var x = users.find(function(y){ return (y.nationalId||'') === '0099887701'; }); return JSON.stringify(x ? { id: x.id, emp: x.employmentType || '', ver: (store._recSnap && store._recSnap['users:'+x.id]) ? store._recSnap['users:'+x.id].v : null, storeVer: store.version } : null); })()`);
  log('created=' + created + ' local user: ' + JSON.stringify(u0));
  await ev(`(function(){ var d = document.getElementById('adminDlg'); if (d && d.open) { var b = document.getElementById('v218Later'); if (b) b.click(); } return 'ok'; })()`);
  await sleep(1000);
  // Open the ablagh for this user, change the type to رسمی, confirm, save.
  const uid = u0.id;
  await ev(`(function(){ openAblaghForUser(${J(uid)}); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var s = document.getElementById('abEmploymentType'); s.value = 'et-rasmi'; s.dispatchEvent(new Event('change', {bubbles:true})); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){
    document.getElementById('abNumber').value = '230-PREV-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    return 'ok'; })()`);
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  // Snapshot the local user + version right BEFORE saveAblagh.
  const pre = await evj(`(function(){ var x = users.find(function(y){ return y.id === ${J(uid)}; }); return JSON.stringify({ emp: x ? (x.employmentType||'') : '', storeVer: store.version, snap: (store._recSnap && store._recSnap['users:'+${J(uid)}]) ? store._recSnap['users:'+${J(uid)}] : null }); })()`);
  log('BEFORE saveAblagh local: ' + JSON.stringify(pre));
  await ev(`(async function(){ await saveAblagh(); return 'ok'; })()`);
  const saved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ثبت شد') >= 0;
  }, 15000, 'ablagh saved toast');
  log('ablagh saved toast: ' + saved);
  // Poll the local user type for 15s (like the check), sampling the version.
  for (let i = 0; i < 6; i++) {
    await sleep(2500);
    const cur = await evj(`(function(){ var x = users.find(function(y){ return y.id === ${J(uid)}; }); var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(z){ return z.number === '230-PREV-1'; }); return JSON.stringify({ emp: x ? (x.employmentType||'') : '', ablaghFound: !!a, storeVer: store.version, snap: (store._recSnap && store._recSnap['users:'+${J(uid)}]) ? store._recSnap['users:'+${J(uid)}] : null }); })()`);
    log('t+' + ((i + 1) * 2.5) + 's local: ' + JSON.stringify(cur));
    if (cur.emp === 'et-rasmi') break;
  }
  // Server truth: fetch all records and find this user.
  const recs = await api('/api/records?since=0', token);
  let srvUser = null, srvVer = null;
  if (recs.body && recs.body.records) {
    srvVer = recs.body.version;
    const r = recs.body.records.find(function(x){ return x.collection === 'users' && x.id === uid; });
    if (r) { let d = r.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) {} } srvUser = { ver: r.version, emp: d ? (d.employmentType || '') : '', deleted: !!r.deleted }; }
  }
  log('SERVER user: ' + JSON.stringify(srvUser) + ' serverVersion=' + srvVer);
  log('PROBE-23033 DONE');
  try { app.quit(); } catch (e) {}
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 280000);
