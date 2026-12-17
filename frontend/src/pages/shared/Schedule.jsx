import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ChevronLeft, ChevronRight, CalendarDays, XCircle, Pencil, ClipboardCheck, Users } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, patch, qs } from '../../lib/api.js';
import {
  Async, Card, Button, Badge, Empty, Modal, Field, Input, Select, Textarea, ClassPicker, PageHead, Alert, cx,
} from '../../ui/kit.jsx';
import { addDays, startOfWeek, dow, fmtDay, fmtTime, classLabel, fmtDateShort } from '../../lib/format.js';

export function SessionRow({ s, showCounts, onClick, actions, showDate }) {
  const cancelled = s.status === 'cancelled';
  const done = s.rosterCount > 0 && s.markedCount >= s.rosterCount;
  return (
    <div className={cx('session', cancelled && 'cancelled', onClick && 'list-item click')} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter') onClick(); } : undefined}>
      <div className="time"><b>{fmtTime(s.startTime)}</b><span>to {fmtTime(s.endTime)}</span></div>
      <div className="bar" />
      <div className="grow">
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="s-title">{s.subject}</span>
          <span className="small muted">{classLabel(s.grade, s.board)}</span>
          {showDate && <span className="xs faint">· {fmtDay(s.date)}</span>}
        </div>
        <div className="small muted truncate">{s.topic || <span className="faint">No topic set</span>}</div>
        <div className="xs faint truncate">{s.teachers.map((t) => t.name).join(', ') || 'No teacher'}</div>
        {cancelled && <div className="xs" style={{ color: 'var(--danger)', marginTop: 2 }}>Cancelled{s.cancelReason ? ` — ${s.cancelReason}` : ''}</div>}
      </div>
      <div className="stack sm" style={{ alignItems: 'flex-end' }}>
        {cancelled ? <Badge tone="danger">Cancelled</Badge>
          : showCounts && s.rosterCount !== undefined
            ? <Badge tone={done ? 'ok' : s.markedCount > 0 ? 'warn' : undefined}>{done ? `${s.presentCount}/${s.rosterCount} present` : `${s.markedCount}/${s.rosterCount} marked`}</Badge>
            : null}
        {actions}
      </div>
    </div>
  );
}

function TeacherPicker({ grade, board, subjectId, date, value, onChange }) {
  const ready = grade && board && subjectId && date;
  const q = useApi(ready ? `/staff/eligible${qs({ grade, board, subjectId, date })}` : null);
  if (!ready) return <p className="small faint">Pick class, board, subject and date to see eligible teachers.</p>;
  if (q.loading) return <div className="skel" style={{ height: 36 }} />;
  const list = q.data || [];
  if (!list.length) return <Alert tone="warn">No active teacher is enrolled for this class and subject. Map one on the Staff page first.</Alert>;
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : value.length >= 3 ? value : [...value, id]);
  return (
    <div className="chips">
      {list.map((t) => (
        <button type="button" key={t.id} className={cx('chip-toggle', value.includes(t.id) && 'on')} onClick={() => toggle(t.id)} aria-pressed={value.includes(t.id)}>
          <Users />{t.name}
        </button>
      ))}
    </div>
  );
}

