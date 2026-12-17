import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ClipboardCheck, FileText, BookOpen, ArrowRight, Megaphone } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { Async, Card, Empty, Ring, Badge, ScoreChip, Progress } from '../../ui/kit.jsx';
import { SessionRow } from '../shared/Schedule.jsx';
import { fmtDay, fmtMonth, fmtDateShort , firstName } from '../../lib/format.js';

export default function StudentDashboard() {
  const { user, profile, today } = useAuth();
  const q = useApi('/dashboard');
  const notices = useApi('/notices');
  return (
    <Async q={q} rows={8}>
      {(d) => {
        const r = d.report;
        const upcomingByDay = {};
        for (const s of d.upcoming) (upcomingByDay[s.date] ||= []).push(s);
        const live = d.today_sessions.filter((s) => s.status === 'scheduled').length;
        return (
          <div className="stack lg">
            <div className="hero">
              <div style={{ position: 'relative', zIndex: 1 }}>
                <span className="hero-chip"><CalendarDays size={14} />{fmtDay(today)}</span>
                <h1 style={{ marginTop: 10 }}>Hi {firstName(user.name)}</h1>
                <p style={{ marginTop: 4 }}>
                  {profile && `Class ${profile.grade} · ${profile.board} · `}
                  {live ? `${live} class${live === 1 ? '' : 'es'} today` : 'No classes today'}
                </p>
              </div>
            </div>

            <Card title="Today’s classes" pad={false}>
              {d.today_sessions.length === 0 ? <Empty icon={CalendarDays} title="No classes today">Enjoy your day — check upcoming classes below.</Empty>
                : <div className="list">{d.today_sessions.map((s) => <SessionRow key={s.id} s={s} />)}</div>}
            </Card>

            {!r.outOfRange && (
              <div className="grid cols-3">
                <Link to="/attendance" className="card card-pad" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="row between"><span className="stat-label"><ClipboardCheck size={15} />Attendance · {fmtMonth(r.month)}</span><ArrowRight size={16} className="faint" /></div>
                  <div className="row" style={{ marginTop: 12, gap: 16 }}>
                    <Ring value={r.attendance.percentage} size={78} stroke={8} />
                    <div className="small"><div><b>{r.attendance.present}</b> present</div><div><b>{r.attendance.absent}</b> absent</div>{r.attendance.pending > 0 && <div className="faint">{r.attendance.pending} pending</div>}</div>
                  </div>
                </Link>
                <Link to="/tests" className="card card-pad" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="row between"><span className="stat-label"><FileText size={15} />Latest tests</span><ArrowRight size={16} className="faint" /></div>
                  <div className="stack sm" style={{ marginTop: 12 }}>
                    {r.tests.length === 0 ? <span className="small faint">No results this month yet.</span> : r.tests.slice(0, 3).map((t) => (
                      <div key={t.testId} className="row between" style={{ gap: 8 }}>
                        <span className="small truncate">{t.title}</span>
                        {t.status === 'graded' ? <ScoreChip marks={t.marks} max={t.maxMarks} below={t.below} /> : <Badge>Absent</Badge>}
                      </div>
                    ))}
                  </div>
                </Link>
                <Link to="/assignments" className="card card-pad" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <div className="row between"><span className="stat-label"><BookOpen size={15} />Assignments</span><ArrowRight size={16} className="faint" /></div>
                  <div className="stat-value" style={{ marginTop: 10 }}>{r.assignmentSummary.completed} of {r.assignmentSummary.total}</div>
                  <div className="xs faint" style={{ marginBottom: 8 }}>completed this month</div>
                  <Progress tone="ok" value={r.assignmentSummary.total ? (r.assignmentSummary.completed / r.assignmentSummary.total) * 100 : 0} />
                </Link>
              </div>
            )}

            <div className="grid cols-2">
              <Card title="Coming up this week" pad={false}>
                {d.upcoming.length === 0 ? <Empty title="Nothing scheduled">No classes in the next six days.</Empty> : (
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
              <Card title="Notices" pad={false} actions={<Link className="btn sm ghost" to="/notices">All<ArrowRight /></Link>}>
                <Async q={notices}>
                  {(rows) => (rows.length === 0 ? <Empty icon={Megaphone} title="No notices" /> : (
                    <div className="list">
                      {rows.slice(0, 4).map((n) => (
                        <div key={n.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                          <div className="stat-icon"><Megaphone /></div>
                          <div className="grow"><div className="bold small">{n.title}</div><p className="xs muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{n.message}</p></div>
                          <span className="xs faint nowrap">{fmtDateShort(n.publishDate)}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </Async>
              </Card>
            </div>
          </div>
        );
      }}
    </Async>
  );
}
