import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setCsrf, onUnauthorized, onPasswordChangeRequired, post } from './api.js';

// ---------- Auth ----------
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', me: null, meta: null });

  const load = useCallback(async () => {
    try {
      const me = await api('/auth/me');
      setCsrf(me.csrfToken);
      let meta = null;
      if (!me.user.mustChangePassword) meta = await api('/meta');
      setState({ status: 'ready', me, meta });
    } catch {
      setCsrf('');
      setState({ status: 'anon', me: null, meta: null });
    }
  }, []);

  useEffect(() => {
    load();
    onUnauthorized(() => { setCsrf(''); setState({ status: 'anon', me: null, meta: null }); });
    onPasswordChangeRequired(() => load());
  }, [load]);

  const login = useCallback(async (email, password, remember) => {
    await post('/auth/login', { email, password, remember });
    await load();
  }, [load]);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* already signed out */ }
    setCsrf('');
    setState({ status: 'anon', me: null, meta: null });
  }, []);

  const refreshMeta = useCallback(async () => {
    const meta = await api('/meta');
    setState((s) => ({ ...s, meta }));
  }, []);

  const value = useMemo(() => ({
    ...state,
    user: state.me?.user ?? null,
    profile: state.me?.profile ?? null,
    today: state.meta?.today ?? state.me?.today,
    login, logout, reload: load, refreshMeta,
    subjectName: (id) => state.meta?.subjects.find((s) => s.id === id)?.name ?? '—',
  }), [state, login, logout, load, refreshMeta]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

// ---------- Toasts ----------
const ToastCtx = createContext(null);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children, render }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((type, message) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, type, message }]);
    setTimeout(() => dismiss(id), type === 'error' ? 6000 : 3500);
  }, [dismiss]);
  const api2 = useMemo(() => ({
    success: (m) => push('success', m),
    error: (e) => push('error', typeof e === 'string' ? e : e?.message || 'Something went wrong.'),
    info: (m) => push('info', m),
  }), [push]);
  return (
    <ToastCtx.Provider value={api2}>
      {children}
      {render(toasts, dismiss)}
    </ToastCtx.Provider>
  );
}

// ---------- Theme ----------
const ThemeCtx = createContext(null);
export const useTheme = () => useContext(ThemeCtx);

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('rtc-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b1020' : '#f4f6fb');
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => {
    const n = t === 'dark' ? 'light' : 'dark';
    localStorage.setItem('rtc-theme', n);
    return n;
  }), []);
  return <ThemeCtx.Provider value={{ theme, toggle }}>{children}</ThemeCtx.Provider>;
}
