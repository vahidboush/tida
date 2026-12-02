// Functional checks for v2.4.2 stability fixes (patched + pilot data only).
// Usage (from ~/workspace/kb-app/electron):
//   DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... ./node_modules/.bin/electron check-v242.js --no-sandbox
// Writes v242-results.json + v242-console.log
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const SIZE = W + 'x' + H;
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v242');
const SRV = process.env.SRV || 'http://127.0.0.1:3323'; /* v2.55-AUDIT: the driver never connected to the server */
const LOG = OUT + '/v242-console.log';
const JSON_OUT = OUT + '/v242-results.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: SIZE, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [] };
const check = (name, ok, extra) => {
  results.tests[name] = { ok: !!ok, extra: extra === undefined ? '' : String(extra) };
  log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : ''));
  if (ok) passes++; else failures++;
};
const note = s => { results.notes.push(s); log('NOTE ' + s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeoutMs, label) { /* v2.55-AUDIT: from check-v243.js */
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { try { if (await fn()) return true; } catch (e) {} await sleep(400); }
  note('waitFor timed out: ' + label); return false;
}
async function waitForVal(fn, timeoutMs, label) { /* v2.55-AUDIT: from check-v243.js */
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(400); }
  note('waitForVal timed out: ' + label); return null;
}
async function loginAs(user, pw, level) { /* v2.55-AUDIT: from check-v243.js */
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', ran: !!window.__loginRan}); })()`);
}
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);

