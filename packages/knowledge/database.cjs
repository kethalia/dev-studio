// SQLite and legacy JSON parsing run off Electron's main thread.
const { parentPort, workerData: root } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

let db;
class LibraryError extends Error {}

function transaction(work, readOnly = false) {
  db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function open() {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const file = path.join(root, 'library.sqlite');
  fs.closeSync(fs.openSync(file, 'a', 0o600));
  db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
  transaction(() => {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version === 1) return;
    if (version !== 0) throw new LibraryError('This Knowledge library requires a newer Dev Studio version.');
    db.exec(`
      CREATE TABLE projects (
        key TEXT PRIMARY KEY, token TEXT NOT NULL, scanned TEXT NOT NULL, documented TEXT,
        scan TEXT NOT NULL, guide TEXT, questions TEXT NOT NULL, reports TEXT NOT NULL
      ) STRICT;
      CREATE TABLE imports (key TEXT PRIMARY KEY) STRICT;
      CREATE TABLE analyses (
        id INTEGER PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(key) ON DELETE CASCADE,
        revision TEXT NOT NULL, skill TEXT NOT NULL, version INTEGER NOT NULL,
        mode TEXT NOT NULL, date INTEGER NOT NULL, provider TEXT NOT NULL, overview TEXT NOT NULL
      ) STRICT;
      CREATE INDEX analysis_page ON analyses(project, id DESC);
      CREATE TABLE impacts (
        analysis INTEGER NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
        project TEXT NOT NULL, hash TEXT NOT NULL, date INTEGER NOT NULL, subject TEXT NOT NULL,
        impact TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (analysis, position)
      ) STRICT;
      CREATE INDEX commit_lookup ON impacts(project, hash, analysis DESC);
      PRAGMA user_version = 1;
    `);
  });
}

