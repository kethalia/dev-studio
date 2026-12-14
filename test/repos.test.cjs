const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { loadProjectFolders } = require('../apps/desktop/projects/folders.cjs');
const { cloneTarget, githubProjectName, normalizeGitHubName, projectRemoteKey } = require('../packages/core/repos.cjs');
const { readProject } = require('../packages/macos/gitlab-projects.cjs');
const { measureStorage } = require('../packages/macos/project-storage.cjs');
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
  assert.deepEqual((await discover([projects])).repos.map(repo => repo.directory), [local]);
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

test('saves project folders, the clone default, and local refresh timing across restarts', async t => {
  const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-folders-')));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'project-folders.json');
  const initial = path.join(temp, 'Projects');
  const work = path.join(temp, 'Work');
  const shortcut = path.join(temp, 'Shortcut');
  await fs.mkdir(work);
  await fs.symlink(work, shortcut);

  assert.equal((await loadProjectFolders(file, initial)).read().localRefreshMinutes, 1);
  await fs.writeFile(file, JSON.stringify({ folders: [initial], defaultFolder: initial }));
  const preferences = await loadProjectFolders(file, initial);
  assert.deepEqual(preferences.read(), { folders: [initial], defaultFolder: initial, githubOrganizations: [], gitlabGroups: [], localRefreshMinutes: 1 });
  for (const invalid of [0, 61, 1.5, '5']) {
    await assert.rejects(preferences.setLocalRefreshMinutes(invalid), /whole number/);
  }
  await preferences.setLocalRefreshMinutes(5);
  await preferences.add(shortcut);
  await assert.rejects(preferences.add(work), /already on your list/);
  await assert.rejects(preferences.setDefault(temp), /no longer on your list/);
  await preferences.setDefault(work);
  const reopened = await loadProjectFolders(file, initial);
  assert.deepEqual(reopened.read(), { folders: [initial, work], defaultFolder: work, githubOrganizations: [], gitlabGroups: [], localRefreshMinutes: 5 });
  await reopened.remove(work);
  assert.deepEqual(reopened.read(), { folders: [initial], defaultFolder: initial, githubOrganizations: [], gitlabGroups: [], localRefreshMinutes: 5 });
  assert.equal((await fs.stat(work)).isDirectory(), true);
  await reopened.remove(initial);
  assert.deepEqual((await loadProjectFolders(file, initial)).read(), { folders: [], defaultFolder: null, githubOrganizations: [], gitlabGroups: [], localRefreshMinutes: 5 });
});

test('scans multiple folders once per repository and reports unavailable folders', async t => {
  const temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-discovery-')));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const personal = path.join(temp, 'Personal');
  const namespace = path.join(personal, 'team');
  const personalRepo = path.join(namespace, 'project');
  const work = path.join(temp, 'Work');
  const workRepo = path.join(work, 'team', 'project');
  const missing = path.join(temp, 'Unavailable');
  const initial = path.join(temp, 'Projects');
  await fs.mkdir(personalRepo, { recursive: true });
  await fs.mkdir(workRepo, { recursive: true });
  for (const repo of [personalRepo, workRepo]) git(repo, 'init', '--initial-branch=main');

  const result = await discover([personal, namespace, work, missing, initial], { allowMissing: initial });
  assert.deepEqual(result.repos.map(({ directory, folder }) => [directory, folder]), [
    [personalRepo, personal], [workRepo, work]
  ]);
  assert.deepEqual(result.failures, [missing]);
  const hidden = path.join(work, 'team', '.github');
  await fs.mkdir(hidden);
  git(hidden, 'init', '--initial-branch=main');
  git(hidden, 'remote', 'add', 'origin', 'git@github.com:Team/.github.git');
  git(hidden, 'remote', 'add', 'upstream', 'https://github.com/Other/.github.git');
  const workProjects = await discover([work]);
  assert.equal(workProjects.repos.find(repo => repo.directory === hidden).githubId, 'team/.github');
  const rootRepo = await discover([workRepo]);
  assert.equal(rootRepo.repos[0].folder, workRepo);
});

test('matches GitHub URLs and catalog names for the same checkout', () => {
  for (const address of ['https://GitHub.com/Team/Example.git', 'git@github.com:team/example',
    'ssh://git@ssh.github.com:443/Team/Example.git']) {
    assert.equal(githubProjectName(address), 'team/example');
  }
  assert.equal(githubProjectName('https://gitlab.com/team/example.git'), null);
  assert.equal(githubProjectName('git@github.com:team/../example'), null);
  assert.equal(githubProjectName('https://github.com/team/example.git.git'), 'team/example.git');
  assert.equal(normalizeGitHubName('Team/Example.git'), 'team/example.git');
  assert.equal(cloneTarget('https://github.com/team/.github.git').directory, path.join('team', '.github'));
});

test('measures working-tree and Git files, and counts nested checkout disk usage once', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'dev-studio-storage-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const outer = path.join(temp, 'outer');
  const inner = path.join(outer, 'inner');
  const missing = path.join(temp, 'missing');
  await fs.mkdir(path.join(inner, '.git'), { recursive: true });
  await fs.writeFile(path.join(outer, 'working.txt'), Buffer.alloc(20 * 1024, 1));
  await fs.writeFile(path.join(inner, '.git', 'data.txt'), Buffer.alloc(24 * 1024, 2));
  const usage = await measureStorage([inner, outer, missing], missing, missing);
  const [nested, parent, absent] = usage.projects;
  assert.ok(nested.bytes >= 24 * 1024);
  assert.ok(parent.bytes >= 44 * 1024);
  assert.equal(absent.bytes, null);
  assert.equal(usage.bytes, parent.bytes);
  assert.equal(usage.unknown, 1);
  assert.ok(usage.volume.capacity >= usage.volume.available && usage.volume.capacity > 0);
});

test('uses GitLab repository bytes, preserves subgroups, and matches both clone transports', () => {
  const project = {
    path_with_namespace: 'group/subgroup/project',
    ssh_url_to_repo: 'ssh://git@git-ssh.example.org:2222/group/subgroup/project.git',
    http_url_to_repo: 'https://git.example.org/group/subgroup/project.git',
    statistics: { repository_size: 34000, storage_size: 90000 }
  };
  const entry = readProject(project, 'git.example.org', 'ssh');
  assert.equal(entry.url, project.ssh_url_to_repo);
  assert.equal(entry.bytes, 34000);
  assert.equal(entry.id, 'git.example.org/group/subgroup/project');
  assert.ok(entry.remotes.includes(projectRemoteKey('git@git-ssh.example.org:group/subgroup/project.git')));
  assert.ok(entry.remotes.includes(projectRemoteKey(project.http_url_to_repo)));
  const unknown = readProject({ ...project, statistics: undefined }, 'git.example.org');
  assert.equal(unknown.url, project.http_url_to_repo);
  assert.equal(unknown.bytes, null);
  assert.equal(readProject({ ...project, path_with_namespace: 'wrong/path' }, 'git.example.org'), null);
});
