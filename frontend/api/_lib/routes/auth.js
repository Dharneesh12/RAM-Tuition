import express from 'express';
import { z } from 'zod';
import { h, parse, authenticate, requireRole, audit, HttpError, bad, notFound, zEmail, zId } from '../core.js';
import {
  verifyPassword, burnPasswordCheck, hashPassword, passwordProblem, newToken, hashToken,
  setSessionCookie, clearSessionCookie, readSessionToken, clientIp, generateTempPassword,
  SESSION_TTL_LONG_MS, SESSION_TTL_SHORT_MS,
} from '../security.js';
import { todayIST } from '../dates.js';

const r = express.Router();

const MAX_FAILS_PER_ACCOUNT = 5;
const MAX_FAILS_PER_IP = 30;
const WINDOW = "interval '15 minutes'";

r.post('/login', h(async (req, res) => {
  const { email, password, remember } = parse(z.object({
    email: zEmail,
    password: z.string().min(1, 'is required').max(200),
    remember: z.boolean().optional().default(false),
  }), req.body);
  const db = req.db;
  const ip = clientIp(req);

  const [{ acct, ipc }] = await db.query(
    `SELECT count(*) FILTER (WHERE email = $1) AS acct, count(*) FILTER (WHERE ip = $2) AS ipc
       FROM rtc.login_attempts WHERE success = false AND created_at > now() - ${WINDOW}`,
    [email, ip],
  );
  if (acct >= MAX_FAILS_PER_ACCOUNT || ipc >= MAX_FAILS_PER_IP) {
    throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes and try again.');
  }

  const users = await db.query('SELECT * FROM rtc.users WHERE lower(email) = $1', [email]);
  const user = users[0];
  const ok = user ? await verifyPassword(password, user.password_hash) : (await burnPasswordCheck(password), false);
  await db.query('INSERT INTO rtc.login_attempts (email, ip, success) VALUES ($1,$2,$3)', [email, ip, ok]);
  if (Math.random() < 0.05) await db.query("DELETE FROM rtc.login_attempts WHERE created_at < now() - interval '2 days'");

  if (!ok) throw new HttpError(401, 'Incorrect email or password.');
  if (user.status !== 'active') throw new HttpError(403, 'This account is inactive. Please contact the director.');

  const token = newToken();
  const ttl = remember ? SESSION_TTL_LONG_MS : SESSION_TTL_SHORT_MS;
  const csrf = newToken();
  await db.query(
    `INSERT INTO rtc.sessions (token_hash, csrf_token, user_id, expires_at, ip, user_agent)
     VALUES ($1,$2,$3, now() + ($4 || ' milliseconds')::interval, $5, $6)`,
    [hashToken(token), csrf, user.id, String(ttl), ip, String(req.headers['user-agent'] || '').slice(0, 300)],
  );
  await db.query('UPDATE rtc.users SET last_login_at = now() WHERE id = $1', [user.id]);
  await db.query('DELETE FROM rtc.sessions WHERE expires_at < now()');
  setSessionCookie(req, res, token, remember ? ttl : undefined);
  res.json({ ok: true });
}));

r.post('/logout', h(async (req, res) => {
  const token = readSessionToken(req);
  if (token) await req.db.query('DELETE FROM rtc.sessions WHERE token_hash = $1', [hashToken(token)]);
  clearSessionCookie(req, res);
  res.json({ ok: true });
}));

r.get('/me', authenticate, h(async (req, res) => {
  let profile = null;
  if (req.user.role === 'student') {
    const rows = await req.db.query(
      'SELECT id, student_code AS "code", grade, board, joining_date AS "joiningDate", end_date AS "endDate" FROM rtc.students WHERE id = $1',
      [req.studentId],
    );
    profile = rows[0];
  } else if (req.user.role === 'staff') {
    const rows = await req.db.query('SELECT id, staff_code AS "code", joining_date AS "joiningDate" FROM rtc.staff WHERE id = $1', [req.staffId]);
    profile = rows[0];
  }
  res.json({ user: req.user, profile, csrfToken: req.session.csrf, today: todayIST() });
}));

r.post('/change-password', authenticate, h(async (req, res) => {
  const { currentPassword, newPassword } = parse(z.object({
    currentPassword: z.string().min(1, 'is required').max(200),
    newPassword: z.string().max(200),
  }), req.body);
  const problem = passwordProblem(newPassword);
  if (problem) throw bad(problem);
  if (currentPassword === newPassword) throw bad('The new password must be different.');
  const [u] = await req.db.query('SELECT password_hash FROM rtc.users WHERE id = $1', [req.user.id]);
  if (!(await verifyPassword(currentPassword, u.password_hash))) throw bad('Current password is incorrect.');
  await req.db.tx(async (q) => {
    await q.query(
      'UPDATE rtc.users SET password_hash = $1, must_change_password = false, password_changed_at = now() WHERE id = $2',
      [await hashPassword(newPassword), req.user.id],
    );
    // Sign out every other device.
    await q.query('DELETE FROM rtc.sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.session.id]);
    await audit(q, req, 'password.change', 'user', req.user.id);
  });
  res.json({ ok: true });
}));

// Director-initiated reset: returns a one-time temporary password (shown once,
// never stored in readable form) and signs the user out everywhere.
r.post('/reset-password/:id', authenticate, requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const [u] = await req.db.query('SELECT id, role, status FROM rtc.users WHERE id = $1', [id]);
  if (!u) throw notFound('User not found.');
  if (u.id === req.user.id) throw bad('Use "Change password" for your own account.');
  if (u.status !== 'active') throw bad('Reactivate this account before resetting its password.');
  const temp = generateTempPassword();
  await req.db.tx(async (q) => {
    await q.query('UPDATE rtc.users SET password_hash = $1, must_change_password = true WHERE id = $2', [await hashPassword(temp), id]);
    await q.query('DELETE FROM rtc.sessions WHERE user_id = $1', [id]);
    await audit(q, req, 'password.reset', 'user', id);
  });
  res.json({ temporaryPassword: temp });
}));

export default r;
