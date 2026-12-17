import express from 'express';
import { getDb, ConfigError } from './db.js';
import { HttpError, authenticate } from './core.js';
import { securityHeaders, originCheck, hashPassword, generateTempPassword, passwordProblem } from './security.js';
import authRoutes from './routes/auth.js';
import metaRoutes from './routes/meta.js';
import studentRoutes from './routes/students.js';
import staffRoutes from './routes/staff.js';
import sessionRoutes from './routes/sessions.js';
import testRoutes from './routes/tests.js';
import assignmentRoutes from './routes/assignments.js';
import feeRoutes from './routes/fees.js';
import noticeRoutes from './routes/notices.js';
import workLogRoutes from './routes/worklogs.js';
import reportRoutes from './routes/reports.js';

const DEFAULT_SUBJECTS = ['Mathematics', 'Science', 'Physics', 'Chemistry', 'Biology', 'English', 'Social Science', 'Computer Science'];

// First run: create the director account and default subjects.
// The director's credentials come from DIRECTOR_EMAIL / DIRECTOR_PASSWORD; if no
// password is configured a one-time temporary password is printed to the server
// log and must be changed at first sign-in.
let bootstrapped = null;
async function bootstrap() {
  const db = await getDb();
  const dir = await db.query("SELECT id FROM rtc.users WHERE role = 'director' LIMIT 1");
  if (!dir[0]) {
    const email = (process.env.DIRECTOR_EMAIL || 'director@ramtuitioncentre.com').trim().toLowerCase();
    const envPw = process.env.DIRECTOR_PASSWORD;
    const usable = envPw && !passwordProblem(envPw);
    const password = usable ? envPw : generateTempPassword();
    await db.query(
      `INSERT INTO rtc.users (email, password_hash, role, name, must_change_password) VALUES ($1,$2,'director',$3,true)
       ON CONFLICT DO NOTHING`,
      [email, await hashPassword(password), process.env.DIRECTOR_NAME || 'Director'],
    );
    if (!usable) {
      console.warn(`\n[RTC] Director account created: ${email}\n[RTC] Temporary password: ${password}\n[RTC] You will be asked to change it at first sign-in.\n`);
    }
  }
  const subj = await db.query('SELECT count(*) AS n FROM rtc.subjects');
  if (subj[0].n === 0) {
    for (const name of DEFAULT_SUBJECTS) await db.query('INSERT INTO rtc.subjects (name) VALUES ($1) ON CONFLICT DO NOTHING', [name]);
  }
}
export function ensureBootstrap() {
  if (!bootstrapped) bootstrapped = bootstrap().catch((e) => { bootstrapped = null; throw e; });
  return bootstrapped;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const api = express.Router();
  api.use(securityHeaders);
  api.use(originCheck);
  // Health + configuration diagnostic: exposes variable NAMES only, never values.
  api.get('/health', (req, res) => res.json({
    ok: true,
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || null,
    env: process.env.VERCEL_ENV || null,
    databaseVars: Object.keys(process.env).filter((k) => /^(DATABASE|POSTGRES|PG|NEON)/.test(k)).sort(),
  }));
  api.use(async (req, res, next) => {
    try {
      await ensureBootstrap();
      next();
    } catch (e) {
      next(e);
    }
  });
  api.use(express.json({ limit: '200kb', strict: true }));

  api.use('/auth', authRoutes);

  // Everything below requires a valid session.
  api.use(authenticate);
  api.use(metaRoutes);
  api.use(studentRoutes);
  api.use(staffRoutes);
  api.use(sessionRoutes);
  api.use(testRoutes);
  api.use(assignmentRoutes);
  api.use(feeRoutes);
  api.use(noticeRoutes);
  api.use(workLogRoutes);
  api.use(reportRoutes);
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  api.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
    if (err instanceof ConfigError) {
      console.error('[RTC] configuration error:', err.message);
      return res.status(503).json({ error: 'The service is not configured yet. Please contact the administrator.' });
    }
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The upload is too large.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request body.' });
    if (err.code === '23505') return res.status(409).json({ error: 'This record already exists.' });
    if (err.code === '23514' || err.code === '23502' || err.code === '22007' || err.code === '22008') {
      return res.status(400).json({ error: 'Some values are invalid.' });
    }
    if (err.code === '23503') return res.status(400).json({ error: 'A referenced record does not exist.' });
    console.error('[RTC] unhandled error:', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  app.use('/api', api);
  return app;
}

const app = createApp();
export default app;
