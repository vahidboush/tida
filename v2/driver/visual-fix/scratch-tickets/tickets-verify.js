// Tickets §11 + §12 verification for the patched scratch copy.
// Usage: DISPLAY=:99 HTML=file:///home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-tickets/built-test.html OUT=<dir> PROFILE=<dir> ./electron tickets-verify.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-tickets';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-tickets/built-test.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-tickets');
const SHOTS = OUT + '/shots';
const LOG = OUT + '/tickets-verify-console.log';
const JSON_OUT = OUT + '/tickets-verify-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, checks: {} };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  results.checks[name] = { ok, extra: extra === undefined ? '' : String(extra) };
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
const dumpTickets = () => evj(`(function(){
  var rows = Array.from(document.querySelectorAll('#ticketList tbody tr'));
  var regionCards = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).map(function(c){ return { label: (c.querySelector('.k-l')||{}).textContent, n: (c.querySelector('.k-n')||{}).textContent, active: c.classList.contains('active') }; });
  var statusCards = Array.from(document.querySelectorAll('#ticketStatusSummary .kpi')).map(function(c){ return { label: (c.querySelector('.k-l')||{}).textContent, n: (c.querySelector('.k-n')||{}).textContent, active: c.classList.contains('active') }; });
  var heads = Array.from(document.querySelectorAll('#ticketList thead th')).map(function(h){ return h.textContent.trim(); });
  var unitSel = document.getElementById('ticketUnitSel');
  return JSON.stringify({
    rows: rows.length,
    heads: heads,
    regionCards: regionCards,
    statusCards: statusCards,
    unitSelOptions: unitSel ? unitSel.options.length : -1,
    unitSelValue: unitSel ? unitSel.value : null,
    firstRows: rows.slice(0, 5).map(function(r){ return Array.from(r.querySelectorAll('td')).map(function(td){ return td.textContent.trim().replace(/\\s+/g, ' '); }); }),
    editBtns: document.querySelectorAll('#ticketList [data-tact="edit"]').length,
    emptyMsg: (document.querySelector('#ticketList .empty') || {}).textContent || ''
  });
})()`);
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);
  // seed building values (before any user edit)
  const bSeed = await evj(`(function(){ return JSON.stringify({ central: units.filter(function(u){ return u.b === 'شهرداری مرکز'; }).map(function(u){ return u.n; }), total: units.length }); })()`);
  check('seed b=شهرداری مرکز on 5 معاونت + حراست', bSeed.central.length === 6, JSON.stringify(bSeed));
  check('regionOfUnit maps central units + regions', await ev(`(function(){ return regionOfUnit('مالی و اقتصادی') === 'شهرداری مرکز' && regionOfUnit('حراست') === 'شهرداری مرکز' && regionOfUnit('منطقه ۲') === 'منطقه ۲' && regionOfUnit('خزانه‌داری') === 'خزانه‌داری' ? 'ok' : 'BAD'; })()`) === 'ok');

  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const d0 = await dumpTickets();
  log('DUMP0 ' + JSON.stringify(d0));
  check('region view: 7 cards', d0.regionCards.length === 7, JSON.stringify(d0.regionCards));
  const rc = {};
  d0.regionCards.forEach(c => { rc[c.label] = c.n; });
  check('region counts: منطقه ۲=۱، منطقه ۶=۱، شهرداری مرکز=۰', rc['منطقه ۲'] === '۱' && rc['منطقه ۶'] === '۱' && rc['شهرداری مرکز'] === '۰', JSON.stringify(rc));
  check('region counts: منطقه ۱/۳/۴/۵ = ۰', rc['منطقه ۱'] === '۰' && rc['منطقه ۳'] === '۰' && rc['منطقه ۴'] === '۰' && rc['منطقه ۵'] === '۰', JSON.stringify(rc));
  check('status summary: 5 cards', d0.statusCards.length === 5, JSON.stringify(d0.statusCards));
  const sc = {};
  d0.statusCards.forEach(c => { sc[c.label] = c.n; });
  check('status counts: باز=۸، در حال انجام=۵، حل‌شده=۱، بسته=۶ (auto-close sweep: 2 resolved older than 4 days close on load)', sc['باز'] === '۸' && sc['در حال انجام'] === '۵' && sc['حل‌شده'] === '۱' && sc['بسته'] === '۶', JSON.stringify(sc));
  check('table header has واحد / منطقه', d0.heads.indexOf('واحد / منطقه') >= 0, JSON.stringify(d0.heads));
  check('15 ticket rows on first load', d0.rows === 15, 'rows=' + d0.rows);
  check('unit select has options', d0.unitSelOptions > 20, 'options=' + d0.unitSelOptions);
  check('every row has an edit button', d0.editBtns === d0.rows && d0.rows > 0, 'editBtns=' + d0.editBtns);
  const slaCell = d0.firstRows.map(r => r[8]);
  log('SLA cells (first rows): ' + JSON.stringify(slaCell));
  check('SLA timer text present (ساعت/دقیقه مانده or —)', slaCell.some(x => /مانده|—/.test(x)), JSON.stringify(slaCell));
  check('unit cell shows unit + region', d0.firstRows.some(r => r[3] && r[3].length > 1), JSON.stringify(d0.firstRows.map(r => r[3])));
  await shot('30-tickets-overview.png');

  // click region card منطقه ۲ -> 1 row, click again -> all
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'منطقه ۲'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d1 = await dumpTickets();
  check('click منطقه ۲ -> 1 row + unit select synced', d1.rows === 1 && d1.unitSelValue === 'منطقه ۲', 'rows=' + d1.rows + ' sel=' + d1.unitSelValue);
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'منطقه ۲'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d1b = await dumpTickets();
  check('click منطقه ۲ again -> cleared, 15 rows', d1b.rows === 15, 'rows=' + d1b.rows);

  // click شهرداری مرکز -> 0 rows (no pilot open ticket from its units)
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'شهرداری مرکز'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d2 = await dumpTickets();
  check('click شهرداری مرکز -> 0 rows', d2.rows === 0, 'rows=' + d2.rows + ' empty=' + d2.emptyMsg);
  await shot('31-tickets-central-empty.png');
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'شهرداری مرکز'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);

  // org view: 22 cards; click مدیریت پسماند -> 2 rows
  await ev(`(function(){ document.getElementById('ticketRegionViewOrg').click(); return 'ok'; })()`);
  await sleep(700);
  const d3 = await dumpTickets();
  check('org view: 22 cards', d3.regionCards.length === 22, 'cards=' + d3.regionCards.length);
  await shot('32-tickets-org-view.png');
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'مدیریت پسماند'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d4 = await dumpTickets();
  const pc = {};
  d4.regionCards.forEach(c => { pc[c.label] = c.n; });
  check('org click مدیریت پسماند -> 2 rows', d4.rows === 2, 'rows=' + d4.rows + ' counts=' + JSON.stringify({ 'مدیریت پسماند': pc['مدیریت پسماند'], 'خزانه‌داری': pc['خزانه‌داری'], 'بازرسی': pc['بازرسی'] }));
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketRegionCards .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'مدیریت پسماند'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('ticketRegionViewRegion').click(); return 'ok'; })()`);
  await sleep(500);

  // status summary: حل‌شده -> 1 row (after the auto-close sweep); again -> cleared
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketStatusSummary .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'حل‌شده'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d5 = await dumpTickets();
  check('status حل‌شده -> 1 row', d5.rows === 1, 'rows=' + d5.rows);
  await ev(`(function(){ var c = Array.from(document.querySelectorAll('#ticketStatusSummary .kpi')).find(function(x){ return (x.querySelector('.k-l')||{}).textContent === 'حل‌شده'; }); if (c) c.click(); return 'ok'; })()`);
  await sleep(700);
  const d5b = await dumpTickets();
  check('status حل‌شده again -> cleared, 15 rows', d5b.rows === 15, 'rows=' + d5b.rows);

  // row edit button opens the detail drawer
  await ev(`(function(){ var b = document.querySelector('#ticketList [data-tact="edit"]'); if (b) b.click(); return 'ok'; })()`);
  await sleep(800);
  const det = await evj(`(function(){ var dr = document.getElementById('ticketDetailDrawer'); var open = dr && !dr.hidden && dr.classList.contains('open'); var st = document.getElementById('tDetailStatus'); return JSON.stringify({ drawerOpenClass: dr ? dr.className : null, hasStatusSel: !!st, title: (document.getElementById('ticketDetailTitle')||{}).textContent || '' }); })()`);
  check('row edit opens detail drawer', det.hasStatusSel === true, JSON.stringify(det));
  await shot('33-ticket-detail-from-edit.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // units dialog: building input present (add + edit rows)
  await ev(`(function(){ document.getElementById('unitsMgrBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const ud = await evj(`(function(){ var d = document.getElementById('unitsDlg'); var addB = document.getElementById('newUnitBuilding'); var rows = Array.from(document.querySelectorAll('#unitsList .unit-row')).length; return JSON.stringify({ dlgOpen: !!(d && d.open), addBuildingInput: !!addB, rows: rows }); })()`);
  check('units dialog has building input', ud.dlgOpen && ud.addBuildingInput, JSON.stringify(ud));
  // open one edit row (حراست) and check the building input value
  await ev(`(function(){ var rows = Array.from(document.querySelectorAll('#unitsList .unit-row')); var r = rows.find(function(x){ return (x.textContent||'').indexOf('حراست') >= 0; }); if (r) { var b = r.querySelector('[data-uact="rename"]'); if (b) b.click(); } return 'ok'; })()`);
  await sleep(700);
  const ue = await evj(`(function(){ var inp = document.querySelector('#unitsList .u-edit-building'); return JSON.stringify({ found: !!inp, value: inp ? inp.value : null }); })()`);
  check('edit row shows building شهرداری مرکز for حراست', ue.found && ue.value === 'شهرداری مرکز', JSON.stringify(ue));
  await shot('34-units-dialog-building.png');
  await ev(`(function(){ var d = document.getElementById('unitsDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during tickets run (app)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('TICKETS-VERIFY-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: tickets verify hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
