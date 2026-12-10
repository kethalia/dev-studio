const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { cloneTarget } = require('../packages/core/repos.cjs');
const { discover, status, sync } = require('../packages/macos/git.cjs');

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

test('keeps GitLab namespace segments and rejects unsafe destinations', () => {
  for (const input of ['git@gitlab.com:org/group/subgroup/repo.git', 'https://gitlab.com/org/group/subgroup/repo.git',
    'ssh://git@gitlab.example.com:2222/org/group/subgroup/repo.git']) {
    assert.equal(cloneTarget(input).directory, path.join('org', 'group', 'subgroup', 'repo'));
  }
  for (const input of ['git@gitlab.com:org/../repo.git', 'https://gitlab.com/org/%2F/repo.git',
    'https://token@gitlab.com/org/repo.git', 'ext::gitlab.com org/repo', 'https://gitlab.com/org/repo.git?token=abc']) {
    assert.throws(() => cloneTarget(input));
  }
});

test('discovers clones, fetches without moving HEAD, and only pulls clean fast-forwards', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const bare = path.join(temp, 'remote.git');
  const source = path.join(temp, 'source');
  const projects = path.join(temp, 'Projects');
  const local = path.join(projects, 'team', 'repository');
  await fs.mkdir(source);
  await fs.mkdir(path.dirname(local), { recursive: true });
  git(temp, 'init', '--bare', '--initial-branch=main', bare);
  git(source, 'init', '--initial-branch=main');
  const commit = (directory, message) => {
    git(directory, 'add', '.');
    git(directory, '-c', 'user.name=Dev Studio Test', '-c', 'user.email=test@example.com', 'commit', '-m', message);
    return git(directory, 'rev-parse', 'HEAD');
  };
  await fs.writeFile(path.join(source, 'source.txt'), 'first');
  const initial = commit(source, 'Initial');
  git(source, 'push', bare, 'main');
  git(projects, 'clone', bare, local);
  assert.deepEqual((await discover(projects)).repos.map(repo => repo.directory), [local]);
  assert.equal((await status(local)).upstream, 'origin/main');

  await fs.writeFile(path.join(source, 'source.txt'), 'second');
  const second = commit(source, 'Second');
  git(source, 'push', bare, 'main');
  assert.equal((await sync(local, 'fetch')).repo.behind, 1);
  assert.equal(git(local, 'rev-parse', 'HEAD'), initial);

  await fs.writeFile(path.join(local, 'scratch.txt'), 'untracked');
  assert.equal((await sync(local, 'pull')).state, 'skipped');
  assert.equal(git(local, 'rev-parse', 'HEAD'), initial);
  await fs.unlink(path.join(local, 'scratch.txt'));
  assert.equal((await sync(local, 'pull')).state, 'done');
  assert.equal(git(local, 'rev-parse', 'HEAD'), second);

  await fs.writeFile(path.join(local, 'scratch.txt'), 'local commit');
  const localOnly = commit(local, 'Local');
  await fs.writeFile(path.join(source, 'source.txt'), 'third');
  commit(source, 'Third');
  git(source, 'push', bare, 'main');
  assert.equal((await sync(local, 'pull')).message, 'Branch has diverged');
  assert.equal(git(local, 'rev-parse', 'HEAD'), localOnly);
});
