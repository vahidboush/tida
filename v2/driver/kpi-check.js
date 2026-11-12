// KPI dashboard check (VISUAL-FIX-v2.1, updated for the §7 dashboard:
// 4 operational live cards with data-live, tickets number alone in .lc-n,
// breach note on its own .lc-s line, no mid-token wrap, Samim everywhere.
// Usage: DISPLAY=:99 W=1914 H=1020 ZOOM=1 HTML=http://127.0.0.1:3323/ PROFILE=... ./electron kpi-check.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const W = parseInt(process.env.W || '1914', 10);
const H = parseInt(process.env.H || '1020', 10);
const OUT = process.env.OUT || '/home/hatch/workspace/kb-app/v2/driver/visual-fix';
const HTML = process.env.HTML || ('file:///home/hatch/workspace/kb-app/v2/work/built-v2.html');
const PROFILE = process.env.PROFILE || (OUT + '/profile-kpi-check');
const SHOTS = OUT + '/kpi';
const LOG = OUT + '/kpi-check.log';
const ZOOM = parseFloat(process.env.ZOOM || '1');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win, consoleErrors = 0;
const ev = code => win.webContents.executeJavaScript(code);
const evj = async code => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
let passes = 0, failures = 0;
const check = (name, ok, extra) => { log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + extra : '')); if (ok) passes++; else failures++; };
async function shot(name) {
  await ev(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  await sleep(300);
  const img = await win.capturePage();
  fs.writeFileSync(SHOTS + '/' + name, img.toPNG());
  log('SHOT ' + name);
}
async function loginAs(user, pw, level) {
  await ev(`(function(){ admin.lock(); requireAdmin('ورود تستی', function(){}, '${level || 'sup'}'); return 'ok'; })()`);
  await sleep(500);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(1200);
  return await evj(`(function(){ return JSON.stringify({level: admin.level}); })()`);
}
async function run() {
  win = new BrowserWindow({ width: W, height: H, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, msg) => {
    const m = String(msg || '') + String(e.message || '');
    if (m.indexOf('Electron Security Warning') >= 0) return;
    if (level === 2 || m.indexOf('Uncaught') >= 0) { consoleErrors++; fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + m + '\n'); }
  });
  await win.loadURL(HTML);
  await sleep(1500);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`).catch(() => {});
  await ev(`(function(){ try { store.setTheme('dark'); } catch(e){} document.documentElement.setAttribute('data-theme','dark'); return 'ok'; })()`);
  const lg = await loginAs('supervisor', '1234', 'sup');
  check('supervisor login', lg.level === 'sup', JSON.stringify(lg));
  win.webContents.setZoomFactor(ZOOM);
  await sleep(800);
  await ev(`(function(){ showView('home'); return 'ok'; })()`);
  await sleep(900);
  const m = await evj(`(function(){
    var cards = Array.from(document.querySelectorAll('#view-home .live-card'));
    var rows = {};
    cards.forEach(c => {
      var r = c.getBoundingClientRect();
      rows[c.dataset.live || c.textContent.trim().slice(0, 20)] = Math.round(r.top);
    });
    var rowTops = [...new Set(Object.values(rows))];
    var lcN = cards.map(c => {
      var n = c.querySelector('.lc-n');
      var cs = n ? getComputedStyle(n) : null;
      return n ? { text: n.textContent.trim(), ff: cs.fontFamily, fs: cs.fontSize, sw: n.scrollWidth, cw: n.clientWidth, wraps: n.scrollWidth > n.clientWidth + 1 } : null;
    });
    var tCard = cards.find(c => c.dataset.live === 'tickets-open');
    var tN = tCard ? tCard.querySelector('.lc-n') : null;
    var tS = tCard ? tCard.querySelector('.lc-s') : null;
    var attn = document.querySelector('#view-home .live-attn');
    var attnCs = attn ? getComputedStyle(attn) : null;
    var hd = document.querySelector('.main-header');
    var ub = document.getElementById('headUserBox');
    var ubR = ub ? ub.getBoundingClientRect() : null;
    return JSON.stringify({
      cards: cards.length, rowTops: rowTops,
      lcN: lcN,
      tickets: tCard ? { nText: tN.textContent.trim(), hasParen: tN.textContent.indexOf('(') >= 0, sub: tS ? tS.textContent.trim() : null, subBad: !!tCard.querySelector('.lc-s .bad') } : null,
      attn: attn ? { text: attn.textContent.trim().slice(0, 160), ff: attnCs.fontFamily, fs: attnCs.fontSize, sw: attn.scrollWidth, cw: attn.clientWidth } : null,
      header: hd ? { sw: hd.scrollWidth, cw: hd.clientWidth, userBoxVisible: !!(ubR && ubR.left >= 0 && ubR.right <= window.innerWidth && ubR.width > 0) } : null
    });
  })()`);
  log('KPI-MEASURE ' + JSON.stringify(m));
  const fa2en = s => String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  const effW = W / ZOOM;
  const expRows = effW > 1100 ? 1 : 2; // .live-grid: 4 cols above 1100px, 2 cols below (responsive by design)
  check('live grid ' + expRows + '-row layout for effective width ' + Math.round(effW) + 'px', m.cards === 4 && m.rowTops.length === expRows, JSON.stringify({ cards: m.cards, rows: m.rowTops }));
  check('header fits: no horizontal overflow, user box visible', m.header && m.header.sw <= m.header.cw + 1 && m.header.userBoxVisible, JSON.stringify(m.header));
  check('all .lc-n in Samim', m.lcN.every(x => x && /Samim/.test(x.ff)), JSON.stringify(m.lcN.map(x => x && x.ff)));
  check('no .lc-n wraps (scrollWidth<=clientWidth)', m.lcN.every(x => x && !x.wraps), JSON.stringify(m.lcN.map(x => x && [x.text, x.sw, x.cw])));
  check('tickets number alone, digits only, no parenthesis in .lc-n', m.tickets && !m.tickets.hasParen && /^\d+$/.test(fa2en(m.tickets.nText)), JSON.stringify(m.tickets));
  check('tickets breach note on its own .lc-s line', m.tickets && m.tickets.sub && /نقض SLA/.test(m.tickets.sub) && m.tickets.subBad, JSON.stringify(m.tickets));
  check('attention bar in Samim', m.attn && /Samim/.test(m.attn.ff), JSON.stringify(m.attn && m.attn.ff));
  await shot('kpi-' + W + 'x' + H + '-z' + ZOOM + '.png');
  check('no console errors during kpi run', consoleErrors === 0, 'errors=' + consoleErrors);
  log('KPI-CHECK-DONE passes=' + passes + ' failures=' + failures);
  app.quit();
}
app.whenReady().then(run);
setTimeout(() => { log('KPI-CHECK-TIMEOUT'); try { app.quit(); } catch (e) {} }, 120000);
