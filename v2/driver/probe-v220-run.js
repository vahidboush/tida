async function run() {
  authReqTimes = [Date.now() - 15000, Date.now() - 15000];
  await ev(`(function(){ window.confirm = () => true; window.alert = () => {}; window.print = function(){}; try { store.setTheme('dark'); } catch(e){} return 'ok'; })()`);
  await sleep(400);
  await ev(`(function(){ store.setServerUrl(${J(SRV)}); return store.init(); })()`);
  await sleep(1500);
  const sup = await loginAs('supervisor', '1234', 'sup');
  log('PROBE sup login: ' + JSON.stringify(sup));
  const supTok = sup.token || '';
  await ev(`(async function(){ await pushRoster(); return 'ok'; })()`);
  await sleep(1500);
  await ev(`(async function(){ try { await admin.syncWithServer(); } catch(e){} return 'ok'; })()`);
  await sleep(1000);
  await openRosterSettings();
  await ev(`(function(){ document.getElementById('adminPilotRebuildBtn').click(); return 'ok'; })()`);
  await sleep(800);
  await ev(`(function(){ document.getElementById('v218PilotConfirm').click(); return 'ok'; })()`);
  const rebuilt = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('roster پایلوت بازسازی شد') >= 0;
  }, 15000, 'rebuild toast');
  log('PROBE rebuild toast: ' + rebuilt);
  await sleep(1000);
  // Deny servers.manage for sw-1 (driver V220-21).
  await ev(`(function(){ pickRosterEntry('sw-1'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="sw-1"]'); var cb = row ? row.querySelector('.roster-perm[value="servers.manage"]') : null; if (cb) cb.checked = false; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const denyOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'deny save toast');
  log('PROBE sw-1 deny save toast: ' + denyOk);
  await sleep(800);
  const afterDeny = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-1'); return JSON.stringify({ local: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null }); })()`);
  log('PROBE local sw-1 after deny save: ' + JSON.stringify(afterDeny));
  // Grant projects.create to sw-2 (driver V220-23).
  await ev(`(function(){ pickRosterEntry('sw-2'); return 'ok'; })()`);
  await sleep(700);
  await ev(`(function(){ var row = document.querySelector('[data-roster-row="sw-2"]'); var cb = row ? row.querySelector('.roster-perm[value="projects.create"]') : null; if (cb) cb.checked = true; var b = row ? row.querySelector('[data-roster-save]') : null; if (b) b.click(); return 'ok'; })()`);
  const grantOk = await waitFor(async () => {
    const tx = await ev(`(function(){ return (document.getElementById('toast')||{textContent:''}).textContent; })()`);
    return tx.indexOf('ذخیره شد') >= 0;
  }, 15000, 'grant save toast');
  log('PROBE sw-2 grant save toast: ' + grantOk);
  await sleep(800);
  const afterGrant = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ local: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null }); })()`);
  log('PROBE local sw-2 after grant save: ' + JSON.stringify(afterGrant));
  const srv = await serverRoster(supTok);
  log('PROBE server sw-2 after grant: ' + JSON.stringify(srv.find(r => r.username === 'sw-2')));
  await closeSettings();
  // sw-1 login (driver V220-25/26).
  const sw1 = await loginAs('sw-1', '1234', 'op');
  log('PROBE sw-1 login: ' + JSON.stringify(sw1));
  const st1 = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-1'); var e2 = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ permGrant: admin.permGrant, permDeny: admin.permDeny, canSrv: canManageServers(), sw1entry: e ? { permGrant: e.permGrant, permDeny: e.permDeny } : null, sw2entry: e2 ? { permGrant: e2.permGrant, permDeny: e2.permDeny } : null }); })()`);
  log('PROBE sw-1 session state: ' + JSON.stringify(st1));
  // sw-2 login (driver V220-32/33).
  const sw2 = await loginAs('sw-2', '1234', 'op');
  log('PROBE sw-2 login: ' + JSON.stringify(sw2));
  const st2 = await evj(`(function(){ var e = (admin.roster || []).find(r => r.id === 'sw-2'); return JSON.stringify({ permGrant: admin.permGrant, permDeny: admin.permDeny, canCreate: canCreateProject(), entry: e ? { permGrant: e.permGrant, permDeny: e.permDeny, name: e.name, id: e.id } : null, rosterN: (admin.roster || []).length }); })()`);
  log('PROBE sw-2 session state: ' + JSON.stringify(st2));
  log('PROBE done');
  app.quit();
}
app.whenReady().then(async () => {
  win = new BrowserWindow({ width: W, height: H, show: false });
  win.webContents.on('console-message', (e, level, msg) => { if (level >= 2) { fs.appendFileSync(LOG, 'CONSOLE-ERR: ' + msg + '\n'); } });
  await win.loadURL(HTML);
  await sleep(1500);
  try { await run(); } catch (e) { log('PROBE ERROR ' + (e && e.stack || e)); }
  setTimeout(() => app.quit(), 1000);
});
setTimeout(() => { try { app.quit(); } catch (e) {} }, 900000);
