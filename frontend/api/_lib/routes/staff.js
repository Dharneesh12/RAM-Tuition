import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, audit, bad, conflict, notFound, zGrade, zBoard, zDate, zMonth, zText, zEmail, zMoney, zId, nextCode, comboKey,
} from '../core.js';
import { hashPassword, generateTempPassword } from '../security.js';
import { todayIST, monthStart, monthEnd, monthOf } from '../dates.js';
import { applyEnrollment } from './students.js';

const r = express.Router();
r.use(['/staff', '/hr'], requireRole('director'));

const zMapping = z.object({ grade: zGrade, board: zBoard, subjectId: zId });
const zMappings = z.array(zMapping).max(40).superRefine((list, ctx) => {
  const seen = new Set();
  for (const m of list) {
    const k = comboKey(m.grade, m.board, m.subjectId);
    if (seen.has(k)) ctx.addIssue({ code: 'custom', message: 'contains a duplicate class-board-subject mapping' });
    seen.add(k);
  }
});

async function assertMappingSubjects(q, mappings) {
  const ids = [...new Set(mappings.map((m) => m.subjectId))];
  if (!ids.length) return;
  const rows = await q.query('SELECT id FROM rtc.subjects WHERE id = ANY($1::int[]) AND active', [ids]);
  if (rows.length !== ids.length) throw bad('One or more mapped subjects are invalid or inactive.');
}

// Eligible teachers for a class-board-subject on a date (DIR-02 / SCH-01).
export async function eligibleStaff(q, { grade, board, subjectId, date }) {
  return q.query(
    `SELECT st.id, u.name, st.staff_code AS code
       FROM rtc.staff_mappings m
       JOIN rtc.staff st ON st.id = m.staff_id
       JOIN rtc.users u ON u.id = st.user_id
      WHERE m.grade = $1 AND m.board = $2 AND m.subject_id = $3
        AND m.start_date <= $4 AND (m.end_date IS NULL OR $4 < m.end_date)
        AND u.status = 'active' AND (st.end_date IS NULL OR $4 < st.end_date)
      ORDER BY u.name`,
    [grade, board, subjectId, date],
  );
}

r.get('/staff/eligible', h(async (req, res) => {
  const f = parse(z.object({ grade: zGrade, board: zBoard, subjectId: zId, date: zDate.optional() }), req.query);
  res.json(await eligibleStaff(req.db, { ...f, date: f.date || todayIST() }));
}));

r.post('/staff', h(async (req, res) => {
  const b = parse(z.object({
    name: zText(120, 1),
    email: zEmail,
    phone: zText(30).optional().default(''),
    joiningDate: zDate,
    mappings: zMappings.refine((m) => m.length > 0, 'add at least one class-subject mapping'),
    workingDays: z.coerce.number().int().min(0).max(31),
    monthlyAmount: zMoney,
  }), req.body);
  const temp = generateTempPassword();
  const passwordHash = await hashPassword(temp);
  const out = await req.db.tx(async (q) => {
    const dup = await q.query('SELECT id FROM rtc.users WHERE lower(email) = lower($1)', [b.email]);
    if (dup[0]) throw conflict('This email address is already used by another account.');
    await assertMappingSubjects(q, b.mappings);
    const [user] = await q.query(
      `INSERT INTO rtc.users (email, password_hash, role, name, must_change_password) VALUES ($1,$2,'staff',$3,true) RETURNING id`,
      [b.email, passwordHash, b.name],
    );
    const code = await nextCode(q, 'staff', 'RTC-T');
    const [st] = await q.query(
      'INSERT INTO rtc.staff (user_id, staff_code, phone, joining_date) VALUES ($1,$2,$3,$4) RETURNING id',
      [user.id, code, b.phone, b.joiningDate],
    );
    await applyEnrollment(q, 'staff_mappings', 'staff_id', st.id, b.mappings, b.joiningDate);
    await q.query(
      'INSERT INTO rtc.staff_pay_rates (staff_id, effective_from, monthly_amount, working_days, created_by) VALUES ($1,$2,$3,$4,$5)',
      [st.id, b.joiningDate, b.monthlyAmount, b.workingDays, req.user.id],
    );
    await audit(q, req, 'staff.enroll', 'staff', st.id, { name: b.name, code, mappings: b.mappings.length });
    return { id: st.id, code };
  });
  res.status(201).json({ ...out, temporaryPassword: temp });
}));

