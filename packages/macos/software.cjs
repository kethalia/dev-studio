const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { compareVersions, nodeVersions, versionParts } = require('../core/versions.cjs');
const { inventory } = require('./tools.cjs');
const nvm = require('./nvm.cjs');
const { refreshEnvironment, run, runWithNvm } = require('./zsh.cjs');
const { git } = require('./git.cjs');
const { brew: runBrew, managedName, switchFormula } = require('./homebrew-versions.cjs');
const desktopApps = require('./desktop-apps.cjs');
const standalone = require('./standalone-tools.cjs');

const catalog = [
  { id: 'git', name: 'Git', about: 'Keeps a history of changes to your projects.', brew: 'git', url: 'https://git-scm.com/install/mac', tags: 'git/git' },
  { id: 'nvm', name: 'nvm', about: 'Installs and switches between versions of Node.js.', brew: 'nvm', url: 'https://github.com/nvm-sh/nvm/releases', github: 'nvm-sh/nvm' },
  { id: 'node', name: 'Node.js', about: 'Runs JavaScript outside the browser.', brew: /^node(?:@\d+)?$/, url: 'https://nodejs.org/en/download/releases' },
  { id: 'npm', name: 'npm', about: 'Installs libraries for JavaScript projects.', npm: 'npm', url: 'https://www.npmjs.com/package/npm?activeTab=versions' },
  { id: 'yarn', name: 'Yarn', about: 'Installs libraries for JavaScript projects.', brew: 'yarn', npm: 'yarn', url: 'https://yarnpkg.com/getting-started/install' },
  { id: 'bun', name: 'Bun', about: 'Runs JavaScript and installs project libraries.', brew: 'bun', npm: 'bun', url: 'https://github.com/oven-sh/bun/releases', github: 'oven-sh/bun' },
  { id: 'python', name: 'Python', about: 'Runs Python apps and scripts.', brew: /^python(?:@\d+\.\d+)?$/, url: 'https://www.python.org/downloads/macos/' },
  { id: 'glab', name: 'GitLab CLI', about: 'Works with GitLab from a terminal.', brew: 'glab', url: 'https://gitlab.com/gitlab-org/cli/-/releases' },
  { id: 'zsh', name: 'zsh', about: 'Runs the commands you type in Terminal.', brew: 'zsh', url: 'https://zsh.sourceforge.io/Arc/source.html', tags: 'zsh-users/zsh' },
  { id: 'vscode', name: 'VS Code', about: 'Opens and edits project files.', cask: 'visual-studio-code', url: 'https://code.visualstudio.com/updates' },
  { id: 'iterm', name: 'iTerm2', about: 'A macOS app for working in a terminal.', cask: 'iterm2', url: 'https://iterm2.com/downloads.html' }
];

const exactVersion = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const cache = new Map();

async function remote(url, format = 'json') {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { Accept: format === 'json' ? 'application/json' : '*/*' } });
  if (!response.ok) throw new Error('The update source is temporarily unavailable.');
  return format === 'json' ? response.json() : response.text();
}

function cached(url, format, refresh = false) {
  const previous = cache.get(url);
  if (previous && (previous.pending || (!refresh && Date.now() - previous.time < 30 * 60_000))) return previous.promise;
  const entry = { time: Date.now(), pending: true };
  entry.promise = remote(url, format).catch(error => {
    cache.delete(url);
    throw error;
  }).finally(() => { entry.pending = false; });
  cache.set(url, entry);
  return entry.promise;
}

async function nodeCatalog(refresh) {
  return nodeVersions(await cached('https://nodejs.org/dist/index.json', 'json', refresh));
}

function stableTag(value) {
  const tag = String(value ?? '').replace(/^(?:bun-|zsh-)?v?/, '');
  return exactVersion.test(tag) || /^\d{1,4}\.\d{1,4}$/.test(tag) ? tag : null;
}

