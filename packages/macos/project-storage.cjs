const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const exec = promisify(execFile);

async function volumeUsage(folder, allowMissing) {
  try {
    const stat = await fs.statfs(folder);
    return { capacity: stat.blocks * stat.bsize, available: stat.bavail * stat.bsize };
  } catch (error) {
    if (error.code === 'ENOENT' && folder === allowMissing) return volumeUsage(path.dirname(folder));
    return null;
  }
}

async function measureStorage(directories, folder, allowMissing) {
  const volume = folder ? volumeUsage(folder, allowMissing) : null;
  const projects = [];
  for (const directory of directories) {
    try {
      const physicalPath = await fs.realpath(directory);
      const { stdout } = await exec('/usr/bin/du', ['-sk', '-P', physicalPath], {
        timeout: 120_000, maxBuffer: 128 * 1024
      });
      const blocks = Number(stdout.match(/^(\d+)\s/)?.[1]);
      projects.push({ directory, physicalPath, bytes: Number.isSafeInteger(blocks * 1024) ? blocks * 1024 : null });
    } catch {
      projects.push({ directory, bytes: null });
    }
  }

  // A checkout inside another measured checkout is already included by du.
  const counted = new Set();
  let bytes = 0;
  let unknown = 0;
  for (const project of [...projects].sort((a, b) => (a.physicalPath?.length ?? 0) - (b.physicalPath?.length ?? 0))) {
    if ([...counted].some(parent => project.physicalPath === parent || project.physicalPath?.startsWith(parent + path.sep))) {
      continue;
    }
    if (project.bytes === null) {
      unknown++;
      continue;
    }
    counted.add(project.physicalPath);
    bytes += project.bytes;
  }
  return {
    projects: projects.map(({ directory, bytes }) => ({ directory, bytes })),
    bytes, unknown, volume: await volume
  };
}

module.exports = { measureStorage };
