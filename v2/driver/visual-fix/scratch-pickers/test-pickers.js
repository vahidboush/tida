// VISUAL-FIX-v2.1 pickers test: file:// scratch built-test.html, 1914x1020,
// dark theme, fresh profile. Login supervisor/1234, then type+pick in the
// ticket-form person picker, the transfer dialog picker, a unit picker and
// a delivery-item beneficiary picker; count results; screenshot; count
// console errors (CSP/Electron warnings excluded).
// Usage: DISPLAY=:99 HTML=... OUT=... PROFILE=... ./electron test-pickers.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = 1914, H = 1020;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-pickers';
const HTML = process.env.HTML || ('file://' + OUT + '/built-test.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-pickers');
const SHOTS = OUT + '/shots';
const LOG = OUT + '/pickers-console.log';
const JSON_OUT = OUT + '/pickers-results.json';
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { shots: [], consoleErrors: 0, passes: 0, failures: 0, checks: {} };
const check = (name, ok, extra) => {
  results.checks[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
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
  await sleep(800);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
// type into a picker input belonging to a select (by select id or class) and count .pp-item rows
async function typeInPicker(selQuery, text) {
  return await evj(`(function(){
    var sel = document.querySelector(${J(selQuery)});
    if (!sel) return JSON.stringify({found:false});
    var wrap = sel.closest('.person-picker-wrap');
    if (!wrap) return JSON.stringify({found:false, wrapped:false});
    var inp = wrap.querySelector('.person-picker-input');
    inp.focus();
    inp.value = ${J(text)};
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    return JSON.stringify({found:true, wrapped:true, selHidden: getComputedStyle(sel).display === 'none'});
  })()`);
}
async function pickerCount(selQuery) {
  await sleep(400); // debounce 150ms + render
  return await evj(`(function(){
    var sel = document.querySelector(${J(selQuery)});
    if (!sel) return JSON.stringify({found:false});
    var wrap = sel.closest('.person-picker-wrap');
    var items = wrap ? wrap.querySelectorAll('.pp-item') : [];
    var texts = [];
    items.forEach(function(b){ texts.push(b.textContent); });
    var more = wrap ? (wrap.querySelector('.pp-more') || {}).textContent || '' : '';
    var empty = wrap ? !!wrap.querySelector('.pp-empty') : false;
    return JSON.stringify({found:true, n: items.length, texts: texts, more: more, empty: empty, inputVal: wrap ? wrap.querySelector('.person-picker-input').value : ''});
  })()`);
}
async function pickFirst(selQuery) {
  return await evj(`(function(){
    var sel = document.querySelector(${J(selQuery)});
    if (!sel) return JSON.stringify({found:false});
    var wrap = sel.closest('.person-picker-wrap');
    var b = wrap ? wrap.querySelector('.pp-item') : null;
    if (!b) return JSON.stringify({found:false, noitem:true});
    var label = b.textContent;
    b.click();
    return JSON.stringify({found:true, label: label, selValue: sel.value, inputVal: wrap.querySelector('.person-picker-input').value});
  })()`);
}
async function run() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level === 'error' && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) consoleErrors++;
  });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login supervisor', sup.level === 'sup', JSON.stringify(sup));

  // 1. boot attach: helpers exist, static selects wrapped
  const boot = await evj(`(function(){
    var wraps = document.querySelectorAll('.person-picker-wrap').length;
    var tReq = document.getElementById('tRequester');
    var w = tReq ? tReq.closest('.person-picker-wrap') : null;
    return JSON.stringify({wraps: wraps, helper: typeof attachSearchPicker === 'function', personHelper: typeof attachPersonPicker === 'function',
      tReqWrapped: !!w, tReqHidden: tReq ? getComputedStyle(tReq).display === 'none' : false,
      users: (typeof users !== 'undefined' ? users.length : -1)});
  })()`);
  check('boot: helpers + static wraps', boot.helper && boot.personHelper && boot.wraps >= 15 && boot.tReqWrapped && boot.tReqHidden, JSON.stringify(boot));
  check('boot: no picker on roster/short selects', await ev(`(function(){
    var bad = [];
    ['tAssignee','tType','tPriority','ticketStatusSel','userStatusSel','adminWho'].forEach(function(id){
      var s = document.getElementById(id);
      if (s && s.closest('.person-picker-wrap')) bad.push(id);
    });
    return JSON.stringify(bad);
  })()`) === '[]', 'wrapped-short=' + await ev(`(function(){ var bad=[]; ['tAssignee','tType','tPriority','ticketStatusSel','userStatusSel'].forEach(function(id){ var s=document.getElementById(id); if(s&&s.closest('.person-picker-wrap')) bad.push(id); }); return bad.join(','); })()`));

  // 2. ticket form person picker: type a first name (Persian), count, pick
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const t1 = await typeInPicker('#tRequester', 'حسین');
  const c1 = await pickerCount('#tRequester');
  check('ticket #tRequester: type حسین finds results', t1.wrapped && c1.n >= 1, JSON.stringify(c1));
  await shot('01-ticket-requester-hossein.png');
  const p1 = await pickFirst('#tRequester');
  check('ticket #tRequester: pick sets sel.value to a user id', !!p1.selValue && p1.selValue !== '', JSON.stringify(p1));
  // Persian-digit nationalId search (norm() converts Fa digits)
  const t1b = await typeInPicker('#tRequester', '۱۳۸۹۲۹۶۰۷۸');
  const c1b = await pickerCount('#tRequester');
  check('ticket #tRequester: Persian-digit nationalId finds حسین همدانی', c1b.n === 1 && (c1b.texts[0] || '').indexOf('حسین همدانی') >= 0, JSON.stringify(c1b));
  await shot('02-ticket-requester-nid-fa.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // 3. transfer dialog picker (delivery records, not users)
  const tr = await evj(`(function(){
    var d = deliveries.find(function(x){ return (x.items||[]).length; });
    if (!d) return JSON.stringify({found:false});
    openTransferDlg(d, d.items[0]);
    return JSON.stringify({found:true, src: d.id, srcName: delivFullName(d)});
  })()`);
  await sleep(700);
  check('transfer dialog opens', tr.found, JSON.stringify(tr));
  const t3 = await typeInPicker('#transferTarget', 'محمد');
  const c3 = await pickerCount('#transferTarget');
  check('transfer #transferTarget: type محمد finds delivery records', t3.wrapped && c3.n >= 1, JSON.stringify(c3));
  await shot('03-transfer-target.png');
  const p3 = await pickFirst('#transferTarget');
  check('transfer #transferTarget: pick sets sel.value to a delivery id', !!p3.selValue && p3.selValue !== tr.src, JSON.stringify(p3));
  await ev(`(function(){ var b=document.getElementById('transferCancel'); if(b) b.click(); return 'ok'; })()`);
  await sleep(300);

  // 4. unit picker in delivery form + beneficiary (.dbenuser) picker
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const t4 = await typeInPicker('#dUnit', 'مالی');
  const c4 = await pickerCount('#dUnit');
  check('delivery #dUnit: type مالی finds units', t4.wrapped && c4.n >= 1, JSON.stringify(c4));
  await shot('04-delivery-unit-mali.png');
  const ben = await evj(`(function(){
    var sels = document.querySelectorAll('#delivItems .dbenuser');
    var wrapped = 0; sels.forEach(function(s){ if (s.closest('.person-picker-wrap')) wrapped++; });
    return JSON.stringify({rows: sels.length, wrapped: wrapped});
  })()`);
  check('delivery .dbenuser rows wrapped', ben.rows >= 1 && ben.wrapped === ben.rows, JSON.stringify(ben));
  const t4b = await typeInPicker('#delivItems .dbenuser', 'حسین');
  const c4b = await pickerCount('#delivItems .dbenuser');
  check('delivery .dbenuser: type حسین finds users', t4b.wrapped && c4b.n >= 1, JSON.stringify(c4b));
  const p4b = await pickFirst('#delivItems .dbenuser');
  check('delivery .dbenuser: pick sets benUserId + hidden ben fields', !!p4b.selValue, JSON.stringify(p4b));
  const benHidden = await evj(`(function(){
    var row = document.querySelector('#delivItems .drow-dyn');
    return JSON.stringify({first: row.querySelector('.dbenfirst').value, last: row.querySelector('.dbenlast').value, nid: row.querySelector('.dbennid').value});
  })()`);
  check('delivery .dbenuser: hidden benFirst/benLast/benNid filled from pick', !!benHidden.first && !!benHidden.nid, JSON.stringify(benHidden));
  await shot('05-delivery-benuser.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // 5. filter pickers: delivTypeSel (21 items) + myUnitSel (header)
  const t5 = await typeInPicker('#delivTypeSel', 'لپ');
  const c5 = await pickerCount('#delivTypeSel');
  check('filter #delivTypeSel: type لپ finds equipment types', t5.wrapped && c5.n >= 1, JSON.stringify(c5));
  const p5 = await pickFirst('#delivTypeSel');
  check('filter #delivTypeSel: pick applies filter value', !!p5.selValue, JSON.stringify(p5));
  const t6 = await typeInPicker('#myUnitSel', 'منطقه');
  const c6 = await pickerCount('#myUnitSel');
  check('header #myUnitSel: type منطقه finds units', t6.wrapped && c6.n >= 1, JSON.stringify(c6));
  await shot('06-myunit-picker.png');

  // 6. empty query shows first 8 max; no-match shows empty state
  const t7 = await typeInPicker('#tRequester', 'zzzqqq');
  const c7 = await pickerCount('#tRequester');
  check('picker: no-match shows empty state', c7.n === 0 && c7.empty === true, JSON.stringify(c7));

  check('no console errors during pickers run (app)', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('PICKERS-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
  app.quit();
}
app.whenReady().then(run);
