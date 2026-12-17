import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from './db.js';
import { hashToken, readSessionToken, clientIp } from './security.js';
import { isValidDate, isValidMonth, todayIST } from './dates.js';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const bad = (msg, extra) => new HttpError(400, msg, extra);
export const forbidden = (msg = 'You do not have access to this resource.') => new HttpError(403, msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, msg);
export const conflict = (msg, extra) => new HttpError(409, msg, extra);

// Wrap async route handlers; attach db to req.
export const h = (fn) => async (req, res, next) => {
  try {
    req.db = req.db || (await getDb());
    await fn(req, res, next);
  } catch (e) {
    next(e);
  }
};

export function parse(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue.path.join('.');
    throw bad(field ? `${field}: ${issue.message}` : issue.message);
  }
  return r.data;
}

// ---- Shared validators -------------------------------------------------------
export const zGrade = z.coerce.number().int().min(9, 'Class must be 9-12').max(12, 'Class must be 9-12');
export const zBoard = z.enum(['State Board', 'CBSE']);
export const zDate = z.string().refine(isValidDate, 'must be a valid date (YYYY-MM-DD)');
export const zMonth = z.string().refine(isValidMonth, 'must be a valid month (YYYY-MM)');
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');
export const zId = z.coerce.number().int().positive();
export const zText = (max, min = 0) => z.string().trim().min(min, min ? 'is required' : undefined).max(max, `must be at most ${max} characters`);
export const zEmail = z.string().trim().toLowerCase().max(254).email('must be a valid email');
export const zMoney = z.coerce.number().int('must be a whole number of rupees').min(0, 'cannot be negative').max(10_000_000);

// ---- Authentication ----------------------------------------------------------
export const authenticate = h(async (req, res, next) => {
  const token = readSessionToken(req);
  if (!token) throw new HttpError(401, 'Please sign in.');
  const rows = await req.db.query(
    `SELECT s.id AS session_id, s.csrf_token, s.last_seen_at, s.expires_at,
            u.id, u.email, u.role, u.name, u.status, u.must_change_password
       FROM rtc.sessions s JOIN rtc.users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row || row.status !== 'active') throw new HttpError(401, 'Your session has ended. Please sign in again.');
  req.user = { id: row.id, email: row.email, role: row.role, name: row.name, mustChangePassword: row.must_change_password };
  req.session = { id: row.session_id, csrf: row.csrf_token };

  // CSRF: every state-changing request must echo the per-session token.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const sent = String(req.headers['x-csrf-token'] || '');
    const a = Buffer.from(sent);
    const b = Buffer.from(row.csrf_token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw forbidden('Security token mismatch. Refresh the page and try again.');
  }
  // Forced password change gates everything except the auth endpoints.
  if (row.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
    throw new HttpError(403, 'Please change your temporary password first.', { code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  if (Date.now() - new Date(row.last_seen_at).getTime() > 5 * 60 * 1000) {
    await req.db.query('UPDATE rtc.sessions SET last_seen_at = now() WHERE id = $1', [row.session_id]);
  }
  // Resolve the role profile id once per request.
  if (row.role === 'staff') {
    const s = await req.db.query('SELECT id, end_date FROM rtc.staff WHERE user_id = $1', [row.id]);
    if (!s[0]) throw new HttpError(401, 'Staff profile missing.');
    req.staffId = s[0].id;
  } else if (row.role === 'student') {
    const s = await req.db.query('SELECT id FROM rtc.students WHERE user_id = $1', [row.id]);
    if (!s[0]) throw new HttpError(401, 'Student profile missing.');
    req.studentId = s[0].id;
  }
  next();
});

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
  next();
};

// ---- Audit trail -------------------------------------------------------------
export async function audit(q, req, action, entity, entityId, details) {
  await q.query(
    `INSERT INTO rtc.audit_log (actor_id, actor_name, action, entity, entity_id, details, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [req.user?.id ?? null, req.user?.name ?? null, action, entity, entityId == null ? null : String(entityId), details ? JSON.stringify(details) : null, clientIp(req)],
  );
}

// ---- Access scope helpers ---------------------------------------------------
// Staff's active class-board-subject mappings today (staff must be active).
export async function staffCombos(q, staffId, onDate = todayIST()) {
  return q.query(
    `SELECT m.grade, m.board, m.subject_id AS "subjectId", sb.name AS subject
       FROM rtc.staff_mappings m
       JOIN rtc.staff st ON st.id = m.staff_id
       JOIN rtc.subjects sb ON sb.id = m.subject_id
      WHERE m.staff_id = $1 AND m.start_date <= $2 AND (m.end_date IS NULL OR $2 < m.end_date)
        AND (st.end_date IS NULL OR $2 < st.end_date)
      ORDER BY m.grade, m.board, sb.name`,
    [staffId, onDate],
  );
}

export const comboKey = (grade, board, subjectId) => `${grade}|${board}|${subjectId}`;

export async function assertStaffCombo(q, staffId, grade, board, subjectId) {
  const combos = await staffCombos(q, staffId);
  if (!combos.some((c) => comboKey(c.grade, c.board, c.subjectId) === comboKey(grade, board, subjectId))) {
    throw forbidden('You are not assigned to this class and subject.');
  }
}

// Given a request, returns the combo filter that applies to academic records:
// null = everything (director); otherwise an array of {grade, board, subjectId}.
export async function academicScope(req) {
  if (req.user.role === 'director') return null;
  if (req.user.role === 'staff') return staffCombos(req.db, req.staffId);
  throw forbidden();
}

export function inScope(scope, grade, board, subjectId) {
  if (scope === null) return true;
  return scope.some((c) => comboKey(c.grade, c.board, c.subjectId) === comboKey(grade, board, subjectId));
}

// Students eligible for a class-board-subject on a date (ATT-01 roster rule).
export async function eligibleStudents(q, { grade, board, subjectId, date }) {
  return q.query(
    `SELECT st.id, u.name, st.student_code AS "studentCode", st.joining_date AS "joiningDate"
       FROM rtc.student_subjects ss
       JOIN rtc.students st ON st.id = ss.student_id
       JOIN rtc.users u ON u.id = st.user_id
      WHERE ss.grade = $1 AND ss.board = $2 AND ss.subject_id = $3
        AND ss.start_date <= $4 AND (ss.end_date IS NULL OR $4 < ss.end_date)
        AND st.joining_date <= $4 AND (st.end_date IS NULL OR $4 < st.end_date)
      ORDER BY u.name`,
    [grade, board, subjectId, date],
  );
}

export async function nextCode(q, name, prefix) {
  const rows = await q.query(
    `INSERT INTO rtc.counters (name, value) VALUES ($1, 1)
     ON CONFLICT (name) DO UPDATE SET value = rtc.counters.value + 1 RETURNING value`,
    [name],
  );
  return `${prefix}${String(rows[0].value).padStart(4, '0')}`;
}

export async function subjectExists(q, subjectId) {
  const r = await q.query('SELECT id FROM rtc.subjects WHERE id = $1', [subjectId]);
  if (!r[0]) throw bad('Unknown subject.');
}
