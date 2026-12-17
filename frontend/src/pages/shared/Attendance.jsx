import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, CalendarDays, Lock } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { qs } from '../../lib/api.js';
import { Async, Card, Empty, Field, Input, PageHead, Alert, Button } from '../../ui/kit.jsx';
import { SessionRow } from './Schedule.jsx';
import { fmtDay, addDays } from '../../lib/format.js';

export default function Attendance() {
  const { user, today } = useAuth();
  const isStaff = user.role === 'staff';
  const [date, setDate] = useState(today);
  const nav = useNavigate();
  const q = useApi(`/sessions${qs({ from: date, to: date })}`);
  const sessions = q.data || [];
  const todo = sessions.filter((s) => s.status === 'scheduled' && s.rosterCount > s.markedCount);

  return (
    <>
      <PageHead title="Attendance"
        subtitle={isStaff ? 'Mark attendance for today’s assigned classes. Past days are locked.' : 'Review class attendance across the centre. Only the assigned teacher can mark it, on the day.'}
        actions={(
          <div className="row">
            <Button size="sm" onClick={() => setDate(addDays(date, -1))}>Previous day</Button>
            <Field><Input type="date" value={date} max={isStaff ? today : undefined} onChange={(e) => e.target.value && setDate(e.target.value)} className="sm" aria-label="Date" /></Field>
            {date !== today && <Button size="sm" onClick={() => setDate(today)}>Today</Button>}
          </div>
        )} />
      {date < today && <div style={{ marginBottom: 14 }}><Alert tone="info"><Lock size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> Attendance for {fmtDay(date)} is read-only.</Alert></div>}
      {isStaff && date === today && todo.length > 0 && <div style={{ marginBottom: 14 }}><Alert tone="warn">{todo.length} of today’s classes still have unmarked students.</Alert></div>}
      <Card title={fmtDay(date)} subtitle={date === today ? 'Today' : undefined} pad={false}>
        <Async q={q}>
          {() => (sessions.length === 0
            ? <Empty icon={CalendarDays} title="No classes">{isStaff ? 'You have no classes on this day.' : 'No classes were scheduled for this day.'}</Empty>
            : <div className="list">{sessions.map((s) => (
              <SessionRow key={s.id} s={s} showCounts onClick={s.status === 'scheduled' ? () => nav(`/attendance/${s.id}`) : undefined}
                actions={isStaff && s.canMark ? <span className="badge brand"><ClipboardCheck size={13} />Mark now</span> : null} />
            ))}</div>)}
        </Async>
      </Card>
    </>
  );
}
