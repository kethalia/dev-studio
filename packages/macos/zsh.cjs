const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

async function login(script, args = [], timeout = 20_000) {
  const { stdout } = await exec('/bin/zsh', ['-lic',
    "printf '\\036'; " + script, 'dev-studio', ...args], { timeout, maxBuffer: 1024 * 1024 });
  return stdout.slice(stdout.indexOf('\x1e') + 1);
}

async function validate(file) {
  try {
    await exec('/bin/zsh', ['-fn', '--', file], { timeout: 10_000 });
  } catch (error) {
    throw new Error(error.stderr?.trim() || 'zsh could not validate the proposed file.');
  }
}

module.exports = { login, validate };
