// v27-mobile checks: real .anote typing + theme button at 390px width.
// v2.7: the .anote typing bug (item 22) is a mobile bug — the ablagh stamp
// covered the note input on narrow screens. This driver types with real
// key events (sendInputEvent) and checks elementFromPoint at the input's
// center, plus the theme toggle visibility (item 28) at phone width.
// Env: SRV=http://127.0.0.1:3323 (required), PROFILE fresh,
//   HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v27-mobile-results.json + v27-mobile-console.log + shots 50-v27m-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '390', 10);
const H = parseInt(process.env.H || '844', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v27-mobile');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v27-mobile-console.log';
const JSON_OUT = OUT + '/v27-mobile-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [], shots: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(name) {
  const img = await win.webContents.capturePage();
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, img.toPNG());
  const sz = fs.statSync(p).size;
  results.shots.push({ name: name, bytes: sz });
  return sz;
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  note('waitFor timed out: ' + label);
  return false;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  const dlgReady = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({ has: !!document.getElementById('adminUser') }); })()`);
    return st.has === true;
  }, 15000, 'login dialog opens for ' + user);
  if (!dlgReady) { note('login dialog never opened for ' + user); return { level: '', roleId: '', accountId: '' }; }
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||''}); })()`);
}
async function pullNow() {
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(700);
}
async function typeText(t) {
  for (const ch of t) { win.webContents.sendInputEvent({ type: 'char', text: ch }); await sleep(80); }
}
async function run() {
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('v27m: SRV is set (test server required)', false); return; }
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('v27m-1 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await pullNow();
  // Theme toggle must be visible at phone width (item 28).
  const theme = await evj(`(function(){
    var th = document.getElementById('themeBtn');
    var nb = document.getElementById('headNotifBtn'), ub = document.getElementById('headUrgentBtn');
    var r = th ? th.getBoundingClientRect() : null;
    var hdr = document.querySelector('.main-header');
    return JSON.stringify({ theme: !!th, inView: !!r && r.width > 0 && r.left >= 0 && r.right <= window.innerWidth, bell: !!nb, urgent: !!ub, headerOverflow: hdr ? hdr.scrollWidth - hdr.clientWidth : -1, innerW: window.innerWidth });
  })()`);
  check('v27m-2 theme toggle visible at 390px', theme.theme && theme.inView, JSON.stringify(theme));
  check('v27m-3 header bell + urgent icons present at 390px', theme.bell && theme.urgent, JSON.stringify(theme));
  note('v27m header overflow px: ' + theme.headerOverflow);
  // User form: collapsed accesses, then real typing in .anote.
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const collapsed = await evj(`(function(){ var w=document.getElementById('userAccessesWrap'); return JSON.stringify({ hidden: !!w && w.style.display === 'none' }); })()`);
  check('v27m-4 accesses start collapsed at 390px', collapsed.hidden, JSON.stringify(collapsed));
  await ev(`(function(){ document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(500);
  const anote = await evj(`(function(){
    var inp = document.querySelector('#userAccesses .anote');
    if (!inp) return JSON.stringify({ found: false });
    inp.scrollIntoView({ block: 'center' });
    inp.focus();
    var r = inp.getBoundingClientRect();
    var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ found: true, hit: el === inp, tag: el ? el.tagName + '.' + String(el.className) : '', inView: r.top >= 0 && r.bottom <= window.innerHeight });
  })()`);
  check('v27m-5 .anote input is hit at its center at 390px (not covered)', anote.found && anote.hit, JSON.stringify(anote));
  await typeText('تست موبایل');
  await sleep(500);
  const typed = await evj(`(function(){ var inp = document.querySelector('#userAccesses .anote'); return JSON.stringify({ val: inp ? inp.value : '' }); })()`);
  check('v27m-6 real key events type into .anote at 390px', typed.val.indexOf('تست موبایل') >= 0, JSON.stringify(typed));
  const s1 = await shot('50-v27m-user-form.png');
  check('v27m-7 shot 50 mobile user form captured', s1 > 10000, s1 + ' bytes');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  // Messenger view renders at phone width too.
  await ev(`(function(){ showView('messenger'); return 'ok'; })()`);
  await sleep(900);
  const msg = await evj(`(function(){ return JSON.stringify({ on: document.getElementById('view-messenger').classList.contains('on') }); })()`);
  check('v27m-8 messenger view opens at 390px', msg.on, JSON.stringify(msg));
  const s2 = await shot('51-v27m-messenger.png');
  check('v27m-9 shot 51 mobile messenger captured', s2 > 10000, s2 + ' bytes');
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error') { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  try { await run(); } catch (e) { check('v27m: driver crashed', false, String(e && e.stack || e)); }
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('v27-mobile done: ' + passes + ' pass, ' + failures + ' fail, ' + consoleErrors + ' console errors');
  app.quit();
}
app.whenReady().then(main);
