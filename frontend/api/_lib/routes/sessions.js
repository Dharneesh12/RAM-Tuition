import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, audit, bad, conflict, notFound, forbidden,
  zGrade, zBoard, zDate, zTime, zText, zId, eligibleStudents, subjectExists, staffCombos, comboKey,
} from '../core.js';
import { todayIST, addDays } from '../dates.js';
import { eligibleStaff } from './staff.js';

const r = express.Router();

const SESSION_COLS = `cs.id, cs.date, to_char(cs.start_time, 'HH24:MI') AS "startTime", to_char(cs.end_time, 'HH24:MI') AS "endTime",
  cs.grade, cs.board, cs.subject_id AS "subjectId", sb.name AS subject, cs.topic, cs.status, cs.cancel_reason AS "cancelReason",
  COALESCE((SELECT json_agg(json_build_object('id', t.staff_id, 'name', u.name) ORDER BY u.name)
     FROM rtc.session_teachers t JOIN rtc.staff s2 ON s2.id = t.staff_id JOIN rtc.users u ON u.id = s2.user_id
    WHERE t.session_id = cs.id), '[]'::json) AS teachers`;

const COUNT_COLS = `,
  (SELECT count(*) FROM rtc.attendance a WHERE a.session_id = cs.id) AS "markedCount",
  (SELECT count(*) FROM rtc.attendance a WHERE a.session_id = cs.id AND a.status = 'present') AS "presentCount",
  (SELECT count(*) FROM rtc.student_subjects ss JOIN rtc.students st ON st.id = ss.student_id
    WHERE ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
      AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
      AND st.joining_date <= cs.date AND (st.end_date IS NULL OR cs.date < st.end_date)) AS "rosterCount"`;

// ---- List sessions (role-scoped) ---------------------------------------------
r.get('/sessions', h(async (req, res) => {
  const f = parse(z.object({
    from: zDate.optional(),
    to: zDate.optional(),
    grade: zGrade.optional(),
    board: zBoard.optional(),
    subjectId: zId.optional(),
    staffId: zId.optional(),
  }), req.query);
  const today = todayIST();
  const from = f.from || today;
  const to = f.to || from;
  if (to < from) throw bad('"to" must be on or after "from".');
  if (addDays(from, 62) < to) throw bad('Date range is limited to 62 days.');
  const role = req.user.role;
  let rows;
  if (role === 'student') {
    // Own enrolled class+subjects only, from joining date, eligible on each date.
    rows = await req.db.query(
      `SELECT ${SESSION_COLS} FROM rtc.class_sessions cs JOIN rtc.subjects sb ON sb.id = cs.subject_id
        WHERE cs.date BETWEEN $1 AND $2 AND EXISTS (
          SELECT 1 FROM rtc.student_subjects ss JOIN rtc.students st ON st.id = ss.student_id
           WHERE ss.student_id = $3 AND ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
             AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
             AND st.joining_date <= cs.date AND (st.end_date IS NULL OR cs.date < st.end_date))
        ORDER BY cs.date, cs.start_time`,
      [from, to, req.studentId],
    );
  } else {
    const staffFilter = role === 'staff' ? req.staffId : (f.staffId ?? null);
    rows = await req.db.query(
      `SELECT ${SESSION_COLS} ${COUNT_COLS} FROM rtc.class_sessions cs JOIN rtc.subjects sb ON sb.id = cs.subject_id
        WHERE cs.date BETWEEN $1 AND $2
          AND ($3::int IS NULL OR cs.grade = $3) AND ($4::text IS NULL OR cs.board = $4) AND ($5::int IS NULL OR cs.subject_id = $5)
          AND ($6::int IS NULL OR EXISTS (SELECT 1 FROM rtc.session_teachers t WHERE t.session_id = cs.id AND t.staff_id = $6))
        ORDER BY cs.date, cs.start_time, cs.grade`,
      [from, to, f.grade ?? null, f.board ?? null, f.subjectId ?? null, staffFilter],
    );
  }
  for (const s of rows) {
    s.isToday = s.date === today;
    s.isFuture = s.date > today;
    if (role === 'staff') s.canMark = s.status === 'scheduled' && s.date === today;
  }
  res.json(rows);
}));

