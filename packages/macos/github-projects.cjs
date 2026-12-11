const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { normalizeGitHubName } = require('../core/repos.cjs');
const { terminalEnvironment } = require('./zsh.cjs');

const exec = promisify(execFile);

async function listGitHubProjects() {
  const { env } = await terminalEnvironment();
  let output;
  try {
    ({ stdout: output } = await exec('gh', [
      'api', '--hostname', 'github.com', '--paginate',
      'user/repos?per_page=100&affiliation=owner,collaborator,organization_member',
      '--jq', '.[] | {name: .full_name, size: .size}'
    ], { env: { ...env, GH_PROMPT_DISABLED: '1' }, timeout: 90_000, maxBuffer: 8 * 1024 * 1024 }));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Install GitHub CLI (gh) and run gh auth login to list your repositories.');
    if (/auth login|HTTP 401/i.test(error.stderr ?? '')) {
      throw new Error('Run gh auth login to connect your GitHub account, then try again.');
    }
    throw new Error('Couldn’t load your GitHub repositories. Check your connection and GitHub CLI access.');
  }

  const projects = new Map();
  for (const line of output.split('\n').filter(Boolean)) {
    const { name, size } = JSON.parse(line);
    if (typeof name !== 'string') continue;
    const id = normalizeGitHubName(name);
    if (!id) continue;
    projects.set(id, { id, name, bytes: Number.isSafeInteger(size) && size >= 0 && Number.isSafeInteger(size * 1024) ? size * 1024 : null });
  }
  return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { listGitHubProjects };
