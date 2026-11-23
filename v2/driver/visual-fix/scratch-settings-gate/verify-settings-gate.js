// Verify VISUAL-FIX-v2.1 §20 settings cards + §17 login-gate flash fix.
// Loads the patched copy (scratch-settings-gate/built-test.html) over file://
// in a FRESH Electron profile, 1914x1020, dark theme.
// Usage: DISPLAY=:99 <electron> verify-settings-gate.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = __dirname;
const HTML = 'file://' + OUT + '/built-test.html';
const PROFILE = OUT + '/profile-gate-clean';
const SHOTS = OUT + '/shots';
const LOG = OUT + '/verify-settings-gate.log';
const JSON_OUT = OUT + '/verify-settings-gate-results.json';
fs.rmSync(PROFILE, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, checks: {} };
const check = (name, ok, extra) => {
  results.checks[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}
const SECTIONS = {
  security: ['supPwBtn', 'supRecBtn', 'supUserMgr', 'supUserSaveBtn', 'loginLogBtn'],
  admins: ['adminRosterList', 'adminAddBtn', 'rolesMgr', 'roleAddBtn', 'postsMgr', 'postAddBtn'],
  backup: ['bkPwInput', 'bkPwSetBtn', 'bkNowBtn', 'bkOpenDirBtn'],
  users: ['unitsMgrBtn2', 'userStatusesMgr', 'userStatusAddBtn', 'accessReviewsMgr', 'accessTypesMgr'],
  tickets: ['catsMgr', 'catAddBtn', 'cannedMgr', 'cannedAddBtn'],
  ad: ['adSettingsBox'],
  server: ['serverUrl', 'actorName'],
  config: ['configMgr', 'configSaveBtn'],
};
async function gateState() {
  return await evj(`(function(){
    var cs = function (sel) { var el = document.querySelector(sel); return el ? getComputedStyle(el).display : 'missing'; };
    var dlg = document.getElementById('adminDlg');
    return JSON.stringify({
      locked: document.body.classList.contains('v2-locked'),
      bodyClass: document.body.className,
      header: cs('.main-header'), sidebar: cs('.main-sidebar'),
      content: cs('.content-wrapper'), footer: cs('.main-footer'),
      adminDlgOpen: !!(dlg && dlg.open),
      adminUserPresent: !!document.getElementById('adminUser'),
      homeVisible: (function(){ var v = document.getElementById('view-home'); if (!v) return false; var r = v.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(v).display !== 'none' && !document.body.classList.contains('v2-locked'); })()
    });
  })()`);
}
async function main() {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  // §17: earliest observable paint — dom-ready, before any sleep/eval.
  const domReady = new Promise(r => win.webContents.once('dom-ready', r));
  const loadP = win.loadURL(HTML);
  await domReady;
  const first = await gateState();
  check('gate: first frame (dom-ready) shell hidden, body v2-locked',
    first.locked === true && first.header === 'none' && first.sidebar === 'none' &&
    first.content === 'none' && first.footer === 'none' && first.homeVisible === false,
    JSON.stringify(first));
  await shot('00-gate-first-frame.png');
  await loadP;
  await sleep(2500);
  // login dialog may still be waiting on the serverStatus await — poll.
  let gate = await gateState();
  for (let i = 0; i < 10 && !gate.adminDlgOpen; i++) { await sleep(500); gate = await gateState(); }
  check('gate: after load only the login dialog is shown',
    gate.locked === true && gate.header === 'none' && gate.adminDlgOpen === true && gate.adminUserPresent === true,
    JSON.stringify(gate));
  await shot('01-gate-after-load.png');
  // dark theme, then login as supervisor (pattern from visual-fix.js loginAs)
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  const sup = await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
  check('login: supervisor/1234', sup.level === 'sup', JSON.stringify(sup));
  const unlocked = await evj(`(function(){ return JSON.stringify({locked: document.body.classList.contains('v2-locked')}); })()`);
  check('gate: unlock removes v2-locked after login', unlocked.locked === false, JSON.stringify(unlocked));
  await shot('02-after-login.png');

  // §20: open settings — default must be cards only.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const cards0 = await evj(`(function(){
    var cards = document.querySelectorAll('#settingsCards .set-card');
    var secs = document.querySelectorAll('#serverDlg .set-sec');
    var on = document.querySelectorAll('#serverDlg .set-sec.on').length;
    var loose = document.getElementById('v2AdminPanels');
    var moved = document.querySelectorAll('#serverDlg [data-v2panel]');
    var titles = Array.prototype.map.call(cards, function (c) { return c.querySelector('b') ? c.querySelector('b').textContent : ''; });
    return JSON.stringify({ dlgOpen: document.getElementById('serverDlg').open, cards: cards.length, sections: secs.length, sectionsOn: on,
      loosePanels: loose ? loose.children.length : 0, movedPanels: moved.length, titles: titles });
  })()`);
  check('settings: dialog opens on 8 cards, no section open',
    cards0.dlgOpen === true && cards0.cards === 8 && cards0.sections === 8 && cards0.sectionsOn === 0,
    JSON.stringify(cards0));
  check('settings: dynamic supervisor panels moved into card groups (4, none loose)',
    cards0.loosePanels === 0 && cards0.movedPanels === 4, JSON.stringify(cards0));
  const panels = await evj(`(function(){
    var out = {};
    document.querySelectorAll('#serverDlg .set-sec').forEach(function (s) {
      out[s.getAttribute('data-setsec')] = Array.prototype.map.call(s.querySelectorAll('[data-v2panel] h3'), function (h) { return h.textContent; });
    });
    return JSON.stringify(out);
  })()`);
  check('settings: moved panels land in the right groups',
    JSON.stringify(panels.server) === JSON.stringify(['وضعیت سرور و پایش', 'دانلود نسخه دسکتاپ']) &&
    JSON.stringify(panels.backup) === JSON.stringify(['سیاست نگهداری داده']) &&
    JSON.stringify(panels.ad) === JSON.stringify(['مدیریت اکتیو دایرکتوری']),
    JSON.stringify(panels));
  const allIds = await evj(`(function(){
    var ids = ['supPwBtn','supRecBtn','supStatusLine','adminRosterList','adminNewName','adminAddBtn','adminRecBox','bkPwInput','bkPwSetBtn','bkNowBtn','bkOpenDirBtn','bkLastLine','bkDirLine','accessReviewsMgr','loginLogBtn','loginLogBox','postsMgr','postAddBtn','rolesMgr','roleAddBtn','supUserMgr','supUserSaveBtn','catsMgr','catAddBtn','accessTypesMgr','accessTypeAddBtn','userStatusesMgr','userStatusAddBtn','cannedMgr','cannedAddBtn','configMgr','configSaveBtn','unitsMgrBtn2','adSettingsBox','serverUrl','actorName','serverStatus'];
    var missing = ids.filter(function (id) { return !document.getElementById(id); });
    return JSON.stringify({ total: ids.length, missing: missing });
  })()`);
  check('settings: all 16 blocks present (37 control ids)', allIds.missing.length === 0, JSON.stringify(allIds));
  await shot('03-settings-cards.png');

  // §20: each card opens exactly its section; back returns to cards-only.
  let n = 3;
  for (const key of Object.keys(SECTIONS)) {
    n++;
    await ev(`(function(){ document.querySelector('#settingsCards .set-card[data-setsec="${key}"]').click(); return 'ok'; })()`);
    await sleep(500);
    const st = await evj(`(function(){
      var on = document.querySelectorAll('#serverDlg .set-sec.on');
      var vis = ${JSON.stringify(SECTIONS[key])}.map(function (id) { var el = document.getElementById(id); if (!el) return id + ':missing'; var r = el.getBoundingClientRect(); return id + ':' + (r.width > 0 ? 'vis' : 'hidden'); });
      return JSON.stringify({ onCount: on.length, onKey: on.length ? on[0].getAttribute('data-setsec') : null,
        cardOn: !!(document.querySelector('#settingsCards .set-card[data-setsec="${key}"].on')), vis: vis });
    })()`);
    check('settings: card ' + key + ' opens only its section, controls visible',
      st.onCount === 1 && st.onKey === key && st.cardOn === true && st.vis.every(function (v) { return v.endsWith(':vis'); }),
      JSON.stringify(st));
    await shot(String(n).padStart(2, '0') + '-sec-' + key + '.png');
    await ev(`(function(){ var b = document.querySelector('#serverDlg .set-sec.on .set-back'); if (b) b.click(); return 'ok'; })()`);
    await sleep(400);
    const back = await evj(`(function(){ return JSON.stringify({ on: document.querySelectorAll('#serverDlg .set-sec.on').length, cardsOn: document.querySelectorAll('#settingsCards .set-card.on').length }); })()`);
    check('settings: back from ' + key + ' returns to cards-only', back.on === 0 && back.cardsOn === 0, JSON.stringify(back));
  }
  // reopen resets to cards-only (serverBtn reset, S6)
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);
  await ev(`(function(){ document.querySelector('#settingsCards .set-card[data-setsec="security"]').click(); return 'ok'; })()`).catch(() => {});
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const reopen = await evj(`(function(){ return JSON.stringify({ open: document.getElementById('serverDlg').open, on: document.querySelectorAll('#serverDlg .set-sec.on').length }); })()`);
  check('settings: reopen resets to cards-only', reopen.open === true && reopen.on === 0, JSON.stringify(reopen));
  await shot('12-settings-reopen.png');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during verify run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('VERIFY-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
  await app.quit();
}
app.whenReady().then(() => {
  main().catch(e => { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (_) {} app.quit(); });
});
