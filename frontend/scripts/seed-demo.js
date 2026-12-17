// Demo data for LOCAL DEVELOPMENT ONLY.
// Builds ~8 weeks of realistic history by driving the real API while stepping
// a simulated clock forward day by day, so every business rule is enforced.
//
//   npm run seed:demo          (stop `npm run dev` first; needs an empty local DB)
//
// All demo accounts use the password Demo@1234.
import 'dotenv/config';

if (process.env.DATABASE_URL || process.env.NODE_ENV === 'production' || process.env.VERCEL) {
  console.error('Refusing to seed: demo data is for the local embedded database only.');
  process.exit(1);
}
process.env.DIRECTOR_EMAIL = 'director@demo.rtc';
process.env.DIRECTOR_PASSWORD = 'Start@1234';
process.env.DIRECTOR_NAME = 'R. Selvam';

const { todayIST, addDays, monthOf, addMonths, monthRange } = await import('../api/_lib/dates.js');
const realToday = todayIST();
const setToday = (d) => { process.env.RTC_FAKE_TODAY = d; };

const { createApp, ensureBootstrap } = await import('../api/_lib/app.js');
const { getDb } = await import('../api/_lib/db.js');
const { hashPassword } = await import('../api/_lib/security.js');

const db = await getDb();
const existing = await db.query('SELECT count(*) AS n FROM rtc.students');
if (existing[0].n > 0) {
  console.error('The local database already has students. Delete frontend/.data/pglite to reseed.');
  process.exit(1);
}

await ensureBootstrap();
const app = createApp();
const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;

