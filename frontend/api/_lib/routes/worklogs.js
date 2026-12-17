import express from 'express';
import { z } from 'zod';
import { h, parse, requireRole, audit, bad, notFound, forbidden, zGrade, zBoard, zDate, zText, zId, assertStaffCombo, subjectExists } from '../core.js';
import { todayIST, addDays } from '../dates.js';

const r = express.Router();

r.get('/work-logs', requireRole('director', 'staff'), h(async (req, res) => {
  const f = parse(z.object({ staffId: zId.optional(), from: zDate.optional(), to: zDate.optional() }), req.query);
  const to = f.to || todayIST();
  const from = f.from || addDays(to, -30);
  const staffId = req.user.role === 'staff' ? req.staffId : (f.staffId ?? null);
  const rows = await req.db.query(
    `SELECT w.id, w.staff_id AS "staffId", u.name AS "staffName", w.work_date AS "workDate", w.grade, w.board, w.subject_id AS "subjectId",
            sb.name AS subject, w.session_id AS "sessionId", w.topic, w.notes, w.updated_at AS "updatedAt",
            to_char(cs.start_time,'HH24:MI') AS "sessionStart", cs.topic AS "plannedTopic"
       FROM rtc.work_logs w JOIN rtc.staff st ON st.id = w.staff_id JOIN rtc.users u ON u.id = st.user_id
       JOIN rtc.subjects sb ON sb.id = w.subject_id LEFT JOIN rtc.class_sessions cs ON cs.id = w.session_id
      WHERE w.work_date BETWEEN $1 AND $2 AND ($3::int IS NULL OR w.staff_id = $3)
      ORDER BY w.work_date DESC, w.id DESC LIMIT 500`,
    [from, to, staffId],
  );
  res.json(rows);
}));

const body = z.object({
  workDate: zDate,
  grade: zGrade,
  board: zBoard,
  subjectId: zId,
  sessionId: zId.nullable().optional(),
  topic: zText(200, 1),
  notes: zText(2000).optional().default(''),
});

async function validate(req, b) {
  if (b.workDate > todayIST()) throw bad('Work done cannot be logged for a future date.');
  await subjectExists(req.db, b.subjectId);
  await assertStaffCombo(req.db, req.staffId, b.grade, b.board, b.subjectId);
  if (b.sessionId) {
    const [s] = await req.db.query(
      `SELECT cs.* FROM rtc.class_sessions cs JOIN rtc.session_teachers t ON t.session_id = cs.id AND t.staff_id = $2 WHERE cs.id = $1`,
      [b.sessionId, req.staffId],
    );
    if (!s) throw bad('Linked class not found among your classes.');
    if (s.date !== b.workDate || s.grade !== b.grade || s.board !== b.board || s.subject_id !== b.subjectId) {
      throw bad('Linked class must match the date, class and subject.');
    }
  }
}

r.post('/work-logs', requireRole('staff'), h(async (req, res) => {
  const b = parse(body, req.body);
  await validate(req, b);
  const row = await req.db.tx(async (q) => {
    const [w] = await q.query(
      `INSERT INTO rtc.work_logs (staff_id, work_date, grade, board, subject_id, session_id, topic, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [req.staffId, b.workDate, b.grade, b.board, b.subjectId, b.sessionId ?? null, b.topic, b.notes],
    );
    await audit(q, req, 'worklog.create', 'work_log', w.id, { date: b.workDate, topic: b.topic });
    return w;
  });
  res.status(201).json(row);
}));

async function own(req, id) {
  const [w] = await req.db.query('SELECT * FROM rtc.work_logs WHERE id = $1', [id]);
  if (!w) throw notFound('Entry not found.');
  if (w.staff_id !== req.staffId) throw forbidden('You can only change your own entries.');
  return w;
}

r.put('/work-logs/:id', requireRole('staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  await own(req, id);
  const b = parse(body, req.body);
  await validate(req, b);
  await req.db.tx(async (q) => {
    await q.query(
      `UPDATE rtc.work_logs SET work_date=$1, grade=$2, board=$3, subject_id=$4, session_id=$5, topic=$6, notes=$7, updated_at=now() WHERE id=$8`,
      [b.workDate, b.grade, b.board, b.subjectId, b.sessionId ?? null, b.topic, b.notes, id],
    );
    await audit(q, req, 'worklog.update', 'work_log', id, { topic: b.topic });
  });
  res.json({ ok: true });
}));

r.delete('/work-logs/:id', requireRole('staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const w = await own(req, id);
  await req.db.tx(async (q) => {
    await q.query('DELETE FROM rtc.work_logs WHERE id = $1', [id]);
    await audit(q, req, 'worklog.delete', 'work_log', id, { date: w.work_date, topic: w.topic });
  });
  res.json({ ok: true });
}));

export default r;