async function run() {
  await ev(`(function(){
    window.confirm = () => true;
    window.alert = () => {};
    return 'ok'; })()`);
  await sleep(600);

  // ================= 0. seed: pilot project descriptions renamed =================
  const seed = await evj(`(function(){ return JSON.stringify({descs: projects.map(p => p.desc || ''), names: projects.map(p => p.name || '')}); })()`);
  const mizkarCount = seed.descs.filter(d => d.indexOf('پروژه پایلوت میزکار') === 0).length;
  const mizitoLeft = seed.descs.filter(d => d.indexOf('میزیتو') >= 0).length;
  check('V242-1 seed: 3 pilot project descs say «پروژه پایلوت میزکار»', mizkarCount === 3, 'found ' + mizkarCount);
  check('V242-2 seed: no «میزیتو» left in project descriptions', mizitoLeft === 0, 'found ' + mizitoLeft);

  // ================= 0b. connect + login + roster sync (v2.55-AUDIT) =================
  // The driver used to read admin.roster without ever connecting, so the
  // roster was always empty and V242-3 failed deterministically — the
  // role-sw fixture (3033414540/2152417372) exists on the seeded server.
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const _sup242 = await loginAs('supervisor', '1234', 'sup');
  check('V242-0 supervisor login (roster sync setup)', _sup242.level === 'sup' && _sup242.ran, JSON.stringify(_sup242));
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  const _ros242 = await waitForVal(async () => { const n = await evj(`(function(){ return JSON.stringify({n: (admin.roster||[]).length}); })()`); return n.n >= 14 ? n : null; }, 20000, 'roster synced (14)');
  check('V242-0b roster synced (14 entries incl. role-sw)', !!_ros242, _ros242 ? 'n=' + _ros242.n : 'timeout waiting for roster');

  // v3.04-SW-SCOPE: the section-1 gates were written for the SCOPED
  // software expert (عبدالله صادقی / R-P12, 4 units — same fixture as
  // v217/v2/v216); the seeded 14-roster sw covers all 28 units, so every
  // ticket/user/delivery is in scope for them and the out-of-scope gates
  // (V242-5/7/8/10/12) cannot pass. Ensure the R-P12 fixture exists in
  // the client roster (client-side only — section 1 tests client gating)
  // with a non-empty serverScope so V242-11 really runs.
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-P12')) {
      (admin.roster = admin.roster || []).push({ id: 'R-P12', name: 'عبدالله صادقی', username: 'عبدالله صادقی', roleId: 'role-sw', scopes: ['درآمدهای عمومی', 'سرمایه‌گذاری و مشارکت‌های مردمی', 'امور زیربنایی و حمل‌ونقل شهری', 'خدمات شهری'], serverScope: ['SV-P01'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // v3.05-OP-SCOPE: section 2 needs a SCOPED op/net user whose unit scopes
  // are a strict subset of the 28 units. The seeded op/net accounts carry
  // scopes "ALL_UNITS", expanded by seed-test-roster.js to all 28 units,
  // so every server is in scope for them and V242-14/15 always skipped
  // (v304 log: "no out-of-scope server in pilot data"). Ensure a
  // driver-local op fixture exists in the client roster (client-side
  // only — section 2 tests client gating): 2 units that own servers
  // (مالی و اقتصادی، شهرسازی و معماری) so both an in-scope and an
  // out-of-scope server exist in pilot data. No serverScope: it only
  // applies to role-sw (serverScopeIds), and the seed deliberately stays
  // scope-free (v3.04-SW-SCOPE).
  await ev(`(function(){
    if (!(admin.roster || []).some(r => r.id === 'R-V242-OP')) {
      (admin.roster = admin.roster || []).push({ id: 'R-V242-OP', name: 'راهبر تستی v242', username: 'راهبر تستی v242', roleId: 'role-op', scopes: ['مالی و اقتصادی', 'شهرسازی و معماری'], responsibilities: [] });
    }
    return 'ok'; })()`);

  // ================= 1. unlock as a software expert (role-sw) =================
  const sw = await evj(`(function(){
    var e = (admin.roster || []).find(r => r.id === 'R-P12') || (admin.roster || []).find(r => r.roleId === 'role-sw');
    if (!e) return JSON.stringify(null);
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: 'role-sw', username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    var mine = tickets.find(t => t.assigneeId === e.id);
    var other = tickets.find(t => t.assigneeId && t.assigneeId !== e.id);
    return JSON.stringify({ id: e.id, name: e.name, scopes: e.scopes || [], serverScope: e.serverScope || [],
      mineId: mine ? mine.id : null, mineCode: mine ? mine.code : null,
      otherId: other ? other.id : null, otherCode: other ? other.code : null,
      roleId: admin.roleId, level: admin.level });
  })()`);
  if (!sw) { check('V242-3 sw fixture: a role-sw roster entry exists', false, 'no role-sw in roster'); }
  else {
    check('V242-3 unlock as role-sw', sw.roleId === 'role-sw' && sw.level === 'op', sw.name + ' / ' + sw.id);
    note('sw fixture: ' + sw.name + ' scopes=[' + (sw.scopes || []).join(',') + '] serverScope=[' + (sw.serverScope || []).join(',') + '] mine=' + sw.mineCode + ' other=' + sw.otherCode);
    if (!sw.mineId) {
      // v3.04-SW-SCOPE: the fresh seed has no ticket assigned to the seeded
      // role-sw (pilot tickets point at the retired R-Pxx roster), so the
      // section-1 gates would always skip — create the mine fixture here,
      // same pattern as v217/v235 (drivers own their fixtures). No check
      // is weakened: the notification + gate assertions below stay strict.
      await ev(`(function(){
        tickets.push(normalizeTicket({ id: 'T-V242-MINE', code: 'T-V242-MINE', title: 'تیکت تستی v242 (فیکسچر گیت role-sw)', desc: 'فیکسچر درایور v242', type: 'incident', categoryId: 'tc-software', topicId: '', priority: 'medium', status: 'open', requesterId: 'U-P023', assigneeId: ${J(sw.id)}, createdAt: new Date().toISOString() }));
        return 'ok'; })()`);
      const re = await evj(`(function(){
        var mine = tickets.find(t => t.assigneeId === ${J(sw.id)});
        var other = tickets.find(t => t.assigneeId && t.assigneeId !== ${J(sw.id)});
        return JSON.stringify({ mineId: mine ? mine.id : null, mineCode: mine ? mine.code : null, otherId: other ? other.id : null, otherCode: other ? other.code : null });
      })()`);
      sw.mineId = re.mineId; sw.mineCode = re.mineCode; sw.otherId = re.otherId; sw.otherCode = re.otherCode;
      note('V242 mine fixture created: ' + sw.mineCode + ' (other=' + sw.otherCode + ')');
    }
    if (!sw.mineId || !sw.otherId) {
      note('V242 ticket fixtures missing (mine/other) — notification + gate checks skipped');
    } else {
      // ---- 1a. notifications: only the in-scope ticket alert shows ----
      await ev(`(function(){
        notifs = [];
        pushNotif('ticket', 'تیکت تازه ${sw.mineCode} ثبت شد: تست', ${J(sw.mineId)});
        pushNotif('ticket', 'تیکت تازه ${sw.otherCode} ثبت شد: تست', ${J(sw.otherId)});
        renderMyTasks();
        return 'ok'; })()`);
      await sleep(400);
      const myHtml = await ev(`(function(){ return document.getElementById('myTasksBody').innerHTML; })()`);
      check('V242-4 myTasks alerts: in-scope ticket alert visible', myHtml.indexOf(sw.mineCode) >= 0, sw.mineCode);
      check('V242-5 myTasks alerts: out-of-scope ticket alert hidden', myHtml.indexOf(sw.otherCode) < 0, sw.otherCode);
      // dashboard ticket-notif box, same filter
      await ev(`(function(){ renderTicketNotifs(); return 'ok'; })()`);
      const notifHtml = await ev(`(function(){ return document.getElementById('ticketNotifBox').innerHTML; })()`);
      check('V242-6 ticket-notif box: in-scope alert visible', notifHtml.indexOf(sw.mineCode) >= 0, sw.mineCode);
      check('V242-7 ticket-notif box: out-of-scope alert hidden', notifHtml.indexOf(sw.otherCode) < 0, sw.otherCode);
      // ---- 1b. direct detail-open gates ----
      const gate1 = await evj(`(function(){
        currentTicketId = null;
        openTicketDetail(${J(sw.otherId)});
        var blocked = (currentTicketId !== ${J(sw.otherId)});
        openTicketDetail(${J(sw.mineId)});
        var allowed = (currentTicketId === ${J(sw.mineId)});
        return JSON.stringify({ blocked: blocked, allowed: allowed });
      })()`);
      check('V242-8 openTicketDetail: out-of-scope ticket blocked', gate1.blocked === true, JSON.stringify(gate1));
      check('V242-9 openTicketDetail: own ticket still opens', gate1.allowed === true, JSON.stringify(gate1));
      // user detail: a user outside the sw scopes (if scopes are non-empty)
      if ((sw.scopes || []).length) {
        const gate2 = await evj(`(function(){
          var u = users.find(x => (x.unit || '') && ${J(sw.scopes)}.indexOf(x.unit) < 0);
          if (!u) return JSON.stringify({ skipped: true });
          currentUserId = null;
          openUserDetail(u.id);
          return JSON.stringify({ skipped: false, blocked: currentUserId !== u.id, unit: u.unit });
        })()`);
        if (gate2.skipped) note('V242-10 user gate: no out-of-scope user in pilot data — skipped');
        else check('V242-10 openUserDetail: out-of-scope user blocked', gate2.blocked === true, gate2.unit);
      } else note('V242-10 user gate: sw has empty scopes (sees all) — skipped');
      // server detail: a server outside serverScope (if set)
      if ((sw.serverScope || []).length) {
        const gate3 = await evj(`(function(){
          var s = servers.find(x => ${J(sw.serverScope)}.indexOf(x.id) < 0);
          if (!s) return JSON.stringify({ skipped: true });
          currentServerId = null;
          openServerDetail(s.id);
          return JSON.stringify({ skipped: false, blocked: currentServerId !== s.id, name: s.name });
        })()`);
        if (gate3.skipped) note('V242-11 server gate: no out-of-scope server in pilot data — skipped');
        else check('V242-11 openServerDetail: out-of-scope server blocked', gate3.blocked === true, gate3.name);
      } else note('V242-11 server gate: sw has empty serverScope (sees all) — skipped');
      // delivery detail: a delivery outside the sw scopes (if scopes non-empty)
      if ((sw.scopes || []).length) {
        const gate4 = await evj(`(function(){
          var d = deliveries.find(x => (x.unit || '') && ${J(sw.scopes)}.indexOf(x.unit) < 0);
          if (!d) return JSON.stringify({ skipped: true });
          currentDelivId = null;
          openDelivDetail(d.id);
          return JSON.stringify({ skipped: false, blocked: currentDelivId !== d.id, unit: d.unit });
        })()`);
        if (gate4.skipped) note('V242-12 delivery gate: no out-of-scope delivery in pilot data — skipped');
        else check('V242-12 openDelivDetail: out-of-scope delivery blocked', gate4.blocked === true, gate4.unit);
      } else note('V242-12 delivery gate: sw has empty scopes — skipped');
    }
  }

  // ================= 2. server gate with a scoped op/net user =================
  const op = await evj(`(function(){
    // v3.05-OP-SCOPE: prefer the driver-local R-V242-OP fixture — the
    // generic lookup would return a seeded op/net account whose scopes
    // cover all 28 units (ALL_UNITS), for which no out-of-scope server
    // exists. Fallback keeps the original generic path.
    var e = (admin.roster || []).find(r => r.id === 'R-V242-OP')
      || (admin.roster || []).find(r => (r.roleId === 'role-op' || r.roleId === 'role-net') && Array.isArray(r.scopes) && r.scopes.length);
    if (!e) return JSON.stringify(null);
    admin.lock();
    admin.unlock('op', e.name, null, { roleId: e.roleId, username: e.username || e.name, scopes: e.scopes || [], accountId: e.id });
    var s = servers.find(x => (x.unit || '') && e.scopes.indexOf(x.unit) < 0);
    var sIn = servers.find(x => (x.unit || '') && e.scopes.indexOf(x.unit) >= 0);
    return JSON.stringify({ id: e.id, name: e.name, roleId: e.roleId, scopes: e.scopes,
      outId: s ? s.id : null, outUnit: s ? s.unit : null, inId: sIn ? sIn.id : null });
  })()`);
  if (!op) note('V242-14 server gate: no scoped op/net roster entry — skipped');
  else if (!op.outId) note('V242-14 server gate: no out-of-scope server in pilot data — skipped');
  else {
    note('op fixture: ' + op.name + ' / ' + op.roleId + ' scopes=[' + (op.scopes || []).join(',') + '] out=' + op.outUnit + ' in=' + (op.inId || 'none'));
    const gate5 = await evj(`(function(){
      currentServerId = null;
      openServerDetail(${J(op.outId)});
      var blocked = (currentServerId !== ${J(op.outId)});
      var allowed = false;
      if (${J(op.inId)}) { openServerDetail(${J(op.inId)}); allowed = (currentServerId === ${J(op.inId)}); }
      return JSON.stringify({ blocked: blocked, allowed: allowed });
    })()`);
    check('V242-14 openServerDetail: out-of-scope server blocked', gate5.blocked === true, JSON.stringify(gate5));
    if (op.inId) check('V242-15 openServerDetail: in-scope server still opens', gate5.allowed === true, JSON.stringify(gate5));
  }

  // ================= 3. supervisor still sees everything (no regression) =================
  await ev(`(function(){ admin.lock(); admin.unlock('sup', 'سرپرست', null, { roleId: 'role-sup' }); return 'ok'; })()`);
  await sleep(300);
  const sup = await evj(`(function(){
    var t = tickets[0];
    currentTicketId = null;
    openTicketDetail(t.id);
    return JSON.stringify({ opened: currentTicketId === t.id, level: admin.level });
  })()`);
  check('V242-13 supervisor: first ticket still opens', sup.opened === true, sup.level);

  results.passes = passes; results.failures = failures; results.consoleErrors = consoleErrors;
  fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  log('DONE passes=' + passes + ' failures=' + failures + ' consoleErrors=' + consoleErrors);
  app.quit();
}

app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => {
    fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n');
    if (level >= 2 && !/Content[-]Security[-]Policy|Electron Security Warning/.test(message)) { consoleErrors++; results.consoleErrors = consoleErrors; }
  });
  win.webContents.on('did-fail-load', (e, code, desc) => { log('FAIL-LOAD ' + code + ' ' + desc); });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); app.quit(); }
});
