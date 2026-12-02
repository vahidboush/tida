// check-v239.js — v2.40 driver: پوسته‌های چیدمان (v2.39-SKINS) — کلاسیک پیش‌فرض +
// داشبورد جمع‌وجور + تیکت‌ها زودتر + تنظیمات کناری؛ انتخاب در بخش «ظاهر»؛ مقدار
// per-user روی سرور؛ هر پوسته در هر دو تم؛ ویجت‌های داشبورد در هر پوسته کار می‌کنند؛
// اسکوپ role-sw سر جایش.
// Runs in the Electron harness (run-v2.sh: fresh server, pilot state, sup 1234).
// Usage: node driver/run-one.js check-v239.js.
// v2.31-FAIL-LOG: every failed check writes one FAIL line with its id.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v239';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, checks = 0;
const started = Date.now();
function check(id, ok, detail) {
  checks++;
  if (ok) { console.log('PASS ' + id); }
  else { fails++; console.log('FAIL ' + id + ':: ' + (detail === undefined ? '' : detail)); }
}
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
function api(path, token, body) {
  return ev(`(async function(){
    try {
      const r = await fetch(${J(SRV)} + ${J(path)}, {
        method: ${body === undefined ? "'GET'" : "'POST'"},
        headers: {'Content-Type':'application/json', 'X-KB-Token': ${J(token || '')}},
        ${body === undefined ? '' : 'body: JSON.stringify(' + J(body) + ','}
      });
      const j = await r.json().catch(() => ({}));
      return JSON.stringify({status: r.status, data: j});
    } catch(e) { return JSON.stringify({status: 0, error: String(e)}); }
  })()`).then((s) => { try { return JSON.parse(s); } catch (e) { return { status: 0, error: String(e) }; } });
}
// The server allows at most 10 password verifications per minute per IP
// (v2 CC6.8); the battery paces logins well under that.
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
// v2.32-ADACCESS: loginAs locks first (so requireAdmin always shows the
// dialog even when a higher session is active), then fills the dialog.
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) {
    const err = await ev(`(function(){ var e=document.getElementById('adminErr'); return e ? e.textContent : ''; })()`);
    return { ok: false, level: '', roleId: '', token: '', err };
  }
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', token: admin.token||'', name: admin.name||''}); })()`);
  }
  if (!st.token) return { ok: false, level: st.level, roleId: st.roleId, token: '', err: 'token-never-set' };
  return { ok: true, level: st.level, roleId: st.roleId, token: st.token, name: st.name };
}
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); }
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}
// Current skin (data-skin) + the appearance select value (if rendered).
async function skinState() {
  return evj(`(function(){ var s = document.documentElement.getAttribute('data-skin'); var sel = document.getElementById('apSkin'); return JSON.stringify({ skin: s, sel: sel ? sel.value : null }); })()`);
}
// Sets the skin through the real UI: settings > appearance > apSkin change.
async function setSkinViaUI(skin) {
  await ev(`(function(){ showView('settings'); showSettingsSection('appearance'); renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(700);
  return evj(`(function(){ var sel = document.getElementById('apSkin'); if (!sel) return JSON.stringify({ok:false, why:'no-apSkin'}); sel.value = ${J(skin)}; sel.dispatchEvent(new Event('change')); return JSON.stringify({ok:true, v: sel.value}); })()`);
}

async function main() {
  console.log('=== v239 driver start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('auth-server-whitelist', '127.0.0.1');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');

  // ---- static checks on the built HTML (no server needed) ----
  check('V239-0 built HTML shows v3.06 + skin markers', built.indexOf('APP_VERSION="3.06"') >= 0 && built.indexOf('v3.06 • شبکه‌ای') >= 0 && built.indexOf('skinPrefs') >= 0 && built.indexOf('skinpref:') >= 0 && built.indexOf('applySkin') >= 0 && built.indexOf('skinGet') >= 0 && built.indexOf('skinSet') >= 0 && built.indexOf('data-skin') >= 0 && built.indexOf('apSkin') >= 0 && built.indexOf('ticketAdvBtn') >= 0 && built.indexOf('tk-adv') >= 0 && built.indexOf('collapseTicketSummaries') >= 0 && built.indexOf('SKIN_IDS') >= 0, 'APP_VERSION=' + (built.indexOf('APP_VERSION="3.06"') >= 0) + ' skin=' + (built.indexOf('applySkin') >= 0));
  check('V239-0b clean build has no pilot names and shows 3.06', builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('شبنم اردبیلی') < 0 && builtClean.indexOf('مجید هاشمی') < 0 && builtClean.indexOf('علی شعبانی') < 0 && builtClean.indexOf('لیلا قمی') < 0 && builtClean.indexOf('U-P001') < 0 && builtClean.indexOf('U-P047') < 0 && builtClean.indexOf('U-P084') < 0 && builtClean.indexOf('U-P090') < 0 && builtClean.indexOf('U-P093') < 0 && builtClean.indexOf('U-P082') < 0 && builtClean.indexOf('APP_VERSION="3.06"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  // ---- window + health ----
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level === 2 || (typeof msg === 'string' && msg.indexOf('Uncaught') >= 0)) { (win.__errs = win.__errs || []).push(msg); } });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- connect to the test server ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const locked = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  check('V239-1b login page shows after connect', locked, 'loginView display');
  const health = await api('/api/health');
  check('V239-1 /api/health returns appVersion 3.06', health.status === 200 && health.data && health.data.appVersion === '3.06', JSON.stringify(health.data || health));

  // ---- supervisor session ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V239-2 supervisor login works', sup.ok && sup.level === 'sup' && !!sup.token, JSON.stringify({ ok: sup.ok, level: sup.level, err: sup.err || '' }));
  if (!sup.ok) { console.log('RESULT v239 checks=' + checks + ' failures=' + fails); app.quit(); return; }

  // ---- default skin: classic ----
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const defSkin = await skinState();
  check('V239-3a default skin is classic (data-skin=classic)', defSkin.skin === 'classic', JSON.stringify(defSkin));
  await ev(`(function(){ showView('settings'); showSettingsSection('appearance'); renderAppearanceSettings(); return 'ok'; })()`);
  await sleep(700);
  const defSel = await skinState();
  check('V239-3b appearance select shows classic by default', defSel.sel === 'classic', JSON.stringify(defSel));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await shot('v239-skin-classic-light.png');

  // ---- compact skin ----
  const setCompact = await setSkinViaUI('compact');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1000);
  const compact = await evj(`(function(){ var hw = document.getElementById('homeWidgets'); var w = document.querySelector('#homeWidgets .dash-widget'); var n = document.querySelectorAll('#homeWidgets [data-widget]').length; return JSON.stringify({ skin: document.documentElement.getAttribute('data-skin'), gap: hw ? getComputedStyle(hw).gap : '', padTop: w ? getComputedStyle(w).paddingTop : '', widgets: n }); })()`);
  check('V239-4 compact skin: data-skin=compact, tighter gaps, all 8 widgets', setCompact.ok === true && compact.skin === 'compact' && compact.gap === '6px' && compact.padTop === '6px' && compact.widgets === 8, JSON.stringify({ set: setCompact, compact: compact }));
  await shot('v239-skin-compact-light.png');

  // ---- tickets skin ----
  const setTickets = await setSkinViaUI('tickets');
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(1000);
  const tickets = await evj(`(function(){ var tb = document.querySelector('#view-tickets .toolbar'); var prio = document.getElementById('ticketPrioSel'); var adv = document.getElementById('ticketAdvBtn'); var boxes = Array.prototype.slice.call(document.querySelectorAll('#view-tickets .ticket-top-row .box')); return JSON.stringify({ skin: document.documentElement.getAttribute('data-skin'), wrap: tb ? getComputedStyle(tb).flexWrap : '', prioHidden: prio ? getComputedStyle(prio).display === 'none' : null, advVisible: adv ? getComputedStyle(adv).display !== 'none' : null, collapsed: boxes.map(function(b){ return b.classList.contains('collapsed'); }) }); })()`);
  check('V239-5 tickets skin: one-row toolbar, advanced hidden, AdvBtn visible, summaries collapsed', setTickets.ok === true && tickets.skin === 'tickets' && tickets.wrap === 'nowrap' && tickets.prioHidden === true && tickets.advVisible === true && JSON.stringify(tickets.collapsed) === JSON.stringify([true, true]), JSON.stringify({ set: setTickets, tickets: tickets }));
  // AdvBtn reveals the advanced controls; a summary header toggles its box.
  await ev(`(function(){ document.getElementById('ticketAdvBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const adv = await evj(`(function(){ var tb = document.querySelector('#view-tickets .toolbar'); var prio = document.getElementById('ticketPrioSel'); return JSON.stringify({ showAdv: tb ? tb.classList.contains('show-adv') : null, prioVisible: prio ? getComputedStyle(prio).display !== 'none' : null }); })()`);
  check('V239-5b AdvBtn reveals the advanced filters', adv.showAdv === true && adv.prioVisible === true, JSON.stringify(adv));
  await ev(`(function(){ var hd = document.querySelector('#view-tickets .ticket-top-row .box .box-header'); if (hd) hd.click(); return 'ok'; })()`);
  await sleep(500);
  const toggled = await evj(`(function(){ var boxes = Array.prototype.slice.call(document.querySelectorAll('#view-tickets .ticket-top-row .box')); return JSON.stringify({ collapsed: boxes.map(function(b){ return b.classList.contains('collapsed'); }) }); })()`);
  check('V239-5c clicking a summary header expands its box', JSON.stringify(toggled.collapsed) === JSON.stringify([false, true]), JSON.stringify(toggled));
  await shot('v239-skin-tickets-light.png');

  // ---- side skin (settings alongside) ----
  const setSide = await setSkinViaUI('side');
  await ev(`(function(){ showView('settings'); return 'ok'; })()`);
  await sleep(1000);
  const side = await evj(`(function(){ var vs = document.getElementById('view-settings'); var cards = document.getElementById('settingsCards'); var adm = document.getElementById('adminSettings'); return JSON.stringify({ skin: document.documentElement.getAttribute('data-skin'), display: vs ? getComputedStyle(vs).display : '', cardsBasis: cards ? getComputedStyle(cards).flexBasis : '', admVisible: adm ? getComputedStyle(adm).display !== 'none' : null }); })()`);
  check('V239-6 side skin: settings in a side column (flex + 260px cards)', setSide.ok === true && side.skin === 'side' && side.display === 'flex' && side.cardsBasis === '260px' && side.admVisible === true, JSON.stringify({ set: setSide, side: side }));
  await shot('v239-skin-side-light.png');

  // ---- persistence across reload + re-login (side skin) ----
  // v2.38-DASHWIDGETS-FIX7 pattern: wait for the record to sit on the server
  // before reloading, so the check tests persistence, not save timing.
  const recOk = await waitFor(async () => {
    const s = await evj(`(async function(){ try { const r = await store._fetch('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 5000); const d = await r.json().catch(function(){ return {}; }); var rec = (d.records || []).filter(function(x){ return x.collection === 'skinPrefs' && x.id === 'skinpref:supervisor'; })[0]; return JSON.stringify({ n: rec ? 1 : 0, skin: rec ? (rec.data || {}).skin : null }); } catch(e){ return JSON.stringify({ n: 0 }); } })()`);
    return s.n === 1 && s.skin === 'side';
  }, 10000, 'skinPrefs record on server before reload');
  check('V239-8a skin record sits on the server (skinpref:supervisor = side)', recOk, 'record poll');
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page after reload');
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  const persisted = await waitFor(async () => {
    const s = await skinState();
    return s.skin === 'side';
  }, 10000, 'restored skin after re-login');
  check('V239-8b side skin survives reload + re-login', sup2.ok === true && persisted === true, 'sup2=' + sup2.ok + ' persisted=' + persisted);

  // ---- back to classic ----
  const setClassic = await setSkinViaUI('classic');
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(1000);
  const classic = await evj(`(function(){ var tb = document.querySelector('#view-tickets .toolbar'); var prio = document.getElementById('ticketPrioSel'); var adv = document.getElementById('ticketAdvBtn'); return JSON.stringify({ skin: document.documentElement.getAttribute('data-skin'), wrap: tb ? getComputedStyle(tb).flexWrap : '', prioVisible: prio ? getComputedStyle(prio).display !== 'none' : null, advHidden: adv ? getComputedStyle(adv).display === 'none' : null }); })()`);
  check('V239-7 classic again: wrapped toolbar, advanced visible, AdvBtn hidden', setClassic.ok === true && classic.skin === 'classic' && classic.wrap === 'wrap' && classic.prioVisible === true && classic.advHidden === true, JSON.stringify({ set: setClassic, classic: classic }));

  // ---- every skin in the dark theme ----
  await setSkinViaUI('compact');
  await setTheme(true);
  const darkCompact = await evj(`(function(){ return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme'), skin: document.documentElement.getAttribute('data-skin') }); })()`);
  check('V239-10a compact skin renders in the dark theme', darkCompact.theme === 'dark' && darkCompact.skin === 'compact', JSON.stringify(darkCompact));
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  await shot('v239-skin-compact-dark.png');
  await setSkinViaUI('side');
  const darkSide = await evj(`(function(){ return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme'), skin: document.documentElement.getAttribute('data-skin') }); })()`);
  check('V239-10b side skin renders in the dark theme', darkSide.theme === 'dark' && darkSide.skin === 'side', JSON.stringify(darkSide));
  await ev(`(function(){ showView('settings'); return 'ok'; })()`);
  await sleep(800);
  await shot('v239-skin-side-dark.png');
  await setTheme(false);
  await setSkinViaUI('classic');

  // ---- dashboard: role-sw scope (skins must not break it) ----
  const sw = await loginAs('3033414540', '1234', 'op');
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const swDash = await evj(`(function(){ function boxHidden(id){ var el = document.getElementById(id); var box = el ? el.closest('.box') : null; return box ? box.style.display === 'none' : null; } return JSON.stringify({ roleId: admin.roleId || '', skin: document.documentElement.getAttribute('data-skin'), statHidden: boxHidden('statRow'), actHidden: boxHidden('activityBox'), unitsHidden: boxHidden('unitsMiniBox'), liveVisible: (function(){ var el = document.getElementById('liveBox'); return !!el && el.style.display !== 'none'; })() }); })()`);
  check('V239-9 role-sw: classic default, hides asset/activity/units boxes, keeps the live box', sw.ok === true && swDash.roleId === 'role-sw' && swDash.skin === 'classic' && swDash.statHidden === true && swDash.actHidden === true && swDash.unitsHidden === true && swDash.liveVisible === true, JSON.stringify(swDash));

  const errs = (win.__errs || []).length;
  console.log('RESULT v239 checks=' + checks + ' failures=' + fails + ' consoleErrors=' + errs + ' ms=' + (Date.now() - started));
  app.quit();
}

app.on('window-all-closed', () => {});
main().catch((e) => { console.log('DRIVER-ERROR ' + (e && e.stack || e)); app.quit(); });
