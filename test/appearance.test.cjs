const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { loadAppearance } = require('../apps/desktop/appearance/store.cjs');

async function preferencesFile(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-appearance-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return path.join(directory, 'appearance.json');
}

test('theme and color palette remain independent across saves and reopening', async t => {
  const filename = await preferencesFile(t);
  const store = await loadAppearance(filename);
  assert.deepEqual(store.read(), { theme: 'system', palette: 'plum' });

  await Promise.all([store.write({ palette: 'pine' }), store.write({ theme: 'dark' })]);
  assert.deepEqual((await loadAppearance(filename)).read(), { theme: 'dark', palette: 'pine' });

  await store.write({ theme: 'light' });
  assert.deepEqual(store.read(), { theme: 'light', palette: 'pine' });
  await store.write({ palette: 'deep-teal' });
  assert.deepEqual(store.read(), { theme: 'light', palette: 'deep-teal' });
  await store.write({ theme: 'system' });
  assert.deepEqual((await loadAppearance(filename)).read(), { theme: 'system', palette: 'deep-teal' });
});

test('older or damaged appearance preferences preserve any valid choice and reject invalid changes', async t => {
  const filename = await preferencesFile(t);
  await fs.writeFile(filename, '{"palette":"ember","theme":"unknown"}');
  const store = await loadAppearance(filename);
  assert.deepEqual(store.read(), { theme: 'system', palette: 'ember' });
  await assert.rejects(store.write({ theme: 'plum' }), /supported theme/);
  await assert.rejects(store.write({ palette: 'dark' }), /supported theme/);
  assert.equal(await fs.readFile(filename, 'utf8'), '{"palette":"ember","theme":"unknown"}');

  await fs.writeFile(filename, 'truncated');
  assert.deepEqual((await loadAppearance(filename)).read(), { theme: 'system', palette: 'plum' });
});
