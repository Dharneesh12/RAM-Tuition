import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Users, GraduationCap, CalendarDays, Wallet, AlertTriangle, Plus, UserPlus, ClipboardCheck, ArrowRight } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { Async, Card, Stat, Badge, Empty, Avatar, Progress } from '../../ui/kit.jsx';
import { SessionRow } from '../shared/Schedule.jsx';
import { money, fmtDay, fmtMonthShort, classLabel, pct, fmtDateShort , firstName } from '../../lib/format.js';

function FeeTrend({ trend }) {
  const max = Math.max(1, ...trend.map((t) => t.collected + t.outstanding));
  return (
    <div>
      <div className="bars" role="img" aria-label="Fee collection over the last six months">
        {trend.map((t) => (
          <div className="b" key={t.month}>
            <div className="stackbar" style={{ height: `${((t.collected + t.outstanding) / max) * 100}%`, minHeight: 6 }} title={`${t.month}: collected ${money(t.collected)}, outstanding ${money(t.outstanding)}`}>
              <i style={{ height: `${(t.collected / Math.max(1, t.collected + t.outstanding)) * 100}%`, background: 'var(--ok)' }} />
              <i style={{ height: `${(t.outstanding / Math.max(1, t.collected + t.outstanding)) * 100}%`, background: 'color-mix(in srgb, var(--warn) 55%, transparent)' }} />
            </div>
            <small>{fmtMonthShort(t.month)}</small>
          </div>
        ))}
      </div>
      <div className="legend" style={{ marginTop: 10 }}>
        <span><i style={{ background: 'var(--ok)' }} />Collected</span>
        <span><i style={{ background: 'color-mix(in srgb, var(--warn) 55%, transparent)' }} />Unpaid</span>
      </div>
    </div>
  );
}

export default function DirectorDashboard() {
  const q = useApi('/dashboard');
  const { user, today } = useAuth();
  const nav = useNavigate();
  return (
    <Async q={q} rows={8}>
      {(d) => {
        const marked = d.sessions.filter((s) => s.status === 'scheduled' && s.rosterCount > 0 && s.markedCount >= s.rosterCount).length;
        const scheduled = d.sessions.filter((s) => s.status === 'scheduled').length;
        const flaggedByStudent = [...new Map(d.flagged.map((f) => [f.studentId, f])).values()];
        return (
          <div className="stack lg">
            <div className="hero">
              <div className="row between wrap" style={{ position: 'relative', zIndex: 1 }}>
                <div>
                  <span className="hero-chip"><CalendarDays size={14} />{fmtDay(today)}</span>
                  <h1 style={{ marginTop: 10 }}>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, {firstName(user.name)}</h1>
                  <p style={{ marginTop: 4 }}>{scheduled} class{scheduled === 1 ? '' : 'es'} today · attendance complete for {marked}</p>
                </div>
                <div className="row wrap">
                  <Link className="btn" to="/students/new" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', borderColor: 'rgba(255,255,255,.3)' }}><UserPlus />Enroll student</Link>
                  <Link className="btn" to="/schedule" style={{ background: '#fff', color: 'var(--brand-text)', borderColor: 'transparent' }}><Plus />Schedule class</Link>
                </div>
              </div>
            </div>

            <div className="grid stats">
              <Stat label="Active students" value={d.counts.students} icon={Users} sub={<Link to="/students">View all</Link>} />
              <Stat label="Active staff" value={d.counts.staff} icon={GraduationCap} tone="ok"
                sub={`${d.staffAttendance.present}/${d.staffAttendance.total} present today`} />
              <Stat label="Fees collected this month" value={money(d.fees.month.collected)} icon={Wallet} tone="ok"
                sub={`${money(d.fees.month.outstanding)} unpaid this month`} />
              <Stat label="Due now (all months)" value={money(d.fees.overall.dueNow)} icon={AlertTriangle} tone="warn"
                sub={`${money(d.fees.overall.future)} future instalments`} />
            </div>

            <div className="grid main-side">
              <Card title="Today’s classes" subtitle={d.counts.cancelledToday ? `${d.counts.cancelledToday} cancelled` : undefined}
                actions={<Link className="btn sm" to="/attendance"><ClipboardCheck />Attendance</Link>} pad={false}>
                {d.sessions.length === 0
                  ? <Empty icon={CalendarDays} title="No classes today" action={<Link className="btn primary sm" to="/schedule"><Plus />Schedule a class</Link>} />
                  : <div className="list">{d.sessions.map((s) => <SessionRow key={s.id} s={s} showCounts onClick={() => nav(`/attendance/${s.id}`)} />)}</div>}
              </Card>

              <div className="stack">
                <Card title="Fee collection" subtitle="Last six months">
                  <FeeTrend trend={d.fees.trend} />
                  <div className="divider" style={{ margin: '14px 0' }} />
                  <div className="row between small"><span className="muted">Collected overall</span><b className="tnum">{money(d.fees.overall.collected)}</b></div>
                  <div style={{ margin: '8px 0' }}><Progress tone="ok" value={(d.fees.overall.collected / Math.max(1, d.fees.overall.collected + d.fees.overall.dueNow)) * 100} /></div>
                  <div className="row between small"><span className="muted">Currently due</span><b className="tnum">{money(d.fees.overall.dueNow)}</b></div>
                </Card>
              </div>
            </div>

            <div className="grid cols-2">
              <Card title="Students needing attention" subtitle="Latest test below 50%" pad={false}
                actions={d.flaggedCount > 0 && <Badge tone="danger">{d.flaggedCount}</Badge>}>
                {flaggedByStudent.length === 0
                  ? <Empty title="No red flags">Every latest graded score is 50% or above.</Empty>
                  : (
                    <div className="list">
                      {d.flagged.slice(0, 8).map((f) => (
                        <Link key={`${f.studentId}-${f.subjectId}`} className="list-item click" to={`/students/${f.studentId}`}>
                          <Avatar name={f.name} size="sm" />
                          <div className="grow">
                            <div className="name-low truncate">{f.name}</div>
                            <div className="xs faint truncate">{classLabel(f.grade, f.board)} · {f.subject} · {f.title}</div>
                          </div>
                          <span className="score low">{pct(f.pct)}</span>
                        </Link>
                      ))}
                    </div>
                  )}
              </Card>
              <Card title="Recent work done" pad={false} actions={<Link className="btn sm ghost" to="/work-logs">All<ArrowRight /></Link>}>
                {d.recentWork.length === 0
                  ? <Empty title="No entries yet">Teachers’ daily work logs will appear here.</Empty>
                  : (
                    <div className="list">
                      {d.recentWork.map((w) => (
                        <div key={w.id} className="list-item">
                          <Avatar name={w.staffName} size="sm" />
                          <div className="grow">
                            <div className="bold small truncate">{w.topic}</div>
                            <div className="xs faint truncate">{w.staffName} · {classLabel(w.grade, w.board)} · {w.subject}</div>
                          </div>
                          <span className="xs faint nowrap">{fmtDateShort(w.workDate)}</span>
                        </div>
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
