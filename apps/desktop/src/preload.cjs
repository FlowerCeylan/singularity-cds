const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vinylDesktop', {
  isDesktop: true,
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke('vinyl:pick-folder'),
});
