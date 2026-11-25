// probe-v228-ablagh.js — reproduce V228-41 (ablagh save) + V228-56 (roster pull)
// in isolation, with window.onerror stack capture. Not part of the battery.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OUT = process.env.OUT || path.join(__dirname, '..', 'driver');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v228probe');
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = process.env.HTML || ('file://' + path.join(__dirname, '..', 'work', 'built-v2.html'));
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { const r = await ev(expr); try { return JSON.parse(r); } catch (e) { return { parseErr: String(r).slice(0, 300) }; } }
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { try { if (await fn()) return true; } catch (e) {} await sleep(250); }
  console.log('TIMEOUT ' + label); return false;
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) console.log('CONSOLE[' + level + '] ' + String(msg).slice(0, 200)); });
  await win.loadURL(HTML);
  await sleep(2500);
  // نصب ضبط خطا با stack — پیش از لاگین تا خطاهای پول/رندر هم گرفته شوند
  await ev(`(function(){ window.__errs=[]; window.addEventListener('error', function(e){ window.__errs.push((e.error&&e.error.stack)||e.message||'err'); }); return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('probe', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const loginOk = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, tok: !!admin.token}); })()`);
    return st.level === 'sup' && st.tok === true;
  }, 60000, 'sup login');
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  console.log('PROBE loginOk=' + loginOk + ' tokLen=' + tok.length);
  // ساخت کاربر شرکتی از UI (عین createUserViaUI در check-v228.js)
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){
    document.getElementById('uNid').value = '0099887704';
    document.getElementById('uFirstName').value = 'تست';
    document.getElementById('uLastName').value = 'شرکتی';
    document.getElementById('uUnit').value = 'منطقه ۱';
    var ps = document.getElementById('uPost'); ps.value = ps.options[1] ? ps.options[1].value : '';
    document.getElementById('uEmploymentType').value = 'et-sherkati';
    document.getElementById('userSaveBtn').click();
    return 'ok'; })()`);
  const promptShown = await waitFor(async () => {
    const d = await ev(`(function(){ var dlg = document.getElementById('adminDlg'); return (dlg && dlg.open && !!document.getElementById('v218AblaghNow')) ? 'yes' : 'no'; })()`);
    return d === 'yes';
  }, 10000, 'ablagh prompt');
  console.log('PROBE promptShown=' + promptShown);
  await ev(`(function(){ document.getElementById('v218AblaghNow').click(); return 'ok'; })()`);
  const abOpen = await waitFor(async () => {
    const st = await evj(`(function(){ var dr = document.getElementById('ablaghDrawer'); return JSON.stringify({ open: dr ? dr.classList.contains('open') : false, nid: (document.getElementById('abNid')||{}).value || '' }); })()`);
    return st.open === true && st.nid === '0099887704';
  }, 10000, 'ablagh drawer');
  console.log('PROBE abOpen=' + abOpen);
  await ev(`(function(){
    document.getElementById('abNumber').value = 'PROBE-1';
    document.getElementById('abDate').value = '1405/08/25';
    var p = document.getElementById('abPost'); if (p && posts.length) p.value = posts[0].id;
    return 'ok'; })()`);
  await ev(`(function(){ window.confirm = () => true; return 'ok'; })()`);
  await ev(`(function(){ var t = document.getElementById('toast'); if (t) t.textContent = ''; return 'ok'; })()`);
  const verBefore = await ev(`(function(){ return String(store.version); })()`);
  const saveRet = await ev(`(async function(){ try { await saveAblagh(); return 'saveOk'; } catch(e) { return 'saveThrow:' + (e && e.stack || e); } })()`);
  console.log('PROBE saveRet=' + String(saveRet).slice(0, 400));
  const abSaved = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ثبت شد') >= 0;
  }, 15000, 'ablagh saved toast');
  const abFound = await evj(`(function(){ var a = (typeof ablaghs !== 'undefined' ? ablaghs : []).find(function(x){ return x.number === 'PROBE-1'; }); return JSON.stringify({ found: !!a, n: (typeof ablaghs !== 'undefined' ? ablaghs.length : -1) }); })()`);
  console.log('PROBE abSaved=' + abSaved + ' abFound=' + JSON.stringify(abFound));
  // قاطع: فید دلتای سرور را مستقیم با since= نسخه پیش از ذخیره بخوان
  const verAfter = await ev(`(function(){ return String(store.version); })()`);
  console.log('PROBE verBefore=' + verBefore + ' verAfterSave=' + verAfter);
  const delta = await (async () => {
    try {
      const t0 = Date.now();
      const r = await fetch(SRV + '/api/records?since=' + encodeURIComponent(verBefore) + '&token=' + encodeURIComponent(tok));
      const d = await r.json();
      const recs = d.records || [];
      const ab = recs.filter((it) => it.collection === 'ablaghs' && JSON.stringify(it.data || {}).indexOf('PROBE-1') >= 0);
      return { status: r.status, ms: Date.now() - t0, version: d.version, totalRecs: recs.length, ablaghRecs: ab.length, sample: ab.slice(0, 1).map((x) => ({ coll: x.collection, id: x.id, v: x.version })) };
    } catch (e) { return { err: String(e) }; }
  })();
  console.log('PROBE deltaSinceBefore=' + JSON.stringify(delta));
  // تست پول کلاینت: ساخت roster از API و انتظار برای رسیدن به کلاینت
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
  const addRes = await (async () => {
    try {
      const r = await fetch(SRV + '/api/admin/roster/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok, entry: { id: '0000000001', name: 'راهبر یک', salt, hash, mustChange: false, username: '0000000001', roleId: 'role-op', scopes: ['منطقه ۱'], departmentId: '' } }) });
      return { status: r.status, body: (await r.text()).slice(0, 200) };
    } catch (e) { return { err: String(e) }; }
  })();
  console.log('PROBE rosterAdd=' + JSON.stringify(addRes));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const pulled = await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return r.id === '0000000001'; }).length }); })()`);
    return n.n === 1;
  }, 20000, 'roster pulled to client');
  console.log('PROBE rosterPulled=' + pulled);
  // خطاهای ضبط‌شده با stack
  const errs = await evj(`(function(){ return JSON.stringify(window.__errs || []); })()`);
  console.log('PROBE errsCount=' + (Array.isArray(errs) ? errs.length : 'n/a'));
  if (Array.isArray(errs)) errs.slice(0, 3).forEach((s, i) => console.log('PROBE err[' + i + '] ' + String(s).slice(0, 800)));
  await app.quit();
}
main().catch((e) => { console.log('PROBE-ERROR ' + (e && e.stack || e)); app.quit(); });
