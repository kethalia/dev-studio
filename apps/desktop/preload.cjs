const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  scan: () => ipcRenderer.invoke('repositories:scan'),
  clone: url => ipcRenderer.invoke('repositories:clone', url),
  operate: (operation, directories) => ipcRenderer.invoke('repositories:operate', operation, directories),
  subscribe: (directory, enabled) => ipcRenderer.invoke('repositories:subscribe', directory, enabled),
  nvm: {
    inspect: () => ipcRenderer.invoke('nvm:inspect'),
    change: (action, name, value) => ipcRenderer.invoke('nvm:change', action, name, value)
  },
  shell: {
    read: () => ipcRenderer.invoke('shell:read'),
    preview: (contents, changes) => ipcRenderer.invoke('shell:preview', contents, changes),
    save: (file, revision, contents) => ipcRenderer.invoke('shell:save', file, revision, contents)
  },
  updates: {
    read: () => ipcRenderer.invoke('updates:read'),
    configure: feed => ipcRenderer.invoke('updates:configure', feed),
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    onChange: callback => ipcRenderer.on('updates:changed', (_event, state) => callback(state))
  },
  software: {
    read: () => ipcRenderer.invoke('software:read'),
    check: () => ipcRenderer.invoke('software:check'),
    node: () => ipcRenderer.invoke('software:node'),
    versions: (id, type) => ipcRenderer.invoke('software:versions', id, type),
    change: (id, version) => ipcRenderer.invoke('software:change', id, version),
    open: url => ipcRenderer.invoke('software:open', url),
    onChange: callback => ipcRenderer.on('software:changed', (_event, state) => callback(state))
  },
  appearance: {
    read: () => ipcRenderer.invoke('appearance:read'),
    write: patch => ipcRenderer.invoke('appearance:write', patch)
  },
  inventory: () => ipcRenderer.invoke('tools:inventory'),
  onChange: callback => {
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('repositories:changed', listener);
    return () => { ipcRenderer.removeListener('repositories:changed', listener); };
  }
});
