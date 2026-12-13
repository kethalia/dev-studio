const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { applySettings, readSettings } = require('../packages/core/zsh-settings.cjs');
const zsh = require('../packages/macos/zsh-config.cjs');
const { argumentsFor } = require('../packages/macos/nvm.cjs');
const { compareVersions, nodeVersions } = require('../packages/core/versions.cjs');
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

test('restore reuses existing zsh backups and snapshots the current file before replacing it', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-history-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'terminal.zsh');
  const file = path.join(dir, '.zshrc');
  await fs.writeFile(target, 'HISTSIZE=1000\r\n', { mode: 0o640 });
  await fs.chmod(target, 0o640);
  await fs.symlink(target, file);
  const initial = await zsh.read(file);
  const saved = await zsh.save(file, initial.revision, 'HISTSIZE=5000\n');
  const [{ id }] = await zsh.snapshots(saved.target);
  assert.equal(await zsh.readSnapshot(file, saved.revision, id), initial.contents);
  assert.equal(await fs.readFile(target, 'utf8'), saved.contents);
  assert.equal((await zsh.snapshots(saved.target)).length, 1);
  await assert.rejects(zsh.readSnapshot(file, saved.revision, '../terminal.zsh'), /Choose a saved configuration/);
  // An external editor switches the file to LF before the restore.
  await fs.writeFile(target, 'HISTSIZE=6000\n');
  await assert.rejects(zsh.readSnapshot(file, saved.revision, id), /changed on disk/);
  await assert.rejects(zsh.restore(file, saved.revision, id), /changed on disk/);
  const current = await zsh.read(file);
  await assert.rejects(zsh.restore(file, current.revision, '../terminal.zsh'), /Choose a saved configuration/);
  const restored = await zsh.restore(file, current.revision, id);
  assert.equal(restored.contents, initial.contents);
  assert.equal(await fs.readlink(file), target);
  assert.equal((await fs.stat(target)).mode & 0o777, 0o640);
  assert.equal((await fs.stat(restored.backup)).mode & 0o777, 0o600);
  assert.equal(await fs.readFile(restored.backup, 'utf8'), current.contents);
  assert.equal((await zsh.snapshots(restored.target)).length, 2);
});

test('shell commands share one startup and load nvm without sourcing the rest of the config again', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-environment-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const runtime = require.resolve('../packages/macos/zsh.cjs');
  await fs.mkdir(path.join(dir, 'nvm test'));
  await fs.writeFile(path.join(dir, 'nvm test', 'nvm.sh'), 'nvm() { print -r -- "$1"; }\n');
  await fs.writeFile(path.join(dir, '.zshrc'), [
    'print -r -- startup >> "$ZDOTDIR/starts"',
    'print -r -- banner',
    "export STUDIO_TEST_VALUE=$'spaces and=a\\nsecond line'",
    'NVM_DIR="$ZDOTDIR/nvm test"',
    'source "$NVM_DIR/nvm.sh"'
  ].join('\n'));
  const check = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs/promises');
    const shell = require(process.argv[1]);
    (async () => {
      const results = await Promise.all([
        shell.run('print -r -- "$STUDIO_TEST_VALUE"'),
        shell.run('print -r -- "$1"', ['arg with spaces']),
        shell.runWithNvm('nvm "$1"', ['version'])
      ]);
      assert.deepEqual(results, ['spaces and=a\\nsecond line\\n', 'arg with spaces\\n', 'version\\n']);
      assert.equal(await fs.readFile(process.env.ZDOTDIR + '/starts', 'utf8'), 'startup\\n');
      shell.refreshEnvironment();
      await shell.run('true');
      assert.equal(await fs.readFile(process.env.ZDOTDIR + '/starts', 'utf8'), 'startup\\nstartup\\n');
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  await promisify(execFile)(process.execPath, ['-e', check, runtime], {
    env: { ...process.env, HOME: dir, ZDOTDIR: dir }, timeout: 15_000
  });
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

test('the plugin picker can edit multiline lists while preserving custom names and surrounding lines', () => {
  const file = 'plugins=(\n  git\n  custom-plugin\n) # keep\nHISTSIZE=1000\n';
  assert.equal(readSettings(file).plugins, 'git custom-plugin');
  assert.equal(applySettings(file, { plugins: 'git custom-plugin docker' }),
    'plugins=(\n  git\n  custom-plugin\n  docker\n) # keep\nHISTSIZE=1000\n');
  assert.equal(readSettings('plugins=(\n  "$custom"\n)\n').plugins, null);
});

test('the Node catalog orders stable ARM64 releases and compares installed versions with status prefixes', () => {
  const files = ['osx-arm64-tar'];
  assert.deepEqual(nodeVersions([
    { version: 'v22.9.0', files, lts: 'Jod' },
    { version: 'v22.10.0', files, lts: false },
    { version: 'v24.0.0-rc.1', files },
    { version: 'v14.0.0', files: ['osx-x64-pkg'] }
  ]), [{ version: 'v22.10.0', lts: null }, { version: 'v22.9.0', lts: 'Jod' }]);
  assert.ok(compareVersions('3.13.10', 'Python 3.13.9') > 0);
});

test('GitHub release asset redirects are supported without accepting an insecure redirect', async () => {
  const initial = 'https://github.com/kethalia/dev-studio/releases/latest/download/release.json';
  const tagged = 'https://github.com/kethalia/dev-studio/releases/download/v0.8.1/release.json';
  const asset = 'https://release-assets.githubusercontent.com/releases/release.json';
  const downloadUrl = 'https://github.com/kethalia/dev-studio/releases/download/v0.8.1/Dev-Studio-arm64.zip';
  const visited = [];
  const result = await checkRelease(initial, '0.8.0', async (url, options) => {
    visited.push(url);
    assert.equal(options.redirect, 'manual');
    if (url === initial) return Response.redirect(tagged, 302);
    if (url === tagged) return Response.redirect(asset, 302);
    return Response.json({ version: '0.8.1', downloadUrl });
  });
  assert.deepEqual(visited, [initial, tagged, asset]);
  assert.equal(result.available, true);
  await assert.rejects(checkRelease(initial, '0.8.0', async () => Response.redirect('http://example.org/release.json', 302)), /HTTPS/);
});
