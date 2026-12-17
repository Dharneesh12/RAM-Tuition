// Same-origin API client. The session lives in an HttpOnly cookie the page
// cannot read; every state-changing call echoes the per-session CSRF token.
let csrfToken = '';
const listeners = { unauthorized: null, passwordChange: null };

export const setCsrf = (t) => { csrfToken = t || ''; };
export const onUnauthorized = (fn) => { listeners.unauthorized = fn; };
export const onPasswordChangeRequired = (fn) => { listeners.passwordChange = fn; };

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, raw, headers = {}, signal } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) h['X-CSRF-Token'] = csrfToken;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: h,
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      credentials: 'same-origin',
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('Network error — check your connection and try again.', 0, null);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) listeners.unauthorized?.();
    if (data?.code === 'PASSWORD_CHANGE_REQUIRED') listeners.passwordChange?.();
    throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status, data);
  }
  return data;
}

export const get = (p, o) => api(p, o);
export const post = (p, body) => api(p, { method: 'POST', body: body ?? {} });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

export function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  const str = s.toString();
  return str ? `?${str}` : '';
}

export async function uploadFile(file) {
  return api('/files', {
    method: 'POST',
    raw: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
  });
}
