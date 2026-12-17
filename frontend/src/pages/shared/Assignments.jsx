import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, BookOpen, Paperclip, Upload, X } from 'lucide-react';
import { useApi, useAction, useCombos } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, qs, uploadFile } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Modal, Field, Input, Textarea, ClassPicker, PageHead, Alert, MonthNav, Progress } from '../../ui/kit.jsx';
import { fmtDateShort, classLabel, monthOf, fmtMonth } from '../../lib/format.js';

const ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function CreateAssignment({ open, onClose, combos, month, onCreated }) {
  const { today } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ grade: '', board: '', subjectId: '', month, title: '', description: '', postedDate: today, dueDate: '' });
  const [file, setFile] = useState(null);
  const [err, setErr] = useState('');
  const [busy, run] = useAction();
  const inputRef = useRef(null);
  const pick = (e) => {
    const fl = e.target.files?.[0];
    e.target.value = '';
    if (!fl) return;
    if (fl.size > 3 * 1024 * 1024) { setErr('Attachment must be 3 MB or smaller.'); return; }
    setErr(''); setFile(fl);
  };
  const submit = () => run(async () => {
    setErr('');
    if (!f.grade || !f.board || !f.subjectId) return setErr('Choose class, board and subject.');
    if (!f.title.trim()) return setErr('Enter a title.');
    if (f.dueDate && f.dueDate < f.postedDate) return setErr('Due date must be on or after the posted date.');
    try {
      let fileId = null;
      if (file) fileId = (await uploadFile(file)).id;
      const r = await post('/assignments', { ...f, grade: Number(f.grade), subjectId: Number(f.subjectId), dueDate: f.dueDate || null, fileId });
      toast.success(`Assignment posted to ${r.students} student${r.students === 1 ? '' : 's'}`);
      onCreated(r.id);
    } catch (e) { setErr(e.message); }
  });
  return (
    <Modal open={open} onClose={onClose} title="Upload assignment" wide footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Post assignment</Button></>}>
      <div className="stack">
        {err && <Alert tone="danger">{err}</Alert>}
        <div className="form-grid three"><ClassPicker value={f} onChange={(v) => setF({ ...f, ...v })} combos={combos} required /></div>
        <Field label="Title" required><Input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Assignment 2 — Linear equations" /></Field>
        <Field label="Instructions"><Textarea value={f.description} maxLength={2000} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="form-grid three">
          <Field label="Month" required><Input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>
          <Field label="Posted on" required><Input type="date" max={today} value={f.postedDate} onChange={(e) => setF({ ...f, postedDate: e.target.value })} /></Field>
          <Field label="Due date"><Input type="date" min={f.postedDate} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
        </div>
        <Field label="Question attachment" hint="PDF, Word (.docx) or image, up to 3 MB.">
          <div className="row wrap">
            <input ref={inputRef} type="file" accept={ACCEPT} onChange={pick} hidden />
            <Button icon={Upload} onClick={() => inputRef.current?.click()}>{file ? 'Replace file' : 'Choose file'}</Button>
            {file && <span className="badge"><Paperclip size={13} />{file.name}<button type="button" className="btn ghost icon sm" style={{ width: 20, height: 20 }} onClick={() => setFile(null)} aria-label="Remove file"><X size={12} /></button></span>}
          </div>
        </Field>
        <Alert tone="info">Students enrolled on the posted date get a “Not completed” record. Students who join later can be added from the assignment page.</Alert>
      </div>
    </Modal>
  );
}

export default function Assignments() {
  const { user, today } = useAuth();
  const isStaff = user.role === 'staff';
  const combos = useCombos(user.role);
  const nav = useNavigate();
  const [month, setMonth] = useState(monthOf(today));
  const [filter, setFilter] = useState({ grade: '', board: '', subjectId: '' });
  const [open, setOpen] = useState(false);
  const q = useApi(`/assignments${qs({ month, ...filter })}`);

  const groups = useMemo(() => {
    const m = new Map();
    for (const a of q.data?.rows || []) {
      const k = `${a.grade}|${a.board}|${a.subjectId}`;
      if (!m.has(k)) m.set(k, { grade: a.grade, board: a.board, subject: a.subject, items: [] });
      m.get(k).items.push(a);
    }
    return [...m.values()];
  }, [q.data]);

  return (
    <>
      <PageHead title="Assignments" subtitle={`Four assignments per class-subject are expected each month. ${isStaff ? 'Mark each student completed or not completed.' : ''}`}
        actions={isStaff && <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>Upload assignment</Button>} />
      <div className="filters">
        <ClassPicker value={filter} onChange={setFilter} combos={combos} allowAll />
        <Field label="Month"><MonthNav value={month} onChange={setMonth} /></Field>
      </div>
      <Async q={q}>
        {(d) => (groups.length === 0
          ? <Card><Empty icon={BookOpen} title={`No assignments in ${fmtMonth(month)}`} action={isStaff && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>Upload assignment</Button>} /></Card>
          : (
            <div className="stack">
              {groups.map((g) => (
                <Card key={`${g.grade}${g.board}${g.subject}`} pad={false} title={`${g.subject} · ${classLabel(g.grade, g.board)}`}
                  actions={<Badge tone={g.items.length >= d.expectedPerMonth ? 'ok' : 'warn'}>{g.items.length} of {d.expectedPerMonth} posted</Badge>}>
                  <div className="list" style={{ marginTop: 8 }}>
                    {g.items.map((a) => (
                      <div key={a.id} className="list-item click" onClick={() => nav(`/assignments/${a.id}`)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/assignments/${a.id}`)}>
                        <div className="stat-icon"><BookOpen /></div>
                        <div className="grow">
                          <div className="bold truncate">{a.title}</div>
                          <div className="xs faint">Posted {fmtDateShort(a.postedDate)}{a.dueDate ? ` · due ${fmtDateShort(a.dueDate)}` : ''}{a.filename ? ' · has attachment' : ''}</div>
                        </div>
                        <div style={{ width: 120 }} className="desktop-only">
                          <div className="xs faint" style={{ textAlign: 'right', marginBottom: 4 }}>{a.completed}/{a.total} completed</div>
                          <Progress value={a.total ? (a.completed / a.total) * 100 : 0} tone="ok" />
                        </div>
                        <span className="badge mobile-only">{a.completed}/{a.total}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          ))}
      </Async>
      {isStaff && <CreateAssignment open={open} onClose={() => setOpen(false)} combos={combos} month={month} onCreated={(id) => nav(`/assignments/${id}`)} />}
    </>
  );
}
