// Independent visual fix pass (post-delivery): all views NOT covered by
// visual-qa.js (login gate, user detail, trash, history, supervisorLog, diag,
// faq, lessons, book, quiz, settings dialog, delivery/user drawers, ticket
// detail drawer) + the employee portal over HTTP, at 1914x1020 dark theme.
// Also runs a horizontal-overflow probe per view.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=http://127.0.0.1:3323 ./electron visual-fix.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual-fix');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const SHOTS = OUT + '/1914x1020';
const LOG = OUT + '/visual-fix-console.log';
const JSON_OUT = OUT + '/visual-fix-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, overflow: [] };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(250);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}
async function probe(viewName) {
  const r = await evj(`(function(){
    var bad = [];
    var all = document.querySelectorAll('body *');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.scrollWidth > el.clientWidth + 1) {
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        var rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        bad.push({ tag: el.tagName, cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : String(el.className)).slice(0, 60), id: el.id || '', sw: el.scrollWidth, cw: el.clientWidth, text: (el.textContent || '').trim().slice(0, 60) });
        if (bad.length >= 8) break;
      }
    }
    return JSON.stringify({ view: ${J(viewName)}, docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth, bad: bad });
  })()`);
  results.overflow.push(r);
  log('OVERFLOW ' + viewName + ' docSW=' + r.docSW + ' docCW=' + r.docCW + ' bad=' + r.bad.length);
  return r;
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function viewShot(view, name) {
  await ev(`(function(){ showView('${view}'); return 'ok'; })()`);
  await sleep(700);
  await probe(view);
  await shot(name);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  // 00. login gate BEFORE login: shell must be hidden, only the login dialog visible
  const gate = await evj(`(function(){
    var b = document.body.classList.contains('v2-locked');
    var h = getComputedStyle(document.querySelector('.main-header') || document.body).display;
    var dlg = !!document.querySelector('dialog[open], .dlg.open, #adminDlg');
    return JSON.stringify({ locked: b, headerDisplay: h, dialogPresent: dlg });
  })()`);
  check('fix: login gate at boot (shell hidden)', gate.locked === true && gate.headerDisplay === 'none', JSON.stringify(gate));
  await shot('00-login-gate.png');
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('fix: supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // 13. user detail
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openUserDetail(users[0].id); return 'ok'; })()`);
  await sleep(700);
  await probe('userDetail');
  await shot('13-user-detail.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // 14-18. plain views
  await viewShot('trash', '14-trash.png');
  await viewShot('history', '15-history.png');
  await viewShot('supervisorLog', '16-supervisor-log.png');
  await viewShot('diag', '17-diag.png');
  await viewShot('faq', '18-faq.png');

  // 19. lessons
  await viewShot('les', '19-lessons.png');
  // 20. book (first chapter open)
  await ev(`(function(){ showView('book'); return 'ok'; })()`);
  await sleep(700);
  await probe('book');
  await shot('20-book.png');
  // 21. quiz
  await viewShot('quiz', '21-quiz.png');

  // 22. settings dialog (supervisor)
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await probe('settingsDlg');
  await shot('22-settings.png');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);

  // 23. delivery drawer (check dNote textarea width)
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const dNote = await evj(`(function(){ var t=document.getElementById('dNote'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`);
  log('MEASURE dNote ' + JSON.stringify(dNote));
  await probe('deliveryDrawer');
  await shot('23-delivery-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // 24. user drawer (check uNote textarea width)
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const uNote = await evj(`(function(){ var t=document.getElementById('uNote'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`);
  log('MEASURE uNote ' + JSON.stringify(uNote));
  await probe('userDrawer');
  await shot('24-user-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // 25. ticket detail drawer (check tMsgText textarea width)
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openTicketDetail(tickets[0].id); return 'ok'; })()`);
  await sleep(800);
  const tMsg = await evj(`(function(){ var t=document.getElementById('tMsgText'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`);
  log('MEASURE tMsgText ' + JSON.stringify(tMsg));
  await probe('ticketDetail');
  await shot('25-ticket-detail.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // ticket new drawer textarea width (the reported narrow one)
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(700);
  const tDesc = await evj(`(function(){ var t=document.getElementById('tDesc'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`);
  log('MEASURE tDesc ' + JSON.stringify(tDesc));
  await shot('26-ticket-new-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during fix run (app)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('FIX-APP-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
}
async function portalRun() {
  const pw = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  const pev = code => pw.webContents.executeJavaScript(code);
  pw.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[portal console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  await pw.loadURL(SRV + '/portal');
  await sleep(2000);
  const pshot = async name => {
    await pev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await sleep(250);
    const img = await pw.capturePage();
    fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
    results.shots.push(name);
    log('SHOT ' + name);
  };
  await pshot('27-portal-login.png');
  await pev(`(function(){ document.getElementById('nid').value='1389296078'; document.getElementById('phone').value='2101'; document.getElementById('loginBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  const who = await pev(`(function(){ return document.getElementById('whoName').textContent; })()`);
  check('fix: portal login (Hossein Hamadani)', (who || '').indexOf('حسین') >= 0, 'who=' + who);
  await pshot('28-portal-list.png');
  await pev(`(function(){ document.getElementById('newCard').scrollIntoView(); window.scrollTo(0, document.getElementById('newCard').offsetTop - 20); return 'ok'; })()`);
  await sleep(500);
  const pDesc = JSON.parse(await pev(`(function(){ var t=document.getElementById('tDesc'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`));
  log('MEASURE portal tDesc ' + JSON.stringify(pDesc));
  await pshot('29-portal-new-ticket.png');
  await pw.close();
  check('no console errors during fix run (portal)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('FIX-PORTAL-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: visual-fix hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  try { await portalRun(); } catch (e) { log('PORTAL-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
