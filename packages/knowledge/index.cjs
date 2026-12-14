const { skills } = require('./skills.cjs');
const { git } = require('../macos/git.cjs');
const path = require('node:path').posix;

const source = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|java|kt|scala|swift|m|cs|php|c|cpp|h|vue|svelte|sql|graphql|gql|prisma|proto|mdx?|toml|gradle|exs?|dart|sh|css|scss)$/i;
const manifest = /(^|\/)(?:readme(?:\.\w+)?|package\.json|pom\.xml|cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt|gemfile|dockerfile|tsconfig\.json|composer\.json)$/i;
const excluded = /(^|\/)(?:\.|node_modules\/|dist\/|out\/|vendor\/|coverage\/|generated\/|build\/|target\/|__snapshots__\/|.*(?:secret|credential|private[-_]?key|password|\.min\.|\.generated\.|\.lock$))/i;

function redact(text) {
  return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '[private key removed]')
    .replace(/(?:gh[pousr]_|github_pat_|glpat-|sk-|xox[baprs]-|AKIA)[a-zA-Z0-9_-]{12,}/g, '[token removed]')
    .replace(/(\w+:\/\/)[^\s/@]+@/g, '$1[removed]@')
    .replace(/^.*(?:password|passwd|secret|access[_-]?key|api[_-]?key|token|authorization)\s*["']?\s*[:=].*$/gim, '[sensitive line removed]');
}

async function revision(repo) {
  const branch = await git(repo.directory, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => null);
  if (!branch) throw new Error('This project needs a first commit before scanning.');
  if (branch !== (repo.branch === '(detached)' ? 'HEAD' : repo.branch)) throw new Error('The branch changed. Refresh Projects first.');
  return git(repo.directory, 'rev-parse', '--verify', 'HEAD^{commit}');
}

function sourceEntry(record) {
  const match = record.match(/^100(?:644|755) blob ([a-f0-9]+)\s+(\d+)\t([^\x00-\x1f]+)$/);
  if (!match) return null;
  const [, oid, size, name] = match;
  if (+size > 200000 || excluded.test(name) || !(source.test(name) || manifest.test(name))) return null;
  return { name, oid, size: +size };
}

async function inventory(directory, hash) {
  const output = await git(directory, 'ls-tree', '-r', '-l', '-z', hash);
  const files = [];
  let total = 0;
  for (const record of output.split('\0')) {
    if (!record) continue;
    total++;
    const file = sourceEntry(record);
    if (file) files.push(file);
  }
  return { files, total };
}

// A path can change size or type more than once in a review batch.
async function patchFiles(directory, hash, names) {
  if (!names.length) return [];
  const allowed = new Set(names);
  for (const ref of [hash + '^1', hash]) {
    const tree = await git(directory, '--literal-pathspecs', 'ls-tree', '-l', '-z', ref, '--', ...names);
    for (const row of tree.split('\0')) {
      if (row && !sourceEntry(row)) allowed.delete(row.slice(row.indexOf('\t') + 1));
    }
  }
  return [...allowed].slice(0, 3);
}

async function readFile(directory, file) {
  const text = await git(directory, 'cat-file', 'blob', file.oid);
  if (text.includes('\0') || /-----BEGIN [^-]*PRIVATE KEY-----/.test(text)) return '';
  return text.split('\n').map(line => redact(line.slice(0, 720)).slice(0, 360)).join('\n');
}

function prioritize(files, changed = new Set()) {
  function rank({ name }) {
    return (changed.has(name) ? -100 : 0) + (manifest.test(name) ? -50 :
      /(^|\/)(?:app|main|index|server|entry|routes?|schema)\./i.test(name) ? -25 :
        /test|spec|\.css$/i.test(name) ? 20 : 0) + name.split('/').length;
  }
  return [...files].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

async function history(directory, range, skip = 0, count = 40) {
  const log = await git(directory, 'log', '--first-parent', '--no-decorate', '--no-show-signature',
    '--format=%H%x09%ct%x09%s', '--skip=' + skip, '-n', String(count), range);
  return log.split('\n').filter(Boolean).map(row => {
    const [hash, date, ...subject] = row.split('\t');
    return { hash, date: Number(date) * 1000, subject: redact(subject.join(' ')).slice(0, 220) };
  });
}

// Walk the integration branch in order. A merge represents its net changes against parent one.
async function plan(directory, base, head) {
  if (!base || base === head) return { target: head, mode: base ? 'refresh' : 'baseline', commits: [], remaining: 0 };
  const index = Number(await git(directory, 'rev-list', '--first-parent', '--count', base + '..' + head).catch(() => -1));
  const ancestor = index > 0 && await git(directory, 'rev-parse', '--verify', head + '~' + index).catch(() => null);
  if (ancestor !== base) return { target: head, mode: 'reset', commits: [], remaining: 0 };
  const remaining = Math.max(0, index - 12);
  const target = remaining ? await git(directory, 'rev-parse', '--verify', head + '~' + remaining) : head;
  const commits = (await history(directory, base + '..' + target, 0, 12)).reverse();
  if (commits.length !== index - remaining) throw new Error('History changed during the scan. Please rescan.');
  return { target, mode: 'changes', commits, remaining };
}

async function indexProject(repo, previous) {
  const hash = await revision(repo);
  const next = await plan(repo.directory, previous?.report?.hash, hash);
  const { files, total } = await inventory(repo.directory, hash);
  const types = new Map();
  for (const file of files) {
    const type = path.extname(file.name).slice(1) || 'other';
    types.set(type, (types.get(type) || 0) + 1);
  }
  const packages = [];
  const samples = prioritize(files).filter(f => /(^|\/)package\.json$/i.test(f.name)).slice(0, 30);
  for (const file of samples) {
    try {
      const data = JSON.parse(await git(repo.directory, 'cat-file', 'blob', file.oid));
      const dependencies = Object.keys({ ...data.dependencies, ...data.peerDependencies }).filter(n => /^[@\w./-]+$/.test(n));
      packages.push({ name: typeof data.name === 'string' ? data.name : file.name, file: file.name, dependencies });
    } catch { /* Invalid package metadata cannot establish dependency links. */ }
  }
  const commits = await history(repo.directory, hash);
  const rewrites = previous?.hash && previous.hash !== hash &&
    !await git(repo.directory, 'merge-base', '--is-ancestor', previous.hash, hash).then(() => true, () => false);
  return { hash, total, eligible: files.length, packages, commits, rewritten: Boolean(rewrites),
    types: [...types].sort((a, b) => b[1] - a[1]).slice(0, 8), scannedAt: Date.now(),
    next: { mode: next.mode, pending: next.commits.length + next.remaining } };
}

async function evidence(repo, record, skill, selected) {
  const directory = repo.directory;
  const previous = record.report;
  const next = await plan(directory, skill === 'guide' ? previous?.hash : null, record.hash);
  const { files } = await inventory(directory, next.target);
  const changed = new Set();
  const eligible = new Set(files.map(file => file.name));
  for (const commit of next.commits) {
    const paths = (await git(directory, 'diff', '--name-only', '--no-renames', '--no-ext-diff', '-z',
      commit.hash + '^1', commit.hash, '--')).split('\0').filter(Boolean);
    const allowed = paths.filter(name => (!selected || selected.includes(name)) && !excluded.test(name) && (source.test(name) || manifest.test(name)));
    for (const name of allowed) changed.add(name);
    commit.files = allowed.slice(0, 24);
    commit.omitted = paths.length - commit.files.length;
    // Include bounded change evidence, including deleted lines, from eligible small blobs only.
    const names = await patchFiles(directory, commit.hash, commit.files.filter(name => eligible.has(name)));
    if (names.length) {
      const patch = await git(directory, '--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv',
        '--no-renames', '-U1', commit.hash + '^1', commit.hash, '--', ...names).catch(() => '');
      if (!/PRIVATE KEY|Binary files/.test(patch)) commit.patch = redact(patch.slice(0, 1600));
    }
  }
  const ranked = prioritize(files, changed);
  const preferred = skills[skill].files;
  if (preferred) {
    // Reserve room for entry points and manifests alongside specialized samples.
    const top = new Set(ranked.filter(file => preferred.test(file.name)).slice(0, 8));
    ranked.sort((a, b) => Number(top.has(b)) - Number(top.has(a)));
  }
  const chosen = selected ? selected.map(name => ranked.find(f => f.name === name)) : ranked.slice(0, 14);
  if (chosen.some(f => !f)) throw new Error('The selected files changed. Prepare a new request.');
  const sources = [];
  let budget = 54000;
  for (const file of chosen) {
    if (budget <= 0) break;
    const contents = await readFile(directory, file);
    if (!contents) continue;
    const text = contents.slice(0, Math.min(budget, Math.floor(54000 / chosen.length)));
    sources.push({ path: file.name, lines: text.split('\n'), truncated: contents.length > text.length });
    budget -= text.length;
  }
  if (!sources.length) throw new Error('No supported source files were found in this commit. Select a different project or file.');
  return { next, skill, sources, choices: ranked.map(f => f.name),
    previous: next.mode === 'changes' ? previous : null };
}

module.exports = { revision, history, indexProject, evidence, readFile, inventory, redact, plan };
