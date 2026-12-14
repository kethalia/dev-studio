const assert = require('node:assert/strict');
const test = require('node:test');
const { connectGitLab, listGitLabProjects } = require('../packages/macos/gitlab-projects.cjs');
const { createCatalog } = require('../apps/desktop/projects/catalog.cjs');
const { loadProjectFolders } = require('../apps/desktop/projects/folders.cjs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const host = 'git.example.org';
const raw = name => ({ path_with_namespace: name, http_url_to_repo: 'https://' + host + '/' + name + '.git' });
const full = Array.from({ length: 100 }, (_, i) => raw('team/project-' + i));

function mockGitLab(page) {
  const calls = [];
  const run = async (...args) => {
    if (args[0] === 'config') return args[2] === 'host' ? host : 'https';
    if (args.includes('--output')) throw Object.assign(new Error(), { stderr: 'unknown flag: --output' });
    const url = new URL(args[3], 'https://' + host);
    if (url.pathname === '/user') return '{"id":7}';
    calls.push({ args, url });
    return JSON.stringify(await page(url));
  };
  return { calls, run };
}

test('older glab loads one membership page without statistics and encodes server search', async () => {
  const { calls, run } = mockGitLab(() => full);
  const query = 'docs & tools/+';
  const page = await listGitLabProjects({ query, page: 1, run, host, protocol: 'https' });
  assert.equal(calls.length, 1);
  const { args, url } = calls[0];
  assert.ok(!args.includes('--paginate'));
  assert.ok(!args.includes('--output'));
  assert.equal(url.searchParams.get('membership'), 'true');
  assert.equal(url.searchParams.get('search'), query);
  assert.equal(url.searchParams.get('search_namespaces'), 'true');
  assert.equal(url.searchParams.has('statistics'), false);
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(page.projects.length, 100);
  assert.equal(page.hasMore, true);
});

function catalogFor(mock, now) {
  return createCatalog(() => connectGitLab({ env: {}, run: mock.run }), now);
}

test('failed page keeps prior clone targets and retries only that page without duplicates', async () => {
  let fail = true;
  const mock = mockGitLab(url => {
    if (url.searchParams.get('page') === '1') return full;
    if (fail) throw new Error('private command details');
    return [full[0], raw('team/last')];
  });
  const catalog = catalogFor(mock);
  const first = await catalog.load();
  assert.equal(first.projects[0].url, undefined);
  const partial = await catalog.load({ action: 'more' });
  assert.match(partial.error, /Couldn’t load/);
  assert.deepEqual(partial.projects, first.projects);
  assert.equal(partial.hasMore, true);
  assert.equal((await catalog.lookup(first.projects[0].id)).project.url, full[0].http_url_to_repo);
  fail = false;
  const final = await catalog.load({ action: 'more' });
  assert.equal(final.projects.length, 101);
  assert.equal(final.hasMore, false);
  assert.equal(final.error, undefined);
  assert.deepEqual(mock.calls.map(({ url }) => url.searchParams.get('page')), ['1', '2', '2']);
});

test('host-specific group settings persist and match whole namespace segments, including subgroups', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'catalog-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'settings.json');
  const settings = await loadProjectFolders(file, temp);
  await settings.setGitLabGroups([host + '/Design/', host + '/design', 'other.example/team']);
  await assert.rejects(settings.setGitLabGroups(['invalid']), /host\/group/);
  const { gitlabGroups } = (await loadProjectFolders(file, temp)).read();
  assert.deepEqual(gitlabGroups, [host + '/design', 'other.example/team']);
  const mock = mockGitLab(url => url.searchParams.get('page') === '1' ? full :
    [raw('design/sub/docs'), raw('designs/skip'), raw('design/ok')]);
  const catalog = catalogFor(mock);
  const first = await catalog.load({}, gitlabGroups);
  assert.equal(first.projects.length, 0);
  assert.equal(first.hasMore, true);
  const next = await catalog.load({ action: 'more' }, gitlabGroups);
  assert.deepEqual(next.projects.map(p => p.name), ['design/sub/docs', 'design/ok']);
  assert.equal((await catalog.load({}, [])).projects.length, 100);
  assert.equal(await catalog.lookup(next.projects[0].id, gitlabGroups), null);
});

test('cache coalesces requests, isolates searches, expires and refreshes without losing a good result', async () => {
  let now = 100;
  let fail = false;
  const mock = mockGitLab(url => {
    if (fail) throw new Error();
    return [raw('team/' + (url.searchParams.get('search') || 'base'))];
  });
  const catalog = catalogFor(mock, () => now);
  const [first, same] = await Promise.all([catalog.load(), catalog.load()]);
  assert.deepEqual(first, same);
  assert.equal(mock.calls.length, 1);
  assert.equal((await catalog.load({ query: 'docs' })).projects[0].name, 'team/docs');
  assert.equal((await catalog.load()).fetchedAt, 100);
  assert.equal(mock.calls.length, 2);
  now += 300000;
  assert.equal((await catalog.load()).fetchedAt, now);
  assert.equal(mock.calls.length, 3);
  fail = true;
  const stale = await catalog.load({ action: 'refresh' });
  assert.equal(mock.calls.length, 4);
  assert.ok(stale.error);
  assert.deepEqual(stale.projects, first.projects);
  const unavailable = await catalog.load({ query: 'missing' });
  assert.match(unavailable.error, /Couldn’t load/);
  assert.equal(unavailable.projects, undefined);
  catalog.clear();
  assert.equal(await catalog.lookup(first.projects[0].id), null);
});

