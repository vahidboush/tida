// check-v321.js — v3.22 drivercheck (marker v3.22-TICKET-BULK-CATEGORY):
// «دسته» select (#bulkCat) in the ticket bulk bar: bulk-changes the category
// of all selected tickets at once — same op gate as the bulk apply + same
// path as the single-ticket category edit (tDetailCat): ticketHist
// «دسته از … به … تغییر کرد (دسته‌جمعی)» + categoryId, and the old topic
// resets (it belonged to the old category, like the detail form refills
// topics on a category change). Tickets already in the target category are
// left alone (no new history) but still counted in the toast, like the other
// bulk fields. Nothing chosen in any of the four selects -> the current
// toast, selection stays. One save + one render for the whole batch;
// selection is cleared. Server-side state is verified via /api/records
// after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.22).
// Writes v321-results.json + v321-console.log
// Usage: bash v2/driver/run-one.sh v321 check-v321.js profile-v321 [EXPECTED_VER=3.21]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v321');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.22';
const LOG = OUT + '/v321-console.log';
const JSON_OUT = OUT + '/v321-results.json';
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

async function ticketState(id) {
  return evj(`(function(){
    var t=tickets.find(x=>x.id===${J(id)});
    if(!t) return JSON.stringify({found:false});
    return JSON.stringify({found:true, status:t.status, categoryId:t.categoryId||'',
      topicId:t.topicId||'',
      hist:(t.history||[]).map(h=>h.text||'').slice(0,4)});
  })()`);
}

