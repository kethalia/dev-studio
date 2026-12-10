const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  scan: () => ipcRenderer.invoke('repositories:scan'),
  clone: url => ipcRenderer.invoke('repositories:clone', url),
  operate: (operation, directories) => ipcRenderer.invoke('repositories:operate', operation, directories),
  subscribe: (directory, enabled) => ipcRenderer.invoke('repositories:subscribe', directory, enabled),
  inventory: () => ipcRenderer.invoke('tools:inventory'),
  onChange: callback => ipcRenderer.on('repositories:changed', (_event, snapshot) => callback(snapshot))
});
