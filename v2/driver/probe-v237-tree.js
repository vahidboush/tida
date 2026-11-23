// probe-v237-tree.js — temporary probe: org tree stats (not part of the battery).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'driver');
const PROFILE = OUT + '/profile-v237probe';
fs.mkdirSync(PROFILE, { recursive: true });
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const HTML = 'file://' + path.join(__dirname, '..', 'work', 'built-v2.html');
const J = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
async function ev(expr) {
  try { const r = await win.webContents.executeJavaScript(expr); return (r === undefined || r === null) ? '' : String(r); } catch (e) { return 'ERR:' + String(e && e.message || e); }
}
async function main() {
  app.commandLine.appendSwitch('no-sandbox');
  await app.whenReady();
  app.setPath('userData', PROFILE);
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadURL(HTML);
  await sleep(2500);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  await ev(`(function(){ admin.lock(); requireAdmin('probe', function(){}, 'sup'); return 'ok'; })()`);
  await sleep(600);
  await ev(`(function(){ var u=document.getElementById('adminUser'); u.value='supervisor'; document.getElementById('adminPw').value='1234'; document.getElementById('adminOk').click(); return 'ok'; })()`);
  await sleep(3000);
  const out = await ev(`(function(){
    var r = {};
    r.level = admin.level;
    r.rosterByRole = {};
    (admin.roster||[]).forEach(function(x){ r.rosterByRole[x.roleId] = (r.rosterByRole[x.roleId]||0)+1; });
    r.users = (users||[]).length;
    r.units = (units||[]).length;
    r.servers = (servers||[]).length;
    r.opScopes = (admin.roster||[]).filter(function(x){ return x.roleId==='role-op'; }).map(function(x){ return x.name + ':' + (x.scopes||[]).join(','); });
    r.netNames = (admin.roster||[]).filter(function(x){ return x.roleId==='role-net'; }).map(function(x){ return x.name; });
    try {
      var g = topoBuildGraph();
      var tree = topoBuildOrgTree(g);
      var counts = {};
      var walk = function(n, d){ counts[n.kind] = (counts[n.kind]||0)+1; counts['d'+d] = (counts['d'+d]||0)+1; (n.children||[]).forEach(function(k){ walk(k, d+1); }); };
      tree.forEach(function(n){ walk(n, 0); });
      r.treeCounts = counts;
      r.rootKids = tree[0].children.map(function(c){ return c.kind + ':' + c.label + '(' + (c.children||[]).length + ')'; });
    } catch(e) { r.treeErr = String(e && e.stack || e); }
    return JSON.stringify(r);
  })()`);
  console.log('PROBE ' + out);
  // persist race: set org, read at t=0 and after a poll cycle
  const p0 = await ev(`(function(){
    topoViewSet('org');
    var rec = (topoPrefs || []).find(function(p){ return p.id === topoViewId(); });
    return JSON.stringify({t0: rec ? rec.view : 'none', n: (topoPrefs||[]).length, ids: (topoPrefs||[]).map(function(p){ return p.id + '=' + p.view; })});
  })()`);
  console.log('PROBE-PERSIST t0 ' + p0);
  await sleep(7000);
  const p1 = await ev(`(function(){
    var rec = (topoPrefs || []).find(function(p){ return p.id === topoViewId(); });
    return JSON.stringify({t7: rec ? rec.view : 'none', n: (topoPrefs||[]).length, ids: (topoPrefs||[]).map(function(p){ return p.id + '=' + p.view; }), get: topoViewGet()});
  })()`);
  console.log('PROBE-PERSIST t7 ' + p1);
  await app.quit();
}
main().catch((e) => { console.log('PROBE-ERROR ' + (e && e.stack || e)); app.quit(); });
