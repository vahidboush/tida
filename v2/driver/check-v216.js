// v2.16 checks: username label, compact scope picker, server button,
// DN reset on «کاربر تازه», referral input styling, referral verification
// (all four directions: op->net, net->sw, sw->op, op->sw) + negative API
// checks (403 non-assignee, 400 out-of-coverage op destination).
// - The referral chain runs on T-P07 (pending, assignee R-P07 محمود رضوی,
//   requester U-P093 علی شعبانی, unit «منطقه ۲»): R-P07 -> R-P22 (net,
//   نسرین هاشمی) -> R-P12 (sw, عبدالله صادقی) -> R-P03 (op, مهسا شیرازی,
//   covers منطقه ۲) -> R-P13 (sw, میلاد کرمانی).
// - NOTE (found while writing this driver, fixed in v2.16-REFER-SCOPE):
//   the seed assigns 9 of 15 tickets to راهبر assignees whose scopes do
//   NOT cover the requester's unit (e.g. T-P07 -> R-P07, unit منطقه ۲
//   not in his scopes), and inScopeTicket() had no assignee exception
//   for role-op — so the assignee could not even open (let alone refer)
//   their own ticket in the UI, while the server refer handler allows
//   the assignee. The first v216 run (30/36) proved it (V216-20/21);
//   the fix (assignee always sees their own ticket) is in the template
//   and this driver expects the fixed behaviour.
// - After a net/sw actor refers a ticket away, the server drops it from
//   their local tickets (visibility filter) — so steps 2 and 3 are
//   verified from the DESTINATION session, not the referrer's.
// Env: SRV=http://127.0.0.1:3323 (required — the test server from run-v2.sh),
//   PROFILE fresh, HTML=file://.../built-v2.html, OUT=driver dir.
// Writes v216-results.json + v216-console.log + shots v216-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver';
const HTML = process.env.HTML || ('file://' + '/home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-v216');
const SRV = process.env.SRV || '';
const LOG = OUT + '/v216-console.log';
const JSON_OUT = OUT + '/v216-results.json';
const BUILT = __dirname + '/../work/built-v2.html'; // v2.77-AUDIT: was hardcoded kb-app path (gone on fresh clone)
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(OUT + '/shots', { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
let failures = 0, passes = 0, consoleErrors = 0;
const results = { size: W + 'x' + H, passes: 0, failures: 0, consoleErrors: 0, tests: {}, notes: [], shots: [] };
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
// v2.15 harness lesson: /api/admin/verify* is rate-limited to 10/min per
// IP — paceAuth(n) never lets more than 9 verify requests land inside any
// trailing 60s window (n = 1 per password login).
let authReqTimes = [];
async function paceAuth(n) {
  n = n || 1;
  authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  while (authReqTimes.length + n > 9) {
    const wait = 60000 - (Date.now() - authReqTimes[0]) + 500;
    if (wait > 0) await sleep(wait);
    authReqTimes = authReqTimes.filter(t => Date.now() - t < 60000);
  }
  for (let i = 0; i < n; i++) authReqTimes.push(Date.now());
}
async function shot(name) {
  const img = await win.webContents.capturePage();
  const p = OUT + '/shots/' + name;
  fs.writeFileSync(p, img.toPNG());
  results.shots.push(name);
  log('SHOT ' + name);
}

// Node-side HTTP helper (main process talks to the test server directly).
function srvCall(path, body, token, raw) {
  return new Promise((resolve) => {
    const u = new URL(SRV + path);
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-KB-Token'] = token;
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: body ? 'POST' : 'GET', headers: headers }, (res) => {
      const chunks = []; /* v2.96-BUF-FIX: collect Buffers, decode once (chunk-split UTF-8) */
      res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks).toString('utf8'); 
        if (raw) return resolve({ status: res.statusCode, headers: res.headers, body: buf });
        try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(buf || '{}') }); } catch (e) { resolve({ status: res.statusCode, headers: res.headers, body: {} }); }
      });
    });
    req.on('error', e => resolve({ status: 0, body: { error: String(e) } }));
    if (data) req.write(data);
    req.end();
  });
}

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
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 20000, 'loginAs ' + user);
  return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', accountId: admin.accountId||'', token: admin.token||''}); })()`);
}

