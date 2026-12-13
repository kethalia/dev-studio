const { pullBlocker } = require('../../../packages/core/repos.cjs');

function needsAttention(repo) {
  return repo.behind || repo.ahead || repo.dirty || repo.inProgress || repo.checkFailed ||
    !repo.trackingAvailable || !repo.remote || !repo.upstream;
}

function ready(repo) {
  return repo.trackingAvailable && !repo.checkFailed && !pullBlocker(repo);
}

function projectTasks(visible, selected, selecting = false) {
  const targets = selecting || selected.size ? [...selected] : visible.map(repo => repo.directory);
  const hiddenCount = selected.size - visible.filter(repo => selected.has(repo.directory)).length;
  const groups = [
    ['Ready to download', visible.filter(ready)],
    ['Needs your review', visible.filter(repo => needsAttention(repo) && !ready(repo))],
    ['Up to date', visible.filter(repo => !needsAttention(repo))]
  ];
  return { targets, hiddenCount, groups };
}

module.exports = { ready, needsAttention, projectTasks };
