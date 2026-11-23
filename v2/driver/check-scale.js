// Scale test for v2: 1500 users (real org size) and 10000 users (ceiling probe).
// Measures: list render time + DOM rows (pagination), filter/search time,
// localStorage save time + bytes, dumpData size + stringify time, ticket list time.
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron check-scale.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-scale');
const JSON_OUT = OUT + '/scale-results.json';
const LOG = OUT + '/scale-console.log';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const results = { checks: {}, measures: {} };
const check = (name, ok, extra) => { results.checks[name] = { ok: !!ok, extra: String(extra || '') }; log((ok ? 'PASS ' : 'FAIL ') + name + ' :: ' + (extra || '')); };

async function measureStage(label, targetUsers) {
  const m = await evj(`(function(){
    const t0 = performance.now();
    showView('users');
    const tRender = performance.now() - t0;
    // one visible data row per user on the page (.user-row); the detail row
    // holds a nested 17-row access table, so a naive 'tbody tr' count is 20x.
    const rows = document.querySelectorAll('#userList .user-row').length;
    const rowsDirect = document.querySelectorAll('#userList tbody > tr').length;
    const t1 = performance.now();
    const vis = userFilteredList();
    const tFilter = performance.now() - t1;
    const q = document.getElementById('userQ');
    q.value = 'محمد';
    const t2 = performance.now();
    const hit = userFilteredList();
    renderUserList();
    const tSearch = performance.now() - t2;
    q.value = '';
    const t3 = performance.now();
    store.save();
    const tSave = performance.now() - t3;
    let lsBytes = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); lsBytes += (localStorage.getItem(k) || '').length; } } catch (e) {}
    const t4 = performance.now();
    const dump = JSON.stringify(dumpData());
    const tDump = performance.now() - t4;
    return JSON.stringify({users: users.length, renderMs: Math.round(tRender), rows, rowsDirect, filterMs: Math.round(tFilter), searchHits: hit.length, searchMs: Math.round(tSearch), saveMs: Math.round(tSave), lsBytes, dumpBytes: dump.length, dumpMs: Math.round(tDump)});
  })()`);
  results.measures[label] = m;
  log(label + ': ' + JSON.stringify(m));
  return m;
}

