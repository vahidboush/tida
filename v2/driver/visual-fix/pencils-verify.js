// Pencils verification pass (PENCILS-v1, §5): supervisor in-place edit pencils.
// Against the SCRATCH server on 3391 (patched copy only — never 3323).
// Supervisor 1914x1020, dark theme; then an operator login for the gate checks.
// Usage: DISPLAY=:99 HTML=http://127.0.0.1:3391/ OUT=... ./electron pencils-verify.js --no-sandbox
// (electron binary: ~/workspace/kb-app/v2/electron/node_modules/.bin/electron)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/pencils';
const HTML = process.env.HTML || 'http://127.0.0.1:3391/';
const PROFILE = process.env.PROFILE || (OUT + '/profile-pencils-verify');
const SHOTS = OUT + '/shots';
const LOG = OUT + '/pencils-verify.log';
const JSON_OUT = OUT + '/pencils-verify-results.json';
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
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.addEventListener('error', e => { window.__errs = window.__errs || []; window.__errs.push(String(e.message)); }); return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login: supervisor', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // ---- tickets: row edit pencil opens the detail drawer ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const tEdit = await evj(`(function(){ var b=document.querySelectorAll('#ticketList [data-tact="edit"]'); return JSON.stringify({n:b.length}); })()`);
  check('tickets: row edit pencil present (sup)', tEdit.n > 0, JSON.stringify(tEdit));
  await shot('01-tickets-sup.png');
  const tOpen = await evj(`(function(){ var b=document.querySelector('#ticketList [data-tact="edit"]'); if(!b) return JSON.stringify({clicked:false}); b.click(); return JSON.stringify({clicked:true}); })()`);
  await sleep(700);
  const tDrawer = await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); var body=document.getElementById('ticketDetailBody'); return JSON.stringify({open: d && d.classList.contains('open'), bodyLen: body ? body.innerHTML.length : -1, title: (document.getElementById('ticketDetailTitle')||{}).textContent || ''}); })()`);
  check('tickets: row pencil opens ticket detail drawer', tOpen.clicked && tDrawer.open && tDrawer.bodyLen > 100, JSON.stringify(tDrawer));
  await shot('02-ticket-detail.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- users: status filter pencil opens editor; save refreshes the filter ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  const uPen = await evj(`(function(){ var p=document.getElementById('userStatusPencil'); return JSON.stringify({found: !!p, visible: p ? getComputedStyle(p).display !== 'none' : false}); })()`);
  check('users: status filter pencil visible (sup)', uPen.found && uPen.visible, JSON.stringify(uPen));
  await ev(`(function(){ document.getElementById('userStatusPencil').click(); return 'ok'; })()`);
  await sleep(600);
  const uDlg = await evj(`(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({open: d ? d.open : false, title: (document.getElementById('adminDlgTitle')||{}).textContent || ''}); })()`);
  check('users: pencil opens user-status editor', uDlg.open && uDlg.title.indexOf('وضعیت') >= 0, JSON.stringify(uDlg));
  await ev(`(function(){ document.getElementById('usName').value='تست‌مداد'; document.getElementById('usSave').click(); return 'ok'; })()`);
  await sleep(800);
  const uRef = await evj(`(function(){ var sel=document.getElementById('userStatusSel'); var opts=sel ? Array.from(sel.options).map(o=>o.value) : []; return JSON.stringify({dlgOpen: document.getElementById('adminDlg').open, hasNew: opts.indexOf('تست‌مداد') >= 0, n: opts.length}); })()`);
  check('users: after editor close, status filter rebuilt incl. new status', !uRef.dlgOpen && uRef.hasNew, JSON.stringify(uRef));
  await shot('03-users-pencil.png');

  // ---- tickets: category filter pencil ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const cPen = await evj(`(function(){ var p=document.getElementById('ticketCatPencil'); return JSON.stringify({found: !!p, visible: p ? getComputedStyle(p).display !== 'none' : false}); })()`);
  check('tickets: category filter pencil visible (sup)', cPen.found && cPen.visible, JSON.stringify(cPen));
  await ev(`(function(){ document.getElementById('ticketCatPencil').click(); return 'ok'; })()`);
  await sleep(600);
  const cDlg = await evj(`(function(){ var d=document.getElementById('adminDlg'); return JSON.stringify({open: d ? d.open : false, title: (document.getElementById('adminDlgTitle')||{}).textContent || ''}); })()`);
  check('tickets: pencil opens ticket-category editor', cDlg.open && cDlg.title.indexOf('دسته تیکت') >= 0, JSON.stringify(cDlg));
  await ev(`(function(){ document.getElementById('catCancel').click(); return 'ok'; })()`);
  await sleep(600);
  const cRef = await evj(`(function(){ var sel=document.getElementById('ticketCatSel'); return JSON.stringify({dlgOpen: document.getElementById('adminDlg').open, n: sel ? sel.options.length : -1}); })()`);
  check('tickets: after editor close, category filter rebuilt', !cRef.dlgOpen && cRef.n >= 7, JSON.stringify(cRef));

  // ---- servers: unit filter pencil -> units dialog -> edit mode links block ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const sPen = await evj(`(function(){ var p=document.getElementById('serverUnitPencil'); return JSON.stringify({found: !!p, visible: p ? getComputedStyle(p).display !== 'none' : false}); })()`);
  check('servers: unit filter pencil visible (sup)', sPen.found && sPen.visible, JSON.stringify(sPen));
  await ev(`(function(){ document.getElementById('serverUnitPencil').click(); return 'ok'; })()`);
  await sleep(700);
  const sDlg = await evj(`(function(){ var d=document.getElementById('unitsDlg'); return JSON.stringify({open: d ? d.open : false, rows: document.querySelectorAll('#unitsList [data-uact="rename"]').length}); })()`);
  check('servers: pencil opens units dialog', sDlg.open && sDlg.rows > 0, JSON.stringify(sDlg));
  await ev(`(function(){ var b=document.querySelector('#unitsList [data-uact="rename"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const links = await evj(`(function(){ var b=document.querySelector('#unitsList .unit-links'); if(!b) return JSON.stringify({found:false}); var t=b.textContent; return JSON.stringify({found:true, users: t.indexOf('کاربران')>=0, roster: t.indexOf('راهبرهای پوشش‌دهنده')>=0, servers: t.indexOf('سرورها')>=0, rr: t.indexOf('نوبت چرخشی')>=0, ad: t.indexOf('نگاشت AD')>=0, postNote: t.indexOf('قالب دسترسی')>=0, scopeBoxes: b.querySelectorAll('.u-scope').length, userLinks: b.querySelectorAll('[data-uact="openuser"]').length, serverLinks: b.querySelectorAll('[data-uact="openserver"]').length, rrBtn: !!b.querySelector('[data-uact="rrreset"]')}); })()`);
  check('units editor: connections block shown in edit mode', links.found && links.users && links.roster && links.servers && links.rr && links.ad && links.postNote, JSON.stringify(links));
  check('units editor: scope checkboxes + user/server links present', links.scopeBoxes > 0 && links.userLinks >= 0 && links.rrBtn, JSON.stringify({ scopeBoxes: links.scopeBoxes, userLinks: links.userLinks, serverLinks: links.serverLinks }));
  await shot('04-units-links.png');
  // scope checkbox toggle: flip one enabled box, verify roster scopes change, flip back
  const scopeFlip = await evj(`(function(){ var boxes=Array.from(document.querySelectorAll('#unitsList .u-scope')).filter(c=>!c.disabled); if(!boxes.length) return JSON.stringify({done:false, why:'no enabled boxes'}); var cb=boxes[0]; var rid=cb.dataset.rid; var before=(admin.roster.find(r=>r.id===rid)||{}).scopes||[]; var was=cb.checked; cb.click(); return JSON.stringify({done:true, rid: rid, was: was, before: before}); })()`);
  await sleep(900);
  const scopeAfter = await evj(`(function(){ var r=admin.roster.find(x=>x.id===${J(scopeFlip.rid || '')}); var cb=document.querySelector('#unitsList .u-scope[data-rid="${scopeFlip.rid || ''}"]'); return JSON.stringify({scopes: r ? (r.scopes||[]) : null, checked: cb ? cb.checked : null}); })()`);
  let scopeOk = false;
  if (scopeFlip.done) {
    const name = await evj(`(function(){ return JSON.stringify({unit: (units[editingUnitIdx]||{}).n || ''}); })()`);
    const hadBefore = (scopeFlip.before || []).indexOf(name.unit) >= 0;
    scopeOk = scopeAfter.checked === !scopeFlip.was && ((scopeAfter.scopes || []).indexOf(name.unit) >= 0) === !hadBefore;
    check('units editor: scope checkbox toggles roster coverage', scopeOk, JSON.stringify({ was: scopeFlip.was, hadBefore, after: scopeAfter, unit: name.unit }));
    // flip back to restore
    await ev(`(function(){ var cb=document.querySelector('#unitsList .u-scope[data-rid="${scopeFlip.rid}"]'); if(cb) cb.click(); return 'ok'; })()`);
    await sleep(700);
  } else {
    check('units editor: scope checkbox toggles roster coverage', false, JSON.stringify(scopeFlip));
  }
  await ev(`(function(){ document.getElementById('closeUnitsBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const sRef = await evj(`(function(){ var sel=document.getElementById('serverUnitSel'); return JSON.stringify({dlgOpen: document.getElementById('unitsDlg').open, n: sel ? sel.options.length : -1}); })()`);
  check('servers: after units dialog close, unit filter rebuilt', !sRef.dlgOpen && sRef.n >= 1, JSON.stringify(sRef));

  // ---- netequip: unit filter pencil ----
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(900);
  const nPen = await evj(`(function(){ var p=document.getElementById('netEqUnitPencil'); return JSON.stringify({found: !!p, visible: p ? getComputedStyle(p).display !== 'none' : false}); })()`);
  check('netequip: unit filter pencil visible (sup)', nPen.found && nPen.visible, JSON.stringify(nPen));
  await ev(`(function(){ document.getElementById('netEqUnitPencil').click(); return 'ok'; })()`);
  await sleep(700);
  const nDlg = await evj(`(function(){ var d=document.getElementById('unitsDlg'); return JSON.stringify({open: d ? d.open : false}); })()`);
  check('netequip: pencil opens units dialog', nDlg.open, JSON.stringify(nDlg));
  await ev(`(function(){ document.getElementById('closeUnitsBtn').click(); return 'ok'; })()`);
  await sleep(500);

  // ---- FAQ: row pencil opens the entry editor ----
  await ev(`(function(){ showView('faq'); return 'ok'; })()`);
  await sleep(900);
  const fPen = await evj(`(function(){ var b=document.querySelectorAll('.entry-row button[data-act="edit"]'); return JSON.stringify({n: b.length}); })()`);
  check('faq: row pencil present (sup)', fPen.n > 0, JSON.stringify(fPen));
  await ev(`(function(){ var b=document.querySelector('.entry-row button[data-act="edit"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const fDlg = await evj(`(function(){ var d=document.getElementById('dlg'); return JSON.stringify({open: d ? d.open : false, title: (document.getElementById('dlgTitle')||{}).textContent || ''}); })()`);
  check('faq: row pencil opens entry editor', fDlg.open && fDlg.title.indexOf('ویرایش') === 0, JSON.stringify(fDlg));
  await shot('05-faq-pencil.png');
  await ev(`(function(){ document.getElementById('cancelBtn').click(); return 'ok'; })()`);
  await sleep(500);

  // ---- lessons: accordion-head pencil opens the lesson editor ----
  await ev(`(function(){ showView('les'); return 'ok'; })()`);
  await sleep(900);
  const lPen = await evj(`(function(){ var b=document.querySelectorAll('.acc-head span[data-act="edit"]'); return JSON.stringify({n: b.length}); })()`);
  check('lessons: accordion-head pencil present (sup)', lPen.n > 0, JSON.stringify(lPen));
  await ev(`(function(){ var b=document.querySelector('.acc-head span[data-act="edit"]'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  const lDlg = await evj(`(function(){ var d=document.getElementById('dlg'); return JSON.stringify({open: d ? d.open : false, title: (document.getElementById('dlgTitle')||{}).textContent || ''}); })()`);
  check('lessons: head pencil opens lesson editor', lDlg.open && lDlg.title.indexOf('ویرایش') === 0, JSON.stringify(lDlg));
  await ev(`(function(){ document.getElementById('cancelBtn').click(); return 'ok'; })()`);
  await sleep(500);

  // ---- operator: pencils must NOT be visible ----
  const op = await loginAs('وحید اصفهانی', '1234', 'op');
  check('login: operator (roster, role-op)', op.level === 'op', JSON.stringify(op));
  await sleep(500);
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(900);
  const opT = await evj(`(function(){ return JSON.stringify({edit: document.querySelectorAll('#ticketList [data-tact="edit"]').length, detail: document.querySelectorAll('#ticketList [data-tact="detail"]').length, catPen: (document.getElementById('ticketCatPencil')||{style:{}}).style.display}); })()`);
  check('operator: ticket row pencil hidden, detail still there', opT.edit === 0 && opT.detail > 0, JSON.stringify(opT));
  check('operator: ticket category pencil hidden', opT.catPen === 'none', JSON.stringify(opT));
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(900);
  const opU = await evj(`(function(){ return JSON.stringify({disp: (document.getElementById('userStatusPencil')||{style:{}}).style.display}); })()`);
  check('operator: user status pencil hidden', opU.disp === 'none', JSON.stringify(opU));
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(900);
  const opS = await evj(`(function(){ return JSON.stringify({disp: (document.getElementById('serverUnitPencil')||{style:{}}).style.display}); })()`);
  check('operator: server unit pencil hidden', opS.disp === 'none', JSON.stringify(opS));
  await ev(`(function(){ showView('faq'); return 'ok'; })()`);
  await sleep(900);
  const opF = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.entry-row button[data-act="edit"]').length}); })()`);
  check('operator: faq row pencil hidden', opF.n === 0, JSON.stringify(opF));
  await ev(`(function(){ showView('les'); return 'ok'; })()`);
  await sleep(900);
  const opL = await evj(`(function(){ return JSON.stringify({n: document.querySelectorAll('.acc-head span[data-act="edit"]').length}); })()`);
  check('operator: lesson head pencil hidden', opL.n === 0, JSON.stringify(opL));

  // ---- console errors ----
  const errs = await evj(`(function(){ return JSON.stringify({errs: window.__errs || []}); })()`);
  check('console: zero uncaught page errors', errs.errs.length === 0, JSON.stringify(errs));
  check('console: zero console.error messages', consoleErrors === 0, 'count=' + consoleErrors);

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log(`DONE passes=${passes} failures=${failures} consoleErrors=${consoleErrors}`);
  await sleep(300);
  app.quit();
}
app.whenReady().then(() => main().catch(e => { console.error(e); log('FATAL ' + e.stack); process.exit(1); }));
