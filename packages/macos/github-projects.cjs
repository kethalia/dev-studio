const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { normalizeGitHubName } = require('../core/repos.cjs');
const { terminalEnvironment } = require('./zsh.cjs');

const exec = promisify(execFile);
const pageSize = 100;

async function connectGitHub({ run } = {}) {
  if (!run) {
    const { env } = await terminalEnvironment();
    run = async (...args) => (await exec('gh', args, {
      env: { ...env, GH_PROMPT_DISABLED: '1' }, timeout: 30_000, maxBuffer: 8 * 1024 * 1024
    })).stdout;
  }
  async function request(endpoint) {
    try {
      return JSON.parse(await run('api', '--hostname', 'github.com', endpoint));
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('Install GitHub CLI (gh) and run gh auth login to list your repositories.');
      if (/auth login|HTTP 401/i.test(error.stderr ?? '')) {
        throw new Error('Run gh auth login to connect your GitHub account, then try again.');
      }
      throw new Error('Couldn’t load your GitHub repositories. Check your connection and GitHub CLI access.');
    }
  }

  const account = await request('user');
  if (!Number.isSafeInteger(account?.id)) throw new Error('Couldn’t identify your GitHub account.');
  return {
    identity: ['github.com', account.id],
    // GitHub repository search also returns unrelated public repositories.
    // Search only pages from the authenticated user's affiliation list.
    search(projects, query) {
      const terms = query.toLowerCase().split(/\s+/);
      return projects.filter(project => terms.every(term =>
        project.id.includes(term) || project.description.includes(term)));
    },
    async load({ page, groups = [] }) {
      const batch = await request('user/repos?per_page=' + pageSize +
        '&affiliation=owner,collaborator,organization_member&page=' + page);
      if (!Array.isArray(batch)) throw new Error('Couldn’t read your GitHub repositories.');
      const projects = [];
      for (const { full_name: name, size, owner, description } of batch) {
        if (typeof name !== 'string') continue;
        const id = normalizeGitHubName(name);
        if (!id) continue;
        if (groups.length && (owner?.type !== 'Organization' || !groups.includes(id.split('/')[0]))) continue;
        const bytes = Number.isSafeInteger(size) && size >= 0 && Number.isSafeInteger(size * 1024) ? size * 1024 : null;
        projects.push({ id, name, bytes, description: typeof description === 'string' ? description.toLowerCase() : '' });
      }
      return { projects, hasMore: batch.length === pageSize };
    }
  };
}

module.exports = { connectGitHub };
