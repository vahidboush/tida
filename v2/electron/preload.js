const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kb', {
  isElectron: true,
  saveJson: (name, text) => ipcRenderer.invoke('kb:saveJson', name, text),
  openJson: () => ipcRenderer.invoke('kb:openJson'),
  hasBackupPw: () => ipcRenderer.invoke('kb:hasBackupPw'),
  backupPwMode: () => ipcRenderer.invoke('kb:backupPwMode'),
  setBackupPw: pw => ipcRenderer.invoke('kb:setBackupPw', pw),
  backupDir: () => ipcRenderer.invoke('kb:backupDir'),
  openBackupDir: () => ipcRenderer.invoke('kb:openBackupDir'),
  listBackups: () => ipcRenderer.invoke('kb:listBackups'),
  makeBackup: payload => ipcRenderer.invoke('kb:makeBackup', payload)
});
