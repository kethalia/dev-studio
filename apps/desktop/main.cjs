const { app, clipboard, BrowserWindow, ipcMain, dialog, Notification, Tray, Menu, nativeImage, nativeTheme } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const git = require('../../packages/macos/git.cjs');
const { connectGitLab } = require('../../packages/macos/gitlab-projects.cjs');
const { connectGitHub } = require('../../packages/macos/github-projects.cjs');
const { measureStorage } = require('../../packages/macos/project-storage.cjs');
const { inventory } = require('../../packages/macos/tools.cjs');
const { createCatalog } = require('./projects/catalog.cjs');
const { loadProjectFolders } = require('./projects/folders.cjs');
const { loadAppearance } = require('./appearance/store.cjs');

const { library } = require('../../packages/knowledge/library.cjs');
const { providers } = require('../../packages/knowledge/providers.cjs');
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
}, software.mutate, () => projectPending > 0 || software.changing() || knowledge.busy());
let tray;
let preferences;
let appearance;
let queue = Promise.resolve();
let projectPending = 0;
let polling = false;
let timer;
let localTimer;
let scan = { repos: [], failures: [] };
const knowledge = library(path.join(app.getPath('userData'), 'knowledge'), () => scan.repos);
ipcMain.handle('knowledge:list', knowledge.list);
ipcMain.handle('knowledge:providers', providers);
ipcMain.handle('knowledge:execute', (_event, action, directory, options) => knowledge.execute(action, directory, options));
ipcMain.handle('knowledge:copy', (_event, directory, id) => clipboard.writeText(knowledge.pending(directory, id)));
ipcMain.handle('knowledge:cancel', knowledge.cancel);
app.on('before-quit', knowledge.cancel);
let subscriptions = new Set();
const lastCheck = new Map();
const checkErrors = new Set();
const notified = new Map();
const catalogs = new Map([
  ['github', { ...createCatalog(connectGitHub), label: 'GitHub', helper: 'gh' }],
  ['gitlab', { ...createCatalog(connectGitLab), label: 'GitLab', helper: 'glab' }]
]);
let storageRequest;

