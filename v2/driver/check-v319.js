// check-v319.js — v3.19 drivercheck (marker v3.19-TICKET-BULK-REFER):
// «ارجاع انتخاب‌شده‌ها» button in the ticket bulk bar: refers all selected
// tickets at once to the destination picked in the bar's own #bulkAssignee
// select — same op gate as the bulk apply + same path as the single-ticket
// refer (canReferTicket + POST /api/tickets/{id}/refer — server audit,
// history + timeline). Resolved/closed tickets, tickets already referred
// to the same person, and tickets failing the refer gate are skipped and
// counted in the toast. Empty destination -> toast, no change, selection
// stays. One pull + one render for the whole batch; selection is cleared.
// Env: SRV=http://127.0.0.1:3323 (test server from run-one.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, EXPECTED_VER (default 3.19).
// Writes v319-results.json + v319-console.log
// Usage: bash v2/driver/run-one.sh v319 check-v319.js profile-v319 [EXPECTED_VER=3.18]
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/payegeh-danesh/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/payegeh-danesh/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v319');
const SRV = process.env.SRV || '';
const EXPECTED_VER = process.env.EXPECTED_VER || '3.19';
const LOG = OUT + '/v319-console.log';
const JSON_OUT = OUT + '/v319-results.json';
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

// Destination: seeded role-sw (server roster, ALL_UNITS scopes — no
// coverage check on the server for role-sw). Same id on client + server.
const DEST_ID = '3033414540'; // آرش نظری (role-sw, seeded)
const OTHER_OP = '1149495006'; // نیما عسگری (role-op, seeded) — not the current user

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
    return JSON.stringify({found:true, status:t.status, assigneeId:t.assigneeId||'',
      hist:(t.history||[]).map(h=>h.text||'').slice(0,4)});
  })()`);
}

// Server-side ticket state (proves the POST /refer path, not a local mutation).
async function serverTicketState(id) {
  return evj(`(async function(){
    var r = await aiFetchJSON('/api/records?since=0&token=' + encodeURIComponent(admin.token), {}, 10000);
    if (!r.ok) return JSON.stringify({found:false, err:'fetch ' + r.status});
    var rec = (r.data.records || []).find(function (it) { return it.collection === 'tickets' && it.id === ${J(id)}; });
    if (!rec) return JSON.stringify({found:false});
    var d = rec.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = {}; } }
    return JSON.stringify({found:true, status:d.status||'', assigneeId:d.assigneeId||'',
      hist:((d.history||[]).map(function(h){ return h.text||''; })).slice(0,3)});
  })()`);
}

async function bulkState() {
  return evj(`(function(){
    var bar=document.getElementById('ticketBulkBar');
    return JSON.stringify({ selSize: ticketBulkSel.size,
      bar: !!bar, barText: bar ? bar.textContent : '',
      referBtn: !!document.getElementById('bulkReferBtn'),
      assigneeSel: !!document.getElementById('bulkAssignee') });
  })()`);
}

async function toastText() {
  return ev(`(function(){ var t=document.getElementById('toast'); return t ? t.textContent : ''; })()`);
}

async function clickRowCheckbox(id) {
  await ev(`(function(){ var c=document.querySelector('.tkt-bulk[data-id=${J(id)}]'); if(c) c.click(); return 'ok'; })()`);
  await sleep(800);
}

async function clickBulkRefer() {
  await ev(`(function(){ var b=document.getElementById('bulkReferBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(1200);
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; window.prompt = function(){ return (window.__promptQueue||[]).shift() || ''; }; return 'ok'; })()`);
  await sleep(600);
  if (!SRV) { check('V319-0 SRV is set (test server required)', false, 'run with SRV=http://127.0.0.1:3323'); return; }

  // ================= static: built HTML carries the version + feature =================
  const built = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2.html'), 'utf8');
  const builtClean = fs.readFileSync(path.join(__dirname, '..', 'work', 'built-v2-clean.html'), 'utf8');
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'work', 'template-v2.html'), 'utf8');
  check('V319-0 built HTML shows ' + EXPECTED_VER + ' + bulk-refer (bulkReferBtn, ticketBulkRefer, marker)', built.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0 && built.indexOf('v' + EXPECTED_VER + ' • شبکه‌ای') >= 0 && built.indexOf('bulkReferBtn') >= 0 && built.indexOf('function ticketBulkRefer') >= 0 && tpl.indexOf('v3.19-TICKET-BULK-REFER') >= 0, 'bulkReferBtn in built=' + (built.indexOf('bulkReferBtn') >= 0) + ' marker in tpl=' + (tpl.indexOf('v3.19-TICKET-BULK-REFER') >= 0));
  check('V319-0b clean build has no pilot names and shows ' + EXPECTED_VER, builtClean.indexOf('محمدیان') < 0 && builtClean.indexOf('همدانی') < 0 && builtClean.indexOf('بابک مازندرانی') < 0 && builtClean.indexOf('APP_VERSION="' + EXPECTED_VER + '"') >= 0, 'mhd=' + builtClean.indexOf('محمدیان'));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const mode = await evj(`(function(){ return JSON.stringify({mode: store.mode, online: store.online}); })()`);
  check('V319-1 client connects to the test server (network mode)', mode.mode === 'network' && mode.online, JSON.stringify(mode));
  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V319-2 supervisor login via UI (fresh profile)', sup.level === 'sup' && sup.roleId === 'role-sup', JSON.stringify(sup));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const ros = await waitFor(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14; }, 20000, 'roster synced (14)');
  check('V319-3 roster synced (14 entries incl. role-sw)', ros === true, 'roster>=14: ' + ros);

  // v3.04-SW-SCOPE fixture (same as v242/v310/v311/v314/v316/v317): scoped software expert R-P12.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= unlock as the scoped software expert (role-sw) =================
  // The sup session token is kept (server allows a sup to refer any ticket);
  // the client gate below still runs at op level (canReferTicket).
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    var tok = admin.token; // capture BEFORE lock() (lock clears the token)
    admin.lock();
    admin.unlock('op', e.name, tok, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], roleId: admin.roleId, level: admin.level, hasToken: !!admin.token });
  })()`);
  if (!sw) { check('V319-4 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); return; }
  check('V319-4 unlock as role-sw (R-P12, 4 scopes) keeping the session token', sw.roleId === 'role-sw' && sw.level === 'op' && sw.hasToken === true, sw.name + ' / ' + sw.id + ' token=' + sw.hasToken);

  // ================= fixtures: 2 open unassigned + 1 already-to-dest + 1 resolved + 1 other's =================
  const fx = await evj(`(function(){
    var scopes = ${J(sw.scopes)};
    var inScopeUser = users.find(x => x.unit && scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ inScopeUserId: inScopeUser ? inScopeUser.id : null });
  })()`);
  if (!fx.inScopeUserId) { check('V319-5 fixture: an in-scope requester exists', false, 'no in-scope user'); return; }
  await ev(`(function(){
    var mk = function(id, st, asg){ if (!tickets.some(function(t){ return t.id===id; })) tickets.push(normalizeTicket({ id: id, code: id, title: 'تیکت تستی v319 (' + id + ')', desc: 'فیکسچر درایور v319', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: st, requesterId: ${J(fx.inScopeUserId)}, assigneeId: asg || '', createdAt: new Date().toISOString() })); };
    mk('T-V319-OPEN1', 'open', ''); mk('T-V319-OPEN2', 'open', '');
    mk('T-V319-ALREADY', 'open', ${J(DEST_ID)});
    mk('T-V319-RESOLVED', 'resolved', '');
    mk('T-V319-OTHER', 'open', ${J(OTHER_OP)});
    return 'ok'; })()`);
  // Push the fixtures to the server (refer POSTs need them server-side), then settle.
  await ev(`(async function(){ await store.save(); return 'ok'; })()`);
  await sleep(2500);
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const ids = await evj(`(function(){
    var all = ['T-V319-OPEN1','T-V319-OPEN2','T-V319-ALREADY','T-V319-RESOLVED','T-V319-OTHER'];
    return JSON.stringify({ all: all.every(function(id){ return tickets.some(function(t){ return t.id===id; }); }), n: tickets.length });
  })()`);
  const srvFx = await serverTicketState('T-V319-OPEN1');
  check('V319-5 fixtures created (2 open + 1 already-to-dest + 1 resolved + 1 other-assignee) and on the server', ids.all === true && srvFx.found === true, JSON.stringify({ local: ids, server: srvFx }));
  if (!ids.all || !srvFx.found) return;

  // ================= gate (function level): refer gate allows unassigned, denies other's =================
  const gate = await evj(`(function(){
    var o1 = tickets.find(function(t){ return t.id==='T-V319-OPEN1'; });
    var ot = tickets.find(function(t){ return t.id==='T-V319-OTHER'; });
    return JSON.stringify({ bulkFn: typeof ticketBulkRefer === 'function', openOk: canReferTicket(o1), otherNo: canReferTicket(ot) });
  })()`);
  check('V319-6 ticketBulkRefer exists; canReferTicket allows the unassigned open ticket and denies another operator\u2019s ticket', gate.bulkFn === true && gate.openOk === true && gate.otherNo === false, JSON.stringify(gate));

  // ================= list view: select the two open fixtures =================
  await ev(`(function(){ ticketQueue='all'; ticketStatusFilter=''; ticketPrioFilter=''; ticketCatFilter=''; ticketAssigneeFilter=''; ticketRequesterFilter=''; var q=document.getElementById('ticketQ'); if(q) q.value=''; v2Page.tickets=1; ticketViewMode='table'; showView('tickets'); renderTicketList(); return 'ok'; })()`);
  await sleep(900);
  await clickRowCheckbox('T-V319-OPEN1');
  await clickRowCheckbox('T-V319-OPEN2');
  let bs = await bulkState();
  check('V319-7 selecting 2 open fixtures shows the bulk bar (۲) with the «ارجاع انتخاب‌شده‌ها» button + #bulkAssignee select', bs.selSize === 2 && bs.bar === true && bs.referBtn === true && bs.assigneeSel === true && bs.barText.indexOf('۲') >= 0 && bs.barText.indexOf('ارجاع انتخاب‌شده‌ها') >= 0, JSON.stringify({ sel: bs.selSize, bar: bs.bar, referBtn: bs.referBtn, text: bs.barText.slice(0, 80) }));

  // ================= negative: empty destination -> toast, selection stays =================
  await clickBulkRefer();
  let tt = await toastText();
  bs = await bulkState();
  check('V319-8 empty destination: toast asks for the destination and the selection stays (2)', tt.indexOf('مقصد ارجاع را انتخاب کن') >= 0 && bs.selSize === 2 && bs.bar === true, 'toast=' + tt + ' sel=' + bs.selSize);

  // ================= bulk refer to the seeded role-sw =================
  await ev(`(function(){ var s=document.getElementById('bulkAssignee'); if(s) s.value=${J(DEST_ID)}; return 'ok'; })()`);
  await clickBulkRefer();
  const referred = await waitFor(async () => {
    const s1 = await ticketState('T-V319-OPEN1');
    const s2 = await ticketState('T-V319-OPEN2');
    return s1.assigneeId === DEST_ID && s2.assigneeId === DEST_ID;
  }, 20000, 'bulk refer applied locally');
  const s1 = await ticketState('T-V319-OPEN1');
  const s2 = await ticketState('T-V319-OPEN2');
  const sv1 = await serverTicketState('T-V319-OPEN1');
  const sv2 = await serverTicketState('T-V319-OPEN2');
  bs = await bulkState();
  check('V319-9 bulk refer moves both fixtures to the destination (assigneeId, local + server)', referred === true && s1.assigneeId === DEST_ID && s2.assigneeId === DEST_ID && sv1.assigneeId === DEST_ID && sv2.assigneeId === DEST_ID, 'local=' + s1.assigneeId + '/' + s2.assigneeId + ' server=' + sv1.assigneeId + '/' + sv2.assigneeId);
  check('V319-10 bulk refer writes «ارجاع شد» in history locally and on the server', (s1.hist || []).some(h => h.indexOf('ارجاع شد') >= 0) && (s2.hist || []).some(h => h.indexOf('ارجاع شد') >= 0) && (sv1.hist || []).some(h => h.indexOf('ارجاع شد') >= 0), 's1=' + JSON.stringify(s1.hist) + ' sv1=' + JSON.stringify(sv1.hist));
  check('V319-11 after bulk refer the selection is cleared and the bulk bar is gone', bs.selSize === 0 && bs.bar === false && bs.referBtn === false, JSON.stringify({ sel: bs.selSize, bar: bs.bar }));

  // ================= negative: already-to-dest + resolved + other's are all skipped =================
  await clickRowCheckbox('T-V319-ALREADY');
  await clickRowCheckbox('T-V319-RESOLVED');
  await clickRowCheckbox('T-V319-OTHER');
  bs = await bulkState();
  const negBar = bs.selSize === 3 && bs.bar === true && bs.referBtn === true;
  await ev(`(function(){ var s=document.getElementById('bulkAssignee'); if(s) s.value=${J(DEST_ID)}; return 'ok'; })()`);
  await clickBulkRefer();
  await sleep(1500);
  const sA = await ticketState('T-V319-ALREADY');
  const sR = await ticketState('T-V319-RESOLVED');
  const sO = await ticketState('T-V319-OTHER');
  bs = await bulkState();
  tt = await toastText();
  check('V319-12 negative: 3 ineligible fixtures selected, bulk bar + refer button shown', negBar === true, JSON.stringify({ sel: bs.selSize }));
  check('V319-13 negative: bulk refer skips all three — assignees/status unchanged, no new «ارجاع شد» history, selection cleared', sA.assigneeId === DEST_ID && sR.status === 'resolved' && sO.assigneeId === OTHER_OP && !(sA.hist || []).some(h => h.indexOf('ارجاع شد') >= 0) && !(sR.hist || []).some(h => h.indexOf('ارجاع شد') >= 0) && !(sO.hist || []).some(h => h.indexOf('ارجاع شد') >= 0) && bs.selSize === 0 && bs.bar === false && tt.indexOf('۳ تیکت رد شد') >= 0, 'already=' + sA.assigneeId + ' resolved=' + sR.status + ' other=' + sO.assigneeId + ' toast=' + tt);

  // ================= no selection -> no bulk bar / no refer button =================
  bs = await bulkState();
  check('V319-14 with nothing selected there is no bulk bar and no bulk-refer button', bs.selSize === 0 && bs.bar === false && bs.referBtn === false, JSON.stringify(bs));
  check('V319-15 no console errors during the run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);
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
