// probe-v236-mindstyle.js — diagnose why getComputedStyle returns "" for mind edges.
// Usage: bash driver/run-one.sh probe-v236-style driver/probe-v236-mindstyle.js profile-probe-v236-style
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-probe-v236-style';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try {
    const r = await win.webContents.executeJavaScript(expr);
    return (r === undefined || r === null) ? '' : String(r);
  } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) {
  try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; }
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
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:probe-v236-style' } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => (await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`)) === 'flex', 30000, 'login page');
  await paceAuth();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === 'sup' && st.ran === true;
  }, 30000, 'login sup');
  await waitFor(async () => {
    const n = await evj(`(function(){ return JSON.stringify({u: (typeof users !== 'undefined' ? users.length : 0)}); })()`);
    return n.u >= 90;
  }, 30000, 'state sync (pilot users)');
  const diag = await evj(`(function(){
    showView('topomap'); topoViewSet('canvas'); renderTopoMap();
    topoViewSet('mind'); topoMindZoomTo(2.4); topoMindZoomReset(); renderTopoMap();
    var svg = document.getElementById('topoSvg');
    var wrap = document.querySelector('.topo-wrap');
    var view = document.getElementById('view-topomap');
    var edges = document.querySelectorAll('#topoSvg .topo-edge');
    var e = edges[0];
    var cs = e ? getComputedStyle(e) : null;
    var emptyStroke = 0, greenStroke = 0;
    edges.forEach(function(p){ var s = getComputedStyle(p).stroke; if (s === '') emptyStroke++; else if (s === 'rgb(138, 163, 147)') greenStroke++; });
    return JSON.stringify({
      edges: edges.length,
      nodes: document.querySelectorAll('#topoSvg .topo-node').length,
      dots: document.querySelectorAll('#topoSvg .topo-dot').length,
      stateUsers: (typeof users !== 'undefined' ? users.length : -1),
      wrapCls: wrap ? wrap.className : 'NOWRAP',
      viewOn: view ? view.classList.contains('on') : false,
      svgDisplay: svg ? getComputedStyle(svg).display : 'NOSVG',
      firstHtml: e ? e.outerHTML.slice(0, 240) : 'NOEDGE',
      stroke: cs ? cs.stroke : 'NOCS',
      strokePV: cs ? cs.getPropertyValue('stroke') : 'NOCS',
      strokeWidth: cs ? cs.strokeWidth : 'NOCS',
      strokeWidthPV: cs ? cs.getPropertyValue('stroke-width') : 'NOCS',
      strokeOpacity: cs ? cs.strokeOpacity : 'NOCS',
      attrW: e ? e.getAttribute('stroke-width') : '',
      attrOpacity: e ? e.getAttribute('opacity') : '',
      cls: e ? e.getAttribute('class') : '',
      emptyStroke: emptyStroke, greenStroke: greenStroke
    });
  })()`);
  console.log('PROBE-MINDSTYLE ' + JSON.stringify(diag));
  await app.quit();
}
main().catch((e) => { console.error('PROBE CRASH: ' + (e && e.stack || e)); app.quit(); });