function append(key, entry) {
  const { hash, skill = 'guide', version = 1, mode, date, provider, overview, changes } = entry;
  const row = db.prepare(`INSERT INTO analyses(project, revision, skill, version, mode, date, provider, overview)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(key, hash, skill, version, mode, date, provider, overview);
  const insert = db.prepare('INSERT INTO impacts VALUES (?, ?, ?, ?, ?, ?, ?)');
  changes.forEach((change, i) => insert.run(row.lastInsertRowid, key, change.hash, change.date, change.subject, change.impact, i));
}

function write(key, record) {
  const { hash, report, questions, reports = {}, ledger, ledgerTotal, ...scan } = record;
  // Impacts are looked up from the ledger, never cached in the scan.
  scan.commits = scan.commits.map(({ hash, date, subject }) => ({ hash, date, subject }));
  db.prepare(`INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET token=excluded.token, scanned=excluded.scanned,
    documented=excluded.documented, scan=excluded.scan, guide=excluded.guide,
    questions=excluded.questions, reports=excluded.reports`)
    .run(key, randomUUID(), hash, report?.hash ?? null, JSON.stringify(scan),
      report ? JSON.stringify(report) : null, JSON.stringify(questions), JSON.stringify(reports));
}

function validPilot(record, branch) {
  const text = value => typeof value === 'string';
  const hash = value => text(value) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
  const array = (value, check) => Array.isArray(value) && value.every(check);
  const commit = item => hash(item.hash) && Number.isFinite(item.date) && text(item.subject);
  const report = item => hash(item.hash) && text(item.overview) && Number.isFinite(item.date) &&
    array(item.sections, s => text(s.path) && Number.isInteger(s.line) && s.line > 0 &&
      text(s.title) && text(s.body) && text(s.topic));
  return record.branch === branch && hash(record.hash) && Number.isInteger(record.next?.pending) &&
    Number.isInteger(record.total) && Number.isInteger(record.eligible) &&
    array(record.commits, commit) && array(record.types, pair => Array.isArray(pair) && text(pair[0])) &&
    array(record.packages, p => text(p.name) && text(p.file) && array(p.dependencies, text)) &&
    (!record.report || report(record.report)) && array(record.questions, q => text(q.question) && report(q)) &&
    array(record.ledger, entry => hash(entry.hash) && array(entry.changes, c => commit(c) && text(c.impact)));
}

function importPilot(key, branch) {
  if (db.prepare('SELECT 1 FROM imports WHERE key=? UNION ALL SELECT 1 FROM projects WHERE key=?').get(key, key)) return;
  const file = path.join(root, key + '.json');
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return;
    throw new LibraryError('Could not read the pilot file for import. Check its permissions.');
  }
  try {
    const record = JSON.parse(raw);
    if (!validPilot(record, branch)) throw new Error();
    transaction(() => {
      // The import marker survives Clear data. Never recreate a deleted record on restart.
      if (!db.prepare('INSERT OR IGNORE INTO imports VALUES (?)').run(key).changes) return;
      if (db.prepare('SELECT 1 FROM projects WHERE key=?').get(key)) return;
      write(key, record);
      for (const entry of record.ledger.reverse()) append(key, entry);
    });
  } catch {
    throw new LibraryError('Could not import the saved project guide. The original JSON file is unchanged.');
  }
}

function logPage(key, skip) {
  const entries = db.prepare(`SELECT id, revision AS hash, skill, version, mode, date, provider, overview
    FROM analyses WHERE project=? ORDER BY id DESC LIMIT 40 OFFSET ?`).all(key, skip);
  const changes = db.prepare('SELECT hash, date, subject, impact FROM impacts WHERE analysis=? ORDER BY position');
  return entries.map(({ id, ...entry }) => ({ ...entry, changes: changes.all(id) }));
}

function annotate(key, commits) {
  const lookup = db.prepare('SELECT impact FROM impacts WHERE project=? AND hash=? ORDER BY analysis DESC LIMIT 1');
  return commits.map(commit => {
    const row = lookup.get(key, commit.hash);
    return row ? { ...commit, impact: row.impact } : commit;
  });
}

function read(key) {
  const row = db.prepare('SELECT * FROM projects WHERE key=?').get(key);
  if (!row) return { token: null, record: null };
  const scan = JSON.parse(row.scan);
  const report = JSON.parse(row.guide);
  if ((report?.hash ?? null) !== row.documented) throw new LibraryError('The saved guide revision is inconsistent.');
  return { token: row.token, record: {
    ...scan, hash: row.scanned, commits: annotate(key, scan.commits),
    ...(report && { report }), questions: JSON.parse(row.questions), reports: JSON.parse(row.reports),
    ledger: logPage(key, 0), ledgerTotal: db.prepare('SELECT count(*) AS total FROM analyses WHERE project=?').get(key).total
  } };
}

function request({ action, key, branch, args }) {
  if (!db) {
    try { open(); }
    catch (error) { db?.close(); db = null; throw error; }
  }
  switch (action) {
    case 'load':
      importPilot(key, branch);
      return transaction(() => read(key), true);
    case 'save': return transaction(() => {
      const [token, record, analysis] = args;
      const previous = db.prepare('SELECT token FROM projects WHERE key=?').get(key);
      if ((previous?.token ?? null) !== token) throw new LibraryError('The saved guide changed. Reopen Knowledge and try again.');
      write(key, record);
      if (analysis) append(key, analysis);
      return read(key).record;
    });
    case 'ledger': return logPage(key, args[0]);
    case 'annotate': return annotate(key, args[0]);
    case 'forget': return transaction(() => {
      db.prepare('INSERT OR IGNORE INTO imports VALUES (?)').run(key);
      db.prepare('DELETE FROM projects WHERE key=?').run(key);
      return null;
    });
    default: throw new LibraryError('Unknown storage operation.');
  }
}

parentPort.on('message', message => {
  try { parentPort.postMessage({ id: message.id, result: request(message) }); }
  catch (error) {
    parentPort.postMessage({ id: message.id, error: error instanceof LibraryError ? error.message :
      'Could not open or update the Knowledge database. Check storage and permissions.' });
  }
});
