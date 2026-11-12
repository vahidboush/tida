const { app, BrowserWindow } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1020, height: 720,
    title: 'دفترچه تلفن سازمانی — شهرداری اراک',
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  win.loadFile('phonebook.html');
  win.setMenuBarVisibility(false);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
