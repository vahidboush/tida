// Probe (one-off, v2.11 item 2): count users at runtime and find duplicate
// national IDs created by migrateSeedCustodians. Fresh profile, no server.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const OUT = '/home/hatch/workspace/kb-app/v2/driver';
const PROFILE = OUT + '/profile-v211-probe';
const HTML = 'file:///home/hatch/workspace/kb-app/v2/work/built-v2.html';
fs.rmSync(PROFILE, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('no-sandbox');
app.setPath('userData', PROFILE);
let win;
const ev = code => win.webContents.executeJavaScript(code);
async function run() {
  await app.whenReady();
  win = new BrowserWindow({ width: 1280, height: 800, show: false });
  await win.loadURL(HTML);
  await sleep(6000);
  const out = await ev(`(function(){
    try {
      const norm = s => String(s||'').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
      const groups = {};
      (users || []).forEach(u => {
        const nid = norm(u.nationalId || '').replace(/[^0-9]/g, '');
        if (!nid) return;
        (groups[nid] = groups[nid] || []).push({ id: u.id, name: (u.firstName||'') + ' ' + (u.lastName||''), checked: (u.accesses||[]).filter(a => a.checked).length, post: u.post || '', note: (u.note||'').slice(0, 40) });
      });
      const dups = {};
      Object.keys(groups).forEach(k => { if (groups[k].length > 1) dups[k] = groups[k]; });
      return JSON.stringify({ users: (users||[]).length, base: (typeof USERS_BASE !== 'undefined' ? USERS_BASE.length : -1), dups: dups, migrated: (users||[]).filter(u => (u.note||'').indexOf('تحویل‌های سید') >= 0).length });
    } catch (e) { return JSON.stringify({ error: String(e) }); }
  })()`);
  console.log('PROBE ' + out);
  app.quit();
}
run();
