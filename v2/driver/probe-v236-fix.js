// probe-v236-fix.js — پروب تشخیصی v2.36 (موقت؛ بعد از تریاژ پاک می‌شود):
// accountId سرپرست، رکورد topoPrefs بعد از topoViewSet، loadColl بعد از
// topoSavePos، گره unreg برای اسکوپ ثبت‌نشده، متن کامل اعضای گروه.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v236-probe';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); }
  catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function evj(expr) { try { return JSON.parse(await ev(expr) || '{}'); } catch (e) { return { __err: String(e) }; } }
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(200); }
  console.log('TIMEOUT ' + (label || '?')); return false;
}
let lastAuth = 0;
async function loginAs(user, pw, level) {
  const gap = 7500, now = Date.now(), wait = lastAuth + gap - now;
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
  await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
  const ok = await waitFor(async () => {
    const st = await evj(`(function(){ return JSON.stringify({level: admin.level, ran: !!window.__loginRan}); })()`);
    return st.level === (level || 'op') && st.ran === true;
  }, 30000, 'loginAs ' + user);
  return { ok };
}
async function main() {
  console.log('=== probe-v236-fix start ===');
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, partition: 'persist:v236probe' } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await waitFor(async () => {
    const s = await ev(`(function(){ var v=document.getElementById('loginView'); return v ? getComputedStyle(v).display : ''; })()`);
    return s === 'flex';
  }, 30000, 'login page');
  const sup = await loginAs('supervisor', '1234', 'sup');
  console.log('PROBE sup login:', JSON.stringify(sup));
  const p1 = await evj(`(function(){
    topoViewSet('mind');
    return JSON.stringify({
      accountId: admin.accountId,
      viewId: topoViewId(),
      prefs: (typeof topoPrefs !== 'undefined' ? topoPrefs : 'UNDEF').filter ? topoPrefs.filter(function(p){ return (p.id||'').indexOf('topoview') === 0; }) : topoPrefs,
      lsMirror: (function(){ try { return localStorage.getItem('kb-topoview-v1:' + (admin.accountId || '')); } catch(e){ return 'ERR'; } })(),
      wrapClass: (document.getElementById('topoWrap')||{}).className || ''
    });
  })()`);
  console.log('PROBE viewSet:', JSON.stringify(p1));
  const p2 = await evj(`(function(){
    topoSavePos('person:1149495006', 111, 222);
    var viaLoad = [];
    try { viaLoad = loadColl(KEY_MAPPOS, []); } catch(e){ viaLoad = 'ERR:' + e.message; }
    return JSON.stringify({ inMem: (mapPositions||[]).find(function(p){ return p.id === 'person:1149495006'; }), viaLoadHas: Array.isArray(viaLoad) && viaLoad.some(function(p){ return p.id === 'person:1149495006'; }), kinds: Object.keys(TOPO_KIND_FA), cols: TOPO_COL_OF });
  })()`);
  console.log('PROBE savePos:', JSON.stringify(p2));
  const p3 = await evj(`(function(){
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = ['کوه مستوفی'];
    var g = topoBuildGraph();
    var unreg = g.nodes.filter(function(n){ return (n.label||'').indexOf('کوه') >= 0; });
    var edges = g.edges.filter(function(e){ return e.from.indexOf('1149495006') >= 0 || e.to.indexOf('1149495006') >= 0; }).map(function(e){ return e.from + '>' + e.to + ':' + e.kind; });
    return JSON.stringify({ unreg: unreg.map(function(n){ return n.id + '|' + n.kind + '|' + n.label; }), edges: edges });
  })()`);
  console.log('PROBE unreg (before fix — expect empty):', JSON.stringify(p3));
  const p4 = await evj(`(function(){
    ticketPools.push(normalizeTicketPool({id: 'POOL-PROBE', name: 'پروب', coverage: ['منطقه ۲']}));
    var ids = ['1149495006','2442925281','3033414540'];
    var op = admin.roster.find(function(r){ return r.id === '1149495006'; });
    op.scopes = ['منطقه ۲'];
    var others = admin.roster.filter(function(r){ return r.roleId === 'role-op'; }).slice(0, 6).map(function(r){ return r.id; });
    var p = ticketPools.find(function(x){ return x.id === 'POOL-PROBE'; });
    p.memberAdd = others;
    refreshPoolMembers(p);
    var eff = poolEffectiveMembers(p);
    showView('topomap');
    renderTopoMap();
    var svg = document.getElementById('topoSvg').innerHTML;
    var hasMore = svg.indexOf('نفر دیگر') >= 0;
    var shown = others.filter(function(id){ var r = admin.roster.find(function(x){ return x.id === id; }); return r && svg.indexOf(r.name) >= 0; }).length;
    return JSON.stringify({ effCount: eff.length, othersCount: others.length, hasMore: hasMore, shownNames: shown });
  })()`);
  console.log('PROBE group members (before fix):', JSON.stringify(p4));
  console.log('=== probe-v236-fix done ===');
  await app.quit();
}
main().catch((e) => { console.error('PROBE CRASH: ' + (e && e.stack || e)); app.quit(); });
