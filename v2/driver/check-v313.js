// check-v313.js — v3.13 drivercheck (marker v3.13-TICKET-SELECT-ALL):
// Header «select all» checkbox in the ticket table: selects/deselects only
// the tickets on the current page (filtered + paginated), stays in sync with
// ticketBulkSel and the bulk bar, shows indeterminate when only some rows
// are selected, and refreshes correctly on page/filter change. Same gate as
// the row checkboxes (selection only — no new gate; the bulk apply keeps its
// op gate). AD bulk table (adBulkAll) is the style model.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.13).
// Writes v313-results.json + v313-console.log
// Usage: bash v2/driver/run-one.sh v313 check-v313.js profile-v313 [EXPECTED_VER=3.12]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v313');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.13';
const LOG = OUT + '/v313-console.log';
const JSON_OUT = OUT + '/v313-results.json';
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
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(400);
  }
  note('waitFor timed out: ' + label);
  return false;
}

async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||''}); })()`);
}

// Snapshot of the ticket table header/rows/bulk state on the current page.
async function pageState() {
  return evj(`(function(){
    var all = document.getElementById('tktBulkAll');
    var cbs = Array.prototype.slice.call(document.querySelectorAll('.tkt-bulk'));
    var bar = document.getElementById('ticketBulkBar');
    return JSON.stringify({ header: !!all,
      headerChecked: all ? !!all.checked : false,
      headerIndet: all ? !!all.indeterminate : false,
      rows: cbs.length, checked: cbs.filter(function (c) { return c.checked; }).length,
      selSize: ticketBulkSel.size, selIds: Array.from(ticketBulkSel).sort(),
      bulkBar: !!bar, bulkText: bar ? bar.textContent : '',
      page: v2Page.tickets });
  })()`);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V313-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V313-0 built HTML shows ' + EXPECTED_VER + ' + select-all (tktBulkAll, marker in template)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('tktBulkAll') >= 0 && tpl.indexOf('v3.13-TICKET-SELECT-ALL') >= 0, 'tktBulkAll in built=' + (built.indexOf('tktBulkAll') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.13-TICKET-SELECT-ALL') >= 0));
  check('V313-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V313-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V313-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V313-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // ================= fixtures: 15 extra tickets -> 30 total, 2 pages of 25/5 =================
  const fx = await evj(`(function(){
    var rq = (users[0] || {}).id || '';
    for (var i = 1; i <= 15; i++) {
      var id = 'T-V313-F' + (i < 10 ? '0' + i : i);
      if (!tickets.some(function (t) { return t.id === id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v313 (صفحه‌بندی ' + i + ')', desc: 'فیکسچر درایور v313', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'new', requesterId: rq, assigneeId: '', createdAt: new Date().toISOString() }));
    }
    return JSON.stringify({ total: tickets.length, rq: rq });
  })()`);
  check('V313-4 fixtures: 30 tickets total (15 pilot + 15 v313)', fx.total === 30, JSON.stringify(fx));

  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  let st = await pageState();
  check('V313-5 page 1 shows 25 rows and the header select-all checkbox exists', st.rows === 25 && st.header === true, JSON.stringify({ rows: st.rows, header: st.header }));
  check('V313-6 initial state: header unchecked, not indeterminate, no bulk bar, selection empty', st.headerChecked === false && st.headerIndet === false && st.bulkBar === false && st.selSize === 0, JSON.stringify(st));

  // ================= select all on page 1 =================
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-7 header click selects all 25 rows on page 1 (bulk bar shows ۲۵)', st.checked === 25 && st.selSize === 25 && st.headerChecked === true && st.headerIndet === false && st.bulkBar === true && st.bulkText.indexOf('۲۵') >= 0, JSON.stringify({ checked: st.checked, sel: st.selSize, bar: st.bulkText.slice(0, 40) }));
  const page1Ids = st.selIds.slice();

  // ================= uncheck one row -> indeterminate =================
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk'); if(c) c.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-8 unchecking one row: header indeterminate, unchecked, 24 selected, bar stays', st.headerIndet === true && st.headerChecked === false && st.selSize === 24 && st.checked === 24 && st.bulkBar === true, JSON.stringify({ indet: st.headerIndet, checked: st.headerChecked, sel: st.selSize }));

  // ================= header click from indeterminate -> all again =================
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-9 header click from indeterminate re-selects all 25 on the page', st.checked === 25 && st.selSize === 25 && st.headerChecked === true && st.headerIndet === false, JSON.stringify({ checked: st.checked, sel: st.selSize }));

  // ================= header click -> deselect all on the page =================
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-10 header click deselects all: 0 selected, bulk bar gone', st.checked === 0 && st.selSize === 0 && st.headerChecked === false && st.headerIndet === false && st.bulkBar === false, JSON.stringify(st));

  // ================= single row check -> indeterminate; uncheck -> clean =================
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk'); if(c) c.click(); return 'ok'; })()`);
  await sleep(700);
  st = await pageState();
  const oneSel = st.headerIndet === true && st.headerChecked === false && st.selSize === 1;
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk:checked'); if(c) c.click(); return 'ok'; })()`);
  await sleep(700);
  st = await pageState();
  check('V313-11 one row checked -> header indeterminate; unchecked -> header clean', oneSel && st.headerIndet === false && st.headerChecked === false && st.selSize === 0, 'oneSel=' + oneSel + ' after=' + JSON.stringify({ indet: st.headerIndet, sel: st.selSize }));

  // ================= page change: selection is per-page, header follows the page =================
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var n=document.querySelector('[data-pg="next"]'); if(n) n.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-12 page 2: 5 rows, none checked, header unchecked (selection stays 25)', st.page === 2 && st.rows === 5 && st.checked === 0 && st.headerChecked === false && st.headerIndet === false && st.selSize === 25 && st.bulkBar === true, JSON.stringify({ page: st.page, rows: st.rows, checked: st.checked, sel: st.selSize }));
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(700);
  st = await pageState();
  const page2ok = st.selSize === 30 && st.checked === 5 && st.headerChecked === true;
  await ev(`(function(){ var p=document.querySelector('[data-pg="prev"]'); if(p) p.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-13 select-all on page 2 -> 30 total; back on page 1 the header is checked', page2ok && st.page === 1 && st.rows === 25 && st.checked === 25 && st.headerChecked === true && st.headerIndet === false && st.selSize === 30, 'page2ok=' + page2ok + ' page1=' + JSON.stringify({ page: st.page, checked: st.checked, sel: st.selSize }));

  // ================= filter change: header follows the filtered page, selection kept =================
  // Clear first, then select exactly one «new» fixture (T-V313-F01 is on page 1)
  // so the closed filter shows rows none of which are selected.
  await ev(`(function(){ var b=document.getElementById('bulkClearBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id="T-V313-F01"]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(700);
  st = await pageState();
  check('V313-14a one fixture selected: header indeterminate, 1 selected', st.headerIndet === true && st.headerChecked === false && st.selSize === 1 && st.checked === 1, JSON.stringify({ indet: st.headerIndet, sel: st.selSize }));
  await ev(`(function(){ var s=document.getElementById('ticketStatusSel'); if(!s) return 'nosel'; s.value='closed'; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-14 filter closed: header unchecked (no closed ticket selected), selection still 1', st.rows === 4 && st.checked === 0 && st.headerChecked === false && st.headerIndet === false && st.selSize === 1 && st.bulkBar === true, JSON.stringify({ rows: st.rows, checked: st.checked, sel: st.selSize }));
  await ev(`(function(){ var s=document.getElementById('ticketStatusSel'); if(!s) return 'nosel'; s.value=''; s.dispatchEvent(new Event('change')); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-15 filter cleared: page 1 header indeterminate again (1 of 25 selected)', st.page === 1 && st.rows === 25 && st.checked === 1 && st.headerChecked === false && st.headerIndet === true && st.selSize === 1, JSON.stringify({ page: st.page, checked: st.checked, sel: st.selSize }));

  // ================= re-render persistence + bulk clear =================
  await ev(`(function(){ var a=document.getElementById('tktBulkAll'); if(a) a.click(); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ renderTicketList(); return 'ok'; })()`);
  await sleep(700);
  st = await pageState();
  check('V313-16 select-all + explicit re-render keeps the header checked and 25 selected', st.headerChecked === true && st.headerIndet === false && st.selSize === 25 && st.checked === 25, JSON.stringify({ hc: st.headerChecked, sel: st.selSize }));
  await ev(`(function(){ var b=document.getElementById('bulkClearBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(900);
  st = await pageState();
  check('V313-17 bulk clear: selection empty, header unchecked, bulk bar gone', st.selSize === 0 && st.checked === 0 && st.headerChecked === false && st.headerIndet === false && st.bulkBar === false, JSON.stringify(st));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
}

app.on('ready', async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    if (level === 2) { consoleErrors++; log('CONSOLE-ERROR ' + message); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('DRIVER-EXCEPTION ' + (e && e.stack || e)); failures++; }
  results.passes = passes;
  results.failures = failures;
  results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('TOTAL passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
  process.exit(failures === 0 ? 0 : 1);
});
