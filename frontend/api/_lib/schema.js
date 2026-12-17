// Database schema. Idempotent: safe to run on every cold start.
// Everything lives in its own `rtc` schema so it never collides with other
// tables in a shared database. Integrity rules are enforced by constraints,
// not only by application code.
export const SCHEMA_SQL = `
BEGIN;
SELECT pg_advisory_xact_lock(727274);
CREATE SCHEMA IF NOT EXISTS rtc;

CREATE TABLE IF NOT EXISTS rtc.users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('director','staff','student')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  password_changed_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON rtc.users (lower(email));

CREATE TABLE IF NOT EXISTS rtc.sessions (
  id SERIAL PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES rtc.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON rtc.sessions (user_id);

CREATE TABLE IF NOT EXISTS rtc.login_attempts (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  ip TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_idx ON rtc.login_attempts (created_at, email, ip);

CREATE TABLE IF NOT EXISTS rtc.subjects (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  active BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS subjects_name_uq ON rtc.subjects (lower(name));

CREATE TABLE IF NOT EXISTS rtc.students (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES rtc.users(id),
  student_code TEXT NOT NULL UNIQUE,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  school TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  father_name TEXT NOT NULL DEFAULT '',
  father_occupation TEXT NOT NULL DEFAULT '',
  mother_name TEXT NOT NULL DEFAULT '',
  mother_occupation TEXT NOT NULL DEFAULT '',
  joining_date DATE NOT NULL,
  end_date DATE,
  discontinue_reason TEXT,
  fee_start_month DATE NOT NULL,
  fee_end_month DATE NOT NULL,
  advance_paid INTEGER NOT NULL DEFAULT 0 CHECK (advance_paid >= 0),
  monthly_fee INTEGER NOT NULL CHECK (monthly_fee >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (fee_end_month >= fee_start_month),
  CHECK (end_date IS NULL OR end_date >= joining_date)
);

-- Student enrollment in a class+board+subject with effective dates.
-- Active on day d when start_date <= d AND (end_date IS NULL OR d < end_date).
CREATE TABLE IF NOT EXISTS rtc.student_subjects (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES rtc.students(id),
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  start_date DATE NOT NULL,
  end_date DATE,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS student_subjects_open_uq ON rtc.student_subjects (student_id, subject_id) WHERE end_date IS NULL;
CREATE INDEX IF NOT EXISTS student_subjects_combo_idx ON rtc.student_subjects (grade, board, subject_id);

CREATE TABLE IF NOT EXISTS rtc.staff (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES rtc.users(id),
  staff_code TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  joining_date DATE NOT NULL,
  end_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rtc.staff_mappings (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  start_date DATE NOT NULL,
  end_date DATE,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_mappings_open_uq ON rtc.staff_mappings (staff_id, grade, board, subject_id) WHERE end_date IS NULL;

-- Pay amount / working days history: edits add a new effective-dated row,
-- so previous months keep the values they were paid under.
CREATE TABLE IF NOT EXISTS rtc.staff_pay_rates (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  effective_from DATE NOT NULL,
  monthly_amount INTEGER NOT NULL CHECK (monthly_amount >= 0),
  working_days SMALLINT NOT NULL CHECK (working_days BETWEEN 0 AND 31),
  created_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, effective_from)
);

CREATE TABLE IF NOT EXISTS rtc.staff_attendance (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','half_day','leave')),
  note TEXT NOT NULL DEFAULT '',
  recorded_by INTEGER REFERENCES rtc.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, date)
);

CREATE TABLE IF NOT EXISTS rtc.staff_payments (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  month DATE NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_on DATE NOT NULL,
  method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_payments_idx ON rtc.staff_payments (staff_id, month);

CREATE TABLE IF NOT EXISTS rtc.class_sessions (
  id SERIAL PRIMARY KEY,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  cancel_reason TEXT,
  cancelled_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS class_sessions_date_idx ON rtc.class_sessions (date, grade, board, subject_id);

CREATE TABLE IF NOT EXISTS rtc.session_teachers (
  session_id INTEGER NOT NULL REFERENCES rtc.class_sessions(id),
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  PRIMARY KEY (session_id, staff_id)
);
CREATE INDEX IF NOT EXISTS session_teachers_staff_idx ON rtc.session_teachers (staff_id);

-- One attendance record per student per session, shared by co-teachers.
CREATE TABLE IF NOT EXISTS rtc.attendance (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES rtc.class_sessions(id),
  student_id INTEGER NOT NULL REFERENCES rtc.students(id),
  status TEXT NOT NULL CHECK (status IN ('present','absent')),
  marked_by INTEGER REFERENCES rtc.users(id),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)
);
CREATE INDEX IF NOT EXISTS attendance_student_idx ON rtc.attendance (student_id);

CREATE TABLE IF NOT EXISTS rtc.tests (
  id SERIAL PRIMARY KEY,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  test_date DATE NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  max_marks NUMERIC(7,2) NOT NULL CHECK (max_marks > 0),
  created_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tests_combo_idx ON rtc.tests (grade, board, subject_id, test_date);

CREATE TABLE IF NOT EXISTS rtc.test_results (
  id SERIAL PRIMARY KEY,
  test_id INTEGER NOT NULL REFERENCES rtc.tests(id),
  student_id INTEGER NOT NULL REFERENCES rtc.students(id),
  status TEXT NOT NULL CHECK (status IN ('graded','absent')),
  marks NUMERIC(7,2) CHECK (marks IS NULL OR marks >= 0),
  mistakes TEXT NOT NULL DEFAULT '',
  practice_topics TEXT NOT NULL DEFAULT '',
  grade_label TEXT NOT NULL DEFAULT '',
  entered_by INTEGER REFERENCES rtc.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (test_id, student_id),
  CHECK ((status = 'graded' AND marks IS NOT NULL) OR (status = 'absent' AND marks IS NULL))
);
CREATE INDEX IF NOT EXISTS test_results_student_idx ON rtc.test_results (student_id);

CREATE TABLE IF NOT EXISTS rtc.files (
  id SERIAL PRIMARY KEY,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  uploaded_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rtc.assignments (
  id SERIAL PRIMARY KEY,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  month DATE NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '',
  posted_date DATE NOT NULL,
  due_date DATE,
  file_id INTEGER REFERENCES rtc.files(id),
  created_by INTEGER REFERENCES rtc.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (due_date IS NULL OR due_date >= posted_date)
);
CREATE INDEX IF NOT EXISTS assignments_combo_idx ON rtc.assignments (grade, board, subject_id, month);

CREATE TABLE IF NOT EXISTS rtc.assignment_status (
  id SERIAL PRIMARY KEY,
  assignment_id INTEGER NOT NULL REFERENCES rtc.assignments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES rtc.students(id),
  completed BOOLEAN NOT NULL DEFAULT false,
  updated_by INTEGER REFERENCES rtc.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);

CREATE TABLE IF NOT EXISTS rtc.notices (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 150),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 5000),
  audience TEXT NOT NULL CHECK (audience IN ('all','staff','students','class')),
  grade SMALLINT CHECK (grade IS NULL OR grade BETWEEN 9 AND 12),
  board TEXT CHECK (board IS NULL OR board IN ('State Board','CBSE')),
  subject_id INTEGER REFERENCES rtc.subjects(id),
  author_id INTEGER NOT NULL REFERENCES rtc.users(id),
  publish_date DATE NOT NULL,
  expiry_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (audience <> 'class' OR (grade IS NOT NULL AND board IS NOT NULL)),
  CHECK (expiry_date IS NULL OR expiry_date >= publish_date)
);

CREATE TABLE IF NOT EXISTS rtc.work_logs (
  id SERIAL PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES rtc.staff(id),
  work_date DATE NOT NULL,
  grade SMALLINT NOT NULL CHECK (grade BETWEEN 9 AND 12),
  board TEXT NOT NULL CHECK (board IN ('State Board','CBSE')),
  subject_id INTEGER NOT NULL REFERENCES rtc.subjects(id),
  session_id INTEGER REFERENCES rtc.class_sessions(id),
  topic TEXT NOT NULL CHECK (length(topic) BETWEEN 1 AND 200),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_logs_idx ON rtc.work_logs (staff_id, work_date);

-- One fee record per student per calendar month. adjusted_amount (if set)
-- replaces amount as the amount due; the original is always retained.
CREATE TABLE IF NOT EXISTS rtc.fee_months (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES rtc.students(id),
  month DATE NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  adjusted_amount INTEGER CHECK (adjusted_amount IS NULL OR adjusted_amount >= 0),
  adjustment_reason TEXT,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('paid','unpaid')),
  paid_amount INTEGER CHECK (paid_amount IS NULL OR paid_amount >= 0),
  paid_on DATE,
  updated_by INTEGER REFERENCES rtc.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, month),
  CHECK (extract(day FROM month) = 1)
);

CREATE TABLE IF NOT EXISTS rtc.audit_log (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON rtc.audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS rtc.counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
COMMIT;
`;
