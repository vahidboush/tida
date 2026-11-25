// Consolidated regression driver for v2 (pilot data).
// Adapts the old regression suites (overhaul 37 / stage2 36 / backup 27 / nid 19)
// to the pilot baseline (33/28/30/133/100/56/17) and the new flows
// (custodian chosen from users, delivery save behind op login, JSON-only import).
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron check-regression.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const SRV = process.env.SRV || 'http://127.0.0.1:3323'; // v2.13-SERVER-FIRST: the app no longer logs in offline — the driver must connect first (same pattern as check-v2.js Part B).
const PROFILE = process.env.PROFILE || (OUT + '/profile-regression');
const LOG = OUT + '/regression-console.log';
const JSON_OUT = OUT + '/regression-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  log('waitFor timed out: ' + label);
  return false;
}
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  /* v2.25-INIT-RACE (driver): the BUG7 background login chain
     (deriveAndSet -> unlockCache -> store.init) runs after the dialog
     closes; a fixed 800ms read saw ran:false whenever the box was
     loaded (battery 5 R0b). Poll for the callback instead. */
  await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return s.level === (level || 'op') && s.ran === true;
  }, 15000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', ran: !!window.__loginRan, err: (document.getElementById('adminErr')||{}).textContent||''}); })()`);
}

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = function(m){ window.__lastAlert = m; };
    window.__printed = 0;
    window.print = function(){ window.__printed++; };
    return 'ok'; })()`);
  await sleep(600);

  // v2.13-SERVER-FIRST: the app no longer logs in offline — connect to the
  // test server first (same pattern as check-v2.js Part B). run-v2.sh gives
  // this driver a fresh server, so the baseline below still sees pilot data.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return 'ok'; })()`);
  await ev(`(async function(){ await store.init(); return 'ok'; })()`);
  const online0 = await evj(`(function(){ return JSON.stringify({online: store.online, url: store.serverUrl}); })()`);
  check('R0a connected to the test server before login', online0.online === true && online0.url === SRV, JSON.stringify(online0));

  // R0 baseline
  const b = await evj(`(function(){ return JSON.stringify({entries: entries.length, lessons: lessons.length, deliveries: deliveries.length, items: deliveries.reduce((a,d)=>a+(d.items||[]).length,0), users: users.length, quiz: QUIZ_BANK.length, catalog: ACCESS_CATALOG.length, tickets: tickets.length, servers: servers.length, neteq: netEquip.length, posts: posts.length, roles: roles.length}); })()`);
  check('R0 baseline pilot: 33/28/30/133/100/96/17 + 15 tickets + 20 servers + 24 neteq', b.entries === 33 && b.lessons === 28 && b.deliveries === 30 && b.items === 133 && b.users === 100 && b.quiz === 96 && b.catalog === 17 && b.tickets === 15 && b.servers === 20 && b.neteq === 24, JSON.stringify(b));

  // R7 import gate (locked out): import button must open the login dialog, not the picker
  // v2.13: requireAdmin awaits syncWithServer() first, so the dialog opens
  // async — a synchronous read right after the click always sees it closed
  // (in v2.12 the driver had not connected yet, so the sync was skipped and
  // the dialog opened synchronously). Poll for the dialog instead.
  await ev(`(function(){ admin.lock(); document.getElementById('importBtn').click(); return 'ok'; })()`);
  const gateOpen = await waitFor(async () => {
    const s = await evj(`(function(){ return JSON.stringify({dlgOpen: !!document.getElementById('adminDlg').open, level: admin.level}); })()`);
    return s.dlgOpen === true && s.level === 'none';
  }, 10000, 'R7 login dialog opens');
  const gate = await evj(`(function(){ return JSON.stringify({dlgOpen: !!document.getElementById('adminDlg').open, level: admin.level}); })()`);
  check('R7 import behind supervisor gate: locked out -> login dialog opens', gateOpen && gate.dlgOpen === true && gate.level === 'none', JSON.stringify(gate));
  await ev(`(function(){ document.getElementById('adminCancel').click(); return 'ok'; })()`);
  await sleep(300);

  // login as supervisor for the rest
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('R0b supervisor login', sup.level === 'sup' && sup.ran === true, JSON.stringify(sup));

  // R1 new delivery: 21 fixed rows round-trip
  const r1 = await evj(`(function(){
    resetDelivForm(); openDrawer('delivDrawer');
    var sel = document.getElementById('dCustodian');
    sel.value = users[0].id; sel.dispatchEvent(new Event('change'));
    var rows = [...document.querySelectorAll('#delivItems .drow-dyn')];
    rows[1].querySelector('.ditem').value = 'لپ‌تاپ و شارژر';
    rows[1].querySelector('.dserial').value = 'SN-RG-20261110-001';
    rows[1].querySelector('.dasset').value = 'AST-RG-001';
    rows[1].querySelector('.dcheck').checked = true;
    rows[4].querySelector('.dserial').value = 'SN-RG-20261110-002';
    document.getElementById('delivSaveBtn').click();
    return new Promise(res => setTimeout(() => {
      var rec = deliveries[0];
      res(JSON.stringify({n: deliveries.length, items: rec ? rec.items.length : -1, cust: rec ? rec.custodianId : '', uid: users[0].id, first: rec ? rec.firstName : '', serial2: rec && rec.items[1] ? rec.items[1].serial : '', asset2: rec && rec.items[1] ? rec.items[1].asset : '', checked2: rec && rec.items[1] ? rec.items[1].checked : false, serial5: rec && rec.items[4] ? rec.items[4].serial : '', names: rec ? rec.items.map(i => i.item).join('|') : ''}));
    }, 900));
  })()`);
  const names21 = r1.names.split('|');
  check('R1 new delivery saves 21 fixed rows with serials/assets intact', r1.n === 31 && r1.items === 21 && r1.cust === r1.uid && r1.serial2 === 'SN-RG-20261110-001' && r1.asset2 === 'AST-RG-001' && r1.checked2 === true && r1.serial5 === 'SN-RG-20261110-002' && names21.length === 21, JSON.stringify({ n: r1.n, items: r1.items, serial2: r1.serial2 }));
  // reopen the new delivery and verify every item round-trips
  const r1b = await evj(`(function(){
    var rec = deliveries[0];
    var before = JSON.stringify(rec.items);
    editDelivery(rec.id);
    return new Promise(res => setTimeout(() => {
      var rows = [...document.querySelectorAll('#delivItems .drow-dyn')].map(r => ({item: r.querySelector('.ditem').value, serial: r.querySelector('.dserial').value, asset: r.querySelector('.dasset').value, checked: r.querySelector('.dcheck').checked}));
      var ok = rows.length === 21 && rows.every((r, i) => r.item === rec.items[i].item && r.serial === rec.items[i].serial && r.asset === rec.items[i].asset && r.checked === rec.items[i].checked);
      closeDrawers();
      res(JSON.stringify({ok, rows: rows.length}));
    }, 500));
  })()`);
  check('R1b reopening the new delivery shows all 21 items exactly', r1b.ok === true && r1b.rows === 21, JSON.stringify(r1b));

  // R2 edit a pilot (free-item) delivery: change one serial, all items must survive
  const r2 = await evj(`(function(){
    var rec = deliveries.find(d => d.id !== deliveries[0].id) || deliveries[1];
    var before = JSON.stringify(rec.items);
    window.__r2id = rec.id; window.__r2before = before;
    editDelivery(rec.id);
    return new Promise(res => setTimeout(() => {
      var rows = document.querySelectorAll('#delivItems .drow-dyn');
      rows[0].querySelector('.dserial').value = 'SN-RG-EDIT-001';
      document.getElementById('delivSaveBtn').click();
      setTimeout(() => {
        var after = deliveries.find(d => d.id === window.__r2id);
        var b = JSON.parse(window.__r2before);
        var ok = after && after.items.length === b.length && after.items[0].serial === 'SN-RG-EDIT-001' && after.items.slice(1).every((it, i) => it.item === b[i + 1].item && it.serial === b[i + 1].serial && it.asset === b[i + 1].asset);
        res(JSON.stringify({ok, n: after ? after.items.length : -1, before: b.length}));
      }, 800);
    }, 500));
  })()`);
  check('R2 edit pilot delivery: one serial changed, all other items byte-identical', r2.ok === true, JSON.stringify(r2));

  // R3 export -> import round-trip (own JSON dump)
  const r3 = await evj(`(function(){
    var before = {deliveries: deliveries.length, users: users.length, tickets: tickets.length, servers: servers.length, neteq: netEquip.length, items: deliveries.reduce((a,d)=>a+(d.items||[]).length,0), entries: entries.length, lessons: lessons.length, posts: posts.length, roles: roles.length, trash: trash.length};
    var text = dumpData();
    doImport(text);
    var after = {deliveries: deliveries.length, users: users.length, tickets: tickets.length, servers: servers.length, neteq: netEquip.length, items: deliveries.reduce((a,d)=>a+(d.items||[]).length,0), entries: entries.length, lessons: lessons.length, posts: posts.length, roles: roles.length, trash: trash.length};
    return JSON.stringify({before, after, same: JSON.stringify(before) === JSON.stringify(after)});
  })()`);
  check('R3 JSON export -> import round-trip is idempotent (counts unchanged)', r3.same === true, JSON.stringify(r3));

  // R4 invalid JSON import rejected, state unchanged
  const r4 = await evj(`(function(){
    window.__lastAlert = '';
    var before = deliveries.length + users.length + tickets.length;
    doImport('this is not json {{{');
    return JSON.stringify({alert: window.__lastAlert || '', after: deliveries.length + users.length + tickets.length, before});
  })()`);
  check('R4 invalid JSON import rejected with alert, state unchanged', r4.alert.indexOf('معتبر نیست') >= 0 && r4.after === r4.before, JSON.stringify(r4));

  // R5 CSV text fed to import must not corrupt state (JSON-only import rejects gracefully)
  const r5 = await evj(`(function(){
    window.__lastAlert = '';
    var before = deliveries.length + users.length + tickets.length;
    doImport('نام,نام خانوادگی,کد ملی\\nتست,تستی,0491234567\\n');
    return JSON.stringify({alert: window.__lastAlert || '', after: deliveries.length + users.length + tickets.length, before});
  })()`);
  check('R5 CSV text to import rejected gracefully, state unchanged', r5.alert.indexOf('معتبر نیست') >= 0 && r5.after === r5.before, JSON.stringify(r5));

  // R6b NID new: custodian without a nationalId is rejected for a NEW delivery
  const r6b = await evj(`(function(){
    users.push({id: 'U-NID-TEST', firstName: 'تست', lastName: 'بدون‌کدملی', nationalId: '', unit: '', accesses: []});
    resetDelivForm(); openDrawer('delivDrawer');
    var sel = document.getElementById('dCustodian');
    sel.innerHTML = userOptionsHtml('', { quickAdd: true });
    sel.value = 'U-NID-TEST'; sel.dispatchEvent(new Event('change'));
    document.getElementById('delivSaveBtn').click();
    return new Promise(res => setTimeout(() => {
      var rejected = document.getElementById('delivErr').textContent.indexOf('کد ملی') >= 0 && deliveries.length === 31;
      // now give the user a valid nationalId and the same delivery must save
      var u = users.find(x => x.id === 'U-NID-TEST');
      u.nationalId = '0491234567';
      sel.innerHTML = userOptionsHtml('', { quickAdd: true });
      sel.value = 'U-NID-TEST'; sel.dispatchEvent(new Event('change'));
      document.getElementById('delivErr').textContent = '';
      document.getElementById('delivSaveBtn').click();
      setTimeout(() => {
        var saved = deliveries.length === 32 && deliveries[0].nationalId === '0491234567';
        res(JSON.stringify({rejected, saved, err: document.getElementById('delivErr').textContent}));
      }, 700);
    }, 600));
  })()`);
  check('R6b new delivery with custodian lacking nationalId rejected; saves once nid is set', r6b.rejected === true && r6b.saved === true, JSON.stringify(r6b));

  // R6a NID edit: a delivery whose custodian has NO nationalId can still be edited+saved
  const r6a = await evj(`(function(){
    var u = users.find(x => x.id === 'U-NID-TEST');
    u.nationalId = ''; // back to empty: the edit rule must not block on it
    var rec = {id: 'D-RG-NID', custodianId: u.id, nationalId: '', firstName: u.firstName, lastName: u.lastName, region: '', organization: '', unit: '', location: '', beneficiary: 'تست بدون‌کدملی', date: '2026-11-10', items: [{itemId: 'it-rg-nid', item: 'لپ‌تاپ و شارژر', checked: true, serial: 'SN-RG-NID-001', asset: ''}], note: ''};
    deliveries.push(rec);
    editDelivery(rec.id);
    return new Promise(res => setTimeout(() => {
      document.querySelector('#delivItems .drow-dyn .dserial').value = 'SN-RG-NID-002';
      document.getElementById('delivSaveBtn').click();
      setTimeout(() => {
        var after = deliveries.find(d => d.id === 'D-RG-NID');
        res(JSON.stringify({saved: !!after && after.items[0].serial === 'SN-RG-NID-002', err: document.getElementById('delivErr').textContent}));
      }, 700);
    }, 400));
  })()`);
  check('R6a edit delivery whose custodian has no nationalId saves (NID-EDIT rule)', r6a.saved === true && r6a.err === '', JSON.stringify(r6a));

  // R9 user edit with empty nationalId saves (NID-EDIT-v1)
  const r9 = await evj(`(function(){
    var u = users.find(x => x.id !== 'U-NID-TEST' && x.nationalId);
    editUser(u.id);
    return new Promise(res => setTimeout(() => {
      document.getElementById('uNid').value = '';
      document.getElementById('userSaveBtn').click();
      setTimeout(() => {
        var after = users.find(x => x.id === u.id);
        res(JSON.stringify({saved: !!after && after.nationalId === '', err: (document.getElementById('userErr')||{}).textContent || ''}));
      }, 700);
    }, 400));
  })()`);
  check('R9 edit user with empty nationalId saves (NID-EDIT-v1)', r9.saved === true, JSON.stringify(r9));

  // R8 backup content: buildBackupFiles -> JSON contains all 12 new collections
  const r8 = await evj(`(async function(){
    var files = await window.__backup.buildBackupFiles();
    var names = files.map(f => f.name);
    var jsonFile = files.find(f => f.name.indexOf('.json') >= 0);
    var text = new TextDecoder().decode(jsonFile.data);
    var d = JSON.parse(text);
    var colls = {tickets: (d.tickets||[]).length, servers: (d.servers||[]).length, netEquip: (d.netEquip||[]).length, posts: (d.posts||[]).length, roles: (d.roles||[]).length, ticketCategories: (d.ticketCategories||[]).length, accessTypes: (d.accessTypes||[]).length, userStatuses: (d.userStatuses||[]).length, cannedReplies: (d.cannedReplies||[]).length, loginLog: (d.loginLog||[]).length, accessReviews: (d.accessReviews||[]).length, trash: (d.trash||[]).length, deliveries: (d.deliveries||[]).length, users: (d.users||[]).length};
    var pk = files.filter(f => f.name.indexOf('.xlsx') >= 0).every(f => { var u = new Uint8Array(f.data); return u[0] === 0x50 && u[1] === 0x4B; });
    return JSON.stringify({names, colls, pk, files: files.length});
  })()`);
  check('R8 daily backup files include JSON with all 12 new collections + 2 xlsx (PK magic)', r8.files === 3 && r8.pk === true && r8.colls.tickets === 15 && r8.colls.servers === 20 && r8.colls.netEquip === 24 && r8.colls.posts === 8 && r8.colls.roles === 8 /* v2.4: +role-guest; v2.33: +role-topic; v2.40: +role-emp */ && r8.colls.accessTypes === 17 && r8.colls.deliveries === 33 && r8.colls.users === 101, JSON.stringify(r8));

  // R10 CSV round-trip (release skill): export -> CSV -> clear -> re-import
  // via processDeliveryImport. Expectations are computed live before the
  // clear, so earlier checks' added deliveries are included.
  const r10 = await evj(`(function(){
    var rows = deliveryExportRows(deliveries, null);
    var csv = rowsToCSV(rows);
    var parsed = parseCSVText(csv);
    var checkedBefore = deliveries.reduce((a,d)=>a+(d.items||[]).filter(i=>i.checked).length,0);
    var recsWithChecked = deliveries.filter(d=>(d.items||[]).some(i=>i.checked)).length;
    deliveries.splice(0);
    var sum = processDeliveryImport(parsed);
    var n = deliveries.length;
    var checkedTotal = deliveries.reduce((a,d)=>a+(d.items||[]).filter(i=>i.checked).length,0);
    var allHave21 = deliveries.every(d=>(d.items||[]).length >= 21);
    return JSON.stringify({exportRows: rows.length, parsedRows: parsed.length, checkedBefore, recsWithChecked, addedRecords: sum.addedRecords, addedItems: sum.addedItems, invalid: sum.invalid.length, duplicates: sum.duplicates.length, n, checkedTotal, allHave21});
  })()`);
  check('R10 CSV round-trip: export -> CSV -> clear -> re-import restores every checked item', r10.parsedRows === r10.exportRows && r10.addedRecords === r10.recsWithChecked && r10.addedItems === r10.checkedBefore && r10.invalid === 0 && r10.duplicates === 0 && r10.n === r10.recsWithChecked && r10.checkedTotal === r10.checkedBefore && r10.allHave21 === true, JSON.stringify(r10));

  // R11 OU/Office/Unit pickers in the user drawer (OU-PICKER-v2.3): the v2.1
  // searchable picker pre-filled its input with the selected option's text
  // on focus, so the placeholder "— انتخاب —" filtered the live options down
  // to that one row while the select held all 28 units. The drawer must open
  // the full list (first page of 8 + "more"), the input must stay empty for
  // an unselected field, and typing must filter.
  const r11 = await evj(`(function(){
    closeDrawers();
    showView('users');
    document.getElementById('userAddBtn').click();
    function probe(id) {
      var sel = document.getElementById(id);
      var wrap = sel.closest('.person-picker-wrap');
      var inp = wrap.querySelector('.person-picker-input');
      var list = wrap.querySelector('.person-picker-list');
      inp.focus(); inp.click();
      return { id: id, optCount: sel.options.length, inputValue: inp.value,
        items: Array.prototype.map.call(list.querySelectorAll('.pp-item'), function(b){ return b.textContent; }),
        more: !!(list.querySelector('.pp-more')) };
    }
    var out = { ou: probe('uOu'), off: probe('uOffice'), unit: probe('uUnit') };
    var selOu = document.getElementById('uOu');
    var wrapOu = selOu.closest('.person-picker-wrap');
    var inpOu = wrapOu.querySelector('.person-picker-input');
    var listOu = wrapOu.querySelector('.person-picker-list');
    inpOu.focus(); inpOu.value = 'منطقه';
    inpOu.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(function(res){ setTimeout(function(){
      out.typed = Array.prototype.map.call(listOu.querySelectorAll('.pp-item'), function(b){ return b.textContent; });
      closeDrawers();
      res(JSON.stringify(out));
    }, 350); });
  })()`);
  const r11ok = r11.ou.optCount === 29 && r11.ou.items.length === 8 && r11.ou.more && r11.ou.inputValue === '' &&
    r11.off.items.length === 8 && r11.off.more && r11.unit.items.length === 8 && r11.unit.more &&
    r11.ou.items.filter(function(t){ return t.indexOf('انتخاب') < 0; }).length === 7 &&
    r11.typed.length === 6 && r11.typed.every(function(t){ return t.indexOf('منطقه') === 0; });
  check('R11 user-drawer OU/Office/Unit pickers open the full unit list (OU-PICKER-v2.3)', r11ok, JSON.stringify(r11));
  // R12 Mizito seed (v2.3): 3 projects / 8 tasks, kanban renders 5/2/1 + overdue KPI
  const r12 = await evj(`(function(){
    showView('mizito');
    var cols = document.querySelectorAll('#mzBoard .mz-col');
    var kpis = (document.getElementById('mzKpis') || {}).textContent || '';
    return JSON.stringify({projects: projects.length, tasks: tasks.length, cols: cols.length, cards: document.querySelectorAll('#mzBoard .mz-card').length, todo: cols[0] ? cols[0].querySelectorAll('.mz-card').length : -1, doing: cols[1] ? cols[1].querySelectorAll('.mz-card').length : -1, done: cols[2] ? cols[2].querySelectorAll('.mz-card').length : -1, overdue: kpis.indexOf('سررسید گذشته') >= 0});
  })()`);
  check('R12 mizito seed: 3 projects / 8 tasks, kanban 5/2/1 + overdue KPI', r12.projects === 3 && r12.tasks === 8 && r12.cols === 3 && r12.cards === 8 && r12.todo === 5 && r12.doing === 2 && r12.done === 1 && r12.overdue, JSON.stringify(r12));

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
  const watchdog = setTimeout(() => { log('WATCHDOG: run() hung over 170s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 170000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('REGRESSION-DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  await app.quit();
}
app.whenReady().then(main);
