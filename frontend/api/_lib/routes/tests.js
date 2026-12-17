import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, audit, bad, notFound, forbidden,
  zGrade, zBoard, zDate, zMonth, zText, zId, eligibleStudents, academicScope, inScope, assertStaffCombo, subjectExists,
} from '../core.js';
import { todayIST, monthStart, monthEnd } from '../dates.js';
import { isBelowHalf, percent } from '../logic.js';

const r = express.Router();

r.get('/tests', requireRole('director', 'staff'), h(async (req, res) => {
  const f = parse(z.object({ grade: zGrade.optional(), board: zBoard.optional(), subjectId: zId.optional(), month: zMonth.optional() }), req.query);
  const scope = await academicScope(req);
  const rows = await req.db.query(
    `SELECT t.id, t.grade, t.board, t.subject_id AS "subjectId", sb.name AS subject, t.test_date AS date, t.title, t.max_marks AS "maxMarks",
            u.name AS "createdBy",
            (SELECT count(*) FROM rtc.test_results tr WHERE tr.test_id = t.id AND tr.status = 'graded') AS graded,
            (SELECT count(*) FROM rtc.test_results tr WHERE tr.test_id = t.id AND tr.status = 'absent') AS absent,
            (SELECT count(*) FROM rtc.test_results tr WHERE tr.test_id = t.id AND tr.status = 'graded' AND tr.marks * 2 < t.max_marks) AS "belowHalf",
            (SELECT avg(tr.marks / t.max_marks * 100) FROM rtc.test_results tr WHERE tr.test_id = t.id AND tr.status = 'graded') AS "avgPct"
       FROM rtc.tests t JOIN rtc.subjects sb ON sb.id = t.subject_id LEFT JOIN rtc.users u ON u.id = t.created_by
      WHERE ($1::int IS NULL OR t.grade = $1) AND ($2::text IS NULL OR t.board = $2) AND ($3::int IS NULL OR t.subject_id = $3)
        AND ($4::date IS NULL OR t.test_date BETWEEN $4 AND $5)
      ORDER BY t.test_date DESC, t.id DESC LIMIT 300`,
    [f.grade ?? null, f.board ?? null, f.subjectId ?? null, f.month ? monthStart(f.month) : null, f.month ? monthEnd(f.month) : null],
  );
  res.json(rows.filter((t) => inScope(scope, t.grade, t.board, t.subjectId)));
}));

const testBody = z.object({
  grade: zGrade,
  board: zBoard,
  subjectId: zId,
  date: zDate,
  title: zText(120, 1),
  maxMarks: z.coerce.number().positive('must be greater than zero').max(1000),
});

