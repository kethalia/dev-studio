const { randomUUID } = require('node:crypto');
const { store, projectId } = require('./store.cjs');
const { revision, indexProject, plan, evidence, inventory, readFile, history } = require('./index.cjs');
const { promptFor, parseReport } = require('./report.cjs');
const { skills } = require('./skills.cjs');
const { analyze } = require('./providers.cjs');

function library(root, projects, run = analyze) {
  const database = store(root);
  const load = repo => database.request('load', repo);
  let job;
  let review;

  function project(directory) {
    const repo = projects().find(item => item.directory === directory);
    if (!repo) throw new Error('This project is no longer in Projects. Refresh the project list.');
    return repo;
  }

  async function list() {
    const records = {};
    for (const repo of projects()) {
      try {
        const { record } = await load(repo);
        if (record) records[repo.directory] = record;
      } catch (error) {
        records[repo.directory] = { error: error.message };
      }
    }
    return records;
  }

  async function scan(repo, signal) {
    const { token, record } = await load(repo);
    if (record && record.hash === await revision(repo)) return record;
    const index = await indexProject(repo, record);
    signal.throwIfAborted();
    return database.request('save', repo, token, { ...record, ...index, branch: repo.branch, questions: record?.questions ?? [] });
  }

  async function prepare(repo, options) {
    const { token, record } = await load(repo);
    const { question = '', selected } = options;
    if (typeof question !== 'string' || question.length > 1000 ||
        (selected !== undefined && (!Array.isArray(selected) || selected.length > 24 ||
        !selected.length || new Set(selected).size !== selected.length))) throw new Error('Check your question and file selection.');
    const skill = options.skill ?? (question.trim() ? 'question' : 'guide');
    if (typeof skill !== 'string' || !Object.hasOwn(skills, skill) || (skill === 'question') !== Boolean(question.trim())) {
      throw new Error('Choose a supported report or enter a question.');
    }
    if (!record || record.hash !== await revision(repo)) throw new Error('The project changed. Scan it before analyzing.');
    const packet = await evidence(repo, record, skill, selected);
    const prompt = promptFor(packet, question.trim());
    const id = randomUUID();
    review = { id, key: projectId(repo), token, record, packet, prompt, question: question.trim() };
    return { id, prompt, skill, version: skills[skill].version, hash: packet.next.target,
      mode: skill === 'guide' ? packet.next.mode : skill,
      count: packet.next.commits.length, remaining: packet.next.remaining, choices: packet.choices,
      selected: packet.sources.map(f => f.path), question: question.trim() };
  }

  function pending(repo, id) {
    if (!review || id !== review.id || projectId(repo) !== review.key) throw new Error('Prepare a fresh preview.');
    return review;
  }

  async function submit(repo, options, signal) {
    const { id, provider, response } = options;
    const current = pending(repo, id);
    const { token, record, packet, prompt, question } = current;
    if (record.hash !== await revision(repo)) throw new Error('The project changed. Scan it and review a new request.');
    const raw = provider === 'chat' ? response : await run(provider, prompt, signal);
    const report = parseReport(raw, packet, provider);
    signal.throwIfAborted();
    const updated = { ...record };
    if (question) {
      updated.questions = [{ ...report, question }, ...record.questions].slice(0, 20);
    } else if (packet.skill !== 'guide') {
      updated.reports = { ...record.reports, [packet.skill]: report };
    } else {
      const next = await plan(repo.directory, report.hash, record.hash);
      updated.next = { mode: next.mode, pending: next.remaining + next.commits.length };
      updated.report = report;
    }
    signal.throwIfAborted();
    if (record.hash !== await revision(repo) || projectId(project(repo.directory)) !== current.key) {
      throw new Error('The project changed. Scan it and review a new request.');
    }
    signal.throwIfAborted();
    const saved = await database.request('save', repo, token, updated, question ? null : report);
    review = null;
    return saved;
  }

  async function source(repo, { hash, name, line }) {
    const { record } = await load(repo);
    const permitted = [record?.report, ...Object.values(record?.reports ?? {}), ...(record?.questions ?? [])].some(report => report?.hash === hash &&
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
        case 'ledger':
        case 'history': {
          const { record } = await load(repo);
          if (!record || !Number.isSafeInteger(options.skip) || options.skip < 0) throw new Error('Scan the project first.');
          if (action === 'ledger') return await database.request('ledger', repo, options.skip);
          return await database.request('annotate', repo, await history(directory, record.hash, options.skip));
        }
        case 'scan': review = null; return await scan(repo, job.signal);
        case 'prepare': review = null; return await prepare(repo, options);
        case 'submit': return await submit(repo, options, job.signal);
        case 'forget': review = null; return await database.request('forget', repo);
        default: throw new Error('Unknown Knowledge action.');
      }
    } finally { job = null; }
  }

  return { execute, list, close: database.close, pending: (directory, id) => pending(project(directory), id).prompt,
    cancel: () => { job?.abort(); review = null; }, busy: () => Boolean(job) };
}

module.exports = { library };
