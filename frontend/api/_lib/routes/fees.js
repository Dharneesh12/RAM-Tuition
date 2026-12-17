import express from 'express';
import { z } from 'zod';
import { h, parse, requireRole, audit, bad, notFound, zMonth, zText, zMoney, zId, zGrade, zBoard } from '../core.js';
import { todayIST, monthOf, monthStart, monthRange, addMonths } from '../dates.js';
import { feeTotals } from '../logic.js';

const r = express.Router();
r.use(['/fees', '/students/:id/fees'], requireRole('director'));

const FEE_COLS = `f.id, to_char(f.month,'YYYY-MM') AS month, f.amount, f.adjusted_amount AS "adjustedAmount", f.adjustment_reason AS "adjustmentReason",
  f.status, f.paid_amount AS "paidAmount", f.paid_on AS "paidOn", f.updated_at AS "updatedAt"`;

r.get('/students/:id/fees', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const [s] = await req.db.query(
    `SELECT st.id, u.name, st.student_code AS code, st.advance_paid AS "advancePaid", st.monthly_fee AS "monthlyFee",
            to_char(st.fee_start_month,'YYYY-MM') AS "feeStartMonth", to_char(st.fee_end_month,'YYYY-MM') AS "feeEndMonth", st.end_date AS "endDate"
       FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1`,
    [id],
  );
  if (!s) throw notFound('Student not found.');
  const months = await req.db.query(`SELECT ${FEE_COLS} FROM rtc.fee_months f WHERE f.student_id = $1 ORDER BY f.month`, [id]);
  res.json({ student: s, months, totals: feeTotals(months, monthOf(todayIST())), currentMonth: monthOf(todayIST()) });
}));

// Overview across students, optionally for one month.
r.get('/fees', h(async (req, res) => {
  const f = parse(z.object({
    month: zMonth.optional(),
    grade: zGrade.optional(),
    board: zBoard.optional(),
    status: z.enum(['paid', 'unpaid', 'all']).default('all'),
    q: z.string().trim().max(80).optional(),
  }), req.query);
  const current = monthOf(todayIST());
  const rows = await req.db.query(
    `SELECT ${FEE_COLS}, f.student_id AS "studentId", u.name, st.student_code AS code, st.grade, st.board, u.status AS "studentStatus"
       FROM rtc.fee_months f JOIN rtc.students st ON st.id = f.student_id JOIN rtc.users u ON u.id = st.user_id
      WHERE ($1::date IS NULL OR f.month = $1) AND ($2::int IS NULL OR st.grade = $2) AND ($3::text IS NULL OR st.board = $3)
        AND ($4 = 'all' OR f.status = $4)
        AND ($5::text IS NULL OR u.name ILIKE '%' || $5 || '%' OR st.student_code ILIKE '%' || $5 || '%')
      ORDER BY f.month, u.name LIMIT 2000`,
    [f.month ? monthStart(f.month) : null, f.grade ?? null, f.board ?? null, f.status, f.q || null],
  );
  const all = await req.db.query(`SELECT ${FEE_COLS} FROM rtc.fee_months f`);
  const advance = await req.db.query('SELECT COALESCE(sum(advance_paid),0) AS total FROM rtc.students');
  res.json({ rows, totals: feeTotals(rows, current), overall: feeTotals(all, current), advanceTotal: advance[0].total, currentMonth: current });
}));

r.patch('/fees/:id', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { status } = parse(z.object({ status: z.enum(['paid', 'unpaid']) }), req.body);
  const row = await req.db.tx(async (q) => {
    const [fm] = await q.query('SELECT * FROM rtc.fee_months WHERE id = $1 FOR UPDATE', [id]);
    if (!fm) throw notFound('Fee record not found.');
    if (fm.status === status) return fm; // idempotent: never double-count
    const due = fm.adjusted_amount ?? fm.amount;
    if (status === 'paid' && due === 0) throw bad('Nothing is due for this month.');
    await q.query(
      `UPDATE rtc.fee_months SET status = $1, paid_amount = $2, paid_on = $3, updated_by = $4, updated_at = now() WHERE id = $5`,
      [status, status === 'paid' ? due : null, status === 'paid' ? todayIST() : null, req.user.id, id],
    );
    await audit(q, req, `fee.${status}`, 'fee_month', id, { studentId: fm.student_id, month: fm.month, amount: due });
    return fm;
  });
  res.json({ ok: true, id: row.id });
}));

r.patch('/fees/:id/adjust', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const b = parse(z.object({ adjustedAmount: zMoney.nullable(), reason: zText(300) }), req.body);
  await req.db.tx(async (q) => {
    const [fm] = await q.query('SELECT * FROM rtc.fee_months WHERE id = $1 FOR UPDATE', [id]);
    if (!fm) throw notFound('Fee record not found.');
    if (b.adjustedAmount !== null && !b.reason) throw bad('Give a reason for the adjustment.');
    if (b.adjustedAmount !== null && b.adjustedAmount > fm.amount) throw bad('Adjusted amount cannot exceed the original fee.');
    const newDue = b.adjustedAmount ?? fm.amount;
    if (fm.status === 'paid' && newDue > (fm.paid_amount ?? 0)) throw bad('This month is marked paid for less than the new amount. Mark it unpaid first.');
    await q.query(
      'UPDATE rtc.fee_months SET adjusted_amount = $1, adjustment_reason = $2, updated_by = $3, updated_at = now() WHERE id = $4',
      [b.adjustedAmount, b.adjustedAmount === null ? null : b.reason, req.user.id, id],
    );
    await audit(q, req, 'fee.adjust', 'fee_month', id, { original: fm.amount, previous: fm.adjusted_amount, adjusted: b.adjustedAmount, reason: b.reason });
  });
  res.json({ ok: true });
}));

// Extend the fee period: generates the new months only (no duplicates).
r.post('/students/:id/fees/extend', h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { feeEndMonth, monthlyFee } = parse(z.object({ feeEndMonth: zMonth, monthlyFee: zMoney.optional() }), req.body);
  const out = await req.db.tx(async (q) => {
    const [s] = await q.query('SELECT st.*, u.status FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1 FOR UPDATE OF st', [id]);
    if (!s) throw notFound('Student not found.');
    if (s.status !== 'active') throw bad('Fee period cannot be extended for a discontinued student.');
    const curEnd = monthOf(s.fee_end_month);
    if (feeEndMonth <= curEnd) throw bad('The new end month must be after the current end month.');
    if (monthRange(monthOf(s.fee_start_month), feeEndMonth).length > 60) throw bad('Fee period cannot exceed 60 months.');
    const amount = monthlyFee ?? s.monthly_fee;
    const months = monthRange(addMonths(curEnd, 1), feeEndMonth);
    for (const m of months) {
      await q.query('INSERT INTO rtc.fee_months (student_id, month, amount) VALUES ($1,$2,$3) ON CONFLICT (student_id, month) DO NOTHING', [id, monthStart(m), amount]);
    }
    await q.query('UPDATE rtc.students SET fee_end_month = $1, monthly_fee = $2 WHERE id = $3', [monthStart(feeEndMonth), amount, id]);
    await audit(q, req, 'fee.extend', 'student', id, { from: curEnd, to: feeEndMonth, amount });
    return { added: months.length };
  });
  res.json({ ok: true, ...out });
}));

export default r;
