// diag-v225-initfail.js — one-off diagnostic for the post-fix probe failure
// (PROBE-ERROR not connected). Checks, in order: typeof v2LocalFp, raw
// fetch of /api/health from the page, store.health(), store.init() step by
// step, and the _fetch call log. Run via ./run-probe-v225.sh diag-v225-initfail.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = 'http://127.0.0.1:3323';
const LOG = OUT + '/diag-v225-initfail.log';
fs.writeFileSync(LOG, '');
const log = s => { fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
function mkWin(partition) {
  return new BrowserWindow({ width: 1914, height: 1020, show: false, webPreferences: { partition, nodeIntegration: false, contextIsolation: true } });
}
const ev = (win, code) => win.webContents.executeJavaScript(code);
const evj = async (win, code) => JSON.parse(await ev(win, code));
const J = o => JSON.stringify(o);
async function run() {
  const win = mkWin('persist:diag-v225-initfail');
  await win.loadURL(HTML); await sleep(1500);
  log('typeof v2LocalFp: ' + await ev(win, `typeof v2LocalFp`));
  log('typeof v2Hash: ' + await ev(win, `typeof v2Hash`));
  log('typeof store: ' + await ev(win, `typeof store`));
  try {
    const fp = await ev(win, `(function(){ try { return v2LocalFp(); } catch (e) { return 'THREW: ' + e; } })()`);
    log('v2LocalFp() => ' + fp);
  } catch (e) { log('v2LocalFp ev threw: ' + e); }
  const raw = await ev(win, `(async function(){ try { const r = await fetch(${J(SRV + '/api/health')}); return r.status + ' ' + (await r.text()).slice(0, 120); } catch (e) { return 'FETCH-THREW: ' + e; } })()`);
  log('raw fetch /api/health: ' + raw);
  await ev(win, `(function(){
    window.__flog = [];
    var orig = store._fetch;
    store._fetch = function(path, opts, timeoutMs) {
      window.__flog.push('CALL ' + ((opts && opts.method) || 'GET') + ' ' + path);
      var p = orig.call(store, path, opts, timeoutMs);
      p.then(function(r){ window.__flog.push('OK ' + path + ' -> ' + r.status); }).catch(function(e){ window.__flog.push('ERR ' + path + ' ' + e); });
      return p;
    };
    store.setServerUrl(${J(SRV)});
    return 'wrapped';
  })()`);
  const h = await ev(win, `(async function(){ try { const ok = await store.health(); return 'health=' + ok + ' mode=' + store.mode + ' online=' + store.online + ' url=' + store.serverUrl; } catch (e) { return 'HEALTH-THREW: ' + e; } })()`);
  log('health: ' + h);
  const ini = await ev(win, `(async function(){ try { await store.init(); return 'init-done mode=' + store.mode + ' online=' + store.online + ' url=' + store.serverUrl + ' v=' + store.version + ' deliveries=' + (typeof deliveries !== 'undefined' ? deliveries.length : 'undef'); } catch (e) { return 'INIT-THREW: ' + e + ' ' + (e && e.stack ? String(e.stack).slice(0, 400) : ''); } })()`);
  log('init: ' + ini);
  log('fetch log: ' + await ev(win, `JSON.stringify(window.__flog || [])`));
  app.quit();
}
app.whenReady().then(run).catch(e => { log('diag error: ' + e); app.quit(); });
