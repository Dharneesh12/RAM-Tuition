import express from 'express';
import { z } from 'zod';
import {
  h, parse, requireRole, notFound, forbidden, zGrade, zBoard, zMonth, zId, staffCombos, comboKey, academicScope, inScope, eligibleStudents,
} from '../core.js';
import { todayIST, monthOf, monthStart, monthEnd, monthRange, addDays, addMonths } from '../dates.js';
import { aggregateAttendance, monthlyComparison, latestFlags, isBelowHalf, percent, feeTotals } from '../logic.js';
import { EXPECTED_PER_MONTH } from './assignments.js';

const r = express.Router();

// ---- Student report (STU-02..06, DIR-03, STF-04) ------------------------------
// scope: null = all subjects; otherwise array of combos the viewer may see.
export async function buildStudentReport(q, studentId, month, scope) {
  const [s] = await q.query(
    `SELECT st.id, u.name, st.student_code AS code, st.grade, st.board, st.joining_date AS "joiningDate", st.end_date AS "endDate", u.status
       FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE st.id = $1`,
    [studentId],
  );
  if (!s) throw notFound('Student not found.');
  const today = todayIST();
  const lastDay = s.endDate ? addDays(s.endDate, -1) : today;
  const lastMonth = monthOf(lastDay < today ? lastDay : today);
  const firstMonth = monthOf(s.joiningDate);
  const months = monthRange(firstMonth, lastMonth).reverse();
  const sel = month || months[0] || firstMonth;
  const base = { student: s, months, month: sel };
  if (!months.includes(sel)) {
    return { ...base, outOfRange: true, attendance: null, tests: [], assignments: [], subjects: [], trend: [] };
  }
  const allowed = (g, b, sub) => inScope(scope, g, b, sub);

  const enrol = await q.query(
    `SELECT ss.grade, ss.board, ss.subject_id AS "subjectId", sb.name AS subject, ss.start_date AS "startDate", ss.end_date AS "endDate"
       FROM rtc.student_subjects ss JOIN rtc.subjects sb ON sb.id = ss.subject_id WHERE ss.student_id = $1`,
    [studentId],
  );
  const visibleEnrol = enrol.filter((e) => allowed(e.grade, e.board, e.subjectId));
  const subjectNames = Object.fromEntries(enrol.map((e) => [e.subjectId, e.subject]));

  // Attendance: eligible, non-cancelled sessions in the month up to today, never before joining.
  const from = monthStart(sel) < s.joiningDate ? s.joiningDate : monthStart(sel);
  const to = [monthEnd(sel), lastDay].sort()[0];
  const sess = await q.query(
    `SELECT cs.id, cs.date, cs.grade, cs.board, cs.subject_id AS "subjectId", a.status
       FROM rtc.class_sessions cs
       JOIN rtc.student_subjects ss ON ss.student_id = $1 AND ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
            AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
       LEFT JOIN rtc.attendance a ON a.session_id = cs.id AND a.student_id = $1
      WHERE cs.status = 'scheduled' AND cs.date BETWEEN $2 AND $3`,
    [studentId, from, to],
  );
  const att = aggregateAttendance(sess.filter((x) => allowed(x.grade, x.board, x.subjectId)).map((x) => ({ date: x.date, subjectId: x.subjectId, status: x.status })));

  // Tests: all graded history (for comparison) + this month's rows.
  const results = await q.query(
    `SELECT t.id AS "testId", t.title, t.test_date AS date, t.grade, t.board, t.subject_id AS "subjectId", sb.name AS subject, t.max_marks AS "maxMarks",
            tr.status, tr.marks, tr.mistakes, tr.practice_topics AS "practiceTopics", tr.grade_label AS "gradeLabel"
       FROM rtc.test_results tr JOIN rtc.tests t ON t.id = tr.test_id JOIN rtc.subjects sb ON sb.id = t.subject_id
      WHERE tr.student_id = $1 AND t.test_date >= $2 AND t.test_date <= $3
      ORDER BY t.test_date, t.id`,
    [studentId, s.joiningDate, monthEnd(sel)],
  );
  const scoped = results.filter((x) => allowed(x.grade, x.board, x.subjectId));
  const cmp = monthlyComparison(scoped.map((x) => ({ ...x, month: monthOf(x.date) })));
  const tests = scoped.filter((x) => monthOf(x.date) === sel).map((x) => {
    const c = cmp.get(`${x.subjectId}|${sel}`);
    return {
      ...x,
      pct: x.status === 'graded' ? percent(x.marks, x.maxMarks) : null,
      below: x.status === 'graded' && isBelowHalf(x.marks, x.maxMarks),
      improvement: c ? { status: c.status, delta: c.delta, monthPct: c.pct } : null,
    };
  }).reverse();
  const trend = [...cmp.values()].map((c) => ({ subjectId: c.subjectId, subject: subjectNames[c.subjectId], month: c.month, pct: c.pct, status: c.status, delta: c.delta }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const monthSummary = [...cmp.values()].filter((c) => c.month === sel).map((c) => ({
    subjectId: c.subjectId, subject: subjectNames[c.subjectId], pct: c.pct, obtained: c.obtained, max: c.max, status: c.status, delta: c.delta,
  }));

  // Assignments for the month.
  const asg = await q.query(
    `SELECT a.id, a.title, a.description, a.grade, a.board, a.subject_id AS "subjectId", sb.name AS subject, a.posted_date AS "postedDate",
            a.due_date AS "dueDate", a.file_id AS "fileId", fl.filename, s.completed
       FROM rtc.assignment_status s JOIN rtc.assignments a ON a.id = s.assignment_id JOIN rtc.subjects sb ON sb.id = a.subject_id
       LEFT JOIN rtc.files fl ON fl.id = a.file_id
      WHERE s.student_id = $1 AND a.month = $2 ORDER BY a.posted_date, a.id`,
    [studentId, monthStart(sel)],
  );
  const assignments = asg.filter((a) => allowed(a.grade, a.board, a.subjectId));

  const subjectIds = [...new Set([...visibleEnrol.map((e) => e.subjectId), ...Object.keys(att.subjects).map(Number), ...scoped.map((x) => x.subjectId)])];
  const flags = latestFlags(scoped.map((x) => ({ ...x })));
  return {
    ...base,
    outOfRange: false,
    subjects: subjectIds.map((id) => ({
      subjectId: id,
      subject: subjectNames[id],
      attendance: att.subjects[id] || { present: 0, absent: 0, pending: 0, percentage: null, presentDates: [], absentDates: [], pendingDates: [] },
      latest: flags[id] || null,
    })),
    attendance: att.overall,
    tests,
    monthSummary,
    trend,
    assignments,
    assignmentSummary: { completed: assignments.filter((a) => a.completed).length, total: assignments.length },
    flagged: Object.values(flags).some((f) => f.below),
  };
}

r.get('/me/report', requireRole('student'), h(async (req, res) => {
  const { month } = parse(z.object({ month: zMonth.optional() }), req.query);
  res.json(await buildStudentReport(req.db, req.studentId, month, null));
}));

r.get('/reports/student/:id', requireRole('director', 'staff'), h(async (req, res) => {
  const id = parse(zId, req.params.id);
  const { month } = parse(z.object({ month: zMonth.optional() }), req.query);
  const scope = await academicScope(req);
  if (scope !== null) {
    const enrol = await req.db.query('SELECT grade, board, subject_id FROM rtc.student_subjects WHERE student_id = $1 AND (end_date IS NULL OR end_date > $2)', [id, todayIST()]);
    if (!enrol.some((e) => inScope(scope, e.grade, e.board, e.subject_id))) throw forbidden('This student is not in your assigned classes.');
  }
  res.json(await buildStudentReport(req.db, id, month, scope));
}));

// ---- Class report: one class-subject, per-student attendance/test/assignments ----
r.get('/reports/class', requireRole('director', 'staff'), h(async (req, res) => {
  const f = parse(z.object({ grade: zGrade, board: zBoard, subjectId: zId, month: zMonth.optional() }), req.query);
  const scope = await academicScope(req);
  if (!inScope(scope, f.grade, f.board, f.subjectId)) throw forbidden('You are not assigned to this class and subject.');
  const today = todayIST();
  const month = f.month || monthOf(today);
  const students = await eligibleStudents(req.db, { ...f, date: month === monthOf(today) ? today : monthEnd(month) });
  const ids = students.map((s) => s.id);
  if (!ids.length) return res.json({ month, students: [] });
  const sess = await req.db.query(
    `SELECT cs.date, ss.student_id, a.status FROM rtc.class_sessions cs
       JOIN rtc.student_subjects ss ON ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
            AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
       JOIN rtc.students st ON st.id = ss.student_id AND st.joining_date <= cs.date AND (st.end_date IS NULL OR cs.date < st.end_date)
       LEFT JOIN rtc.attendance a ON a.session_id = cs.id AND a.student_id = ss.student_id
      WHERE cs.grade = $1 AND cs.board = $2 AND cs.subject_id = $3 AND cs.status = 'scheduled'
        AND cs.date BETWEEN $4 AND $5 AND cs.date <= $6 AND ss.student_id = ANY($7::int[])`,
    [f.grade, f.board, f.subjectId, monthStart(month), monthEnd(month), today, ids],
  );
  const results = await req.db.query(
    `SELECT tr.student_id, t.id AS "testId", t.test_date AS date, tr.status, tr.marks, t.max_marks AS "maxMarks"
       FROM rtc.test_results tr JOIN rtc.tests t ON t.id = tr.test_id
      WHERE t.grade = $1 AND t.board = $2 AND t.subject_id = $3 AND tr.student_id = ANY($4::int[])`,
    [f.grade, f.board, f.subjectId, ids],
  );
  const asg = await req.db.query(
    `SELECT s.student_id, s.completed FROM rtc.assignment_status s JOIN rtc.assignments a ON a.id = s.assignment_id
      WHERE a.grade = $1 AND a.board = $2 AND a.subject_id = $3 AND a.month = $4 AND s.student_id = ANY($5::int[])`,
    [f.grade, f.board, f.subjectId, monthStart(month), ids],
  );
  const out = students.map((s) => {
    const mine = sess.filter((x) => x.student_id === s.id).map((x) => ({ date: x.date, subjectId: f.subjectId, status: x.status }));
    const att = aggregateAttendance(mine).overall;
    const res2 = results.filter((x) => x.student_id === s.id).map((x) => ({ ...x, subjectId: f.subjectId }));
    const latest = latestFlags(res2)[f.subjectId] || null;
    const a = asg.filter((x) => x.student_id === s.id);
    return {
      ...s,
      attendance: { percentage: att.percentage, present: att.present, absent: att.absent, pending: att.pending },
      latest,
      flagged: Boolean(latest?.below),
      assignments: { completed: a.filter((x) => x.completed).length, total: a.length },
    };
  });
  res.json({ month, students: out });
}));

// ---- Dashboards -------------------------------------------------------------------
const TODAY_SESSIONS = `SELECT cs.id, to_char(cs.start_time,'HH24:MI') AS "startTime", to_char(cs.end_time,'HH24:MI') AS "endTime",
  cs.grade, cs.board, cs.subject_id AS "subjectId", sb.name AS subject, cs.topic, cs.status, cs.cancel_reason AS "cancelReason", cs.date,
  COALESCE((SELECT json_agg(json_build_object('id', t.staff_id, 'name', u.name) ORDER BY u.name) FROM rtc.session_teachers t
     JOIN rtc.staff s2 ON s2.id = t.staff_id JOIN rtc.users u ON u.id = s2.user_id WHERE t.session_id = cs.id), '[]'::json) AS teachers,
  (SELECT count(*) FROM rtc.attendance a WHERE a.session_id = cs.id) AS "markedCount",
  (SELECT count(*) FROM rtc.attendance a WHERE a.session_id = cs.id AND a.status = 'present') AS "presentCount",
  (SELECT count(*) FROM rtc.student_subjects ss JOIN rtc.students st ON st.id = ss.student_id
    WHERE ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
      AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
      AND st.joining_date <= cs.date AND (st.end_date IS NULL OR cs.date < st.end_date)) AS "rosterCount"
  FROM rtc.class_sessions cs JOIN rtc.subjects sb ON sb.id = cs.subject_id`;

async function flaggedStudents(q, scope) {
  const rows = await q.query(
    `SELECT DISTINCT ON (tr.student_id, t.grade, t.board, t.subject_id)
            tr.student_id AS "studentId", u.name, st.student_code AS code, t.grade, t.board, t.subject_id AS "subjectId", sb.name AS subject,
            tr.marks, t.max_marks AS "maxMarks", t.title, t.test_date AS date
       FROM rtc.test_results tr JOIN rtc.tests t ON t.id = tr.test_id JOIN rtc.subjects sb ON sb.id = t.subject_id
       JOIN rtc.students st ON st.id = tr.student_id JOIN rtc.users u ON u.id = st.user_id
      WHERE tr.status = 'graded' AND u.status = 'active'
      ORDER BY tr.student_id, t.grade, t.board, t.subject_id, t.test_date DESC, t.id DESC`,
  );
  return rows.filter((x) => inScope(scope, x.grade, x.board, x.subjectId) && isBelowHalf(x.marks, x.maxMarks))
    .map((x) => ({ ...x, pct: percent(x.marks, x.maxMarks) }));
}

r.get('/dashboard', h(async (req, res) => {
  const q = req.db;
  const today = todayIST();
  const month = monthOf(today);
  const role = req.user.role;

  if (role === 'director') {
    const [counts] = await q.query(
      `SELECT (SELECT count(*) FROM rtc.students st JOIN rtc.users u ON u.id = st.user_id WHERE u.status = 'active') AS students,
              (SELECT count(*) FROM rtc.staff st JOIN rtc.users u ON u.id = st.user_id WHERE u.status = 'active') AS staff,
              (SELECT count(*) FROM rtc.class_sessions WHERE date = $1 AND status = 'scheduled') AS "classesToday",
              (SELECT count(*) FROM rtc.class_sessions WHERE date = $1 AND status = 'cancelled') AS "cancelledToday"`,
      [today],
    );
    const sessions = await q.query(`${TODAY_SESSIONS} WHERE cs.date = $1 ORDER BY cs.start_time`, [today]);
    const fees = await q.query(`SELECT to_char(month,'YYYY-MM') AS month, amount, adjusted_amount AS "adjustedAmount", status, paid_amount AS "paidAmount" FROM rtc.fee_months`);
    const thisMonth = fees.filter((f) => f.month === month);
    const work = await q.query(
      `SELECT w.id, u.name AS "staffName", w.work_date AS "workDate", w.grade, w.board, sb.name AS subject, w.topic
         FROM rtc.work_logs w JOIN rtc.staff st ON st.id = w.staff_id JOIN rtc.users u ON u.id = st.user_id JOIN rtc.subjects sb ON sb.id = w.subject_id
        ORDER BY w.work_date DESC, w.id DESC LIMIT 6`,
    );
    const staffAtt = await q.query(
      `SELECT count(*) FILTER (WHERE a.status IS NOT NULL) AS marked, count(*) FILTER (WHERE a.status = 'present' OR a.status = 'half_day') AS present, count(*) AS total
         FROM rtc.staff st LEFT JOIN rtc.staff_attendance a ON a.staff_id = st.id AND a.date = $1
        WHERE st.joining_date <= $1 AND (st.end_date IS NULL OR $1 < st.end_date)`,
      [today],
    );
    // Last 6 months collected vs due, for the trend chart.
    const feeTrend = [];
    for (let i = 5; i >= 0; i--) {
      const m = addMonths(month, -i);
      const t = feeTotals(fees.filter((f) => f.month === m), month);
      feeTrend.push({ month: m, collected: t.collected, outstanding: t.outstanding });
    }
    const flagged = await flaggedStudents(q, null);
    return res.json({
      role, today, counts, sessions,
      fees: { month: feeTotals(thisMonth, month), overall: feeTotals(fees, month), trend: feeTrend },
      staffAttendance: staffAtt[0],
      flagged: flagged.slice(0, 50),
      flaggedCount: new Set(flagged.map((f) => f.studentId)).size,
      recentWork: work,
    });
  }

  if (role === 'staff') {
    const sessions = await q.query(
      `${TODAY_SESSIONS} WHERE cs.date BETWEEN $1 AND $2 AND EXISTS (SELECT 1 FROM rtc.session_teachers t WHERE t.session_id = cs.id AND t.staff_id = $3)
       ORDER BY cs.date, cs.start_time`,
      [today, addDays(today, 6), req.staffId],
    );
    const combos = await staffCombos(q, req.staffId);
    const flagged = await flaggedStudents(q, combos);
    const asg = await q.query(
      `SELECT grade, board, subject_id AS "subjectId", count(*) AS posted FROM rtc.assignments WHERE month = $1 GROUP BY grade, board, subject_id`,
      [monthStart(month)],
    );
    const workToday = await q.query('SELECT count(*) AS n FROM rtc.work_logs WHERE staff_id = $1 AND work_date = $2', [req.staffId, today]);
    return res.json({
      role, today,
      today_sessions: sessions.filter((s) => s.date === today),
      upcoming: sessions.filter((s) => s.date > today),
      combos: combos.map((c) => ({
        ...c,
        assignmentsPosted: asg.find((a) => comboKey(a.grade, a.board, a.subjectId) === comboKey(c.grade, c.board, c.subjectId))?.posted || 0,
        assignmentsExpected: EXPECTED_PER_MONTH,
      })),
      flagged,
      workLoggedToday: workToday[0].n,
    });
  }

  // student
  const report = await buildStudentReport(q, req.studentId, null, null);
  const sessions = await q.query(
    `${TODAY_SESSIONS} WHERE cs.date BETWEEN $1 AND $2 AND EXISTS (
       SELECT 1 FROM rtc.student_subjects ss JOIN rtc.students st ON st.id = ss.student_id
        WHERE ss.student_id = $3 AND ss.grade = cs.grade AND ss.board = cs.board AND ss.subject_id = cs.subject_id
          AND ss.start_date <= cs.date AND (ss.end_date IS NULL OR cs.date < ss.end_date)
          AND st.joining_date <= cs.date AND (st.end_date IS NULL OR cs.date < st.end_date))
     ORDER BY cs.date, cs.start_time`,
    [today, addDays(today, 6), req.studentId],
  );
  const strip = (s) => ({ ...s, markedCount: undefined, presentCount: undefined, rosterCount: undefined });
  res.json({
    role, today,
    today_sessions: sessions.filter((s) => s.date === today).map(strip),
    upcoming: sessions.filter((s) => s.date > today).map(strip),
    report,
  });
}));

export default r;
