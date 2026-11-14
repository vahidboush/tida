// check-v217-shots.js — retake the 3 v217 visual-pass shots with explicit
// visibility diagnostics: assert the dialog/drawer is open AND has a
// non-empty on-screen rect right before each capture, so a shot that
// misses its dialog is a diagnosable failure, not a silent one.
// Usage: SRV=http://127.0.0.1:3323 SRV_DIR=... PROFILE=... HTML=... OUT=...
//   electron driver/check-v217-shots.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const SRV = process.env.SRV || '';
const SRV_DIR = process.env.SRV_DIR || '';
const HTML = process.env.HTML || '';
const OUT = process.env.OUT || '';
const PROFILE = process.env.PROFILE || '';
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const log = s => console.log(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let win, passes = 0, failures = 0;
function check(name, ok, detail) {
  if (ok) { passes++; log('PASS ' + name); }
  else { failures++; log('FAIL ' + name + ' :: ' + (detail || '')); }
}
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function shot(name) {
  // let transitions/paint settle: 2 animation frames + 500ms, like visual-qa.js
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(500);
  const img = await win.capturePage();
  fs.writeFileSync(OUT + '/' + name, img.toPNG());
  log('SHOT ' + name + ' ' + fs.statSync(OUT + '/' + name).size + ' bytes');
}
function srvCall(p, body, tok) {
  const url = SRV + p;
  const args = ['-s', '-w', '\n%{http_code}', '-X', 'POST', url, '-H', 'Content-Type: application/json', '-d', JSON.stringify(Object.assign({}, body || {}, tok ? { token: tok } : {}))];
  const out = cp.spawnSync('curl', args, { encoding: 'utf8', timeout: 20000 });
  const lines = (out.stdout || '').trim().split('\n');
  const code = parseInt(lines.pop(), 10) || 0;
  let b = null; try { b = JSON.parse(lines.join('\n')); } catch (e) {}
  return { status: code, body: b };
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(300); }
  log('TIMEOUT waiting for: ' + label);
  return false;
}
const J = o => JSON.stringify(o);
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 9) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
}
async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}
async function run() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) log('CONSOLE-ERR: ' + msg); });
  await win.loadURL(HTML);
  await sleep(1200);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('dir','rtl'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('SHOTS-0 SRV is set', false); return; }
  await ev(`(function(){ store.setServerUrl(${JSON.stringify(SRV)}); return store.init(); })()`);
  await sleep(1500);
  // seed the supervisor session (fresh server needs the admin + roster sync)
  const sup0 = await loginAs('supervisor', '1234', 'sup');
  check('SHOTS-1 supervisor login', sup0.level === 'sup', JSON.stringify(sup0));
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1200);

  // ---- shot 1: roster dropdown (supervisor, settings dialog) ----
  await openRosterSettings();
  const dlg = await evj(`(function(){
    var d = document.getElementById('serverDlg');
    var sel = document.getElementById('rosterPickSel');
    var r = sel ? sel.getBoundingClientRect() : null;
    var cs = sel ? getComputedStyle(sel) : null;
    return JSON.stringify({ open: d ? !!d.open : null, selOpts: sel ? sel.options.length : -1,
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
      visible: cs ? (cs.visibility !== 'hidden' && cs.display !== 'none') : null });
  })()`);
  check('SHOTS-2 settings dialog open, roster dropdown visible on screen', dlg.open === true && dlg.selOpts === 33 && dlg.rect && dlg.rect.w > 100 && dlg.rect.h > 20 && dlg.visible === true, JSON.stringify(dlg));
  await ev(`(function(){ pickRosterEntry('R-P07'); return 'ok'; })()`);
  await sleep(700);
  const pick = await evj(`(function(){ var row = document.querySelector('[data-roster-row="R-P07"]'); var r = row ? row.getBoundingClientRect() : null; return JSON.stringify({ row: !!row, y: r ? Math.round(r.y) : -1, h: r ? Math.round(r.height) : -1 }); })()`);
  check('SHOTS-3 R-P07 row rendered after picking', pick.row === true && pick.h > 50, JSON.stringify(pick));
  // The roster section sits below the settings-cards grid: scroll the dialog
  // so the dropdown + the picked row are actually in the viewport, and prove
  // it from the rects before capturing (a shot of the cards grid alone does
  // not show the dropdown feature).
  const vis = await evj(`(function(){
    var sel = document.getElementById('rosterPickSel');
    if (sel) sel.scrollIntoView({ block: 'center' });
    var row = document.querySelector('[data-roster-row="R-P07"]');
    var sr = sel ? sel.getBoundingClientRect() : null;
    var rr = row ? row.getBoundingClientRect() : null;
    return JSON.stringify({ selY: sr ? Math.round(sr.y) : -1, selH: sr ? Math.round(sr.height) : -1,
      rowY: rr ? Math.round(rr.y) : -1, rowH: rr ? Math.round(rr.height) : -1, winH: window.innerHeight });
  })()`);
  await sleep(400);
  check('SHOTS-3b roster dropdown + R-P07 row scrolled into the viewport', vis.selY > 0 && vis.selY < vis.winH && vis.rowY > 0 && vis.rowY < vis.winH && vis.rowH > 50, JSON.stringify(vis));
  await shot('v217-roster-dropdown.png');

  // ---- shot 2: key lock (R-P07 editing a covered user) ----
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
  const op = await loginAs('محمود رضوی', '1234', 'op');
  check('SHOTS-4 R-P07 login', op.level === 'op' && op.accountId === 'R-P07', JSON.stringify(op));
  const subj = await evj(`(function(){ var u = scopedUsers()[0]; return JSON.stringify({ id: u.id, firstName: u.firstName }); })()`);
  check('SHOTS-5 covered user exists', !!subj.id, JSON.stringify(subj));
  await ev(`(function(){ editUser(${JSON.stringify(subj.id)}); return 'ok'; })()`);
  await sleep(900);
  const drw = await evj(`(function(){
    var d = document.getElementById('userDrawer');
    var r = d ? d.getBoundingClientRect() : null;
    var cs = d ? getComputedStyle(d) : null;
    var note = document.getElementById('userKeyLockNote');
    var nid = document.getElementById('uNid');
    return JSON.stringify({ open: d ? d.classList.contains('open') : null,
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
      visibility: cs ? cs.visibility : null, transform: cs ? cs.transform : null,
      noteVisible: note ? note.style.display !== 'none' : null, nidDisabled: nid ? !!nid.disabled : null });
  })()`);
  check('SHOTS-6 user drawer open on screen, key fields locked, note visible', drw.open === true && drw.rect && drw.rect.w > 300 && drw.rect.h > 400 && drw.visibility === 'visible' && drw.noteVisible === true && drw.nidDisabled === true, JSON.stringify(drw));
  await shot('v217-keylock.png');

  // ---- shot 3: «من کجام» narrowed (R-P07, dashboard) ----
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  const narrowed = await evj(`(function(){
    var sel = document.getElementById('myUnitSel');
    if (!sel) return JSON.stringify({ has: false });
    sel.value = sel.options[1] ? sel.options[1].value : '';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return JSON.stringify({ has: true, val: sel.value, opts: sel.options.length });
  })()`);
  await sleep(900);
  const dash = await evj(`(function(){ var n = document.getElementById('scopeFilterNote'); return JSON.stringify({ note: n ? n.textContent.slice(0, 80) : '', users: scopedUsers().length }); })()`);
  check('SHOTS-7 «من کجام» narrowed to one covered unit', narrowed.has === true && narrowed.opts === 6 && dash.users < 100, JSON.stringify({ narrowed, dash }));
  await shot('v217-myunit-op.png');

  log('SHOTS RESULT passes=' + passes + ' fails=' + failures);
  app.quit();
}
app.whenReady().then(() => { run().catch(e => { log('SHOTS ERROR ' + (e && e.stack || e)); try { app.quit(); } catch (_) {} }); });
