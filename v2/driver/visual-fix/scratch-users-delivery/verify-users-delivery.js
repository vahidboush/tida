// Users-delivery card verification (scratch only, fresh profile).
// Usage: DISPLAY=:99 HTML=file:///.../scratch-users-delivery/built-test.html
//   OUT=.../scratch-users-delivery PROFILE=.../scratch-users-delivery/profile
//   ./electron verify-users-delivery.js --no-sandbox
// Pattern: loginAs from visual-fix.js (admin.lock + requireAdmin + fill
// #adminUser/#adminPw + click #adminOk). Dark theme, 1914x1020.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/scratch-users-delivery';
const HTML = process.env.HTML || ('file://' + OUT + '/built-test.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile');
const SHOTS = OUT + '/shots';
const LOG = OUT + '/verify-console.log';
const JSON_OUT = OUT + '/verify-results.json';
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
const cards = (sel) => `(function(){
  var box = document.querySelector(${J(sel)}); if (!box) return JSON.stringify({found:false});
  var out = [];
  box.querySelectorAll('.kpi').forEach(function(el){
    out.push({ n: (el.querySelector('.k-n')||{}).textContent || '', l: (el.querySelector('.k-l')||{}).textContent || '', active: el.classList.contains('active'), kpi: el.dataset.kpi || '' });
  });
  return JSON.stringify({found:true, cards: out});
})()`;
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){ window.__printed++; }; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login supervisor', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // ---------- USERS ----------
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  const uc = await evj(cards('#userStatusCards'));
  check('users: status-cards box exists with 6 cards', uc.found && uc.cards.length === 6, JSON.stringify(uc));
  const byLabel = {};
  (uc.cards || []).forEach(c => { byLabel[c.l] = c.n; });
  check('users: counts 88/3/4/3/2 + inactive 9',
    byLabel['در حال کار'] === '۸۸' && byLabel['بازنشسته'] === '۳' && byLabel['مرخصی بلندمدت'] === '۴' &&
    byLabel['مأموریت'] === '۳' && byLabel['تعلیق از خدمت'] === '۲' && byLabel['دسترسی فعال افراد غیرفعال'] === '۹',
    JSON.stringify(byLabel));
  check('users: chips unchanged (5 status chips)', await ev(`(function(){ return document.querySelectorAll('#userStatusChips .chip').length; })()`) === 5);
  await shot('01-users.png');

  // inactive card -> 9
  await ev(`(function(){ var els=[...document.querySelectorAll('#userStatusCards .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='دسترسی فعال افراد غیرفعال'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const inactive = await evj(`(function(){ return JSON.stringify({ n: userFilteredList().length, names: userFilteredList().map(u=>userFullName(u)), sel: document.getElementById('userStatusSel').value, flag: userInactiveWithAccessOnly }); })()`);
  check('users: inactive card filters to 9', inactive.n === 9 && inactive.flag === true && inactive.sel === '',
    JSON.stringify(inactive));
  const want9 = ['مجید خانی', 'آریا حسنی', 'سمیرا سلطانی', 'نیما رستمی', 'ترانه گیلانی', 'عباس هاشمی', 'کیان نجفی', 'سام فلاحی', 'محمد شریفی'];
  check('users: inactive 9 names match pilot list',
    want9.every(n => inactive.names.indexOf(n) >= 0) && inactive.names.length === 9, JSON.stringify(inactive.names));
  await shot('02-users-inactive9.png');
  // toggle off -> all 100
  await ev(`(function(){ var els=[...document.querySelectorAll('#userStatusCards .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='دسترسی فعال افراد غیرفعال'); el.click(); return 'ok'; })()`);
  await sleep(700);
  check('users: inactive card toggles off (100)', (await evj(`(function(){ return JSON.stringify({n: userFilteredList().length, flag: userInactiveWithAccessOnly}); })()`)).n === 100);
  // status card بازنشسته -> 3 + sel sync
  await ev(`(function(){ var els=[...document.querySelectorAll('#userStatusCards .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='بازنشسته'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const ret = await evj(`(function(){ return JSON.stringify({ n: userFilteredList().length, sel: document.getElementById('userStatusSel').value }); })()`);
  check('users: status card بازنشسته -> 3 + sel sync', ret.n === 3 && ret.sel === 'بازنشسته', JSON.stringify(ret));
  // status card toggles off
  await ev(`(function(){ var els=[...document.querySelectorAll('#userStatusCards .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='بازنشسته'); el.click(); return 'ok'; })()`);
  await sleep(700);
  check('users: status card toggles off (100)', (await evj(`(function(){ return JSON.stringify(userFilteredList().length); })()`)) === 100);
  // progress bar in access cell
  const bar = await evj(`(function(){
    var row = document.querySelector('#userList .user-row'); if (!row) return JSON.stringify({found:false});
    var tds = row.querySelectorAll('td'); var cell = tds[9];
    var fill = cell ? cell.querySelector('.acc-fill') : null;
    return JSON.stringify({ found: !!fill, text: cell ? cell.textContent.trim().slice(0,20) : '', width: fill ? fill.style.width : '' });
  })()`);
  check('users: access cell has .acc-bar/.acc-fill with width %', bar.found && /%$/.test(bar.width || ''), JSON.stringify(bar));
  // expand first row -> grouped access table
  await ev(`(function(){ document.querySelector('#userList .user-row').click(); return 'ok'; })()`);
  await sleep(700);
  const grp = await evj(`(function(){
    var det = document.querySelector('#userList .user-detail.open'); if (!det) return JSON.stringify({found:false});
    var groups = [...det.querySelectorAll('tr.acc-group td')].map(td=>td.textContent.trim());
    var rows = det.querySelectorAll('table.deliv-table tr').length - 1 - groups.length;
    return JSON.stringify({found:true, groups: groups, dataRows: rows});
  })()`);
  check('users: expanded row access table grouped (4 groups, 17 rows)',
    grp.found && JSON.stringify(grp.groups) === JSON.stringify(['شبکه و دسترسی پایه', 'سامانه‌های سازمانی', 'ایمیل، چاپ و فایل', 'امنیت و واحد']) && grp.dataRows === 17,
    JSON.stringify(grp));
  await shot('03-users-expanded-grouped.png');
  // user detail tab -> grouped too
  await ev(`(function(){ openUserDetail(users[0].id); return 'ok'; })()`);
  await sleep(800);
  const det2 = await evj(`(function(){
    var pane = document.getElementById('udPane-access'); if (!pane) return JSON.stringify({found:false});
    var groups = [...pane.querySelectorAll('tr.acc-group td')].map(td=>td.textContent.trim());
    var rows = pane.querySelectorAll('table.deliv-table tr').length - 1 - groups.length;
    return JSON.stringify({found:true, groups: groups, dataRows: rows});
  })()`);
  check('users: detail tab access pane grouped (4 groups, 17 rows)',
    det2.found && det2.groups.length === 4 && det2.dataRows === 17, JSON.stringify(det2));
  await shot('04-user-detail-access.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // edit form stays flat (17 .arow, no .acc-group)
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ editUser(users[0].id, null); return 'ok'; })()`);
  await sleep(800);
  const flat = await evj(`(function(){
    var rows = document.querySelectorAll('#userAccesses .arow').length;
    var grp = document.querySelectorAll('#userAccesses .acc-group').length;
    return JSON.stringify({rows: rows, groups: grp});
  })()`);
  check('users: edit form stays flat (17 rows, 0 groups)', flat.rows === 17 && flat.groups === 0, JSON.stringify(flat));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // ---------- DELIVERY ----------
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(800);
  const dk = await evj(cards('#delivKpis'));
  const dkBy = {};
  (dk.cards || []).forEach(c => { dkBy[c.l] = c.n; });
  check('delivery: KPI box 3 cards 30/124/0',
    dk.found && dk.cards.length === 3 && dkBy['تحویل‌ها'] === '۳۰' && dkBy['اقلام تحویل‌شده'] === '۱۲۴' && dkBy['افراد دارای تجهیز'] === '۰',
    JSON.stringify(dkBy));
  const dg = await evj(cards('#delivGroupCards'));
  const dgBy = {};
  (dg.cards || []).forEach(c => { dgBy[c.l] = c.n; });
  check('delivery: 7 group cards 35/52/7/9/13/6/2',
    dg.found && dg.cards.length === 7 && dgBy['سیستم و متعلقات'] === '۳۵' && dgBy['همراه'] === '۵۲' &&
    dgBy['تلفن و صدا'] === '۷' && dgBy['چاپ و اسکن'] === '۹' && dgBy['شبکه'] === '۱۳' &&
    dgBy['ذخیره‌سازی'] === '۶' && dgBy['دسترسی'] === '۲', JSON.stringify(dgBy));
  await shot('05-delivery.png');
  // headers: beneficiary + location; first-row cells
  const hdr = await evj(`(function(){
    var ths = [...document.querySelectorAll('#delivList thead th')].map(th=>th.textContent.trim());
    var row = document.querySelector('#delivList .deliv-row');
    var tds = row ? [...row.querySelectorAll('td')].map(td=>td.textContent.trim()) : [];
    var det = document.querySelector('#delivList .deliv-detail td');
    return JSON.stringify({ ths: ths, firstRow: tds, colspan: det ? det.getAttribute('colspan') : null });
  })()`);
  check('delivery: headers include بهره‌بردار + محل استقرار', hdr.ths.indexOf('بهره‌بردار') >= 0 && hdr.ths.indexOf('محل استقرار') >= 0, JSON.stringify(hdr.ths));
  check('delivery: name cell is custodian, beneficiary —, location set',
    hdr.firstRow[1] && hdr.firstRow[2] === '—' && hdr.firstRow[5] && hdr.firstRow[5] !== '—', JSON.stringify(hdr.firstRow));
  check('delivery: detail colspan 13', hdr.colspan === '13', 'colspan=' + hdr.colspan);
  // group card همراه -> 29 + info line
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivGroupCards .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='همراه'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const gflt = await evj(`(function(){ return JSON.stringify({ n: delivTypeFilteredList().length, g: delivGroupFilter, t: delivTypeFilter, info: document.getElementById('delivTypeInfo').textContent, infoShown: document.getElementById('delivTypeInfo').style.display !== 'none' }); })()`);
  check('delivery: group card همراه -> 29 + info line', gflt.n === 29 && gflt.g === 'همراه' && gflt.t === '' && gflt.infoShown && gflt.info.indexOf('همراه') >= 0, JSON.stringify(gflt));
  await shot('06-delivery-group-hamrah.png');
  // type chip clears group filter -> 18 for لپ‌تاپ و شارژر
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivTypeChips .chip')]; var el=els.find(e=>e.dataset.type==='لپ‌تاپ و شارژر'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const tflt = await evj(`(function(){ return JSON.stringify({ n: delivTypeFilteredList().length, g: delivGroupFilter, t: delivTypeFilter }); })()`);
  check('delivery: type chip clears group filter (لپ‌تاپ -> 18)', tflt.n === 18 && tflt.g === '' && tflt.t === 'لپ‌تاپ و شارژر', JSON.stringify(tflt));
  // KPI افراد دارای تجهیز -> 0
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivKpis .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='افراد دارای تجهیز'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const ben = await evj(`(function(){ return JSON.stringify({ n: delivTypeFilteredList().length, flag: delivHasBeneficiaryOnly, empty: !!document.querySelector('#delivList .empty') }); })()`);
  check('delivery: KPI افراد دارای تجهیز -> 0 rows + empty state', ben.n === 0 && ben.flag === true && ben.empty === true, JSON.stringify(ben));
  await shot('07-delivery-beneficiary0.png');
  // KPI اقلام -> 30 (all pilot deliveries have >=1 checked item).
  // NOTE: KPI filters compose with an active type/group filter, so clear
  // first via the تحویل‌ها card (the reset), then apply the items KPI.
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivKpis .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='تحویل‌ها'); el.click(); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivKpis .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='اقلام تحویل‌شده'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const itk = await evj(`(function(){ return JSON.stringify({ n: delivTypeFilteredList().length, flag: delivHasItemsOnly }); })()`);
  check('delivery: KPI اقلام -> 30 (all pilot deliveries)', itk.n === 30 && itk.flag === true, JSON.stringify(itk));
  // KPI تحویل‌ها clears everything -> 30, no filters
  await ev(`(function(){ var els=[...document.querySelectorAll('#delivKpis .kpi')]; var el=els.find(e=>(e.querySelector('.k-l')||{}).textContent==='تحویل‌ها'); el.click(); return 'ok'; })()`);
  await sleep(700);
  const clr = await evj(`(function(){ return JSON.stringify({ n: delivTypeFilteredList().length, g: delivGroupFilter, t: delivTypeFilter, s: delivStatusFilter, fi: delivHasItemsOnly, fb: delivHasBeneficiaryOnly, q: document.getElementById('delivQ').value }); })()`);
  check('delivery: KPI تحویل‌ها clears all filters (30)', clr.n === 30 && clr.g === '' && clr.t === '' && clr.s === '' && !clr.fi && !clr.fb && clr.q === '', JSON.stringify(clr));

  check('no console errors during verify run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.consoleErrors = consoleErrors;
  results.passes = passes;
  results.failures = failures;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('VERIFY-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: verify hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
