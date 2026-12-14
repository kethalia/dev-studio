const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const { library } = require('../packages/knowledge/library.cjs');
const { analyze } = require('../packages/knowledge/providers.cjs');
const { plan } = require('../packages/knowledge/index.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'knowledge test '));
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()));
    await fs.rm(root, { force: true, recursive: true });
  });
  const directory = path.join(root, 'work repo');
  await fs.mkdir(directory);
  const git = async (...args) => (await exec('git', args, { cwd: directory })).stdout.trim();
  const write = (name, value) => fs.writeFile(path.join(directory, name), value);
  await git('init', '-b', 'main');
  await git('config', 'user.name', 'Engineer');
  await git('config', 'user.email', 'eng@example.org');
  const commit = async subject => {
    await git('add', '.');
    await git('commit', '-m', subject);
    return git('rev-parse', 'HEAD');
  };
  await write('main.ts', "const value = 'stable'\nconst password = 'hidden'\n");
  await write('.env', 'DO_NOT_SEND');
  await write('credentials.ts', 'PRIVATE_FILE');
  await write('package.json', '{"name":"@team/site","dependencies":{"@team/shared":"^1"}}');
  await fs.symlink('.env', path.join(directory, 'linked.ts'));
  const hash = await commit('First commit');
  const repo = { branch: 'main', directory };
  const make = run => {
    const client = library(path.join(root, 'knowledge'), () => [repo], run);
    clients.push(client);
    return client;
  };
  const client = make();
  const action = (name, options) => client.execute(name, directory, options);
  return { root, git, repo, commit, write, hash, action, client, make };
}

function parseEvidence(packet) {
  return JSON.parse(packet.prompt.split('BEGIN EVIDENCE\n').at(-1).split('\nEND EVIDENCE')[0]);
}

function answer(packet, patch = {}) {
  const data = parseEvidence(packet);
  return JSON.stringify({
    revision: packet.hash, overview: 'Site', changes: data.commits.map(({ hash }) => ({ hash, impact: 'Updated' })),
    sections: [{ topic: 'Architecture', basis: 'observed', title: 'Entry', body: 'Run', path: 'main.ts', line: 1 }],
    ...patch
  });
}

test('Knowledge scans only known projects and committed eligible regular files, preserving dirty edits', async t => {
  const { action, hash, write, git, client, repo } = await fixture(t);
  await assert.rejects(client.execute('scan', '/tmp'), /no longer/);
  await write('main.ts', 'dirty work');
  const before = await git('status', '--porcelain');
  const entry = await action('scan');
  assert.equal(entry.hash, hash);
  assert.deepEqual(entry.packages[0].dependencies, ['@team/shared']);
  assert.equal(entry.eligible, 2);
  assert.equal((await action('scan')).scannedAt, entry.scannedAt);
  const preview = await action('prepare');
  assert.match(preview.prompt, /stable/);
  assert.doesNotMatch(preview.prompt, /dirty work|DO_NOT_SEND|PRIVATE_FILE|hidden|linked\.ts/);
  assert.equal(await git('status', '--porcelain'), before);
  await assert.rejects(action('prepare', { selected: ['../outside.ts'] }), /selected files/);
  await assert.rejects(action('submit', { id: preview.id, provider: 'chat', response: answer(preview) }), /fresh preview/);
  const manual = await action('prepare', { selected: ['main.ts'] });
  assert.equal(client.pending(repo.directory, manual.id), manual.prompt);
  assert.doesNotMatch(manual.prompt, /@team\/shared/);
});

test('only validated, pinned reports advance the checkpoint and each commit receives an impact', async t => {
  const { action, commit, write, hash, make, repo } = await fixture(t);
  await action('scan');
  const initial = await action('prepare');
  const submit = (packet, patch) => action('submit', { provider: 'chat', id: packet.id, response: answer(packet, patch) });
  await assert.rejects(submit(initial, { revision: 'wrong' }), /incomplete/);
  await assert.rejects(submit(initial, { sections: [{ path: '.env', line: 1 }] }), /incomplete/);
  const baseline = await submit(initial);
  assert.equal(baseline.report.hash, hash);
  const excerpt = await action('source', { hash, name: 'main.ts', line: 1 });
  assert.match(excerpt.lines[0], /stable/);
  await assert.rejects(action('source', { hash, name: '.env', line: 1 }), /reference/);
  await write('main.ts', 'export const value = 2;');
  const second = await commit('Change value');
  await write('main.ts', 'export const value = 3;');
  const third = await commit('Change again');
  assert.equal((await action('scan')).next.pending, 2);
  const limited = await action('prepare', { selected: ['package.json'] });
  assert.doesNotMatch(limited.prompt, /export const value/);
  const packet = await action('prepare');
  assert.equal(packet.mode, 'changes');
  assert.match(packet.prompt, /Change value/);
  await assert.rejects(submit(packet, { changes: [] }), /incomplete/);
  assert.equal((await make().list())[repo.directory].report.hash, hash);
  const changed = await submit(packet);
  assert.deepEqual(changed.report.changes.map(c => c.hash), [second, third]);
  assert.equal(changed.ledger.length, 2);
  assert.equal(changed.next.pending, 0);
  const question = await action('prepare', { question: 'Where is value set?' });
  const result = await submit(question);
  assert.equal(result.questions.length, 1);
  assert.equal(result.report.hash, third);
  assert.equal(result.ledger.length, 2);
  await action('forget');
  assert.deepEqual(await make().list(), {});
});

