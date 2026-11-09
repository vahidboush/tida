const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kb', {
  isElectron: true,
  saveJson: (name, text) => ipcRenderer.invoke('kb:saveJson', name, text),
  openJson: () => ipcRenderer.invoke('kb:openJson')
});
