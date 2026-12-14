// Runs in the page before the real renderer starts. No Git, keychain, shell or provider access.
module.exports = function studioFixture() {
  const folder = '/Users/Alex/Work';
  const directory = folder + '/studio/web';
  const hash = 'a'.repeat(40);
  const repo = { name: 'studio/web', directory, folder, branch: 'main', head: hash, behind: 2,
    remote: 'origin', trackingAvailable: true, upstream: 'origin/main' };
  const snapshot = { repos: [repo], folders: [folder], defaultFolder: folder, failures: [], localRefreshMinutes: 1 };
  let send;
  const items = [
    { id: 'git', name: 'Git', category: 'tool', version: '2.51.0', installed: true, manager: 'formula', removal: 'formula' },
    { id: 'vscode', name: 'VS Code', category: 'app', version: '1.105.1', installed: true, manager: 'desktop-app',
      removal: 'trash', location: '/Applications/Visual Studio Code.app', updateState: 'available', latest: '1.106.0' }
  ];
  const inventory = () => ({ items, checkedAt: Date.now() });
  const appearance = { theme: 'light', palette: 'ember' };
  const node = { available: true, versions: ['v24.11.0'], defaultVersion: 'v24.11.0', current: 'v24.11.0' };
  const settings = { theme: 'robbyrussell', plugins: 'git', historySize: '5000', saveHistory: '5000' };
  const shell = fields => ({ settings: fields, file: '/Users/Alex/.zshrc', revision: '1', exists: true,
    contents: 'ZSH_THEME="' + fields.theme + '"\nplugins=(' + fields.plugins + ')\n',
    snapshots: [{ id: '1', date: '2026-01-02T00:00:00Z' }] });
  const record = { hash, packages: [], questions: [], commits: [], ledger: [], types: [], total: 2, eligible: 2,
    next: { mode: 'baseline', pending: 0 } };
  window.catalogRequests = [];
  let failedPage = false;
  window.studio = {
    scan: async () => snapshot,
    onChange: listener => { send = listener; },
    projectStorage: async () => ({ projects: [{ directory, bytes: 1048576 }], bytes: 1048576, unknown: 0 }),
    projectCatalog: async (host, { query, action }) => {
      window.catalogRequests.push({ host, query, action });
      const project = name => ({ name: host + '/' + name, id: name, remotes: [], bytes: host === 'github' ? 4096 : null });
      const result = { projects: [project('docs')], generation: 1, fetchedAt: Date.now(), hasMore: host === 'gitlab' };
      if (query === 'later') return action === 'more'
        ? { ...result, projects: [project('later')], hasMore: false }
        : { ...result, projects: [], hasMore: true };
      if (query === 'slow') await new Promise(resolve => { window.finishSlowSearch = resolve; });
      if (query) return { ...result, projects: [project(query === 'manual' ? 'guide' : query)], hasMore: false };
      if (action === 'more') {
        if (!failedPage) {
          failedPage = true;
          return { ...result, error: 'Page unavailable' };
        }
        return { ...result, projects: [...result.projects, project('other')], hasMore: false };
      }
      return result;
    },
    gitlabSize: async (id, query) => { window.sizeLookup = { id, query }; return 2048; },
    cloneRemote: async (host, id, destination) => {
      const name = host + '/' + id;
      const cloned = { ...repo, name, directory: destination + '/' + name, githubId: id, behind: 0 };
      const sibling = { ...cloned, name: name + '-old', directory: cloned.directory + '-old', githubId: null };
      return { ...snapshot, repos: [repo, cloned, sibling] };
    },
    projectFolders: {
      setGitHubOrganizations: async names => { snapshot.githubOrganizations = names.map(name => name.toLowerCase()); send({ ...snapshot }); },
      setGitLabGroups: async paths => { snapshot.gitlabGroups = paths; send({ ...snapshot }); },
      setLocalRefreshMinutes: async minutes => { snapshot.localRefreshMinutes = minutes; send({ ...snapshot }); }
    },
    appearance: { read: async () => appearance, write: async next => ({ ...Object.assign(appearance, next) }) },
    updates: { read: async () => ({ state: 'managed', installed: '0.8.6' }), onChange() {} },
    software: {
      read: async () => inventory(), onChange() {}, versions: async () => ['1.106.0', '1.105.1', '1.104.3'],
      node: async () => ['v24.11.1', 'v24.11.0'].map(version => ({ version })),
      remove: async () => { throw Error('A keyboard cancel must never call remove'); }
    },
    nvm: {
      inspect: async () => node,
      change: async (action, name, target) => {
        if (action === 'install') node.versions.push(name);
        if (action === 'setAlias') node.defaultVersion = target;
        return { ...node };
      }
    },
    shell: {
      read: async () => shell(settings), preview: async (_, changes) => shell({ ...settings, ...changes }),
      readSnapshot: async () => 'plugins=(git npm)', restore: async () => shell({ ...settings, plugins: 'git npm' })
    },
    knowledge: {
      list: async () => ({}), cancel: async () => {}, copy: async () => {},
      providers: async () => ({ claude: { available: false, label: 'Sign in required' }, codex: { available: true, label: 'Signed in' } }),
      execute: async (action, directory, options) => {
        if (action === 'scan') return record;
        if (action === 'prepare') return { id: 'preview', prompt: 'Example request', hash, mode: 'baseline',
          skill: options.skill ?? 'guide', version: 1,
          choices: ['main.ts', 'index.ts'], selected: ['main.ts'] };
        throw Error('Unexpected Knowledge action');
      }
    }
  };
};
