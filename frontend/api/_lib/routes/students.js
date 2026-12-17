import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, audit, bad, conflict, notFound, forbidden,
  zGrade, zBoard, zDate, zMonth, zText, zEmail, zMoney, zId, nextCode, staffCombos, comboKey,
} from '../core.js';
import { hashPassword, generateTempPassword } from '../security.js';
import { monthRange, monthStart, monthOf, todayIST } from '../dates.js';
import { isBelowHalf, percent } from '../logic.js';

const r = express.Router();

const profileFields = {
  name: zText(120, 1),
  email: zEmail,
  phone: zText(30).optional().default(''),
  school: zText(150).optional().default(''),
  address: zText(500).optional().default(''),
  fatherName: zText(120).optional().default(''),
  fatherOccupation: zText(120).optional().default(''),
  motherName: zText(120).optional().default(''),
  motherOccupation: zText(120).optional().default(''),
};

const enrollSchema = z.object({
  ...profileFields,
  joiningDate: zDate,
  grade: zGrade,
  board: zBoard,
  subjectIds: z.array(zId).min(1, 'select at least one subject').max(15),
  feeStartMonth: zMonth,
  feeEndMonth: zMonth,
  advancePaid: zMoney.default(0),
  monthlyFee: zMoney,
}).refine((b) => b.feeEndMonth >= b.feeStartMonth, { message: 'Fee end month must be on or after the fee start month.', path: ['feeEndMonth'] })
  .refine((b) => monthRange(b.feeStartMonth, b.feeEndMonth).length <= 36, { message: 'Fee period cannot exceed 36 months.', path: ['feeEndMonth'] });

async function assertSubjects(q, ids) {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw bad('Each subject can be selected only once.');
  const rows = await q.query('SELECT id FROM rtc.subjects WHERE id = ANY($1::int[]) AND active', [unique]);
  if (rows.length !== unique.length) throw bad('One or more selected subjects are invalid or inactive.');
}

async function assertEmailFree(q, email, exceptUserId = null) {
  const rows = await q.query('SELECT id FROM rtc.users WHERE lower(email) = lower($1) AND ($2::int IS NULL OR id <> $2)', [email, exceptUserId]);
  if (rows[0]) throw conflict('This email address is already used by another account.');
}

// Apply a new class/board/subject set from an effective date, keeping history.
export async function applyEnrollment(q, table, ownerCol, ownerId, wanted, effectiveDate) {
  const open = await q.query(`SELECT * FROM rtc.${table} WHERE ${ownerCol} = $1 AND end_date IS NULL`, [ownerId]);
  const wantedKeys = new Set(wanted.map((w) => comboKey(w.grade, w.board, w.subjectId)));
  const openKeys = new Set(open.map((o) => comboKey(o.grade, o.board, o.subject_id)));
  const changes = { added: [], removed: [] };
  for (const o of open) {
    if (!wantedKeys.has(comboKey(o.grade, o.board, o.subject_id))) {
      await q.query(`UPDATE rtc.${table} SET end_date = GREATEST(start_date, $1::date) WHERE id = $2`, [effectiveDate, o.id]);
      changes.removed.push({ grade: o.grade, board: o.board, subjectId: o.subject_id });
    }
  }
  for (const w of wanted) {
    if (!openKeys.has(comboKey(w.grade, w.board, w.subjectId))) {
      await q.query(
        `INSERT INTO rtc.${table} (${ownerCol}, grade, board, subject_id, start_date) VALUES ($1,$2,$3,$4,$5)`,
        [ownerId, w.grade, w.board, w.subjectId, effectiveDate],
      );
      changes.added.push(w);
    }
  }
  return changes;
}

