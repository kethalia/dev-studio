const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { defaults, normalizeAppearance, patchAppearance } = require('../../../packages/core/appearance.cjs');

async function loadAppearance(file) {
  let preferences;
  try {
    preferences = normalizeAppearance(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    preferences = { ...defaults };
  }

  let writes = Promise.resolve();
  return {
    read: () => ({ ...preferences }),
    write: patch => {
      const pending = writes.then(async () => {
        const updated = patchAppearance(preferences, patch);
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
          await fs.writeFile(temporary, JSON.stringify(updated) + '\n', { flag: 'wx', mode: 0o600 });
          await fs.rename(temporary, file);
        } finally {
          await fs.unlink(temporary).catch(() => {});
        }
        preferences = updated;
        return { ...updated };
      });
      writes = pending.catch(() => {});
      return pending;
    }
  };
}

module.exports = { loadAppearance };