// ---- Conflict detection (SCH-01) ----------------------------------------------
async function findConflicts(q, { date, startTime, endTime, grade, board, teacherIds, excludeId }) {
  const staffClash = await q.query(
    `SELECT cs.id, t.staff_id AS "staffId", u.name, to_char(cs.start_time,'HH24:MI') AS "startTime", to_char(cs.end_time,'HH24:MI') AS "endTime",
            cs.grade, cs.board, sb.name AS subject
       FROM rtc.class_sessions cs
       JOIN rtc.session_teachers t ON t.session_id = cs.id
       JOIN rtc.staff s ON s.id = t.staff_id JOIN rtc.users u ON u.id = s.user_id
       JOIN rtc.subjects sb ON sb.id = cs.subject_id
      WHERE cs.date = $1 AND cs.status = 'scheduled' AND cs.start_time < $3::time AND cs.end_time > $2::time
        AND t.staff_id = ANY($4::int[]) AND ($5::int IS NULL OR cs.id <> $5)`,
    [date, startTime, endTime, teacherIds, excludeId ?? null],
  );
  const classClash = await q.query(
    `SELECT cs.id, sb.name AS subject, to_char(cs.start_time,'HH24:MI') AS "startTime", to_char(cs.end_time,'HH24:MI') AS "endTime"
       FROM rtc.class_sessions cs JOIN rtc.subjects sb ON sb.id = cs.subject_id
      WHERE cs.date = $1 AND cs.status = 'scheduled' AND cs.start_time < $3::time AND cs.end_time > $2::time
        AND cs.grade = $4 AND cs.board = $5 AND ($6::int IS NULL OR cs.id <> $6)`,
    [date, startTime, endTime, grade, board, excludeId ?? null],
  );
  return { staffClash, classClash };
}

const sessionBody = z.object({
  grade: zGrade,
  board: zBoard,
  subjectId: zId,
  date: zDate,
  startTime: zTime,
  endTime: zTime,
  topic: zText(200).optional().default(''),
  teacherIds: z.array(zId).min(1, 'assign at least one teacher').max(3, 'at most three teachers per class'),
  repeatWeeks: z.coerce.number().int().min(0).max(12).default(0),
  allowClassOverlap: z.boolean().default(false),
}).refine((b) => b.startTime < b.endTime, { message: 'Start time must be before end time.', path: ['endTime'] });