test('review batches respect first-parent ordering, changed HEAD, branch switches and rewritten histories', async t => {
  const { action, repo, git, hash, make } = await fixture(t);
  await action('scan');
  const submit = packet => action('submit', { id: packet.id, provider: 'chat', response: answer(packet) });
  await submit(await action('prepare'));
  const packet = await action('prepare');
  for (let i = 1; i <= 14; i++) await git('commit', '--allow-empty', '-m', 'Commit ' + i);
  const head = await git('rev-parse', 'HEAD');
  await assert.rejects(submit(packet), /project changed/);
  const next = await plan(repo.directory, hash, head);
  assert.equal(next.remaining, 2);
  assert.equal(next.commits.length, 12);
  assert.equal(next.commits[0].subject, 'Commit 1');
  assert.equal(next.commits[11].hash, next.target);
  assert.equal((await plan(repo.directory, head, hash)).mode, 'reset');
  await action('scan');
  const partial = await submit(await action('prepare'));
  assert.equal(partial.hash, head);
  assert.equal(partial.report.hash, await git('rev-parse', 'HEAD~2'));
  assert.equal(partial.next.pending, 2);
  await submit(await action('prepare', { question: 'What is the current value?' }));
  const reopened = (await make().list())[repo.directory];
  assert.equal(reopened.questions[0].hash, head);
  assert.equal(reopened.report.hash, partial.report.hash);
  assert.equal(reopened.ledger.length, 2);
  const caughtUp = await submit(await action('prepare'));
  assert.equal(caughtUp.report.hash, head);
  assert.equal(caughtUp.next.pending, 0);
  assert.deepEqual(caughtUp.report.changes.map(c => c.subject), ['Commit 13', 'Commit 14']);
  await git('checkout', '-b', 'feature');
  await assert.rejects(action('scan'), /branch changed/);
});

test('CLI adapters use an isolated directory and stdin, reject unknown providers and suppress private diagnostics', async t => {
  const { root } = await fixture(t);
  const env = { ...process.env, PATH: root + ':' + process.env.PATH };
  const prompt = 'private input; $HOME';
  for (const name of ['claude', 'codex']) {
    await fs.writeFile(path.join(root, name), `#!/bin/sh
case "$1" in
--version) echo test;;
auth) echo '{"loggedIn":true}';;
login) echo 'Logged in';;
*) echo "$PWD"; echo "$@"; cat;;
esac`, { mode: 0o700 });
    const output = await analyze(name, prompt, new AbortController().signal, env);
    assert.ok(output.includes('studio-analysis-'));
    assert.equal(output.split(prompt).length, 2);
    assert.ok(output.trimEnd().endsWith(prompt));
    assert.match(output, name === 'codex' ? /--sandbox read-only/ : /--tools .*--permission-mode dontAsk/);
    await fs.access(output.split('\n')[0]).then(() => assert.fail('Temporary directory retained'), () => {});
  }
  await assert.rejects(analyze('bash', prompt, new AbortController().signal, env), /Choose/);
  await fs.writeFile(path.join(root, 'codex'), '#!/bin/sh\nif [ "$1" = exec ]; then cat >&2; exit 1; fi\n', { mode: 0o700 });
  await assert.rejects(analyze('codex', prompt, new AbortController().signal, env), e => !e.message.includes(prompt));
});

test('cancellation and malformed provider replies leave the last report in place', async t => {
  const { repo, action, make, hash } = await fixture(t);
  await action('scan');
  const packet = await action('prepare');
  await action('submit', { id: packet.id, provider: 'chat', response: answer(packet) });
  const running = Promise.withResolvers();
  const client = make(async (name, prompt, signal) => {
    running.resolve();
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('Stopped'))));
  });
  const review = await client.execute('prepare', repo.directory);
  const job = client.execute('submit', repo.directory, { id: review.id, provider: 'codex' });
  await running.promise;
  await assert.rejects(client.execute('scan', repo.directory), /Wait/);
  client.cancel();
  await assert.rejects(job, /Stopped/);
  assert.equal((await client.list())[repo.directory].report.hash, hash);
});

