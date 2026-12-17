import express from 'express';
import { z } from 'zod';
import { h, parse, requireRole, audit, conflict, notFound, zText, zId, staffCombos } from '../core.js';
import { todayIST } from '../dates.js';
import { GRADE_BANDS } from '../logic.js';

const r = express.Router();

r.get('/meta', h(async (req, res) => {
  const subjects = await req.db.query('SELECT id, name, active FROM rtc.subjects ORDER BY name');
  res.json({
    today: todayIST(),
    grades: [9, 10, 11, 12],
    boards: ['State Board', 'CBSE'],
    subjects,
    gradeBands: GRADE_BANDS,
  });
}));

// A teacher's own active class-board-subject mappings (drives their pickers).
r.get('/me/combos', requireRole('staff'), h(async (req, res) => {
  res.json(await staffCombos(req.db, req.staffId));
}));

r.post('/subjects', requireRole('director'), h(async (req, res) => {
  const { name } = parse(z.object({ name: zText(60, 1) }), req.body);
  const exists = await req.db.query('SELECT id FROM rtc.subjects WHERE lower(name) = lower($1)', [name]);
  if (exists[0]) throw conflict('A subject with this name already exists.');
  const [row] = await req.db.query('INSERT INTO rtc.subjects (name) VALUES ($1) RETURNING id, name, active', [name]);
  await audit(req.db, req, 'subject.create', 'subject', row.id, { name });
  res.status(201).json(row);
}));

r.patch('/subjects/:id', requireRole('director'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const body = parse(z.object({ name: zText(60, 1).optional(), active: z.boolean().optional() }), req.body);
  const [cur] = await req.db.query('SELECT * FROM rtc.subjects WHERE id = $1', [id]);
  if (!cur) throw notFound('Subject not found.');
  if (body.name) {
    const dup = await req.db.query('SELECT id FROM rtc.subjects WHERE lower(name) = lower($1) AND id <> $2', [body.name, id]);
    if (dup[0]) throw conflict('A subject with this name already exists.');
  }
  const [row] = await req.db.query(
    'UPDATE rtc.subjects SET name = COALESCE($1, name), active = COALESCE($2, active) WHERE id = $3 RETURNING id, name, active',
    [body.name ?? null, body.active ?? null, id],
  );
  await audit(req.db, req, 'subject.update', 'subject', id, body);
  res.json(row);
}));

r.get('/audit', requireRole('director'), h(async (req, res) => {
  const { before, limit, entity } = parse(z.object({
    before: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    entity: z.string().max(40).optional(),
  }), req.query);
  const rows = await req.db.query(
    `SELECT id, actor_name AS "actorName", action, entity, entity_id AS "entityId", details, ip, created_at AS "createdAt"
       FROM rtc.audit_log
      WHERE ($1::int IS NULL OR id < $1) AND ($2::text IS NULL OR entity = $2)
      ORDER BY id DESC LIMIT $3`,
    [before ?? null, entity || null, limit],
  );
  res.json(rows);
}));

export default r;