async function run() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  await sleep(600);
  // v2.31-SCALE-LOGIN: since v2.30 (SUPLOG item 7) canView() returns only
  // 'home' while logged out, so showView('users') is a no-op by design and
  // the render benchmark measured 0 rows. This driver benchmarks rendering,
  // not auth, so it unlocks as supervisor in-page (no server in file://
  // mode) before measuring — the product gate stays untouched.
  await ev(`(function(){ admin.unlock('sup', 'مقیاس', null, { roleId: 'role-sup', username: 'supervisor' }); return 'ok'; })()`);
  await sleep(300);
  // baseline: pilot 100 users
  const base = await measureStage('pilot-100-users', 100);
  check('scale: pilot 100 users renders one page (25 rows)', base.rows === 25, 'rows=' + base.rows);

  // grow to 1500 users (real org size)
  await ev(`(function(){
    const units = allUnits();
    const tpl = users[0];
    for (let i = 101; i <= 1500; i++) {
      const u = JSON.parse(JSON.stringify(tpl));
      u.id = 'U-S' + String(i).padStart(4, '0');
      u.firstName = 'کاربر';
      u.lastName = 'مقیاس' + i;
      u.nationalId = String(1000000000 + i);
      u.unit = units[i % units.length];
      u.post = 'post-1';
      u.internalPhone = String(2000 + (i % 900));
      users.push(u);
    }
    return 'ok';
  })()`);
  await sleep(300);
  const m1500 = await measureStage('org-1500-users', 1500);
  check('scale: 1500 users render under 1000ms', m1500.renderMs < 1000, 'renderMs=' + m1500.renderMs);
  check('scale: 1500 users render one page (25 rows, no freeze)', m1500.rows === 25, 'rows=' + m1500.rows);
  check('scale: 1500 users filter under 500ms', m1500.filterMs < 500, 'filterMs=' + m1500.filterMs);
  check('scale: 1500 users save under 2000ms', m1500.saveMs < 2000, 'saveMs=' + m1500.saveMs);

  // grow to 10000 users (ceiling probe — measured, not required to pass)
  await ev(`(function(){
    const units = allUnits();
    const tpl = users[0];
    for (let i = 1501; i <= 10000; i++) {
      const u = JSON.parse(JSON.stringify(tpl));
      u.id = 'U-S' + String(i).padStart(5, '0');
      u.firstName = 'کاربر';
      u.lastName = 'مقیاس' + i;
      u.nationalId = String(1000000000 + i);
      u.unit = units[i % units.length];
      u.post = 'post-1';
      u.internalPhone = String(2000 + (i % 900));
      users.push(u);
    }
    return 'ok';
  })()`);
  await sleep(300);
  const m10k = await measureStage('ceiling-10000-users', 10000);
  log('ceiling-10000: renderMs=' + m10k.renderMs + ' filterMs=' + m10k.filterMs + ' saveMs=' + m10k.saveMs + ' lsBytes=' + m10k.lsBytes + ' dumpBytes=' + m10k.dumpBytes);

  // persistence: flush IndexedDB, then reload — all 10000 users must survive
  await ev(`(function(){ return v2IdbFlush(); })()`);
  await sleep(400);
  await win.loadURL(HTML);
  // the 15MB IDB read+parse is slow on this VM — wait for the restore flag
  for (let i = 0; i < 40; i++) { await sleep(250); const r = await ev(`(function(){ return window.__v2IdbReady ? '1' : '0'; })()`); if (r === '1') break; }
  await sleep(300);
  const persisted = await evj(`(function(){ return JSON.stringify({users: users.length}); })()`);
  results.measures['persist-10000-after-reload'] = persisted;
  log('persist-10000-after-reload: ' + JSON.stringify(persisted));
  check('scale: 10000 users survive a reload (localStorage actually persisted)', persisted.users === 10000, JSON.stringify(persisted));

  // tickets at volume: +1000 tickets
  const tk = await evj(`(function(){
    const rq = users[0].id;
    for (let i = 1; i <= 1000; i++) {
      tickets.push(normalizeTicket({ code: 'T-SCALE-' + i, title: 'تیکت مقیاس ' + i, desc: 'شرح', type: 'incident', categoryId: 'tc-software', priority: 'medium', requesterId: rq, status: i % 3 === 0 ? 'closed' : 'open', createdAt: new Date().toISOString() }));
    }
    const t0 = performance.now();
    const vis = ticketFilteredList();
    const tFilter = performance.now() - t0;
    const t1 = performance.now();
    renderTickets();
    const tRender = performance.now() - t1;
    const rows = document.querySelectorAll('#ticketList tbody > tr').length;
    return JSON.stringify({tickets: tickets.length, filterMs: Math.round(tFilter), renderMs: Math.round(tRender), rows, vis: vis.length});
  })()`);
  results.measures['tickets-1000'] = tk;
  log('tickets-1000: ' + JSON.stringify(tk));
  check('scale: 1000 tickets filter+render under 1000ms', tk.filterMs < 1000 && tk.renderMs < 1000, JSON.stringify(tk));

  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('SCALE-DONE');
  await app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2 && !/Security Warning|Content[- ]Security/.test(msg)) { fs.appendFileSync(LOG, 'CONSOLE-ERROR ' + msg + '\n'); log('CONSOLE-ERROR ' + msg); } });
  await win.loadURL(HTML);
  await sleep(1500);
  const watchdog = setTimeout(() => { log('WATCHDOG'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); } catch (e) {} app.quit(); }, 120000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); }
  clearTimeout(watchdog);
  await app.quit();
});
