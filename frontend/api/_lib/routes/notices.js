import express from 'express';
import { z } from 'zod';
import { h, parse, audit, bad, notFound, forbidden, zGrade, zBoard, zDate, zText, zId, staffCombos } from '../core.js';
import { todayIST } from '../dates.js';

const r = express.Router();

const NOTICE_COLS = `n.id, n.title, n.message, n.audience, n.grade, n.board, n.subject_id AS "subjectId", sb.name AS subject,
  n.publish_date AS "publishDate", n.expiry_date AS "expiryDate", n.author_id AS "authorId", u.name AS "authorName", u.role AS "authorRole", n.created_at AS "createdAt"`;

r.get('/notices', h(async (req, res) => {
  const { includeExpired } = parse(z.object({ includeExpired: z.enum(['0', '1']).optional() }), req.query);
  const today = todayIST();
  const role = req.user.role;
  const showAll = role === 'director' && includeExpired === '1';
  const rows = await req.db.query(
    `SELECT ${NOTICE_COLS} FROM rtc.notices n JOIN rtc.users u ON u.id = n.author_id LEFT JOIN rtc.subjects sb ON sb.id = n.subject_id
      WHERE $1 OR (n.publish_date <= $2 AND (n.expiry_date IS NULL OR n.expiry_date >= $2)) OR n.author_id = $3
      ORDER BY n.publish_date DESC, n.id DESC LIMIT 300`,
    [showAll, today, req.user.id],
  );
  let visible = rows;
  if (role === 'staff') {
    const combos = await staffCombos(req.db, req.staffId);
    visible = rows.filter((n) => n.authorId === req.user.id || n.audience === 'all' || n.audience === 'staff'
      || (n.audience === 'class' && combos.some((c) => c.grade === n.grade && c.board === n.board && (!n.subjectId || c.subjectId === n.subjectId))));
  } else if (role === 'student') {
    const subs = await req.db.query(
      'SELECT grade, board, subject_id FROM rtc.student_subjects WHERE student_id = $1 AND start_date <= $2 AND (end_date IS NULL OR $2 < end_date)',
      [req.studentId, today],
    );
    visible = rows.filter((n) => n.audience === 'all' || n.audience === 'students'
      || (n.audience === 'class' && subs.some((s) => s.grade === n.grade && s.board === n.board && (!n.subjectId || s.subject_id === n.subjectId))));
  }
  res.json(visible.map((n) => ({
    ...n,
    status: n.publishDate > today ? 'scheduled' : n.expiryDate && n.expiryDate < today ? 'expired' : 'live',
    canDelete: role === 'director' || n.authorId === req.user.id,
  })));
}));

r.post('/notices', h(async (req, res) => {
  const role = req.user.role;
  if (role === 'student') throw forbidden('Students cannot post notices.');
  const b = parse(z.object({
    title: zText(150, 1),
    message: zText(5000, 1),
    audience: z.enum(['all', 'staff', 'students', 'class']),
    grade: zGrade.nullable().optional(),
    board: zBoard.nullable().optional(),
    subjectId: zId.nullable().optional(),
    publishDate: zDate.optional(),
    expiryDate: zDate.nullable().optional(),
  }), req.body);
  const publishDate = b.publishDate || todayIST();
  if (b.expiryDate && b.expiryDate < publishDate) throw bad('Expiry date must be on or after the publish date.');
  const isClass = b.audience === 'class';
  if (isClass && (!b.grade || !b.board)) throw bad('Choose the class and board for a class notice.');
  if (role === 'staff') {
    if (!['staff', 'class'].includes(b.audience)) throw forbidden('Staff can post to staff or to their assigned classes.');
    if (isClass) {
      const combos = await staffCombos(req.db, req.staffId);
      const ok = combos.some((c) => c.grade === b.grade && c.board === b.board && (!b.subjectId || c.subjectId === b.subjectId));
      if (!ok) throw forbidden('You can only post notices to your assigned classes.');
    }
  }
  const row = await req.db.tx(async (q) => {
    const [n] = await q.query(
      `INSERT INTO rtc.notices (title, message, audience, grade, board, subject_id, author_id, publish_date, expiry_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [b.title, b.message, b.audience, isClass ? b.grade : null, isClass ? b.board : null, isClass ? (b.subjectId ?? null) : null,
        req.user.id, publishDate, b.expiryDate ?? null],
    );
    await audit(q, req, 'notice.create', 'notice', n.id, { title: b.title, audience: b.audience });
    return n;
  });
  res.status(201).json(row);
}));

r.delete('/notices/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const [n] = await req.db.query('SELECT * FROM rtc.notices WHERE id = $1', [id]);
  if (!n) throw notFound('Notice not found.');
  if (req.user.role !== 'director' && n.author_id !== req.user.id) throw forbidden('You can only delete your own notices.');
  await req.db.tx(async (q) => {
    await q.query('DELETE FROM rtc.notices WHERE id = $1', [id]);
    await audit(q, req, 'notice.delete', 'notice', id, { title: n.title });
  });
  res.json({ ok: true });
}));

export default r;