const CURRENT_RATE = `(SELECT row_to_json(x) FROM (
    SELECT monthly_amount AS "monthlyAmount", working_days AS "workingDays", effective_from AS "effectiveFrom"
      FROM rtc.staff_pay_rates pr WHERE pr.staff_id = st.id AND pr.effective_from <= $1
     ORDER BY effective_from DESC LIMIT 1) x)`;

r.get('/staff', h(async (req, res) => {
  const f = parse(z.object({ status: z.enum(['active', 'inactive', 'all']).default('active') }), req.query);
  const today = todayIST();
  const rows = await req.db.query(
    `SELECT st.id, u.id AS "userId", u.name, u.email, u.status, st.staff_code AS code, st.phone,
            st.joining_date AS "joiningDate", st.end_date AS "endDate", ${CURRENT_RATE} AS rate
       FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id
      WHERE ($2 = 'all' OR u.status = $2)
      ORDER BY u.name`,
    [today, f.status],
  );
  const maps = await req.db.query(
    `SELECT m.staff_id, m.grade, m.board, m.subject_id AS "subjectId", sb.name AS subject
       FROM rtc.staff_mappings m JOIN rtc.subjects sb ON sb.id = m.subject_id
      WHERE m.end_date IS NULL OR m.end_date > $1 ORDER BY m.grade, sb.name`,
    [today],
  );
  const by = new Map();
  for (const m of maps) {
    if (!by.has(m.staff_id)) by.set(m.staff_id, []);
    by.get(m.staff_id).push({ grade: m.grade, board: m.board, subjectId: m.subjectId, subject: m.subject });
  }
  res.json(rows.map((s) => ({ ...s, mappings: by.get(s.id) || [] })));
}));

r.get('/staff/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const today = todayIST();
  const [s] = await req.db.query(
    `SELECT st.id, u.id AS "userId", u.name, u.email, u.status, u.last_login_at AS "lastLoginAt", st.staff_code AS code, st.phone,
            st.joining_date AS "joiningDate", st.end_date AS "endDate", ${CURRENT_RATE} AS rate
       FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $2`,
    [today, id],
  );
  if (!s) throw notFound('Staff member not found.');
  const mappings = await req.db.query(
    `SELECT m.id, m.grade, m.board, m.subject_id AS "subjectId", sb.name AS subject, m.start_date AS "startDate", m.end_date AS "endDate"
       FROM rtc.staff_mappings m JOIN rtc.subjects sb ON sb.id = m.subject_id WHERE m.staff_id = $1 ORDER BY m.start_date DESC, m.grade`,
    [id],
  );
  const rates = await req.db.query(
    `SELECT pr.id, pr.effective_from AS "effectiveFrom", pr.monthly_amount AS "monthlyAmount", pr.working_days AS "workingDays",
            pr.created_at AS "createdAt"
       FROM rtc.staff_pay_rates pr WHERE pr.staff_id = $1 ORDER BY pr.effective_from DESC`,
    [id],
  );
  res.json({
    ...s,
    mappings: mappings.filter((m) => m.endDate === null || m.endDate > today),
    mappingHistory: mappings,
    rates,
  });
}));

r.patch('/staff/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({
    name: zText(120, 1).optional(),
    email: zEmail.optional(),
    phone: zText(30).optional(),
    mappings: zMappings.optional(),
    effectiveDate: zDate.optional(),
  }), req.body);
  await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT st.*, u.status FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1', [id]);
    if (!s) throw notFound('Staff member not found.');
    if (b.email) {
      const dup = await q.query('SELECT id FROM rtc.users WHERE lower(email) = lower($1) AND id <> $2', [b.email, s.user_id]);
      if (dup[0]) throw conflict('This email address is already used by another account.');
    }
    await q.query('UPDATE rtc.users SET name = COALESCE($1, name), email = COALESCE($2, email) WHERE id = $3', [b.name ?? null, b.email ?? null, s.user_id]);
    if (b.phone !== undefined) await q.query('UPDATE rtc.staff SET phone = $1 WHERE id = $2', [b.phone, id]);
    let changes = null;
    if (b.mappings) {
      if (s.status !== 'active') throw bad('Cannot change mappings of an inactive staff member.');
      await assertMappingSubjects(q, b.mappings);
      const eff = b.effectiveDate || todayIST();
      changes = await applyEnrollment(q, 'staff_mappings', 'staff_id', id, b.mappings, eff < s.joining_date ? s.joining_date : eff);
    }
    await audit(q, req, 'staff.update', 'staff', id, { fields: Object.keys(b), mappings: changes });
  });
  res.json({ ok: true });
}));