test('size request is separate and uses the selected, validated project path', async () => {
  const mock = mockGitLab(url => url.pathname === '/projects' ? [raw('team/sub/docs')] :
    { ...raw('team/sub/docs'), statistics: { repository_size: 42 } });
  const catalog = catalogFor(mock);
  const { projects } = await catalog.load();
  assert.equal(projects[0].bytes, null);
  const { project, source } = await catalog.lookup(projects[0].id);
  assert.equal(await source.size(project), 42);
  assert.equal(mock.calls[1].url.pathname, '/projects/team%2Fsub%2Fdocs');
  assert.equal(mock.calls[1].url.searchParams.get('statistics'), 'true');
});

test('GitHub pages through affiliated repositories, keeps sizes and retries failed pages', async () => {
  const { connectGitHub } = require('../packages/macos/github-projects.cjs');
  const pages = [];
  const run = async (...args) => {
    const url = new URL(args[3], 'https://github.com');
    if (url.pathname === '/user') return '{"id":5}';
    pages.push(url);
    if (pages.length === 2) throw new Error();
    const length = pages.length === 1 ? 100 : 0;
    return JSON.stringify(Array.from({ length }, (_, i) => ({ full_name: 'Org/Repo' + i, size: 2 })));
  };
  const catalog = createCatalog(() => connectGitHub({ run }));
  const first = await catalog.load();
  assert.equal(first.projects[0].bytes, 2048);
  assert.equal(first.projects[0].id, 'org/repo0');
  assert.equal(pages[0].searchParams.get('affiliation'), 'owner,collaborator,organization_member');
  assert.ok((await catalog.load({ action: 'more' })).error);
  const last = await catalog.load({ action: 'more' });
  assert.equal(last.projects.length, 100);
  assert.equal(last.hasMore, false);
  assert.deepEqual(pages.map(url => url.searchParams.get('page')), ['1', '2', '2']);
});

test('switching CLI accounts invalidates old clone targets and outstanding searches', async () => {
  let account = 1;
  const waiting = Promise.withResolvers();
  const started = Promise.withResolvers();
  const catalog = createCatalog(async () => ({
    identity: [host, account],
    async load({ query }) {
      if (query === 'slow') {
        started.resolve();
        await waiting.promise;
      }
      return { projects: [{ id: String(account) }], hasMore: false };
    }
  }));
  const first = await catalog.load();
  const slow = catalog.load({ query: 'slow' });
  await started.promise;
  account = 2;
  assert.equal(await catalog.lookup('1'), null);
  const next = await catalog.load();
  assert.notEqual(first.generation, next.generation);
  assert.equal(next.projects[0].id, '2');
  waiting.resolve();
  await assert.rejects(slow, /Catalog changed/);
  assert.equal(await catalog.lookup('1'), null);
});

test('a late page cannot overwrite a manual refresh of the same search', async () => {
  const started = Promise.withResolvers();
  const waiting = Promise.withResolvers();
  let label = 'first';
  const mock = mockGitLab(async url => {
    if (url.searchParams.get('page') === '2') {
      started.resolve();
      await waiting.promise;
      return [raw('team/obsolete')];
    }
    return label === 'first' ? full : [raw('team/fresh')];
  });
  const catalog = catalogFor(mock);
  await catalog.load();
  const more = catalog.load({ action: 'more' });
  await started.promise;
  label = 'fresh';
  await catalog.load({ action: 'refresh' });
  waiting.resolve();
  await more;
  const current = await catalog.load();
  assert.equal(current.projects.length, 1);
  assert.equal(current.projects[0].name, 'team/fresh');
});

test('GitLab keeps CLI installation and sign-in instructions on connection failures', async () => {
  const fail = async error => connectGitLab({ env: { GITLAB_HOST: host }, run: async () => { throw error; } });
  await assert.rejects(fail({ code: 'ENOENT' }), /Install the GitLab CLI/);
  await assert.rejects(fail({ stderr: '401 Unauthorized' }), /glab auth login/);
});

test('GitHub organization preferences persist separately from GitLab groups and can be cleared', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'organizations-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'settings.json');
  const settings = await loadProjectFolders(file, temp);
  await settings.setGitLabGroups([host + '/team']);
  await settings.setGitHubOrganizations([' Design ', 'design', 'Web-Tools']);
  for (const invalid of [['org/name'], ['-invalid'], ['two words'], [null], 'team']) {
    await assert.rejects(settings.setGitHubOrganizations(invalid), /organization/i);
  }
  const reopened = await loadProjectFolders(file, temp);
  assert.deepEqual(reopened.read().githubOrganizations, ['design', 'web-tools']);
  assert.deepEqual(reopened.read().gitlabGroups, [host + '/team']);
  await reopened.setGitHubOrganizations([]);
  assert.deepEqual((await loadProjectFolders(file, temp)).read().githubOrganizations, []);
});