class Client {
  constructor() { this.cookie = ''; this.csrf = ''; }
  async req(method, path, body) {
    const h = { 'content-type': 'application/json' };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf) h['x-csrf-token'] = this.csrf;
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data?.error}`);
    return data;
  }
  get(p) { return this.req('GET', p); }
  post(p, b) { return this.req('POST', p, b ?? {}); }
  put(p, b) { return this.req('PUT', p, b); }
  patch(p, b) { return this.req('PATCH', p, b); }
  async activate(email, temp) {
    await this.post('/api/auth/login', { email, password: temp });
    this.csrf = (await this.get('/api/auth/me')).csrfToken;
    await this.post('/api/auth/change-password', { currentPassword: temp, newPassword: 'Demo@1234' });
    return this;
  }
}

// Deterministic pseudo-random so reseeding gives the same picture.
let seed = 42;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

const start = addDays(realToday, -56);
setToday(start);
const dir = await new Client().activate('director@demo.rtc', 'Start@1234');
const meta = await dir.get('/api/meta');
const sub = Object.fromEntries(meta.subjects.map((s) => [s.name, s.id]));

const STAFF = [
  { key: 'priya', name: 'Priya Raman', maps: [[10, 'CBSE', 'Mathematics'], [10, 'State Board', 'Mathematics'], [9, 'CBSE', 'Mathematics']], pay: 28000 },
  { key: 'arun', name: 'Arun Kumar', maps: [[10, 'CBSE', 'Science'], [9, 'CBSE', 'Science']], pay: 24000 },
  { key: 'meena', name: 'Meena Sundaram', maps: [[10, 'CBSE', 'Mathematics'], [12, 'State Board', 'Physics']], pay: 26000 },
  { key: 'karthik', name: 'Karthik Venkat', maps: [[12, 'State Board', 'Chemistry'], [11, 'CBSE', 'Physics']], pay: 25000 },
];
const teachers = {};
for (const s of STAFF) {
  const email = `${s.key}@demo.rtc`;
  const r = await dir.post('/api/staff', {
    name: s.name, email, phone: '98400' + String(10000 + Math.floor(rand() * 89999)), joiningDate: start,
    mappings: s.maps.map(([grade, board, subject]) => ({ grade, board, subjectId: sub[subject] })), workingDays: 24, monthlyAmount: s.pay,
  });
  teachers[s.key] = { id: r.id, c: await new Client().activate(email, r.temporaryPassword) };
}

const COMBOS = [
  { g: 10, b: 'CBSE', s: 'Mathematics', t: ['priya', 'meena'], days: [1, 3, 5], time: ['16:00', '17:00'], topics: ['Real numbers', 'Polynomials', 'Pair of linear equations', 'Quadratic equations', 'Arithmetic progressions', 'Triangles', 'Coordinate geometry', 'Trigonometry'] },
  { g: 10, b: 'CBSE', s: 'Science', t: ['arun'], days: [1, 3, 5], time: ['17:00', '18:00'], topics: ['Chemical reactions', 'Acids, bases and salts', 'Metals and non-metals', 'Life processes', 'Control and coordination', 'Light — reflection', 'Electricity'] },
  { g: 10, b: 'State Board', s: 'Mathematics', t: ['priya'], days: [2, 4], time: ['16:00', '17:00'], topics: ['Sets and functions', 'Numbers and sequences', 'Algebra', 'Geometry', 'Coordinate geometry', 'Mensuration'] },
  { g: 9, b: 'CBSE', s: 'Mathematics', t: ['priya'], days: [2, 4], time: ['17:00', '18:00'], topics: ['Number systems', 'Polynomials', 'Coordinate geometry', 'Linear equations', 'Lines and angles'] },
  { g: 9, b: 'CBSE', s: 'Science', t: ['arun'], days: [2, 4], time: ['16:00', '17:00'], topics: ['Matter in our surroundings', 'Atoms and molecules', 'The fundamental unit of life', 'Motion', 'Force and laws of motion'] },
  { g: 12, b: 'State Board', s: 'Physics', t: ['meena'], days: [2, 4], time: ['18:00', '19:00'], topics: ['Electrostatics', 'Current electricity', 'Magnetism', 'Electromagnetic induction', 'Optics'] },
  { g: 12, b: 'State Board', s: 'Chemistry', t: ['karthik'], days: [1, 3, 5], time: ['18:00', '19:00'], topics: ['Metallurgy', 'p-block elements', 'Coordination chemistry', 'Solid state', 'Chemical kinetics'] },
  { g: 11, b: 'CBSE', s: 'Physics', t: ['karthik'], days: [2, 4], time: ['17:00', '18:00'], topics: ['Units and measurement', 'Motion in a straight line', 'Laws of motion', 'Work, energy and power'] },
];

const NAMES = ['Aditi Krishnan', 'Rahul Prakash', 'Sneha Balaji', 'Vikram Raj', 'Divya Natarajan', 'Harish Gopal', 'Keerthana Mohan', 'Surya Narayanan', 'Lakshmi Iyer', 'Pranav Shankar', 'Nithya Rajesh', 'Arjun Mani', 'Swetha Kannan', 'Gokul Ramesh', 'Janani Murali', 'Varun Senthil'];
const STUDENTS = [
  [10, 'CBSE', ['Mathematics', 'Science']], [10, 'CBSE', ['Mathematics', 'Science']], [10, 'CBSE', ['Mathematics']], [10, 'CBSE', ['Mathematics', 'Science']],
  [10, 'CBSE', ['Science']], [10, 'State Board', ['Mathematics']], [10, 'State Board', ['Mathematics']], [9, 'CBSE', ['Mathematics', 'Science']],
  [9, 'CBSE', ['Mathematics', 'Science']], [9, 'CBSE', ['Mathematics']], [12, 'State Board', ['Physics', 'Chemistry']], [12, 'State Board', ['Physics', 'Chemistry']],
  [12, 'State Board', ['Chemistry']], [11, 'CBSE', ['Physics']], [10, 'CBSE', ['Mathematics', 'Science']], [9, 'CBSE', ['Science']],
];
const students = [];
const joinOffsets = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 30, 37]; // two students join later
const ability = NAMES.map(() => 0.35 + rand() * 0.6);
ability[2] = 0.38; ability[9] = 0.42; // a couple of students who need attention

// Schedule up to 12 weeks of classes from the start date.
for (const c of COMBOS) {
  for (const wd of c.days) {
    let d = start;
    while (new Date(`${d}T00:00:00Z`).getUTCDay() !== wd) d = addDays(d, 1);
    await dir.post('/api/sessions', {
      grade: c.g, board: c.b, subjectId: sub[c.s], date: d, startTime: c.time[0], endTime: c.time[1],
      topic: c.topics[0], teacherIds: c.t.map((k) => teachers[k].id), repeatWeeks: 11,
    });
  }
}

const studentClients = [];
const notices = [
  { at: 3, title: 'Welcome to the new term', message: 'Classes run Monday to Friday. Please carry your notebooks and arrive 5 minutes early.', audience: 'all' },
  { at: 20, title: 'Monthly fee reminder', message: 'Fees for the month are due by the 10th. Please contact the office for any queries.', audience: 'students' },
  { at: 34, title: 'Staff meeting on Saturday', message: 'All teachers: review meeting at 11:00 AM on Saturday to plan unit tests.', audience: 'staff' },
  { at: 50, title: 'Revision week', message: 'Next week is revision week. Bring all previous test papers.', audience: 'class', grade: 10, board: 'CBSE' },
];

let day = start;
let dayIndex = 0;
const asgCount = {};
const discontinueAt = 44;
let workCount = 0;
while (day <= realToday) {
  setToday(day);
  // Enroll students on their joining day.
  for (let i = 0; i < STUDENTS.length; i++) {
    if (joinOffsets[i] !== dayIndex) continue;
    const [g, b, subs] = STUDENTS[i];
    const email = `${NAMES[i].split(' ')[0].toLowerCase()}@demo.rtc`;
    const r = await dir.post('/api/students', {
      name: NAMES[i], email, joiningDate: day, grade: g, board: b, subjectIds: subs.map((s) => sub[s]),
      school: ['Velammal Vidyalaya', 'PSBB', 'Chettinad Vidyashram', 'DAV Public School'][i % 4], phone: '9445' + String(100000 + i * 7919).slice(0, 6),
      address: `${12 + i}, ${['Anna Nagar', 'T. Nagar', 'Adyar', 'Velachery'][i % 4]}, Chennai`,
      fatherName: `${NAMES[i].split(' ')[1]} ${['K', 'S', 'R', 'M'][i % 4]}`, fatherOccupation: ['Engineer', 'Business', 'Teacher', 'Doctor'][i % 4],
      motherName: ['Revathi', 'Kavitha', 'Uma', 'Sudha'][i % 4], motherOccupation: ['Homemaker', 'Accountant', 'Teacher', 'Nurse'][i % 4],
      feeStartMonth: monthOf(day), feeEndMonth: addMonths(monthOf(day), 11), advancePaid: i % 3 === 0 ? 2000 : 0, monthlyFee: g >= 11 ? 3000 : 2500,
    });
    students[i] = { id: r.id, grade: g, board: b, subs };
    studentClients[i] = await new Client().activate(email, r.temporaryPassword);
  }

  for (const n of notices.filter((x) => x.at === dayIndex)) {
    const { at, ...body } = n;
    await dir.post('/api/notices', body);
  }

  const isWeekday = ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
  if (isWeekday) {
    await dir.put('/api/hr/attendance', {
      date: day,
      entries: Object.values(teachers).map((t) => ({ staffId: t.id, status: rand() < 0.93 ? 'present' : rand() < 0.5 ? 'leave' : 'half_day' })),
    });
  }

  // Cancel one class for a holiday.
  if (dayIndex === 23) {
    const ss = await dir.get(`/api/sessions?from=${day}&to=${day}`);
    if (ss[0]) await dir.post(`/api/sessions/${ss[0].id}/cancel`, { reason: 'Local holiday' });
  }

  const sessions = (await dir.get(`/api/sessions?from=${day}&to=${day}`)).filter((s) => s.status === 'scheduled');
  for (const s of sessions) {
    const combo = COMBOS.find((c) => c.g === s.grade && c.b === s.board && sub[c.s] === s.subjectId);
    const t = teachers[combo.t[Math.floor(rand() * combo.t.length)]];
    const roster = await t.c.get(`/api/sessions/${s.id}/roster`);
    // Leave today's last classes unmarked so the "pending" state is visible.
    if (day === realToday && s.startTime >= '17:00') continue;
    if (roster.students.length) {
      await t.c.put(`/api/sessions/${s.id}/attendance`, {
        entries: roster.students.map((st) => ({ studentId: st.id, status: rand() < 0.88 ? 'present' : 'absent' })),
      });
    }
    const topic = combo.topics[Math.min(combo.topics.length - 1, Math.floor(dayIndex / 8))];
    if (rand() < 0.85) {
      await t.c.post('/api/work-logs', { workDate: day, grade: s.grade, board: s.board, subjectId: s.subjectId, sessionId: s.id, topic, notes: rand() < 0.5 ? 'Worked through textbook exercises; homework assigned.' : 'Concept explanation followed by board practice.' });
      workCount++;
    }
    // Fortnightly test per combo (on the combo's first weekday of the week).
    const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (wd === combo.days[0] && Math.floor(dayIndex / 7) % 2 === 1) {
      const max = [25, 40, 50][Math.floor(rand() * 3)];
      const test = await t.c.post('/api/tests', { grade: s.grade, board: s.board, subjectId: s.subjectId, date: day, title: `Unit test — ${topic}`, maxMarks: max });
      const detail = await t.c.get(`/api/tests/${test.id}`);
      const entries = detail.rows.map((r) => {
        const idx = students.findIndex((x) => x && x.id === r.studentId);
        if (rand() < 0.07) return { studentId: r.studentId, status: 'absent' };
        const p = Math.max(0.15, Math.min(1, ability[idx] + (rand() - 0.5) * 0.25 + dayIndex / 400));
        const marks = Math.round(p * max * 2) / 2;
        const low = marks * 2 < max;
        return {
          studentId: r.studentId, status: 'graded', marks,
          gradeLabel: meta.gradeBands.find((bnd) => (marks / max) * 100 >= bnd.min).label,
          mistakes: low ? 'Formula application errors; incomplete steps.' : rand() < 0.4 ? 'Minor calculation slips.' : '',
          practiceTopics: low ? `${topic} — revise worked examples` : '',
        };
      });
      if (entries.length) await t.c.put(`/api/tests/${test.id}/results`, { entries });
    }
    // Weekly assignment per combo, up to four per month.
    const k = `${s.grade}|${s.board}|${s.subjectId}|${monthOf(day)}`;
    if (wd === combo.days[0] && (asgCount[k] || 0) < 4) {
      asgCount[k] = (asgCount[k] || 0) + 1;
      const a = await t.c.post('/api/assignments', {
        grade: s.grade, board: s.board, subjectId: s.subjectId, month: monthOf(day), title: `Assignment ${asgCount[k]} — ${topic}`,
        description: 'Solve all questions in your notebook. Show every step.', postedDate: day, dueDate: addDays(day, 5),
      });
      asgCount[`${k}|ids`] = [...(asgCount[`${k}|ids`] || []), a.id];
    }
  }

  // Fees: most families pay on the 5th of each month.
  if (day.endsWith('-05')) {
    const fees = await dir.get(`/api/fees?month=${monthOf(day)}`);
    for (const f of fees.rows) if (rand() < 0.8) await dir.patch(`/api/fees/${f.id}`, { status: 'paid' });
    const prev = addMonths(monthOf(day), -1);
    for (const [key, t] of Object.entries(teachers)) {
      const pay = STAFF.find((s) => s.key === key).pay;
      if (prev >= monthOf(start)) await dir.post('/api/hr/payments', { staffId: t.id, month: prev, amount: pay, paidOn: day, method: 'Bank transfer' });
    }
  }

  if (dayIndex === discontinueAt) {
    await dir.post(`/api/students/${students[13].id}/discontinue`, { date: day, reason: 'Family relocated to Coimbatore', adjustedAmount: 1500, adjustmentReason: 'Left mid-month' });
  }

  day = addDays(day, 1);
  dayIndex++;
}

// Completion: mark most assignments complete (teachers do this after checking notebooks).
setToday(realToday);
for (const [k, ids] of Object.entries(asgCount)) {
  if (!k.endsWith('|ids')) continue;
  const [g, b, subjectId] = k.split('|');
  const combo = COMBOS.find((c) => c.g === Number(g) && c.b === b && sub[c.s] === Number(subjectId));
  const t = teachers[combo.t[0]];
  for (const aid of ids) {
    const d = await t.c.get(`/api/assignments/${aid}`);
    const posted = d.assignment.postedDate;
    if (addDays(posted, 4) > realToday) continue;
    const entries = d.rows.map((r) => ({ studentId: r.studentId, completed: rand() < 0.8 }));
    if (entries.length) await t.c.put(`/api/assignments/${aid}/status`, { entries });
    if (d.notAssigned.length && rand() < 0.5) await t.c.post(`/api/assignments/${aid}/assign`, { studentIds: d.notAssigned.map((x) => x.id) });
  }
}

// Demo accounts: one shared password, no forced change.
const hash = await hashPassword('Demo@1234');
await db.query("UPDATE rtc.users SET password_hash = $1, must_change_password = false WHERE email LIKE '%@demo.rtc'", [hash]);

server.close();
const counts = await db.query(`SELECT (SELECT count(*) FROM rtc.students) s, (SELECT count(*) FROM rtc.class_sessions) c,
  (SELECT count(*) FROM rtc.attendance) a, (SELECT count(*) FROM rtc.test_results) r, (SELECT count(*) FROM rtc.assignments) asg`);
console.log(`\nDemo data ready (${monthRange(monthOf(start), monthOf(realToday)).length} months):`, counts[0], `work logs: ${workCount}`);
console.log('\nSign in with password Demo@1234 as:');
console.log('  Director : director@demo.rtc');
console.log('  Teacher  : priya@demo.rtc  (also arun, meena, karthik)');
console.log('  Student  : aditi@demo.rtc  (also rahul, sneha, vikram, ...)\n');
process.exit(0);