// Server-side ticket state (proves the save pushed the change, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', categoryId:d.categoryId||'',
      topicId:d.topicId||'',
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,3)});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      catSel: !!document.getElementById('bulkCat') });
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkApply() {
  await ev(`(function(){ var b=document.getElementById('bulkApplyBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function setBulkCat(catId) {
  await ev(`(function(){ var s=document.getElementById('bulkCat'); if(s) s.value=${J(catId)}; return 'ok'; })()`);
  await sleep(300);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V321-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V321-0 built HTML shows ' + EXPECTED_VER + ' + bulk category (bulkCat, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkCat') >= 0 && built.indexOf('id="bulkCat"') >= 0 && tpl.indexOf('v3.22-TICKET-BULK-CATEGORY') >= 0 && tpl.indexOf("requireAdmin('اقدام دسته‌جمعی'") >= 0, 'bulkCat in built=' + (built.indexOf('bulkCat') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.22-TICKET-BULK-CATEGORY') >= 0));
  check('V321-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V321-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V321-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V321-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317/v319/v320): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    var tok = admin.token; // capture BEFORE lock() (lock clears the token)
    admin.lock();
    admin.unlock('op', e.name, tok, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level, hasToken: !!admin.token });
  })()`);
  if (!sw) { check('V321-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V321-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 in tc-software + 1 with a topic + 1 already tc-network + 1 gate =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V321-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, cat, topic){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v321 (' + id + ')', desc: 'فیکسچر درایور v321', type: 'incident', categoryId: cat, topicId: topic || '', priority: 'medium', status: 'open', solution: '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() })); };
    mk('T-V321-OPEN1', 'tc-software', ''); mk('T-V321-OPEN2', 'tc-software', '');
    mk('T-V321-TOPIC', 'tc-software', 'tc-software-1');
    mk('T-V321-SAME', 'tc-network', ''); mk('T-V321-GATE', 'tc-software', '');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V321-OPEN1','T-V321-OPEN2','T-V321-TOPIC','T-V321-SAME','T-V321-GATE'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V321-OPEN1');
  check('V321-5 fixtures created (2 tc-software + 1 with topic + 1 already tc-network + 1 gate) and on the server', ids.all === true && srvFx.found === true && srvFx.categoryId === 'tc-software', JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): bulk bar offers every ticketCats category =================
  const gate = await evj(`(function(){
    ticketBulkSel.add('T-V321-OPEN1');
    var h = ticketBulkBarHtml();
    ticketBulkSel.delete('T-V321-OPEN1');
    return JSON.stringify({ hasCat: h.indexOf('id="bulkCat"') >= 0, hasNet: h.indexOf('tc-network') >= 0,
      hasSoft: h.indexOf('tc-software') >= 0, hasEmpty: h.indexOf('— بدون تغییر —') >= 0,
      nOpts: (h.match(/<option value="tc-/g) || []).length, nCats: ticketCats.length });
  })()`);
  check('V321-6 bulk bar offers a «دسته» select with one option per ticketCats category + «— بدون تغییر —»', gate.hasCat === true && gate.hasNet === true && gate.hasSoft === true && gate.hasEmpty === true && gate.nOpts === gate.nCats && gate.nCats > 0, JSON.stringify(gate));

  // ================= list view: select the two tc-software fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V321-OPEN1');
  await clickRowCheckbox('T-V321-OPEN2');
  let bs = await bulkState();
  check('V321-7 selecting 2 fixtures shows the bulk bar (۲) with the «دسته» select', bs.selSize === 2 && bs.bar === true && bs.catSel === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('دسته') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, catSel: bs.catSel, text: bs.barText.slice(0, 80) }));

  // ================= negative: nothing chosen in any of the four selects -> toast, selection stays =================
  await clickBulkApply();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V321-OPEN1');
  check('V321-8 nothing chosen: toast asks to choose something and the selection stays (2), categories unchanged', tt.indexOf('چیزی برای اعمال انتخاب نشده است') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.categoryId === 'tc-software', 'toast=' + tt + ' sel=' + bs.selSize + ' cat=' + sE1.categoryId);

  // ================= bulk category change to tc-network =================
  await setBulkCat('tc-network');
  await clickBulkApply();
  const catLocal = await waitFor(async () => {
    const s1 = await ticketState('T-V321-OPEN1');
    const s2 = await ticketState('T-V321-OPEN2');
    return s1.categoryId === 'tc-network' && s2.categoryId === 'tc-network';
  }, 20000, 'bulk category applied locally');
  const s1 = await ticketState('T-V321-OPEN1');
  const s2 = await ticketState('T-V321-OPEN2');
  const svCat = await waitFor(async () => {
    const v1 = await serverTicketState('T-V321-OPEN1');
    const v2 = await serverTicketState('T-V321-OPEN2');
    return v1.categoryId === 'tc-network' && v2.categoryId === 'tc-network';
  }, 20000, 'bulk category applied on the server');
  const sv1 = await serverTicketState('T-V321-OPEN1');
  const sv2 = await serverTicketState('T-V321-OPEN2');
  bs = await bulkState();
  check('V321-9 bulk category change moves both fixtures to tc-network (local + server)', catLocal === true && svCat === true && s1.categoryId === 'tc-network' && s2.categoryId === 'tc-network' && sv1.categoryId === 'tc-network' && sv2.categoryId === 'tc-network', 'local=' + s1.categoryId + '/' + s2.categoryId + ' server=' + sv1.categoryId + '/' + sv2.categoryId);
  check('V321-10 bulk category writes «دسته از «نرم افزار» به «شبکه» تغییر کرد» in history locally and on the server', (s1.hist || []).some(h => h.indexOf('دسته از «نرم افزار» به «شبکه» تغییر کرد') >= 0) && (s2.hist || []).some(h => h.indexOf('دسته از «نرم افزار» به «شبکه» تغییر کرد') >= 0) && (sv1.hist || []).some(h => h.indexOf('دسته از «نرم افزار» به «شبکه» تغییر کرد') >= 0), 's1=' + JSON.stringify(s1.hist) + ' sv1=' + JSON.stringify(sv1.hist));
  check('V321-11 after bulk apply the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.catSel === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: fixture already in the target category =================
  await clickRowCheckbox('T-V321-SAME');
  bs = await bulkState();
  const negBar = bs.selSize === 1 && bs.bar === true && bs.catSel === true;
  await setBulkCat('tc-network');
  await clickBulkApply();
  await sleep(1500);
  const sS = await ticketState('T-V321-SAME');
  bs = await bulkState();
  tt = await toastText();
  check('V321-12 negative: fixture already in tc-network — bar + category select shown, apply changes nothing (no new «دسته از» history, category stays), toast still counts it, selection cleared', negBar === true && sS.categoryId === 'tc-network' && !(sS.hist || []).some(h => h.indexOf('دسته از') >= 0) && bs.selSize === 0 && bs.bar === false && tt.indexOf('۱ تیکت به‌روز شد') >= 0, 'cat=' + sS.categoryId + ' hist=' + JSON.stringify(sS.hist) + ' toast=' + tt);

  // ================= topic resets when the category changes =================
  await clickRowCheckbox('T-V321-TOPIC');
  await setBulkCat('tc-network');
  await clickBulkApply();
  const topicLocal = await waitFor(async () => {
    const s = await ticketState('T-V321-TOPIC');
    return s.categoryId === 'tc-network' && s.topicId === '';
  }, 20000, 'topic reset applied locally');
  const sT = await ticketState('T-V321-TOPIC');
  const svT = await serverTicketState('T-V321-TOPIC');
  check('V321-13 topic reset: bulk category change clears the old category\u2019s topic (local + server)', topicLocal === true && sT.topicId === '' && svT.categoryId === 'tc-network' && svT.topicId === '', 'local=' + sT.categoryId + '/' + sT.topicId + ' server=' + svT.categoryId + '/' + svT.topicId);

  // ================= gate negative: locked-out requireAdmin('op') does not run =================
  const gateNeg = await evj(`(function(){
    admin.lock(); window.__gateRan = false;
    requireAdmin('گیت تستی v321', function(){ window.__gateRan = true; }, 'op');
    return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') });
  })()`);
  await sleep(800);
  const gateNeg2 = await evj(`(function(){ return JSON.stringify({ ran: !!window.__gateRan, dlg: !!document.getElementById('adminUser') }); })()`);
  const sG = await ticketState('T-V321-GATE');
  await ev(`(function(){ var c=document.getElementById('adminCancel'); if(c) c.click(); return 'ok'; })()`);
  await sleep(600);
  const sup2 = await loginAs('supervisor', '1234', 'sup');
  check('V321-14 gate negative: locked requireAdmin(op) does not run and opens the login dialog; gate fixture unchanged; supervisor can log back in', gateNeg.ran === false && gateNeg2.dlg === true && sG.categoryId === 'tc-software' && sup2.level === 'sup', JSON.stringify({ ran: gateNeg2.ran, dlg: gateNeg2.dlg, gateCat: sG.categoryId, level: sup2.level }));

  // ================= no selection -> no bulk bar / no category select =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  bs = await bulkState();
  check('V321-15 with nothing selected there is no bulk bar and no bulk-category select', bs.selSize === 0 && bs.bar === false && bs.catSel === false, JSON.stringify(bs));
  check('V321-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
