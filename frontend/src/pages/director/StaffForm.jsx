import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, Plus, X, User, Layers, Wallet } from 'lucide-react';
import { useAuth, useToast } from '../../lib/context.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { post, patch } from '../../lib/api.js';
import { Card, Button, Field, Input, Select, PageHead, Alert, Skeleton, Badge } from '../../ui/kit.jsx';
import TempPassword from '../../ui/TempPassword.jsx';
import { classLabel } from '../../lib/format.js';

const key = (m) => `${m.grade}|${m.board}|${m.subjectId}`;

export default function StaffForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { meta, today, subjectName } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const existing = useApi(editing ? `/staff/${id}` : null);
  const [f, setF] = useState({ name: '', email: '', phone: '', joiningDate: today, workingDays: '26', monthlyAmount: '', effectiveDate: today });
  const [maps, setMaps] = useState([]);
  const [draft, setDraft] = useState({ grade: '', board: '', subjectId: '' });
  const [err, setErr] = useState('');
  const [created, setCreated] = useState(null);
  const [busy, run] = useAction();

  useEffect(() => {
    const s = existing.data;
    if (!s) return;
    setF((c) => ({ ...c, name: s.name, email: s.email, phone: s.phone, joiningDate: s.joiningDate }));
    setMaps(s.mappings.map((m) => ({ grade: m.grade, board: m.board, subjectId: m.subjectId })));
  }, [existing.data]);

  if (editing && !existing.data) return existing.error ? <Alert tone="danger">{existing.error.message}</Alert> : <Skeleton rows={6} />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const addMap = () => {
    if (!draft.grade || !draft.board || !draft.subjectId) { setErr('Choose class, board and subject for the mapping.'); return; }
    const m = { grade: Number(draft.grade), board: draft.board, subjectId: Number(draft.subjectId) };
    if (maps.some((x) => key(x) === key(m))) { setErr('That mapping is already added.'); return; }
    setErr(''); setMaps([...maps, m]); setDraft({ ...draft, subjectId: '' });
  };

  const submit = (e) => {
    e.preventDefault();
    setErr('');
    if (!f.name.trim()) return setErr('Enter the staff member’s name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr('Enter a valid email.');
    if (!editing && !maps.length) return setErr('Add at least one class-subject mapping.');
    if (!editing && (f.monthlyAmount === '' || Number(f.monthlyAmount) < 0)) return setErr('Enter the monthly payment amount (0 or more).');
    if (!editing && (Number(f.workingDays) < 0 || Number(f.workingDays) > 31)) return setErr('Working days must be between 0 and 31.');
    run(async () => {
      try {
        if (editing) {
          const before = existing.data.mappings.map(key).sort().join();
          const changed = maps.map(key).sort().join() !== before;
          await patch(`/staff/${id}`, { name: f.name, email: f.email, phone: f.phone, ...(changed ? { mappings: maps, effectiveDate: f.effectiveDate } : {}) });
          toast.success('Staff updated');
          nav(`/staff/${id}`);
        } else {
          const r = await post('/staff', { name: f.name, email: f.email, phone: f.phone, joiningDate: f.joiningDate, mappings: maps, workingDays: Number(f.workingDays), monthlyAmount: Number(f.monthlyAmount) });
          setCreated({ ...r, email: f.email });
        }
      } catch (ex) { setErr(ex.message); }
    });
  };

  return (
    <>
      <PageHead back={<Link to={editing ? `/staff/${id}` : '/staff'} className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />{editing ? 'Back' : 'Staff'}</Link>}
        title={editing ? `Edit ${existing.data.name}` : 'Enroll staff'}
        subtitle="Only teachers mapped to a class-subject can be assigned to its classes." />
      <form className="stack" onSubmit={submit} noValidate>
        {err && <Alert tone="danger">{err}</Alert>}
        <Card title={<span className="row" style={{ gap: 8 }}><User size={17} />Details</span>}>
          <div className="form-grid">
            <Field label="Name" required><Input value={f.name} maxLength={120} onChange={set('name')} /></Field>
            <Field label="Email (for login)" required><Input type="email" value={f.email} maxLength={254} onChange={set('email')} /></Field>
            <Field label="Phone"><Input type="tel" value={f.phone} maxLength={30} onChange={set('phone')} /></Field>
            <Field label="Joining date" required><Input type="date" value={f.joiningDate} onChange={set('joiningDate')} disabled={editing} /></Field>
          </div>
        </Card>
        <Card title={<span className="row" style={{ gap: 8 }}><Layers size={17} />Class-subject mappings</span>} subtitle="A class can have two or three teachers for the same subject.">
          <div className="stack">
            <div className="chips">
              {maps.length === 0 && <span className="small faint">No mappings yet.</span>}
              {maps.map((m) => (
                <span key={key(m)} className="badge brand" style={{ height: 30, paddingRight: 4 }}>
                  {classLabel(m.grade, m.board)} · {subjectName(m.subjectId)}
                  <button type="button" className="btn ghost icon sm" style={{ width: 22, height: 22 }} onClick={() => setMaps(maps.filter((x) => key(x) !== key(m)))} aria-label="Remove mapping"><X size={13} /></button>
                </span>
              ))}
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', alignItems: 'end' }}>
              <Field label="Class"><Select value={draft.grade} onChange={(e) => setDraft({ ...draft, grade: e.target.value })} placeholder="Select" options={meta.grades.map((g) => ({ value: String(g), label: `Class ${g}` }))} /></Field>
              <Field label="Board"><Select value={draft.board} onChange={(e) => setDraft({ ...draft, board: e.target.value })} placeholder="Select" options={meta.boards} /></Field>
              <Field label="Subject"><Select value={draft.subjectId} onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })} placeholder="Select" options={meta.subjects.filter((s) => s.active).map((s) => ({ value: String(s.id), label: s.name }))} /></Field>
              <Button icon={Plus} onClick={addMap}>Add</Button>
            </div>
            {editing && <Field label="Mapping changes effective from"><Input type="date" value={f.effectiveDate} onChange={set('effectiveDate')} /></Field>}
          </div>
        </Card>
        {!editing && (
          <Card title={<span className="row" style={{ gap: 8 }}><Wallet size={17} />Working days and pay</span>} subtitle="Editable later; changes apply from a chosen month and never rewrite past payments.">
            <div className="form-grid">
              <Field label="Working days per month" required><Input type="number" min="0" max="31" step="1" value={f.workingDays} onChange={set('workingDays')} /></Field>
              <Field label="Monthly payment (₹)" required><Input type="number" min="0" step="1" value={f.monthlyAmount} onChange={set('monthlyAmount')} /></Field>
            </div>
          </Card>
        )}
        {editing && existing.data.status !== 'active' && <Badge>Inactive staff mappings cannot be changed.</Badge>}
        <div className="row end wrap">
          <Link className="btn" to={editing ? `/staff/${id}` : '/staff'}>Cancel</Link>
          <Button type="submit" variant="primary" loading={busy}>{editing ? 'Save changes' : 'Enroll staff'}</Button>
        </div>
      </form>
      <TempPassword open={Boolean(created)} title="Staff enrolled" email={created?.email} password={created?.temporaryPassword}
        onClose={() => { const sid = created.id; setCreated(null); nav(`/staff/${sid}`); }} />
    </>
  );
}
