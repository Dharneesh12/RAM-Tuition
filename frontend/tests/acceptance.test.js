// End-to-end checks for the SRS acceptance scenarios (section 09) and the
// security rules, against the real API and an in-memory Postgres.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, setToday } from './helpers.js';

let srv; let dir; let t1; let t2; let t3; let sa; let sb2; let sc;
const ids = {};
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

before(async () => {
  setToday('2027-06-01');
  srv = await startServer();
  dir = new Client(srv.base);
  await dir.loginAndActivate('director@test.local', 'Director123', 'DirectorNew1');
  const meta = await dir.get('/api/meta');
  ids.maths = meta.data.subjects.find((s) => s.name === 'Mathematics').id;
  ids.science = meta.data.subjects.find((s) => s.name === 'Science').id;

  const mkStaff = async (name, email, mappings) => {
    const r = await dir.post('/api/staff', { name, email, joiningDate: '2027-06-01', mappings, workingDays: 22, monthlyAmount: 15000 });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const c = new Client(srv.base);
    await c.loginAndActivate(email, r.data.temporaryPassword);
    return { id: r.data.id, c };
  };
  const m10 = [{ grade: 10, board: 'CBSE', subjectId: ids.maths }];
  ({ id: ids.t1, c: t1 } = await mkStaff('Teacher One', 't1@test.local', m10));
  ({ id: ids.t2, c: t2 } = await mkStaff('Teacher Two', 't2@test.local', m10));
  ({ id: ids.t3, c: t3 } = await mkStaff('Teacher Three', 't3@test.local', [{ grade: 9, board: 'State Board', subjectId: ids.science }]));

  const mkStudent = async (name, email, extra) => {
    const r = await dir.post('/api/students', {
      name, email, grade: 10, board: 'CBSE', subjectIds: [ids.maths], advancePaid: 1000, monthlyFee: 2000, ...extra,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const c = new Client(srv.base);
    await c.loginAndActivate(email, r.data.temporaryPassword);
    return { id: r.data.id, c };
  };
  ({ id: ids.a, c: sa } = await mkStudent('Student A', 'a@test.local', { joiningDate: '2027-06-15', feeStartMonth: '2027-06', feeEndMonth: '2027-08' }));
  ({ id: ids.b, c: sb2 } = await mkStudent('Student B', 'b@test.local', { joiningDate: '2027-07-01', feeStartMonth: '2027-07', feeEndMonth: '2027-09' }));
  ({ id: ids.c, c: sc } = await mkStudent('Student C', 'c@test.local', { joiningDate: '2027-06-01', grade: 9, board: 'State Board', subjectIds: [ids.science], feeStartMonth: '2027-06', feeEndMonth: '2027-06' }));

  const sess = async (date, teacherIds, extra = {}) => {
    const r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date, startTime: '16:00', endTime: '17:00', topic: 'Algebra', teacherIds, ...extra });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.ids[0];
  };
  ids.s0620 = await sess('2027-06-20', [ids.t1, ids.t2]);
  ids.s0621 = await sess('2027-06-21', [ids.t1]);
  ids.s0705 = await sess('2027-07-05', [ids.t1, ids.t2]);
  ids.s0706 = await sess('2027-07-06', [ids.t1]);
  const r9 = await dir.post('/api/sessions', { grade: 9, board: 'State Board', subjectId: ids.science, date: '2027-06-20', startTime: '16:00', endTime: '17:00', teacherIds: [ids.t3] });
  ids.sci0620 = r9.data.ids[0];
});

after(async () => { await srv.close(); });

test('scheduling validation: ineligible teacher, overlaps, reversed times, past dates', async () => {
  let r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-06-22', startTime: '16:00', endTime: '17:00', teacherIds: [ids.t3] });
  assert.equal(r.status, 400); // T3 is not enrolled for Class 10 CBSE Maths
  r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-06-20', startTime: '16:30', endTime: '17:30', teacherIds: [ids.t1] });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'STAFF_OVERLAP');
  r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-06-22', startTime: '17:00', endTime: '16:00', teacherIds: [ids.t1] });
  assert.equal(r.status, 400);
  r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-05-30', startTime: '16:00', endTime: '17:00', teacherIds: [ids.t1] });
  assert.equal(r.status, 400);
});

