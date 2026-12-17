// Pure business rules from the SRS. No I/O here, so every rule is unit-tested.

// ---- Marks (TEST-01 / STU-06) -------------------------------------------
// Flag only when strictly below 50%, comparing the exact ratio (no rounding):
// 19/40 = 47.5% -> flagged, 20/40 = 50% -> not flagged.
export function isBelowHalf(marks, max) {
  if (marks === null || marks === undefined || !(max > 0)) return false;
  return marks * 2 < max;
}

export function percent(marks, max) {
  if (marks === null || marks === undefined || !(max > 0)) return null;
  return (marks / max) * 100;
}

// Suggested grade bands (the teacher can override the label).
export const GRADE_BANDS = [
  { min: 90, label: 'A+' },
  { min: 75, label: 'A' },
  { min: 60, label: 'B' },
  { min: 50, label: 'C' },
  { min: 0, label: 'D' },
];
export function suggestGrade(marks, max) {
  const p = percent(marks, max);
  if (p === null) return '';
  return GRADE_BANDS.find((b) => p >= b.min).label;
}

// ---- Monthly performance comparison (TEST-02) ---------------------------
// results: [{ subjectId, month:'YYYY-MM', status, marks, maxMarks }]
// Returns Map key `${subjectId}|${month}` -> { pct, obtained, max, status, delta }
// Only graded results count. Compared with the previous *available* scored month.
export function monthlyComparison(results) {
  const totals = new Map();
  for (const r of results) {
    if (r.status !== 'graded' || r.marks === null || r.marks === undefined) continue;
    const key = `${r.subjectId}|${r.month}`;
    const t = totals.get(key) || { subjectId: r.subjectId, month: r.month, obtained: 0, max: 0 };
    t.obtained += Number(r.marks);
    t.max += Number(r.maxMarks);
    totals.set(key, t);
  }
  const bySubject = new Map();
  for (const t of totals.values()) {
    if (!bySubject.has(t.subjectId)) bySubject.set(t.subjectId, []);
    bySubject.get(t.subjectId).push(t);
  }
  const out = new Map();
  for (const list of bySubject.values()) {
    list.sort((a, b) => a.month.localeCompare(b.month));
    let prev = null;
    for (const t of list) {
      const pct = (t.obtained / t.max) * 100;
      let status = 'No comparison';
      let delta = null;
      if (prev) {
        // Compare exact ratios via cross-multiplication to avoid float noise.
        const cmp = t.obtained * prev.max - prev.obtained * t.max;
        status = cmp > 0 ? 'Improved' : cmp < 0 ? 'Declined' : 'No change';
        delta = pct - prev.pct;
      }
      const row = { ...t, pct, status, delta };
      out.set(`${t.subjectId}|${t.month}`, row);
      prev = row;
    }
  }
  return out;
}

// Latest graded result per subject -> flag if below 50%.
// results: [{ subjectId, date, createdAt?, status, marks, maxMarks }]
export function latestFlags(results) {
  const latest = new Map();
  for (const r of results) {
    if (r.status !== 'graded') continue;
    const cur = latest.get(r.subjectId);
    const key = `${r.date}|${String(r.testId ?? 0).padStart(10, '0')}`;
    if (!cur || key > cur.key) latest.set(r.subjectId, { key, r });
  }
  const flags = {};
  for (const [subjectId, { r }] of latest) {
    flags[subjectId] = {
      below: isBelowHalf(r.marks, r.maxMarks),
      pct: percent(r.marks, r.maxMarks),
      marks: r.marks,
      max: r.maxMarks,
      date: r.date,
    };
  }
  return flags;
}

// ---- Attendance (ATT-02) ------------------------------------------------
// sessions: [{ date, subjectId, status: 'present'|'absent'|null }] — only
// eligible, non-cancelled, not-future sessions for one student.
// Day rule: Present if present in >=1 session that day; Absent if every
// session that day is marked absent; otherwise Pending (unmarked sessions).
function dayStatus(list) {
  if (list.some((s) => s.status === 'present')) return 'present';
  if (list.length && list.every((s) => s.status === 'absent')) return 'absent';
  return 'pending';
}

function summarize(byDate) {
  const presentDates = [];
  const absentDates = [];
  const pendingDates = [];
  for (const [date, list] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const st = dayStatus(list);
    if (st === 'present') presentDates.push(date);
    else if (st === 'absent') absentDates.push(date);
    else pendingDates.push(date);
  }
  const denom = presentDates.length + absentDates.length;
  return {
    present: presentDates.length,
    absent: absentDates.length,
    pending: pendingDates.length,
    percentage: denom === 0 ? null : (presentDates.length / denom) * 100,
    presentDates,
    absentDates,
    pendingDates,
  };
}

export function aggregateAttendance(sessions) {
  const bySubject = new Map();
  const overall = new Map();
  for (const s of sessions) {
    if (!bySubject.has(s.subjectId)) bySubject.set(s.subjectId, new Map());
    const m = bySubject.get(s.subjectId);
    if (!m.has(s.date)) m.set(s.date, []);
    m.get(s.date).push(s);
    if (!overall.has(s.date)) overall.set(s.date, []);
    overall.get(s.date).push(s);
  }
  const subjects = {};
  for (const [subjectId, byDate] of bySubject) subjects[subjectId] = summarize(byDate);
  // Overall uses unique dates across all subjects, never summed subject totals.
  return { subjects, overall: summarize(overall) };
}

// ---- Fees (FEE-01 / FEE-02) ---------------------------------------------
export const effectiveDue = (f) => (f.adjustedAmount ?? f.adjusted_amount ?? null) ?? f.amount;

// months: [{ month:'YYYY-MM', amount, adjustedAmount, status, paidAmount }]
export function feeTotals(months, currentMonth) {
  const t = { total: 0, collected: 0, outstanding: 0, dueNow: 0, future: 0, credit: 0 };
  for (const f of months) {
    const due = effectiveDue(f);
    t.total += due;
    if (f.status === 'paid') {
      const paid = f.paidAmount ?? due;
      t.collected += paid;
      if (paid > due) t.credit += paid - due;
    } else {
      t.outstanding += due;
      if (f.month <= currentMonth) t.dueNow += due;
      else t.future += due;
    }
  }
  return t;
}
