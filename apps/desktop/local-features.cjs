const { app, ipcMain, Notification, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const nvm = require('../../packages/macos/nvm.cjs');
const zsh = require('../../packages/macos/zsh-config.cjs');
const { refreshEnvironment } = require('../../packages/macos/zsh.cjs');
const { applySettings, readSettings } = require('../../packages/core/zsh-settings.cjs');
const { checkRelease, httpsUrl } = require('../../packages/core/releases.cjs');

async function shellSnapshot(file) {
  return { ...file, settings: readSettings(file.contents), snapshots: await zsh.snapshots(file.target) };
}

function registerLocalFeatures(publishUpdate, mutateSoftware) {
  let shellQueue = Promise.resolve();
  let release = { feed: '', installed: app.getVersion(), state: 'disabled' };
  let releaseQueue = Promise.resolve();
  const preference = path.join(app.getPath('userData'), 'release-feed.json');
  let lastNotification;

  function shellMutation(action) {
    const next = shellQueue.then(action);
    shellQueue = next.catch(() => {});
    return next;
  }

  function publish(state) {
    release = { feed: release.feed, installed: release.installed, ...state };
    publishUpdate(release);
    return release;
  }

  async function check() {
    if (!release.feed) return publish({ state: 'disabled' });
    try {
      const current = await checkRelease(release.feed, release.installed);
      const next = publish({ ...current, state: current.available ? 'available' : 'current', checkedAt: new Date().toISOString() });
      if (current.available && current.version !== lastNotification && Notification.isSupported()) {
        new Notification({ title: 'Dev Studio update available', body: 'Version ' + current.version + ' is ready to download.' }).show();
        lastNotification = current.version;
      }
      return next;
    } catch (error) {
      return publish({ state: 'error', message: error.message });
    }
  }

  function update(action) {
    const next = releaseQueue.then(action);
    releaseQueue = next.catch(() => {});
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

  ipcMain.handle('shell:restore', (_event, file, revision, id) => shellMutation(async () => {
    if (file !== await zsh.effectiveFile()) throw new Error('The effective .zshrc path changed. Reload before restoring.');
    const restored = await zsh.restore(file, revision, id);
    if (restored.revision !== revision) refreshEnvironment();
    return shellSnapshot(restored);
  }));

  ipcMain.handle('updates:read', () => release);
  ipcMain.handle('updates:check', () => update(check));
  ipcMain.handle('updates:configure', (_event, value) => update(async () => {
    const feed = value === '' ? '' : httpsUrl(value);
    await fs.writeFile(preference + '.tmp', JSON.stringify(feed), { mode: 0o600 });
    await fs.rename(preference + '.tmp', preference);
    release = { feed, installed: release.installed, state: feed ? 'checking' : 'disabled' };
    return check();
  }));
  ipcMain.handle('updates:download', () => {
    if (release.state !== 'available') throw new Error('No update is available.');
    return shell.openExternal(httpsUrl(release.downloadUrl));
  });

  return async () => {
    const feed = await fs.readFile(preference, 'utf8').then(JSON.parse).then(httpsUrl).catch(() => '');
    if (feed) {
      release.feed = feed;
      void update(check);
    }
    const timer = setInterval(() => { if (release.feed) void update(check); }, 6 * 60 * 60 * 1000);
    app.once('before-quit', () => clearInterval(timer));
  };
}

module.exports = { registerLocalFeatures };
