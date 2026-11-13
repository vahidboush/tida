// Visual probe v2.12 (fix d): the temp-password dialog must PAINT ABOVE the
// open settings dialog, and the «فقط محلی» badge must be visible on the row.
// The v212 driver shots missed both: the old fixed-div temp modal sat UNDER
// the native <dialog> top layer, and the roster list was below the fold.
// Asserts with elementFromPoint (topmost element at the point), not just DOM.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v212-visual');
const SRV = process.env.SRV || '';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
let passes = 0, failures = 0;
function check(name, ok, extra) {
  if (ok) { passes++; console.log('PASS ' + name + (extra ? ' :: ' + extra : '')); }
  else { failures++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/shots/' + name, img.toPNG());
  console.log('SHOT ' + name);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(2500);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('visual-v212 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  // Settle any background sync from login/init first (same as check-v212
  // V212-3): a sync started while online can land after the offline add and
  // legitimately clear the badge by pushing the entry — with fake-offline
  // (flag only, server still reachable) that race hides the badge.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(800);
  // Open settings (native <dialog> serverDlg, top layer) and add offline.
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ store.online = false; var i = document.getElementById('adminNewName'); i.value = 'راهبر چشمی'; document.getElementById('adminAddBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const vis = await evj(`(function(){
    var d = document.getElementById('v2TempModal');
    if (!d) return JSON.stringify({ exists: false });
    var r = d.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var top = document.elementFromPoint(cx, cy);
    var inp = d.querySelector('input');
    var ir = inp ? inp.getBoundingClientRect() : null;
    var topInp = ir ? document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2) : null;
    return JSON.stringify({ exists: true, tag: d.tagName, open: !!d.open, rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, centerTopIsDialog: top ? (d.contains(top) ? 'inside-dialog' : (top.id || top.tagName)) : 'null', inputTopIsDialog: topInp ? (d.contains(topInp) ? 'inside-dialog' : (topInp.id || topInp.tagName)) : 'null', note: (d.querySelector('.admin-warn') || { textContent: '' }).textContent.slice(0, 60) });
  })()`);
  check('visual-v212 temp dialog is a native <dialog> and open', vis.exists && vis.tag === 'DIALOG' && vis.open === true, JSON.stringify(vis));
  check('visual-v212 temp dialog paints on TOP (center + input hit the dialog, not settings)', vis.centerTopIsDialog === 'inside-dialog' && vis.inputTopIsDialog === 'inside-dialog', JSON.stringify({ c: vis.centerTopIsDialog, i: vis.inputTopIsDialog }));
  check('visual-v212 temp dialog shows the warning note', (vis.note || '').indexOf('روی سرور ثبت نشد') >= 0, vis.note);
  await shot('v212-temp-dialog.png');
  await ev(`(function(){ var b = document.getElementById('v2TempHide'); if (b) b.click(); return 'ok'; })()`);
  await sleep(400);
  // The roster LIST lives in the «راهبرها و نقش‌ها» (admins) section, not in
  // the security section where the add form is — switch sections first.
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
  // Scroll the roster row into view inside the settings dialog and shoot it.
  // Set the dialog scrollTop explicitly (scrollIntoView alone did not stick
  // through the capture in one run) and re-measure right before the shot.
  const badge = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.name === 'راهبر چشمی'; });
    if (!e) return JSON.stringify({ exists: false });
    var row = document.querySelector('[data-roster-row="' + e.id + '"]');
    if (!row) return JSON.stringify({ exists: false, row: false });
    var dlg = document.getElementById('serverDlg');
    var b0 = row.getBoundingClientRect();
    if (dlg) dlg.scrollTop = dlg.scrollTop + (b0.top + b0.height / 2 - window.innerHeight / 2);
    var b = row.querySelector('.badge-local-only');
    if (!b) return JSON.stringify({ exists: true, badge: false });
    var r = b.getBoundingClientRect();
    var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ exists: true, badge: true, text: b.textContent, rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, inViewport: r.top >= 0 && r.bottom <= window.innerHeight, topIsBadge: top === b || (top && b.contains(top)) });
  })()`);
  check('visual-v212 roster row shows the «فقط محلی» badge, visible in viewport', badge.exists && badge.badge === true && badge.text === 'فقط محلی' && badge.inViewport === true && badge.topIsBadge === true, JSON.stringify(badge));
  await sleep(400);
  const badge2 = await evj(`(function(){
    var e = admin.roster.find(function(r){ return r.name === 'راهبر چشمی'; });
    var row = e ? document.querySelector('[data-roster-row="' + e.id + '"]') : null;
    var b = row ? row.querySelector('.badge-local-only') : null;
    if (!b) return JSON.stringify({ badge: false });
    var r = b.getBoundingClientRect();
    return JSON.stringify({ badge: true, rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, inViewport: r.top >= 0 && r.bottom <= window.innerHeight });
  })()`);
  check('visual-v212 badge still in viewport right before the shot', badge2.badge === true && badge2.inViewport === true, JSON.stringify(badge2));
  await shot('v212-roster-badge2.png');
  console.log('VISUAL-V212-DONE passes=' + passes + ' failures=' + failures);
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.loadURL(HTML);
  win.webContents.on('did-finish-load', () => { run().catch(e => { console.log('RUN-ERROR ' + (e && e.stack || e)); app.quit(); }); });
  setTimeout(() => { console.log('WATCHDOG quit'); try { app.quit(); } catch (e) {} }, 120000);
});
