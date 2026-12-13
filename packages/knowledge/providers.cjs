const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { terminalEnvironment } = require('../macos/zsh.cjs');
const exec = promisify(execFile);

const clients = {
  claude: {
    status: ['auth', 'status', '--json'],
    args: ['--print', '--output-format', 'text', '--tools', '', '--strict-mcp-config', '--permission-mode', 'dontAsk', '--no-session-persistence']
  },
  codex: {
    status: ['login', 'status'],
    args: ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never',
      '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'apps', '-c', 'web_search="disabled"', '-']
  }
};

async function environment() {
  const { env } = await terminalEnvironment();
  return { ...env, PATH: [env.PATH, path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin',
    '/usr/local/bin', '/Applications/Codex.app/Contents/Resources'].filter(Boolean).join(':') };
}

async function probe(name, env, cwd) {
  const options = { cwd, env, timeout: 10000, maxBuffer: 64000 };
  try {
    await exec(name, ['--version'], options);
  } catch {
    return { available: false, label: 'CLI unavailable' };
  }
  try {
    const { stdout, stderr } = await exec(name, clients[name].status, options);
    if (name === 'claude') {
      const account = JSON.parse(stdout);
      if (!account.loggedIn) throw new Error();
      const organization = typeof account.orgName === 'string' ? account.orgName.slice(0, 100) : '';
      return { available: true, label: organization || 'Signed in · check workspace' };
    }
    const method = /api key/i.test(stdout + stderr) ? 'API key' : 'Signed in';
    return { available: true, label: method + ' · check workspace' };
  } catch {
    return { available: false, label: 'Sign in or update CLI' };
  }
}

async function providers() {
  const env = await environment();
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-clients-'));
  try {
    return Object.fromEntries(await Promise.all(Object.keys(clients).map(async name => [name, await probe(name, env, cwd)])));
  } finally {
    await fs.rm(cwd, { force: true, recursive: true });
  }
}

async function analyze(name, prompt, signal, env) {
  if (!Object.hasOwn(clients, name)) throw new Error('Choose Claude Code or Codex.');
  env ??= await environment();
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-analysis-'));
  try {
    if (!(await probe(name, env, cwd)).available) throw new Error('Check the CLI sign-in and version, or use Copy to chat.');
    signal.throwIfAborted();
    const request = exec(name, clients[name].args, {
      cwd, env, signal, timeout: 300000, maxBuffer: 2 * 1024 * 1024, killSignal: 'SIGTERM'
    });
    request.child.stdin.on('error', () => {});
    request.child.stdin.end(prompt);
    const { stdout } = await request;
    return stdout;
  } catch (error) {
    if (signal.aborted) throw new Error('Analysis stopped. Your last saved report is unchanged.');
    if (error.killed) throw new Error('Analysis timed out. Try fewer files or use Copy to chat.');
    // CLI diagnostics may echo source, prompts or account details.
    throw new Error('Couldn’t run the selected client. Check its sign-in, version, workspace policy and usage limits, or use Copy to chat.');
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
}

module.exports = { analyze, providers };
