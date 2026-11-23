// probe-v20-nid.js — ردیابی قدم‌به‌قدم پاک‌شدن nationalId رکورد U-P001 در
// جریان V12+V13 (check-v2.js): بعد از هر قدم، رکورد سرور را از Node می‌خواند.
// Usage: SRV=http://127.0.0.1:3399 <electron> driver/probe-v20-nid.js
const { app, BrowserWindow } = require('electron');
const OUT = require('path').join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-probe-v20-nid';
require('fs').mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3399';
const HTML = 'file://' + require('path').join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
async function srvRec(tok) {
  const r = await fetch(SRV + '/api/records?since=0&token=' + encodeURIComponent(tok));
  const d = await r.json();
  const u = (d.records || []).find((x) => x.collection === 'users' && x.id === 'U-P001');
  if (!u) return { found: false };
  const data = typeof u.data === 'string' ? JSON.parse(u.data) : u.data;
  return { found: true, nid: data.nationalId, phone: data.internalPhone, lastName: data.lastName };
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:probe-v20-nid' } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-ERR:', e.message); });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // ورود سرپرست از دیالوگ (الگوی probe-v228)
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  let ok = false;
  for (let i = 0; i < 50; i++) { if ((await ev(`(function(){ return !!document.getElementById('adminUser'); })()`)) === 'true') { ok = true; break; } await sleep(200); }
  console.log('PROBE dlg:', ok);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(3000);
  const tok = await ev(`(function(){ return admin.token || ''; })()`);
  console.log('PROBE login level:', await ev(`(function(){ return JSON.stringify({level: admin.level, tok: (admin.token||'').slice(0,6)}); })()`));
  console.log('PROBE local U-P001 before V12:', await ev(`(function(){ var u=users.find(function(x){return x.id==='U-P001';}); return JSON.stringify({nid: u && u.nationalId, lastName: u && u.lastName}); })()`));
  // ---- V12: ویرایش محلی + store.save ----
  await ev(`(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); u.lastName = 'همدانی-تست-v2'; store.save(); return 'ok'; })()`);
  await sleep(4000);
  console.log('PROBE step-A server after V12 client save:', JSON.stringify(await srvRec(tok)));
  console.log('PROBE local after V12:', await ev(`(function(){ var u=users.find(function(x){return x.id==='U-P001';}); return JSON.stringify({nid: u && u.nationalId, lastName: u && u.lastName}); })()`));
  // ---- V13: force-write از Node (عین درایور) ----
  const recs = await (await fetch(SRV + '/api/records?since=0&token=' + encodeURIComponent(tok))).json();
  const uRec = (recs.records || []).find((x) => x.collection === 'users' && x.id === 'U-P001');
  const uData = typeof uRec.data === 'string' ? JSON.parse(uRec.data) : uRec.data;
  console.log('PROBE uData nid for V13 write:', JSON.stringify(uData.nationalId));
  await fetch(SRV + '/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tok, force: true, records: [{ collection: 'users', id: 'U-P001', data: Object.assign({}, uData, { lastName: 'سرور-تازه' }), baseVersion: 0 }] }) });
  await sleep(1000);
  console.log('PROBE step-B server after V13 force-write:', JSON.stringify(await srvRec(tok)));
  // ---- V13: ویرایش محلی + store.save (تعارض) ----
  await ev(`(function(){ var u = users.find(function(x){ return x.id === 'U-P001'; }); u.lastName = 'محلی-کهنه'; store.save(); return 'ok'; })()`);
  await sleep(4000);
  console.log('PROBE step-C server after V13 client save:', JSON.stringify(await srvRec(tok)));
  console.log('PROBE local after V13:', await ev(`(function(){ var u=users.find(function(x){return x.id==='U-P001';}); return JSON.stringify({nid: u && u.nationalId, lastName: u && u.lastName, bar: !!document.querySelector('#conflictBar, .conflict-bar, [id*=conflict]')}); })()`));
  // پورتال لاگین
  const pl = await (await fetch(SRV + '/api/portal/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nationalId: '1389296078', internalPhone: '2101' }) })).json();
  console.log('PROBE portal login:', JSON.stringify({ ok: pl.ok, error: pl.error, name: pl.name }));
  console.log('PROBE DONE');
  app.quit();
}
main();
