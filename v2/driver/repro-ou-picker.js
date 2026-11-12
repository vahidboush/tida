// repro-ou-picker.js — REPRO for the user-drawer OU/Office/Unit picker bug (v2.3).
// The user reports: in the user create/edit drawer, the OU (#uOu) and Office
// (#uOffice) lists are empty (and probably #uUnit too) when the user wants to
// move a user (change unit/post). Suspect: the v2.1 searchable picker
// (attachSearchPicker) pre-fills its input with the selected option's text on
// focus (syncFromSelect), then filters the live options by that text — the
// placeholder "— انتخاب —" matches nothing except itself, so the visible
// list shows only the placeholder while the underlying select is full.
// This driver measures, for each of uOu/uOffice/uUnit, in both the new-user
// and edit-user drawers, as supervisor AND as operator:
//   - underlying select option count
//   - picker input value after focus
//   - visible .pp-item count + texts in the open picker list
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./electron repro-ou-picker.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-repro-ou');
const SHOTS = OUT + '/repro-ou';
const LOG = OUT + '/repro-ou-console.log';
const JSON_OUT = OUT + '/repro-ou-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { checks: [], shots: [], consoleErrors: 0, passes: 0, failures: 0 };
const check = (name, ok, extra) => {
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  results.checks.push({ name, ok, extra: extra === undefined ? null : String(extra) });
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
const PROBE_JS = `(function(){
  function probe(id) {
    var sel = document.getElementById(id);
    if (!sel) return { id: id, error: 'no select' };
    var wrap = sel.closest('.person-picker-wrap');
    var inp = wrap ? wrap.querySelector('.person-picker-input') : null;
    var list = wrap ? wrap.querySelector('.person-picker-list') : null;
    var optCount = sel.options.length;
    var optTexts = Array.prototype.map.call(sel.options, function(o){ return o.text; });
    if (inp) { inp.focus(); inp.click(); }
    return new Promise(function(res){ setTimeout(function(){
      var items = list ? Array.prototype.map.call(list.querySelectorAll('.pp-item'), function(b){ return b.textContent; }) : [];
      var empty = list ? !!list.querySelector('.pp-empty') : null;
      var more = list ? (function(m){ return m ? m.textContent : null; })(list.querySelector('.pp-more')) : null;
      res({ id: id, optCount: optCount, optTexts: optTexts, inputValue: inp ? inp.value : null,
            listOpen: list ? list.classList.contains('open') : null,
            itemCount: items.length, items: items, emptyMsg: empty, more: more });
    }, 350); });
  }
  return probe;
})()`;
async function probeType(id, q) {
  // type a query into the picker input and read the filtered list
  return await ev(`(function(){
    var sel = document.getElementById(${J(id)});
    var wrap = sel.closest('.person-picker-wrap');
    var inp = wrap.querySelector('.person-picker-input');
    var list = wrap.querySelector('.person-picker-list');
    inp.focus();
    inp.value = ${J(q)};
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(function(res){ setTimeout(function(){
      var items = Array.prototype.map.call(list.querySelectorAll('.pp-item'), function(b){ return b.textContent; });
      res({ inputValue: inp.value, itemCount: items.length, items: items });
    }, 350); });
  })()`);
}
async function probeAll(tag) {
  const out = {};
  for (const id of ['uOu', 'uOffice', 'uUnit']) {
    const r = await ev(`(${PROBE_JS})(${J(id)})`);
    out[id] = r;
    log(tag + ' ' + id + ' :: select options=' + r.optCount + ' input=' + JSON.stringify(r.inputValue) + ' visible items=' + r.itemCount + ' ' + JSON.stringify(r.items));
  }
  return out;
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const units = await evj(`(function(){ return JSON.stringify((typeof units !== 'undefined' ? units : []).map(function(u){ return u.n; })); })()`);
  log('units in memory: ' + units.length + ' :: ' + JSON.stringify(units.slice(0, 5)) + '...');
  check('units loaded in memory', units.length === 28, units.length);

  // ---- supervisor, new-user drawer ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('supervisor login', sup.level === 'sup', JSON.stringify(sup));
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const newSup = await probeAll('sup/new');
  await shot('01-sup-new-ou-picker.png');
  for (const id of ['uOu', 'uOffice', 'uUnit']) {
    const r = newSup[id];
    // picker shows the first page (cap 8) of real units + a "more" hint; the
    // placeholder must NOT be the (only) visible row; input stays empty.
    check('sup/new ' + id + ': picker opens the full unit list', r.itemCount === 8 && !!r.more && r.items.filter(function(t){ return t.indexOf('انتخاب') < 0; }).length === 7 && r.optCount === 29,
      'items=' + r.itemCount + ' more=' + JSON.stringify(r.more) + ' first=' + JSON.stringify(r.items[0]) + ' options=' + r.optCount);
    check('sup/new ' + id + ': placeholder text is not stuffed into the input', r.inputValue === '', JSON.stringify(r.inputValue));
  }
  // typing filters: "منطقه" must match exactly the 6 regions
  const typed = await probeType('uOu', 'منطقه');
  check('sup/new uOu: typing "منطقه" filters to the 6 regions', typed.itemCount === 6 && typed.items.every(t => t.indexOf('منطقه') === 0),
    'items=' + typed.itemCount + ' ' + JSON.stringify(typed.items));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- supervisor, edit existing user U-P001 (ou=مالی و اقتصادی) ----
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(600);
  const editSup = await probeAll('sup/edit');
  await shot('02-sup-edit-ou-picker.png');
  for (const id of ['uOu', 'uOffice']) {
    const r = editSup[id];
    check('sup/edit ' + id + ': picker opens the full unit list', r.itemCount === 8 && !!r.more && r.items.filter(function(t){ return t.indexOf('انتخاب') < 0; }).length === 7,
      'items=' + r.itemCount + ' input=' + JSON.stringify(r.inputValue) + ' first=' + JSON.stringify(r.items[0]));
  }
  check('sup/edit uOu: input still shows the current unit', editSup.uOu.inputValue === 'مالی و اقتصادی', JSON.stringify(editSup.uOu.inputValue));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- operator (role-op), new-user drawer ----
  const op = await loginAs('وحید اصفهانی', '1234', 'op');
  check('operator login', op.level === 'op', JSON.stringify(op));
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(600);
  const newOp = await probeAll('op/new');
  await shot('03-op-new-ou-picker.png');
  for (const id of ['uOu', 'uOffice', 'uUnit']) {
    const r = newOp[id];
    check('op/new ' + id + ': picker opens the full unit list', r.itemCount === 8 && !!r.more && r.items.filter(function(t){ return t.indexOf('انتخاب') < 0; }).length === 7 && r.optCount === 29,
      'items=' + r.itemCount + ' options=' + r.optCount);
  }

  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures);
  app.quit();
  setTimeout(() => process.exit(failures ? 1 : 0), 500);
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: false } });
  win.webContents.on('console-message', (e, level, msg) => {
    if (level === 2 || /error/i.test(msg)) { consoleErrors++; fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); }
  });
  await win.loadURL(HTML);
  await sleep(1200);
  run().catch(e => { log('RUN ERROR: ' + (e && e.stack || e)); app.quit(); setTimeout(() => process.exit(2), 500); });
});