test('merge commits capture the integrated delta once without advancing on invalid claims', async t => {
  const { action, write, git, commit } = await fixture(t);
  await action('scan');
  const first = await action('prepare');
  await action('submit', { provider: 'chat', id: first.id, response: answer(first) });
  await git('checkout', '-b', 'feature');
  await write('feature.ts', 'export function showTrips() {}');
  await commit('Add a feature');
  await git('checkout', 'main');
  await git('merge', '--no-ff', 'feature', '-m', 'Integrate trips');
  const index = await action('scan');
  assert.equal(index.next.pending, 1);
  const packet = await action('prepare');
  assert.equal(packet.count, 1);
  assert.match(packet.prompt, /Integrate trips/);
  assert.match(packet.prompt, /feature.ts/);
  const data = JSON.parse(answer(packet));
  data.sections[0].line = 9000;
  await assert.rejects(action('submit', { provider: 'chat', id: packet.id, response: JSON.stringify(data) }), /incomplete/);
});

test('change previews exclude oversized and symlink contents even when the final file is eligible', async t => {
  const { action, write, repo, commit } = await fixture(t);
  await action('scan');
  const first = await action('prepare');
  await action('submit', { provider: 'chat', id: first.id, response: answer(first) });

  const large = ['a.ts', 'b.ts', 'c.ts'];
  for (const name of large) await write(name, 'OVERSIZED_SAMPLE\n' + 'x'.repeat(200000));
  await write('main.ts', 'export const publicChange = true;');
  await commit('Add large file and edit the entry point');
  await fs.unlink(path.join(repo.directory, 'linked.ts'));
  await write('linked.ts', 'export const ordinary = true;');
  for (const name of large) await write(name, 'export const small = true;');
  await commit('Replace large file and link with regular source');

  await action('scan');
  const packet = await action('prepare');
  const { commits } = parseEvidence(packet);
  assert.doesNotMatch(packet.prompt, /OVERSIZED_SAMPLE|\.env/);
  assert.match(commits[0].patch, /publicChange/);
  assert.match(packet.prompt, /ordinary/);
  assert.match(packet.prompt, /small/);
});

async function pilotFile(root, repo, record) {
  const { createHash } = require('node:crypto');
  const id = createHash('sha256').update(JSON.stringify([repo.directory, repo.branch, repo.remoteKey])).digest('hex');
  const folder = path.join(root, 'knowledge');
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, id + '.json');
  await fs.writeFile(file, JSON.stringify(record), { mode: 0o600 });
  return file;
}

test('SQLite imports a pilot record once, preserves the file and keeps cleared data cleared', async t => {
  const { root, repo, hash, action, make, commit, write } = await fixture(t);
  const { indexProject } = require('../packages/knowledge/index.cjs');
  const scan = await indexProject(repo);
  const sample = { hash, mode: 'baseline', provider: 'chat', date: 1, overview: 'Site', changes: [] };
  const report = { ...sample, sections: [{ topic: 'Architecture', basis: 'observed', title: 'Entry',
    body: 'Run', path: 'main.ts', line: 1 }], coverage: 1 };
  const original = { ...scan, branch: repo.branch, report, ledger: [sample], questions: [{ ...report, question: 'Where?' }] };
  const file = await pilotFile(root, repo, original);
  const saved = await fs.readFile(file);
  const migrated = (await make().list())[repo.directory];
  assert.deepEqual(migrated.questions, original.questions);
  assert.deepEqual(migrated.report, report);
  assert.equal(migrated.ledger.length, 1);
  assert.equal((await fs.stat(path.join(root, 'knowledge', 'library.sqlite'))).mode & 0o777, 0o600);
  await write('main.ts', 'const value = 2;');
  const next = await commit('Edit');
  const updated = await action('scan');
  assert.equal(updated.hash, next);
  assert.equal(updated.report.hash, hash);
  const packet = await action('prepare');
  await action('submit', { id: packet.id, provider: 'chat', response: answer(packet) });
  const reopened = (await make().list())[repo.directory];
  assert.equal(reopened.ledger.length, 2);
  assert.equal(reopened.report.hash, next);
  assert.equal(reopened.commits[0].impact, 'Updated');
  assert.deepEqual(await fs.readFile(file), saved);
  await action('forget');
  assert.deepEqual(await make().list(), {});
  assert.deepEqual(await fs.readFile(file), saved);
  assert.equal((await action('scan')).ledger.length, 0);
});