r.post('/tests', requireRole('staff'), h(async (req, res) => {
  const b = parse(testBody, req.body);
  await subjectExists(req.db, b.subjectId);
  await assertStaffCombo(req.db, req.staffId, b.grade, b.board, b.subjectId);
  const row = await req.db.tx(async (q) => {
    const [t] = await q.query(
      `INSERT INTO rtc.tests (grade, board, subject_id, test_date, title, max_marks, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [b.grade, b.board, b.subjectId, b.date, b.title, b.maxMarks, req.user.id],
    );
    await audit(q, req, 'test.create', 'test', t.id, b);
    return t;
  });
  res.status(201).json(row);
}));

async function loadTest(req, id) {
  const [t] = await req.db.query(
    `SELECT t.id, t.grade, t.board, t.subject_id AS "subjectId", sb.name AS subject, t.test_date AS date, t.title, t.max_marks AS "maxMarks"
       FROM rtc.tests t JOIN rtc.subjects sb ON sb.id = t.subject_id WHERE t.id = $1`,
    [id],
  );
  if (!t) throw notFound('Test not found.');
  const scope = await academicScope(req);
  if (!inScope(scope, t.grade, t.board, t.subjectId)) throw forbidden('You are not assigned to this class and subject.');
  return t;
}

r.get('/tests/:id', requireRole('director', 'staff'), h(async (req, res) => {
  const t = await loadTest(req, parse(zId, req.params.id));
  const roster = await eligibleStudents(req.db, { grade: t.grade, board: t.board, subjectId: t.subjectId, date: t.date });
  const results = await req.db.query(
    `SELECT tr.student_id AS "studentId", u.name, st.student_code AS "studentCode", tr.status, tr.marks, tr.mistakes,
            tr.practice_topics AS "practiceTopics", tr.grade_label AS "gradeLabel", tr.updated_at AS "updatedAt"
       FROM rtc.test_results tr JOIN rtc.students st ON st.id = tr.student_id JOIN rtc.users u ON u.id = st.user_id
      WHERE tr.test_id = $1`,
    [t.id],
  );
  const byStudent = new Map(results.map((x) => [x.studentId, x]));
  const rows = roster.map((s) => byStudent.get(s.id) || { studentId: s.id, name: s.name, studentCode: s.studentCode, status: null, marks: null, mistakes: '', practiceTopics: '', gradeLabel: '' });
  for (const x of results) if (!roster.some((s) => s.id === x.studentId)) rows.push(x);
  for (const x of rows) {
    x.pct = x.status === 'graded' ? percent(x.marks, t.maxMarks) : null;
    x.below = x.status === 'graded' && isBelowHalf(x.marks, t.maxMarks);
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  res.json({ test: t, rows, editable: req.user.role === 'staff' && t.date <= todayIST() });
}));

r.put('/tests/:id/results', requireRole('staff'), h(async (req, res) => {
  const t = await loadTest(req, parse(zId, req.params.id));
  if (t.date > todayIST()) throw bad('Results can be entered on or after the test date.');
  const { entries } = parse(z.object({
    entries: z.array(z.object({
      studentId: zId,
      status: z.enum(['graded', 'absent', 'clear']),
      marks: z.coerce.number().min(0, 'marks cannot be negative').nullable().optional(),
      mistakes: zText(1000).optional().default(''),
      practiceTopics: zText(1000).optional().default(''),
      gradeLabel: zText(10).optional().default(''),
    })).min(1).max(500),
  }), req.body);
  await req.db.tx(async (q) => {
    const roster = await eligibleStudents(q, { grade: t.grade, board: t.board, subjectId: t.subjectId, date: t.date });
    const existing = await q.query('SELECT student_id FROM rtc.test_results WHERE test_id = $1', [t.id]);
    const allowed = new Set([...roster.map((s) => s.id), ...existing.map((e) => e.student_id)]);
    const seen = new Set();
    for (const e of entries) {
      if (!allowed.has(e.studentId)) throw bad('A student in this list did not belong to this class on the test date.');
      if (seen.has(e.studentId)) throw bad('Duplicate student entry.');
      seen.add(e.studentId);
      if (e.status === 'clear') {
        await q.query('DELETE FROM rtc.test_results WHERE test_id = $1 AND student_id = $2', [t.id, e.studentId]);
        continue;
      }
      let marks = null;
      if (e.status === 'graded') {
        if (e.marks === null || e.marks === undefined) throw bad('Enter marks for every graded student, or mark them absent.');
        if (e.marks > t.maxMarks) throw bad(`Marks cannot exceed the maximum of ${t.maxMarks}.`);
        marks = Math.round(e.marks * 100) / 100;
      }
      await q.query(
        `INSERT INTO rtc.test_results (test_id, student_id, status, marks, mistakes, practice_topics, grade_label, entered_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (test_id, student_id) DO UPDATE SET status = EXCLUDED.status, marks = EXCLUDED.marks, mistakes = EXCLUDED.mistakes,
           practice_topics = EXCLUDED.practice_topics, grade_label = EXCLUDED.grade_label, entered_by = EXCLUDED.entered_by, updated_at = now()`,
        [t.id, e.studentId, e.status, marks, e.status === 'graded' ? e.mistakes : '', e.status === 'graded' ? e.practiceTopics : '',
          e.status === 'graded' ? e.gradeLabel : '', req.user.id],
      );
    }
    await audit(q, req, 'test.results', 'test', t.id, { entries: entries.length });
  });
  res.json({ ok: true });
}));

r.patch('/tests/:id', requireRole('staff'), h(async (req, res) => {
  const t = await loadTest(req, parse(zId, req.params.id));
  const b = parse(testBody.pick({ title: true, date: true, maxMarks: true }).partial(), req.body);
  await req.db.tx(async (q) => {
    if (b.maxMarks !== undefined) {
      const over = await q.query("SELECT 1 FROM rtc.test_results WHERE test_id = $1 AND status = 'graded' AND marks > $2", [t.id, b.maxMarks]);
      if (over[0]) throw bad('Some recorded marks exceed the new maximum.');
    }
    if (b.date !== undefined && b.date !== t.date) {
      const has = await q.query('SELECT 1 FROM rtc.test_results WHERE test_id = $1', [t.id]);
      if (has[0]) throw bad('The date cannot change after results are entered.');
    }
    await q.query('UPDATE rtc.tests SET title = COALESCE($1, title), test_date = COALESCE($2, test_date), max_marks = COALESCE($3, max_marks) WHERE id = $4',
      [b.title ?? null, b.date ?? null, b.maxMarks ?? null, t.id]);
    await audit(q, req, 'test.update', 'test', t.id, b);
  });
  res.json({ ok: true });
}));

r.delete('/tests/:id', requireRole('staff'), h(async (req, res) => {
  const t = await loadTest(req, parse(zId, req.params.id));
  await req.db.tx(async (q) => {
    const has = await q.query('SELECT 1 FROM rtc.test_results WHERE test_id = $1', [t.id]);
    if (has[0]) throw bad('Tests with recorded results cannot be deleted.');
    await q.query('DELETE FROM rtc.tests WHERE id = $1', [t.id]);
    await audit(q, req, 'test.delete', 'test', t.id, { title: t.title });
  });
  res.json({ ok: true });
}));

export default r;
