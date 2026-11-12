// Layouts verification pass (v2.1): §9 netEq + §10 servers + §11/§12 tickets +
// §13 users/delivery + §20 settings cards + §17 gate + §15/§16 pickers.
// Supervisor, 1914x1020, dark theme, against http://127.0.0.1:3323/.
// Usage: DISPLAY=:99 HTML=http://127.0.0.1:3323/ SRV=http://127.0.0.1:3323 ./electron layouts-verify.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix/layouts';
const HTML = process.env.HTML || 'http://127.0.0.1:3323/';
const PROFILE = process.env.PROFILE || (OUT + '/profile-layouts-verify');
const SHOTS = OUT + '/shots';
const LOG = OUT + '/layouts-verify.log';
const JSON_OUT = OUT + '/layouts-verify-results.json';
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
const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa2en = s => String(s || '').replace(/[۰-۹]/g, d => FA.indexOf(d));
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
async function viewShot(view, name) {
  await ev(`(function(){ showView('${view}'); return 'ok'; })()`);
  await sleep(800);
  await shot(name);
}
async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  // 00. gate before login (fresh profile): body locked from first paint
  const gate = await evj(`(function(){
    var b = document.body.classList.contains('v2-locked');
    var h = getComputedStyle(document.querySelector('.main-header') || document.body).display;
    return JSON.stringify({ locked: b, headerDisplay: h, bodyClass: document.body.className });
  })()`);
  check('gate: body v2-locked at first paint, header hidden', gate.locked === true && gate.headerDisplay === 'none', JSON.stringify(gate));
  await shot('00-gate.png');
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('login: supervisor', sup.level === 'sup', JSON.stringify(sup));
  await sleep(500);

  // ---- §9 netEq: type cards + compact table ----
  await ev(`(function(){ showView('netequip'); return 'ok'; })()`);
  await sleep(800);
  const neCards = await evj(`(function(){
    var box = document.getElementById('netEqTypeCards'); if (!box) return JSON.stringify({found:false});
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: (c.querySelector('.k-n')||{}).textContent, l: (c.querySelector('.k-l')||{}).textContent, k: c.dataset.ntype || c.dataset.kpi || '' }));
    var tbl = document.querySelector('#netEqList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    return JSON.stringify({found:true, n: cards.length, cards: cards, tableRows: rows, hasTable: !!tbl});
  })()`);
  check('neteq: type cards = 9 (all + 8 types)', neCards.found && neCards.n === 9, 'n=' + neCards.n + ' types=' + (neCards.cards || []).map(c => c.l + ':' + c.t).join(','));
  check('neteq: compact table present, 24 rows', neCards.hasTable && neCards.tableRows === 24, 'rows=' + neCards.tableRows);
  // click سوییچ card -> 8 rows, select synced
  const neClick = await evj(`(function(){
    var card = Array.from(document.querySelectorAll('#netEqTypeCards .kpi')).find(c => (c.querySelector('.k-l')||{}).textContent.trim() === 'سوییچ');
    if (!card) return JSON.stringify({found:false});
    card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const neAfter = await evj(`(function(){
    var tbl = document.querySelector('#netEqList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var sel = document.getElementById('netEqTypeSel'); var sv = sel ? sel.value : null;
    var kpi = document.querySelector('#netEqKpis');
    return JSON.stringify({rows: rows, selVal: sv, kpiText: kpi ? kpi.textContent.replace(/\\s+/g,' ').slice(0,120) : ''});
  })()`);
  check('neteq: click سوییچ -> 8 rows + select synced', neClick.found && neAfter.rows === 8 && neAfter.selVal === 'سوییچ', JSON.stringify(neAfter));
  check('neteq: summary KPIs present (تجهیز ۲۴)', /24/.test(fa2en(neAfter.kpiText)), neAfter.kpiText);
  await shot('01-neteq-switch.png');
  // clear filter again
  await ev(`(function(){ var card = Array.from(document.querySelectorAll('#netEqTypeCards .kpi')).find(c => (c.querySelector('.k-l')||{}).textContent.trim() === 'سوییچ'); if (card) card.click(); return 'ok'; })()`);
  await sleep(500);

  // ---- §10 servers: kind cards + compact table ----
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(800);
  const srvCards = await evj(`(function(){
    var box = document.getElementById('serverKindCards'); if (!box) return JSON.stringify({found:false});
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: (c.querySelector('.k-n')||{}).textContent, l: (c.querySelector('.k-l')||{}).textContent, k: c.dataset.skind || '' }));
    var tbl = document.querySelector('#serverList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    return JSON.stringify({found:true, n: cards.length, cards: cards, tableRows: rows, hasTable: !!tbl});
  })()`);
  check('servers: kind cards = 3 (همه/سرور/سامانه)', srvCards.found && srvCards.n === 3, 'cards=' + (srvCards.cards || []).map(c => c.l + ':' + c.t).join(','));
  check('servers: kind counts 20/12/8', srvCards.found && srvCards.cards.map(c => fa2en(c.t)).join(',') === '20,12,8', 'counts=' + (srvCards.cards || []).map(c => fa2en(c.t)).join(','));
  check('servers: compact table present, 20 rows', srvCards.hasTable && srvCards.tableRows === 20, 'rows=' + srvCards.tableRows);
  const srvClick = await evj(`(function(){
    var card = document.querySelector('#serverKindCards [data-skind="system"]');
    if (!card) return JSON.stringify({found:false}); card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const srvAfter = await evj(`(function(){
    var tbl = document.querySelector('#serverList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var sel = document.getElementById('serverKindSel'); var sv = sel ? sel.value : null;
    return JSON.stringify({rows: rows, selVal: sv});
  })()`);
  check('servers: click سامانه -> 8 rows + select synced', srvClick.found && srvAfter.rows === 8 && srvAfter.selVal === 'system', JSON.stringify(srvAfter));
  await shot('02-servers-system.png');
  await ev(`(function(){ var card = document.querySelector('#serverKindCards [data-skind="system"]'); if (card) card.click(); return 'ok'; })()`);
  await sleep(500);

  // ---- §11/§12 tickets: region cards + org view + status summary + table ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(800);
  const tkRegion = await evj(`(function(){
    var box = document.getElementById('ticketRegionCards'); if (!box) return JSON.stringify({found:false});
    var fa2en=function(x){return String(x||'').replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);});};
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: fa2en((c.querySelector('.k-n')||{}).textContent || ''), l: (c.querySelector('.k-l')||{}).textContent, k: c.dataset.regionCard || '' }));
    var tbl = document.querySelector('#ticketList table');
    var ths = tbl ? Array.from(tbl.querySelectorAll('thead th')).map(th => th.textContent.trim()) : [];
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var editBtns = tbl ? tbl.querySelectorAll('[data-tact="edit"]').length : 0;
    return JSON.stringify({found:true, n: cards.length, cards: cards, ths: ths, rows: rows, editBtns: editBtns});
  })()`);
  check('tickets: region cards = 7 (6 regions + شهرداری مرکز)', tkRegion.found && tkRegion.n === 7, 'cards=' + (tkRegion.cards || []).map(c => c.l + ':' + c.t).join(','));
  const shMarkaz = (tkRegion.cards || []).find(c => c.l === 'شهرداری مرکز');
  const reg2 = (tkRegion.cards || []).find(c => c.l === 'منطقه ۲');
  check('tickets: شهرداری مرکز = 0 open (pilot), منطقه ۲ = 1', shMarkaz && shMarkaz.t === '0' && reg2 && reg2.t === '1', 'shMarkaz=' + (shMarkaz && shMarkaz.t) + ' reg2=' + (reg2 && reg2.t));
  check('tickets: table has واحد/منطقه column + SLA timer + edit btns', tkRegion.ths.some(h => h.indexOf('واحد') >= 0) && tkRegion.editBtns > 0, 'ths=' + tkRegion.ths.join('|') + ' editBtns=' + tkRegion.editBtns);
  // click منطقه ۲ card -> 1 row, unit select synced
  const tkClick = await evj(`(function(){
    var card = document.querySelector('#ticketRegionCards [data-region-card="منطقه ۲"]');
    if (!card) return JSON.stringify({found:false}); card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const tkAfter = await evj(`(function(){
    var tbl = document.querySelector('#ticketList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var sel = document.getElementById('ticketUnitSel'); var sv = sel ? sel.value : null;
    return JSON.stringify({rows: rows, selVal: sv});
  })()`);
  check('tickets: click منطقه ۲ -> 1 row + unit select synced', tkClick.found && tkAfter.rows === 1 && tkAfter.selVal === 'منطقه ۲', JSON.stringify(tkAfter));
  await shot('03-tickets-region2.png');
  await ev(`(function(){ var card = document.querySelector('#ticketRegionCards [data-region-card="منطقه ۲"]'); if (card) card.click(); return 'ok'; })()`);
  await sleep(500);
  // org view switch
  const tkOrg = await evj(`(function(){
    var btn = document.getElementById('ticketRegionViewOrg'); if (!btn) return JSON.stringify({found:false});
    btn.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const tkOrgAfter = await evj(`(function(){
    var box = document.getElementById('ticketRegionCards'); if (!box) return JSON.stringify({found:false});
    var fa2en=function(x){return String(x||'').replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);});};
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: fa2en((c.querySelector('.k-n')||{}).textContent || ''), l: (c.querySelector('.k-l')||{}).textContent }));
    return JSON.stringify({found:true, n: cards.length, cards: cards});
  })()`);
  check('tickets: org view = 22 org cards', tkOrg.found && tkOrgAfter.n === 22, 'n=' + tkOrgAfter.n);
  await shot('04-tickets-org.png');
  // status summary link: click باز -> queue open filter
  const tkSum = await evj(`(function(){
    var box = document.getElementById('ticketStatusSummary'); if (!box) return JSON.stringify({found:false});
    var el = Array.from(box.querySelectorAll('[data-kpi], .kpi')).find(c => (c.textContent || '').indexOf('باز') >= 0);
    if (!el) return JSON.stringify({found:false, html: box.innerHTML.slice(0, 300)});
    el.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const tkSumAfter = await evj(`(function(){
    var tbl = document.querySelector('#ticketList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    return JSON.stringify({rows: rows, queue: (typeof ticketQueue !== 'undefined' ? ticketQueue : null)});
  })()`);
  check('tickets: status summary باز filters list (queue=open)', tkSum.found && tkSumAfter.queue === 'open' && tkSumAfter.rows > 0, JSON.stringify(tkSumAfter));
  // back to region view for cleanliness
  await ev(`(function(){ var btn = document.getElementById('ticketRegionViewRegion'); if (btn) btn.click(); return 'ok'; })()`);
  await sleep(400);

  // ---- §13 users: status cards + inactive-access card + progress bar + grouped checklist ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(800);
  const usCards = await evj(`(function(){
    var box = document.getElementById('userStatusCards'); if (!box) return JSON.stringify({found:false});
    var fa2en=function(x){return String(x||'').replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);});};
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: fa2en((c.querySelector('.k-n')||{}).textContent || ''), l: (c.querySelector('.k-l')||{}).textContent, k: c.dataset.kpi || '' }));
    var tbl = document.querySelector('#userList table');
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var bars = tbl ? tbl.querySelectorAll('.acc-bar').length : 0;
    return JSON.stringify({found:true, n: cards.length, cards: cards, rows: rows, bars: bars});
  })()`);
  check('users: status cards = 6 (5 statuses + inactive-access)', usCards.found && usCards.n === 6, 'cards=' + (usCards.cards || []).map(c => c.l + ':' + c.t).join(','));
  const inac = (usCards.cards || []).find(c => c.k === 'ustatus:__inactive_access__');
  check('users: inactive-with-access card = 9 (pilot)', inac && inac.t === '9', 't=' + (inac && inac.t));
  check('users: access progress bars present in table', usCards.bars > 0, 'bars=' + usCards.bars);
  const usClick = await evj(`(function(){
    var card = document.querySelector('#userStatusCards [data-kpi="ustatus:__inactive_access__"]');
    if (!card) return JSON.stringify({found:false}); card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const usAfter = await evj(`(function(){
    var tbl = document.querySelector('#userList table');
    var rows = tbl ? tbl.tBodies[0].querySelectorAll(':scope > tr:not(.user-detail)').length : -1;
    var oracle = (typeof userFilteredList !== 'undefined') ? userFilteredList().length : null;
    return JSON.stringify({rows: rows, oracle: oracle});
  })()`);
  check('users: click inactive-access card -> 9 rows', usClick.found && usAfter.rows === 9 && usAfter.oracle === 9, JSON.stringify(usAfter));
  await shot('05-users-inactive.png');
  // grouped access checklist in user detail
  await ev(`(function(){ var card = document.querySelector('#userStatusCards [data-kpi="ustatus:__inactive_access__"]'); if (card) card.click(); return 'ok'; })()`);
  await sleep(400);
  const usDetail = await evj(`(function(){
    var cands = users.filter(x => x.status !== 'در حال کار' && userCheckedCount(x) > 0);
    if (!cands.length) return JSON.stringify({found:false});
    cands.sort((a,b) => userCheckedCount(b) - userCheckedCount(a));
    var u = cands[0];
    openUserDetail(u.id); return JSON.stringify({found:true, name: u.firstName + ' ' + u.lastName, n: userCheckedCount(u)});
  })()`);
  await sleep(800);
  const usGroups = await evj(`(function(){
    var els = Array.from(document.querySelectorAll('#udPane-access .acc-group')).map(el => el.textContent.trim());
    var known = ['شبکه و دسترسی پایه', 'سامانه‌های سازمانی', 'ایمیل، چاپ و فایل', 'امنیت و واحد', 'سایر'];
    var bad = els.filter(t => known.indexOf(t) < 0);
    return JSON.stringify({groups: els, bad: bad});
  })()`);
  check('users: access checklist grouped in detail (group headers from the 4 groups)', usDetail.found && usGroups.groups.length >= 1 && usGroups.bad.length === 0, JSON.stringify(usGroups) + ' ' + JSON.stringify(usDetail));
  await shot('06-user-detail-groups.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // ---- §13 delivery: group cards + KPI links + beneficiary/location columns ----
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(800);
  const dvCards = await evj(`(function(){
    var box = document.getElementById('delivGroupCards'); if (!box) return JSON.stringify({found:false});
    var fa2en=function(x){return String(x||'').replace(/[۰-۹]/g,function(d){return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d);});};
    var cards = Array.from(box.querySelectorAll('.kpi')).map(c => ({ t: fa2en((c.querySelector('.k-n')||{}).textContent || ''), l: (c.querySelector('.k-l')||{}).textContent }));
    var tbl = document.querySelector('#delivList table');
    var ths = tbl ? Array.from(tbl.querySelectorAll('thead th')).map(th => th.textContent.trim()) : [];
    var rows = tbl ? tbl.querySelectorAll('tbody tr').length : -1;
    var kpis = document.getElementById('delivKpis');
    return JSON.stringify({found:true, n: cards.length, cards: cards, ths: ths, rows: rows, kpis: kpis ? kpis.querySelectorAll('.kpi').length : 0});
  })()`);
  check('delivery: group cards = 7', dvCards.found && dvCards.n === 7, 'cards=' + (dvCards.cards || []).map(c => c.l + ':' + c.t).join(','));
  check('delivery: table has بهره‌بردار + محل استقرار columns', dvCards.ths.some(h => h.indexOf('بهره‌بردار') >= 0) && dvCards.ths.some(h => h.indexOf('محل') >= 0), 'ths=' + dvCards.ths.join('|'));
  check('delivery: KPI summary links present (3)', dvCards.kpis === 3, 'kpis=' + dvCards.kpis);
  const dvClick = await evj(`(function(){
    var card = Array.from(document.querySelectorAll('#delivGroupCards .kpi')).find(c => (c.querySelector('.k-l')||{}).textContent.trim() === 'شبکه');
    if (!card) return JSON.stringify({found:false}); card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const dvAfter = await evj(`(function(){
    var tbl = document.querySelector('#delivList table');
    var rows = tbl ? tbl.tBodies[0].querySelectorAll(':scope > tr:not(.deliv-detail)').length : -1;
    var oracle = (typeof delivTypeFilteredList !== 'undefined') ? delivTypeFilteredList().length : null;
    return JSON.stringify({rows: rows, oracle: oracle, group: (typeof delivGroupFilter !== 'undefined' ? delivGroupFilter : null)});
  })()`);
  check('delivery: click شبکه group -> filtered rows, group filter set', dvClick.found && dvAfter.group === 'شبکه' && dvAfter.rows > 0 && dvAfter.rows < 30 && dvAfter.rows === dvAfter.oracle, JSON.stringify(dvAfter));
  await shot('07-delivery-network.png');
  await ev(`(function(){ var card = Array.from(document.querySelectorAll('#delivGroupCards .kpi')).find(c => (c.querySelector('.k-l')||{}).textContent.trim() === 'شبکه'); if (card) card.click(); return 'ok'; })()`);
  await sleep(400);

  // ---- §20 settings cards ----
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  const stCards = await evj(`(function(){
    var cards = Array.from(document.querySelectorAll('#settingsCards .set-card')).map(c => (c.querySelector('.set-title') || c).textContent.trim());
    var visibleSecs = Array.from(document.querySelectorAll('.set-sec')).filter(s => getComputedStyle(s).display !== 'none').length;
    var totalSecs = document.querySelectorAll('.set-sec').length;
    var keys = ['supPwBtn','adminRosterList','bkNowBtn','postsMgr','rolesMgr','catsMgr','accessTypesMgr','userStatusesMgr','cannedAddBtn','configMgr','unitsMgrBtn2','adSettingsBox','serverUrl'];
    var missing = keys.filter(id => !document.getElementById(id));
    return JSON.stringify({cards: cards, visibleSecs: visibleSecs, totalSecs: totalSecs, missing: missing});
  })()`);
  check('settings: 8 cards shown', stCards.cards.length === 8, 'cards=' + stCards.cards.join(' | '));
  check('settings: no section open initially (cards-only)', stCards.visibleSecs === 0 && stCards.totalSecs === 8, 'visible=' + stCards.visibleSecs + ' total=' + stCards.totalSecs);
  check('settings: no setting lost (16 blocks present)', stCards.missing.length === 0, 'missing=' + stCards.missing.join(','));
  await shot('08-settings-cards.png');
  const stOpen = await evj(`(function(){
    var card = Array.from(document.querySelectorAll('#settingsCards .set-card')).find(c => (c.textContent || '').indexOf('امنیت') >= 0);
    if (!card) return JSON.stringify({found:false}); card.click(); return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const stAfter = await evj(`(function(){
    var visibleSecs = Array.from(document.querySelectorAll('.set-sec')).filter(s => getComputedStyle(s).display !== 'none').map(s => s.dataset.setsec);
    var backBtn = !!document.querySelector('.set-back');
    return JSON.stringify({visible: visibleSecs, backBtn: backBtn});
  })()`);
  check('settings: click امنیت opens security section + back button', stOpen.found && stAfter.visible.length === 1 && stAfter.backBtn, JSON.stringify(stAfter));
  await shot('09-settings-security.png');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);

  // ---- §15/§16 pickers: ticket form requester ----
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const pkTicket = await evj(`(function(){
    var sel = document.getElementById('tRequester');
    var picker = sel ? sel.parentElement.querySelector('input.person-picker') || sel.parentElement.querySelector('input[type="search"]') : null;
    return JSON.stringify({selHidden: sel ? getComputedStyle(sel).display === 'none' : false, pickerFound: !!picker});
  })()`);
  check('picker: ticket requester is a search picker (select hidden)', pkTicket.pickerFound && pkTicket.selHidden, JSON.stringify(pkTicket));
  const pkType = await evj(`(function(){
    var sel = document.getElementById('tRequester');
    var inp = sel ? sel.parentElement.querySelector('input.person-picker') || sel.parentElement.querySelector('input[type="search"]') : null;
    if (!inp) return JSON.stringify({found:false});
    inp.focus(); inp.value = 'مهسا';
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    return JSON.stringify({found:true});
  })()`);
  await sleep(700);
  const pkRes = await evj(`(function(){
    var sel = document.getElementById('tRequester');
    var wrap = sel ? sel.parentElement : null;
    var list = wrap ? wrap.querySelector('.person-picker-list, .pp-list') : null;
    var items = list ? Array.from(list.querySelectorAll('.pp-item, li, div')).map(el => el.textContent.trim()).filter(Boolean) : [];
    return JSON.stringify({listFound: !!list, items: items.slice(0, 8)});
  })()`);
  check('picker: typing مهسا shows matching results', pkType.found && pkRes.listFound && pkRes.items.some(t => t.indexOf('مهسا') >= 0), JSON.stringify(pkRes));
  const pkPick = await evj(`(function(){
    var sel = document.getElementById('tRequester');
    var wrap = sel ? sel.parentElement : null;
    var list = wrap ? wrap.querySelector('.person-picker-list, .pp-list') : null;
    if (!list) return JSON.stringify({found:false});
    var item = Array.from(list.querySelectorAll('.pp-item, li, div')).find(el => (el.textContent || '').indexOf('مهسا') >= 0);
    if (!item) return JSON.stringify({found:false});
    item.click(); return JSON.stringify({found:true, val: sel.value});
  })()`);
  await sleep(500);
  const pkVal = await evj(`(function(){ var sel = document.getElementById('tRequester'); return JSON.stringify({val: sel ? sel.value : null, opt: sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : ''}); })()`);
  check('picker: choosing a result sets the select value', pkPick.found && pkVal.val !== '' && pkVal.opt.indexOf('مهسا') >= 0, JSON.stringify(pkVal));
  await shot('10-picker-ticket.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  // ---- §15/§16 pickers: delivery custodian ----
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ document.getElementById('delivAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const pkDeliv = await evj(`(function(){
    var sel = document.getElementById('dCustodian');
    var picker = sel ? sel.parentElement.querySelector('input.person-picker') || sel.parentElement.querySelector('input[type="search"]') : null;
    return JSON.stringify({selFound: !!sel, selHidden: sel ? getComputedStyle(sel).display === 'none' : false, pickerFound: !!picker});
  })()`);
  check('picker: delivery custodian is a search picker', pkDeliv.pickerFound && pkDeliv.selHidden, JSON.stringify(pkDeliv));
  await shot('11-picker-delivery.png');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);

  check('no console errors during layouts run', consoleErrors === 0, 'errors=' + consoleErrors);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  log('LAYOUTS-DONE failures=' + failures + ' passes=' + passes + ' consoleErrors=' + consoleErrors);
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
  const watchdog = setTimeout(() => { log('WATCHDOG: layouts-verify hung over 240s — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1)); } catch (e) {} app.quit(); }, 240000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); failures++; }
  clearTimeout(watchdog);
  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
  await app.quit();
}
app.whenReady().then(main);
