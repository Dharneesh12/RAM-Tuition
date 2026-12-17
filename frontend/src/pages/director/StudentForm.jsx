import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, Check, User, BookOpen, Home, Wallet } from 'lucide-react';
import { useAuth, useToast } from '../../lib/context.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { post, patch } from '../../lib/api.js';
import { Card, Button, Field, Input, Select, Textarea, PageHead, Alert, Skeleton, cx } from '../../ui/kit.jsx';
import TempPassword from '../../ui/TempPassword.jsx';
import { money, fmtMonth, monthOf, addMonths } from '../../lib/format.js';

const monthCount = (a, b) => {
  if (!a || !b || b < a) return 0;
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

function Section({ icon: Icon, title, children }) {
  return (
    <Card title={<span className="row" style={{ gap: 8 }}><span className="stat-icon" style={{ width: 28, height: 28 }}><Icon size={15} /></span>{title}</span>}>
      <div className="form-grid">{children}</div>
    </Card>
  );
}

export default function StudentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { meta, today } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const existing = useApi(editing ? `/students/${id}` : null);
  const [f, setF] = useState({
    name: '', email: '', phone: '', joiningDate: today, grade: '', board: '', school: '', subjectIds: [],
    address: '', fatherName: '', fatherOccupation: '', motherName: '', motherOccupation: '',
    feeStartMonth: monthOf(today), feeEndMonth: addMonths(monthOf(today), 11), advancePaid: '0', monthlyFee: '', effectiveDate: today,
  });
  const [errors, setErrors] = useState({});
  const [formErr, setFormErr] = useState('');
  const [created, setCreated] = useState(null);
  const [busy, run] = useAction();

  useEffect(() => {
    const s = existing.data;
    if (!s) return;
    setF((cur) => ({
      ...cur, name: s.name, email: s.email, phone: s.phone, joiningDate: s.joiningDate, grade: String(s.grade), board: s.board, school: s.school,
      subjectIds: s.subjects.map((x) => x.subjectId), address: s.address, fatherName: s.fatherName, fatherOccupation: s.fatherOccupation,
      motherName: s.motherName, motherOccupation: s.motherOccupation,
    }));
  }, [existing.data]);

  if (editing && !existing.data) return existing.error ? <Alert tone="danger">{existing.error.message}</Alert> : <Skeleton rows={6} />;
  const inactive = editing && existing.data.status !== 'active';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const toggleSubject = (sid) => setF({ ...f, subjectIds: f.subjectIds.includes(sid) ? f.subjectIds.filter((x) => x !== sid) : [...f.subjectIds, sid] });
  const months = monthCount(f.feeStartMonth, f.feeEndMonth);

  const validate = () => {
    const e = {};
    if (!f.name.trim()) e.name = 'Required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Enter a valid email';
    if (!f.joiningDate) e.joiningDate = 'Required';
    if (!f.grade) e.grade = 'Select a class';
    if (!f.board) e.board = 'Select a board';
    if (!f.subjectIds.length) e.subjectIds = 'Select at least one subject';
    if (!editing) {
      if (!f.feeStartMonth) e.feeStartMonth = 'Required';
      if (!f.feeEndMonth) e.feeEndMonth = 'Required';
      else if (f.feeEndMonth < f.feeStartMonth) e.feeEndMonth = 'Must be on or after the start month';
      if (f.monthlyFee === '' || Number(f.monthlyFee) < 0 || !Number.isInteger(Number(f.monthlyFee))) e.monthlyFee = 'Enter a whole amount, 0 or more';
      if (f.advancePaid === '' || Number(f.advancePaid) < 0 || !Number.isInteger(Number(f.advancePaid))) e.advancePaid = 'Enter a whole amount, 0 or more';
      if (months > 36) e.feeEndMonth = 'Fee period cannot exceed 36 months';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = (ev) => {
    ev.preventDefault();
    setFormErr('');
    if (!validate()) { setFormErr('Please fix the highlighted fields.'); return; }
    run(async () => {
      const profile = {
        name: f.name, email: f.email, phone: f.phone, school: f.school, address: f.address,
        fatherName: f.fatherName, fatherOccupation: f.fatherOccupation, motherName: f.motherName, motherOccupation: f.motherOccupation,
      };
      try {
        if (editing) {
          const s = existing.data;
          const enrolChanged = Number(f.grade) !== s.grade || f.board !== s.board
            || [...f.subjectIds].sort().join() !== s.subjects.map((x) => x.subjectId).sort().join();
          await patch(`/students/${id}`, { ...profile, ...(enrolChanged && !inactive ? { grade: Number(f.grade), board: f.board, subjectIds: f.subjectIds, effectiveDate: f.effectiveDate } : {}) });
          toast.success('Student updated');
          nav(`/students/${id}`);
        } else {
          const r = await post('/students', {
            ...profile, joiningDate: f.joiningDate, grade: Number(f.grade), board: f.board, subjectIds: f.subjectIds,
            feeStartMonth: f.feeStartMonth, feeEndMonth: f.feeEndMonth, advancePaid: Number(f.advancePaid), monthlyFee: Number(f.monthlyFee),
          });
          setCreated({ ...r, email: f.email });
        }
      } catch (e) { setFormErr(e.message); }
    });
  };

  return (
    <>
      <PageHead back={<Link to={editing ? `/students/${id}` : '/students'} className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />{editing ? 'Back to student' : 'Students'}</Link>}
        title={editing ? `Edit ${existing.data.name}` : 'Enroll a student'}
        subtitle={editing ? 'Changes to class or subjects take effect from the date you choose; history is kept.' : 'Creates the student’s login, subject enrollment and monthly fee records.'} />
      <form className="stack" onSubmit={submit} noValidate>
        {formErr && <Alert tone="danger">{formErr}</Alert>}
        <Section icon={User} title="Identity and login">
          <Field label="Student name" required error={errors.name}><Input value={f.name} maxLength={120} onChange={set('name')} autoComplete="off" /></Field>
          <Field label="Email (for login)" required error={errors.email}><Input type="email" value={f.email} maxLength={254} onChange={set('email')} autoComplete="off" /></Field>
          <Field label="Joining date" required error={errors.joiningDate} hint={editing ? 'Set at enrollment.' : 'Reports start from this date.'}>
            <Input type="date" value={f.joiningDate} onChange={set('joiningDate')} disabled={editing} />
          </Field>
          <Field label="Phone"><Input type="tel" inputMode="tel" value={f.phone} maxLength={30} onChange={set('phone')} /></Field>
          {!editing && <p className="xs faint span-2">Student ID is generated automatically. A temporary password is shown once after enrollment.</p>}
        </Section>

        <Section icon={BookOpen} title="Academic">
          <Field label="Class" required error={errors.grade}><Select value={f.grade} onChange={set('grade')} placeholder="Select" options={meta.grades.map((g) => ({ value: String(g), label: `Class ${g}` }))} disabled={inactive} /></Field>
          <Field label="Board" required error={errors.board}><Select value={f.board} onChange={set('board')} placeholder="Select" options={meta.boards} disabled={inactive} /></Field>
          <Field label="School" className="span-2"><Input value={f.school} maxLength={150} onChange={set('school')} /></Field>
          <div className="field span-2">
            <span className="label req">Subjects</span>
            <div className="chips" role="group" aria-label="Subjects">
              {meta.subjects.filter((s) => s.active || f.subjectIds.includes(s.id)).map((s) => (
                <button type="button" key={s.id} className={cx('chip-toggle', f.subjectIds.includes(s.id) && 'on')} aria-pressed={f.subjectIds.includes(s.id)} onClick={() => !inactive && toggleSubject(s.id)}>
                  {f.subjectIds.includes(s.id) && <Check />}{s.name}
                </button>
              ))}
            </div>
            {errors.subjectIds && <span className="err">{errors.subjectIds}</span>}
          </div>
          {editing && !inactive && (
            <Field label="Class/subject changes effective from" hint="Earlier records stay with the previous enrollment.">
              <Input type="date" value={f.effectiveDate} onChange={set('effectiveDate')} />
            </Field>
          )}
        </Section>

        <Section icon={Home} title="Family and address">
          <Field label="Address" className="span-2"><Textarea value={f.address} maxLength={500} onChange={set('address')} rows={2} /></Field>
          <Field label="Father’s name"><Input value={f.fatherName} maxLength={120} onChange={set('fatherName')} /></Field>
          <Field label="Father’s occupation"><Input value={f.fatherOccupation} maxLength={120} onChange={set('fatherOccupation')} /></Field>
          <Field label="Mother’s name"><Input value={f.motherName} maxLength={120} onChange={set('motherName')} /></Field>
          <Field label="Mother’s occupation"><Input value={f.motherOccupation} maxLength={120} onChange={set('motherOccupation')} /></Field>
        </Section>

        {!editing && (
          <Section icon={Wallet} title="Fee setup">
            <Field label="Fee start month" required error={errors.feeStartMonth}><Input type="month" value={f.feeStartMonth} onChange={set('feeStartMonth')} /></Field>
            <Field label="Fee end month" required error={errors.feeEndMonth}><Input type="month" min={f.feeStartMonth} value={f.feeEndMonth} onChange={set('feeEndMonth')} /></Field>
            <Field label="Monthly instalment (₹)" required error={errors.monthlyFee}><Input type="number" inputMode="numeric" min="0" step="1" value={f.monthlyFee} onChange={set('monthlyFee')} /></Field>
            <Field label="Advance paid (₹)" required error={errors.advancePaid} hint="Recorded separately from monthly collections."><Input type="number" inputMode="numeric" min="0" step="1" value={f.advancePaid} onChange={set('advancePaid')} /></Field>
            {months > 0 && f.monthlyFee !== '' && (
              <div className="span-2"><Alert tone="info">{months} monthly fee record{months === 1 ? '' : 's'} will be created ({fmtMonth(f.feeStartMonth)} – {fmtMonth(f.feeEndMonth)}), totalling {money(months * Number(f.monthlyFee || 0))}. Each starts as Unpaid.</Alert></div>
            )}
          </Section>
        )}

        <div className="row end wrap">
          <Link className="btn" to={editing ? `/students/${id}` : '/students'}>Cancel</Link>
          <Button type="submit" variant="primary" loading={busy}>{editing ? 'Save changes' : 'Enroll student'}</Button>
        </div>
      </form>
      <TempPassword open={Boolean(created)} title="Student enrolled" email={created?.email} password={created?.temporaryPassword}
        onClose={() => { const sid = created.id; setCreated(null); toast.success(`Enrolled as ${created.code}`); nav(`/students/${sid}`); }} />
    </>
  );
}
