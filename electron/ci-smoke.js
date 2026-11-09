// CI smoke test: loads the built single-file app in Electron and checks
// the seeded data (33 entries, 28 lessons) and the users view exist,
// with zero console errors.
// Usage (from electron/): npx electron ci-smoke.js --no-sandbox [path-to-built-html]
//   - default html: ./index.html (CI copies the built file there first)
//   - exit code 0 = PASS, 1 = FAIL. Always calls app.exit (a driver
//     without it hangs the runner).
const { app, BrowserWindow } = require('electron');
const path = require('path');

const htmlArg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const htmlPath = htmlArg ? path.resolve(htmlArg) : path.join(__dirname, 'index.html');

async function main() {
  await app.whenReady();
  const errors = [];
  const win = new BrowserWindow({
    width: 1120,
    height: 800,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.on('console-message', (_event, level, message) => {
    if (level === 'error') errors.push(message);
  });
  await win.loadFile(htmlPath);
  await new Promise((r) => setTimeout(r, 2000));
  const res = await win.webContents.executeJavaScript(`(() => ({
    entries: (typeof store !== 'undefined' && store.loadEntries) ? store.loadEntries().length : -1,
    lessons: (typeof store !== 'undefined' && store.loadLessons) ? store.loadLessons().length : -1,
    usersView: !!document.getElementById('view-users'),
    homeView: !!document.getElementById('view-home'),
    title: document.title,
  }))()`);
  console.log('SMOKE', JSON.stringify(res), 'consoleErrors:', JSON.stringify(errors));
  const ok = res.entries === 33 && res.lessons === 28 && res.usersView && res.homeView && errors.length === 0;
  console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL');
  app.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error('SMOKE ERROR', e);
  app.exit(1);
});
