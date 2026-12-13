const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { terminalEnvironment } = require('./zsh.cjs');
const { cloneTarget, githubProjectName, projectRemoteKey, pullBlocker } = require('../core/repos.cjs');

const exec = promisify(execFile);
const ignoredDirectories = new Set(['node_modules', 'vendor', 'dist', 'build']);

const git = async (directory, ...args) => {
  const shellPath = process.platform === 'darwin' ? (await terminalEnvironment()).env.PATH : process.env.PATH;
  const env = { ...process.env, PATH: shellPath || process.env.PATH, GIT_TERMINAL_PROMPT: '0' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];
  const { stdout } = await exec('git', ['-C', directory, ...args], { env, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
  return stdout.trimEnd();
};

async function status(directory) {
  const output = await git(directory, 'status', '--porcelain=v2', '--branch', '-z');
  const records = output.split('\0').filter(Boolean);
  const header = (name) => records.find(record => record.startsWith('# branch.' + name + ' '))
    ?.slice(10 + name.length);
  const branch = header('head');
  const upstream = header('upstream') || null;
  const counts = header('ab')?.match(/^\+(\d+) -(\d+)$/);
  let remote = null;
  if (upstream && branch !== '(detached)') {
    remote = await git(directory, 'config', '--get', 'branch.' + branch + '.remote').catch(() => null);
    if (remote === '.') remote = null;
  }
  const markers = await git(directory, 'rev-parse', '--git-path', 'MERGE_HEAD', '--git-path', 'CHERRY_PICK_HEAD',
    '--git-path', 'REVERT_HEAD', '--git-path', 'rebase-merge', '--git-path', 'rebase-apply', '--git-path', 'sequencer');
  const markersPresent = await Promise.all(markers.split('\n').map(marker =>
    fs.access(path.resolve(directory, marker)).then(() => true, () => false)));
  return {
    directory, branch, head: header('oid') === '(initial)' ? null : header('oid'), upstream, remote, dirty: records.some(record => !record.startsWith('# ')),
    inProgress: markersPresent.some(Boolean), ahead: Number(counts?.[1] ?? 0), behind: Number(counts?.[2] ?? 0),
    trackingAvailable: Boolean(counts),
    upstreamCommit: counts ? await git(directory, 'rev-parse', '--verify', '@{upstream}^{commit}') : null
  };
}

async function discover(folders, { allowMissing } = {}) {
  const repos = [];
  const failures = new Set();
  const visited = new Set();

  async function walk(directory, folder, physicalPath, recurse = true) {
    if (visited.has(physicalPath)) return;
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      failures.add(directory);
      return;
    }
    if (entries.some(entry => entry.name === '.git' && (entry.isFile() || entry.isDirectory()))) {
      visited.add(physicalPath);
      try {
        const repo = await status(directory);
        const output = await git(directory, 'remote', '-v').catch(() => '');
        const remotes = output.split('\n').map(line => line.match(/^([^\t]+)\t(.+) \(fetch\)$/)).filter(Boolean);
        const primary = remotes.find(([, name]) => name === 'origin') ??
          remotes.find(([, name]) => name === repo.remote) ?? (remotes.length === 1 ? remotes[0] : null);
        const githubId = primary ? githubProjectName(primary[2]) : null;
        repos.push({ ...repo, folder, githubId, remoteKey: primary ? projectRemoteKey(primary[2]) : null });
      } catch {
        failures.add(directory);
      }
      return;
    }
    if (!recurse) return;
    visited.add(physicalPath);
    for (const entry of entries) {
      if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
        await walk(path.join(directory, entry.name), folder, path.join(physicalPath, entry.name), !entry.name.startsWith('.'));
      }
    }
  }

  for (const folder of folders) {
    let physicalPath;
    try {
      physicalPath = await fs.realpath(folder);
    } catch (error) {
      if (folder !== allowMissing || error.code !== 'ENOENT') failures.add(folder);
      continue;
    }
    await walk(folder, folder, physicalPath);
  }
  return { repos: repos.sort((a, b) => a.directory.localeCompare(b.directory)), failures: [...failures] };
}

async function sync(directory, operation) {
  let repo = await status(directory);
  if (!repo.remote) return { state: 'skipped', message: 'No remote tracking branch', repo };
  await git(directory, 'fetch', '--', repo.remote);
  repo = await status(directory);
  if (operation === 'fetch') return { state: 'done', message: 'Fetched', repo };
  const blocker = pullBlocker(repo);
  if (blocker || !repo.trackingAvailable) {
    return { state: 'skipped', message: !repo.trackingAvailable ? 'Upstream unavailable' : blocker, repo };
  }
  await git(directory, 'merge', '--ff-only', '--no-autostash', '--', repo.upstreamCommit);
  return { state: 'done', message: 'Pulled', repo: await status(directory) };
}

async function clone(root, input, { credentialHelper } = {}) {
  const { remote, directory } = cloneTarget(input);
  await fs.mkdir(root, { recursive: true });
  const absoluteRoot = await fs.realpath(root);
  const parts = directory.split(path.sep);
  const project = parts.pop();
  let parent = absoluteRoot;
  for (const part of parts) {
    parent = path.join(parent, part);
    await fs.mkdir(parent).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (!(await fs.lstat(parent)).isDirectory()) throw new Error('The clone namespace contains a non-directory.');
  }
  const target = path.join(parent, project);
  // Reserve the destination so existing repositories are never reused.
  await fs.mkdir(target);
  try {
    const credentials = [];
    if (['gh', 'glab'].includes(credentialHelper) && remote.startsWith('https://')) {
      const host = new URL(remote).origin;
      const key = 'credential.' + host + '.helper';
      if (credentialHelper === 'glab') credentials.push('--config', key + '=');
      credentials.push('--config', key + '=!' + credentialHelper + ' auth git-credential');
    }
    await git(parent, '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', 'clone', ...credentials, '--', remote, target);
  } catch (error) {
    await fs.rmdir(target).catch(() => {});
    throw error;
  }
  return target;
}

module.exports = { clone, discover, git, status, sync };
