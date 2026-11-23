// diag-v225-salt.js — TEMPORARY: print the fresh window's LOCAL roster salt/hash
// for 3033414540 vs the SERVER's salt, and both sha256 candidates.
const { app, BrowserWindow } = require('electron');
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = s => console.log('DIAG2 ' + s);
app.commandLine.appendSwitch('no-sandbox');
let win;
const ev = (code) => win.webContents.executeJavaScript(code);
const evj = async (code) => JSON.parse(await ev(code));
const J = o => JSON.stringify(o);
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition: 'persist:diag-v225-sw', nodeIntegration: false, contextIsolation: true } });
  try {
    await win.loadURL(HTML); await sleep(1200);
    await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
    await sleep(1500);
    const r = await evj(`(async function(){
      const e = (admin.roster||[]).find(x=>x.username==='3033414540') || {};
      let srvSalt = null;
      try { const rr = await store._fetch('/api/admin/salt', { method: 'POST', body: JSON.stringify({ username: '3033414540' }) }, 4000); if (rr.ok) { const d = await rr.json(); srvSalt = d.salt || null; } } catch (ex) {}
      const hLocal = e.salt ? await sha256Hex(e.salt + '\\n' + '1234') : null;
      const hSrv = srvSalt ? await sha256Hex(srvSalt + '\\n' + '1234') : null;
      return JSON.stringify({ localSalt: e.salt || null, localHash: (e.hash||'').slice(0,16), srvSalt: srvSalt, hLocal: hLocal, hSrv: hSrv, localHashEqLocal: e.hash === hLocal, rosterN: (admin.roster||[]).length });
    })()`);
    log(JSON.stringify(r));
  } catch (e) { log('ERROR ' + (e && e.stack ? e.stack : e)); }
  try { app.quit(); } catch (e) {}
});
process.on('uncaughtException', e => { console.log('DIAG2 uncaught ' + (e && e.stack ? e.stack : e)); });
setTimeout(() => { try { app.quit(); } catch (e) {} }, 60000);
