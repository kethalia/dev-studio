const { createHash } = require('node:crypto');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

// Keep the pilot lookup key stable across storage versions.
function projectId({ directory, branch, remoteKey }) {
  return createHash('sha256').update(JSON.stringify([directory, branch, remoteKey])).digest('hex');
}

function store(root) {
  let worker;
  let sequence = 0;
  const pending = new Map();

  function start() {
    const thread = new Worker(path.join(__dirname, 'database.cjs'), { workerData: root });
    thread.on('message', ({ id, result, error }) => {
      const job = pending.get(id);
      pending.delete(id);
      if (!pending.size) thread.unref();
      if (error) job.reject(new Error(error));
      else job.resolve(result);
    });
    function stopped() {
      if (worker !== thread) return;
      worker = null;
      for (const job of pending.values()) job.reject(new Error('The Knowledge database stopped. Reopen Knowledge to retry.'));
      pending.clear();
    }
    thread.on('error', stopped);
    thread.on('exit', stopped);
    return thread;
  }

  function request(action, repo, ...args) {
    worker ??= start();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      worker.postMessage({ id, action, key: projectId(repo), branch: repo.branch, args });
      pending.set(id, { resolve, reject });
      worker.ref();
    });
  }

  return { request, close: () => worker?.terminate() };
}

module.exports = { store, projectId };
