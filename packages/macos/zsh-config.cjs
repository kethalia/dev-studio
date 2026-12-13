const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = require('node:fs').constants;
const path = require('node:path');
const { validate } = require('./zsh.cjs');

const exec = promisify(execFile);
const limit = 512 * 1024;
const snapshotId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const snapshotPrefix = target => path.basename(target) + '.dev-studio-';

async function effectiveFile() {
  // A non-interactive login shell reads .zshenv and .zprofile, before .zshrc.
  const { stdout } = await exec('/bin/zsh', ['-lc',
    'printf "\\036%s\\037" "${ZDOTDIR:-$HOME}/.zshrc"'], { timeout: 10_000, maxBuffer: 1024 * 1024 });
  const result = stdout.match(/\x1e([^\x1f]+)\x1f/)?.[1];
  if (!result || !path.isAbsolute(result)) throw new Error('Could not resolve the effective .zshrc path.');
  return result;
}

async function read(file) {
  let target;
  try {
    target = await fs.realpath(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const entry = await fs.lstat(file).catch(err => {
      if (err.code !== 'ENOENT') throw err;
    });
    if (entry?.isSymbolicLink()) throw new Error('The .zshrc symbolic link has no target.');
    target = path.join(await fs.realpath(path.dirname(file)), path.basename(file));
    return { file, target, exists: false, contents: '', revision: 'missing' };
  }
  const stat = await fs.stat(target);
  if (!stat.isFile() || stat.size > limit) throw new Error('The .zshrc must be a regular file under 512 KB.');
  const bytes = await fs.readFile(target);
  const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (contents.includes('\0')) throw new Error('The .zshrc contains non-text data.');
  const revision = createHash('sha256').update(target).update('\0').update(bytes).update(String(stat.mode)).digest('hex');
  return { file, target, contents, revision, exists: true, mode: stat.mode & 0o777 };
}

async function snapshots(target) {
  const parent = path.dirname(target);
  const prefix = snapshotPrefix(target);
  const entries = await fs.readdir(parent, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith('.bak')) continue;
    const id = entry.name.slice(prefix.length, -4);
    if (!snapshotId.test(id)) continue;
    const stat = await fs.lstat(path.join(parent, entry.name)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (stat?.isFile() && stat.size <= limit) result.push({ id, date: stat.mtime.toISOString() });
  }
  return result.sort((a, b) => b.date.localeCompare(a.date));
}

async function readSnapshot(file, revision, id) {
  if (typeof id !== 'string' || !snapshotId.test(id)) throw new Error('Choose a saved configuration.');
  const current = await read(file);
  if (current.revision !== revision) throw new Error('The configuration changed on disk. Reload before restoring.');
  const name = snapshotPrefix(current.target) + id + '.bak';
  const handle = await fs.open(path.join(path.dirname(current.target), name), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  let contents;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error('The snapshot must be a regular file under 512 KB.');
    const bytes = Buffer.alloc(limit + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const chunk = await handle.read(bytes, bytesRead, bytes.length - bytesRead);
      if (!chunk.bytesRead) break;
      bytesRead += chunk.bytesRead;
    }
    if (bytesRead > limit) throw new Error('The snapshot is larger than 512 KB.');
    contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
  return contents;
}

async function restore(file, revision, id) {
  const contents = await readSnapshot(file, revision, id);
  return save(file, revision, contents, { preserveLineEndings: true });
}

async function save(file, revision, contents, { preserveLineEndings = false } = {}) {
  if (typeof contents !== 'string' || Buffer.byteLength(contents) > limit || contents.includes('\0')) {
    throw new Error('Enter a text configuration under 512 KB.');
  }
  const previous = await read(file);
  if (previous.revision !== revision) throw new Error('The configuration changed on disk. Reload before saving.');
  if (!preserveLineEndings && previous.contents.includes('\r\n') && !previous.contents.replaceAll('\r\n', '').includes('\n')) {
    contents = contents.replace(/\r?\n/g, '\r\n');
  }
  if (previous.exists && previous.contents === contents) return { ...previous, backup: null };

  const tempFile = path.join(path.dirname(previous.target), '.dev-studio-zshrc-' + randomUUID());
  try {
    await fs.writeFile(tempFile, contents, { flag: 'wx', mode: 0o600 });
    await validate(tempFile);
    const latest = await read(file);
    if (latest.revision !== revision || latest.target !== previous.target) {
      throw new Error('The configuration changed on disk. Reload before saving.');
    }
    let backup = null;
    if (previous.exists) {
      backup = path.join(path.dirname(previous.target), snapshotPrefix(previous.target) + randomUUID() + '.bak');
      await fs.writeFile(backup, previous.contents, { flag: 'wx', mode: 0o600 });
      await fs.chmod(tempFile, previous.mode);
      await fs.rename(tempFile, previous.target);
    } else {
      // A hard link publishes a new file without overwriting a file created concurrently.
      await fs.link(tempFile, previous.target);
    }
    return { ...await read(file), backup };
  } finally {
    await fs.unlink(tempFile).catch(() => {});
  }
}

module.exports = { effectiveFile, read, readSnapshot, restore, save, snapshots };