// Pay amount / working days change: new effective-dated row, history intact.
r.post('/staff/:id/pay-rate', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({ effectiveMonth: zMonth, monthlyAmount: zMoney, workingDays: z.coerce.number().int().min(0).max(31) }), req.body);
  const [s] = await req.db.query('SELECT id, joining_date FROM rtc.staff WHERE id = $1', [id]);
  if (!s) throw notFound('Staff member not found.');
  const eff = monthStart(b.effectiveMonth) < s.joining_date ? s.joining_date : monthStart(b.effectiveMonth);
  await req.db.tx(async (q) => {
    await q.query(
      `INSERT INTO rtc.staff_pay_rates (staff_id, effective_from, monthly_amount, working_days, created_by) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (staff_id, effective_from) DO UPDATE SET monthly_amount = EXCLUDED.monthly_amount, working_days = EXCLUDED.working_days, created_by = EXCLUDED.created_by, created_at = now()`,
      [id, eff, b.monthlyAmount, b.workingDays, req.user.id],
    );
    await audit(q, req, 'staff.pay_rate', 'staff', id, { effectiveFrom: eff, monthlyAmount: b.monthlyAmount, workingDays: b.workingDays });
  });
  res.json({ ok: true });
}));

async function upcomingFor(q, staffId, fromDate) {
  return q.query(
    `SELECT cs.id, cs.date, to_char(cs.start_time, 'HH24:MI') AS "startTime", to_char(cs.end_time, 'HH24:MI') AS "endTime",
            cs.grade, cs.board, cs.subject_id AS "subjectId", sb.name AS subject, cs.topic,
            (SELECT count(*) FROM rtc.session_teachers t2 WHERE t2.session_id = cs.id AND t2.staff_id <> $1) AS "otherTeachers"
       FROM rtc.class_sessions cs
       JOIN rtc.session_teachers t ON t.session_id = cs.id AND t.staff_id = $1
       JOIN rtc.subjects sb ON sb.id = cs.subject_id
      WHERE cs.status = 'scheduled' AND cs.date >= $2
      ORDER BY cs.date, cs.start_time`,
    [staffId, fromDate],
  );
}

r.get('/staff/:id/upcoming', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const f = parse(z.object({ from: zDate.optional() }), req.query);
  const from = f.from && f.from > todayIST() ? f.from : todayIST();
  const sessions = await upcomingFor(req.db, id, from);
  for (const s of sessions) {
    s.replacements = (await eligibleStaff(req.db, s)).filter((x) => x.id !== id);
  }
  res.json(sessions);
}));