async function openRosterSettings() {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection('admins'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(500);
}

async function closeSettings() {
  await ev(`(function(){ var d = document.getElementById('serverDlg'); if (d && d.open) d.close(); return 'ok'; })()`);
  await sleep(400);
}

async function pickerState() {
  return await evj(`(function(){
    var d = document.getElementById('scopeDlg');
    if (!d) return JSON.stringify({ exists: false });
    var heads = Array.from(document.querySelectorAll('#scopeDlgGroups .scope-group-head > span:first-child')).map(function(s){ return s.textContent; });
    var boxes = Array.from(document.querySelectorAll('#scopeDlgGroups [data-scope-unit]'));
    var checked = boxes.filter(function(c){ return c.checked; }).map(function(c){ return c.dataset.scopeUnit; });
    var g = document.getElementById('scopeDlgGroups');
    var cs = g ? getComputedStyle(g) : null;
    var dlg = document.getElementById('scopeDlg');
    var dcs = dlg ? getComputedStyle(dlg) : null;
    return JSON.stringify({ exists: true, open: !!d.open, title: (document.getElementById('scopeDlgTitle')||{textContent:''}).textContent, summary: (document.getElementById('scopeDlgSummary')||{textContent:''}).textContent, heads: heads, visible: boxes.length, checked: checked, gridDisplay: cs ? cs.display : '', gridCols: cs ? cs.gridTemplateColumns : '', dlgWidth: dcs ? dcs.width : '' });
  })()`);
}

async function clickPickerBtn(sel) {
  await ev(`(function(){ var b=document.querySelector(${J(sel)}); if(!b) return 'nobtn'; b.click(); return 'ok'; })()`);
  await sleep(500);
}

async function ticketState(id) {
  return await evj(`(function(){
    var t = tickets.find(function(x){ return x.id === ${J(id)}; });
    if (!t) return JSON.stringify({ found: false });
    var h = (t.history || [])[0] || null;
    return JSON.stringify({ found: true, assigneeId: t.assigneeId || '', status: t.status || '', hist0: h ? h.text : '', inScope: inScopeTicket(t), canRefer: canReferTicket(t) });
  })()`);
}

async function openTicket(id) {
  await ev(`(function(){ openTicketDetail(${J(id)}); return 'ok'; })()`);
  await sleep(900);
  return await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); return JSON.stringify({ open: !!(d && d.classList.contains('open')), hasReferBox: !!document.getElementById('referToSel'), toast: (document.getElementById('toast')||{textContent:''}).textContent }); })()`);
}

async function referTicketUI(toId, noteText) {
  await ev(`(function(){ var s=document.getElementById('referToSel'); if(!s) return 'nosel'; s.value=${J(toId)}; var n=document.getElementById('referNoteInp'); if(n) n.value=${J(noteText)}; document.getElementById('referTicketBtn').click(); return 'ok'; })()`);
  await sleep(1800);
}

async function run() {
  // setup_server already spent auth requests (setup + sup verify) shortly
  // before this driver starts — count them so the first window does not
  // overflow (see paceAuth).
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  if (!SRV) { check('V216-0 SRV is set (test server required)', false); return; }

  // ---- item 1: no «یوزرنیم» left in the built HTML at all ----
  const built = fs.readFileSync(BUILT, 'utf8');
  check('V216-1 built HTML has zero «یوزرنیم»', built.indexOf('یوزرنیم') < 0, 'count=' + (built.split('یوزرنیم').length - 1));

  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);

  // ---- login dialog shot (label «نام کاربری») ----
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(700);
  const dlgLbl = await evj(`(function(){ var d=document.getElementById('adminDlg'); var lbls=Array.from(d.querySelectorAll('label')).map(function(l){ return l.textContent; }); return JSON.stringify({ open: !!(d && d.open), labels: lbls }); })()`);
  check('V216-2 login dialog label is «نام کاربری» (not «یوزرنیم»)', dlgLbl.open && dlgLbl.labels.some(function(l){ return l.indexOf('نام کاربری') >= 0; }) && !dlgLbl.labels.some(function(l){ return l.indexOf('یوزرنیم') >= 0; }), JSON.stringify(dlgLbl));
  await shot('v216-login-dialog.png');

  const sup = await loginAs('supervisor', '1234', 'sup');
  check('V216-3 supervisor login', sup.level === 'sup', JSON.stringify(sup));
  const supTok = sup.token || '';
  check('V216-4 supervisor session token issued', !!supTok, 'tok=' + supTok.substring(0, 8));
  // v2.25-PUSH-RACE: the sup-login roster push is async (and an explicit
  // pushRoster() call is un-awaited), while a roster/sync POST takes ~2s of
  // server bcrypt; the fixture adds below are fast and would land first,
  // making the pushes stale — the server would keep only the fixtures
  // (v27 re-run: server roster n=2). So: await a push here and confirm the
  // server has the 14 seed entries BEFORE any fixture is added.
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  const seedPushed = await waitFor(async () => {
    const r = await srvCall('/api/admin/roster', null, supTok);
    return r.status === 200 && Array.isArray(r.body.roster) && r.body.roster.length === 14;
  }, 30000, 'seed roster pushed (14)');
  check('V216 seed roster pushed (14)', seedPushed);
  // ---- v2.25-REALISTIC-ROSTER: fixtures (old demo people this driver needs) ----
  // The realistic seed has no scoped operators; this driver creates its own
  // fixtures via the roster/sync bulk push with the EXACT old scopes/responsibilities
  // (deterministic gen_pilot.py seed, driver/tmp-genpilot/roster.json).
  // v2.73-HASH-ONLY: roster/add rejects hash-only entries now, so fixtures
  // go through the supervisor bulk push (roster/sync) — the same path the
  // seed and the client pushRoster use. The 4-char pilot password '1234'
  // stays: login/verify paths are never length-checked. The public roster
  // entries read back carry no salt/hash; the server refills them.
  const FIXTURES = [
    { id: 'R-P07', name: "محمود رضوی", roleId: 'role-op', scopes: ["ارتباطات و امور بین‌الملل", "امور زیربنایی و حمل‌ونقل شهری", "سرمایه‌گذاری و مشارکت‌های مردمی", "مدیریت آرامستان‌ها", "برنامه‌ریزی و توسعه سرمایه انسانی"], resp: [] },
    { id: 'R-P22', name: "نسرین هاشمی", roleId: 'role-net', scopes: ["بازرسی", "فناوری اطلاعات و ارتباطات", "منطقه ۲"], resp: ["a08", "a09", "a10"] },
    { id: 'R-P12', name: "عبدالله صادقی", roleId: 'role-sw', scopes: ["درآمدهای عمومی", "سرمایه‌گذاری و مشارکت‌های مردمی", "امور زیربنایی و حمل‌ونقل شهری", "خدمات شهری"], resp: ["a04", "a05"] },
    { id: 'R-P03', name: "مهسا شیرازی", roleId: 'role-op', scopes: ["برنامه و بودجه", "بازرسی", "منطقه ۲", "فناوری اطلاعات و ارتباطات"], resp: [] },
    { id: 'R-P13', name: "میلاد کرمانی", roleId: 'role-sw', scopes: ["شهرسازی و معماری", "فرهنگی، اجتماعی و ورزشی", "بازرسی"], resp: ["a12", "a13"] },
  ];
  let fixturesOk = true;
  {
    const cur = await srvCall('/api/admin/roster', null, supTok);
    const entries = (cur.status === 200 && Array.isArray(cur.body.roster)) ? cur.body.roster.slice() : [];
    for (const fx of FIXTURES) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.createHash('sha256').update(salt + '\n' + '1234').digest('hex');
      entries.push({ id: fx.id, name: fx.name, username: fx.name, roleId: fx.roleId, salt: salt, hash: hash, mustChange: false, scopes: fx.scopes, responsibilities: fx.resp || [] });
    }
    const ver = (cur.status === 200 && typeof cur.body.rosterVersion === 'number') ? cur.body.rosterVersion : 0;
    const r = await srvCall('/api/admin/roster/sync', { token: supTok, roster: entries, rosterVersion: ver + 1 }, supTok);
    if (!(r.status === 200 && r.body && r.body.ok === true)) { fixturesOk = false; log('fixture sync failed: ' + JSON.stringify(r)); }
  }
  check('V216-4b fixtures created (R-P07/R-P22/R-P12/R-P03/R-P13)', fixturesOk);
  const fixturesLearned = await waitFor(async () => {
    await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
    const n = await evj(`(function(){ return JSON.stringify({ n: (admin.roster || []).filter(function(r){ return ["R-P07", "R-P22", "R-P12", "R-P03", "R-P13"].indexOf(r.id) >= 0; }).length }); })()`);
    return n.n === FIXTURES.length;
  }, 30000, 'fixtures synced to client');
  check('V216 fixtures synced to the client roster', fixturesLearned);


  // ---- item 1 (live): version strings + security card subtitle ----
  const ver = await evj(`(function(){ var s=document.querySelector('.side-ver'); var f=document.querySelector('.main-footer'); return JSON.stringify({ side: s ? s.textContent : '', foot: f ? f.textContent : '' }); })()`);
  check('V216-5 footer + sidebar show v2.40', ver.side.indexOf('v3.09') >= 0 && ver.foot.indexOf('v3.09') >= 0, JSON.stringify(ver));
  const secTxt = await ev(`(function(){ var c=document.querySelector('[data-setsec="security"] .set-d'); return c ? c.textContent : ''; })()`);
  check('V216-6 settings security card subtitle says «نام کاربری»', secTxt.indexOf('نام کاربری') >= 0 && secTxt.indexOf('یوزرنیم') < 0, secTxt);
  await ev(`(function(){ showSettingsSection('security'); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(700);
  const supMgr = await ev(`(function(){ var s=document.getElementById('view-settings'); return s ? s.textContent : ''; })()`);
  check('V216-7 supervisor user manager label «نام کاربری سرپرست»', supMgr.indexOf('نام کاربری سرپرست') >= 0 && supMgr.indexOf('یوزرنیم') < 0, supMgr.slice(0, 120));

  // ---- item 3: the server badge is a real button that announces status ----
  const badge = await evj(`(function(){ var b=document.getElementById('netStatus'); return JSON.stringify({ tag: b ? b.tagName : '', type: b ? b.type : '', text: b ? b.textContent : '', title: b ? (b.title || '') : '' }); })()`);
  check('V216-8 header badge is a <button> (was a <span>)', badge.tag === 'BUTTON' && badge.type === 'button', JSON.stringify(badge));
  // The boot-time 401 toast ('برای دیدن داده شبکه وارد شوید…') sits in the
  // toast div until the next toast fires, and the first health() round-trip
  // can take a moment — wait for our toast instead of a fixed sleep.
  await closeSettings();
  await ev(`(function(){ document.getElementById('netStatus').click(); return 'ok'; })()`);
  const toastOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('متصل به سرور') >= 0;
  }, 10000, 'server-button toast');
  const toastAfter = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
  const badgeAfter = await evj(`(function(){ var b=document.getElementById('netStatus'); return JSON.stringify({ text: b ? b.textContent : '', on: b ? b.classList.contains('on') : false }); })()`);
  check('V216-9 clicking the badge announces «متصل به سرور» + the address', toastOk && toastAfter.indexOf('127.0.0.1:3323') >= 0 && badgeAfter.text === 'متصل به سرور' && badgeAfter.on === true, JSON.stringify({ toast: toastAfter, badge: badgeAfter }));

  // ---- item 2: compact scope picker ----
  await openRosterSettings();
  const subj = await evj(`(function(){
    var e = admin.roster.find(function(r){ return (r.roleId||'') === 'role-op' && !r.test && !r.adLinked; });
    return JSON.stringify(e ? { id: e.id, name: e.name } : null);
  })()`);
  check('V216-10 scope test subject found (first plain role-op)', !!subj && !!subj.id, JSON.stringify(subj || {}));
  if (subj && subj.id) {
    await ev(`(function(){ pickRosterEntry(${J(subj.id)}); return 'ok'; })()`); /* v2.17-ROSTER-DROPDOWN: only the picked row renders its scope button */
    await clickPickerBtn('[data-scope-pick="' + subj.id + '"]');
    const p0 = await pickerState();
    const colCount = (p0.gridCols || '').split(' ').filter(Boolean).length;
    check('V216-11 picker is two-column compact (grid 2 cols, dialog ~880px, 8 groups, 28 units)', p0.open === true && p0.gridDisplay === 'grid' && colCount === 2 && p0.heads.length === 8 && p0.visible === 28, JSON.stringify({ display: p0.gridDisplay, cols: p0.gridCols, width: p0.dlgWidth, heads: p0.heads.length, visible: p0.visible }));
    await shot('v216-scope-dialog.png');
    await clickPickerBtn('#scopeDlgCancel');
    await sleep(400);
  }
  await closeSettings();

  // ---- item 4: «کاربر تازه» clears the AD DN/SAM (stale مهسا شیرازی DN) ----
  const hasUser = await evj(`(function(){ var u = users.find(function(x){ return x.id === 'U-P003'; }); return JSON.stringify({ found: !!u, dn: u ? (u.adDn || '') : '', sam: u ? (u.adSam || '') : '' }); })()`);
  check('V216-12 seed person U-P003 (مهسا شیرازی) has the AD DN', hasUser.found && hasUser.dn === 'CN=مهسا شیرازی,OU=People,DC=shahrdari,DC=local', JSON.stringify(hasUser));
  await ev(`(function(){ editUser('U-P003'); return 'ok'; })()`);
  await sleep(800);
  const editVals = await evj(`(function(){ return JSON.stringify({ dn: (document.getElementById('uAdDn')||{value:''}).value, sam: (document.getElementById('uAdSam')||{value:''}).value }); })()`);
  check('V216-13 editing مهسا شیرازی fills the DN fields (the stale source)', editVals.dn === 'CN=مهسا شیرازی,OU=People,DC=shahrdari,DC=local' && editVals.sam === 'm.shirazi', JSON.stringify(editVals));
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  const newVals = await evj(`(function(){ return JSON.stringify({ title: (document.getElementById('userDrawerTitle')||{textContent:''}).textContent, dn: (document.getElementById('uAdDn')||{value:'?'}).value, sam: (document.getElementById('uAdSam')||{value:'?'}).value }); })()`);
  check('V216-14 «کاربر تازه» opens with EMPTY DN/SAM (no stale مهسا شیرازی)', newVals.title.indexOf('کاربر تازه') >= 0 && newVals.dn === '' && newVals.sam === '', JSON.stringify(newVals));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 5: referral inputs use the app font + box ----
  const t0 = await ticketState('T-P07');
  check('V216-15 seed ticket T-P07 exists, pending, assignee R-P07', t0.found && t0.status === 'pending' && t0.assigneeId === 'R-P07', JSON.stringify(t0));
  const opened = await openTicket('T-P07');
  check('V216-16 ticket detail opens for the supervisor with the refer box', opened.open && opened.hasReferBox, JSON.stringify(opened));
  const referStyle = await evj(`(function(){
    var n = document.getElementById('referNoteInp');
    var s = document.getElementById('referToSel');
    if (!n || !s) return JSON.stringify({ found: false });
    var cn = getComputedStyle(n), cs = getComputedStyle(s);
    return JSON.stringify({ found: true, font: cn.fontFamily, pad: cn.padding, border: cn.borderTopWidth + ' ' + cn.borderTopStyle, fontSel: cs.fontFamily, padSel: cs.padding });
  })()`);
  check('V216-17 refer box inputs use Samim + the app input box (6px 10px, 1px border)', referStyle.found && referStyle.font.indexOf('Samim') >= 0 && referStyle.pad.indexOf('6px') === 0 && referStyle.border.indexOf('1px') === 0 && referStyle.fontSel.indexOf('Samim') >= 0, JSON.stringify(referStyle));
  await shot('v216-refer-box.png');
  const threadStyle = await evj(`(function(){
    openPersonTimeline('U-P093');
    var inp = document.querySelector('.tl-item input[data-refer-note]');
    if (!inp) return JSON.stringify({ found: false });
    var c = getComputedStyle(inp);
    return JSON.stringify({ found: true, font: c.fontFamily, pad: c.padding, border: c.borderTopWidth + ' ' + c.borderTopStyle });
  })()`);
  await sleep(600);
  check('V216-18 inline thread referral input (person timeline) matches too', threadStyle.found && threadStyle.font.indexOf('Samim') >= 0 && threadStyle.pad.indexOf('6px') === 0 && threadStyle.border.indexOf('1px') === 0, JSON.stringify(threadStyle));
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // ---- item 6: referral chain (UI, all four directions) ----
  // Step 1: op -> net. R-P07 must see his own ticket (assignee exception).
  const asR07 = await loginAs('محمود رضوی', '1234', 'op');
  check('V216-19 login as R-P07 (راهبر, assignee of T-P07)', asR07.level === 'op' && asR07.accountId === 'R-P07', JSON.stringify(asR07));
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const vis07 = await ticketState('T-P07');
  check('V216-20 R-P07 sees T-P07 in scope (assignee) despite unit خارج از پوشش', vis07.found && vis07.inScope === true, JSON.stringify(vis07));
  const op07 = await openTicket('T-P07');
  check('V216-21 R-P07 opens T-P07 with the refer box', op07.open && op07.hasReferBox, JSON.stringify(op07));
  if (op07.hasReferBox) {
    await referTicketUI('R-P22', 'ارجاع به کارشناس شبکه — v216');
    const after1 = await ticketState('T-P07');
    check('V216-22 op->net: R-P07 refers T-P07 to R-P22 (UI)', after1.assigneeId === 'R-P22' && after1.hist0.indexOf('ارجاع شد:') === 0 && after1.hist0.indexOf('نسرین هاشمی') >= 0, JSON.stringify(after1));
  }
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // Step 2: net -> sw.
  const asR22 = await loginAs('نسرین هاشمی', '1234', 'op');
  check('V216-23 login as R-P22 (کارشناس شبکه)', asR22.level === 'op' && asR22.accountId === 'R-P22', JSON.stringify(asR22));
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const op22 = await openTicket('T-P07');
  check('V216-24 R-P22 opens T-P07 (referred to them) with the refer box', op22.open && op22.hasReferBox, JSON.stringify(op22));
  if (op22.hasReferBox) {
    // No referrer-side assert here: after a net/sw actor refers a ticket
    // away, the server drops it from their local tickets (visibility
    // filter) — the referral is verified from the DESTINATION session
    // (V216-25, after the R-P12 login below), which is also the app's
    // promise: the destination sees the ticket in their own queue.
    await referTicketUI('R-P12', 'ارجاع به کارشناس نرم‌افزار — v216');
  }
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // Step 3: sw -> op (R-P03 covers منطقه ۲, the requester's unit).
  const asR12 = await loginAs('عبدالله صادقی', '1234', 'op');
  check('V216-26 login as R-P12 (کارشناس نرم‌افزار)', asR12.level === 'op' && asR12.accountId === 'R-P12', JSON.stringify(asR12));
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const after2 = await ticketState('T-P07');
  check('V216-25 net->sw: R-P22 referred T-P07 to R-P12 (UI, seen by the destination)', after2.assigneeId === 'R-P12' && after2.hist0.indexOf('ارجاع شد:') === 0 && after2.hist0.indexOf('عبدالله صادقی') >= 0, JSON.stringify(after2));
  const op12 = await openTicket('T-P07');
  check('V216-27 R-P12 opens T-P07 (referred to them) with the refer box', op12.open && op12.hasReferBox, JSON.stringify(op12));
  if (op12.hasReferBox) {
    await referTicketUI('R-P03', 'ارجاع به راهبر — v216');
  }
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);

  // Step 4: op -> sw.
  const asR03 = await loginAs('مهسا شیرازی', '1234', 'op');
  check('V216-29 login as R-P03 (راهبر, covers منطقه ۲)', asR03.level === 'op' && asR03.accountId === 'R-P03', JSON.stringify(asR03));
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const after3 = await ticketState('T-P07');
  check('V216-28 sw->op: R-P12 referred T-P07 to R-P03 (UI, in coverage, seen by the destination)', after3.assigneeId === 'R-P03' && after3.hist0.indexOf('ارجاع شد:') === 0 && after3.hist0.indexOf('مهسا شیرازی') >= 0, JSON.stringify(after3));
  const op03 = await openTicket('T-P07');
  check('V216-30 R-P03 opens T-P07 (referred to them) with the refer box', op03.open && op03.hasReferBox, JSON.stringify(op03));
  if (op03.hasReferBox) {
    await referTicketUI('R-P13', 'ارجاع به کارشناس نرم‌افزار — v216');
    const after4 = await ticketState('T-P07');
    check('V216-31 op->sw: R-P03 refers T-P07 to R-P13 (UI)', after4.assigneeId === 'R-P13' && after4.hist0.indexOf('ارجاع شد:') === 0 && after4.hist0.indexOf('میلاد کرمانی') >= 0, JSON.stringify(after4));
  }
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(400);
  const tokR03 = asR03.token || '';

  // ---- item 6: negative API checks ----
  const neg403 = await srvCall('/api/tickets/T-P07/refer', { token: tokR03, toId: 'R-P22', note: 'v216 negative' }, tokR03);
  check('V216-32 API: a non-assignee (R-P03, ex-assignee) cannot refer (403)', neg403.status === 403, 'status=' + neg403.status + ' ' + JSON.stringify(neg403.body).slice(0, 120));
  const asR13 = await loginAs('میلاد کرمانی', '1234', 'op');
  check('V216-33 login as R-P13 (کارشناس نرم‌افزار, current assignee)', asR13.level === 'op' && asR13.accountId === 'R-P13', JSON.stringify(asR13));
  const tokR13 = asR13.token || '';
  const neg400 = await srvCall('/api/tickets/T-P07/refer', { token: tokR13, toId: 'R-P02', note: 'v216 negative' }, tokR13);
  check('V216-34 API: referring to an op outside the requester coverage is refused (400)', neg400.status === 400, 'status=' + neg400.status + ' ' + JSON.stringify(neg400.body).slice(0, 140));
  await ev(`(async function(){ await aiPullNow(); return 'ok'; })()`);
  await sleep(800);
  const final = await ticketState('T-P07');
  check('V216-35 final: T-P07 still assigned to R-P13 after the refused referral', final.assigneeId === 'R-P13' && final.hist0.indexOf('میلاد کرمانی') >= 0, JSON.stringify(final));
  check('V216-36 no console errors during the whole run', consoleErrors === 0, 'consoleErrors=' + consoleErrors);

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
  try { await run(); } catch (e) { log('RUN-ERROR ' + (e && e.stack || e)); results.failures = (results.failures || 0) + 1; fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2)); try { app.quit(); } catch (e2) {} }
});
