const { app, BrowserWindow, ipcMain, dialog, Notification, Tray, Menu, nativeImage, nativeTheme } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const git = require('../../packages/macos/git.cjs');
const { inventory } = require('../../packages/macos/tools.cjs');
const { loadProjectFolders } = require('./projects/folders.cjs');
const { loadAppearance } = require('./appearance/store.cjs');

const { registerSoftware } = require('./software-main.cjs');
const { registerLocalFeatures } = require('./local-features.cjs');

const initialFolder = path.join(app.getPath('home'), 'Projects');
let projectFolders;
let window;
const software = registerSoftware(status => {
  if (window && !window.isDestroyed()) window.webContents.send('software:changed', status);
});
const startLocalFeatures = registerLocalFeatures(status => {
  if (window && !window.isDestroyed()) window.webContents.send('updates:changed', status);
}, software.mutate);
let tray;
let preferences;
let appearance;
let queue = Promise.resolve();
let polling = false;
let timer;
let localTimer;
let scan = { repos: [], failures: [] };
let subscriptions = new Set();
const lastCheck = new Map();
const checkErrors = new Set();
const notified = new Map();

function serialize(action) {
  const task = queue.then(action);
  queue = task.catch(() => {});
  return task;
}

function snapshot() {
  return {
    ...projectFolders.read(), failures: scan.failures,
    repos: scan.repos.map(repo => ({
      ...repo,
      name: path.relative(repo.folder, repo.directory) || path.basename(repo.directory),
      subscribed: subscriptions.has(repo.directory),
      lastCheck: lastCheck.get(repo.directory) ?? null, checkFailed: checkErrors.has(repo.directory)
    }))
  };
}

function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('repositories:changed', snapshot());
}

async function refresh() {
  scan = await git.discover(projectFolders.read().folders, { allowMissing: initialFolder });
  publish();
  return snapshot();
}

async function operate(directory, operation) {
  try {
    const result = await git.sync(directory, operation);
    if (result.state === 'done' || result.repo.remote) {
      lastCheck.set(directory, new Date().toISOString());
      checkErrors.delete(directory);
    }
    return { directory, state: result.state, message: result.message, repo: result.repo };
  } catch {
    checkErrors.add(directory);
    return { directory, state: 'error', message: 'Git operation failed. Check the remote, credentials, or Git status in Terminal.' };
  }
}

async function poll() {
  if (polling || subscriptions.size === 0) return;
  polling = true;
  try {
    await serialize(async () => {
      for (const repo of scan.repos.filter(item => subscriptions.has(item.directory))) {
        const { repo: updated } = await operate(repo.directory, 'fetch');
        if (!updated?.behind) {
          if (updated) notified.delete(repo.directory);
          continue;
        }
        const key = updated.upstream + ':' + updated.upstreamCommit;
        if (key !== notified.get(repo.directory) && Notification.isSupported()) {
          new Notification({
            title: path.basename(repo.directory) + ' has incoming commits',
            body: updated.behind + ' on ' + updated.upstream
          }).show();
          notified.set(repo.directory, key);
        }
      }
      await refresh();
    });
  } finally {
    polling = false;
  }
}