// Deactivate: keeps history, removes future eligibility, and requires a
// decision for upcoming classes that would otherwise have no teacher.
r.post('/staff/:id/deactivate', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({
    date: zDate,
    reason: zText(300).optional().default(''),
    actions: z.array(z.object({
      sessionId: zId,
      action: z.enum(['cancel', 'reassign', 'remove']),
      replacementId: zId.optional(),
    })).max(500).default([]),
  }), req.body);
  const out = await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT st.*, u.status FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1', [id]);
    if (!s) throw notFound('Staff member not found.');
    if (s.status !== 'active') throw bad('This staff member is already inactive.');
    if (b.date < s.joining_date) throw bad('Deactivation date cannot be before the joining date.');
    const upcoming = await upcomingFor(q, id, b.date < todayIST() ? todayIST() : b.date);
    const actionBy = new Map(b.actions.map((a) => [a.sessionId, a]));
    const missing = upcoming.filter((u) => Number(u.otherTeachers) === 0 && !actionBy.has(u.id));
    if (missing.length) throw bad(`Choose what to do with ${missing.length} upcoming class(es) that would have no teacher.`, { sessions: missing.map((m) => m.id) });
    let cancelled = 0; let reassigned = 0; let removed = 0;
    for (const u of upcoming) {
      const a = actionBy.get(u.id) || { action: 'remove' };
      if (a.action === 'cancel') {
        await q.query("UPDATE rtc.class_sessions SET status = 'cancelled', cancel_reason = $1, cancelled_at = now() WHERE id = $2",
          ['Teacher deactivated', u.id]);
        cancelled++;
      } else if (a.action === 'reassign') {
        if (!a.replacementId) throw bad('Pick a replacement teacher for each reassigned class.');
        const elig = await eligibleStaff(q, u);
        if (!elig.some((e) => e.id === a.replacementId && e.id !== id)) throw bad('Replacement teacher is not eligible for that class.');
        await q.query('DELETE FROM rtc.session_teachers WHERE session_id = $1 AND staff_id = $2', [u.id, id]);
        await q.query('INSERT INTO rtc.session_teachers (session_id, staff_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, a.replacementId]);
        reassigned++;
      } else {
        if (Number(u.otherTeachers) === 0) throw bad('A class cannot be left without a teacher; cancel or reassign it.');
        await q.query('DELETE FROM rtc.session_teachers WHERE session_id = $1 AND staff_id = $2', [u.id, id]);
        removed++;
      }
    }
    await q.query('UPDATE rtc.staff SET end_date = $1 WHERE id = $2', [b.date, id]);
    await q.query("UPDATE rtc.users SET status = 'inactive' WHERE id = $1", [s.user_id]);
    await q.query('DELETE FROM rtc.sessions WHERE user_id = $1', [s.user_id]);
    await audit(q, req, 'staff.deactivate', 'staff', id, { date: b.date, reason: b.reason, cancelled, reassigned, removed });
    return { cancelled, reassigned, removed };
  });
  res.json({ ok: true, ...out });
}));

// ---- HR: staff daily attendance ----------------------------------------------
r.get('/hr/attendance', h(async (req, res) => {
  const date = parse(z.object({ date: zDate.optional() }), req.query).date || todayIST();
  const rows = await req.db.query(
    `SELECT st.id AS "staffId", u.name, st.staff_code AS code, a.status, a.note, a.updated_at AS "updatedAt"
       FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id
       LEFT JOIN rtc.staff_attendance a ON a.staff_id = st.id AND a.date = $1
      WHERE st.joining_date <= $1 AND (st.end_date IS NULL OR $1 < st.end_date)
      ORDER BY u.name`,
    [date],
  );
  res.json({ date, rows });
}));

r.put('/hr/attendance', h(async (req, res) => {
  const b = parse(z.object({
    date: zDate,
    entries: z.array(z.object({
      staffId: zId,
      status: z.enum(['present', 'absent', 'half_day', 'leave']).nullable(),
      note: zText(200).optional().default(''),
    })).min(1).max(500),
  }), req.body);
  if (b.date > todayIST()) throw bad('Staff attendance cannot be recorded for a future date.');
  await req.db.tx(async (q) => {
    for (const e of b.entries) {
      const [s] = await q.query('SELECT id FROM rtc.staff WHERE id = $1 AND joining_date <= $2 AND (end_date IS NULL OR $2 < end_date)', [e.staffId, b.date]);
      if (!s) throw bad('Attendance can only be recorded for staff employed on that date.');
      if (e.status === null) {
        await q.query('DELETE FROM rtc.staff_attendance WHERE staff_id = $1 AND date = $2', [e.staffId, b.date]);
      } else {
        await q.query(
          `INSERT INTO rtc.staff_attendance (staff_id, date, status, note, recorded_by) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (staff_id, date) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, recorded_by = EXCLUDED.recorded_by, updated_at = now()`,
          [e.staffId, b.date, e.status, e.note, req.user.id],
        );
      }
    }
    await audit(q, req, 'staff_attendance.save', 'staff_attendance', b.date, { entries: b.entries.length });
  });
  res.json({ ok: true });
}));

