const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

async function assertDigest(file, digest) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== digest) throw new Error('The downloaded file did not match the publisher’s checksum.');
}

async function applyFiles(directory, changes, verify) {
  const staging = await fs.mkdtemp(path.join(directory, '.dev-studio-files-'));
  const modified = [];
  let preserve = false;
  try {
    for (const [name, getFile] of changes) {
      const current = path.join(directory, name);
      const original = await fs.lstat(current).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (original && !original.isFile()) throw new Error(name + ' is not a regular file.');
      const incoming = path.join(staging, name + '.new');
      const backup = original ? path.join(staging, name + '.old') : null;
      await getFile(incoming);
      if (original) {
        await fs.chmod(incoming, original.mode & 0o777);
        await fs.copyFile(current, backup);
      }
      modified.push({ current, incoming, backup });
    }
    const installed = [];
    try {
      for (const entry of modified) {
        await fs.rename(entry.incoming, entry.current);
        installed.push(entry);
      }
      await verify();
      if (modified.some(entry => entry.backup)) {
        const archive = staging.replace('.dev-studio-files-', '.dev-studio-backup-');
        await fs.rename(staging, archive);
        return { backup: archive };
      }
      return {};
    } catch (error) {
      for (const entry of installed.reverse()) {
        try {
          if (entry.backup) await fs.rename(entry.backup, entry.current);
          else await fs.unlink(entry.current);
        } catch {
          preserve = true;
        }
      }
      if (preserve) throw new Error('Could not restore a previous file. Recover the backup from ' + staging + '.');
      throw error;
    }
  } finally {
    if (!preserve) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

async function installNvm(directory, version, verify) {
  const names = ['nvm.sh', 'nvm-exec', 'bash_completion'];
  const changes = names.map(name => [name, async destination => {
    const url = 'https://raw.githubusercontent.com/nvm-sh/nvm/v' + version + '/' + name;
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
    if (!response.ok) throw new Error('Could not download nvm ' + version + '.');
    const data = Buffer.from(await response.arrayBuffer());
    if (!data.length || data.length > 1024 * 1024) throw new Error('The nvm release file could not be verified.');
    await fs.writeFile(destination, data, { mode: name === 'nvm-exec' ? 0o755 : 0o644 });
  }]);
  return applyFiles(directory, changes, verify);
}

async function installBun(directory, version, asset, verify) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('Install this Bun version on an Apple-silicon Mac.');
  }
  const url = 'https://github.com/oven-sh/bun/releases/download/bun-v' + version + '/bun-darwin-aarch64.zip';
  const digest = /^sha256:([a-f0-9]{64})$/.exec(asset?.digest)?.[1];
  if (!digest || asset.browser_download_url !== url) throw new Error('This Bun release has no verified Apple-silicon archive.');
  return applyFiles(directory, [['bun', async destination => {
    const archive = destination + '.zip';
    const contents = destination + '.contents';
    await exec('/usr/bin/curl', ['-fsSL', '--max-time', '180', '--max-filesize', '268435456',
      '--proto', '=https', '--proto-redir', '=https', '--output', archive, '--', url], { timeout: 190_000 });
    await assertDigest(archive, digest);
    await exec('/usr/bin/ditto', ['-x', '-k', archive, contents], { timeout: 60_000 });
    await fs.copyFile(path.join(contents, 'bun-darwin-aarch64', 'bun'), destination);
    await fs.chmod(destination, 0o755);
    await fs.unlink(archive);
    await fs.rm(contents, { recursive: true });
  }]], verify);
}

module.exports = { applyFiles, installBun, installNvm };
