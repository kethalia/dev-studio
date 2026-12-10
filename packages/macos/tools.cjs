const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

const commands = [
  ['Git', 'git'], ['nvm', 'nvm'], ['Node.js', 'node'], ['npm', 'npm'], ['Yarn', 'yarn'],
  ['Bun', 'bun'], ['Python', 'python3'], ['GitLab CLI', 'glab'], ['VS Code CLI', 'code'], ['zsh', 'zsh']
];

// Fixed script and positional arguments keep tool names out of shell syntax.
const probe = `name="$1"
location=$(command -v "$name") || exit 3
if [ "$name" = git ] && [ "$location" = /usr/bin/git ] && ! /usr/bin/xcode-select -p >/dev/null 2>&1; then
  exit 3
fi
printf '\\036%s\\037' "$location"
"$name" --version 2>/dev/null | /usr/bin/head -n 1`;

async function inventory() {
  const results = [];
  // One shell initialization for all commands so terminal PATH and nvm are available.
  const script = commands.map(([, command]) =>
    `(${probe.replace('"$1"', "'" + command + "'")}); printf '\\035'`).join('\n');
  try {
    const { stdout } = await exec('/bin/zsh', ['-lic', script], { timeout: 20_000, maxBuffer: 1024 * 1024 });
    const chunks = stdout.split('\x1d');
    for (const [index, [name]] of commands.entries()) {
      const match = chunks[index]?.match(/\x1e([^\x1f]+)\x1f([^\r\n]*)/);
      results.push({ name, installed: Boolean(match), location: match?.[1], version: match?.[2] });
    }
  } catch {
    for (const [name] of commands) results.push({ name, installed: null });
  }
  for (const [name, bundle] of [['VS Code', 'com.microsoft.VSCode'], ['iTerm2', 'com.googlecode.iterm2']]) {
    const location = await exec('/usr/bin/mdfind', ['kMDItemCFBundleIdentifier == "' + bundle + '"'],
      { timeout: 4_000 }).then(({ stdout }) => stdout.split('\n').find(value => value.endsWith('.app')), () => null);
    results.push({ name, installed: Boolean(location), location });
  }
  return results;
}

module.exports = { inventory };