function SessionModal({ open, onClose, onSaved, initial, editing }) {
  const toast = useToast();
  const { today } = useAuth();
  const blank = { grade: '', board: '', subjectId: '', date: today, startTime: '16:00', endTime: '17:00', topic: '', teacherIds: [], repeatWeeks: 0 };
  const [f, setF] = useState(blank);
  const [overlap, setOverlap] = useState(null);
  const [err, setErr] = useState('');
  const [busy, run] = useAction();
  useEffect(() => {
    if (open) {
      setF(editing ? { ...blank, ...editing, grade: String(editing.grade), subjectId: String(editing.subjectId), teacherIds: editing.teachers.map((t) => t.id) } : { ...blank, ...(initial || {}) });
      setOverlap(null); setErr('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (allowClassOverlap = false) => run(async () => {
    setErr('');
    if (!editing && (!f.grade || !f.board || !f.subjectId)) { setErr('Choose class, board and subject.'); return; }
    if (f.startTime >= f.endTime) { setErr('Start time must be before end time.'); return; }
    if (!f.teacherIds.length) { setErr('Assign at least one teacher.'); return; }
    try {
      if (editing) {
        await patch(`/sessions/${editing.id}`, { topic: f.topic, startTime: f.startTime, endTime: f.endTime, teacherIds: f.teacherIds, allowClassOverlap });
        toast.success('Class updated');
      } else {
        const r = await post('/sessions', { ...f, grade: Number(f.grade), subjectId: Number(f.subjectId), repeatWeeks: Number(f.repeatWeeks), allowClassOverlap });
        toast.success(r.ids.length > 1 ? `${r.ids.length} classes scheduled` : 'Class scheduled');
      }
      onSaved(f.date);
    } catch (e) {
      if (e.data?.code === 'CLASS_OVERLAP') setOverlap(e.message);
      else setErr(e.message);
    }
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit class' : 'Schedule a class'} wide footer={<>
      <Button onClick={onClose}>Cancel</Button>
      {overlap ? <Button variant="primary" loading={busy} onClick={() => save(true)}>Schedule anyway</Button>
        : <Button variant="primary" loading={busy} onClick={() => save(false)}>{editing ? 'Save changes' : 'Schedule'}</Button>}
    </>}>
      <div className="stack">
        {err && <Alert tone="danger">{err}</Alert>}
        {overlap && <Alert tone="warn" title="Time overlaps another class">{overlap} You can still schedule it if this is intended.</Alert>}
        {editing
          ? <Alert tone="info">{classLabel(editing.grade, editing.board)} · {editing.subject} on {fmtDay(editing.date)}</Alert>
          : <div className="form-grid three"><ClassPicker value={f} onChange={(v) => setF({ ...f, ...v, teacherIds: [] })} required /></div>}
        <div className="form-grid three">
          {!editing && <Field label="Date" required><Input type="date" min={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, teacherIds: [] })} /></Field>}
          <Field label="Starts" required><Input type="time" value={f.startTime} onChange={set('startTime')} /></Field>
          <Field label="Ends" required><Input type="time" value={f.endTime} onChange={set('endTime')} /></Field>
        </div>
        <Field label="Topic" hint="Shown to teachers and students."><Input value={f.topic} onChange={set('topic')} maxLength={200} placeholder="e.g. Quadratic equations — factorisation" /></Field>
        <Field label="Teachers" required hint="Only active teachers enrolled for this class-subject are listed. Up to three.">
          <TeacherPicker grade={editing ? editing.grade : f.grade} board={f.board} subjectId={editing ? editing.subjectId : f.subjectId} date={f.date} value={f.teacherIds} onChange={(v) => setF({ ...f, teacherIds: v })} />
        </Field>
        {!editing && (
          <Field label="Repeat weekly" hint="Creates the same class on the same weekday.">
            <Select value={String(f.repeatWeeks)} onChange={set('repeatWeeks')} options={[{ value: '0', label: 'Does not repeat' }, ...[1, 2, 3, 4, 6, 8, 12].map((n) => ({ value: String(n), label: `For ${n} more week${n > 1 ? 's' : ''}` }))]} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function CancelModal({ session, onClose, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, run] = useAction();
  return (
    <Modal open={Boolean(session)} onClose={onClose} title="Cancel class" footer={<>
      <Button onClick={onClose}>Keep class</Button>
      <Button variant="danger" loading={busy} disabled={!reason.trim()} onClick={() => run(async () => {
        try { await post(`/sessions/${session.id}/cancel`, { reason }); toast.success('Class cancelled'); onDone(); } catch (e) { toast.error(e); }
      })}>Cancel class</Button>
    </>}>
      {session && (
        <div className="stack">
          <p className="muted">{session.subject} · {classLabel(session.grade, session.board)} · {fmtDay(session.date)} {fmtTime(session.startTime)}</p>
          <Alert tone="info">The class stays on the schedule marked as cancelled and is excluded from attendance.</Alert>
          <Field label="Reason" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Public holiday" /></Field>
        </div>
      )}
    </Modal>
  );
}

export default function Schedule() {
  const { user, today } = useAuth();
  const isDirector = user.role === 'director';
  const nav = useNavigate();
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState({ grade: '', board: '', subjectId: '' });
  const [modal, setModal] = useState(null);
  const [cancel, setCancel] = useState(null);
  const weekStart = startOfWeek(day);
  const weekEnd = addDays(weekStart, 6);
  const q = useApi(`/sessions${qs({ from: weekStart, to: weekEnd, ...(isDirector ? filter : {}) })}`);
  const byDay = useMemo(() => {
    const m = {};
    for (const s of q.data || []) (m[s.date] ||= []).push(s);
    return m;
  }, [q.data]);
  const list = byDay[day] || [];

  return (
    <>
      <PageHead title={isDirector ? 'Class schedule' : 'My classes'}
        subtitle={isDirector ? 'Assign, edit or cancel classes. Only enrolled teachers can be assigned.' : 'Your assigned classes and topics, day by day.'}
        actions={isDirector && <Button variant="primary" icon={Plus} onClick={() => setModal({ initial: { date: day >= today ? day : today } })}>Schedule class</Button>} />

      {isDirector && <div className="filters"><ClassPicker value={filter} onChange={setFilter} allowAll /></div>}

      <Card pad={false}>
        <div className="card-body">
          <div className="row between" style={{ marginBottom: 12 }}>
            <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => setDay(addDays(day, -7))} aria-label="Previous week" />
            <div className="row" style={{ gap: 8 }}>
              <span className="bold small">{fmtDateShort(weekStart)} – {fmtDateShort(weekEnd)}</span>
              {day !== today && <Button size="sm" onClick={() => setDay(today)}>Today</Button>}
            </div>
            <Button size="sm" variant="ghost" icon={ChevronRight} onClick={() => setDay(addDays(day, 7))} aria-label="Next week" />
          </div>
          <div className="days">
            {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => (
              <button type="button" key={d} className={cx('day', d === day && 'on', d === today && 'today', byDay[d]?.length && 'has')} onClick={() => setDay(d)} aria-pressed={d === day}>
                <span>{dow(d)}</span><b>{Number(d.slice(8))}</b><i />
              </button>
            ))}
          </div>
        </div>
        <div style={{ borderTop: '1px solid var(--border)' }}>
          <div className="card-head" style={{ paddingTop: 14 }}><h3>{fmtDay(day)}{day === today && <Badge tone="brand"> Today</Badge>}</h3><span className="small faint">{list.length} class{list.length === 1 ? '' : 'es'}</span></div>
          <Async q={q}>
            {() => (list.length === 0
              ? <Empty icon={CalendarDays} title="No classes">{isDirector ? 'Nothing scheduled for this day.' : 'You have no classes on this day.'}</Empty>
              : (
                <div className="list" style={{ marginTop: 8 }}>
                  {list.map((s) => {
                    const editable = isDirector && s.status === 'scheduled' && s.date >= today;
                    return (
                      <SessionRow key={s.id} s={s} showCounts={s.date <= today}
                        actions={(
                          <div className="row" style={{ gap: 4 }}>
                            {s.status === 'scheduled' && s.date <= today && (
                              <Button size="sm" variant={!isDirector && s.canMark ? 'primary' : undefined} icon={ClipboardCheck} onClick={() => nav(`/attendance/${s.id}`)}>
                                <span className="desktop-only">{!isDirector && s.canMark ? 'Mark' : 'Roster'}</span>
                              </Button>
                            )}
                            {editable && <Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit class" onClick={() => setModal({ editing: s })} />}
                            {editable && <Button size="sm" variant="ghost" icon={XCircle} aria-label="Cancel class" onClick={() => setCancel(s)} />}
                          </div>
                        )} />
                    );
                  })}
                </div>
              ))}
          </Async>
        </div>
      </Card>

      {isDirector && (
        <>
          <SessionModal open={Boolean(modal)} initial={modal?.initial} editing={modal?.editing} onClose={() => setModal(null)}
            onSaved={(d) => { setModal(null); if (d) setDay(d); q.reload(); }} />
          <CancelModal session={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); q.reload(); }} />
        </>
      )}
    </>
  );
}