test('#2 teacher of Class 10 CBSE Maths cannot mark Class 9 or Science attendance', async () => {
  setToday('2027-06-20');
  let r = await t1.put(`/api/sessions/${ids.sci0620}/attendance`, { entries: [{ studentId: ids.c, status: 'present' }] });
  assert.equal(r.status, 403);
  r = await t1.get(`/api/sessions/${ids.sci0620}/roster`);
  assert.equal(r.status, 403);
  r = await t1.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.c, status: 'present' }] });
  assert.equal(r.status, 400); // student C is not on the Maths roster
  r = await t1.get(`/api/sessions/${ids.s0620}/roster`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.students.map((s) => s.id), [ids.a]); // B joins in July -> not on June roster
  assert.equal(r.data.editable, true);
});

test('#6 co-teachers share one roster without duplicate attendance', async () => {
  let r = await t1.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 200);
  r = await t2.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'present' }] });
  assert.equal(r.status, 200);
  r = await t1.get(`/api/sessions/${ids.s0620}/roster`);
  assert.equal(r.data.students.length, 1);
  assert.equal(r.data.students[0].status, 'present');
  r = await t1.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'present' }, { studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 400);
  r = await dir.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 403); // director views attendance, does not mark it
});

test('#4 yesterday\'s attendance cannot be changed, even by the director; future not markable', async () => {
  let r = await t1.put(`/api/sessions/${ids.s0621}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 400); // 06-21 is in the future on 06-20
  setToday('2027-06-21');
  r = await t1.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 403);
  r = await dir.put(`/api/sessions/${ids.s0620}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 403);
  r = await t1.get(`/api/sessions/${ids.s0620}/roster`);
  assert.equal(r.data.editable, false);
  r = await t1.put(`/api/sessions/${ids.s0621}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 200);
});

test('#3 cancelled classes do not affect attendance percentage', async () => {
  setToday('2027-07-05');
  let r = await t1.put(`/api/sessions/${ids.s0705}/attendance`, { entries: [{ studentId: ids.a, status: 'present' }, { studentId: ids.b, status: 'present' }] });
  assert.equal(r.status, 200);
  setToday('2027-07-06');
  r = await t1.put(`/api/sessions/${ids.s0706}/attendance`, { entries: [{ studentId: ids.a, status: 'absent' }] });
  assert.equal(r.status, 200);
  r = await dir.post(`/api/sessions/${ids.s0706}/cancel`, { reason: 'Teacher unwell' });
  assert.equal(r.status, 200);
  r = await t1.put(`/api/sessions/${ids.s0706}/attendance`, { entries: [{ studentId: ids.a, status: 'present' }] });
  assert.equal(r.status, 400); // cancelled -> not markable
  r = await dir.get(`/api/reports/student/${ids.a}?month=2027-07`);
  assert.equal(r.data.attendance.present, 1);
  assert.equal(r.data.attendance.absent, 0);
  assert.equal(r.data.attendance.percentage, 100);
});

test('#1 joining-date visibility: B (July) cannot see June; A (June) can', async () => {
  setToday('2027-07-10');
  let r = await dir.get(`/api/reports/student/${ids.a}?month=2027-06`);
  assert.deepEqual(r.data.months, ['2027-07', '2027-06']);
  assert.equal(r.data.attendance.present, 1);
  assert.equal(r.data.attendance.absent, 1);
  assert.equal(r.data.attendance.percentage, 50);
  assert.deepEqual(r.data.attendance.absentDates, ['2027-06-21']);
  r = await sb2.get('/api/me/report?month=2027-06');
  assert.equal(r.status, 200);
  assert.equal(r.data.outOfRange, true);
  assert.deepEqual(r.data.months, ['2027-07']);
  r = await sa.get('/api/me/report?month=2027-06');
  assert.equal(r.data.outOfRange, false);
  // B's dashboard never lists June classes
  r = await sb2.get('/api/sessions?from=2027-06-01&to=2027-06-30');
  assert.equal(r.data.length, 0);
  r = await sa.get('/api/sessions?from=2027-07-01&to=2027-07-31');
  assert.ok(r.data.some((s) => s.status === 'cancelled')); // cancelled shown clearly
});

test('students only ever see their own records', async () => {
  for (const p of ['/api/students', `/api/reports/student/${ids.b}`, '/api/fees', `/api/students/${ids.b}/fees`, '/api/staff', '/api/tests', '/api/audit']) {
    const r = await sa.get(p);
    assert.equal(r.status, 403, p);
  }
  const r = await t3.get(`/api/reports/student/${ids.a}`);
  assert.equal(r.status, 403); // staff outside the class-subject
  const r2 = await t1.get(`/api/students/${ids.a}/fees`);
  assert.equal(r2.status, 403); // staff never see fees
});

test('#5 19/40 is flagged red, 20/40 is not', async () => {
  let r = await t1.post('/api/tests', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-07-08', title: 'Unit test 1', maxMarks: 40 });
  assert.equal(r.status, 201);
  ids.test = r.data.id;
  r = await t3.post('/api/tests', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-07-08', title: 'X', maxMarks: 40 });
  assert.equal(r.status, 403);
  r = await t1.put(`/api/tests/${ids.test}/results`, { entries: [{ studentId: ids.a, status: 'graded', marks: 41 }] });
  assert.equal(r.status, 400);
  r = await t1.put(`/api/tests/${ids.test}/results`, { entries: [
    { studentId: ids.a, status: 'graded', marks: 19, mistakes: 'Sign errors', practiceTopics: 'Linear equations', gradeLabel: 'D' },
    { studentId: ids.b, status: 'graded', marks: 20, gradeLabel: 'C' },
  ] });
  assert.equal(r.status, 200);
  r = await t1.get(`/api/tests/${ids.test}`);
  const byId = Object.fromEntries(r.data.rows.map((x) => [x.studentId, x]));
  assert.equal(byId[ids.a].below, true);
  assert.equal(byId[ids.b].below, false);
  r = await dir.get('/api/students?grade=10&board=CBSE');
  const list = Object.fromEntries(r.data.map((s) => [s.id, s]));
  assert.equal(list[ids.a].flagged, true);
  assert.equal(list[ids.b].flagged, false);
  r = await sa.get('/api/me/report?month=2027-07');
  assert.equal(r.data.tests[0].below, true);
  assert.equal(r.data.tests[0].practiceTopics, 'Linear equations');
});

test('#9 June-August creates exactly 3 records; toggling July Paid counts once; reversed range rejected', async () => {
  let r = await dir.get(`/api/students/${ids.a}/fees`);
  assert.deepEqual(r.data.months.map((m) => m.month), ['2027-06', '2027-07', '2027-08']);
  assert.equal(r.data.totals.total, 6000);
  const july = r.data.months[1].id;
  await dir.patch(`/api/fees/${july}`, { status: 'paid' });
  await dir.patch(`/api/fees/${july}`, { status: 'paid' });
  r = await dir.get(`/api/students/${ids.a}/fees`);
  assert.equal(r.data.totals.collected, 2000);
  assert.equal(r.data.totals.outstanding, 4000);
  assert.equal(r.data.student.advancePaid, 1000); // advance kept separate, not counted as collected
  r = await dir.post('/api/students', { name: 'Bad Range', email: 'bad@test.local', joiningDate: '2027-07-01', grade: 10, board: 'CBSE', subjectIds: [ids.maths], feeStartMonth: '2027-08', feeEndMonth: '2027-06', advancePaid: 0, monthlyFee: 100 });
  assert.equal(r.status, 400);
  r = await dir.post('/api/students', { name: 'Neg', email: 'neg@test.local', joiningDate: '2027-07-01', grade: 10, board: 'CBSE', subjectIds: [ids.maths], feeStartMonth: '2027-06', feeEndMonth: '2027-06', advancePaid: -5, monthlyFee: 100 });
  assert.equal(r.status, 400);
});

test('#7 discontinuation reduces the current month, stops future dues, preserves history', async () => {
  let r = await dir.post(`/api/students/${ids.b}/discontinue`, { date: '2027-07-20', reason: 'Moved city', adjustedAmount: 1200, adjustmentReason: 'Partial month' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await dir.get(`/api/students/${ids.b}/fees`);
  const [jul, aug, sep] = r.data.months;
  assert.equal(jul.amount, 2000);
  assert.equal(jul.adjustedAmount, 1200);
  assert.equal(aug.adjustedAmount, 0);
  assert.equal(sep.adjustedAmount, 0);
  assert.equal(r.data.totals.outstanding, 1200);
  // History preserved
  r = await dir.get(`/api/reports/student/${ids.b}?month=2027-07`);
  assert.equal(r.data.attendance.present, 1);
  assert.equal(r.data.tests.length, 1);
  // Account deactivated, sessions revoked
  r = await sb2.get('/api/me/report');
  assert.equal(r.status, 401);
  r = await new Client(srv.base).post('/api/auth/login', { email: 'b@test.local', password: 'NewPass123' });
  assert.equal(r.status, 403);
  // Paid month adjusted below receipts -> credit, receipts not erased
  r = await dir.post(`/api/students/${ids.a}/discontinue`, { date: '2027-07-25', reason: 'Exam break', adjustedAmount: 1200 });
  r = await dir.get(`/api/students/${ids.a}/fees`);
  assert.equal(r.data.totals.collected, 2000);
  assert.equal(r.data.totals.credit, 800);
  assert.equal(r.data.totals.outstanding, 2000); // June still unpaid, August stopped
});

test('#8 editing working days/pay does not rewrite previous payments', async () => {
  let r = await dir.post('/api/hr/payments', { staffId: ids.t1, month: '2027-06', amount: 15000, paidOn: '2027-07-01' });
  assert.equal(r.status, 201);
  r = await dir.post(`/api/staff/${ids.t1}/pay-rate`, { effectiveMonth: '2027-07', monthlyAmount: 18000, workingDays: 24 });
  assert.equal(r.status, 200);
  r = await dir.get('/api/hr/summary?month=2027-06');
  let row = r.data.rows.find((x) => x.staffId === ids.t1);
  assert.equal(row.rate.monthlyAmount, 15000);
  assert.equal(row.paid, 15000);
  r = await dir.get('/api/hr/summary?month=2027-07');
  row = r.data.rows.find((x) => x.staffId === ids.t1);
  assert.equal(row.rate.monthlyAmount, 18000);
  assert.equal(row.rate.workingDays, 24);
  r = await dir.get(`/api/hr/payments?staffId=${ids.t1}`);
  assert.equal(r.data[0].amount, 15000);
  r = await dir.put('/api/hr/attendance', { date: '2027-07-10', entries: [{ staffId: ids.t1, status: 'present' }] });
  assert.equal(r.status, 200);
  r = await dir.put('/api/hr/attendance', { date: '2027-07-11', entries: [{ staffId: ids.t1, status: 'present' }] });
  assert.equal(r.status, 400); // future
});

test('assignments: eligible completion records, secure attachments', async () => {
  let r = await t1.post('/api/files', undefined, { raw: Buffer.from('<html><script>alert(1)</script>'), headers: { 'content-type': 'application/pdf', 'x-filename': 'q.pdf' } });
  assert.equal(r.status, 400); // content does not match the declared type
  r = await t1.post('/api/files', undefined, { raw: Buffer.from('MZ...'), headers: { 'content-type': 'application/x-msdownload' } });
  assert.equal(r.status, 400);
  r = await t1.post('/api/files', undefined, { raw: pdf, headers: { 'content-type': 'application/pdf', 'x-filename': encodeURIComponent('../../etc/Worksheet 1.pdf') } });
  assert.equal(r.status, 201);
  assert.equal(r.data.filename, 'Worksheet 1.pdf');
  const fileId = r.data.id;
  r = await dir.post('/api/students', { name: 'Student D', email: 'd@test.local', joiningDate: '2027-07-10', grade: 10, board: 'CBSE', subjectIds: [ids.maths], feeStartMonth: '2027-07', feeEndMonth: '2027-07', advancePaid: 0, monthlyFee: 2000 });
  const d = new Client(srv.base);
  await d.loginAndActivate('d@test.local', r.data.temporaryPassword);
  ids.d = r.data.id;
  r = await t1.post('/api/assignments', { grade: 10, board: 'CBSE', subjectId: ids.maths, month: '2027-07', title: 'Worksheet 1', postedDate: '2027-07-09', fileId });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.students, 2); // A and B were both enrolled on the 07-09 posting date
  const aid = r.data.id;
  r = await t1.get(`/api/assignments/${aid}`);
  assert.ok(r.data.notAssigned.some((s) => s.id === ids.d)); // D joined later: not automatically assigned
  r = await t1.post(`/api/assignments/${aid}/assign`, { studentIds: [ids.d] });
  assert.equal(r.status, 200);
  r = await t1.put(`/api/assignments/${aid}/status`, { entries: [{ studentId: ids.d, completed: true }] });
  assert.equal(r.status, 200);
  r = await d.get('/api/me/report?month=2027-07');
  assert.deepEqual(r.data.assignmentSummary, { completed: 1, total: 1 });
  r = await d.get(`/api/files/${fileId}`);
  assert.equal(r.status, 200);
  r = await sc.get(`/api/files/${fileId}`);
  assert.equal(r.status, 403);
});

test('security: CSRF, cross-origin, forced password change, lockout', async () => {
  let r = await dir.post('/api/subjects', { name: 'Tamil' }, { csrf: false });
  assert.equal(r.status, 403);
  r = await dir.post('/api/subjects', { name: 'Tamil' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  r = await dir.post('/api/subjects', { name: 'Tamil' });
  assert.equal(r.status, 201);

  r = await dir.post('/api/staff', { name: 'New Teacher', email: 'new@test.local', joiningDate: '2027-07-10', mappings: [{ grade: 11, board: 'CBSE', subjectId: ids.maths }], workingDays: 20, monthlyAmount: 10000 });
  const fresh = new Client(srv.base);
  await fresh.login('new@test.local', r.data.temporaryPassword);
  r = await fresh.get('/api/dashboard');
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'PASSWORD_CHANGE_REQUIRED');

  const anon = new Client(srv.base);
  for (let i = 0; i < 5; i++) {
    r = await anon.post('/api/auth/login', { email: 't3@test.local', password: 'wrong-password1' });
    assert.equal(r.status, 401);
  }
  r = await anon.post('/api/auth/login', { email: 't3@test.local', password: 'NewPass123' });
  assert.equal(r.status, 429); // locked even with the right password
  r = await anon.post('/api/auth/login', { email: 'nobody@test.local', password: 'x' });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'Incorrect email or password.'); // no account enumeration
});

test('staff deactivation keeps history and requires a decision for orphaned classes', async () => {
  setToday('2027-07-10');
  let r = await dir.post('/api/sessions', { grade: 10, board: 'CBSE', subjectId: ids.maths, date: '2027-07-15', startTime: '10:00', endTime: '11:00', teacherIds: [ids.t2] });
  const solo = r.data.ids[0];
  r = await dir.post(`/api/staff/${ids.t2}/deactivate`, { date: '2027-07-10' });
  assert.equal(r.status, 400);
  r = await dir.post(`/api/staff/${ids.t2}/deactivate`, { date: '2027-07-10', actions: [{ sessionId: solo, action: 'reassign', replacementId: ids.t1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await dir.get('/api/sessions?from=2027-07-15&to=2027-07-15');
  assert.deepEqual(r.data[0].teachers.map((t) => t.id), [ids.t1]);
  r = await t2.get('/api/dashboard');
  assert.equal(r.status, 401);
  r = await dir.get('/api/staff/eligible?grade=10&board=CBSE&subjectId=' + ids.maths);
  assert.ok(!r.data.some((s) => s.id === ids.t2));
});