r.post('/sessions', requireRole('director'), h(async (req, res) => {
  const b = parse(sessionBody, req.body);
  if (b.date < todayIST()) throw bad('Classes cannot be scheduled in the past.');
  const teacherIds = [...new Set(b.teacherIds)];
  await subjectExists(req.db, b.subjectId);
  const dates = Array.from({ length: b.repeatWeeks + 1 }, (_, i) => addDays(b.date, i * 7));
  const created = await req.db.tx(async (q) => {
    const ids = [];
    for (const date of dates) {
      const elig = await eligibleStaff(q, { grade: b.grade, board: b.board, subjectId: b.subjectId, date });
      const bad1 = teacherIds.filter((t) => !elig.some((e) => e.id === t));
      if (bad1.length) throw bad(`Selected teacher is not enrolled for this class and subject on ${date}.`);
      const { staffClash, classClash } = await findConflicts(q, { ...b, date, teacherIds });
      if (staffClash.length) {
        const c = staffClash[0];
        throw conflict(`${c.name} already teaches Class ${c.grade} ${c.board} ${c.subject} ${c.startTime}-${c.endTime} on ${date}.`, { code: 'STAFF_OVERLAP' });
      }
      if (classClash.length && !b.allowClassOverlap) {
        const c = classClash[0];
        throw conflict(`Class ${b.grade} ${b.board} already has ${c.subject} ${c.startTime}-${c.endTime} on ${date}.`, { code: 'CLASS_OVERLAP' });
      }
      const [row] = await q.query(
        `INSERT INTO rtc.class_sessions (grade, board, subject_id, date, start_time, end_time, topic, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [b.grade, b.board, b.subjectId, date, b.startTime, b.endTime, b.topic, req.user.id],
      );
      for (const t of teacherIds) await q.query('INSERT INTO rtc.session_teachers (session_id, staff_id) VALUES ($1,$2)', [row.id, t]);
      ids.push(row.id);
    }
    await audit(q, req, 'session.create', 'class_session', ids.join(','), { grade: b.grade, board: b.board, subjectId: b.subjectId, dates, teacherIds });
    return ids;
  });
  res.status(201).json({ ids: created });
}));

r.patch('/sessions/:id', requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({
    topic: zText(200).optional(),
    startTime: zTime.optional(),
    endTime: zTime.optional(),
    teacherIds: z.array(zId).min(1).max(3).optional(),
    allowClassOverlap: z.boolean().default(false),
  }), req.body);
  await req.db.tx(async (q) => {
    const [s] = await q.query(`SELECT *, to_char(start_time,'HH24:MI') AS st, to_char(end_time,'HH24:MI') AS et FROM rtc.class_sessions WHERE id = $1 FOR UPDATE`, [id]);
    if (!s) throw notFound('Class not found.');
    if (s.status === 'cancelled') throw bad('Cancelled classes cannot be edited.');
    if (s.date < todayIST()) throw bad('Past classes cannot be edited.');
    const startTime = b.startTime ?? s.st;
    const endTime = b.endTime ?? s.et;
    if (startTime >= endTime) throw bad('Start time must be before end time.');
    let teacherIds = b.teacherIds ? [...new Set(b.teacherIds)] : (await q.query('SELECT staff_id FROM rtc.session_teachers WHERE session_id = $1', [id])).map((x) => x.staff_id);
    if (b.teacherIds) {
      const elig = await eligibleStaff(q, { grade: s.grade, board: s.board, subjectId: s.subject_id, date: s.date });
      if (teacherIds.some((t) => !elig.some((e) => e.id === t))) throw bad('Selected teacher is not enrolled for this class and subject.');
    }
    const { staffClash, classClash } = await findConflicts(q, { date: s.date, startTime, endTime, grade: s.grade, board: s.board, teacherIds, excludeId: id });
    if (staffClash.length) throw conflict(`${staffClash[0].name} already has a class at that time.`, { code: 'STAFF_OVERLAP' });
    if (classClash.length && !b.allowClassOverlap) throw conflict(`This class already has ${classClash[0].subject} at that time.`, { code: 'CLASS_OVERLAP' });
    await q.query('UPDATE rtc.class_sessions SET topic = COALESCE($1, topic), start_time = $2, end_time = $3 WHERE id = $4', [b.topic ?? null, startTime, endTime, id]);
    if (b.teacherIds) {
      await q.query('DELETE FROM rtc.session_teachers WHERE session_id = $1', [id]);
      for (const t of teacherIds) await q.query('INSERT INTO rtc.session_teachers (session_id, staff_id) VALUES ($1,$2)', [id, t]);
    }
    await audit(q, req, 'session.update', 'class_session', id, b);
  });
  res.json({ ok: true });
}));

r.post('/sessions/:id/cancel', requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { reason } = parse(z.object({ reason: zText(300, 1) }), req.body);
  await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT * FROM rtc.class_sessions WHERE id = $1 FOR UPDATE', [id]);
    if (!s) throw notFound('Class not found.');
    if (s.status === 'cancelled') throw bad('This class is already cancelled.');
    if (s.date < todayIST()) throw bad('Past classes cannot be cancelled.');
    await q.query("UPDATE rtc.class_sessions SET status = 'cancelled', cancel_reason = $1, cancelled_at = now() WHERE id = $2", [reason, id]);
    await audit(q, req, 'session.cancel', 'class_session', id, { reason });
  });
  res.json({ ok: true });
}));

// ---- Roster + attendance (ATT-01) -------------------------------------------------
async function loadSessionForAccess(req, id) {
  const [s] = await req.db.query(`SELECT ${SESSION_COLS} FROM rtc.class_sessions cs JOIN rtc.subjects sb ON sb.id = cs.subject_id WHERE cs.id = $1`, [id]);
  if (!s) throw notFound('Class not found.');
  const isTeacher = req.user.role === 'staff' && s.teachers.some((t) => t.id === req.staffId);
  if (req.user.role === 'staff' && !isTeacher) {
    const combos = await staffCombos(req.db, req.staffId);
    if (!combos.some((c) => comboKey(c.grade, c.board, c.subjectId) === comboKey(s.grade, s.board, s.subjectId))) {
      throw forbidden('You are not assigned to this class.');
    }
  }
  return { s, isTeacher };
}

r.get('/sessions/:id/roster', requireRole('director', 'staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { s, isTeacher } = await loadSessionForAccess(req, id);
  const today = todayIST();
  const roster = await eligibleStudents(req.db, { grade: s.grade, board: s.board, subjectId: s.subjectId, date: s.date });
  const marks = await req.db.query(
    `SELECT a.student_id, a.status, a.updated_at, u.name AS "markedBy"
       FROM rtc.attendance a LEFT JOIN rtc.users u ON u.id = a.marked_by WHERE a.session_id = $1`,
    [id],
  );
  const markBy = new Map(marks.map((m) => [m.student_id, m]));
  const students = roster.map((st) => ({
    ...st,
    status: markBy.get(st.id)?.status ?? null,
    markedBy: markBy.get(st.id)?.markedBy ?? null,
    updatedAt: markBy.get(st.id)?.updated_at ?? null,
  }));
  let lockReason = null;
  if (req.user.role !== 'staff') lockReason = 'Only the assigned teacher can mark attendance.';
  else if (!isTeacher) lockReason = 'Only the assigned teacher can mark attendance.';
  else if (s.status === 'cancelled') lockReason = 'This class was cancelled.';
  else if (s.date < today) lockReason = 'Past attendance is locked and cannot be changed.';
  else if (s.date > today) lockReason = 'Attendance opens on the day of the class.';
  res.json({ session: s, students, editable: lockReason === null, lockReason });
}));

r.put('/sessions/:id/attendance', requireRole('staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { entries } = parse(z.object({
    entries: z.array(z.object({ studentId: zId, status: z.enum(['present', 'absent']) })).min(1).max(500),
  }), req.body);
  await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT * FROM rtc.class_sessions WHERE id = $1 FOR UPDATE', [id]);
    if (!s) throw notFound('Class not found.');
    const teach = await q.query('SELECT 1 FROM rtc.session_teachers WHERE session_id = $1 AND staff_id = $2', [id, req.staffId]);
    if (!teach[0]) throw forbidden('Only the assigned teacher can mark attendance for this class.');
    if (s.status === 'cancelled') throw bad('Attendance cannot be marked for a cancelled class.');
    const today = todayIST();
    if (s.date < today) throw forbidden('Past attendance is locked and cannot be changed.');
    if (s.date > today) throw bad('Attendance can only be marked on the day of the class.');
    const roster = await eligibleStudents(q, { grade: s.grade, board: s.board, subjectId: s.subject_id, date: s.date });
    const allowed = new Set(roster.map((x) => x.id));
    const seen = new Set();
    for (const e of entries) {
      if (!allowed.has(e.studentId)) throw bad('A student in this list is not enrolled in this class.');
      if (seen.has(e.studentId)) throw bad('Each student can be marked only once.');
      seen.add(e.studentId);
      await q.query(
        `INSERT INTO rtc.attendance (session_id, student_id, status, marked_by) VALUES ($1,$2,$3,$4)
         ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status, marked_by = EXCLUDED.marked_by, updated_at = now()`,
        [id, e.studentId, e.status, req.user.id],
      );
    }
    await audit(q, req, 'attendance.save', 'class_session', id, {
      present: entries.filter((e) => e.status === 'present').length,
      absent: entries.filter((e) => e.status === 'absent').length,
    });
  });
  res.json({ ok: true });
}));

export default r;
