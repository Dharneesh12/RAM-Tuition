import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, ClipboardCheck, NotebookPen, FileText, BookOpen, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { Async, Card, Empty, Badge, Avatar, Progress, Alert } from '../../ui/kit.jsx';
import { SessionRow } from '../shared/Schedule.jsx';
import { fmtDay, classLabel, pct , firstName } from '../../lib/format.js';

const STEPS = [
  { to: '/schedule', icon: CalendarDays, label: 'Check assigned classes' },
  { to: '/attendance', icon: ClipboardCheck, label: 'Mark today’s attendance' },
  { to: '/work-logs', icon: NotebookPen, label: 'Enter work done' },
  { to: '/tests', icon: FileText, label: 'Record test marks' },
  { to: '/assignments', icon: BookOpen, label: 'Update assignments' },
];

export default function StaffDashboard() {
  const { user, today } = useAuth();
  const nav = useNavigate();
  const q = useApi('/dashboard');
  return (
    <Async q={q} rows={8}>
      {(d) => {
        const todays = d.today_sessions;
        const live = todays.filter((s) => s.status === 'scheduled');
        const pending = live.filter((s) => s.rosterCount > s.markedCount);
        const upcomingByDay = {};
        for (const s of d.upcoming) (upcomingByDay[s.date] ||= []).push(s);
        return (
          <div className="stack lg">
            <div className="hero">
              <div style={{ position: 'relative', zIndex: 1 }}>
                <span className="hero-chip"><CalendarDays size={14} />{fmtDay(today)}</span>
                <h1 style={{ marginTop: 10 }}>Hello, {firstName(user.name)}</h1>
                <p style={{ marginTop: 4 }}>{live.length ? `${live.length} class${live.length === 1 ? '' : 'es'} today · ${pending.length ? `${pending.length} need attendance` : 'attendance complete'}` : 'No classes assigned today'}</p>
              </div>
            </div>

            <div className="card" style={{ overflowX: 'auto' }}>
              <div className="row" style={{ padding: 12, gap: 8, minWidth: 'max-content' }}>
                {STEPS.map((s, i) => {
                  const done = (i === 1 && live.length > 0 && pending.length === 0) || (i === 2 && d.workLoggedToday > 0);
                  return (
                    <Link key={s.to} to={s.to} className="btn" style={{ height: 'auto', padding: '10px 14px' }}>
                      {done ? <CheckCircle2 style={{ color: 'var(--ok)' }} /> : <s.icon />}
                      <span style={{ textAlign: 'left' }}><span className="xs faint" style={{ display: 'block' }}>Step {i + 1}</span>{s.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>

            {pending.length > 0 && <Alert tone="warn" title="Attendance pending">{pending.map((s) => `${s.subject} (${classLabel(s.grade, s.board)})`).join(', ')}</Alert>}

            <div className="grid main-side">
              <Card title="Today’s classes" pad={false}>
                {todays.length === 0 ? <Empty icon={CalendarDays} title="No classes today" /> : (
                  <div className="list">
                    {todays.map((s) => <SessionRow key={s.id} s={s} showCounts onClick={s.status === 'scheduled' ? () => nav(`/attendance/${s.id}`) : undefined} />)}
                  </div>
                )}
              </Card>
              <Card title="My classes this month" subtitle="Assignments posted (4 expected)" pad={false}>
                {d.combos.length === 0 ? <Empty title="No class mappings">Ask the director to map you to a class and subject.</Empty> : (
                  <div className="list">
                    {d.combos.map((c) => (
                      <div key={`${c.grade}${c.board}${c.subjectId}`} className="list-item">
                        <div className="grow">
                          <div className="bold small">{c.subject}</div>
                          <div className="xs faint">{classLabel(c.grade, c.board)}</div>
                          <div style={{ marginTop: 6 }}><Progress value={(c.assignmentsPosted / c.assignmentsExpected) * 100} tone={c.assignmentsPosted >= c.assignmentsExpected ? 'ok' : undefined} /></div>
                        </div>
                        <Badge tone={c.assignmentsPosted >= c.assignmentsExpected ? 'ok' : undefined}>{c.assignmentsPosted}/{c.assignmentsExpected}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="grid cols-2">
              <Card title="Students below 50%" subtitle="Latest graded test in your subjects" pad={false} actions={<Link className="btn sm ghost" to="/students">Reports</Link>}>
                {d.flagged.length === 0 ? <Empty icon={CheckCircle2} title="No red flags" /> : (
                  <div className="list">
                    {d.flagged.slice(0, 10).map((f) => (
                      <Link key={`${f.studentId}-${f.subjectId}`} className="list-item click" to={`/students/${f.studentId}`}>
                        <Avatar name={f.name} size="sm" />
                        <div className="grow"><div className="name-low truncate">{f.name}</div><div className="xs faint truncate">{f.subject} · {f.title}</div></div>
                        <span className="score low"><AlertTriangle size={13} style={{ display: 'inline', verticalAlign: '-2px' }} /> {pct(f.pct)}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </Card>
              <Card title="Coming up" subtitle="Next six days" pad={false}>
                {d.upcoming.length === 0 ? <Empty title="Nothing scheduled" /> : (
                  <div className="list">
                    {Object.entries(upcomingByDay).map(([date, list]) => (
                      <React.Fragment key={date}>
                        <div className="xs bold faint" style={{ padding: '12px 18px 0' }}>{fmtDay(date).toUpperCase()}</div>
                        {list.map((s) => <SessionRow key={s.id} s={s} />)}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        );
      }}
    </Async>
  );
}
