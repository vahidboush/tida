// check-v320.js — v3.20 drivercheck (marker v3.20-TICKET-BULK-RESOLVE):
// «حل کردن انتخاب‌شده‌ها» button in the ticket bulk bar: resolves all
// selected OPEN tickets at once with one shared solution — same op gate as
// the bulk apply + same path as the single-ticket resolve (t.solution +
// setTicketStatus to resolved with resolvedAt, history + logChange). Only
// open tickets are resolved; already-resolved/closed selections are skipped
// and counted in the toast. Cancelled prompt or empty solution -> no change,
// selection stays. One save + one render for the whole batch; selection is
// cleared. Server-side state is verified via /api/records after the save.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.20).
// Writes v320-results.json + v320-console.log
// Usage: bash v2/driver/run-one.sh v320 check-v320.js profile-v320 [EXPECTED_VER=3.19]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v320');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.20';
const LOG = OUT + '/v320-console.log';
const JSON_OUT = OUT + '/v320-results.json';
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
const SOL = 'راه‌حل تستی v320';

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
    return JSON.stringify({found:true, status:t.status, solution:t.solution||'',
      hist:(t.history||[]).map(h=>h.text||'').slice(0,4),
      resolvedAt: t.resolvedAt || ''});
  })()`);
}

// Server-side ticket state (proves the save pushed the resolve, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', solution:d.solution||'',
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,3),
      resolvedAt: d.resolvedAt || ''});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      resolveBtn: !!document.getElementById('bulkResolveBtn') });
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkResolve() {
  await ev(`(function(){ var b=document.getElementById('bulkResolveBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V320-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V320-0 built HTML shows ' + EXPECTED_VER + ' + bulk-resolve (bulkResolveBtn, ticketBulkResolve, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkResolveBtn') >= 0 && built.indexOf('function ticketBulkResolve') >= 0 && tpl.indexOf('v3.20-TICKET-BULK-RESOLVE') >= 0, 'bulkResolveBtn in built=' + (built.indexOf('bulkResolveBtn') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.20-TICKET-BULK-RESOLVE') >= 0));
  check('V320-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V320-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V320-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V320-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317/v319): scoped software expert R-P12.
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
  if (!sw) { check('V320-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V320-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 3 open + 1 already-resolved + 1 closed =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V320-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, st, sol){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v320 (' + id + ')', desc: 'فیکسچر درایور v320', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: st, solution: sol || '', requesterId: ${J(fx.inScopeUserId)}, assigneeId: '', createdAt: new Date().toISOString() })); };
    mk('T-V320-OPEN1', 'open', ''); mk('T-V320-OPEN2', 'open', ''); mk('T-V320-OPEN3', 'open', '');
    mk('T-V320-RESOLVED', 'resolved', 'راه‌حل قبلی'); mk('T-V320-CLOSED', 'closed', '');
    return 'ok'; })()`);
  // Push the fixtures to the server (server-side verification needs them there), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V320-OPEN1','T-V320-OPEN2','T-V320-OPEN3','T-V320-RESOLVED','T-V320-CLOSED'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V320-OPEN1');
  check('V320-5 fixtures created (3 open + 1 already-resolved + 1 closed) and on the server', ids.all === true && srvFx.found === true, JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): ticketBulkResolve exists =================
  const gate = await evj(`(function(){
    return JSON.stringify({ bulkFn: typeof ticketBulkResolve === 'function' });
  })()`);
  check('V320-6 ticketBulkResolve exists', gate.bulkFn === true, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V320-OPEN1');
  await clickRowCheckbox('T-V320-OPEN2');
  let bs = await bulkState();
  check('V320-7 selecting 2 open fixtures shows the bulk bar (۲) with the «حل کردن انتخاب‌شده‌ها» button', bs.selSize === 2 && bs.bar === true && bs.resolveBtn === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('حل کردن انتخاب‌شده‌ها') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, resolveBtn: bs.resolveBtn, text: bs.barText.slice(0, 80) }));

  // ================= negative: empty solution -> toast, selection stays =================
  await clickBulkResolve();
  let tt = await toastText();
  bs = await bulkState();
  const sE1 = await ticketState('T-V320-OPEN1');
  check('V320-8 empty solution: toast asks for the solution and the selection stays (2), ticket still open', tt.indexOf('راه‌حل را بنویس') >= 0 && bs.selSize === 2 && bs.bar === true && sE1.status === 'open' && sE1.solution === '', 'toast=' + tt + ' sel=' + bs.selSize + ' status=' + sE1.status);

  // ================= bulk resolve with the shared solution =================
  await ev(`(function(){ window.__promptQueue = [${J(SOL)}]; return 'ok'; })()`);
  await clickBulkResolve();
  const resolvedLocal = await waitFor(async () => {
    const s1 = await ticketState('T-V320-OPEN1');
    const s2 = await ticketState('T-V320-OPEN2');
    return s1.status === 'resolved' && s2.status === 'resolved';
  }, 20000, 'bulk resolve applied locally');
  const s1 = await ticketState('T-V320-OPEN1');
  const s2 = await ticketState('T-V320-OPEN2');
  const svResolved = await waitFor(async () => {
    const v1 = await serverTicketState('T-V320-OPEN1');
    const v2 = await serverTicketState('T-V320-OPEN2');
    return v1.status === 'resolved' && v2.status === 'resolved';
  }, 20000, 'bulk resolve applied on the server');
  const sv1 = await serverTicketState('T-V320-OPEN1');
  const sv2 = await serverTicketState('T-V320-OPEN2');
  bs = await bulkState();
  check('V320-9 bulk resolve moves both fixtures to resolved with the shared solution + resolvedAt (local + server)', resolvedLocal === true && svResolved === true && s1.solution === SOL && s2.solution === SOL && s1.resolvedAt !== '' && s2.resolvedAt !== '' && sv1.solution === SOL && sv2.solution === SOL, 'local=' + s1.status + '/' + s1.solution + ' server=' + sv1.status + '/' + sv1.solution);
  check('V320-10 bulk resolve writes «حل شد» in history locally and on the server', (s1.hist || []).some(h => h.indexOf('حل شد') >= 0) && (s2.hist || []).some(h => h.indexOf('حل شد') >= 0) && (sv1.hist || []).some(h => h.indexOf('حل شد') >= 0), 's1=' + JSON.stringify(s1.hist) + ' sv1=' + JSON.stringify(sv1.hist));
  check('V320-11 after bulk resolve the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.resolveBtn === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: already-resolved + closed are both skipped =================
  await clickRowCheckbox('T-V320-RESOLVED');
  await clickRowCheckbox('T-V320-CLOSED');
  bs = await bulkState();
  const negBar = bs.selSize === 2 && bs.bar === true && bs.resolveBtn === true;
  await ev(`(function(){ window.__promptQueue = [${J(SOL)}]; return 'ok'; })()`);
  await clickBulkResolve();
  await sleep(1500);
  const sR = await ticketState('T-V320-RESOLVED');
  const sC = await ticketState('T-V320-CLOSED');
  bs = await bulkState();
  tt = await toastText();
  check('V320-12 negative: 2 ineligible fixtures selected, bulk bar + resolve button shown', negBar === true, JSON.stringify({ sel: bs.selSize }));
  check('V320-13 negative: bulk resolve skips both — statuses/solution unchanged, no new «حل شد» history, selection cleared', sR.status === 'resolved' && sR.solution === 'راه‌حل قبلی' && sC.status === 'closed' && !(sR.hist || []).some(h => h.indexOf(SOL) >= 0) && !(sC.hist || []).some(h => h.indexOf('حل شد') >= 0) && bs.selSize === 0 && bs.bar === false && tt.indexOf('۲ تیکت رد شد') >= 0, 'resolved=' + sR.status + '/' + sR.solution + ' closed=' + sC.status + ' toast=' + tt);

  // ================= negative: cancelled prompt -> no change, selection stays =================
  await clickRowCheckbox('T-V320-OPEN3');
  bs = await bulkState();
  const cancelBar = bs.selSize === 1 && bs.bar === true && bs.resolveBtn === true;
  await ev(`(function(){ window.__promptBackup = window.prompt; window.prompt = function(){ return null; }; return 'ok'; })()`);
  await clickBulkResolve();
  const s3 = await ticketState('T-V320-OPEN3');
  bs = await bulkState();
  await ev(`(function(){ window.prompt = window.__promptBackup; return 'ok'; })()`);
  check('V320-14 negative: cancelled prompt — ticket still open, no solution, selection stays (1)', cancelBar === true && s3.status === 'open' && s3.solution === '' && !(s3.hist || []).some(h => h.indexOf('حل شد') >= 0) && bs.selSize === 1 && bs.bar === true, JSON.stringify({ st: s3.status, sol: s3.solution, sel: bs.selSize, bar: bs.bar }));

  // ================= no selection -> no bulk bar / no resolve button =================
  await ev(`(function(){ var b=document.getElementById('bulkClearBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);
  bs = await bulkState();
  check('V320-15 with nothing selected there is no bulk bar and no bulk-resolve button', bs.selSize === 0 && bs.bar === false && bs.resolveBtn === false, JSON.stringify(bs));
  check('V320-16 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
