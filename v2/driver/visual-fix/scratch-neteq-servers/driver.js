// Electron check for VISUAL-FIX-v2.1 neteq (§9) + servers (§10) layout.
// Login pattern copied from ~/workspace/kb-app/v2/driver/visual-fix.js (loginAs).
// Usage: DISPLAY=:99 HTML=file:///home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-neteq-servers/built-test.html \
//   OUT=/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-neteq-servers \
//   ~/workspace/kb-app/electron/node_modules/.bin/electron driver.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = process.env.OUT || __dirname;
const HTML = process.env.HTML || ('file://' + OUT + '/built-test.html');
const PROFILE = OUT + '/profile-neteq-servers';
const SHOTS = OUT;
const LOG = OUT + '/neteq-servers-console.log';
const JSON_OUT = OUT + '/neteq-servers-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, checks: {} };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  results.checks[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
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
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
const tableInfo = (listSel, cardSel) => `(function(){
  var tbl = document.querySelector('${listSel}');
  if (tbl) tbl.scrollIntoView({ block: 'start' });
  var cards = Array.prototype.slice.call(document.querySelectorAll('${cardSel}')).map(function(el){
    return { label: (el.querySelector('.k-l')||{}).textContent || '', num: (el.querySelector('.k-n')||{}).textContent || '', active: el.classList.contains('active') };
  });
  var rows = document.querySelectorAll('${listSel} tbody tr');
  var vh = window.innerHeight;
  var visible = 0;
  rows.forEach(function(r){ var b = r.getBoundingClientRect(); if (b.top >= 0 && b.bottom <= vh + 1) visible++; });
  var heads = Array.prototype.slice.call(document.querySelectorAll('${listSel} thead th')).map(function(th){ return th.textContent; });
  return JSON.stringify({ cards: cards, rows: rows.length, visibleRows: visible, heads: heads, docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth });
})()`;
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // ---- §9 network equipment ----
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(700);
  const ne = await evj(tableInfo('#netEqList table', '#netEqTypeCards .kpi'));
  log('NETEQ ' + JSON.stringify(ne));
  check('neteq type cards = 9 (همه + 8 types with data)', ne.cards.length === 9, JSON.stringify(ne.cards));
  const neMap = {}; ne.cards.forEach(c => neMap[c.label] = c.num);
  check('neteq card counts (همه ۲۴، سوییچ ۸، رادیو ۴، رک ۳، سرور ۲، هاب ۲، روتر ۲، اکسس‌پوینت ۲، فایروال ۱)',
    neMap['همه'] === '۲۴' && neMap['سوییچ'] === '۸' && neMap['رادیو'] === '۴' && neMap['رک'] === '۳' &&
    neMap['سرور'] === '۲' && neMap['هاب'] === '۲' && neMap['روتر'] === '۲' && neMap['اکسس‌پوینت'] === '۲' && neMap['فایروال'] === '۱',
    JSON.stringify(neMap));
  check('neteq table rows = 24', ne.rows === 24, 'rows=' + ne.rows);
  check('neteq table headers', JSON.stringify(ne.heads) === JSON.stringify(['نام', 'نوع', 'سریال', 'شماره اموال', 'محل', 'وضعیت', 'عملیات']), JSON.stringify(ne.heads));
  check('neteq rows visible in one 1020px viewport (table scrolled to top) >= 15', ne.visibleRows >= 15, 'visible=' + ne.visibleRows + ' rows=' + ne.rows);
  check('neteq no horizontal overflow', ne.docSW <= ne.docCW, 'sw=' + ne.docSW + ' cw=' + ne.docCW);
  const neKpi = await evj(`(function(){ return JSON.stringify(Array.prototype.slice.call(document.querySelectorAll('#netEqKpis .kpi')).map(function(el){ return { l: (el.querySelector('.k-l')||{}).textContent, n: (el.querySelector('.k-n')||{}).textContent }; })); })()`);
  check('neteq summary KPIs intact (تجهیز ۲۴، فعال ۱۷، در انبار ۳، در تعمیر ۱، اسقاط‌شده ۳)',
    JSON.stringify(neKpi.map(x => x.l + ':' + x.n)) === JSON.stringify(['تجهیز:۲۴', 'فعال:۱۷', 'در انبار:۳', 'در تعمیر:۱', 'اسقاط‌شده:۳']), JSON.stringify(neKpi));
  await ev(`(function(){ window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(300);
  await shot('neteq.png');
  // click سوییچ card -> 8 rows, select synced, click again -> 24
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#netEqTypeCards .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'سوییچ'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  const neSw = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#netEqList tbody tr').length, sel: document.getElementById('netEqTypeSel').value, active: (document.querySelector('#netEqTypeCards .kpi.active .k-l')||{}).textContent || '' }); })()`);
  check('neteq click سوییچ card -> 8 rows + select synced', neSw.rows === 8 && neSw.sel === 'سوییچ' && neSw.active === 'سوییچ', JSON.stringify(neSw));
  await shot('neteq-switch.png');
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#netEqTypeCards .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'سوییچ'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  const neBack = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#netEqList tbody tr').length, sel: document.getElementById('netEqTypeSel').value }); })()`);
  check('neteq click سوییچ again -> back to 24 rows, filter cleared', neBack.rows === 24 && neBack.sel === '', JSON.stringify(neBack));
  // KPI regression: click فعال -> 17 rows, click again -> 24
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#netEqKpis .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'فعال'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  const neAct = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#netEqList tbody tr').length, sel: document.getElementById('netEqStatusSel').value }); })()`);
  check('neteq KPI فعال still filters -> 17 rows', neAct.rows === 17 && neAct.sel === 'active', JSON.stringify(neAct));
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#netEqKpis .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'فعال'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  // detail button still opens the form drawer
  await ev(`(function(){ document.querySelector('#netEqList [data-neact="detail"]').click(); return 'ok'; })()`);
  await sleep(700);
  const neDet = await evj(`(function(){ var d = document.getElementById('netEqDrawer'); return JSON.stringify({ drawerOpen: !!(d && (d.classList.contains('open') || getComputedStyle(d).display !== 'none')), title: (document.getElementById('netEqDrawerTitle')||{}).textContent || '' }); })()`);
  check('neteq row مشاهده opens drawer', neDet.drawerOpen, JSON.stringify(neDet));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- §10 servers ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(700);
  const sv = await evj(tableInfo('#serverList table', '#serverKindCards .kpi'));
  log('SERVERS ' + JSON.stringify(sv));
  check('server kind cards = 3 (همه/سرور/سامانه)', sv.cards.length === 3, JSON.stringify(sv.cards));
  const svMap = {}; sv.cards.forEach(c => svMap[c.label] = c.num);
  check('server kind card counts (همه ۲۰، سرور ۱۲، سامانه ۸)',
    svMap['همه'] === '۲۰' && svMap['سرور'] === '۱۲' && svMap['سامانه'] === '۸', JSON.stringify(svMap));
  check('server table rows = 20', sv.rows === 20, 'rows=' + sv.rows);
  check('server table headers', JSON.stringify(sv.heads) === JSON.stringify(['نام', 'نوع', 'وضعیت', 'واحد', 'IP / محل', 'عملیات']), JSON.stringify(sv.heads));
  check('server rows visible in one 1020px viewport (table scrolled to top) >= 15', sv.visibleRows >= 15, 'visible=' + sv.visibleRows + ' rows=' + sv.rows);
  check('server no horizontal overflow', sv.docSW <= sv.docCW, 'sw=' + sv.docSW + ' cw=' + sv.docCW);
  const svKpi = await evj(`(function(){ return JSON.stringify(Array.prototype.slice.call(document.querySelectorAll('#serverKpis .kpi')).map(function(el){ return { l: (el.querySelector('.k-l')||{}).textContent, n: (el.querySelector('.k-n')||{}).textContent }; })); })()`);
  check('server summary KPIs intact (سرور ۱۲، سامانه ۸، در دسترس ۸، قطع ۰، خارج از سرویس ۰)',
    JSON.stringify(svKpi.map(x => x.l + ':' + x.n)) === JSON.stringify(['سرور:۱۲', 'سامانه:۸', 'در دسترس:۸', 'قطع:۰', 'خارج از سرویس:۰']), JSON.stringify(svKpi));
  const svActs = await evj(`(function(){ var r = document.querySelector('#serverList tbody tr'); return JSON.stringify({ acts: Array.prototype.slice.call(r.querySelectorAll('[data-sact]')).map(function(b){ return b.dataset.sact + ':' + b.textContent; }), badge: (r.querySelector('.srv-badge')||{}).textContent || '' }); })()`);
  check('server row actions intact (detail/check/edit/retire) + status badge',
    JSON.stringify(svActs.acts) === JSON.stringify(['detail:مشاهده کارت', 'check:بررسی الان', 'edit:ویرایش', 'retire:خارج از سرویس']), JSON.stringify(svActs));
  await ev(`(function(){ window.scrollTo(0,0); return 'ok'; })()`);
  await sleep(300);
  await shot('servers.png');
  // click سامانه card -> 8 rows, select synced, click again -> 20
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#serverKindCards .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'سامانه'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  const svSys = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#serverList tbody tr').length, sel: document.getElementById('serverKindSel').value, active: (document.querySelector('#serverKindCards .kpi.active .k-l')||{}).textContent || '' }); })()`);
  check('server click سامانه card -> 8 rows + select synced', svSys.rows === 8 && svSys.sel === 'system' && svSys.active === 'سامانه', JSON.stringify(svSys));
  await shot('servers-system.png');
  await ev(`(function(){ var c = Array.prototype.slice.call(document.querySelectorAll('#serverKindCards .kpi')).find(function(el){ return (el.querySelector('.k-l')||{}).textContent === 'سامانه'; }); c.click(); return 'ok'; })()`);
  await sleep(500);
  const svBack = await evj(`(function(){ return JSON.stringify({ rows: document.querySelectorAll('#serverList tbody tr').length, sel: document.getElementById('serverKindSel').value }); })()`);
  check('server click سامانه again -> back to 20 rows, filter cleared', svBack.rows === 20 && svBack.sel === '', JSON.stringify(svBack));
  // detail button still opens the server detail drawer
  await ev(`(function(){ document.querySelector('#serverList [data-sact="detail"]').click(); return 'ok'; })()`);
  await sleep(700);
  const svDet = await evj(`(function(){ var d = document.getElementById('serverDetailDrawer') || document.querySelector('.drawer.open'); return JSON.stringify({ open: !!d }); })()`);
  check('server row مشاهده کارت opens detail drawer', svDet.open, JSON.stringify(svDet));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during run (app)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('NETEQ-SERVERS-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: driver hung over 180s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 180000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
