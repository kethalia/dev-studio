const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { applySettings, readSettings } = require('../packages/core/zsh-settings.cjs');
const zsh = require('../packages/macos/zsh-config.cjs');
const { argumentsFor } = require('../packages/macos/nvm.cjs');
const { checkRelease, releaseStatus } = require('../packages/core/releases.cjs');

test('previews simple settings while keeping custom zsh code and comments', () => {
  const original = 'ZSH_THEME="robbyrussell"  # prompt\nplugins=(git npm)\nHISTSIZE=1000\n' +
    'SAVEHIST=$HISTSIZE\nsource "$ZSH/oh-my-zsh.sh"\nalias g=git\n';
  assert.deepEqual(readSettings(original), {
    theme: 'robbyrussell', plugins: 'git npm', historySize: '1000', saveHistory: null
  });
  assert.equal(applySettings(original, { theme: 'agnoster', plugins: 'git docker', historySize: '5000' }),
    original.replace('robbyrussell', 'agnoster').replace('git npm', 'git docker').replace('1000', '5000'));
  assert.throws(() => applySettings(original, { plugins: 'git; other' }), /Invalid/);
  assert.throws(() => applySettings(original, { saveHistory: '1000' }), /custom/);
  assert.equal(readSettings(original + 'plugins=(docker)\n').plugins, null);
});

test('zsh save validates, preserves symlinks and modes, creates backups, and checks for external edits', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-zsh-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'tracked.zsh');
  const file = path.join(dir, '.zshrc');
  await fs.writeFile(target, 'plugins=(git)\n', { mode: 0o640 });
  await fs.chmod(target, 0o640);
  await fs.symlink(target, file);
  const initial = await zsh.read(file);
  await assert.rejects(zsh.save(file, initial.revision, 'plugins=(git\n'));
  assert.equal(await fs.readFile(target, 'utf8'), initial.contents);
  assert.equal((await fs.readdir(dir)).length, 2);

  const changed = await zsh.save(file, initial.revision, 'plugins=(git npm)\n');
  assert.equal(await fs.readFile(changed.backup, 'utf8'), initial.contents);
  assert.equal((await fs.stat(changed.backup)).mode & 0o777, 0o600);
  assert.equal((await fs.stat(target)).mode & 0o777, 0o640);
  assert.equal(await fs.readlink(file), target);
  await assert.rejects(zsh.save(file, initial.revision, 'plugins=(git)\n'), /changed on disk/);

  await fs.unlink(file);
  const missing = await zsh.read(file);
  assert.equal(missing.exists, false);
  assert.equal((await zsh.save(file, missing.revision, 'HISTSIZE=1000\n')).contents, 'HISTSIZE=1000\n');
});

test('nvm actions accept supported positional arguments and reject flags or shell fragments', () => {
  assert.deepEqual(argumentsFor('install', 'lts/*'), ['lts/*']);
  assert.deepEqual(argumentsFor('setAlias', 'default', 'v22.14.0'), ['default', 'v22.14.0']);
  assert.throws(() => argumentsFor('uninstall', '22'), /valid alias/);
  assert.throws(() => argumentsFor('install', '--help'), /valid alias/);
  assert.throws(() => argumentsFor('setAlias', 'default', '$(echo)'), /valid alias/);
  assert.throws(() => argumentsFor('constructor', 'default'), /valid alias/);
});

test('release checks compare numeric versions and reject unsafe downloads and malformed feeds', async () => {
  const update = { version: 'v0.10.0', downloadUrl: 'https://updates.example.org/Dev-Studio.zip' };
  const expected = { available: true, version: '0.10.0', downloadUrl: update.downloadUrl };
  assert.deepEqual(releaseStatus('0.9.9', update), expected);
  assert.equal(releaseStatus('0.11.0', update).available, false);
  assert.equal(releaseStatus('0.10.0', update).available, false);
  assert.throws(() => releaseStatus('0.9.9', { ...update, downloadUrl: 'file:///tmp/test' }), /HTTPS/);
  const feed = 'https://updates.example.org/feed.json';
  assert.deepEqual(await checkRelease(feed, '0.9.9', async url => {
    assert.equal(url, feed);
    return Response.json(update);
  }), expected);
  await assert.rejects(checkRelease(feed, '0.9.9', async () => new Response('{')), /JSON/);
  await assert.rejects(checkRelease(feed, '0.9.9', async () => new Response('x'.repeat(65 * 1024))), /64 KB/);
});
