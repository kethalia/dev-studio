const path = require('node:path');

function cloneTarget(input) {
  const remote = input.trim();
  let projectPath;
  if (/^(https|ssh):\/\//i.test(remote)) {
    const url = new URL(remote);
    if (!url.hostname || url.password || url.search || url.hash ||
        (url.protocol === 'https:' && url.username)) {
      throw new Error('Use an SSH or HTTPS clone URL with Git’s existing credentials.');
    }
    projectPath = url.pathname.slice(1);
  } else {
    projectPath = remote.match(/^[\w.-]+@[\w.-]+:([^\s]+)$/)?.[1];
  }
  const segments = projectPath?.replace(/\.git$/, '').split('/') ?? [];
  if (segments.length < 2 || !segments.every(segment => /^[a-z0-9_][a-z0-9_.-]*$/i.test(segment))) {
    throw new Error('Enter a clone URL with a GitLab namespace and project name.');
  }
  return { remote, directory: path.join(...segments) };
}

function pullBlocker(repo) {
  if (!repo.upstream || !repo.remote) return 'No tracking branch';
  if (repo.dirty || repo.inProgress) return 'Local changes or Git operation in progress';
  if (repo.ahead && repo.behind) return 'Branch has diverged';
  if (!repo.behind) return 'No incoming commits';
  return null;
}

module.exports = { cloneTarget, pullBlocker };
