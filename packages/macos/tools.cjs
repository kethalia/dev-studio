const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { login } = require('./zsh.cjs');

const commands = [
  ['Git', 'git'], ['nvm', 'nvm'], ['Node.js', 'node'], ['npm', 'npm'], ['Yarn', 'yarn'],
  ['Bun', 'bun'], ['Python', 'python3'], ['GitLab CLI', 'glab'], ['VS Code CLI', 'code'], ['zsh', 'zsh']
];

// Fixed script and positional arguments keep tool names out of shell syntax.
const probe = `for candidate in "$@"; do
  location=$(command -v "$candidate") || continue
  if [[ "$OSTYPE" == darwin* && ( "$location" == /usr/bin/git || "$location" == /usr/bin/python3 ) ]] &&
    ! /usr/bin/xcode-select -p >/dev/null 2>&1; then
    continue
  fi
  if [[ "$candidate" == nvm ]] && zmodload zsh/parameter && [[ -n "$functions_source[nvm]" ]]; then
    location="$functions_source[nvm]"
  fi
  printf '\\036%s\\037' "$location"
  COREPACK_ENABLE_NETWORK=0 "$candidate" --version 2>/dev/null | /usr/bin/head -n 1
  exit
done
exit 3`;

async function inventory() {
  const results = [];
  // One shell initialization for all commands so terminal PATH and nvm are available.
  const script = commands.map(([, command]) => {
    const candidates = command === 'python3' ? 'python3 python' : command;
    return '(set -- ' + candidates + '; ' + probe + "); printf '\\035'";
  }).join('\n');
  try {
    const stdout = await login(script);
    const chunks = stdout.split('\x1d');
    for (const [index, [name]] of commands.entries()) {
      const match = chunks[index]?.match(/\x1e([^\x1f]+)\x1f([^\r\n]*)/);
      results.push({ name, installed: Boolean(match), location: match?.[1], version: match?.[2] });
    }
  } catch {
    for (const [name] of commands) results.push({ name, installed: null });
  }
  for (const [name, bundle, appName] of [
    ['VS Code', 'com.microsoft.VSCode', 'Visual Studio Code.app'],
    ['iTerm2', 'com.googlecode.iterm2', 'iTerm.app']
  ]) {
    const standardPaths = [path.join('/Applications', appName), path.join(os.homedir(), 'Applications', appName)];
    const found = await Promise.all(standardPaths.map(location =>
      fs.stat(location).then(stat => stat.isDirectory() ? location : null, () => null)));
    const location = found.find(Boolean) || await exec('/usr/bin/mdfind', ['kMDItemCFBundleIdentifier == "' + bundle + '"'],
      { timeout: 4_000 }).then(({ stdout }) => stdout.split('\n').find(value => value.endsWith('.app') && !value.includes('/.dev-studio-')), () => null);
    const version = location && await exec('/usr/libexec/PlistBuddy',
      ['-c', 'Print :CFBundleShortVersionString', path.join(location, 'Contents', 'Info.plist')],
      { timeout: 4_000 }).then(({ stdout }) => stdout.trim(), () => null);
    results.push({ name, installed: Boolean(location), location, version });
  }
  return results;
}

module.exports = { inventory };
