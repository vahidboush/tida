// Fonts audit: for one viewport (W/H env), loop zooms 0.8/1.0/1.25/1.5 and sample
// computed font-family/size/weight/line-height for same-type elements in each main
// view, so cross-view inconsistencies (and zoom scaling) can be compared.
// Usage: DISPLAY=:99 W=1366 H=768 PROFILE=... HTML=... OUT=... ./electron fonts-audit.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1366', 10);
const H = parseInt(process.env.H || '768', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-fonts-' + W + 'x' + H);
const SHOTS = OUT + '/fonts-' + W + 'x' + H;
const LOG = OUT + '/fonts-audit-' + W + 'x' + H + '.log';
const JSON_OUT = OUT + '/fonts-audit-' + W + 'x' + H + '.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
const ZOOMS = [0.8, 1.0, 1.25, 1.5];
const VIEWS = ['home', 'users', 'delivery', 'tickets', 'servers', 'netequip', 'faq', 'les', 'book', 'quiz', 'mytasks'];
const SELS = [
  ['body', 'body'],
  ['pageTitle', '#pageTitle'],
  ['cardTitleH2', '.view.on .card h2, .view.on h2'],
  ['cardTitleH3', '.view.on .card h3, .view.on h3'],
  ['th', '.view.on table th'],
  ['td', '.view.on table td'],
  ['input', '.view.on input[type=text], .view.on input:not([type]), .view.on input[type=search]'],
  ['select', '.view.on select'],
  ['textarea', '.drawer-body textarea, .view.on textarea'],
  ['btn', '.view.on .btn'],
  ['btnSm', '.view.on .btn-sm'],
  ['label', '.view.on label'],
  ['kpiNum', '.view.on .kpi .k-n'],
  ['kpiLbl', '.view.on .kpi .k-l'],
  ['meta', '.view.on .meta'],
  ['chip', '.view.on .chip'],
  ['pill', '.view.on .label'],
  ['sidebarItem', '.sidebar-menu li button'],
  ['statNum', '.view.on .snipe-stat .num'],
  ['statLbl', '.view.on .snipe-stat .lbl'],
  ['liveNum', '.view.on .live-card .lc-n'],
  ['liveLbl', '.view.on .live-card .lc-l'],
  ['drawerTitle', '.drawer-head h3'],
  ['dialogTitle', 'dialog h3, dialog h2']
];
const results = { viewport: W + 'x' + H, zooms: {} };
async function sample(viewName, zoom) {
  const r = await evj(`(function(){
    var out = {};
    var sels = ${J(SELS)};
    sels.forEach(function(pair) {
      var key = pair[0], sel = pair[1];
      var el = document.querySelector(sel);
      if (!el) { out[key] = null; return; }
      var cs = getComputedStyle(el);
      out[key] = { fam: cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim(), size: parseFloat(cs.fontSize), weight: cs.fontWeight, lh: cs.lineHeight, text: (el.textContent || el.value || '').trim().slice(0, 30) };
    });
    // horizontal overflow at this zoom
    var de = document.documentElement;
    out.__overflow = { docSW: de.scrollWidth, docCW: de.clientWidth, hOverflow: de.scrollWidth > de.clientWidth + 1 };
    return JSON.stringify(out);
  })()`);
  return r;
}
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  log('LEVEL ' + await ev(`(function(){ return admin.level; })()`));
  for (const z of ZOOMS) {
    await win.webContents.setZoomFactor(z);
    await sleep(600);
    results.zooms[String(z)] = {};
    for (const v of VIEWS) {
      await ev(`(function(){ showView('${v}'); return 'ok'; })()`);
      await sleep(650);
      const s = await sample(v, z);
      results.zooms[String(z)][v] = s;
      const ov = s.__overflow;
      log(`SAMPLE z=${z} view=${v} hOverflow=${ov.hOverflow} docSW=${ov.docSW} docCW=${ov.docCW} body=${s.body ? s.body.size + 'px/' + s.body.fam + '/' + s.body.weight : '-'} title=${s.pageTitle ? s.pageTitle.size + 'px/' + s.pageTitle.weight : '-'} td=${s.td ? s.td.size + 'px/' + s.td.fam : '-'} input=${s.input ? s.input.size + 'px/' + s.input.fam : '-'} btn=${s.btn ? s.btn.size + 'px/' + s.btn.fam : '-'}`);
      if ((z === 1.5 || z === 0.8) && (v === 'home' || v === 'tickets')) {
        await shot(`z${String(z).replace('.', '_')}-${v}.png`);
      }
    }
    // drawer sample at this zoom (ticket new drawer)
    await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
    await sleep(500);
    await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
    await sleep(700);
    const d = await sample('ticketDrawer', z);
    results.zooms[String(z)].ticketDrawer = d;
    log(`SAMPLE z=${z} view=ticketDrawer textarea=${d.textarea ? d.textarea.size + 'px/' + d.textarea.fam : '-'} input=${d.input ? d.input.size + 'px/' + d.input.fam : '-'} btn=${d.btn ? d.btn.size + 'px/' + d.btn.fam : '-'} drawerTitle=${d.drawerTitle ? d.drawerTitle.size + 'px/' + d.drawerTitle.weight : '-'}`);
    await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
    await sleep(300);
  }
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('FONTS-AUDIT-DONE ' + W + 'x' + H);
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: fonts-audit hung — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 420000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