function serialize(action) {
  projectPending++;
  const task = queue.then(action).finally(() => { projectPending--; });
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

async function pollRemote() {
  if (polling || subscriptions.size === 0) return;
  polling = true;
  try {
    await serialize(async () => {
      for (const [index, repo] of scan.repos.entries()) {
        if (!subscriptions.has(repo.directory)) continue;
        const { repo: updated } = await operate(repo.directory, 'fetch');
        if (updated) scan.repos[index] = { ...repo, ...updated };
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
      publish();
    });
  } finally {
    polling = false;
  }
}

function canPollLocally() {
  return window && !window.isDestroyed() && window.isVisible() && !window.isMinimized();
}

let localRefreshPending = false;
function pollLocal() {
  if (!canPollLocally() || localRefreshPending) return;
  localRefreshPending = true;
  void serialize(async () => {
    let checked = false;
    for (const [index, repo] of scan.repos.entries()) {
      if (!canPollLocally()) break;
      checked = true;
      const updated = await git.status(repo.directory).catch(() => null);
      if (updated) scan.repos[index] = { ...repo, ...updated };
    }
    if (checked) publish();
  }).catch(console.error).finally(() => { localRefreshPending = false; });
}

function pauseLocalPolling() {
  clearInterval(localTimer);
  localTimer = undefined;
}

function resumeLocalPolling(checkNow = true) {
  if (localTimer || !canPollLocally()) return;
  localTimer = setInterval(pollLocal, projectFolders.read().localRefreshMinutes * 60_000);
  if (checkNow) pollLocal();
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
  window.on('hide', pauseLocalPolling);
  window.on('minimize', pauseLocalPolling);
  for (const event of ['show', 'restore', 'focus']) {
    window.on(event, () => resumeLocalPolling());
  }
  window.on('closed', () => {
    pauseLocalPolling();
    window = null;
  });
  void window.loadFile(path.join(__dirname, 'index.html'));
}

function catalogGroups(provider) {
  const settings = projectFolders.read();
  return provider === 'gitlab' ? settings.gitlabGroups : settings.githubOrganizations;
}

ipcMain.handle('repositories:catalog', (_event, provider, options) => {
  const catalog = catalogs.get(provider);
  if (!catalog) throw new Error('Choose a Git provider.');
  return catalog.load(options, catalogGroups(provider));
});
ipcMain.handle('repositories:gitlabSize', async (_event, id, query) => {
  try {
    const found = await catalogs.get('gitlab').lookup(id, catalogGroups('gitlab'), query);
    return found ? await found.source.size(found.project) : null;
  } catch {
    // Statistics may be unavailable even when the project can be cloned.
    return null;
  }
});
function saveCatalogFilter(provider, save) {
  return serialize(async () => {
    await save();
    catalogs.get(provider).clear();
    publish();
  });
}

ipcMain.handle('repositories:setGitHubOrganizations', (_event, organizations) =>
  saveCatalogFilter('github', () => projectFolders.setGitHubOrganizations(organizations)));
ipcMain.handle('repositories:setGitLabGroups', (_event, groups) =>
  saveCatalogFilter('gitlab', () => projectFolders.setGitLabGroups(groups)));
ipcMain.handle('repositories:storage', () => {
  const { defaultFolder } = projectFolders.read();
  const directories = scan.repos.map(repo => repo.directory);
  const key = JSON.stringify([defaultFolder, directories]);
  if (storageRequest?.key === key) return storageRequest.result;
  const previous = storageRequest;
  const result = Promise.resolve(previous?.result).catch(() => {}).then(() =>
    measureStorage(directories, defaultFolder, initialFolder)).finally(() => {
    if (storageRequest?.result === result) storageRequest = undefined;
  });
  storageRequest = { key, result };
  return result;
});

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
ipcMain.handle('repositories:setLocalRefreshMinutes', (_event, minutes) => serialize(async () => {
  await projectFolders.setLocalRefreshMinutes(minutes);
  pauseLocalPolling();
  resumeLocalPolling(false);
  publish();
}));
async function cloneProject(input, folder, options) {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('Invalid clone URL.');
  if (!projectFolders.read().folders.includes(folder)) throw new Error('Choose a folder from your project folders.');
  if (folder !== initialFolder && !(await fs.stat(folder).catch(() => null))?.isDirectory()) {
    throw new Error('That project folder is unavailable. Reconnect it or choose another folder.');
  }
  try {
    await git.clone(folder, input, options);
  } catch (error) {
    if (error.cmd) throw new Error('Clone failed. Check the URL and Git credentials.');
    if (error.code === 'EEXIST') throw new Error('That clone destination already exists.');
    throw error;
  }
  return refresh();
}
ipcMain.handle('repositories:clone', (_event, input, folder) => serialize(() => cloneProject(input, folder)));
ipcMain.handle('repositories:cloneRemote', (_event, provider, id, folder, query) => serialize(async () => {
  const catalog = catalogs.get(provider);
  if (!catalog) throw new Error('Choose a Git provider.');
  const { project } = await catalog.lookup(id, catalogGroups(provider), query) ?? {};
  if (!project) throw new Error('Refresh your ' + catalog.label + ' repositories and choose a project.');
  if (scan.repos.some(repo => provider === 'github' ? repo.githubId === id : project.remotes.includes(repo.remoteKey))) {
    throw new Error('This project already has a local checkout.');
  }
  const url = project.url ?? 'https://github.com/' + project.name + '.git';
  return cloneProject(url, folder, { credentialHelper: catalog.helper });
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
  if (app.isPackaged && process.argv.includes('--dev-studio-update-failed')) {
    void dialog.showMessageBox(window, {
      type: 'warning', message: 'Dev Studio couldn’t finish updating.',
      detail: 'Your previous version is running. Check the update source or contact your administrator.'
    });
  }
  if (process.platform === 'darwin') {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'icons', 'trayTemplate.png'));
    icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip('Dev Studio');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Dev Studio', click: createWindow },
      { label: 'Check subscribed repos', click: () => void pollRemote().catch(console.error) },
      { role: 'quit' }
    ]));
  }
  await serialize(refresh);
  void pollRemote().catch(console.error);
  timer = setInterval(() => void pollRemote().catch(console.error), 180_000);
  resumeLocalPolling(false);
}).catch(error => {
  console.error(error);
  app.quit();
});
app.on('activate', createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { clearInterval(timer); pauseLocalPolling(); });
