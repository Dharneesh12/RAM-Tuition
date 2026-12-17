import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// Fetch JSON for a path; re-fetches when the path changes. path=null skips.
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!path) { setState({ data: null, error: null, loading: false }); return undefined; }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path, { signal: ctrl.signal })
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => { if (error.name !== 'AbortError') setState({ data: null, error, loading: false }); });
    return () => ctrl.abort();
  }, [path, tick]);
  return { ...state, reload, setData: (data) => setState((s) => ({ ...s, data })) };
}

// Run a mutation with busy state.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const run = useCallback(async (fn) => {
    setBusy(true);
    try { return await fn(); } finally { if (mounted.current) setBusy(false); }
  }, []);
  return [busy, run];
}

export function useMediaQuery(q) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const fn = () => setM(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [q]);
  return m;
}

// Class-subject combos available to the current user for pickers:
// staff -> their own mappings; director -> null (no restriction).
export function useCombos(role) {
  const q = useApi(role === 'staff' ? '/me/combos' : null);
  return role === 'staff' ? (q.data || []) : null; // [] while loading: never fall back to 'all'
}
