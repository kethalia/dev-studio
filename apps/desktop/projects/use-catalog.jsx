import { useEffect, useRef, useState } from 'react';
import { cleanError } from '../ui.jsx';

export const catalogPageSize = 100;

export function useCatalog(api, id, active, query, filters = []) {
  const [state, setState] = useState({});
  const sequence = useRef(0);
  const groups = JSON.stringify(filters);
  const current = state.groups === groups ? state : {};
  const view = current.query === query ? current.view : undefined;

  async function load(action = 'open') {
    const request = ++sequence.current;
    const update = next => {
      if (sequence.current !== request) return;
      const base = query || next.loading ? current.base : next;
      // A search result must never replace the unfiltered storage estimate.
      setState({ groups, query, view: next,
        base: next.generation != null && base?.generation !== next.generation ? undefined : base });
    };
    let latest = view;
    const before = action === 'more' ? view?.projects?.length ?? 0 : 0;
    update({ ...view, loading: true, error: '' });
    try {
      while (sequence.current === request) {
        latest = await api.projectCatalog(id, { query, action });
        if (sequence.current !== request) return;
        // A provider page can contain no matches. Keep searching until we
        // have a page of matches or the provider runs out of repositories.
        const count = latest.projects?.length ?? 0;
        const continueSearch = query ? count < before + catalogPageSize : filters.length && count === before;
        if (latest.error || !latest.hasMore || !continueSearch) {
          update({ ...latest, retry: action });
          return;
        }
        update({ ...latest, loading: true });
        action = 'more';
      }
    } catch (error) {
      update({ ...latest, loading: false, error: cleanError(error), retry: action });
    }
  }

  useEffect(() => {
    if (!active || !api.projectCatalog) return;
    const timer = setTimeout(() => void load(), query ? 300 : 0);
    return () => {
      clearTimeout(timer);
      sequence.current++;
    };
  }, [api, id, active, query, groups]);

  return { ...view, loading: active && (!view || view.loading), base: current.base, load };
}
