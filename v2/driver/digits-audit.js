// Digits audit: collect every VISIBLE Latin-digit [0-9] string in every main view,
// drawer and dialog (+ the employee portal over HTTP), with context, so each can
// be classified as "must become Persian" vs "technical, stays Latin".
// Usage: DISPLAY=:99 W=1914 H=1020 PROFILE=... HTML=... OUT=... SRV=http://127.0.0.1:3323 ./electron digits-audit.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-digits-audit');
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const LOG = OUT + '/digits-audit.log';
const JSON_OUT = OUT + '/digits-audit.json';
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
const findings = {}; // view -> [ {text, tag, cls, id, kind} ]
async function collect(viewName) {
  const r = await evj(`(function(){
    var out = [];
    var seen = {};
    function ctx(el) {
      var p = el;
      for (var i = 0; i < 5 && p; i++) {
        if (p.id) return '#' + p.id;
        p = p.parentElement;
      }
      return (el.tagName || '?') + '.' + String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').split(' ')[0];
    }
    // visible text nodes with Latin digits
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var node;
    while (node = walker.nextNode()) {
      var t = node.nodeValue;
      if (!/[0-9]/.test(t)) continue;
      var el = node.parentElement;
      if (!el) continue;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      var rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      var txt = t.replace(/\\s+/g, ' ').trim();
      if (!txt) continue;
      // skip pure technical tokens that are obviously Latin-only by shape
      var key = txt.slice(0, 90);
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ kind: 'text', text: key, tag: el.tagName, cls: String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').slice(0, 40), id: el.id || '', ctx: ctx(el) });
      if (out.length >= 120) break;
    }
    // input/select/textarea values with Latin digits
    document.querySelectorAll('input, select, textarea').forEach(function(el) {
      var v = el.value || '';
      if (!/[0-9]/.test(v)) return;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      var rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      var key = 'VAL:' + v.slice(0, 60);
      if (seen[key]) return;
      seen[key] = 1;
      out.push({ kind: 'value', text: key, tag: el.tagName, cls: String(el.className || '').slice(0, 40), id: el.id || '', ctx: ctx(el) });
    });
    return JSON.stringify(out);
  })()`);
  findings[viewName] = r;
  log('DIGITS ' + viewName + ' hits=' + r.length);
  r.forEach(h => log('  [' + viewName + '] (' + h.kind + ') ' + h.text + '  <' + h.tag + ' id=' + h.id + ' cls=' + h.cls + ' ctx=' + h.ctx + '>'));
  return r;
}
async function login() {
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ document.getElementById('adminUser').value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(900);
}
async function viewCollect(view, name) {
  await ev(`(function(){ showView('${view}'); return 'ok'; })()`);
  await sleep(800);
  await collect(name || view);
}
async function run() {
  await login();
  log('LEVEL ' + await ev(`(function(){ return admin.level; })()`));
  await viewCollect('home', 'home');
  await viewCollect('users', 'users');
  await viewCollect('delivery', 'delivery');
  await viewCollect('tickets', 'tickets');
  await viewCollect('servers', 'servers');
  await viewCollect('netequip', 'netequip');
  await viewCollect('trash', 'trash');
  await viewCollect('history', 'history');
  await viewCollect('supervisorLog', 'supervisorLog');
  await viewCollect('mytasks', 'mytasks');
  await viewCollect('diag', 'diag');
  await viewCollect('faq', 'faq');
  await viewCollect('les', 'lessons');
  await viewCollect('book', 'book');
  await viewCollect('quiz', 'quiz');
  // user detail
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openUserDetail(users[0].id); return 'ok'; })()`);
  await sleep(700);
  await collect('userDetail');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // delivery detail
  await ev(`(function(){ showView('delivery'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openDelivDetail(deliveries[0].id); return 'ok'; })()`);
  await sleep(700);
  await collect('delivDetail');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // ticket detail drawer
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openTicketDetail(tickets[0].id); return 'ok'; })()`);
  await sleep(800);
  await collect('ticketDetail');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // server detail drawer
  await ev(`(function(){ showView('servers'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ openServerDetail(servers[0].id); return 'ok'; })()`);
  await sleep(800);
  await collect('serverDetail');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // user drawer (edit form values)
  await ev(`(function(){ showView('users'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('userAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await collect('userDrawerNew');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // ticket new drawer
  await ev(`(function(){ showView('tickets'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ document.getElementById('ticketAddBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await collect('ticketDrawerNew');
  await ev(`(function(){ closeDrawers(); return 'ok'; })()`);
  await sleep(300);
  // settings dialog
  await ev(`(function(){ document.getElementById('serverBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await collect('settingsDlg');
  await ev(`(function(){ var d=document.getElementById('serverDlg'); if(d && d.open) d.close(); return 'ok'; })()`);
  await sleep(300);
  // unified report dialog
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var b=document.getElementById('liveReportBtn'); if(b) b.click(); return 'ok'; })()`);
  await sleep(900);
  await collect('unifiedReport');
  await ev(`(function(){ var d=document.querySelector('dialog[open]'); if(d) d.close(); return 'ok'; })()`);
  await sleep(300);
  fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 1));
  log('DIGITS-APP-DONE views=' + Object.keys(findings).length);
}
async function portalRun() {
  const pw = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  const pev = code => pw.webContents.executeJavaScript(code);
  const pevj = async code => JSON.parse(await pev(code));
  await pw.loadURL(SRV + '/portal');
  await sleep(2000);
  const pcollect = async name => {
    const r = await pevj(`(function(){
      var out = []; var seen = {};
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      var node;
      while (node = walker.nextNode()) {
        var t = node.nodeValue;
        if (!/[0-9]/.test(t)) continue;
        var el = node.parentElement; if (!el) continue;
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        var txt = t.replace(/\\s+/g, ' ').trim(); if (!txt) continue;
        var key = txt.slice(0, 90); if (seen[key]) continue; seen[key] = 1;
        out.push({ kind: 'text', text: key, tag: el.tagName, cls: String(el.className || '').slice(0, 40), id: el.id || '' });
      }
      document.querySelectorAll('input, select, textarea').forEach(function(el) {
        var v = el.value || ''; if (!/[0-9]/.test(v)) return;
        var key = 'VAL:' + v.slice(0, 60); if (seen[key]) return; seen[key] = 1;
        out.push({ kind: 'value', text: key, tag: el.tagName, cls: String(el.className || '').slice(0, 40), id: el.id || '' });
      });
      return JSON.stringify(out);
    })()`);
    findings[name] = r;
    log('DIGITS ' + name + ' hits=' + r.length);
    r.forEach(h => log('  [' + name + '] (' + h.kind + ') ' + h.text + '  <' + h.tag + ' id=' + h.id + ' cls=' + h.cls + '>'));
  };
  await pcollect('portalLogin');
  await pev(`(function(){ document.getElementById('nid').value='1389296078'; document.getElementById('phone').value='2101'; document.getElementById('loginBtn').click(); return 'ok'; })()`);
  await sleep(1500);
  await pcollect('portalApp');
  await pw.close();
  fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 1));
  log('DIGITS-PORTAL-DONE');
}
async function main() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false } });
  win.webContents.on('console-message', (e, level, message) => { fs.appendFileSync(LOG, '[console:' + level + '] ' + message + '\n'); });
  win.webContents.on('page-title-updated', e => e.preventDefault());
  await win.loadURL(HTML);
  await sleep(2500);
  const watchdog = setTimeout(() => { log('WATCHDOG: digits-audit hung — quitting'); try { fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 1)); } catch (e) {} app.quit(); }, 300000);
  try { await run(); } catch (e) { log('DRIVER-ERROR ' + (e && e.stack || e)); }
  try { await portalRun(); } catch (e) { log('PORTAL-ERROR ' + (e && e.stack || e)); }
  clearTimeout(watchdog);
  fs.writeFileSync(JSON_OUT, JSON.stringify(findings, null, 1));
  await app.quit();
}
app.whenReady().then(main);
