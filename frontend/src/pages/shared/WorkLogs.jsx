import React, { useEffect, useState } from 'react';
import { Plus, NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { useApi, useAction, useCombos } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, put, del, qs } from '../../lib/api.js';
import { Async, Card, Button, Empty, Modal, Field, Input, Textarea, Select, ClassPicker, PageHead, Alert, Avatar, Confirm, Badge } from '../../ui/kit.jsx';
import { fmtDay, classLabel, addDays, fmtTime } from '../../lib/format.js';

function LogModal({ open, onClose, onDone, editing }) {
  const { user, today } = useAuth();
  const toast = useToast();
  const combos = useCombos(user.role);
  const blank = { workDate: today, grade: '', board: '', subjectId: '', sessionId: '', topic: '', notes: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const [busy, run] = useAction();
  useEffect(() => {
    if (open) {
      setErr('');
      setF(editing ? { workDate: editing.workDate, grade: String(editing.grade), board: editing.board, subjectId: String(editing.subjectId), sessionId: editing.sessionId ? String(editing.sessionId) : '', topic: editing.topic, notes: editing.notes } : blank);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sessions = useApi(open ? `/sessions${qs({ from: f.workDate, to: f.workDate })}` : null);
  const matching = (sessions.data || []).filter((s) => s.status === 'scheduled' && String(s.grade) === f.grade && s.board === f.board && String(s.subjectId) === f.subjectId);

  const pickSession = (id) => {
    const s = (sessions.data || []).find((x) => String(x.id) === id);
    setF({ ...f, sessionId: id, ...(s && !f.topic ? { topic: s.topic } : {}) });
  };
  const submit = () => run(async () => {
    setErr('');
    if (!f.grade || !f.board || !f.subjectId) return setErr('Choose class, board and subject.');
    if (!f.topic.trim()) return setErr('Enter the topic covered.');
    const body = { ...f, grade: Number(f.grade), subjectId: Number(f.subjectId), sessionId: f.sessionId ? Number(f.sessionId) : null };
    try {
      if (editing) await put(`/work-logs/${editing.id}`, body); else await post('/work-logs', body);
      toast.success('Work done saved');
      onDone();
    } catch (e) { setErr(e.message); }
  });
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit work done' : 'Log work done'} wide footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save</Button></>}>
      <div className="stack">
        {err && <Alert tone="danger">{err}</Alert>}
        <Field label="Date" required><Input type="date" max={today} value={f.workDate} onChange={(e) => setF({ ...f, workDate: e.target.value, sessionId: '' })} /></Field>
        <div className="form-grid three"><ClassPicker value={f} onChange={(v) => setF({ ...f, ...v, sessionId: '' })} combos={combos} required /></div>
        {matching.length > 0 && (
          <Field label="Link to scheduled class" hint="Optional — connects this entry to the class on the schedule.">
            <Select value={f.sessionId} onChange={(e) => pickSession(e.target.value)} placeholder="Not linked"
              options={matching.map((s) => ({ value: String(s.id), label: `${fmtTime(s.startTime)} – ${fmtTime(s.endTime)}${s.topic ? ` · ${s.topic}` : ''}` }))} />
          </Field>
        )}
        <Field label="Topic covered" required><Input value={f.topic} maxLength={200} onChange={(e) => setF({ ...f, topic: e.target.value })} /></Field>
        <Field label="Notes"><Textarea value={f.notes} maxLength={2000} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Exercises done, homework given, what to continue next time…" /></Field>
      </div>
    </Modal>
  );
}

export default function WorkLogs() {
  const { user, today } = useAuth();
  const toast = useToast();
  const isStaff = user.role === 'staff';
  const [range, setRange] = useState({ from: addDays(today, -30), to: today });
  const [staffId, setStaffId] = useState('');
  const staffList = useApi(isStaff ? null : '/staff?status=all');
  const q = useApi(`/work-logs${qs({ ...range, staffId: isStaff ? undefined : staffId })}`);
  const [modal, setModal] = useState(null);
  const [toDelete, setToDelete] = useState(null);

  const byDate = {};
  for (const w of q.data || []) (byDate[w.workDate] ||= []).push(w);

  return (
    <>
      <PageHead title="Work done" subtitle={isStaff ? 'Record what you covered in each class.' : 'Daily work-done entries from teachers.'}
        actions={isStaff && <Button variant="primary" icon={Plus} onClick={() => setModal({})}>Log work</Button>} />
      <div className="filters">
        {!isStaff && <Field label="Teacher"><Select value={staffId} onChange={(e) => setStaffId(e.target.value)} placeholder="All teachers" options={(staffList.data || []).map((s) => ({ value: String(s.id), label: s.name }))} /></Field>}
        <Field label="From"><Input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={range.to} min={range.from} max={today} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></Field>
      </div>
      <Async q={q}>
        {(rows) => (rows.length === 0
          ? <Card><Empty icon={NotebookPen} title="No entries in this period" action={isStaff && <Button size="sm" variant="primary" icon={Plus} onClick={() => setModal({})}>Log work</Button>} /></Card>
          : (
            <div className="stack">
              {Object.entries(byDate).map(([date, items]) => (
                <Card key={date} title={fmtDay(date)} subtitle={date === today ? 'Today' : undefined} pad={false}>
                  <div className="list" style={{ marginTop: 8 }}>
                    {items.map((w) => (
                      <div key={w.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                        <Avatar name={w.staffName} size="sm" />
                        <div className="grow">
                          <div className="bold">{w.topic}</div>
                          <div className="row wrap" style={{ gap: 6, margin: '4px 0' }}>
                            <Badge tone="brand">{classLabel(w.grade, w.board)} · {w.subject}</Badge>
                            {w.sessionStart && <Badge>Class at {fmtTime(w.sessionStart)}</Badge>}
                            {!isStaff && <span className="xs faint">{w.staffName}</span>}
                          </div>
                          {w.notes && <p className="small muted pre-wrap">{w.notes}</p>}
                        </div>
                        {isStaff && (
                          <div className="row" style={{ gap: 2 }}>
                            <Button size="sm" variant="ghost" icon={Pencil} aria-label="Edit" onClick={() => setModal({ editing: w })} />
                            <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete" onClick={() => setToDelete(w)} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          ))}
      </Async>
      {isStaff && <LogModal open={Boolean(modal)} editing={modal?.editing} onClose={() => setModal(null)} onDone={() => { setModal(null); q.reload(); }} />}
      <Confirm open={Boolean(toDelete)} title="Delete entry?" danger confirmLabel="Delete" onClose={() => setToDelete(null)}
        onConfirm={async () => { try { await del(`/work-logs/${toDelete.id}`); toast.success('Entry deleted'); setToDelete(null); q.reload(); } catch (e) { toast.error(e); } }}>
        “{toDelete?.topic}” will be removed.
      </Confirm>
    </>
  );
}
