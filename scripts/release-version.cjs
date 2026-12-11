const { execFileSync } = require('node:child_process');
const { compareVersions } = require('../packages/core/versions.cjs');

const version = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

function highest(tags) {
  return tags.filter(tag => tag.startsWith('v') && version.test(tag.slice(1)))
    .map(tag => tag.slice(1)).sort((a, b) => compareVersions(b, a))[0];
}

function releaseVersion(minimum, tags, currentTags) {
  if (!version.test(minimum)) throw new Error('package.json must specify a stable release version.');
  const existing = highest(currentTags);
  if (existing) return existing;
  const previous = highest(tags);
  if (!previous || compareVersions(minimum, previous) > 0) return minimum;

  const [major, minor, patch] = previous.split('.').map(Number);
  const next = [major, minor, patch + 1].join('.');
  if (!version.test(next)) throw new Error('The previous release exhausted this patch series.');
  return next;
}

if (require.main === module) {
  const gitTags = (...args) => execFileSync('git', ['tag', '--list', ...args], { encoding: 'utf8' }).trim().split('\n');
  console.log(releaseVersion(require('../package.json').version, gitTags('v*'), gitTags('--points-at', 'HEAD', 'v*')));
}

module.exports = { releaseVersion };