async function upstream(item, installed, refresh) {
  const json = url => cached(url, 'json', refresh);
  if (item.id === 'node') {
    const major = versionParts(installed)?.[0];
    const releases = await nodeCatalog(refresh);
    const sameLine = releases.find(entry => versionParts(entry.version)[0] === major);
    const currentLts = releases.find(entry => entry.lts);
    return compareVersions(currentLts?.version, sameLine?.version ?? installed) > 0 ? currentLts.version : sameLine?.version;
  }
  if (item.id === 'vscode') {
    return (await json('https://update.code.visualstudio.com/api/update/darwin-arm64/stable/latest')).productVersion;
  }
  if (item.id === 'iterm') return (await downloads('iterm', refresh))[0]?.version;
  if (item.id === 'glab') {
    return stableTag((await json('https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/permalink/latest')).tag_name);
  }
  if (item.id === 'python') {
    const majorMinor = versionParts(installed)?.slice(0, 2).join('.');
    return (await downloads('python', refresh)).find(entry => entry.version.startsWith(majorMinor + '.'))?.version;
  }
  if (item.github) return stableTag((await json('https://api.github.com/repos/' + item.github + '/releases/latest')).tag_name);
  if (item.tags) {
    return (await json('https://api.github.com/repos/' + item.tags + '/tags?per_page=50'))
      .map(tag => stableTag(tag.name)).filter(Boolean).sort((a, b) => compareVersions(b, a))[0];
  }
  if (item.id === 'yarn' && versionParts(installed)?.[0] >= 2) {
    const release = await json('https://api.github.com/repos/yarnpkg/berry/releases/latest');
    return stableTag(String(release.tag_name).replace(/^@yarnpkg\/cli\//, ''));
  }
  if (item.npm) {
    const npmInfo = await json('https://registry.npmjs.org/' + item.npm + '/latest');
    return npmInfo.version;
  }
}

async function brewState() {
  const output = await run("command -v brew >/dev/null || exit 0; " +
    "HOMEBREW_NO_AUTO_UPDATE=1 brew list --formula --versions; printf '\\037'; " +
    "HOMEBREW_NO_AUTO_UPDATE=1 brew list --cask --versions; printf '\\037'; brew --prefix");
  const [formulas, casks, prefix] = output.trim().split('\x1f');
  return {
    formulas: (formulas ?? '').trim().split('\n').filter(Boolean),
    casks: (casks ?? '').trim().split('\n').filter(Boolean),
    prefix: prefix?.trim()
  };
}

async function npmRoot() {
  return (await run('command -v npm >/dev/null && npm root -g || true')).trim();
}

async function nvmCheckout() {
  const reported = (await runWithNvm('command -v nvm >/dev/null && print -r -- "$NVM_DIR" || true')).trim();
  if (!path.isAbsolute(reported)) return null;
  try {
    const directory = await fs.realpath(reported);
    const origin = await git(directory, 'remote', 'get-url', 'origin');
    if (!/^(?:https:\/\/github\.com\/|git@github\.com:)nvm-sh\/nvm(?:\.git)?$/.test(origin)) return null;
    const top = await git(directory, 'rev-parse', '--show-toplevel');
    return await fs.realpath(top) === directory ? directory : null;
  } catch {
    return null;
  }
}

async function installer(item, tool, brew, root) {
  const location = tool?.location;
  if (item.id === 'nvm' && tool?.installed) {
    const directory = await nvmCheckout().catch(() => null);
    if (directory) return { type: 'nvm-git', directory };
  }
  const realLocation = location ? await fs.realpath(location).catch(() => '') : '';
  if (item.id === 'nvm' && realLocation === path.join(os.homedir(), '.nvm', 'nvm.sh') &&
      !(await fs.lstat(path.join(os.homedir(), '.nvm', '.git')).catch(() => null))) {
    return { type: 'nvm-files', directory: path.dirname(realLocation) };
  }
  if (item.id === 'bun' && realLocation === path.join(os.homedir(), '.bun', 'bin', 'bun')) {
    return { type: 'bun-files', directory: path.dirname(realLocation) };
  }
  if (item.id === 'node' && /\/versions\/node\/v\d+\.\d+\.\d+\/bin\/node$/.test(realLocation)) return { type: 'node' };
  if (item.id === 'yarn' && /\/corepack\//.test(realLocation) &&
      (await run('command -v corepack || true').catch(() => '')).trim()) return { type: 'corepack' };
  if (item.npm && root && realLocation.startsWith(path.join(root, item.npm) + path.sep)) {
    return { type: 'npm', name: item.npm, location: realLocation };
  }
  if (!brew.prefix) return item.cask ? { type: 'desktop-app' } : null;
  const cellar = path.join(brew.prefix, 'Cellar') + path.sep;
  if (item.brew && realLocation.startsWith(cellar)) {
    const formula = realLocation.slice(cellar.length).split(path.sep)[0];
    if (managedName(item.brew, formula)) {
      if (brew.formulas.some(line => line.split(' ')[0] === formula)) return { type: 'formula', name: formula };
    }
  }
  if (item.cask) {
    const cask = brew.casks.find(line => line.split(' ')[0] === item.cask);
    const receiptVersion = cask?.split(/\s+/)[1]?.split(',')[0];
    const standardInstall = location && path.dirname(location) === '/Applications';
    const receiptMatches = standardInstall && versionParts(receiptVersion) && versionParts(tool?.version) &&
      compareVersions(receiptVersion, tool.version) === 0;
    return { type: 'desktop-app', cask: receiptMatches ? item.cask : null };
  }
  if (item.brew) return { type: 'brew-alternative' };
  return null;
}

function removalMethod(manager) {
  if (manager?.type === 'desktop-app') return manager.cask ? 'cask' : 'trash';
  return ['formula', 'npm', 'corepack', 'node', 'bun-files', 'nvm-files'].includes(manager?.type) ? manager.type : null;
}

async function currentInstallation(item) {
  const [detected, brew, root, node] = await Promise.all([
    inventory(), brewState().catch(() => ({ formulas: [], casks: [] })), npmRoot().catch(() => ''),
    item.id === 'node' ? nvm.inspect().catch(() => null) : null
  ]);
  const tool = detected.find(entry => entry.name === item.name);
  const manager = item.id === 'node' && tool?.installed === false && node?.available ?
    { type: 'node' } : await installer(item, tool, brew, root);
  return { tool, brew, manager, node };
}

async function brewUpdates() {
  const output = await run('command -v brew >/dev/null || exit 0; ' +
    'HOMEBREW_NO_AUTO_UPDATE=1 brew outdated --json=v2 --greedy', [], 60_000);
  return output.trim() ? JSON.parse(output) : { formulae: [], casks: [] };
}

async function inspect({ check = false, refresh = false } = {}) {
  const [detected, brew, root, outdated, node] = await Promise.all([
    inventory(), brewState().catch(() => ({ formulas: [], casks: [] })),
    npmRoot().catch(() => ''), check ? brewUpdates().catch(() => null) : null,
    nvm.inspect().catch(() => ({ available: false }))
  ]);
  return Promise.all(catalog.map(async item => {
    const tool = detected.find(entry => entry.name === item.name);
    const manager = item.id === 'node' && tool?.installed === false && node?.available ?
      { type: 'node' } : await installer(item, tool, brew, root);
    const installedVersion = manager?.type === 'node' && node.defaultVersion?.startsWith('v') ? node.defaultVersion : tool?.version;
    let latest = null;
    let updateState = check && tool?.installed ? 'unknown' : 'unchecked';
    if (check && tool?.installed) {
      if (manager?.type === 'formula' || manager?.cask) {
        const entries = manager.cask ? outdated?.casks : outdated?.formulae;
        latest = entries?.find(entry => entry.name === (manager.cask ?? manager.name))?.current_version ?? null;
        if (entries) updateState = latest ? 'available' : 'current';
      }
      if (manager?.type !== 'formula' || !latest) {
        try {
          latest = await upstream(item, installedVersion, refresh) ?? null;
          if (versionParts(latest) && versionParts(installedVersion)) {
            updateState = compareVersions(latest, installedVersion) > 0 ? 'available' : 'current';
          }
        } catch { /* An unreachable upstream leaves the last check unknown. */ }
      }
    }
    return {
      id: item.id, name: item.name, about: item.about, category: item.cask ? 'app' : 'tool',
      location: tool?.location, installed: tool?.installed, version: installedVersion,
      manager: manager?.type ?? null, removal: tool?.installed ? removalMethod(manager) : null, latest, updateState, url: item.url
    };
  }));
}

async function versions(id) {
  const item = catalog.find(entry => entry.id === id);
  if (id === 'nvm') {
    const tags = await cached('https://api.github.com/repos/nvm-sh/nvm/tags?per_page=100', 'json');
    return tags.map(tag => stableTag(tag.name)).filter(tag => tag && exactVersion.test(tag))
      .sort((a, b) => compareVersions(b, a));
  }
  if (!item?.npm) return [];
  const output = await cached('https://registry.npmjs.org/' + item.npm, 'json');
  return Object.keys(output.versions ?? {}).filter(version => exactVersion.test(version))
    .sort((a, b) => compareVersions(b, a));
}

async function downloads(id, refresh = false) {
  const item = catalog.find(entry => entry.id === id);
  const get = (url, format = 'json') => cached(url, format, refresh);
  let rows = [];
  if (id === 'node') {
    rows = (await nodeCatalog(refresh)).map(entry => ({ version: entry.version.slice(1) }));
  } else if (id === 'iterm') {
    const html = await get('https://iterm2.com/downloads.html', 'text');
    rows = [...html.matchAll(/https:\/\/iterm2\.com\/downloads\/stable\/iTerm2-(\d+_\d+_\d+)\.zip/g)]
      .map(match => ({ version: match[1].replaceAll('_', '.'), url: match[0] }));
  } else if (id === 'vscode') {
    const list = await get('https://update.code.visualstudio.com/api/releases/stable');
    rows = list.filter(version => exactVersion.test(version)).map(version => ({
      version, url: 'https://update.code.visualstudio.com/' + version + '/darwin-arm64/stable'
    }));
  } else if (id === 'python') {
    const html = await get('https://www.python.org/downloads/macos/', 'text');
    rows = [...html.matchAll(/href="(\/downloads\/release\/python-\d+\/)">Python (\d+\.\d+\.\d+) - /g)]
      .map(([, release, version]) => ({ version, url: 'https://www.python.org' + release }));
  } else if (id === 'glab') {
    const list = await get('https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases?per_page=50');
    rows = list.flatMap(release => {
      const version = stableTag(release.tag_name);
      if (!version) return [];
      return [{ version, url: 'https://gitlab.com/gitlab-org/cli/-/releases/v' + version }];
    });
  } else if (item?.github || item?.tags) {
    const repo = item.github ?? item.tags;
    const list = await get('https://api.github.com/repos/' + repo + '/tags?per_page=100');
    rows = list.flatMap(tag => {
      const version = stableTag(tag.name);
      if (!version) return [];
      const page = item.github ? '/releases/tag/' : '/tree/';
      return [{ version, url: 'https://github.com/' + repo + page + encodeURIComponent(tag.name) }];
    });
  } else if (item?.npm) {
    rows = (await versions(id)).map(version => ({ version, url: 'https://www.npmjs.com/package/' + item.npm + '/v/' + version }));
  }
  const unique = [...new Map(rows.map(row => [row.version, row])).values()];
  return unique.sort((a, b) => compareVersions(b.version, a.version)).slice(0, 150);
}

async function choices(id, type) {
  if (type === 'npm' || type === 'nvm-git' || type === 'nvm-files') return versions(id);
  if (type === 'corepack') {
    const berry = await cached('https://registry.npmjs.org/@yarnpkg%2Fcli-dist', 'json');
    const modern = Object.keys(berry.versions ?? {}).filter(version => exactVersion.test(version));
    return [...new Set([...modern, ...await versions('yarn')])].sort((a, b) => compareVersions(b, a));
  }
  return (await downloads(id)).map(entry => entry.version);
}

async function change(id, version) {
  const item = catalog.find(entry => entry.id === id);
  if (!item) throw new Error('Choose a listed tool or app.');
  const { tool, brew, manager } = await currentInstallation(item);
  if (!manager) throw new Error('This installation has no supported version manager.');
  try {
    if (manager.type === 'node') {
      if (typeof version !== 'string' || !(await nodeCatalog()).some(entry => entry.version === 'v' + version)) {
        throw new Error('Choose a published Node.js version.');
      }
      await nvm.change('installDefault', 'v' + version);
      return {};
    }
    if (manager.type === 'desktop-app') {
      const release = (await downloads(id)).find(entry => entry.version === version);
      if (!release?.url) throw new Error('Choose a published app version.');
      return await desktopApps.install(id, version, release.url, tool?.location);
    }

    const viaBrew = manager.type === 'formula' || manager.type === 'brew-alternative';
    const automatic = version === 'latest' && viaBrew;
    if (!automatic && (typeof version !== 'string' || !(await choices(id, manager.type)).includes(version))) {
      throw new Error('Choose a published version.');
    }
    async function verify(wanted = version) {
      if (viaBrew) refreshEnvironment();
      const active = (await inventory()).find(entry => entry.name === item.name);
      if (!versionParts(active?.version) || compareVersions(active.version, wanted) !== 0) {
        throw new Error('The requested version did not become active in a new terminal. Another installation may be first in your PATH.');
      }
    }
    if (viaBrew) {
      const base = typeof item.brew === 'string' ? item.brew : id;
      await switchFormula({ base, current: manager.name, version, activeVersion: tool?.version, prefix: brew.prefix, verify });
    } else if (manager.type === 'nvm-files') {
      return await standalone.installNvm(manager.directory, version, verify);
    } else if (manager.type === 'bun-files') {
      const release = await cached('https://api.github.com/repos/oven-sh/bun/releases/tags/bun-v' + version, 'json');
      const asset = release.assets?.find(entry => entry.name === 'bun-darwin-aarch64.zip');
      return await standalone.installBun(manager.directory, version, asset, verify);
    } else if (manager.type === 'npm') {
      await run('npm install --global "$1"', [manager.name + '@' + version], 600_000);
    } else if (manager.type === 'corepack') {
      await run('corepack install --global "$1"', ['yarn@' + version], 600_000);
    } else {
      const directory = manager.directory;
      if (await git(directory, 'status', '--porcelain', '--untracked-files=no')) {
        throw new Error('Save changes in your nvm installation before switching versions.');
      }
      await git(directory, 'fetch', '--no-tags', 'https://github.com/nvm-sh/nvm.git', 'refs/tags/v' + version);
      const commit = await git(directory, 'rev-parse', '--verify', 'FETCH_HEAD^{commit}');
      await git(directory, 'switch', '--detach', commit);
    }
    return {};
  } catch (error) {
    const detail = error.stderr?.trim().slice(-420);
    throw new Error(detail || error.message?.split('\n')[0] || 'The installer could not make the change.');
  }
}

async function remove(id, expectedLocation, expectedVersion, trash) {
  const item = catalog.find(entry => entry.id === id);
  if (!item) throw new Error('Choose a listed tool or app.');
  const { tool, manager, node } = await currentInstallation(item);
  const version = manager?.type === 'node' && node?.defaultVersion?.startsWith('v') ? node.defaultVersion : tool?.version;
  if (!tool?.installed || tool.location !== expectedLocation || version !== expectedVersion) {
    throw new Error('The installation changed. Refresh the list before removing it.');
  }
  switch (removalMethod(manager)) {
    case 'formula': await runBrew('uninstall', '--formula', manager.name); break;
    case 'cask':
      await desktopApps.assertRemovable(id, tool.location);
      await runBrew('uninstall', '--cask', manager.cask);
      break;
    case 'npm': await run('npm uninstall --global "$1"', [manager.name], 120_000); break;
    case 'corepack': await run('corepack disable yarn', [], 60_000); break;
    case 'node': {
      const current = versionParts(version)?.join('.');
      if (!current || !node?.versions.includes('v' + current)) throw new Error('Choose an installed Node.js version.');
      await nvm.change('uninstall', 'v' + current);
      break;
    }
    case 'trash': await desktopApps.remove(id, tool.location, trash); break;
    case 'bun-files': await trash(path.join(manager.directory, 'bun')); break;
    case 'nvm-files': await trash(path.join(manager.directory, 'nvm.sh')); break;
    default: throw new Error('This installation cannot be safely removed from Dev Studio.');
  }
  refreshEnvironment();
}

module.exports = { change, choices, downloads, inspect, nodeCatalog, remove };