function createWindow() {
  if (window) {
    window.show();
    return;
  }
  window = new BrowserWindow({
    width: 1130, height: 760, minWidth: 750, minHeight: 540,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#211a29' : '#f8f6fb',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('closed', () => { window = null; });
  void window.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('repositories:scan', () => serialize(refresh));
ipcMain.handle('repositories:addFolder', async event => {
  const owner = BrowserWindow.fromWebContents(event.sender);
  const choice = await dialog.showOpenDialog(owner, {
    title: 'Add a project folder',
    buttonLabel: 'Add Folder',
    properties: ['openDirectory', 'createDirectory']
  });
  if (choice.canceled) return;
  return serialize(async () => {
    await projectFolders.add(choice.filePaths[0]);
    return refresh();
  });
});
ipcMain.handle('repositories:removeFolder', (_event, folder) => serialize(async () => {
  await projectFolders.remove(folder);
  return refresh();
}));
ipcMain.handle('repositories:setDefaultFolder', (_event, folder) => serialize(async () => {
  await projectFolders.setDefault(folder);
  publish();
  return snapshot();
}));
ipcMain.handle('repositories:clone', (_event, input, folder) => serialize(async () => {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('Invalid clone URL.');
  if (!projectFolders.read().folders.includes(folder)) throw new Error('Choose a folder from your project folders.');
  if (folder !== initialFolder && !(await fs.stat(folder).catch(() => null))?.isDirectory()) {
    throw new Error('That project folder is unavailable. Reconnect it or choose another folder.');
  }
  try {
    await git.clone(folder, input);
  } catch (error) {
    if (error.cmd) throw new Error('Clone failed. Check the URL and Git credentials.');
    if (error.code === 'EEXIST') throw new Error('That clone destination already exists.');
    throw error;
  }
  return refresh();
}));
ipcMain.handle('repositories:operate', (_event, operation, directories) => serialize(async () => {
  if (!['fetch', 'pull'].includes(operation) || !Array.isArray(directories)) throw new Error('Invalid Git operation.');
  const known = new Set(scan.repos.map(repo => repo.directory));
  const results = [];
  for (const directory of new Set(directories)) {
    if (known.has(directory)) results.push(await operate(directory, operation));
  }
  await refresh();
  return results.map(({ directory, state, message }) => ({ directory, state, message }));
}));
ipcMain.handle('repositories:subscribe', (_event, directory, enabled) => serialize(async () => {
  if (!scan.repos.some(repo => repo.directory === directory) || typeof enabled !== 'boolean') {
    throw new Error('Unknown repository.');
  }
  const next = new Set(subscriptions);
  if (enabled) next.add(directory);
  else next.delete(directory);
  await fs.writeFile(preferences + '.tmp', JSON.stringify([...next]), { mode: 0o600 });
  await fs.rename(preferences + '.tmp', preferences);
  subscriptions = next;
  if (!enabled) notified.delete(directory);
  publish();
}));
ipcMain.handle('tools:inventory', () => inventory());
ipcMain.handle('appearance:read', () => appearance.read());
ipcMain.handle('appearance:write', async (_event, patch) => {
  const saved = await appearance.write(patch);
  nativeTheme.themeSource = saved.theme;
  return saved;
});

app.whenReady().then(async () => {
  preferences = path.join(app.getPath('userData'), 'subscriptions.json');
  await fs.mkdir(path.dirname(preferences), { recursive: true });
  projectFolders = await loadProjectFolders(path.join(app.getPath('userData'), 'project-folders.json'), initialFolder);
  appearance = await loadAppearance(path.join(app.getPath('userData'), 'appearance.json'));
  nativeTheme.themeSource = appearance.read().theme;
  const saved = await fs.readFile(preferences, 'utf8').then(JSON.parse).catch(() => []);
  if (Array.isArray(saved)) subscriptions = new Set(saved.filter(value => typeof value === 'string'));
  await startLocalFeatures();
  await software.start();
  createWindow();
  if (process.platform === 'darwin') {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'icons', 'trayTemplate.png'));
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip('Dev Studio');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Dev Studio', click: createWindow },
      { label: 'Check subscribed repos', click: () => void poll().catch(console.error) },
      { role: 'quit' }
    ]));
  }
  await serialize(refresh);
  void poll().catch(console.error);
  timer = setInterval(() => void poll().catch(console.error), 180_000);
  let localRefreshPending = false;
  localTimer = setInterval(() => {
    if (!window || localRefreshPending) return;
    localRefreshPending = true;
    void serialize(async () => {
      for (const [index, repo] of scan.repos.entries()) {
        scan.repos[index] = await git.status(repo.directory).then(status => ({ ...repo, ...status })).catch(() => repo);
      }
      publish();
    }).catch(console.error).finally(() => { localRefreshPending = false; });
  }, 15_000);
}).catch(error => {
  console.error(error);
  app.quit();
});
app.on('activate', createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { clearInterval(timer); clearInterval(localTimer); });