// ---- Enroll -------------------------------------------------------------------
r.post('/students', requireRole('director'), h(async (req, res) => {
  const b = parse(enrollSchema, req.body);
  const temp = generateTempPassword();
  const passwordHash = await hashPassword(temp);
  const result = await req.db.tx(async (q) => {
    await assertEmailFree(q, b.email);
    await assertSubjects(q, b.subjectIds);
    const [user] = await q.query(
      `INSERT INTO rtc.users (email, password_hash, role, name, must_change_password) VALUES ($1,$2,'student',$3,true) RETURNING id`,
      [b.email, passwordHash, b.name],
    );
    const code = await nextCode(q, 'student', 'RTC-S');
    const [st] = await q.query(
      `INSERT INTO rtc.students (user_id, student_code, grade, board, school, phone, address, father_name, father_occupation,
         mother_name, mother_occupation, joining_date, fee_start_month, fee_end_month, advance_paid, monthly_fee)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [user.id, code, b.grade, b.board, b.school, b.phone, b.address, b.fatherName, b.fatherOccupation, b.motherName,
        b.motherOccupation, b.joiningDate, monthStart(b.feeStartMonth), monthStart(b.feeEndMonth), b.advancePaid, b.monthlyFee],
    );
    await applyEnrollment(q, 'student_subjects', 'student_id', st.id,
      b.subjectIds.map((subjectId) => ({ grade: b.grade, board: b.board, subjectId })), b.joiningDate);
    for (const m of monthRange(b.feeStartMonth, b.feeEndMonth)) {
      await q.query('INSERT INTO rtc.fee_months (student_id, month, amount) VALUES ($1,$2,$3)', [st.id, monthStart(m), b.monthlyFee]);
    }
    await audit(q, req, 'student.enroll', 'student', st.id, { name: b.name, code, grade: b.grade, board: b.board });
    return { id: st.id, code };
  });
  res.status(201).json({ ...result, temporaryPassword: temp });
}));

// ---- List (director: everyone; staff: their class-subject combos) ------------
r.get('/students', requireRole('director', 'staff'), h(async (req, res) => {
  const f = parse(z.object({
    grade: zGrade.optional(),
    board: zBoard.optional(),
    subjectId: zId.optional(),
    status: z.enum(['active', 'inactive', 'all']).default('active'),
    q: z.string().trim().max(80).optional(),
  }), req.query);
  const today = todayIST();
  const isStaff = req.user.role === 'staff';
  const combos = isStaff ? await staffCombos(req.db, req.staffId) : null;
  if (isStaff && !combos.length) return res.json([]);

  const students = await req.db.query(
    `SELECT st.id, u.id AS "userId", u.name, u.email, u.status, st.student_code AS "code", st.grade, st.board, st.school,
            st.joining_date AS "joiningDate", st.end_date AS "endDate"
       FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id
      WHERE ($1::int IS NULL OR st.grade = $1) AND ($2::text IS NULL OR st.board = $2)
        AND ($3::text = 'all' OR ($3 = 'active' AND u.status = 'active') OR ($3 = 'inactive' AND u.status = 'inactive'))
        AND ($4::text IS NULL OR u.name ILIKE '%' || $4 || '%' OR st.student_code ILIKE '%' || $4 || '%' OR u.email ILIKE '%' || $4 || '%')
      ORDER BY u.name`,
    [f.grade ?? null, f.board ?? null, isStaff ? 'active' : f.status, f.q || null],
  );
  const subs = await req.db.query(
    `SELECT ss.student_id, ss.grade, ss.board, ss.subject_id, sb.name FROM rtc.student_subjects ss
       JOIN rtc.subjects sb ON sb.id = ss.subject_id
      WHERE ss.end_date IS NULL OR ss.end_date > $1`,
    [today],
  );
  const latest = await req.db.query(
    `SELECT DISTINCT ON (tr.student_id, t.grade, t.board, t.subject_id)
            tr.student_id, t.grade, t.board, t.subject_id, tr.marks, t.max_marks, t.test_date
       FROM rtc.test_results tr JOIN rtc.tests t ON t.id = tr.test_id
      WHERE tr.status = 'graded'
      ORDER BY tr.student_id, t.grade, t.board, t.subject_id, t.test_date DESC, t.id DESC`,
  );
  const scopeKeys = combos ? new Set(combos.map((c) => comboKey(c.grade, c.board, c.subjectId))) : null;
  const subsBy = new Map();
  for (const s of subs) {
    if (!subsBy.has(s.student_id)) subsBy.set(s.student_id, []);
    subsBy.get(s.student_id).push({ subjectId: s.subject_id, name: s.name, grade: s.grade, board: s.board });
  }
  const latestBy = new Map();
  for (const l of latest) {
    if (scopeKeys && !scopeKeys.has(comboKey(l.grade, l.board, l.subject_id))) continue;
    if (f.subjectId && l.subject_id !== f.subjectId) continue;
    if (!latestBy.has(l.student_id)) latestBy.set(l.student_id, []);
    latestBy.get(l.student_id).push({ subjectId: l.subject_id, pct: percent(l.marks, l.max_marks), below: isBelowHalf(l.marks, l.max_marks) });
  }
  const fees = isStaff ? [] : await req.db.query(
    `SELECT student_id, COALESCE(sum(COALESCE(adjusted_amount, amount)), 0) AS due
       FROM rtc.fee_months WHERE status = 'unpaid' AND month <= $1 GROUP BY student_id`,
    [monthStart(monthOf(today))],
  );
  const dueBy = new Map(fees.map((x) => [x.student_id, x.due]));

  const out = [];
  for (const s of students) {
    let subjects = subsBy.get(s.id) || [];
    if (scopeKeys) subjects = subjects.filter((x) => scopeKeys.has(comboKey(x.grade, x.board, x.subjectId)));
    if (isStaff && !subjects.length) continue;
    if (f.subjectId && !subjects.some((x) => x.subjectId === f.subjectId)) continue;
    const latestScores = latestBy.get(s.id) || [];
    out.push({
      ...s,
      subjects: subjects.map(({ subjectId, name }) => ({ subjectId, name })),
      latestScores,
      flagged: latestScores.some((x) => x.below),
      ...(isStaff ? { email: undefined } : { feeDueNow: dueBy.get(s.id) || 0 }),
    });
  }
  res.json(out);
}));

// ---- Detail -------------------------------------------------------------------
r.get('/students/:id', requireRole('director', 'staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const [s] = await req.db.query(
    `SELECT st.*, u.name, u.email, u.status, u.id AS uid, u.last_login_at
       FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1`,
    [id],
  );
  if (!s) throw notFound('Student not found.');
  const enrollments = await req.db.query(
    `SELECT ss.id, ss.grade, ss.board, ss.subject_id AS "subjectId", sb.name AS subject, ss.start_date AS "startDate", ss.end_date AS "endDate"
       FROM rtc.student_subjects ss JOIN rtc.subjects sb ON sb.id = ss.subject_id
      WHERE ss.student_id = $1 ORDER BY ss.start_date, sb.name`,
    [id],
  );
  const today = todayIST();
  const current = enrollments.filter((e) => e.endDate === null || e.endDate > today);
  if (req.user.role === 'staff') {
    const combos = await staffCombos(req.db, req.staffId);
    const keys = new Set(combos.map((c) => comboKey(c.grade, c.board, c.subjectId)));
    const visible = current.filter((e) => keys.has(comboKey(e.grade, e.board, e.subjectId)));
    if (!visible.length) throw forbidden('This student is not in your assigned classes.');
    return res.json({
      id: s.id, name: s.name, code: s.student_code, grade: s.grade, board: s.board, school: s.school,
      joiningDate: s.joining_date, endDate: s.end_date, status: s.status, subjects: visible,
    });
  }
  res.json({
    id: s.id, userId: s.uid, name: s.name, email: s.email, status: s.status, code: s.student_code,
    grade: s.grade, board: s.board, school: s.school, phone: s.phone, address: s.address,
    fatherName: s.father_name, fatherOccupation: s.father_occupation, motherName: s.mother_name, motherOccupation: s.mother_occupation,
    joiningDate: s.joining_date, endDate: s.end_date, discontinueReason: s.discontinue_reason,
    feeStartMonth: monthOf(s.fee_start_month), feeEndMonth: monthOf(s.fee_end_month), advancePaid: s.advance_paid, monthlyFee: s.monthly_fee,
    lastLoginAt: s.last_login_at, subjects: current, enrollmentHistory: enrollments,
  });
}));

// ---- Edit profile / enrollment -----------------------------------------------
r.patch('/students/:id', requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({
    name: zText(120, 1).optional(),
    email: zEmail.optional(),
    phone: zText(30).optional(),
    school: zText(150).optional(),
    address: zText(500).optional(),
    fatherName: zText(120).optional(),
    fatherOccupation: zText(120).optional(),
    motherName: zText(120).optional(),
    motherOccupation: zText(120).optional(),
    grade: zGrade.optional(),
    board: zBoard.optional(),
    subjectIds: z.array(zId).min(1, 'select at least one subject').max(15).optional(),
    effectiveDate: zDate.optional(),
  }), req.body);
  await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT st.*, u.status FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1 FOR UPDATE OF st', [id]);
    if (!s) throw notFound('Student not found.');
    if (b.email) await assertEmailFree(q, b.email, s.user_id);
    await q.query('UPDATE rtc.users SET name = COALESCE($1, name), email = COALESCE($2, email) WHERE id = $3', [b.name ?? null, b.email ?? null, s.user_id]);
    const cols = { phone: 'phone', school: 'school', address: 'address', fatherName: 'father_name', fatherOccupation: 'father_occupation', motherName: 'mother_name', motherOccupation: 'mother_occupation' };
    for (const [k, col] of Object.entries(cols)) {
      if (b[k] !== undefined) await q.query(`UPDATE rtc.students SET ${col} = $1 WHERE id = $2`, [b[k], id]);
    }
    let changes = null;
    if (b.grade || b.board || b.subjectIds) {
      if (s.status !== 'active') throw bad('Cannot change the enrollment of a discontinued student.');
      const grade = b.grade ?? s.grade;
      const board = b.board ?? s.board;
      let subjectIds = b.subjectIds;
      if (!subjectIds) {
        const open = await q.query('SELECT subject_id FROM rtc.student_subjects WHERE student_id = $1 AND end_date IS NULL', [id]);
        subjectIds = open.map((o) => o.subject_id);
      }
      await assertSubjects(q, subjectIds);
      const eff = b.effectiveDate || todayIST();
      const effective = eff < s.joining_date ? s.joining_date : eff;
      await q.query('UPDATE rtc.students SET grade = $1, board = $2 WHERE id = $3', [grade, board, id]);
      changes = await applyEnrollment(q, 'student_subjects', 'student_id', id, subjectIds.map((subjectId) => ({ grade, board, subjectId })), effective);
    }
    await audit(q, req, 'student.update', 'student', id, { fields: Object.keys(b), enrollment: changes });
  });
  res.json({ ok: true });
}));

// ---- Discontinue (FEE-02 / DIR-05) -------------------------------------------
r.post('/students/:id/discontinue', requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({
    date: zDate,
    reason: zText(500, 1),
    adjustedAmount: zMoney.nullable().optional(),
    adjustmentReason: zText(300).optional(),
  }), req.body);
  const out = await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT st.*, u.status FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1 FOR UPDATE OF st', [id]);
    if (!s) throw notFound('Student not found.');
    if (s.status !== 'active') throw bad('This student is already discontinued.');
    if (b.date < s.joining_date) throw bad('Discontinuation date cannot be before the joining date.');
    await q.query('UPDATE rtc.students SET end_date = $1, discontinue_reason = $2 WHERE id = $3', [b.date, b.reason, id]);
    await q.query("UPDATE rtc.users SET status = 'inactive' WHERE id = $1", [s.user_id]);
    await q.query('DELETE FROM rtc.sessions WHERE user_id = $1', [s.user_id]);
    await q.query('UPDATE rtc.student_subjects SET end_date = GREATEST(start_date, $1::date) WHERE student_id = $2 AND (end_date IS NULL OR end_date > $1)', [b.date, id]);
    const dMonth = monthStart(monthOf(b.date));
    // Stop future dues. Records are kept (amount retained, adjusted to 0) so
    // any receipts already recorded show up as credit instead of disappearing.
    const stopped = await q.query(
      `UPDATE rtc.fee_months SET adjusted_amount = 0, adjustment_reason = $1, updated_by = $2, updated_at = now()
        WHERE student_id = $3 AND month > $4 RETURNING id`,
      [`Stopped: discontinued on ${b.date}`, req.user.id, id, dMonth],
    );
    let adjusted = null;
    if (b.adjustedAmount !== undefined && b.adjustedAmount !== null) {
      const [fm] = await q.query('SELECT * FROM rtc.fee_months WHERE student_id = $1 AND month = $2', [id, dMonth]);
      if (fm) {
        if (b.adjustedAmount > fm.amount) throw bad('Adjusted amount cannot exceed the original monthly fee.');
        await q.query(
          'UPDATE rtc.fee_months SET adjusted_amount = $1, adjustment_reason = $2, updated_by = $3, updated_at = now() WHERE id = $4',
          [b.adjustedAmount, b.adjustmentReason || `Discontinued on ${b.date}`, req.user.id, fm.id],
        );
        adjusted = { month: monthOf(dMonth), original: fm.amount, adjusted: b.adjustedAmount };
      }
    }
    await audit(q, req, 'student.discontinue', 'student', id, { date: b.date, reason: b.reason, stoppedMonths: stopped.length, adjusted });
    return { stoppedMonths: stopped.length, adjusted };
  });
  res.json({ ok: true, ...out });
}));

export default r;
