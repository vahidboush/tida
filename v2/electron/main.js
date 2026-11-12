const { app, BrowserWindow, dialog, ipcMain, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const crypto = require('crypto');

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 800,
    title: 'پایگاه دانش راهبر سیستم شهرداری اراک',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile('index.html');
  win.setMenu(null);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

ipcMain.handle('kb:saveJson', async (event, defName, text) => {
  const r = await dialog.showSaveDialog({ defaultPath: defName, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, text, 'utf-8');
  return true;
});

ipcMain.handle('kb:openJson', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  return fs.readFileSync(r.filePaths[0], 'utf-8');
});

/*DAILY-BACKUP-v1: daily backup into an AES-256 password-protected zip.
  The backup password is separate from the supervisor password. It is stored
  in <userData>/backup-pw.bin, so the renderer never holds it and it never
  appears in logs. Two storage modes (v field in the file):
  - v1: OS keystore (safeStorage = DPAPI on Windows) — used whenever available.
  - v2 fallback (only when no OS keystore is available, e.g. Linux without a
    keyring): AES-256-GCM with a random local key in <userData>/backup-key.bin
    (0600). v2 protects against casual reading, not against full access to the
    user profile; the active mode is shown in Settings so it is never silent.
  The zip is built by the bundled 7za.exe (official 7-Zip 21.07, win/x64 from
  7zip-bin) with: 7za a -tzip -mem=AES256 -p<pw> <zip> <files>
  NOTE: -mhe (header encryption) is a 7z-format feature and is NOT supported
  for zip archives (p7zip fails with E_INVALIDARG); file names inside the zip
  stay visible, file CONTENTS are AES-256 encrypted (standard WinZip AES,
  openable by 7-Zip/WinRAR on Windows without this app). */
const BACKUP_DIRNAME = 'پشتیبان';
const BACKUP_KEEP = 30;
const BACKUP_PW_FILE = 'backup-pw.bin';
const BACKUP_KEY_FILE = 'backup-key.bin';
function backupDir() {
  const d = path.join(app.getPath('userData'), BACKUP_DIRNAME);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function backupPwPath() { return path.join(app.getPath('userData'), BACKUP_PW_FILE); }
function backupKeyPath() { return path.join(app.getPath('userData'), BACKUP_KEY_FILE); }
function storeBackupPw(pw) {
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(backupPwPath(), JSON.stringify({ v: 1, data: safeStorage.encryptString(pw).toString('base64') }), { mode: 0o600 });
    return { ok: true, mode: 'os' };
  }
  let key;
  if (fs.existsSync(backupKeyPath())) key = fs.readFileSync(backupKeyPath());
  else { key = crypto.randomBytes(32); fs.writeFileSync(backupKeyPath(), key, { mode: 0o600 }); }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(pw, 'utf8'), c.final()]);
  fs.writeFileSync(backupPwPath(), JSON.stringify({ v: 2, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') }), { mode: 0o600 });
  return { ok: true, mode: 'local' };
}
function loadBackupPw() {
  try {
    if (!fs.existsSync(backupPwPath())) return null;
    const rec = JSON.parse(fs.readFileSync(backupPwPath(), 'utf8'));
    if (rec.v === 1) {
      if (!safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(Buffer.from(rec.data, 'base64')) || null;
    }
    if (rec.v === 2) {
      const key = fs.readFileSync(backupKeyPath());
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
      d.setAuthTag(Buffer.from(rec.tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(rec.data, 'base64')), d.final()]).toString('utf8') || null;
    }
    return null;
  } catch (e) { return null; }
}
function backupPwMode() {
  try {
    if (!fs.existsSync(backupPwPath())) return 'none';
    const rec = JSON.parse(fs.readFileSync(backupPwPath(), 'utf8'));
    return rec.v === 1 ? 'os' : rec.v === 2 ? 'local' : 'none';
  } catch (e) { return 'none'; }
}
function sevenZipBin() {
  if (process.platform === 'win32') return path.join(__dirname, '7za.exe');
  if (process.env.KB_7Z_BIN) return process.env.KB_7Z_BIN;
  return '7za';
}
function listBackupZips() {
  const dir = backupDir();
  return fs.readdirSync(dir)
    .filter(n => n.toLowerCase().endsWith('.zip'))
    .map(n => { const p = path.join(dir, n); const st = fs.statSync(p); return { name: n, path: p, mtime: st.mtimeMs, size: st.size }; })
    .sort((a, b) => b.mtime - a.mtime);
}
ipcMain.handle('kb:hasBackupPw', () => !!loadBackupPw());
ipcMain.handle('kb:backupPwMode', () => backupPwMode());
ipcMain.handle('kb:setBackupPw', (event, pw) => {
  if (typeof pw !== 'string' || pw.length < 4) return { ok: false, error: 'short' };
  try { return storeBackupPw(pw); }
  catch (e) { return { ok: false, error: 'write' }; }
});
ipcMain.handle('kb:backupDir', () => backupDir());
ipcMain.handle('kb:openBackupDir', async () => { await shell.openPath(backupDir()); return true; });
ipcMain.handle('kb:listBackups', () => listBackupZips().map(({ name, mtime, size }) => ({ name, mtime, size })));
ipcMain.handle('kb:makeBackup', async (event, payload) => {
  try {
    const zipName = payload && payload.zipName;
    const files = payload && payload.files;
    if (typeof zipName !== 'string' || !zipName.endsWith('.zip') || zipName.includes('/') || zipName.includes('\\') || !Array.isArray(files) || !files.length)
      return { ok: false, error: 'bad-input' };
    if (!fs.existsSync(backupPwPath())) return { ok: false, error: 'no-password' };
    const pw = loadBackupPw();
    if (!pw) return { ok: false, error: 'bad-password-store' };
    const dir = backupDir();
    const zipPath = path.join(dir, zipName);
    const tmp = path.join(dir, '.tmp-' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });
    try {
      const names = [];
      for (const f of files) {
        if (typeof f.name !== 'string' || !f.name || f.name.includes('/') || f.name.includes('\\') || !(f.data instanceof ArrayBuffer)) continue;
        fs.writeFileSync(path.join(tmp, f.name), Buffer.from(f.data));
        names.push(f.name);
      }
      if (!names.length) return { ok: false, error: 'bad-input' };
      if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
      await new Promise((resolve, reject) => {
        execFile(sevenZipBin(), ['a', '-tzip', '-mem=AES256', '-p' + pw, zipPath, ...names], { cwd: tmp, windowsHide: true }, (err) => {
          if (err) reject(new Error('zip-failed'));
          else resolve();
        });
      });
      const st = fs.statSync(zipPath);
      let pruned = 0;
      const all = listBackupZips();
      for (const z of all.slice(BACKUP_KEEP)) { try { fs.unlinkSync(z.path); pruned++; } catch (e) {} }
      return { ok: true, zipName, size: st.size, pruned };
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    }
  } catch (e) {
    return { ok: false, error: 'failed' };
  }
});
