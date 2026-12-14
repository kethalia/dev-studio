const { execFile } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { cloneTarget, projectRemoteKey } = require('../core/repos.cjs');
const { terminalEnvironment } = require('./zsh.cjs');

const exec = promisify(execFile);
const pageSize = 100;

function readProject(project, host, protocol) {
  const name = project?.path_with_namespace;
  if (typeof name !== 'string' || name.includes('%')) return null;
  const https = typeof project.http_url_to_repo === 'string' ? project.http_url_to_repo : '';
  const ssh = typeof project.ssh_url_to_repo === 'string' ? project.ssh_url_to_repo : '';
  const url = protocol === 'ssh' ? ssh : https;
  if (protocol !== 'ssh' && !url.startsWith('https://')) return null;
  try {
    if (cloneTarget(url).directory.split(path.sep).join('/') !== name) return null;
  } catch {
    return null;
  }
  const bytes = project.statistics?.repository_size;
  const remotes = [...new Set([https, ssh].map(projectRemoteKey).filter(Boolean))];
  if (!remotes.length) return null;
  return { id: host + '/' + name.toLowerCase(), name, url, remotes, bytes: Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null };
}

function gitLabError(error) {
  if (error.code === 'ENOENT') return new Error('Install the GitLab CLI (glab) to use your GitLab account.');
  if (/auth login|not logged in|401 Unauthorized/i.test(error.stderr ?? '')) {
    return new Error('Run glab auth login to connect your GitLab account, then refresh.');
  }
  return new Error('Couldn’t load your GitLab repositories. Check your connection and GitLab CLI access.');
}

async function connectGitLab({ env, run } = {}) {
  env ??= (await terminalEnvironment()).env;
  run ??= async (...args) => (await exec('glab', args, {
    cwd: os.homedir(), env: { ...env, GLAB_NO_PROMPT: '1' }, timeout: 30_000, maxBuffer: 8 * 1024 * 1024
  })).stdout.trim();
  try {
    const configuredHost = env.GITLAB_HOST || env.GITLAB_URI || env.GL_HOST || await run('config', 'get', 'host') || 'gitlab.com';
    const host = new URL(configuredHost.includes('://') ? configuredHost : 'https://' + configuredHost).host;
    const [protocol, user] = await Promise.all([
      run('config', 'get', 'git_protocol', '--host', host).catch(() => ''),
      run('api', '--hostname', host, 'user')
    ]);
    const account = JSON.parse(user).id;
    if (!Number.isSafeInteger(account)) throw new Error();
    return {
      identity: [host, account, protocol],
      load: options => listGitLabProjects({ ...options, run, host, protocol }),
      async size(project) {
        const endpoint = 'projects/' + encodeURIComponent(project.name) + '?statistics=true';
        const raw = JSON.parse(await run('api', '--hostname', host, endpoint));
        const found = readProject(raw, host, protocol);
        return found?.id === project.id ? found.bytes : null;
      }
    };
  } catch (error) {
    throw gitLabError(error);
  }
}

async function listGitLabProjects({ run, host, protocol, page, query, groups = [] }) {
  // Plain JSON pages work even on glab versions without --output.
  const params = new URLSearchParams({ membership: true, per_page: pageSize, order_by: 'id', sort: 'asc', page });
  if (query) {
    params.set('search', query);
    params.set('search_namespaces', 'true');
  }
  try {
    const batch = JSON.parse(await run('api', '--hostname', host, 'projects?' + params));
    if (!Array.isArray(batch)) throw new Error();
    const prefixes = groups.filter(group => group.startsWith(host + '/')).map(group => group + '/');
    const projects = batch.filter(raw => !prefixes.length || raw?.namespace?.kind !== 'user')
      .map(raw => readProject(raw, host, protocol))
      .filter(project => project && (!prefixes.length || prefixes.some(prefix => project.id.startsWith(prefix))));
    return { projects, hasMore: batch.length === pageSize };
  } catch (error) {
    throw gitLabError(error);
  }
}

module.exports = { connectGitLab, listGitLabProjects, readProject };
