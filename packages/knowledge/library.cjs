const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { revision, indexProject, plan, evidence, inventory, readFile, history } = require('./index.cjs');
const { promptFor, parseReport } = require('./report.cjs');
const { analyze } = require('./providers.cjs');

function library(root, projects, run = analyze) {
  let job;
  let review;

  function project(directory) {
    const repo = projects().find(item => item.directory === directory);
    if (!repo) throw new Error('This project is no longer in Projects. Refresh the project list.');
    return repo;
  }

  function location(repo) {
    const id = createHash('sha256').update(JSON.stringify([repo.directory, repo.branch, repo.remoteKey])).digest('hex');
    return path.join(root, id + '.json');
  }

  async function load(repo) {
    try {
      return JSON.parse(await fs.readFile(location(repo), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('The saved project guide could not be read.');
    }
  }

  async function save(repo, entry) {
    const file = location(repo);
    const tmp = file + '.' + randomUUID();
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(tmp, JSON.stringify(entry), { mode: 0o600, flag: 'wx' });
      await fs.rename(tmp, file);
    } finally { await fs.rm(tmp, { force: true }); }
    return entry;
  }

  async function list() {
    const records = {};
    for (const repo of projects()) {
      const entry = await load(repo).catch(() => null);
      if (entry) records[repo.directory] = entry;
    }
    return records;
  }

  async function scan(repo, signal) {
    const record = await load(repo);
    if (record && record.hash === await revision(repo)) return record;
    const index = await indexProject(repo, record);
    signal.throwIfAborted();
    return save(repo, { ...record, ...index, branch: repo.branch, ledger: record?.ledger ?? [], questions: record?.questions ?? [] });
  }

  async function prepare(repo, options) {
    const record = await load(repo);
    const { question = '', selected } = options;
    if (typeof question !== 'string' || question.length > 1000 ||
        (selected !== undefined && (!Array.isArray(selected) || selected.length > 24 ||
        !selected.length || new Set(selected).size !== selected.length))) throw new Error('Check your question and file selection.');
    if (!record || record.hash !== await revision(repo)) throw new Error('The project changed. Scan it before analyzing.');
    const packet = await evidence(repo, record, question.trim(), selected);
    const prompt = promptFor(packet, question.trim());
    const id = randomUUID();
    review = { id, repo, record, packet, prompt, question: question.trim() };
    return { id, prompt, hash: packet.next.target, mode: question.trim() ? 'question' : packet.next.mode,
      count: packet.next.commits.length, remaining: packet.next.remaining, choices: packet.choices,
      selected: packet.sources.map(f => f.path), question: question.trim() };
  }

  function pending(repo, id) {
    if (!review || id !== review.id || location(repo) !== location(review.repo)) throw new Error('Prepare a fresh preview.');
    return review;
  }

  async function submit(repo, options, signal) {
    const { id, provider, response } = options;
    const current = pending(repo, id);
    const { record, packet, prompt, question } = current;
    if (record.hash !== await revision(repo)) throw new Error('The project changed. Scan it and review a new request.');
    const raw = provider === 'chat' ? response : await run(provider, prompt, signal);
    const report = parseReport(raw, packet, provider);
    signal.throwIfAborted();
    if (question) {
      record.questions = [{ ...report, question }, ...record.questions].slice(0, 20);
    } else {
      const next = await plan(repo.directory, report.hash, record.hash);
      record.next = { mode: next.mode, pending: next.remaining + next.commits.length };
      record.report = report;
      record.ledger = [{ hash: report.hash, mode: report.mode, date: report.date, provider,
        overview: report.overview, changes: report.changes }, ...record.ledger];
    }
    signal.throwIfAborted();
    const saved = await save(repo, record);
    review = null;
    return saved;
  }

  async function source(repo, { hash, name, line }) {
    const record = await load(repo);
    const permitted = [record?.report, ...(record?.questions || [])].some(report => report?.hash === hash &&
      report?.sections.some(s => s.path === name && s.line === line));
    if (!permitted) throw new Error('Choose a reference from a saved guide.');
    const file = (await inventory(repo.directory, hash)).files.find(f => f.name === name);
    if (!file) throw new Error('The referenced source is unavailable.');
    const lines = (await readFile(repo.directory, file)).split('\n');
    return { first: Math.max(1, line - 7), lines: lines.slice(Math.max(0, line - 8), line + 7) };
  }

  async function execute(action, directory, options = {}) {
    const repo = project(directory);
    if (job) throw new Error('Wait for the current task to finish.');
    job = new AbortController();
    try {
      switch (action) {
        case 'source': return await source(repo, options);
        case 'history': {
          const record = await load(repo);
          if (!record || !Number.isSafeInteger(options.skip) || options.skip < 0) throw new Error('Scan the project first.');
          return await history(directory, record.hash, options.skip);
        }
        case 'scan': review = null; return await scan(repo, job.signal);
        case 'prepare': review = null; return await prepare(repo, options);
        case 'submit': return await submit(repo, options, job.signal);
        case 'forget': review = null; await fs.rm(location(repo), { force: true }); return null;
        default: throw new Error('Unknown Knowledge action.');
      }
    } finally { job = null; }
  }

  return { execute, list, pending: (directory, id) => pending(project(directory), id).prompt,
    cancel: () => { job?.abort(); review = null; }, busy: () => Boolean(job) };
}

module.exports = { library };
