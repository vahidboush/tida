// Re-verify pass after VISUAL-FIX-v2.1 patches: dashboard live grid,
// KPI rows, server detail host/IP, drawer textarea widths, settings scope labels.
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron visual-fix2.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-visual-fix2');
const SHOTS = OUT + '/1914x1020-fix2';
const LOG = OUT + '/visual-fix2-console.log';
const JSON_OUT = OUT + '/visual-fix2-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, measures: {}, overflow: [] };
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
async function measure(id) {
  const m = await evj(`(function(){ var t=document.getElementById('${id}'); if(!t) return JSON.stringify({found:false}); var r=t.getBoundingClientRect(); return JSON.stringify({found:true, w: Math.round(r.width), x: Math.round(r.x)}); })()`);
  results.measures[id] = m;
  log('MEASURE ' + id + ' ' + JSON.stringify(m));
  return m;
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
        bad.push({ tag: el.tagName, cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : String(el.className)).slice(0, 60), id: el.id || '', sw: el.scrollWidth, cw: el.clientWidth, text: (el.textContent || '').trim().slice(0, 50) });
        if (bad.length >= 8) break;
      }
    }
    return JSON.stringify({ view: ${J(viewName)}, docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth, bad: bad });
  })()`);
  results.overflow.push(r);
  log('OVERFLOW ' + viewName + ' docSW=' + r.docSW + ' docCW=' + r.docCW + ' bad=' + r.bad.length + (r.bad.length ? ' ' + JSON.stringify(r.bad) : ''));
  return r;
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  check('fix2: supervisor login', (await ev(`(function(){ return admin.level; })()`)) === 'sup');

  // 1. dashboard live grid: 6 cards, single row
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(800);
  const live = await evj(`(function(){
    var g = document.querySelector('.live-grid');
    if (!g) return JSON.stringify({found:false});
    var cards = Array.from(g.children);
    var rows = {};
    cards.forEach(c => { var y = Math.round(c.getBoundingClientRect().top); rows[y] = (rows[y] || 0) + 1; });
    var cs = getComputedStyle(g);
    return JSON.stringify({ found: true, cards: cards.length, cols: cs.gridTemplateColumns.split(' ').length, rowCount: Object.keys(rows).length, rowSizes: Object.values(rows) });
  })()`);
  log('LIVE-GRID ' + JSON.stringify(live));
  check('fix2: live grid 6 cards in one row', live.found && live.cards === 6 && live.rowCount === 1, JSON.stringify(live));
  await probe('home');
  await shot('f2-01-dashboard.png');

  // 2. tickets KPI row fills the row
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  const kpi = await evj(`(function(){
    var row = document.querySelector('#view-tickets .kpi-row');
    if (!row) return JSON.stringify({found:false});
    var cards = Array.from(row.children);
    var leftmost = Math.min.apply(null, cards.map(c => c.getBoundingClientRect().left));
    var rr = row.getBoundingClientRect();
    return JSON.stringify({ cards: cards.length, rowW: Math.round(rr.width), leftmost: Math.round(leftmost), rowLeft: Math.round(rr.left), gap: Math.round(leftmost - rr.left) });
  })()`);
  log('KPI-TICKETS ' + JSON.stringify(kpi));
  check('fix2: tickets KPI row fills width (gap<=10px)', kpi.cards >= 5 && kpi.gap <= 10, JSON.stringify(kpi));
  await probe('tickets');
  await shot('f2-02-tickets.png');

  // 3. ticket new drawer textarea width
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const tDesc = await measure('tDesc');
  check('fix2: tDesc textarea full drawer width (>=380px)', tDesc.found && tDesc.w >= 380, JSON.stringify(tDesc));
  await shot('f2-03-ticket-new-drawer.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 4. ticket detail drawer: tMsgText + tDetailSolution widths
  await ev(`(function(){ openTicketDetail(tickets[0].id); return 'ok'; })()`);
  await sleep(800);
  const tMsg = await measure('tMsgText');
  const tSol = await measure('tDetailSolution');
  check('fix2: tMsgText textarea wide (>=480px, wide drawer)', tMsg.found && tMsg.w >= 480, JSON.stringify(tMsg));
  check('fix2: tDetailSolution textarea wide (>=480px)', tSol.found && tSol.w >= 480, JSON.stringify(tSol));
  await shot('f2-04-ticket-detail.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 5. servers KPI + server detail host/IP for empty-host server
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(700);
  const kpiS = await evj(`(function(){
    var row = document.querySelector('#view-servers .kpi-row');
    if (!row) return JSON.stringify({found:false});
    var cards = Array.from(row.children);
    var leftmost = Math.min.apply(null, cards.map(c => c.getBoundingClientRect().left));
    var rr = row.getBoundingClientRect();
    return JSON.stringify({ cards: cards.length, gap: Math.round(leftmost - rr.left) });
  })()`);
  log('KPI-SERVERS ' + JSON.stringify(kpiS));
  check('fix2: servers KPI row fills width', kpiS.cards >= 3 && kpiS.gap <= 10, JSON.stringify(kpiS));
  await shot('f2-05-servers.png');
  const emptyHost = await evj(`(function(){
    var s = servers.find(x => !x.host && x.port);
    if (!s) return JSON.stringify({found:false, total: servers.length});
    openServerDetail(s.id);
    return JSON.stringify({found:true, name: s.name, port: s.port});
  })()`);
  log('EMPTY-HOST-SERVER ' + JSON.stringify(emptyHost));
  await sleep(800);
  const hostCell = await evj(`(function(){
    var dd = Array.from(document.querySelectorAll('#serverDetailBody dt')).find(d => d.textContent.indexOf('هاست') >= 0);
    if (!dd) return JSON.stringify({found:false});
    return JSON.stringify({ text: dd.nextElementSibling.textContent.trim() });
  })()`);
  log('HOST-CELL ' + JSON.stringify(hostCell));
  check('fix2: empty-host server shows plain — (no :port)', emptyHost.found && hostCell.text === '—', JSON.stringify(hostCell));
  await shot('f2-06-server-detail.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 6. netequip KPI row
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(700);
  const kpiN = await evj(`(function(){
    var row = document.querySelector('#view-netequip .kpi-row');
    if (!row) return JSON.stringify({found:false});
    var cards = Array.from(row.children);
    var leftmost = Math.min.apply(null, cards.map(c => c.getBoundingClientRect().left));
    var rr = row.getBoundingClientRect();
    return JSON.stringify({ cards: cards.length, gap: Math.round(leftmost - rr.left) });
  })()`);
  log('KPI-NETEQUIP ' + JSON.stringify(kpiN));
  check('fix2: netequip KPI row fills width', kpiN.cards >= 3 && kpiN.gap <= 10, JSON.stringify(kpiN));
  await shot('f2-07-netequip.png');

  // 7. trash summary KPI row
  await ev(`(function(){ showView('trash'); return 'ok'; })()`);
  await sleep(700);
  const kpiT = await evj(`(function(){
    var row = document.querySelector('#view-trash .kpi-row');
    if (!row) return JSON.stringify({found:false});
    var cards = Array.from(row.children);
    var leftmost = Math.min.apply(null, cards.map(c => c.getBoundingClientRect().left));
    var rr = row.getBoundingClientRect();
    return JSON.stringify({ cards: cards.length, gap: Math.round(leftmost - rr.left) });
  })()`);
  log('KPI-TRASH ' + JSON.stringify(kpiT));
  check('fix2: trash KPI row fills width', kpiT.cards >= 2 && kpiT.gap <= 10, JSON.stringify(kpiT));
  await shot('f2-08-trash.png');

  // 8. delivery drawer dNote width
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  let dNote = await measure('dNote');
  for (let i = 0; i < 6 && (!dNote.found || dNote.x < 0); i++) { await sleep(500); dNote = await measure('dNote'); }
  check('fix2: dNote textarea full drawer width (>=380px)', dNote.found && dNote.w >= 380, JSON.stringify(dNote));
  await shot('f2-09-delivery-drawer.png');
  await sleep(1200);
  await shot('f2-09b-delivery-drawer-delayed.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 9. user drawer uNote width
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  let uNote = await measure('uNote');
  for (let i = 0; i < 6 && (!uNote.found || uNote.x < 0); i++) { await sleep(500); uNote = await measure('uNote'); }
  check('fix2: uNote textarea full drawer width (>=380px)', uNote.found && uNote.w >= 380, JSON.stringify(uNote));
  await shot('f2-10-user-drawer.png');
  await sleep(1200);
  await shot('f2-10b-user-drawer-delayed.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // 10. settings dialog: expand first roster scope details, check labels
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ var d = document.querySelector('#serverDlg details.meta'); if (d) d.open = true; return 'ok'; })()`);
  await sleep(500);
  const scopeLbl = await evj(`(function(){
    var d = document.querySelector('#serverDlg details.meta');
    if (!d) return JSON.stringify({found:false});
    var labs = Array.from(d.querySelectorAll('label'));
    var clipped = labs.filter(l => l.scrollWidth > l.clientWidth + 1).map(l => ({ text: l.textContent.trim().slice(0, 40), sw: l.scrollWidth, cw: l.clientWidth }));
    var vis = labs.map(l => { var r = l.getBoundingClientRect(); return { text: l.textContent.trim().slice(0, 30), w: Math.round(r.width) }; });
    return JSON.stringify({ labels: labs.length, clipped: clipped, sample: vis.slice(0, 3) });
  })()`);
  log('SCOPE-LABELS ' + JSON.stringify(scopeLbl));
  check('fix2: settings scope labels not clipped', scopeLbl.labels > 0 && scopeLbl.clipped.length === 0, JSON.stringify(scopeLbl));
  await shot('f2-11-settings-scopes.png');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during fix2 run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('FIX2-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: visual-fix2 hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
