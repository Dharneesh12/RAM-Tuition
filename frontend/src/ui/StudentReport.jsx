import React, { useState } from 'react';
import { CalendarX2, TrendingUp, TrendingDown, Minus, Download, BookOpen, FileText, ChevronDown, ChevronUp, CalendarCheck2 } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { qs } from '../lib/api.js';
import { Async, Card, Badge, Empty, Ring, Progress, ScoreChip, MonthNav, AttendanceCalendar, cx } from './kit.jsx';
import { fmtDate, fmtDateShort, fmtMonth, fmtMonthShort, pct } from '../lib/format.js';

export function ImprovementBadge({ status, delta }) {
  if (!status) return null;
  if (status === 'Improved') return <Badge tone="ok" icon={TrendingUp}>Improved{delta !== null ? ` +${delta.toFixed(1).replace(/\.0$/, '')} pp` : ''}</Badge>;
  if (status === 'Declined') return <Badge tone="danger" icon={TrendingDown}>Declined{delta !== null ? ` ${delta.toFixed(1).replace(/\.0$/, '')} pp` : ''}</Badge>;
  if (status === 'No change') return <Badge icon={Minus}>No change</Badge>;
  return <Badge>No comparison</Badge>;
}

function AttendanceSection({ r }) {
  const a = r.attendance;
  return (
    <div className="stack">
      <div className="grid cols-2">
        <Card title="Overall attendance" subtitle={`${fmtMonth(r.month)} · days with at least one class`}>
          <div className="row" style={{ gap: 20, flexWrap: 'wrap' }}>
            <Ring value={a.percentage} size={112} stroke={11} label="attendance" />
            <div className="stack sm grow" style={{ minWidth: 150 }}>
              <div className="row between"><span className="muted small">Present days</span><b className="tnum">{a.present}</b></div>
              <div className="row between"><span className="muted small">Absent days</span><b className="tnum" style={{ color: a.absent ? 'var(--danger)' : undefined }}>{a.absent}</b></div>
              <div className="row between"><span className="muted small">Pending (not marked)</span><b className="tnum">{a.pending}</b></div>
              <p className="xs faint">Attendance % = present ÷ (present + absent). Cancelled and unmarked classes are excluded.</p>
            </div>
          </div>
        </Card>
        <Card title="Calendar">
          <AttendanceCalendar month={r.month} present={a.presentDates} absent={a.absentDates} pending={a.pendingDates} />
        </Card>
      </div>
      <Card title="By subject" pad={false}>
        {r.subjects.length === 0 ? <Empty icon={CalendarCheck2} title="No classes yet">No eligible classes were held this month.</Empty> : (
          <div className="table-wrap">
            <table className="table cards">
              <thead><tr><th>Subject</th><th className="num">Present</th><th className="num">Absent</th><th className="num">Attendance</th><th>Absent dates</th></tr></thead>
              <tbody>
                {r.subjects.map((s) => (
                  <tr key={s.subjectId}>
                    <td className="primary" data-label="Subject">{s.subject}</td>
                    <td data-label="Present" className="num">{s.attendance.present}</td>
                    <td data-label="Absent" className="num">{s.attendance.absent}</td>
                    <td data-label="Attendance" className="num"><b>{pct(s.attendance.percentage)}</b></td>
                    <td data-label="Absent dates">{s.attendance.absentDates.length ? s.attendance.absentDates.map(fmtDateShort).join(', ') : <span className="faint">None</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {a.absentDates.length > 0 && (
        <Card title="Absent dates">
          <div className="chips">{a.absentDates.map((d) => <Badge key={d} tone="danger" icon={CalendarX2}>{fmtDate(d)}</Badge>)}</div>
        </Card>
      )}
    </div>
  );
}

function TrendBars({ trend }) {
  const bySubject = {};
  for (const t of trend) (bySubject[t.subject] ||= []).push(t);
  const entries = Object.entries(bySubject);
  if (!entries.length) return null;
  return (
    <Card title="Progress over months" subtitle="Monthly score = total obtained ÷ total maximum">
      <div className="stack">
        {entries.map(([subject, list]) => (
          <div key={subject}>
            <div className="small bold" style={{ marginBottom: 6 }}>{subject}</div>
            <div className="bars" style={{ height: 110 }}>
              {list.slice(-8).map((t) => (
                <div className="b" key={t.month} title={`${fmtMonth(t.month)}: ${pct(t.pct)}`}>
                  <span className={cx('xs bold tnum', t.pct < 50 && 'score low')}>{Math.round(t.pct)}%</span>
                  <div className="stackbar" style={{ height: `${Math.max(4, t.pct)}%` }}>
                    <i style={{ height: '100%', background: t.pct < 50 ? 'var(--danger)' : 'linear-gradient(180deg, var(--brand-2), var(--brand))' }} />
                  </div>
                  <small>{fmtMonthShort(t.month)}</small>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TestRow({ t }) {
  const [open, setOpen] = useState(false);
  const hasDetail = t.status === 'graded' && (t.mistakes || t.practiceTopics || t.gradeLabel);
  return (
    <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      <div className="row top" style={{ gap: 12 }}>
        <div className={cx('stat-icon', t.below && 'danger')}><FileText /></div>
        <div className="grow">
          <div className={cx('bold', t.below && 'name-low')}>{t.title}</div>
          <div className="xs faint">{fmtDate(t.date)} · {t.subject}</div>
          <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
            {t.status === 'graded' ? <ScoreChip marks={t.marks} max={t.maxMarks} below={t.below} /> : <Badge>Absent</Badge>}
            {t.gradeLabel && <Badge tone="brand">Grade {t.gradeLabel}</Badge>}
            {t.improvement && <ImprovementBadge status={t.improvement.status} delta={t.improvement.delta} />}
          </div>
        </div>
        {hasDetail && <button type="button" className="btn ghost sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? <ChevronUp /> : <ChevronDown />}<span className="desktop-only">Feedback</span></button>}
      </div>
      {open && hasDetail && (
        <div className="form-grid" style={{ background: 'var(--bg-sunken)', borderRadius: 12, padding: 12 }}>
          <div><div className="xs bold faint">MISTAKES MADE</div><p className="small pre-wrap">{t.mistakes || '—'}</p></div>
          <div><div className="xs bold faint">TOPICS TO PRACTISE</div><p className="small pre-wrap">{t.practiceTopics || '—'}</p></div>
        </div>
      )}
    </div>
  );
}

function TestsSection({ r }) {
  return (
    <div className="stack">
      {r.monthSummary.length > 0 && (
        <div className="grid cols-3">
          {r.monthSummary.map((m) => (
            <div key={m.subjectId} className="card stat">
              <span className="stat-label">{m.subject} · {fmtMonth(r.month)}</span>
              <span className={cx('stat-value', m.pct < 50 && 'score low')}>{pct(m.pct)}</span>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="xs faint">{m.obtained}/{m.max} marks</span>
                <ImprovementBadge status={m.status} delta={m.delta} />
              </div>
            </div>
          ))}
        </div>
      )}
      <Card title="Test reports" subtitle={fmtMonth(r.month)} pad={false}>
        {r.tests.length === 0 ? <Empty icon={FileText} title="No test results this month" /> : <div className="list" style={{ marginTop: 8 }}>{r.tests.map((t) => <TestRow key={t.testId} t={t} />)}</div>}
      </Card>
      <TrendBars trend={r.trend} />
    </div>
  );
}

function AssignmentsSection({ r }) {
  const s = r.assignmentSummary;
  return (
    <div className="stack">
      <Card>
        <div className="row wrap" style={{ gap: 18 }}>
          <Ring value={s.total ? (s.completed / s.total) * 100 : null} size={92} label="done" tone="var(--brand)" />
          <div className="grow">
            <div className="stat-value">{s.completed} of {s.total}</div>
            <div className="muted small">assignments completed in {fmtMonth(r.month)}</div>
            <div style={{ marginTop: 10, maxWidth: 320 }}><Progress value={s.total ? (s.completed / s.total) * 100 : 0} tone="ok" /></div>
          </div>
        </div>
      </Card>
      <Card title="Assignments" pad={false}>
        {r.assignments.length === 0 ? <Empty icon={BookOpen} title="No assignments this month" /> : (
          <div className="list" style={{ marginTop: 8 }}>
            {r.assignments.map((a) => (
              <div key={a.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className={cx('stat-icon', a.completed ? 'ok' : 'warn')}><BookOpen /></div>
                <div className="grow">
                  <div className="bold">{a.title}</div>
                  <div className="xs faint">{a.subject} · posted {fmtDateShort(a.postedDate)}{a.dueDate ? ` · due ${fmtDateShort(a.dueDate)}` : ''}</div>
                  {a.description && <p className="small muted pre-wrap" style={{ marginTop: 4 }}>{a.description}</p>}
                  {a.fileId && <a className="btn sm" style={{ marginTop: 8 }} href={`/api/files/${a.fileId}`} rel="noopener"><Download />{a.filename || 'Question paper'}</a>}
                </div>
                {a.completed ? <Badge tone="ok">Completed</Badge> : <Badge tone="danger">Not completed</Badge>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// endpoint: '/me/report' (student) or `/reports/student/${id}` (director/staff)
export default function StudentReport({ endpoint, section, sectionTabs = false }) {
  const [month, setMonth] = useState('');
  const [tab, setTab] = useState(section || 'attendance');
  const q = useApi(`${endpoint}${qs({ month })}`);
  return (
    <Async q={q} rows={6}>
      {(r) => (
        <div className="stack">
          <div className="row between wrap">
            {sectionTabs ? (
              <div className="segmented">
                {[['attendance', 'Attendance'], ['tests', 'Tests'], ['assignments', 'Assignments']].map(([v, l]) => (
                  <button key={v} type="button" className={tab === v ? 'on' : ''} onClick={() => setTab(v)}>{l}</button>
                ))}
              </div>
            ) : <span className="small muted">Records from the joining date ({fmtDate(r.student.joiningDate)}) onward.</span>}
            {r.months.length > 0 && <MonthNav value={r.month} months={r.months} onChange={setMonth} />}
          </div>
          {r.outOfRange
            ? <Card><Empty icon={CalendarX2} title="No records for this month">{r.months.length ? 'This month is before the joining date.' : 'Records will appear from the joining date.'}</Empty></Card>
            : tab === 'attendance' ? <AttendanceSection r={r} />
              : tab === 'tests' ? <TestsSection r={r} />
                : <AssignmentsSection r={r} />}
        </div>
      )}
    </Async>
  );
}
