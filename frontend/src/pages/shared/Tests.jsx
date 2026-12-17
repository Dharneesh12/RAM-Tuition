import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, FileText } from 'lucide-react';
import { useApi, useAction, useCombos } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, qs } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Modal, Field, Input, ClassPicker, PageHead, Alert, MonthNav } from '../../ui/kit.jsx';
import { fmtDate, classLabel, pct, monthOf } from '../../lib/format.js';

function CreateTest({ open, onClose, combos, onCreated }) {
  const { today } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ grade: '', board: '', subjectId: '', date: today, title: '', maxMarks: '' });
  const [err, setErr] = useState('');
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    setErr('');
    if (!f.grade || !f.board || !f.subjectId) return setErr('Choose class, board and subject.');
    if (!f.title.trim()) return setErr('Enter a test name.');
    if (!(Number(f.maxMarks) > 0)) return setErr('Maximum marks must be greater than zero.');
    try {
      const r = await post('/tests', { ...f, grade: Number(f.grade), subjectId: Number(f.subjectId), maxMarks: Number(f.maxMarks) });
      toast.success('Test created — enter results now');
      onCreated(r.id);
    } catch (e) { setErr(e.message); }
  });
  return (
    <Modal open={open} onClose={onClose} title="New test" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Create test</Button></>}>
      <div className="stack">
        {err && <Alert tone="danger">{err}</Alert>}
        {combos && combos.length === 0 && <Alert tone="warn">You are not mapped to any class-subject yet.</Alert>}
        <div className="form-grid three"><ClassPicker value={f} onChange={(v) => setF({ ...f, ...v })} combos={combos} required /></div>
        <Field label="Test name" required><Input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Unit test 3 — Trigonometry" /></Field>
        <div className="form-grid">
          <Field label="Test date" required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Maximum marks" required><Input type="number" inputMode="decimal" min="1" step="0.5" value={f.maxMarks} onChange={(e) => setF({ ...f, maxMarks: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function Tests() {
  const { user, today } = useAuth();
  const isStaff = user.role === 'staff';
  const combos = useCombos(user.role);
  const nav = useNavigate();
  const [month, setMonth] = useState(monthOf(today));
  const [filter, setFilter] = useState({ grade: '', board: '', subjectId: '' });
  const [open, setOpen] = useState(false);
  const q = useApi(`/tests${qs({ month, ...filter })}`);
  return (
    <>
      <PageHead title="Tests & results" subtitle={isStaff ? 'Create tests for your classes and record marks, mistakes and practice topics.' : 'All tests across the centre. Scores below 50% are flagged red.'}
        actions={isStaff && <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>New test</Button>} />
      <div className="filters">
        <ClassPicker value={filter} onChange={setFilter} combos={combos} allowAll />
        <Field label="Month"><MonthNav value={month} onChange={setMonth} /></Field>
      </div>
      <Card pad={false}>
        <Async q={q}>
          {(rows) => (rows.length === 0
            ? <Empty icon={FileText} title="No tests this month" action={isStaff && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>New test</Button>}>Try another month or filter.</Empty>
            : (
              <div className="table-wrap">
                <table className="table cards">
                  <thead><tr><th>Test</th><th>Class</th><th>Date</th><th className="num">Max</th><th className="num">Graded</th><th className="num">Average</th><th className="num">Below 50%</th></tr></thead>
                  <tbody>
                    {rows.map((t) => (
                      <tr key={t.id} className="click" onClick={() => nav(`/tests/${t.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/tests/${t.id}`)}>
                        <td className="primary" data-label="Test"><div className="bold">{t.title}</div><div className="xs faint">by {t.createdBy || '—'}</div></td>
                        <td data-label="Class">{classLabel(t.grade, t.board)} · {t.subject}</td>
                        <td data-label="Date" className="nowrap">{fmtDate(t.date)}</td>
                        <td data-label="Max marks" className="num">{t.maxMarks}</td>
                        <td data-label="Graded" className="num">{t.graded}{t.absent ? <span className="xs faint"> · {t.absent} absent</span> : ''}</td>
                        <td data-label="Average" className="num">{t.avgPct === null ? '—' : pct(t.avgPct)}</td>
                        <td data-label="Below 50%" className="num">{t.belowHalf > 0 ? <Badge tone="danger">{t.belowHalf}</Badge> : <span className="faint">0</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </Async>
      </Card>
      {isStaff && <CreateTest open={open} onClose={() => setOpen(false)} combos={combos} onCreated={(id) => nav(`/tests/${id}`)} />}
    </>
  );
}
