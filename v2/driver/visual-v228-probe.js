// visual-v228-probe.js — visual QA probe for v2.28 (NOT part of the battery).
// Standalone: scratch server on 3399 (started by the shell wrapper), fresh
// Electron profile. Verifies with PIXELS (not just data-theme) that the light
// theme actually renders light, and captures the v2.28 surfaces for eyeballing:
// appearance (light+dark), delivery settings, delivery page, user-edit drawer
// delivery buttons, new-user form (AD lookup + create checkbox), AD bulk
// import dialog, roster live search, login page after reload.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const W = 1914, H = 1020;
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const PROFILE = OUT + '/profile-v228-probe';
const SRV = 'http://127.0.0.1:3399';
fs.mkdirSync(PROFILE, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const sev = async code => { try { return await ev(code); } catch (e) { console.log('sev-fail: ' + String(e).slice(0, 160)); return null; } };
const J = o => JSON.stringify(o);
function api(path, token, body) {
  return new Promise(resolve => {
    const u = new URL(SRV + path);
    const payload = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: payload ? 'POST' : 'GET', headers }, res => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */ res.on('data', c => { chunks.push(c); });
      res.on('end', () => { const data = Buffer.concat(chunks).toString('utf8'); let b = null; try { b = JSON.parse(data); } catch (e) {} resolve({ status: res.statusCode, body: b }); });
    });
    req.on('error', e => resolve({ status: 0, body: null, error: String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(250);
  }
  console.log('TIMEOUT waiting for ' + label);
  return false;
}
async function shot(name) {
  await ev(`(async function(){ await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(r, 600); }); }); }); return 'ok'; })()`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  console.log('shot ' + name);
}
async function forceRepaint() {
  // Force the compositor to present a fresh frame after a theme switch.
  await ev(`(function(){ window.scrollTo(0, 1); window.scrollTo(0, 0); document.body.style.opacity = '0.999'; void document.body.offsetHeight; document.body.style.opacity = ''; return 'ok'; })()`);
  await sleep(1200);
}
async function themeState() {
  return await evj(`(function(){ var cs = getComputedStyle(document.documentElement); return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme'), bg: cs.getPropertyValue('--bg').trim(), card: cs.getPropertyValue('--card').trim(), bodyBg: getComputedStyle(document.body).backgroundColor }); })()`);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  const filled = await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  if (filled !== 'ok') return { ok: false, reason: filled };
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return { ok };
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  if (section) {
    await ev(`(function(){ var b = document.querySelector('[data-setsec="${section}"]'); if (b) b.click(); return 'ok'; })()`);
    await sleep(600);
  }
}
async function closeAll() {
  await ev(`(function(){ try { closeAdminDlg(); } catch(e){} try { closeDrawers(); } catch(e){} try { var d = document.querySelector('.dlg-backdrop'); if (d) d.remove(); } catch(e){} return 'ok'; })()`);
  await sleep(400);
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { partition: 'persist:probe-v228', nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) console.log('CONSOLE[' + level + ']: ' + msg); });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('login sup:', JSON.stringify(sup));
  if (!sup.ok) { console.log('PROBE-FAIL login'); app.quit(); return; }
  await closeAll();

  // ---- 1. LIGHT theme, appearance section ----
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await forceRepaint();
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  console.log('LIGHT state:', JSON.stringify(await themeState()));
  await shot('probe-v228-appearance-light.png');
  await sleep(2000);
  console.log('LIGHT state after 2s:', JSON.stringify(await themeState()));
  await shot('probe-v228-appearance-light-2.png');

  // ---- 2. DARK theme, appearance section ----
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await forceRepaint();
  await openSettings('appearance');
  await ev(`(function(){ renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(500);
  console.log('DARK state:', JSON.stringify(await themeState()));
  await shot('probe-v228-appearance-dark.png');

  // ---- 3. Delivery settings (dark) ----
  await openSettings('delivery');
  await sleep(500);
  await shot('probe-v228-delivery-settings-dark.png');

  // ---- 4. Delivery settings (light) ----
  await ev(`(function(){ var a = loadAppearance(); a.theme = 'light'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await forceRepaint();
  await openSettings('delivery');
  await sleep(500);
  await shot('probe-v228-delivery-settings-light.png');

  // ---- 5. Delivery page (dark) ----
  await sev(`(function(){ var a = loadAppearance(); a.theme = 'dark'; saveAppearance(a); applyAppearance(); return 'ok'; })()`);
  await forceRepaint();
  await sev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(900);
  await shot('probe-v228-delivery-page-dark.png');

  // ---- 6. User edit drawer: delivery buttons ----
  await sev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  await sev(`(function(){ var u = (typeof users !== 'undefined' ? users : [])[0]; if (u) editUser(u.id); return 'ok'; })()`);
  await sleep(900);
  await shot('probe-v228-user-edit-delivery-btns.png');
  await closeAll();

  // ---- 7. New-user form: AD lookup button + create-in-AD checkbox ----
  await sev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  await sev(`(function(){ var b = document.getElementById('userAddBtn'); if (b) b.click(); return 'ok'; })()`);
  await sleep(900);
  await shot('probe-v228-new-user-form.png');
  await closeAll();

  // ---- 8. AD bulk import dialog ----
  await sev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  await sev(`(function(){ var b = document.getElementById('userAdBulkBtn'); if (b) b.click(); return 'open'; return 'no-btn'; })()`);
  await sleep(3000);
  await shot('probe-v228-ad-bulk-dialog.png');
  await closeAll();

  // ---- 9. Roster live search ----
  await openSettings('admins');
  await sleep(700);
  await sev(`(function(){ var n = document.getElementById('adminNewName'); if (!n) return 'no-input'; n.focus(); n.value = '1149'; n.dispatchEvent(new Event('input', { bubbles: true })); return 'ok'; })()`);
  await sleep(900);
  await shot('probe-v228-roster-live-search.png');
  await closeAll();

  // ---- 10. Login page after reload (session survives) ----
  await win.loadURL(HTML);
  await sleep(1800);
  await shot('probe-v228-after-reload.png');
  console.log('after reload level:', await sev(`(function(){ return admin.level || 'none'; })()`));
  // lock out -> login page
  await sev(`(function(){ admin.lock(); return 'ok'; })()`);
  await sleep(800);
  await win.loadURL(HTML);
  await sleep(1800);
  await shot('probe-v228-login-page.png');

  console.log('PROBE-DONE');
  app.quit();
}).catch(e => { console.log('PROBE-ERROR: ' + (e && e.stack || e)); try { app.quit(); } catch (err) {} });
setTimeout(() => { console.log('PROBE-TIMEOUT'); try { app.quit(); } catch (e) {} }, 200000);
