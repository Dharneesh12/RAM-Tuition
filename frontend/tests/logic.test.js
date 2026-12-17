import test from 'node:test';
import assert from 'node:assert/strict';
import { isBelowHalf, monthlyComparison, aggregateAttendance, feeTotals, suggestGrade } from '../api/_lib/logic.js';
import { monthRange, addMonths, isValidDate } from '../api/_lib/dates.js';

test('red flag is strictly below 50% using the exact ratio', () => {
  assert.equal(isBelowHalf(19, 40), true); // 47.5%
  assert.equal(isBelowHalf(20, 40), false); // exactly 50%
  assert.equal(isBelowHalf(24.5, 50), true);
  assert.equal(isBelowHalf(null, 40), false); // absent / ungraded never flagged
});

test('grade suggestion bands', () => {
  assert.equal(suggestGrade(36, 40), 'A+');
  assert.equal(suggestGrade(20, 40), 'C');
  assert.equal(suggestGrade(19, 40), 'D');
});

test('monthly comparison matches the SRS example (60% -> 72% Improved +12pp)', () => {
  const r = monthlyComparison([
    { subjectId: 1, month: '2027-06', status: 'graded', marks: 24, maxMarks: 40 },
    { subjectId: 1, month: '2027-06', status: 'graded', marks: 36, maxMarks: 60 },
    { subjectId: 1, month: '2027-07', status: 'graded', marks: 30, maxMarks: 40 },
    { subjectId: 1, month: '2027-07', status: 'graded', marks: 42, maxMarks: 60 },
    { subjectId: 1, month: '2027-07', status: 'absent', marks: null, maxMarks: 50 },
  ]);
  assert.equal(r.get('1|2027-06').pct, 60);
  assert.equal(r.get('1|2027-06').status, 'No comparison');
  assert.equal(r.get('1|2027-07').pct, 72);
  assert.equal(r.get('1|2027-07').status, 'Improved');
  assert.ok(Math.abs(r.get('1|2027-07').delta - 12) < 1e-9);
});

test('monthly comparison: No change and Declined, skipping months without scores', () => {
  const r = monthlyComparison([
    { subjectId: 2, month: '2027-01', status: 'graded', marks: 30, maxMarks: 60 },
    { subjectId: 2, month: '2027-03', status: 'graded', marks: 20, maxMarks: 40 },
    { subjectId: 2, month: '2027-04', status: 'graded', marks: 10, maxMarks: 40 },
  ]);
  assert.equal(r.get('2|2027-03').status, 'No change');
  assert.equal(r.get('2|2027-04').status, 'Declined');
});

test('attendance: 17 present / 3 absent = 85%; pending and overall unique dates', () => {
  const sessions = [];
  for (let d = 1; d <= 20; d++) sessions.push({ date: `2027-06-${String(d).padStart(2, '0')}`, subjectId: 1, status: d <= 17 ? 'present' : 'absent' });
  sessions.push({ date: '2027-06-25', subjectId: 1, status: null }); // unmarked -> pending, not absent
  // Second subject on the same day as an absent maths day: overall day counts once.
  sessions.push({ date: '2027-06-18', subjectId: 2, status: 'present' });
  const r = aggregateAttendance(sessions);
  assert.equal(r.subjects[1].present, 17);
  assert.equal(r.subjects[1].absent, 3);
  assert.equal(r.subjects[1].percentage, 85);
  assert.equal(r.subjects[1].pending, 1);
  assert.deepEqual(r.subjects[1].absentDates, ['2027-06-18', '2027-06-19', '2027-06-20']);
  assert.equal(r.overall.present, 18); // 06-18 present via subject 2
  assert.equal(r.overall.absent, 2);
  assert.equal(r.overall.pending, 1);
});

test('attendance: no completed days -> N/A (null)', () => {
  const r = aggregateAttendance([{ date: '2027-06-01', subjectId: 1, status: null }]);
  assert.equal(r.overall.percentage, null);
});

test('fee totals: June paid, July/Aug unpaid = 6000 total, 2000 collected, 4000 outstanding', () => {
  const months = [
    { month: '2027-06', amount: 2000, adjustedAmount: null, status: 'paid', paidAmount: 2000 },
    { month: '2027-07', amount: 2000, adjustedAmount: null, status: 'unpaid', paidAmount: null },
    { month: '2027-08', amount: 2000, adjustedAmount: null, status: 'unpaid', paidAmount: null },
  ];
  const t = feeTotals(months, '2027-07');
  assert.equal(t.total, 6000);
  assert.equal(t.collected, 2000);
  assert.equal(t.outstanding, 4000);
  assert.equal(t.dueNow, 2000);
  assert.equal(t.future, 2000);
});

test('fee totals: receipts above an adjusted due show as credit', () => {
  const t = feeTotals([{ month: '2027-07', amount: 2000, adjustedAmount: 1200, status: 'paid', paidAmount: 2000 }], '2027-07');
  assert.equal(t.collected, 2000);
  assert.equal(t.credit, 800);
});

test('month ranges are inclusive and cross years', () => {
  assert.deepEqual(monthRange('2027-06', '2027-08'), ['2027-06', '2027-07', '2027-08']);
  assert.deepEqual(monthRange('2027-11', '2028-02'), ['2027-11', '2027-12', '2028-01', '2028-02']);
  assert.deepEqual(monthRange('2027-08', '2027-06'), []);
  assert.equal(addMonths('2027-12', 1), '2028-01');
  assert.equal(isValidDate('2027-02-30'), false);
});
