function versionParts(value) {
  const match = String(value ?? '').match(/(?:^|[\s(v])(\d+)\.(\d+)(?:\.(\d+))?/);
  return match && [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function compareVersions(first, second) {
  const a = versionParts(first);
  const b = versionParts(second);
  if (!a || !b) return 0;
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function nodeVersions(releases) {
  if (!Array.isArray(releases)) throw new Error('Node.js returned an unexpected release list.');
  return releases.filter(entry => /^v\d+\.\d+\.\d+$/.test(entry.version) &&
    Array.isArray(entry.files) && entry.files.includes('osx-arm64-tar'))
    .map(entry => ({ version: entry.version, lts: typeof entry.lts === 'string' ? entry.lts : null }))
    .sort((a, b) => compareVersions(b.version, a.version));
}

module.exports = { compareVersions, nodeVersions, versionParts };