test('GitHub filters exact organizations and reuses affiliated pages for independent searches', async () => {
  const { connectGitHub } = require('../packages/macos/github-projects.cjs');
  const pages = [];
  const row = (full_name, type = 'Organization') => ({
    full_name, owner: { type, login: full_name.split('/')[0] }, size: 2
  });
  const first = Array.from({ length: 100 }, (_, i) => row('StudioLabs/Project-' + i));
  const last = [{ ...row('Studio/Manual'), description: 'Release notes' }, row('Person/Manual', 'User'), row('Tools/Docs')];
  const run = async (...args) => {
    if (args[3] === 'user') return '{"id":7}';
    const url = new URL(args[3], 'https://github.com');
    const page = Number(url.searchParams.get('page'));
    pages.push(page);
    return JSON.stringify(page === 1 ? first : last);
  };
  const catalog = createCatalog(() => connectGitHub({ run }));
  const groups = ['studio', 'tools', 'person'];
  const start = await catalog.load({}, groups);
  assert.equal(start.projects.length, 0);
  assert.equal(start.hasMore, true);
  const hits = await catalog.load({ action: 'more', query: 'STUDio/man' }, groups);
  assert.deepEqual(hits.projects.map(p => p.name), ['Studio/Manual']);
  assert.equal(hits.hasMore, false);
  const description = await catalog.load({ query: 'Studio   RELEASE' }, groups);
  assert.deepEqual(description.projects.map(p => p.name), ['Studio/Manual']);
  assert.equal(description.projects[0].description, undefined);
  assert.equal((await catalog.load({ query: 'docs' }, groups)).projects[0].name, 'Tools/Docs');
  assert.equal((await catalog.load({}, groups)).projects.length, 2);
  assert.deepEqual(pages, [1, 2]);
  assert.equal(await catalog.lookup('studiolabs/project-1', groups), null);
  assert.equal(await catalog.lookup('person/manual', groups), null);
  assert.ok(await catalog.lookup('studio/manual', groups));
  assert.equal((await catalog.load({ query: 'Project-9' })).projects.length, 11);
  assert.equal(await catalog.lookup('studio/manual', groups), null);
});

test('the same query after switching accounts never joins the previous account’s request', async () => {
  const started = Promise.withResolvers();
  const waiting = Promise.withResolvers();
  let account = 1;
  const catalog = createCatalog(async () => {
    const id = account;
    return {
      identity: [host, id],
      async load() {
        if (id === 1) {
          started.resolve();
          await waiting.promise;
        }
        return { projects: [{ id: String(id) }], hasMore: false };
      }
    };
  });
  const first = catalog.load();
  await started.promise;
  account = 2;
  const second = catalog.load();
  waiting.resolve();
  const [, next] = await Promise.allSettled([first, second]);
  assert.equal(next.status, 'fulfilled');
  assert.deepEqual(next.value.projects.map(p => p.id), ['2']);
  assert.equal(await catalog.lookup('1'), null);
});

test('load more restarts an expired list instead of merging pages from different snapshots', async () => {
  let now = 0;
  const mock = mockGitLab(() => now ? [raw('team/fresh')] : full);
  const catalog = catalogFor(mock, () => now);
  await catalog.load();
  now += 600000;
  const result = await catalog.load({ action: 'more' });
  assert.equal(result.projects.length, 1);
  assert.equal(result.projects[0].name, 'team/fresh');
  assert.equal(mock.calls[1].url.searchParams.get('page'), '1');
});

test('GitLab filters normalize the default HTTPS port and exclude personal namespaces', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'gitlab-groups-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const settings = await loadProjectFolders(path.join(temp, 'settings.json'), temp);
  await settings.setGitLabGroups([host + ':443/team', host + '/alex']);
  const mock = mockGitLab(() => [
    { ...raw('team/docs'), namespace: { kind: 'group' } },
    { ...raw('alex/personal'), namespace: { kind: 'user' } },
    raw('other/skip')
  ]);
  const catalog = catalogFor(mock);
  const result = await catalog.load({}, settings.read().gitlabGroups);
  assert.deepEqual(result.projects.map(p => p.name), ['team/docs']);
  assert.equal((await catalog.load({}, [])).projects.length, 3);
});

test('GitLab clone lookup uses the project from the selected search', async () => {
  const mock = mockGitLab(url => [{
    ...raw('team/docs'),
    http_url_to_repo: url.searchParams.has('search') ? 'https://new.example.org/team/docs.git' : raw('team/docs').http_url_to_repo
  }]);
  const catalog = catalogFor(mock);
  const first = await catalog.load();
  const search = await catalog.load({ query: 'docs' });
  const found = await catalog.lookup(search.projects[0].id, [], 'docs');
  assert.equal(found.project.url, 'https://new.example.org/team/docs.git');
  assert.equal((await catalog.lookup(first.projects[0].id)).project.url, raw('team/docs').http_url_to_repo);
});
