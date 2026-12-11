const path = require('node:path');

const cloneSegment = /^[a-z0-9_][a-z0-9_.-]*$|^\.[a-z0-9_-][a-z0-9_.-]*$/i;
const githubName = /^[a-z0-9_][a-z0-9_.-]*\/[a-z0-9_.-]+$/i;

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
  if (segments.length < 2 || !segments.every(segment => cloneSegment.test(segment) && segment.toLowerCase() !== '.git')) {
    throw new Error('Enter a clone URL with an owner or group and project name.');
  }
  return { remote, directory: path.join(...segments) };
}

function githubProjectName(input) {
  let projectPath = input.match(/^git@github\.com:(.+)$/i)?.[1];
  if (!projectPath) {
    let url;
    try {
      url = new URL(input);
    } catch {
      return null;
    }
    const host = url.hostname;
    const github = host === 'github.com' && ['http:', 'https:', 'git:', 'ssh:'].includes(url.protocol);
    const ssh = host === 'ssh.github.com' && url.protocol === 'ssh:';
    if (!github && !ssh) return null;
    projectPath = url.pathname.slice(1);
  }
  projectPath = projectPath.replace(/\/$/, '').replace(/\.git$/i, '');
  return normalizeGitHubName(projectPath);
}

function normalizeGitHubName(name) {
  return typeof name === 'string' && githubName.test(name) && name.split('/').every(segment =>
    cloneSegment.test(segment) && segment.toLowerCase() !== '.git') ? name.toLowerCase() : null;
}

function projectRemoteKey(input) {
  const scp = input.match(/^[\w.-]+@([\w.-]+):([^\s]+)$/);
  let host;
  let projectPath;
  if (scp) {
    [, host, projectPath] = scp;
  } else {
    try {
      const url = new URL(input);
      if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return null;
      host = url.hostname;
      projectPath = url.pathname.slice(1);
    } catch {
      return null;
    }
  }
  const segments = projectPath.replace(/\/$/, '').replace(/\.git$/i, '').split('/');
  if (!host || segments.length < 2 || !segments.every(segment => cloneSegment.test(segment))) return null;
  return (host + '/' + segments.join('/')).toLowerCase();
}

function pullBlocker(repo) {
  if (!repo.upstream || !repo.remote) return 'No tracking branch';
  if (repo.dirty || repo.inProgress) return 'Local changes or Git operation in progress';
  if (repo.ahead && repo.behind) return 'Branch has diverged';
  if (!repo.behind) return 'No incoming commits';
  return null;
}

module.exports = { cloneTarget, githubProjectName, normalizeGitHubName, projectRemoteKey, pullBlocker };
