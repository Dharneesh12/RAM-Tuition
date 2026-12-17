import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, audit, bad, notFound, forbidden,
  zGrade, zBoard, zDate, zMonth, zText, zId, eligibleStudents, academicScope, inScope, assertStaffCombo, subjectExists,
} from '../core.js';
import { todayIST, monthStart, monthOf } from '../dates.js';
import { ALLOWED_UPLOADS, MAX_UPLOAD_BYTES, safeFilename } from '../security.js';

const r = express.Router();
export const EXPECTED_PER_MONTH = 4;

// ---- Files (assignment question material) ----------------------------------
// Raw binary body; type is checked against an allow-list AND the file's magic
// bytes, so a renamed executable or HTML file is rejected.
r.post('/files', requireRole('staff'), express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), h(async (req, res) => {
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const spec = ALLOWED_UPLOADS[mime];
  if (!spec) throw bad('Only PDF, Word (.docx), PNG, JPEG or WebP files are allowed.');
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw bad('The file is empty.');
  if (!spec.magic(buf)) throw bad('The file content does not match its type.');
  let name = 'file';
  try { name = decodeURIComponent(String(req.headers['x-filename'] || 'file')); } catch { /* keep default */ }
  const filename = safeFilename(name, spec.ext);
  const [row] = await req.db.query(
    'INSERT INTO rtc.files (filename, mime, size, data, uploaded_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, filename, size',
    [filename, mime, buf.length, buf, req.user.id],
  );
  await audit(req.db, req, 'file.upload', 'file', row.id, { filename, size: buf.length });
  res.status(201).json(row);
}));

r.get('/files/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const [f] = await req.db.query('SELECT id, filename, mime, size, uploaded_by FROM rtc.files WHERE id = $1', [id]);
  if (!f) throw notFound('File not found.');
  let allowed = req.user.role === 'director' || f.uploaded_by === req.user.id;
  if (!allowed) {
    const links = await req.db.query('SELECT id, grade, board, subject_id FROM rtc.assignments WHERE file_id = $1', [id]);
    if (req.user.role === 'staff') {
      const scope = await academicScope(req);
      allowed = links.some((a) => inScope(scope, a.grade, a.board, a.subject_id));
    } else if (req.user.role === 'student' && links.length) {
      const own = await req.db.query('SELECT 1 FROM rtc.assignment_status WHERE student_id = $1 AND assignment_id = ANY($2::int[])', [req.studentId, links.map((l) => l.id)]);
      allowed = Boolean(own[0]);
    }
  }
  if (!allowed) throw forbidden();
  const [{ data }] = await req.db.query('SELECT data FROM rtc.files WHERE id = $1', [id]);
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Length', String(data.length));
  res.setHeader('Content-Disposition', `attachment; filename="${f.filename}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(Buffer.from(data));
}));

// ---- Assignments (ASG-01) -----------------------------------------------------
r.get('/assignments', requireRole('director', 'staff'), h(async (req, res) => {
  const f = parse(z.object({ month: zMonth.optional(), grade: zGrade.optional(), board: zBoard.optional(), subjectId: zId.optional() }), req.query);
  const month = f.month || monthOf(todayIST());
  const scope = await academicScope(req);
  const rows = await req.db.query(
    `SELECT a.id, a.grade, a.board, a.subject_id AS "subjectId", sb.name AS subject, to_char(a.month,'YYYY-MM') AS month, a.title, a.description,
            a.posted_date AS "postedDate", a.due_date AS "dueDate", a.file_id AS "fileId", fl.filename, u.name AS "createdBy",
            (SELECT count(*) FROM rtc.assignment_status s WHERE s.assignment_id = a.id) AS total,
            (SELECT count(*) FROM rtc.assignment_status s WHERE s.assignment_id = a.id AND s.completed) AS completed
       FROM rtc.assignments a JOIN rtc.subjects sb ON sb.id = a.subject_id
       LEFT JOIN rtc.files fl ON fl.id = a.file_id LEFT JOIN rtc.users u ON u.id = a.created_by
      WHERE a.month = $1 AND ($2::int IS NULL OR a.grade = $2) AND ($3::text IS NULL OR a.board = $3) AND ($4::int IS NULL OR a.subject_id = $4)
      ORDER BY a.grade, a.board, sb.name, a.posted_date, a.id`,
    [monthStart(month), f.grade ?? null, f.board ?? null, f.subjectId ?? null],
  );
  res.json({ month, expectedPerMonth: EXPECTED_PER_MONTH, rows: rows.filter((a) => inScope(scope, a.grade, a.board, a.subjectId)) });
}));

r.post('/assignments', requireRole('staff'), h(async (req, res) => {
  const b = parse(z.object({
    grade: zGrade, board: zBoard, subjectId: zId, month: zMonth,
    title: zText(120, 1), description: zText(2000).optional().default(''),
    postedDate: zDate, dueDate: zDate.nullable().optional(), fileId: zId.nullable().optional(),
  }).refine((x) => !x.dueDate || x.dueDate >= x.postedDate, { message: 'Due date must be on or after the posted date.', path: ['dueDate'] }), req.body);
  await subjectExists(req.db, b.subjectId);
  await assertStaffCombo(req.db, req.staffId, b.grade, b.board, b.subjectId);
  if (b.postedDate > todayIST()) throw bad('Posted date cannot be in the future.');
  const out = await req.db.tx(async (q) => {
    if (b.fileId) {
      const [f] = await q.query('SELECT uploaded_by FROM rtc.files WHERE id = $1', [b.fileId]);
      if (!f || f.uploaded_by !== req.user.id) throw bad('Attachment not found.');
      const used = await q.query('SELECT 1 FROM rtc.assignments WHERE file_id = $1', [b.fileId]);
      if (used[0]) throw bad('This attachment is already used by another assignment.');
    }
    const [a] = await q.query(
      `INSERT INTO rtc.assignments (grade, board, subject_id, month, title, description, posted_date, due_date, file_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [b.grade, b.board, b.subjectId, monthStart(b.month), b.title, b.description, b.postedDate, b.dueDate ?? null, b.fileId ?? null, req.user.id],
    );
    // Completion records for students eligible on the posted date (default: not completed).
    const roster = await eligibleStudents(q, { grade: b.grade, board: b.board, subjectId: b.subjectId, date: b.postedDate });
    for (const s of roster) {
      await q.query('INSERT INTO rtc.assignment_status (assignment_id, student_id, updated_by) VALUES ($1,$2,$3)', [a.id, s.id, req.user.id]);
    }
    await audit(q, req, 'assignment.create', 'assignment', a.id, { title: b.title, students: roster.length });
    return { id: a.id, students: roster.length };
  });
  res.status(201).json(out);
}));

