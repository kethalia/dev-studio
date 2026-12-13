const assert = require('node:assert/strict');
const test = require('node:test');
const { projectTasks } = require('../apps/desktop/projects/tasks.cjs');

const repo = { directory: '/Projects/atlas', remote: 'origin', upstream: 'origin/main', trackingAvailable: true };

test('only clean, checked, tracking branches with incoming changes are ready to download', () => {
  const incoming = { ...repo, behind: 3 };
  const blocked = [
    { dirty: true }, { inProgress: true }, { ahead: 1 }, { checkFailed: true },
    { trackingAvailable: false }, { upstream: null }, { remote: null }
  ].map(patch => ({ ...incoming, ...patch }));
  const { groups } = projectTasks([repo, incoming, ...blocked], new Set());
  assert.deepEqual(groups.map(([, items]) => items), [[incoming], blocked, [repo]]);
});

test('bulk actions use shown projects unless explicit selection includes hidden items', () => {
  assert.deepEqual(projectTasks([repo], new Set()).targets, [repo.directory]);
  assert.deepEqual(projectTasks([], new Set()).targets, []);
  const selected = new Set([repo.directory, '/Work/atlas']);
  const { targets, hiddenCount } = projectTasks([repo], selected);
  assert.deepEqual(targets, [...selected]);
  assert.equal(hiddenCount, 1);
});

test('clearing every checkbox in selection mode never falls back to all visible projects', () => {
  const visible = [{ directory: '/work/one' }, { directory: '/work/two' }];
  assert.deepEqual(projectTasks(visible, new Set(), true).targets, []);
  assert.deepEqual(projectTasks(visible, new Set(['/work/two']), true).targets, ['/work/two']);
  assert.deepEqual(projectTasks(visible, new Set(), false).targets, ['/work/one', '/work/two']);
});
