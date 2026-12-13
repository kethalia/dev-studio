const { app, ipcMain, Notification, autoUpdater, systemPreferences } = require('electron');
const { createUpdates } = require('./updates.cjs');
const path = require('node:path');
const nvm = require('../../packages/macos/nvm.cjs');
const zsh = require('../../packages/macos/zsh-config.cjs');
const { refreshEnvironment } = require('../../packages/macos/zsh.cjs');
const { applySettings, readSettings } = require('../../packages/core/zsh-settings.cjs');
const { installation } = require('../../packages/macos/self-update.cjs');

async function shellSnapshot(file) {
  return { ...file, settings: readSettings(file.contents), snapshots: await zsh.snapshots(file.target) };
}

function registerLocalFeatures(publishUpdate, mutateSoftware, busy) {
  let shellQueue = Promise.resolve();
  let shellPending = 0;
  function shellMutation(action) {
    shellPending++;
    const next = shellQueue.then(action).finally(() => { shellPending--; });
    shellQueue = next.catch(() => {});
    return next;
  }

  ipcMain.handle('nvm:inspect', () => nvm.inspect());
  ipcMain.handle('nvm:change', (_event, action, name, value) =>
    mutateSoftware(() => nvm.change(action, name, value)));

  ipcMain.handle('shell:read', () => shellMutation(async () => shellSnapshot(await zsh.read(await zsh.effectiveFile()))));
  ipcMain.handle('shell:preview', (_event, contents, changes) => {
    if (typeof contents !== 'string' || contents.length > 512 * 1024 || !changes || typeof changes !== 'object') {
      throw new Error('Invalid shell configuration.');
    }
    const proposed = applySettings(contents, changes);
    return { contents: proposed, settings: readSettings(proposed) };
  });
  ipcMain.handle('shell:save', (_event, file, revision, contents) => shellMutation(async () => {
    if (file !== await zsh.effectiveFile()) throw new Error('The effective .zshrc path changed. Reload before saving.');
    const saved = await zsh.save(file, revision, contents);
    if (saved.revision !== revision) refreshEnvironment();
    return shellSnapshot(saved);
  }));

  ipcMain.handle('shell:readSnapshot', (_event, file, revision, id) => shellMutation(async () => {
    if (file !== await zsh.effectiveFile()) throw new Error('The effective .zshrc path changed. Reload before comparing.');
    return zsh.readSnapshot(file, revision, id);
  }));
  ipcMain.handle('shell:restore', (_event, file, revision, id) => shellMutation(async () => {
    if (file !== await zsh.effectiveFile()) throw new Error('The effective .zshrc path changed. Reload before restoring.');
    const restored = await zsh.restore(file, revision, id);
    if (restored.revision !== revision) refreshEnvironment();
    return shellSnapshot(restored);
  }));

  return async () => {
    const updates = createUpdates({
      installed: app.getVersion(), preference: path.join(app.getPath('userData'), 'release-feed.json'),
      install: await installation(app), updater: autoUpdater, publish: publishUpdate,
      busy: () => shellPending > 0 || busy(),
      managed: () => process.platform === 'darwin' && systemPreferences.getUserDefault('DisableSelfUpdates', 'boolean'),
      notify(version) {
        if (Notification.isSupported()) {
          new Notification({ title: 'Dev Studio update available', body: 'Version ' + version + ' is ready in Updates.' }).show();
        }
      }
    });
    ipcMain.handle('updates:read', updates.read);
    ipcMain.handle('updates:check', () => updates.refresh());
    ipcMain.handle('updates:configure', (_event, value) => updates.refresh(value));
    ipcMain.handle('updates:download', updates.download);
    ipcMain.handle('updates:restart', updates.restart);
    await updates.start();
    const timer = setInterval(() => {
      if (updates.read().feed) void updates.refresh();
    }, 6 * 60 * 60 * 1000);
    app.once('before-quit', () => clearInterval(timer));
  };
}

module.exports = { registerLocalFeatures };
