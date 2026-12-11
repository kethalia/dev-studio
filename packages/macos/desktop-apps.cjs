const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { compareVersions } = require('../core/versions.cjs');

const apps = {
  vscode: { name: 'VS Code', filename: 'Visual Studio Code.app', id: 'com.microsoft.VSCode', team: 'UBF8T346G9' },
  iterm: { name: 'iTerm2', filename: 'iTerm.app', id: 'com.googlecode.iterm2', team: 'H7V7XYVQ7D' }
};

function publisherRequirement(app) {
  return 'anchor apple generic and identifier "' + app.id +
    '" and certificate leaf[subject.OU] = "' + app.team + '"';
}

async function plist(bundle, key) {
  const { stdout } = await exec('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key,
    path.join(bundle, 'Contents', 'Info.plist')], { timeout: 10_000 });
  return stdout.trim();
}

async function assertClosed(bundle, app) {
  const { stdout } = await exec('/bin/ps', ['-axo', 'comm='], { timeout: 10_000, maxBuffer: 8 * 1024 * 1024 });
  if (stdout.split('\n').some(command => command.trimStart().startsWith(bundle + '/Contents/'))) {
    throw new Error('Quit ' + app.name + ' and try again. Your current version is still in place.');
  }
}

async function verify(bundle, app, version) {
  const [id, installedVersion, executable, minimumOS] = await Promise.all([
    plist(bundle, 'CFBundleIdentifier'), plist(bundle, 'CFBundleShortVersionString'),
    plist(bundle, 'CFBundleExecutable'), plist(bundle, 'LSMinimumSystemVersion').catch(() => null)
  ]);
  if (id !== app.id || installedVersion !== version || !/^[^/\\]+$/.test(executable) || ['.', '..'].includes(executable)) {
    throw new Error('The downloaded app did not match the selected release.');
  }
  if (minimumOS) {
    const { stdout } = await exec('/usr/bin/sw_vers', ['-productVersion'], { timeout: 10_000 });
    if (compareVersions(minimumOS, stdout.trim()) > 0) throw new Error('This release requires macOS ' + minimumOS + ' or later.');
  }
  const main = path.join(bundle, 'Contents', 'MacOS', executable);
  const { stdout: architecture } = await exec('/usr/bin/file', ['-b', main], { timeout: 10_000 });
  if (!/\barm64\b/.test(architecture)) throw new Error('This release does not include an Apple-silicon build.');
  try {
    await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict',
      '--test-requirement=' + publisherRequirement(app), bundle], { timeout: 60_000 });
  } catch {
    throw new Error('The app’s publisher signature could not be verified.');
  }
}

async function replaceBundle(candidate, destination, backup) {
  let original;
  try {
    original = await fs.lstat(destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (original && !original.isDirectory()) throw new Error('The installed app path is not a regular application folder.');
  if (original) await fs.rename(destination, backup);
  try {
    await fs.rename(candidate, destination);
  } catch (failure) {
    if (original) {
      try {
        await fs.rename(backup, destination);
      } catch {
        throw new Error('Could not replace the app or restore it automatically. The previous app is at ' + backup + '.');
      }
    }
    throw failure;
  }
  return original ? backup : null;
}

async function install(id, version, url, currentPath) {
  const app = apps[id];
  if (!app || process.platform !== 'darwin') throw new Error('Install this app version on an Apple-silicon Mac.');
  const destination = currentPath ?? path.join(os.homedir(), 'Applications', app.filename);
  const parent = path.dirname(destination);
  if (!currentPath) await fs.mkdir(parent, { recursive: true });
  await assertClosed(destination, app);
  if (currentPath && (!(await fs.lstat(currentPath)).isDirectory() || await plist(currentPath, 'CFBundleIdentifier') !== app.id)) {
    throw new Error('The installed app could not be identified.');
  }
  // Stage next to the destination so each rename stays on the same volume.
  let staging;
  try {
    staging = await fs.mkdtemp(path.join(parent, '.dev-studio-install-'));
  } catch {
    throw new Error('Dev Studio cannot write to the app’s current folder. Move the app to your own Applications folder and try again.');
  }
  const archive = path.join(staging, 'release.zip');
  const contents = path.join(staging, 'release');
  // The backup sits outside the staging folder so failed recovery can never delete it.
  const backup = path.join(parent, path.basename(staging).replace('install-', 'backup-'), app.filename);
  try {
    await exec('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', '--max-redirs', '5',
      '--proto', '=https', '--proto-redir', '=https', '--max-time', '480', '--max-filesize',
      '1073741824', '--output', archive, '--', url], { timeout: 500_000 });
    const { stdout: archiveEntries } = await exec('/usr/bin/zipinfo', ['-1', archive], { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 });
    if (archiveEntries.split('\n').some(entry => entry.startsWith('/') || entry.includes('\\') || entry.split('/').includes('..'))) {
      throw new Error('The downloaded archive contains invalid file paths.');
    }
    await fs.mkdir(contents);
    await exec('/usr/bin/ditto', ['-x', '-k', archive, contents], { timeout: 120_000 });
    const candidates = (await fs.readdir(contents, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && entry.name.endsWith('.app'));
    if (candidates.length !== 1) throw new Error('The release archive did not contain exactly one macOS application.');
    const candidate = path.join(contents, candidates[0].name);
    await verify(candidate, app, version);
    await assertClosed(destination, app);
    if (currentPath) await fs.mkdir(path.dirname(backup), { mode: 0o700 });
    return { backup: await replaceBundle(candidate, destination, backup) };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function assertRemovable(id, location) {
  const app = apps[id];
  if (!app || !location || !path.isAbsolute(location) || !location.endsWith('.app') ||
      !(await fs.lstat(location)).isDirectory() || await plist(location, 'CFBundleIdentifier') !== app.id) {
    throw new Error('The installed app could not be identified.');
  }
  await assertClosed(location, app);
}

async function remove(id, location, trash) {
  await assertRemovable(id, location);
  await trash(location);
}

module.exports = { assertRemovable, install, publisherRequirement, remove, replaceBundle };