test('a malformed pilot file is recoverable without silently overwriting the original', async t => {
  const { root, repo, action } = await fixture(t);
  const file = await pilotFile(root, repo, { hash: 'incomplete' });
  await assert.rejects(action('scan'), /import/i);
  assert.equal(await fs.readFile(file, 'utf8'), '{"hash":"incomplete"}');
  const { indexProject } = require('../packages/knowledge/index.cjs');
  const valid = { ...await indexProject(repo), branch: repo.branch, ledger: [], questions: [] };
  await pilotFile(root, repo, { ...valid, packages: [null] });
  await assert.rejects(action('scan'), /import/i);
  await pilotFile(root, repo, { ...valid, ledger: [{ hash: valid.hash, changes: [] }] });
  await assert.rejects(action('scan'), /import/i);
  await pilotFile(root, repo, valid);
  assert.equal((await action('scan')).scannedAt, valid.scannedAt);
});

test('a checkout change during provider analysis leaves the guide and ledger untouched', async t => {
  const { action, make, repo, git } = await fixture(t);
  await action('scan');
  const client = make(async () => {
    await git('commit', '--allow-empty', '-m', 'Advance while analyzing');
    return answer(packet);
  });
  const packet = await client.execute('prepare', repo.directory);
  await assert.rejects(client.execute('submit', repo.directory, { provider: 'codex', id: packet.id }), /changed/);
  const record = (await client.list())[repo.directory];
  assert.equal(record.report, undefined);
  assert.equal(record.ledgerTotal, 0);
});

test('a stale preview cannot resurrect a cleared library or overwrite a second writer', async t => {
  const { action, make, repo } = await fixture(t);
  const other = make();
  await action('scan');
  const stale = await action('prepare');
  const fresh = await other.execute('prepare', repo.directory);
  await other.execute('submit', repo.directory, { provider: 'chat', id: fresh.id, response: answer(fresh, { overview: 'New' }) });
  await assert.rejects(action('submit', { id: stale.id, provider: 'chat', response: answer(stale) }), /changed/);
  const again = await action('prepare');
  await other.execute('forget', repo.directory);
  await assert.rejects(action('submit', { id: again.id, provider: 'chat', response: answer(again) }), /changed/);
  assert.deepEqual(await make().list(), {});
});

test('versioned reports use the scan, keep the guide checkpoint and validate the selected topic', async t => {
  const { action, hash, commit, write, make, repo } = await fixture(t);
  await action('scan');
  const first = await action('prepare');
  await action('submit', { id: first.id, provider: 'chat', response: answer(first) });
  await write('main.ts', 'const price = 3;\nexport const total = price * 2;');
  const head = await commit('New price');
  await action('scan');
  await assert.rejects(action('prepare', { skill: 'unknown' }), /report/);
  for (const [skill, topic] of [['architecture', 'Architecture'], ['flow', 'Data'], ['health', 'Testing']]) {
    const packet = await action('prepare', { skill, selected: ['main.ts'] });
    assert.equal(packet.hash, head);
    assert.deepEqual(parseEvidence(packet).commits, []);
    assert.equal(packet.skill, skill);
    assert.equal(packet.version, 1);
    assert.ok(packet.prompt.includes(skill + ' v1'));
    const send = topic => action('submit', { id: packet.id, provider: 'chat', response: answer(packet, {
      sections: [{ topic, path: 'main.ts', line: 2, title: 'Total', body: 'Uses price.', basis: 'observed' }]
    }) });
    await assert.rejects(send('Answer'), /incomplete/);
    const saved = await send(topic);
    assert.equal(saved.reports[skill].hash, head);
    assert.equal(saved.reports[skill].version, 1);
    assert.equal(saved.report.hash, hash);
    assert.equal(saved.next.pending, 1);
    assert.equal(saved.ledger[0].skill, skill);
  }
  const record = (await make().list())[repo.directory];
  assert.equal(Object.keys(record.reports).length, 3);
  assert.match((await action('source', { hash: head, name: 'main.ts', line: 2 })).lines[1], /price/);
  assert.equal((await action('prepare')).count, 1);
});

test('analysis history is paged without losing older commit impacts', async t => {
  const { root, repo, hash, action } = await fixture(t);
  const { indexProject } = require('../packages/knowledge/index.cjs');
  const ledger = Array.from({ length: 83 }, (_, i) => ({
    hash, provider: 'chat', date: 100 - i, mode: 'refresh', overview: 'Entry ' + i,
    changes: i === 82 ? [{ hash, date: 1, subject: 'Initial', impact: 'Older impact' }] : []
  }));
  await pilotFile(root, repo, { ...await indexProject(repo), branch: repo.branch, ledger, questions: [] });
  const result = await action('scan');
  assert.equal(result.ledger.length, 40);
  assert.equal(result.ledgerTotal, 83);
  assert.equal(result.commits[0].impact, 'Older impact');
  assert.equal((await action('history', { skip: 0 }))[0].impact, 'Older impact');
  assert.equal((await action('ledger', { skip: 40 }))[0].overview, 'Entry 40');
  assert.equal((await action('ledger', { skip: 80 })).length, 3);
});
