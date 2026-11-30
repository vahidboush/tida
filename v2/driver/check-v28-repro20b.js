// repro20: minimal .anote coverage probe in the NEW-USER form (v27-46b).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || __dirname; // v2.78-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const LOG = OUT + '/v28repro20b-console.log';
const HTML = process.env.HTML || ('file://' + __dirname + '/../work/built-v2.html'); // v2.78-AUDIT: was hardcoded kb-app path (gone on fresh clone)
const SRV = 'http://127.0.0.1:3323';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', OUT + '/profile-v28repro20b');
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
async function main() {
  await app.whenReady();
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('render-process-gone', (e, d) => { log('RENDERER-GONE ' + JSON.stringify(d)); });
  await win.loadURL(HTML);
  await sleep(2000);
  await ev(`(function(){ store.setServerUrl('${SRV}'); return store.init(); })()`);
  await sleep(1200);
  // direct sup login (no UI click): verify + unlock + derive + unlockCache
  const vr = await evj(`(async function(){ const r = await admin.verifyPassword('1234'); admin.unlock('sup', 'سرپرست', r.token || null, { roleId: 'role-sup', username: 'supervisor' }); await kbCache.deriveAndSet('1234'); await kbCache.unlockCache(); return JSON.stringify({ ok: r.ok, level: admin.level }); })()`);
  log('REPRO20 login: ' + JSON.stringify(vr));
  await sleep(800);
  // close any open admin dialog left by the direct login (the UI login closes it; direct calls do not)
  const dlgState = await evj(`(function(){ var d = document.getElementById('adminDlg'); var wasOpen = !!(d && d.open); try { if (d && d.open) d.close(); } catch(e){} try { if (typeof closeAdminDlg === 'function') closeAdminDlg(); } catch(e){} var d2 = document.getElementById('adminDlg'); return JSON.stringify({ wasOpen: wasOpen, nowOpen: !!(d2 && d2.open) }); })()`);
  log('REPRO20 dialog: ' + JSON.stringify(dlgState));
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const formState = await evj(`(function(){ var w = document.getElementById('userAccessesWrap'); var b = document.getElementById('userAblaghBtn'); return JSON.stringify({ wrapHidden: !!w && w.style.display === 'none', ablaghBtnExists: !!b, ablaghVisible: b ? (b.style.display !== 'none' && b.offsetParent !== null) : false }); })()`);
  log('REPRO20 form: ' + JSON.stringify(formState));
  await ev(`(function(){ document.getElementById('uAccessToggle').click(); return 'ok'; })()`);
  await sleep(600);
  const probe = await evj(`(function(){
    var inp = document.querySelector('#userAccesses .anote');
    if (!inp) return JSON.stringify({ found: false });
    inp.scrollIntoView({ block: 'center' });
    inp.focus();
    var r = inp.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var el = document.elementFromPoint(cx, cy);
    function info(e){ if (!e) return null; var b = e.getBoundingClientRect(); var cs = getComputedStyle(e); return { tag: e.tagName, cls: String(e.className), id: e.id, rect: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], pos: cs.position, z: cs.zIndex }; }
    var chain = []; var cur = el; for (var i = 0; i < 6 && cur; i++) { chain.push(info(cur)); cur = cur.parentElement; }
    var row = inp.closest('.arow');
    var rowInfo = null;
    if (row) { var badges = row.querySelectorAll('.sugg-badge, .ablagh-stamp'); rowInfo = { rowCls: String(row.className), childCount: row.children.length, children: Array.prototype.map.call(row.children, function(c){ return c.tagName + '.' + String(c.className); }), badges: badges.length }; }
    return JSON.stringify({ found: true, hit: el === inp, inputRect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], point: [Math.round(cx), Math.round(cy)], topEl: info(el), chain: chain, row: rowInfo, inputCls: String(inp.className), inputParentCls: inp.parentElement ? String(inp.parentElement.className) : '' });
  })()`);
  log('REPRO20 anote probe: ' + JSON.stringify(probe));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT + '/shots/46b-v28-anote.png', img.toPNG());
  log('REPRO20 shot saved: shots/46b-v28-anote.png');
  app.quit();
}
app.whenReady().then(main);
