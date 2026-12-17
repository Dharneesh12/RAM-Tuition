import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, CheckCheck, Lock, Search, Save } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useToast } from '../../lib/context.jsx';
import { put } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Alert, Avatar, PageHead, Stat, cx } from '../../ui/kit.jsx';
import { fmtDay, fmtTime, classLabel, fmtDateTime } from '../../lib/format.js';

export default function Roster() {
  const { sessionId } = useParams();
  const q = useApi(`/sessions/${sessionId}/roster`);
  const toast = useToast();
  const [marks, setMarks] = useState({});
  const [search, setSearch] = useState('');
  const [busy, run] = useAction();

  useEffect(() => {
    if (q.data) setMarks(Object.fromEntries(q.data.students.map((s) => [s.id, s.status])));
  }, [q.data]);

  const changed = useMemo(() => q.data?.students.filter((s) => marks[s.id] && marks[s.id] !== s.status) || [], [q.data, marks]);
  const unmarked = q.data?.students.filter((s) => !marks[s.id]).length || 0;

  const save = () => run(async () => {
    const entries = q.data.students.filter((s) => marks[s.id]).map((s) => ({ studentId: s.id, status: marks[s.id] }));
    if (!entries.length) { toast.error('Mark at least one student.'); return; }
    try {
      await put(`/sessions/${sessionId}/attendance`, { entries });
      toast.success(unmarked ? `Saved. ${unmarked} student${unmarked === 1 ? '' : 's'} still unmarked.` : 'Attendance saved');
      q.reload();
    } catch (e) { toast.error(e); }
  });

  return (
    <Async q={q} rows={8}>
      {(d) => {
        const s = d.session;
        const present = d.students.filter((x) => marks[x.id] === 'present').length;
        const absent = d.students.filter((x) => marks[x.id] === 'absent').length;
        const list = d.students.filter((x) => x.name.toLowerCase().includes(search.toLowerCase()) || x.studentCode.toLowerCase().includes(search.toLowerCase()));
        return (
          <>
            <PageHead
              back={<Link to="/attendance" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Attendance</Link>}
              title={`${s.subject} · ${classLabel(s.grade, s.board)}`}
              subtitle={`${fmtDay(s.date)} · ${fmtTime(s.startTime)} – ${fmtTime(s.endTime)}${s.topic ? ` · ${s.topic}` : ''}`}
              actions={<span className="small muted">Teachers: {s.teachers.map((t) => t.name).join(', ')}</span>} />

            {!d.editable && <div style={{ marginBottom: 14 }}><Alert tone={s.status === 'cancelled' ? 'danger' : 'info'}><Lock size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> {d.lockReason}</Alert></div>}

            <div className="grid stats" style={{ marginBottom: 16 }}>
              <Stat label="On roster" value={d.students.length} />
              <Stat label="Present" value={present} tone="ok" />
              <Stat label="Absent" value={absent} tone="danger" />
              <Stat label="Not marked" value={d.students.length - present - absent} tone="warn" />
            </div>

            <Card pad={false} title="Students" subtitle="Students enrolled in this class-subject on the class date."
              actions={(
                <div className="row wrap">
                  <div className="input-icon" style={{ minWidth: 180 }}><Search aria-hidden /><input className="input sm" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search students" /></div>
                  {d.editable && <Button size="sm" icon={CheckCheck} onClick={() => setMarks(Object.fromEntries(d.students.map((x) => [x.id, marks[x.id] || 'present'])))}>Rest present</Button>}
                </div>
              )}>
              <div style={{ marginTop: 12 }}>
                {d.students.length === 0
                  ? <Empty title="No students on this roster">No students were enrolled in this class-subject on this date.</Empty>
                  : list.map((st) => (
                    <div className="mark-row" key={st.id}>
                      <Avatar name={st.name} size="sm" />
                      <div className="grow">
                        <div className="bold truncate">{st.name}</div>
                        <div className="xs faint truncate">{st.studentCode}{st.markedBy ? ` · by ${st.markedBy}, ${fmtDateTime(st.updatedAt)}` : ''}</div>
                      </div>
                      {d.editable ? (
                        <div className="mark-toggle" role="radiogroup" aria-label={`Attendance for ${st.name}`}>
                          <button type="button" role="radio" aria-checked={marks[st.id] === 'present'} className={cx('p', marks[st.id] === 'present' && 'on')} onClick={() => setMarks({ ...marks, [st.id]: 'present' })}>P</button>
                          <button type="button" role="radio" aria-checked={marks[st.id] === 'absent'} className={cx('a', marks[st.id] === 'absent' && 'on')} onClick={() => setMarks({ ...marks, [st.id]: 'absent' })}>A</button>
                        </div>
                      ) : (
                        st.status === 'present' ? <Badge tone="ok">Present</Badge> : st.status === 'absent' ? <Badge tone="danger">Absent</Badge> : <Badge tone="warn">Not marked</Badge>
                      )}
                    </div>
                  ))}
              </div>
            </Card>

            {d.editable && d.students.length > 0 && (
              <div className="sticky-bar">
                <span className="small muted">{changed.length ? `${changed.length} unsaved change${changed.length === 1 ? '' : 's'}` : unmarked ? `${unmarked} not marked` : 'All students marked'}</span>
                <Button variant="primary" icon={Save} loading={busy} onClick={save}>Save attendance</Button>
              </div>
            )}
          </>
        );
      }}
    </Async>
  );
}
