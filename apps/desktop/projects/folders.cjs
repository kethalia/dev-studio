const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

function validRefreshInterval(minutes) {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 60;
}

async function loadProjectFolders(file, initialFolder) {
  function normalize(value) {
    const folders = [...new Set(value.folders.filter(folder => typeof folder === 'string' &&
      path.isAbsolute(folder) && !folder.includes('\0')).map(folder => path.resolve(folder)))];
    return {
      folders,
      defaultFolder: folders.includes(value.defaultFolder) ? value.defaultFolder : folders[0] ?? null,
      localRefreshMinutes: validRefreshInterval(value.localRefreshMinutes) ? value.localRefreshMinutes : 1
    };
  }

  let saved;
  try {
    saved = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  let settings = normalize({ ...saved, folders: Array.isArray(saved?.folders) ? saved.folders : [initialFolder] });

  return {
    read: () => ({ ...settings, folders: [...settings.folders] }),
    async add(folder) {
      const resolved = await fs.realpath(folder);
      if (!(await fs.stat(resolved)).isDirectory()) throw new Error('Choose a folder to add.');
      for (const existing of settings.folders) {
        const location = await fs.realpath(existing).catch(() => existing);
        if (existing === resolved || location === resolved) throw new Error('That folder is already on your list.');
      }
      await save({ ...settings, folders: [...settings.folders, resolved] });
    },
    async remove(folder) {
      requireFolder(folder);
      await save({ ...settings, folders: settings.folders.filter(existing => existing !== folder) });
    },
    async setDefault(folder) {
      requireFolder(folder);
      await save({ ...settings, defaultFolder: folder });
    },
    async setLocalRefreshMinutes(minutes) {
      if (!validRefreshInterval(minutes)) throw new Error('Enter a whole number from 1 to 60 minutes.');
      await save({ ...settings, localRefreshMinutes: minutes });
    }
  };

  function requireFolder(folder) {
    if (!settings.folders.includes(folder)) throw new Error('That project folder is no longer on your list.');
  }

  async function save(next) {
    const updated = normalize(next);
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporary, JSON.stringify(updated) + '\n', { flag: 'wx', mode: 0o600 });
      await fs.rename(temporary, file);
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
    settings = updated;
  }
}

module.exports = { loadProjectFolders };
