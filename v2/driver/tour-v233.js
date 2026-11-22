// tour-v233.js — visual tour of v2.33 (read-only, no saves, no state edits):
// login, dashboard, tickets, ticket detail, phonebook (empty + 3-char
// search), users, user form (AD fields), settings AD (safety lock),
// routing admin, settings tickets. Runs in the Electron harness:
//   $ELECTRON driver/tour-v233.js --no-sandbox
// (test server must already run on 3323 with pilot state, sup 1234).
// Light theme, window 1914x1020. Every shot is verified non-empty first.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-tour-v233';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win, fails = 0, shots = 0;

function note(id, ok, detail) {
  if (ok) { console.log('TOUR-OK ' + id); }
  else { fails++; console.log('TOUR-FAIL ' + id + ' :: ' + (detail === undefined ? '' : detail)); }
}
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try {
    const r = await ev(expr);
    return JSON.parse(r || '{}');
  } catch (e) { return { __err: String(e) }; }
}
let lastAuth = 0;
async function paceAuth(maxPerMin) {
  maxPerMin = maxPerMin || 8;
  const gap = Math.ceil(60000 / maxPerMin);
  const now = Date.now();
  const wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await fn()) return true; } catch (e) {}
    await sleep(200);
  }
  console.log('TIMEOUT waiting for ' + (label || '?'));
  return false;
}
// Same login flow as check-v233.js (supervisor / 1234).
async function loginAs(user, pw, level) {
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  if (!ok) return { ok: false };
  let st = await evj(`(function(){ return JSON.stringify({level: admin.level, token: admin.token||''}); })()`);
  if (!st.token) {
    const gotTok = await waitFor(async () => {
      const s2 = await evj(`(function(){ return JSON.stringify({token: admin.token||''}); })()`);
      return !!s2.token;
    }, 8000, 'loginAs token ' + user);
    if (gotTok) st = await evj(`(function(){ return JSON.stringify({level: admin.level, token: admin.token||''}); })()`);
  }
  return { ok: !!st.token, level: st.level, token: st.token || '' };
}
// Shot helper (lessons: 2 rAF frames + ~600ms before capturePage, which
// lags one frame behind the DOM).
async function shot(name) {
  await ev(`(function(){ return new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ setTimeout(res, 600); }); }); }); })()`);
  try {
    const img = await win.webContents.capturePage();
    const png = img.toPNG();
    fs.writeFileSync(path.join(OUT, name), png);
    shots++;
    console.log('SHOT ' + name + ' (' + png.length + ' bytes)');
  } catch (e) { console.log('shot failed ' + name + ': ' + e.message); fails++; }
}
async function openSettings(section) {
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(900);
  await ev(`(function(){ showSettingsSection(${J(section)}); refreshAdminSettings(); return 'ok'; })()`);
  await sleep(900);
}
async function setTheme(dark) {
  await ev(`(function(){ try { localStorage.setItem('kb-theme', ${J(dark ? 'dark' : 'light')}); document.documentElement.setAttribute('data-theme', ${J(dark ? 'dark' : 'light')}); } catch(e){} return 'ok'; })()`);
  await sleep(600);
}
// Persian typing via execCommand('insertText').
async function typeText(sel, text) {
  return ev(`(function(){ var el=document.querySelector(${J(sel)}); if(!el) return 'missing'; el.focus(); document.execCommand('insertText', false, ${J(text)}); el.dispatchEvent(new Event('input', {bubbles:true})); return el.value; })()`);
}

