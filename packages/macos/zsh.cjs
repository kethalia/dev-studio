const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(execFile);

const environmentMarker = '\0dev-studio-environment\0';
const environmentProbe = `
  builtin zmodload zsh/parameter || exit 1
  builtin printf '\\0dev-studio-environment\\0%s\\0%s\\0' "\${functions_source[nvm]-}" "\${NVM_DIR-}"
  for __studio_name in "\${(@k)parameters}"; do
    if [[ "\${(Pt)__studio_name}" == *export* ]]; then
      builtin printf '%s\\0%s\\0' "$__studio_name" "\${(P)__studio_name}"
    fi
  done
  builtin printf '\\0'
`;

let cachedEnvironment;

function refreshEnvironment() {
  cachedEnvironment = undefined;
}

function execute(args, options) {
  const running = exec('/bin/zsh', args, options);
  running.child.stdin?.end();
  return running;
}

function terminalEnvironment() {
  cachedEnvironment ??= execute(['-lic', environmentProbe], { timeout: 10_000, maxBuffer: 1024 * 1024 })
    .then(({ stdout }) => {
      const start = stdout.indexOf(environmentMarker);
      if (start === -1) return { env: { ...process.env } };
      const [nvmSource, nvmDirectory, ...fields] = stdout.slice(start + environmentMarker.length).split('\0');
      const env = Object.create(null);
      for (let index = 0; fields[index] && index + 1 < fields.length; index += 2) {
        env[fields[index]] = fields[index + 1];
      }
      return { env, nvmSource, nvmDirectory };
    }, () => ({ env: { ...process.env } }));
  return cachedEnvironment;
}

async function run(script, args = [], timeout = 20_000) {
  const { env } = await terminalEnvironment();
  return runCommand(script, args, timeout, env);
}

async function runWithNvm(script, args = [], timeout = 20_000) {
  const { env, nvmSource, nvmDirectory } = await terminalEnvironment();
  const home = env.HOME || process.env.HOME;
  const defaultDirectory = env.XDG_CONFIG_HOME ? path.join(env.XDG_CONFIG_HOME, 'nvm') : home && path.join(home, '.nvm');
  const directory = nvmDirectory || env.NVM_DIR || defaultDirectory;
  const candidates = [
    path.basename(nvmSource || '') === 'nvm.sh' ? nvmSource : null,
    directory && path.join(directory, 'nvm.sh'),
    env.HOMEBREW_PREFIX && path.join(env.HOMEBREW_PREFIX, 'opt/nvm/nvm.sh'),
    '/opt/homebrew/opt/nvm/nvm.sh',
    '/usr/local/opt/nvm/nvm.sh'
  ].filter(candidate => candidate && path.isAbsolute(candidate));
  for (const candidate of new Set(candidates)) {
    if (!(await fs.stat(candidate).catch(() => null))?.isFile()) continue;
    // Keep the active Node on the cached PATH while loading nvm's functions.
    return runCommand('builtin source "$1" --no-use; shift; ' + script, [candidate, ...args], timeout,
      { ...env, NVM_DIR: directory ?? '' });
  }
  return runCommand(script, args, timeout, env);
}

async function runCommand(script, args, timeout, env) {
  const { stdout } = await execute(['-fc',
    "builtin printf '\\036'; " + script, 'dev-studio', ...args], { timeout, maxBuffer: 1024 * 1024, env });
  return stdout.slice(stdout.indexOf('\x1e') + 1);
}

async function validate(file) {
  try {
    await exec('/bin/zsh', ['-fn', '--', file], { timeout: 10_000 });
  } catch (error) {
    throw new Error(error.stderr?.trim() || 'zsh could not validate the proposed file.');
  }
}

module.exports = { refreshEnvironment, run, runWithNvm, terminalEnvironment, validate };