async function loadAssignment(req, id) {
  const [a] = await req.db.query(
    `SELECT a.id, a.grade, a.board, a.subject_id AS "subjectId", sb.name AS subject, to_char(a.month,'YYYY-MM') AS month, a.title, a.description,
            a.posted_date AS "postedDate", a.due_date AS "dueDate", a.file_id AS "fileId", fl.filename
       FROM rtc.assignments a JOIN rtc.subjects sb ON sb.id = a.subject_id LEFT JOIN rtc.files fl ON fl.id = a.file_id WHERE a.id = $1`,
    [id],
  );
  if (!a) throw notFound('Assignment not found.');
  const scope = await academicScope(req);
  if (!inScope(scope, a.grade, a.board, a.subjectId)) throw forbidden('You are not assigned to this class and subject.');
  return a;
}

r.get('/assignments/:id', requireRole('director', 'staff'), h(async (req, res) => {
  const a = await loadAssignment(req, parse(zId, req.params.id));
  const rows = await req.db.query(
    `SELECT s.student_id AS "studentId", u.name, st.student_code AS "studentCode", s.completed, s.updated_at AS "updatedAt"
       FROM rtc.assignment_status s JOIN rtc.students st ON st.id = s.student_id JOIN rtc.users u ON u.id = st.user_id
      WHERE s.assignment_id = $1 ORDER BY u.name`,
    [a.id],
  );
  const current = await eligibleStudents(req.db, { grade: a.grade, board: a.board, subjectId: a.subjectId, date: todayIST() });
  const listed = new Set(rows.map((x) => x.studentId));
  res.json({ assignment: a, rows, notAssigned: current.filter((s) => !listed.has(s.id)), editable: req.user.role === 'staff' });
}));

r.put('/assignments/:id/status', requireRole('staff'), h(async (req, res) => {
  const a = await loadAssignment(req, parse(zId, req.params.id));
  const { entries } = parse(z.object({ entries: z.array(z.object({ studentId: zId, completed: z.boolean() })).min(1).max(500) }), req.body);
  await req.db.tx(async (q) => {
    for (const e of entries) {
      const rows = await q.query(
        'UPDATE rtc.assignment_status SET completed = $1, updated_by = $2, updated_at = now() WHERE assignment_id = $3 AND student_id = $4 RETURNING id',
        [e.completed, req.user.id, a.id, e.studentId],
      );
      if (!rows[0]) throw bad('A student in this list is not assigned this work.');
    }
    await audit(q, req, 'assignment.status', 'assignment', a.id, { entries: entries.length });
  });
  res.json({ ok: true });
}));

// Explicitly assign to students who joined after the assignment was issued.
r.post('/assignments/:id/assign', requireRole('staff'), h(async (req, res) => {
  const a = await loadAssignment(req, parse(zId, req.params.id));
  const { studentIds } = parse(z.object({ studentIds: z.array(zId).min(1).max(500) }), req.body);
  await req.db.tx(async (q) => {
    const current = await eligibleStudents(q, { grade: a.grade, board: a.board, subjectId: a.subjectId, date: todayIST() });
    const ok = new Set(current.map((s) => s.id));
    for (const sid of studentIds) {
      if (!ok.has(sid)) throw bad('Only students currently enrolled in this class and subject can be assigned.');
      await q.query('INSERT INTO rtc.assignment_status (assignment_id, student_id, updated_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [a.id, sid, req.user.id]);
    }
    await audit(q, req, 'assignment.assign', 'assignment', a.id, { studentIds });
  });
  res.json({ ok: true });
}));

r.delete('/assignments/:id', requireRole('staff'), h(async (req, res) => {
  const a = await loadAssignment(req, parse(zId, req.params.id));
  await req.db.tx(async (q) => {
    const done = await q.query('SELECT 1 FROM rtc.assignment_status WHERE assignment_id = $1 AND completed', [a.id]);
    if (done[0]) throw bad('Assignments with completed submissions cannot be deleted.');
    await q.query('DELETE FROM rtc.assignments WHERE id = $1', [a.id]);
    if (a.fileId) await q.query('DELETE FROM rtc.files WHERE id = $1', [a.fileId]);
    await audit(q, req, 'assignment.delete', 'assignment', a.id, { title: a.title });
  });
  res.json({ ok: true });
}));

export default r;
