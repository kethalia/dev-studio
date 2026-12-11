const { execFile } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { cloneTarget, projectRemoteKey } = require('../core/repos.cjs');
const { terminalEnvironment } = require('./zsh.cjs');

const exec = promisify(execFile);
const projectList = 'projects?membership=true&statistics=true&per_page=100&order_by=id&sort=asc';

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

async function listGitLabProjects() {
  const { env } = await terminalEnvironment();
  const run = async (...args) => (await exec('glab', args, {
    cwd: os.homedir(), env: { ...env, GLAB_NO_PROMPT: '1' }, timeout: 90_000, maxBuffer: 32 * 1024 * 1024
  })).stdout.trim();
  try {
    const configuredHost = env.GITLAB_HOST || env.GITLAB_URI || env.GL_HOST || await run('config', 'get', 'host') || 'gitlab.com';
    const host = new URL(configuredHost.includes('://') ? configuredHost : 'https://' + configuredHost).host;
    const protocol = await run('config', 'get', 'git_protocol', '--host', host).catch(() => '');
    const request = (endpoint, ...args) => run('api', '--hostname', host, endpoint, ...args);
    let list;
    try {
      const output = await request(projectList, '--paginate', '--output', 'ndjson');
      list = output.split('\n').filter(Boolean).map(line => JSON.parse(line));
    } catch (error) {
      // Older versions of glab do not have NDJSON output.
      if (!/unknown flag: --output/i.test(error.stderr ?? '')) throw error;
      list = [];
      for (let page = 1; ; page++) {
        const batch = JSON.parse(await request(projectList + '&page=' + page));
        list.push(...batch);
        if (batch.length < 100) break;
      }
    }
    const projects = new Map();
    for (const raw of list) {
      const project = readProject(raw, host, protocol);
      if (project) projects.set(project.id, project);
    }
    return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Install the GitLab CLI (glab) to use your GitLab account.');
    if (/auth login|not logged in|401 Unauthorized/i.test(error.stderr ?? '')) {
      throw new Error('Run glab auth login to connect your GitLab account, then refresh.');
    }
    throw new Error('Couldn’t load your GitLab repositories. Check your connection and GitLab CLI access.');
  }
}

module.exports = { listGitLabProjects, readProject };
