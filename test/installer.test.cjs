const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { replaceBundle } = require('../packages/macos/desktop-apps.cjs');
const { switchFormula } = require('../packages/macos/homebrew-versions.cjs');
const { applyFiles } = require('../packages/macos/standalone-tools.cjs');

async function workspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-installer-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('replacing a desktop app keeps the previous bundle and restores it when replacement fails', async t => {
  const root = await workspace(t);
  const old = path.join(root, 'App.app');
  const next = path.join(root, 'Incoming.app');
  const backup = path.join(root, 'Previous.app');
  await fs.mkdir(old);
  await fs.writeFile(path.join(old, 'version'), '1.0');
  await assert.rejects(replaceBundle(next, old, backup), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(old, 'version'), 'utf8'), '1.0');
  await fs.mkdir(next);
  await fs.writeFile(path.join(next, 'version'), '2.0');
  assert.equal(await replaceBundle(next, old, backup), backup);
  assert.equal(await fs.readFile(path.join(old, 'version'), 'utf8'), '2.0');
  assert.equal(await fs.readFile(path.join(backup, 'version'), 'utf8'), '1.0');
});

test('standalone updates restore existing files if the changed tool fails verification', async t => {
  const directory = await workspace(t);
  await fs.writeFile(path.join(directory, 'nvm.sh'), 'previous');
  const changes = [['nvm.sh', file => fs.writeFile(file, 'updated')],
    ['nvm-exec', file => fs.writeFile(file, 'new file')]];
  await assert.rejects(applyFiles(directory, changes, async () => { throw new Error('Failed to run'); }), /Failed to run/);
  assert.deepEqual(await fs.readdir(directory), ['nvm.sh']);
  assert.equal(await fs.readFile(path.join(directory, 'nvm.sh'), 'utf8'), 'previous');
  const result = await applyFiles(directory, changes, async () => {});
  assert.equal(await fs.readFile(path.join(directory, 'nvm.sh'), 'utf8'), 'updated');
  assert.equal(await fs.readFile(path.join(result.backup, 'nvm.sh.old'), 'utf8'), 'previous');
});

test('Homebrew installs an extracted historical formula and relinks the old one if verification fails', async t => {
  const root = await workspace(t);
  const previous = 'git';
  const older = 'dev-studio/local-versions/git@2.49.1';
  const calls = [];
  let active = previous;
  let installed = false;
  async function brew(...args) {
    calls.push(args);
    const target = args.at(-1);
    if (args[0] === 'info') {
      return JSON.stringify({ formulae: [target === older ?
        { versions: { stable: '2.49.1' }, installed: installed ? [{ version: '2.49.1' }] : [] } :
        { versions: { stable: '2.52.0' }, installed: [{ version: '2.52.0' }], linked_keg: '2.52.0' }] });
    }
    if (args[0] === 'tap') return 'homebrew/core\ndev-studio/local-versions\n';
    if (args[0] === '--repository') return root;
    if (args[0] === 'install') installed = true;
    if (args[0] === 'unlink') active = null;
    if (args[0] === 'link') active = target;
    return '';
  }
  await assert.rejects(switchFormula({
    base: 'git', current: 'git', version: '2.49.1', activeVersion: 'git version 2.52.0',
    verify: async wanted => {
      assert.equal(wanted, '2.49.1');
      assert.equal(active, older);
      throw new Error('Blocked by another PATH entry');
    }
  }, brew), /Blocked by another PATH entry/);
  assert.equal(active, previous);
  assert.ok(calls.some(args => args[0] === 'extract' && args[1] === '--version=2.49.1'));
  assert.ok(calls.findIndex(args => args[0] === 'install') < calls.findIndex(args => args[0] === 'unlink'));
});
