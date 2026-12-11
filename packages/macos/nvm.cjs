const { runWithNvm, refreshEnvironment } = require('./zsh.cjs');

const version = /^v?\d+(?:\.\d+){0,2}$/;
const alias = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const target = /^[a-zA-Z0-9*][a-zA-Z0-9_.*\/-]*$/;
const scripts = {
  install: 'nvm install "$1"',
  installDefault: 'nvm install "$1" && nvm alias default "$1"',
  uninstall: 'if [ "$(nvm current)" = "$1" ]; then nvm deactivate || exit 1; fi; ' +
    'previous=$(nvm version default); nvm uninstall "$1" || exit $?; ' +
    'if [[ "$previous" == "$1" && "$(nvm version default)" == N/A ]]; then nvm unalias default 2>/dev/null || true; fi',
  setAlias: 'nvm alias "$1" "$2"',
  removeAlias: 'nvm unalias "$1"'
};

async function inspect() {
  const output = await runWithNvm("command -v nvm >/dev/null || exit 0; " +
    "nvm --version; nvm current; nvm version default; " +
    "printf '\\037'; nvm ls --no-colors --no-alias; printf '\\037'; nvm alias --no-colors; true");
  const [meta, installed, aliases] = output.split('\x1f');
  if (installed === undefined) return { available: false };
  const [nvmVersion, current, defaultVersion] = meta.trim().split('\n');
  const versions = installed.split('\n').map(line => line.match(/^\s*(?:->\s*)?(v\d+\.\d+\.\d+)(?:\s|$)/)?.[1]).filter(Boolean);
  return { available: true, nvmVersion, current, defaultVersion, versions: [...new Set(versions)], aliases: aliases.trim() };
}

function argumentsFor(action, name, value) {
  if (typeof name !== 'string' || name.length > 100) throw new Error('Enter a valid nvm version or alias.');
  if (action === 'install' && (version.test(name) || ['node', 'lts/*'].includes(name))) return [name];
  if (['uninstall', 'installDefault'].includes(action) && /^v\d+\.\d+\.\d+$/.test(name)) return [name];
  if (action === 'removeAlias' && alias.test(name)) return [name];
  if (action === 'setAlias' && alias.test(name) && typeof value === 'string' && value.length <= 100 && target.test(value)) {
    return [name, value];
  }
  throw new Error('Use a version such as 22 or v22.14.0, lts/*, or a valid alias name and target.');
}

async function change(action, name, value) {
  const args = argumentsFor(action, name, value);
  try {
    await runWithNvm('command -v nvm >/dev/null || exit 1; ' + scripts[action], args, ['install', 'installDefault'].includes(action) ? 600_000 : 60_000);
  } catch (error) {
    if (error.killed) throw new Error('The nvm command timed out. Refresh to check the installed versions.');
    const summary = [error.stderr, error.stdout?.split('\x1e').at(-1)].filter(Boolean).join('\n').trim().slice(-600);
    throw new Error(summary || 'nvm could not complete the command. Check that nvm is loaded in zsh.');
  }
  refreshEnvironment();
  return inspect();
}

module.exports = { argumentsFor, change, inspect };
