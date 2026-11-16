// v2 visual QA: presentation flows at 1914x1020, dark theme.
// Logs in as supervisor, visits the flows the user will present tomorrow,
// and captures PNGs for a human (eye) review. Also opens the ticket drawer,
// a server card, the global search, and the unified report dialog.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron visual-qa.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual');
const SHOTS = OUT + '/1914x1020';
const LOG = OUT + '/visual-console.log';
const JSON_OUT = OUT + '/visual-results.json';
// v2.13-SERVER-FIRST: the app works server-only now — connect before the
// logins (operator login and the mizito board need a server session).
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0 };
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
async function loginAs(user, pw, level) {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(600); // v2.25: 600ms like v224 (requireAdmin syncs first)
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  // v2.13-SERVER-FIRST: connect to the server before the login.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(500);
  check('visual: connected to the server before login', await ev(`(function(){ return store.online ? 'online' : 'offline'; })()`) === 'online', SRV);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('visual: supervisor login', sup.level === 'sup', JSON.stringify(sup));

  // 1. live dashboard
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(700);
  await shot('01-home-dashboard.png');

  // 2. users list (100 pilot users, paginated 25/page)
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  await shot('02-users-list.png');

  // 3. delivery list + open first delivery detail
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(700);
  await shot('03-delivery-list.png');
  await ev(`(function(){ openDelivDetail(deliveries[0].id); return 'ok'; })()`);
  await sleep(700);
  await shot('04-delivery-detail.png');
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(400);

  // 4. tickets: list + new-ticket drawer (the presentation flow)
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  await shot('05-tickets-list.png');
  await ev(`(function(){ var b=document.getElementById('ticketAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const tk = await evj(`(function(){ var d=document.querySelector('.drawer.open, aside.open'); return JSON.stringify({open: !!d, id: d ? d.id : ''}); })()`);
  check('visual: new-ticket drawer opens', tk.open === true, JSON.stringify(tk));
  await shot('06-ticket-new-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 5. servers + open first server card
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(700);
  await shot('07-servers-list.png');
  await ev(`(function(){ var el=document.querySelector('button[data-sact="detail"]'); if(el) el.click(); return 'ok'; })()`);
  await sleep(700);
  await shot('08-server-card.png');

  // 6. network equipment (close the server card drawer first)
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(700);
  await shot('09-netequip-list.png');

  // 7. global search
  await ev(`(function(){ var h=document.getElementById('headLookup'); h.value='لپ‌تاپ'; h.dispatchEvent(new Event('input', {bubbles:true})); return 'ok'; })()`);
  await sleep(800);
  await shot('10-global-search.png');

  // 8. unified report dialog (from the dashboard)
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(500);
  const rep = await evj(`(function(){ var b=[...document.querySelectorAll('button')].find(x=>x.textContent.indexOf('گزارش یکپارچه')>=0); if(!b) return JSON.stringify({found:false}); b.click(); return JSON.stringify({found:true}); })()`);
  await sleep(800);
  check('visual: unified report opens', rep.found === true, JSON.stringify(rep));
  await shot('11-unified-report.png');

  // 9. my tasks as an operator (fresh login)
  // NOTE: the unified report is a native <dialog>, not a drawer — closeDrawers() does not close it.
  await ev(`(function(){ var d=document.getElementById('reportDlg'); if(d && d.open) d.close(); closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  const op = await loginAs('1149495006', '1234', 'op'); // v2.25-REALISTIC-ROSTER: usernames are national IDs now
  check('visual: operator login for mytasks', op.level === 'op', JSON.stringify(op));
  await ev(`(function(){ showView('mytasks'); return 'ok'; })()`);
  await sleep(700);
  await shot('12-mytasks-operator.png');


  // 10. mizito board (supervisor again) + new-task drawer
  const supMz = await loginAs('supervisor', '1234', 'sup');
  await ev(`(function(){ showView('mizito'); return 'ok'; })()`);
  await sleep(700);
  await shot('13-mizito-board.png');
  await ev(`(function(){ var b=document.getElementById('mzTaskAddBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const mz = await evj(`(function(){ var d=document.querySelector('.drawer.open, aside.open'); return JSON.stringify({open: !!d, id: d ? d.id : '', cols: document.querySelectorAll('#mzBoard .mz-col').length, cards: document.querySelectorAll('#mzBoard .mz-card').length}); })()`);
  check('visual: mizito board renders 3 columns / 8 cards and the new-task drawer opens', supMz.level === 'sup' && mz.open === true && mz.id === 'taskDrawer' && mz.cols === 3 && mz.cards === 8, JSON.stringify({sup: supMz, mz: mz}));
  await shot('14-mizito-task-drawer.png');

  check('no console errors during visual run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('VISUAL-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: visual hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
