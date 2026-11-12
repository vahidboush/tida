// U7 probe: reproduce the unified driver's login sequence and dump the
// loginLog state at each step (memory array, LS envelope version,
// kbCacheRead result, mirror size) to find why the operator entry
// vanishes from memory.
// Usage: DISPLAY=:99 SRV=http://127.0.0.1:3323 electron diag-u7.js --no-sandbox
const { app, BrowserWindow } = require('electron');
const PROFILE = '/home/hatch/workspace/kb-app/v2/driver/profile-diag-u7';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
const SRV = process.env.SRV || 'http://127.0.0.1:3323';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fs = require('fs');
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1914, height: 1020, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  win.webContents.on('console-message', (e, level, message) => { if (level >= 2) console.log('[console:' + level + '] ' + message); });
  await win.loadURL(HTML);
  await sleep(1500);
  const ev = code => win.webContents.executeJavaScript(code);
  const evj = async code => JSON.parse(await ev(code));
  const J = s => JSON.stringify(s);
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; return 'ok'; })()`);
  // instrument logLoginEvent: count calls and record loginLog length after each
  await ev(`(function(){ window.__logCalls = []; var _orig = logLoginEvent; logLoginEvent = function(){ var r = _orig(); window.__logCalls.push({at: Date.now(), len: loginLog.length, top: (loginLog[0]||{}).username}); return r; }; return 'ok'; })()`);
  // instrument every KEY_LG write + every reloadLocal, with timestamps
  await ev(`(function(){
    window.__lgWrites = [];
    var _set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v){
      if (k === KEY_LG) { try { var ver = (v||'').indexOf('\\"v\\":2') >= 0 ? 'v2' : ((v||'').indexOf('\\"v\\":1') >= 0 ? 'v1' : 'plain'); var n = null; try { var r = kbCacheRead(v); if (r) n = JSON.parse(r).length; } catch (e) {} window.__lgWrites.push({at: Date.now(), ver: ver, n: n, stack: (new Error().stack||'').split('\\n').slice(1,4).join(' | ')}); } catch (e) {} }
      return _set.call(this, k, v);
    };
    window.__reloads = [];
    var _rl = kbCache.reloadLocal.bind(kbCache);
    kbCache.reloadLocal = function(){ var before = loginLog.length; var r = _rl(); window.__reloads.push({at: Date.now(), before: before, after: loginLog.length}); return r; };
    return 'ok';
  })()`);
  // offline like check-unified.js: NO store.init() — the roster comes
  // from the LS seed; init() would sync the server's empty roster over it
  // and the operator login would fail to resolve the name.
  async function loginAs(user, pw, level) {
    await ev(`(function(){ admin.lock(); window.__loginRan=false; requireAdmin('ورود تستی', function(){ window.__loginRan=true; }, '${level || 'op'}'); return 'ok'; })()`);
    await sleep(500);
    await ev(`(function(){ var u=document.getElementById('adminUser'); if(!u) return 'nodlg'; u.value=${J(user)}; document.getElementById('adminPw').value=${J(pw)}; document.getElementById('adminOk').click(); return 'ok'; })()`);
    await sleep(800);
    return await evj(`(function(){ return JSON.stringify({level: admin.level, roleId: admin.roleId||'', username: admin.username||'', ran: !!window.__loginRan, logLen: loginLog.length}); })()`);
  }
  async function dump(tag) {
    const d = await evj(`(function(){
      var raw = null; try { raw = localStorage.getItem(KEY_LG); } catch (e) {}
      var read = null; try { read = kbCacheRead(raw); } catch (e) { read = 'ERR:' + e; }
      return JSON.stringify({
        memLen: loginLog.length,
        memNames: loginLog.map(function(x){ return x.username + '/' + (x.name||''); }).slice(0, 4),
        lsVer: raw ? (raw.indexOf('\\"v\\":2') >= 0 ? 'v2' : (raw.indexOf('\\"v\\":1') >= 0 ? 'v1' : 'other')) : 'missing',
        readNull: read === null,
        readLen: (read && JSON.parse(read).length) || 0,
        mirror: kbCache.mirror ? kbCache.mirror.size : -1,
        mirrorHasLG: false
      });
    })()`);
    // mirrorHasLG needs the exact envelope string as key: check inside page
    const has = await ev(`(function(){ try { var raw = localStorage.getItem(KEY_LG); return String(kbCache.mirror.has(raw)); } catch (e) { return 'ERR'; } })()`);
    d.mirrorHasLG = (has === 'true');
    console.log('DUMP[' + tag + '] ' + JSON.stringify(d));
  }
  console.log('SUP ' + JSON.stringify(await loginAs('supervisor', '1234', 'sup')));
  await dump('after-sup-login');
  await sleep(1200);
  await dump('after-sup-settle');
  await ev(`(function(){ admin.lock(); return 'ok'; })()`); await sleep(300);
  console.log('BAD ' + JSON.stringify(await loginAs('supervisor', 'wrong-pw', 'sup')));
  console.log('OP ' + JSON.stringify(await loginAs('وحید اصفهانی', '1234', 'op')));
  const calls = await ev(`(function(){ return JSON.stringify(window.__logCalls); })()`);
  console.log('LOGCALLS ' + calls);
  const writes = await ev(`(function(){ return JSON.stringify(window.__lgWrites.map(function(w){ return {at: w.at, ver: w.ver, n: w.n}; })); })()`);
  console.log('LGWRITES ' + writes);
  const rls = await ev(`(function(){ return JSON.stringify(window.__reloads); })()`);
  console.log('RELOADS ' + rls);
  await dump('after-op-login');
  await sleep(1200);
  await dump('after-op-settle');
  app.quit();
});
