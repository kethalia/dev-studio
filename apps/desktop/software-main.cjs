const { app, ipcMain, Notification, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const software = require('../../packages/macos/software.cjs');
const { httpsUrl } = require('../../packages/core/releases.cjs');

function registerSoftware(publish) {
  let snapshot = { items: [], checkedAt: null };
  let running;
  let changing = false;
  let seen = new Map();
  const noticePath = path.join(app.getPath('userData'), 'software-notices.json');

  async function check(refresh = false) {
    if (changing) throw new Error('Wait for the version change to finish.');
    if (running) return running;
    running = (async () => {
      const items = await software.inspect({ check: true, refresh });
      snapshot = { items, checkedAt: new Date().toISOString() };
      publish(snapshot);
      const updates = items.filter(item => item.updateState === 'available' && seen.get(item.id) !== item.latest);
      if (updates.length && Notification.isSupported()) {
        const labels = updates.map(item => item.name);
        new Notification({
          title: labels.length === 1 ? labels[0] + ' has an update' : labels.length + ' tools and apps have updates',
          body: labels.length === 1 ? 'Version ' + updates[0].latest + ' is available.' : labels.join(', ')
        }).show();
        for (const item of updates) seen.set(item.id, item.latest);
        await fs.writeFile(noticePath, JSON.stringify([...seen]), { mode: 0o600 }).catch(console.error);
      }
      return snapshot;
    })();
    try {
      return await running;
    } finally {
      running = undefined;
    }
  }

  async function mutate(action) {
    if (changing) throw new Error('Another version change is running.');
    changing = true;
    try {
      await running?.catch(() => {});
      return await action();
    } finally {
      changing = false;
      void check().catch(console.error);
    }
  }

  ipcMain.handle('software:read', async () => snapshot.items.length ? snapshot : { ...snapshot, items: await software.inspect() });
  ipcMain.handle('software:check', () => check(true));
  ipcMain.handle('software:node', () => software.nodeCatalog());
  ipcMain.handle('software:versions', (_event, id, type) => software.choices(id, type));
  ipcMain.handle('software:change', async (_event, id, version) => {
    const changed = await mutate(() => software.change(id, version));
    return { ...await check(), change: changed };
  });
  ipcMain.handle('software:remove', async (_event, id, location, version) => {
    await mutate(() => software.remove(id, location, version, file => shell.trashItem(file)));
    return check();
  });
  ipcMain.handle('software:open', (_event, url) => shell.openExternal(httpsUrl(url)));

  async function start() {
    const saved = await fs.readFile(noticePath, 'utf8').then(JSON.parse).catch(() => []);
    if (Array.isArray(saved)) seen = new Map(saved.filter(entry => Array.isArray(entry) && entry.length === 2));
    const refresh = () => { if (!changing) void check().catch(console.error); };
    const first = setTimeout(refresh, 5_000);
    const interval = setInterval(refresh, 6 * 60 * 60 * 1000);
    app.once('before-quit', () => { clearTimeout(first); clearInterval(interval); });
  }
  return { start, mutate, changing: () => changing };
}

module.exports = { registerSoftware };
