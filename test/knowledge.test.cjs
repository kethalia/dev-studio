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
  t.after(() => fs.rm(root, { force: true, recursive: true }));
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
  const make = run => library(path.join(root, 'knowledge'), () => [repo], run);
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
