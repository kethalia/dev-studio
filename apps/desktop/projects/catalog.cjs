const lifetime = 5 * 60_000;

// Each provider owns its cache. Only the main process keeps clone URLs.
function createCatalog(connect, now = Date.now) {
  const results = new Map();
  const pending = new Map();
  let identity;
  let generation = 0;
  let nextSession = 0;
  let latestSession = 0;

  function reset(scope, session) {
    generation++;
    identity = scope;
    latestSession = session;
    results.clear();
    pending.clear();
  }

  async function fetchPage(source, query, action, groups) {
    const version = generation;
    // Local searches share the provider's complete pages. Server searches
    // have independent page cursors for each query.
    const cacheKey = source.search ? '' : query;
    function present(result) {
      const projects = source.search && query ? source.search(result.projects, query) : result.projects;
      return {
        generation, fetchedAt: result.fetchedAt, hasMore: result.hasMore, error: result.error,
        projects: projects.map(({ id, name, bytes, remotes }) => ({ id, name, bytes, remotes }))
      };
    }

    const previous = results.get(cacheKey);
    const fresh = previous && now() - previous.fetchedAt < lifetime;
    const append = action === 'more' && fresh;
    if ((action === 'open' && fresh) || (append && !previous.hasMore)) {
      // Keep recently viewed searches available for clone and size lookups.
      results.delete(cacheKey);
      results.set(cacheKey, previous);
      return present(previous);
    }

    const page = append ? previous.page + 1 : 1;
    let batch;
    try {
      batch = await source.load({ page, query, groups });
    } catch (error) {
      if (version !== generation) throw new Error('Catalog changed. Refresh to try again.');
      const cached = results.get(cacheKey);
      if (!cached) return { generation, error: error.message };
      return present({ ...cached, error: error.message });
    }
    if (version !== generation) throw new Error('Catalog changed. Refresh to try again.');
    // A refresh may have replaced the list while this page was in flight.
    const current = results.get(cacheKey);
    if (action !== 'refresh' && current && current !== previous) return present(current);
    const projects = new Map();
    if (append) for (const project of previous.projects) projects.set(project.id, project);
    for (const project of batch.projects) projects.set(project.id, project);
    const result = { projects: [...projects.values()], page, hasMore: batch.hasMore, fetchedAt: now() };
    results.delete(cacheKey);
    results.set(cacheKey, result);
    // Retain the unfiltered catalog plus a bounded number of recent searches.
    if (results.size > 6) results.delete([...results.keys()].find(Boolean));
    return present(result);
  }

  async function load({ query = '', action = 'open' } = {}, groups = []) {
    if (typeof query !== 'string' || query.length > 1024 || !['open', 'more', 'refresh'].includes(action)) {
      throw new Error('Invalid catalog request.');
    }
    query = query.trim();
    // Resolve the CLI identity before sharing a request, even for the same query.
    const session = ++nextSession;
    const source = await connect();
    const scope = JSON.stringify([source.identity, groups]);
    if (scope !== identity && session < latestSession) {
      throw new Error('Catalog changed. Refresh to try again.');
    }
    if (scope !== identity) reset(scope, session);
    latestSession = Math.max(latestSession, session);
    const key = JSON.stringify([query, action]);
    if (!pending.has(key)) {
      const request = fetchPage(source, query, action, groups).finally(() => {
        if (pending.get(key) === request) pending.delete(key);
      });
      pending.set(key, request);
    }
    return pending.get(key);
  }

  async function lookup(id, groups = [], query = '') {
    const source = await connect();
    if (identity !== JSON.stringify([source.identity, groups])) return null;
    const result = results.get(source.search ? '' : query);
    const project = result?.projects.find(project => project.id === id);
    return project ? { project, source } : null;
  }

  return { load, lookup, clear: () => reset(undefined, ++nextSession) };
}

module.exports = { createCatalog };