// Monthly HR summary: attendance counts, applicable rate and payments per staff.
r.get('/hr/summary', h(async (req, res) => {
  const month = parse(z.object({ month: zMonth.optional() }), req.query).month || monthOf(todayIST());
  const start = monthStart(month);
  const end = monthEnd(month);
  const rows = await req.db.query(
    `SELECT st.id AS "staffId", u.name, u.status, st.staff_code AS code,
            (SELECT row_to_json(x) FROM (SELECT monthly_amount AS "monthlyAmount", working_days AS "workingDays", effective_from AS "effectiveFrom"
               FROM rtc.staff_pay_rates pr WHERE pr.staff_id = st.id AND pr.effective_from <= $2 ORDER BY effective_from DESC LIMIT 1) x) AS rate,
            (SELECT count(*) FROM rtc.staff_attendance a WHERE a.staff_id = st.id AND a.date BETWEEN $1 AND $2 AND a.status = 'present') AS present,
            (SELECT count(*) FROM rtc.staff_attendance a WHERE a.staff_id = st.id AND a.date BETWEEN $1 AND $2 AND a.status = 'half_day') AS "halfDay",
            (SELECT count(*) FROM rtc.staff_attendance a WHERE a.staff_id = st.id AND a.date BETWEEN $1 AND $2 AND a.status = 'absent') AS absent,
            (SELECT count(*) FROM rtc.staff_attendance a WHERE a.staff_id = st.id AND a.date BETWEEN $1 AND $2 AND a.status = 'leave') AS leave,
            (SELECT COALESCE(sum(amount), 0) FROM rtc.staff_payments p WHERE p.staff_id = st.id AND p.month = $1) AS paid
       FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id
      WHERE st.joining_date <= $2 AND (st.end_date IS NULL OR st.end_date > $1)
      ORDER BY u.name`,
    [start, end],
  );
  res.json({ month, rows });
}));

r.get('/hr/payments', h(async (req, res) => {
  const { staffId } = parse(z.object({ staffId: zId }), req.query);
  const rows = await req.db.query(
    `SELECT p.id, to_char(p.month, 'YYYY-MM') AS month, p.amount, p.paid_on AS "paidOn", p.method, p.note, u.name AS "recordedBy", p.created_at AS "createdAt"
       FROM rtc.staff_payments p LEFT JOIN rtc.users u ON u.id = p.created_by
      WHERE p.staff_id = $1 ORDER BY p.month DESC, p.paid_on DESC, p.id DESC`,
    [staffId],
  );
  res.json(rows);
}));

r.post('/hr/payments', h(async (req, res) => {
  const b = parse(z.object({
    staffId: zId,
    month: zMonth,
    amount: zMoney.refine((v) => v > 0, 'must be greater than zero'),
    paidOn: zDate,
    method: zText(40).optional().default(''),
    note: zText(300).optional().default(''),
  }), req.body);
  if (b.paidOn > todayIST()) throw bad('Payment date cannot be in the future.');
  const [s] = await req.db.query('SELECT id FROM rtc.staff WHERE id = $1', [b.staffId]);
  if (!s) throw notFound('Staff member not found.');
  const row = await req.db.tx(async (q) => {
    const [p] = await q.query(
      'INSERT INTO rtc.staff_payments (staff_id, month, amount, paid_on, method, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [b.staffId, monthStart(b.month), b.amount, b.paidOn, b.method, b.note, req.user.id],
    );
    await audit(q, req, 'staff_payment.create', 'staff_payment', p.id, b);
    return p;
  });
  res.status(201).json(row);
}));

r.delete('/hr/payments/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  await req.db.tx(async (q) => {
    const [p] = await q.query('SELECT * FROM rtc.staff_payments WHERE id = $1', [id]);
    if (!p) throw notFound('Payment not found.');
    await q.query('DELETE FROM rtc.staff_payments WHERE id = $1', [id]);
    await audit(q, req, 'staff_payment.delete', 'staff_payment', id, { staffId: p.staff_id, month: p.month, amount: p.amount, paidOn: p.paid_on });
  });
  res.json({ ok: true });
}));

export default r;
