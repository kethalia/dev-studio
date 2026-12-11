const assert = require('node:assert/strict');
const test = require('node:test');
const { releaseVersion } = require('../scripts/release-version.cjs');

test('main releases start at the source version, then bump the highest published patch', () => {
  assert.equal(releaseVersion('0.8.0', [], []), '0.8.0');
  assert.equal(releaseVersion('0.8.0', ['v0.8.9', 'v0.8.10', 'v0.9.0-beta.1'], []), '0.8.11');
  assert.equal(releaseVersion('0.9.0', ['v0.8.11'], []), '0.9.0');
});

test('rerunning a commit reuses its stable tag', () => {
  assert.equal(releaseVersion('0.8.0', ['v0.8.2'], ['v0.8.1']), '0.8.1');
  assert.throws(() => releaseVersion('0.8.0-dev', [], []), /stable release version/);
});
