// Test harness: in-memory Postgres (PGlite), real Express app, cookie-aware client.
process.env.RTC_DB = 'memory';
process.env.DIRECTOR_EMAIL = 'director@test.local';
process.env.DIRECTOR_PASSWORD = 'Director123';
process.env.NODE_ENV = 'test';

export const setToday = (d) => { process.env.RTC_FAKE_TODAY = d; };

export async function startServer() {
  const { createApp, ensureBootstrap } = await import('../api/_lib/app.js');
  await ensureBootstrap();
  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

export class Client {
  constructor(base) { this.base = base; this.cookie = ''; this.csrf = ''; }

  async req(method, path, body, { csrf = true, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (csrf && this.csrf && method !== 'GET') h['x-csrf-token'] = this.csrf;
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(this.base + path, { method, headers: h, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await res.text();
    let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b, o) { return this.req('POST', p, b, o); }
  put(p, b, o) { return this.req('PUT', p, b, o); }
  patch(p, b, o) { return this.req('PATCH', p, b, o); }
  del(p, o) { return this.req('DELETE', p, undefined, o); }

  async login(email, password) {
    const r = await this.post('/api/auth/login', { email, password });
    if (r.status !== 200) return r;
    const me = await this.get('/api/auth/me');
    this.csrf = me.data.csrfToken;
    return me;
  }

  // Log in with a temporary password and set a permanent one.
  async loginAndActivate(email, temp, newPw = 'NewPass123') {
    const me = await this.login(email, temp);
    if (me.status !== 200) throw new Error(`login failed ${me.status} ${JSON.stringify(me.data)}`);
    if (me.data.user.mustChangePassword) {
      const r = await this.post('/api/auth/change-password', { currentPassword: temp, newPassword: newPw });
      if (r.status !== 200) throw new Error(`change pw failed ${JSON.stringify(r.data)}`);
    }
    return me;
  }
}