async function main() {
  console.log('=== tour-v233 start ' + new Date().toISOString() + ' ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:tour-v233' } });
  await win.loadURL(HTML);
  await sleep(2500);

  // ---- connect + light theme ----
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  const loginShown = await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  note('login-page-shows', loginShown);
  await setTheme(false);
  const theme = await ev(`(function(){ return document.documentElement.getAttribute('data-theme') || ''; })()`);
  note('theme-is-light', theme === 'light', 'data-theme=' + theme);

  // ---- 1. login page (light) ----
  const l1 = await evj(`(function(){ var v=document.getElementById('loginView'); return JSON.stringify({vis: v ? getComputedStyle(v).display : '', pb: !!document.getElementById('loginPhonebookBtn'), txt: (v ? v.textContent : '').length}); })()`);
  note('shot-01-login-nonempty', l1.vis === 'flex' && l1.pb === true && l1.txt > 50, JSON.stringify(l1));
  await shot('tour-01-login.png');

  // ---- 5. phonebook (login page, public directory): empty by default,
  // then a 3+ char search — the feature's designed entry point ----
  await ev(`(function(){ document.getElementById('loginPhonebookBtn').click(); return 'ok'; })()`);
  await sleep(1200);
  const p5a = await evj(`(function(){ return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, empty: (document.querySelector('#pbList .pb-empty')||{}).textContent||''}); })()`);
  note('shot-05a-phonebook-empty', p5a.rows === 0 && p5a.empty.indexOf('۳ حرف') >= 0, JSON.stringify(p5a));
  await shot('tour-05a-phonebook-empty.png');
  let typed = await typeText('#pbSearch', 'حسین');
  if (typed !== 'حسین') {
    // Fallback: direct value + input event (the flow check-v233.js uses).
    typed = await ev(`(function(){ var s=document.getElementById('pbSearch'); s.value='حسین'; s.dispatchEvent(new Event('input', {bubbles:true})); return s.value; })()`);
  }
  note('phonebook-type', typed === 'حسین', 'value=' + typed);
  const p5bOk = await waitFor(async () => {
    const n = await ev(`(function(){ return document.querySelectorAll('#pbList .pb-row').length; })()`);
    return Number(n) >= 1;
  }, 15000, 'phonebook search rows');
  const p5b = await evj(`(function(){ var r=document.querySelector('#pbList .pb-row'); return JSON.stringify({rows: document.querySelectorAll('#pbList .pb-row').length, mark: !!document.querySelector('#pbList mark'), text: r ? r.textContent.slice(0, 80) : ''}); })()`);
  note('shot-05b-phonebook-search-nonempty', p5bOk && p5b.rows >= 1 && p5b.mark === true, JSON.stringify(p5b));
  await shot('tour-05b-phonebook-search.png');
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- supervisor login ----
  const sup = await loginAs('supervisor', '1234', 'sup');
  note('sup-login', sup.ok === true && sup.level === 'sup', JSON.stringify({ ok: sup.ok, level: sup.level }));

  // ---- 2. dashboard ----
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(1200);
  const d2 = await evj(`(function(){ var v=document.getElementById('view-home'); return JSON.stringify({on: v ? v.classList.contains('on') : false, txt: (v ? v.textContent : '').trim().length}); })()`);
  note('shot-02-dashboard-nonempty', d2.on === true && d2.txt > 100, JSON.stringify(d2));
  await shot('tour-02-dashboard.png');

  // ---- 3. ticket list ----
  await ev(`(function(){ showView('tickets'); ticketViewMode = 'table'; renderTicketList(); return 'ok'; })()`);
  await sleep(1200);
  const t3 = await evj(`(function(){ return JSON.stringify({n: tickets.length, view: (document.getElementById('view-tickets')||{}).className || ''}); })()`);
  note('shot-03-tickets-nonempty', t3.n > 0 && (t3.view || '').indexOf('on') >= 0, JSON.stringify(t3));
  await shot('tour-03-tickets.png');

  // ---- 4. ticket detail ----
  const pick = await evj(`(function(){ var t = tickets.find(function(x){ return x.status !== 'closed'; }) || tickets[0]; return JSON.stringify(t ? {id: t.id, title: t.title} : null); })()`);
  note('ticket-pick', !!pick.id, JSON.stringify(pick));
  await ev(`(function(){ openTicketDetail(${J(pick.id)}); return 'ok'; })()`);
  await sleep(1200);
  const t4 = await evj(`(function(){ var d=document.getElementById('ticketDetailDrawer'); return JSON.stringify({txt: d ? d.textContent.trim().length : 0, open: d ? d.classList.contains('open') : false}); })()`);
  note('shot-04-detail-nonempty', t4.txt > 50 && t4.open === true, JSON.stringify(t4));
  await shot('tour-04-ticket-detail.png');
  await ev(`(function(){ var b=document.getElementById('ticketDetailClose'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- 6. users list ----
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(1200);
  const u6 = await evj(`(function(){ var v=document.getElementById('view-users'); return JSON.stringify({on: v ? v.classList.contains('on') : false, n: users.length, txt: (v ? v.textContent : '').trim().length}); })()`);
  note('shot-06-users-nonempty', u6.on === true && u6.n > 0 && u6.txt > 100, JSON.stringify(u6));
  await shot('tour-06-users.png');

  // ---- 7. user form with AD fields (read-only: open, shot, cancel) ----
  await ev(`(function(){ editUser('U-P001'); return 'ok'; })()`);
  await sleep(1200);
  const u7 = await evj(`(function(){ var ids=['uMobile','uMobilePersonal','uIpPhone','uEmployeeID','uDisplayName','uDescription','uUserPrincipalName','uManager','uMemberOf','uCompany','uDivision','uWhenCreated','uLastLogon']; var n=0; ids.forEach(function(id){ if(document.getElementById(id)) n++; }); return JSON.stringify({fields: n, name: (document.getElementById('uFirstName')||{}).value || ''}); })()`);
  note('shot-07-userform-adfields', u7.fields === 13, JSON.stringify(u7));
  await shot('tour-07-user-form-ad.png');
  await ev(`(function(){ var b=document.getElementById('userCancelBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(800);

  // ---- 8. settings — AD section (safety lock panel) ----
  await openSettings('ad');
  const a8 = await evj(`(function(){ var el=document.querySelector('.set-sec[data-setsec="ad"]'); return JSON.stringify({vis: el ? getComputedStyle(el).display : 'missing', lockBtn: !!document.getElementById('adLockBtn'), lockNote: (document.getElementById('adLockNote')||{}).textContent||'', show: document.querySelectorAll('.adFieldShow').length}); })()`);
  note('shot-08-ad-lock-visible', a8.vis !== 'none' && a8.lockBtn === true && a8.lockNote.indexOf('قفل') >= 0, JSON.stringify(a8));
  await shot('tour-08-settings-ad.png');

  // ---- 9. routing admin (supervisor) ----
  await openSettings('routing');
  const r9 = await evj(`(function(){ var el=document.querySelector('.set-sec[data-setsec="routing"]'); return JSON.stringify({vis: el ? getComputedStyle(el).display : 'missing', sim: !!document.getElementById('routingSimBtn'), txt: el ? el.textContent : ''}); })()`);
  note('shot-09-routing-nonempty', r9.vis !== 'none' && r9.sim === true && r9.txt.indexOf('شهرداری مرکز') >= 0, JSON.stringify({ vis: r9.vis, sim: r9.sim }));
  await shot('tour-09-routing-admin.png');

  // ---- 10. settings — tickets section (categories/topics) ----
  await openSettings('tickets');
  const t10 = await evj(`(function(){ var el=document.querySelector('.set-sec[data-setsec="tickets"]'); return JSON.stringify({vis: el ? getComputedStyle(el).display : 'missing', txt: el ? el.textContent : ''}); })()`);
  note('shot-10-tickets-settings-nonempty', t10.vis !== 'none' && t10.txt.indexOf('دسته') >= 0 && t10.txt.indexOf('سخت‌افزار') >= 0, JSON.stringify({ vis: t10.vis, len: (t10.txt || '').length }));
  await shot('tour-10-settings-tickets.png');

  // ---- diagnostic only: does showPhonebook() stick post-login? ----
  // (Run 1: the overlay never appeared when opened after login; the
  // feature's entry point is the login page, so the tour shots above
  // use the pre-login flow. This only logs the behaviour, no shot.)
  const diag = await evj(`(function(){
    var before = getComputedStyle(document.getElementById('phonebookView')).display;
    var r = 'n/a';
    try { showPhonebook(); r = 'called'; } catch (e) { r = 'ERR:' + e.message; }
    var rightAfter = getComputedStyle(document.getElementById('phonebookView')).display;
    return JSON.stringify({before: before, call: r, rightAfter: rightAfter});
  })()`);
  await sleep(2000);
  const diag2 = await ev(`(function(){ return getComputedStyle(document.getElementById('phonebookView')).display; })()`);
  console.log('DIAG post-login showPhonebook: ' + JSON.stringify(diag) + ' after2s=' + diag2);
  await ev(`(function(){ var b=document.getElementById('pbBackBtn'); if(b) b.click(); return 'ok'; })()`);

  console.log(`TOUR RESULT shots=${shots} failures=${fails}`);
  console.log('=== tour-v233 done ===');
  await app.quit();
}

main().catch((e) => { console.error('DRIVER CRASH: ' + (e && e.stack || e)); app.quit(); });
