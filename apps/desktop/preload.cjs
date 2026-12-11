const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, callback) {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => { ipcRenderer.removeListener(channel, listener); };
}

contextBridge.exposeInMainWorld('studio', {
  scan: () => ipcRenderer.invoke('repositories:scan'),
  projectCatalog: provider => ipcRenderer.invoke('repositories:catalog', provider),
  projectStorage: () => ipcRenderer.invoke('repositories:storage'),
  cloneRemote: (provider, id, folder) => ipcRenderer.invoke('repositories:cloneRemote', provider, id, folder),
  clone: (url, folder) => ipcRenderer.invoke('repositories:clone', url, folder),
  projectFolders: {
    add: () => ipcRenderer.invoke('repositories:addFolder'),
    remove: folder => ipcRenderer.invoke('repositories:removeFolder', folder),
    setDefault: folder => ipcRenderer.invoke('repositories:setDefaultFolder', folder),
    setLocalRefreshMinutes: minutes => ipcRenderer.invoke('repositories:setLocalRefreshMinutes', minutes)
  },
  operate: (operation, directories) => ipcRenderer.invoke('repositories:operate', operation, directories),
  subscribe: (directory, enabled) => ipcRenderer.invoke('repositories:subscribe', directory, enabled),
  nvm: {
    inspect: () => ipcRenderer.invoke('nvm:inspect'),
    change: (action, name, value) => ipcRenderer.invoke('nvm:change', action, name, value)
  },
  shell: {
    read: () => ipcRenderer.invoke('shell:read'),
    preview: (contents, changes) => ipcRenderer.invoke('shell:preview', contents, changes),
    save: (file, revision, contents) => ipcRenderer.invoke('shell:save', file, revision, contents),
    restore: (file, revision, id) => ipcRenderer.invoke('shell:restore', file, revision, id)
  },
  updates: {
    read: () => ipcRenderer.invoke('updates:read'),
    configure: feed => ipcRenderer.invoke('updates:configure', feed),
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    onChange: callback => listen('updates:changed', callback)
  },
  software: {
    read: () => ipcRenderer.invoke('software:read'),
    check: () => ipcRenderer.invoke('software:check'),
    node: () => ipcRenderer.invoke('software:node'),
    versions: (id, type) => ipcRenderer.invoke('software:versions', id, type),
    remove: (id, location, version) => ipcRenderer.invoke('software:remove', id, location, version),
    change: (id, version) => ipcRenderer.invoke('software:change', id, version),
    open: url => ipcRenderer.invoke('software:open', url),
    onChange: callback => listen('software:changed', callback)
  },
  appearance: {
    read: () => ipcRenderer.invoke('appearance:read'),
    write: patch => ipcRenderer.invoke('appearance:write', patch)
  },
  inventory: () => ipcRenderer.invoke('tools:inventory'),
  onChange: callback => listen('repositories:changed', callback)
});
