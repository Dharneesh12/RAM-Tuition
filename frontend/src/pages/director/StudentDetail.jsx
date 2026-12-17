import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Pencil, KeyRound, UserX, CalendarPlus, SlidersHorizontal } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, patch } from '../../lib/api.js';
import { Async, Card, Button, Badge, Avatar, PageHead, Tabs, Modal, Field, Input, Textarea, Alert, Stat, Confirm, Empty, cx } from '../../ui/kit.jsx';
import StudentReport from '../../ui/StudentReport.jsx';
import TempPassword from '../../ui/TempPassword.jsx';
import { fmtDate, fmtMonth, fmtDateTime, money, classLabel, monthOf, addMonths } from '../../lib/format.js';

export function FeeStatusToggle({ fee, onChanged }) {
  const toast = useToast();
  const [busy, run] = useAction();
  const due = fee.adjustedAmount ?? fee.amount;
  const set = (status) => run(async () => {
    if (status === fee.status) return;
    try { await patch(`/fees/${fee.id}`, { status }); toast.success(`${fmtMonth(fee.month)} marked ${status}`); onChanged(); } catch (e) { toast.error(e); }
  });
  if (due === 0 && fee.status !== 'paid') return <Badge>Nothing due</Badge>;
  return (
    <div className="mark-toggle" role="radiogroup" aria-label={`Fee status for ${fmtMonth(fee.month)}`} aria-busy={busy}>
      <button type="button" role="radio" aria-checked={fee.status === 'paid'} className={cx('p', fee.status === 'paid' && 'on')} disabled={busy} onClick={() => set('paid')}>Paid</button>
      <button type="button" role="radio" aria-checked={fee.status === 'unpaid'} className={cx('a', fee.status === 'unpaid' && 'on')} disabled={busy} onClick={() => set('unpaid')}>Unpaid</button>
    </div>
  );
}

function AdjustModal({ fee, onClose, onDone }) {
  const toast = useToast();
  const [amount, setAmount] = useState(fee?.adjustedAmount ?? '');
  const [reason, setReason] = useState(fee?.adjustmentReason ?? '');
  const [busy, run] = useAction();
  if (!fee) return null;
  const submit = (clear) => run(async () => {
    try {
      await patch(`/fees/${fee.id}/adjust`, clear ? { adjustedAmount: null, reason: '' } : { adjustedAmount: Number(amount), reason });
      toast.success('Fee adjusted'); onDone();
    } catch (e) { toast.error(e); }
  });
  return (
    <Modal open onClose={onClose} title={`Adjust ${fmtMonth(fee.month)}`} footer={<>
      {fee.adjustedAmount !== null && <Button onClick={() => submit(true)} loading={busy}>Remove adjustment</Button>}
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} disabled={amount === '' || !reason.trim()} onClick={() => submit(false)}>Save</Button>
    </>}>
      <div className="stack">
        <p className="muted">Original fee {money(fee.amount)}. The original amount is always kept alongside the adjustment.</p>
        <Field label="Adjusted amount (₹)" required><Input type="number" inputMode="numeric" min="0" max={fee.amount} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Reason" required><Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Sibling concession" /></Field>
      </div>
    </Modal>
  );
}

function FeesTab({ id, active }) {
  const q = useApi(`/students/${id}/fees`);
  const toast = useToast();
  const [adjust, setAdjust] = useState(null);
  const [extend, setExtend] = useState(null);
  return (
    <Async q={q}>
      {(d) => (
        <div className="stack">
          <div className="grid stats">
            <Stat label="Collected" value={money(d.totals.collected)} />
            <Stat label="Due now" value={money(d.totals.dueNow)} sub="Unpaid up to this month" />
            <Stat label="Future instalments" value={money(d.totals.future)} />
            <Stat label="Advance paid" value={money(d.student.advancePaid)} sub="Held separately" />
          </div>
          {d.totals.credit > 0 && <Alert tone="warn" title="Excess credit for review">Receipts exceed the adjusted dues by {money(d.totals.credit)}. Nothing has been refunded or erased.</Alert>}
          <Card pad={false} title="Monthly fees" subtitle={`${fmtMonth(d.student.feeStartMonth)} – ${fmtMonth(d.student.feeEndMonth)} · ${money(d.student.monthlyFee)} per month`}
            actions={active && <Button size="sm" icon={CalendarPlus} onClick={() => setExtend({ month: addMonths(d.student.feeEndMonth, 1), amount: String(d.student.monthlyFee) })}>Extend period</Button>}>
            <div className="table-wrap">
              <table className="table cards">
                <thead><tr><th>Month</th><th className="num">Fee</th><th>Status</th><th className="num">Collected</th><th className="num">Outstanding</th><th /></tr></thead>
                <tbody>
                  {d.months.map((m) => {
                    const due = m.adjustedAmount ?? m.amount;
                    const future = m.month > d.currentMonth;
                    return (
                      <tr key={m.id}>
                        <td className="primary" data-label="Month">
                          <div className="bold">{fmtMonth(m.month)}</div>
                          {future && m.status === 'unpaid' && due > 0 && <div className="xs faint">Upcoming</div>}
                          {m.adjustmentReason && <div className="xs" style={{ color: 'var(--warn)' }}>{m.adjustmentReason}</div>}
                        </td>
                        <td data-label="Fee" className="num">{m.adjustedAmount !== null ? <><s className="faint xs">{money(m.amount)}</s> <b>{money(due)}</b></> : money(m.amount)}</td>
                        <td data-label="Status"><FeeStatusToggle fee={m} onChanged={q.reload} /></td>
                        <td data-label="Collected" className="num">{m.status === 'paid' ? money(m.paidAmount) : '—'}</td>
                        <td data-label="Outstanding" className="num">{m.status === 'unpaid' && due > 0 ? <b style={{ color: future ? undefined : 'var(--danger)' }}>{money(due)}</b> : '—'}</td>
                        <td data-label=""><Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setAdjust(m)} aria-label={`Adjust ${fmtMonth(m.month)}`} /></td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr><td className="primary bold" data-label="">Total</td><td className="num bold" data-label="Fee">{money(d.totals.total)}</td><td data-label="" /><td className="num bold" data-label="Collected">{money(d.totals.collected)}</td><td className="num bold" data-label="Outstanding">{money(d.totals.outstanding)}</td><td data-label="" /></tr>
                </tfoot>
              </table>
            </div>
          </Card>
          {adjust && <AdjustModal fee={adjust} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); q.reload(); }} />}
          <Modal open={Boolean(extend)} onClose={() => setExtend(null)} title="Extend fee period" footer={<>
            <Button onClick={() => setExtend(null)}>Cancel</Button>
            <Button variant="primary" onClick={async () => {
              try { const r = await post(`/students/${id}/fees/extend`, { feeEndMonth: extend.month, monthlyFee: Number(extend.amount) }); toast.success(`${r.added} month(s) added`); setExtend(null); q.reload(); } catch (e) { toast.error(e); }
            }}>Add months</Button>
          </>}>
            {extend && (
              <div className="form-grid">
                <Field label="New end month" required><Input type="month" min={addMonths(d.student.feeEndMonth, 1)} value={extend.month} onChange={(e) => setExtend({ ...extend, month: e.target.value })} /></Field>
                <Field label="Monthly instalment (₹)" required><Input type="number" min="0" step="1" value={extend.amount} onChange={(e) => setExtend({ ...extend, amount: e.target.value })} /></Field>
                <p className="xs faint span-2">Only the new months are created; existing months are unchanged.</p>
              </div>
            )}
          </Modal>
        </div>
      )}
    </Async>
  );
}

function DiscontinueModal({ student, open, onClose, onDone }) {
  const { today } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ date: today, reason: '', adjust: false, amount: '', adjustmentReason: '' });
  const [busy, run] = useAction();
  const submit = () => run(async () => {
    try {
      const r = await post(`/students/${student.id}/discontinue`, {
        date: f.date, reason: f.reason, ...(f.adjust ? { adjustedAmount: Number(f.amount), adjustmentReason: f.adjustmentReason } : {}),
      });
      toast.success(`Discontinued. ${r.stoppedMonths} future month(s) stopped.`);
      onDone();
    } catch (e) { toast.error(e); }
  });
  return (
    <Modal open={open} onClose={onClose} title={`Discontinue ${student.name}`} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="danger" loading={busy} disabled={!f.reason.trim() || (f.adjust && f.amount === '')} onClick={submit}>Discontinue</Button>
    </>}>
      <div className="stack">
        <Alert tone="warn">Sign-in is disabled immediately. Attendance, tests, assignments and fee history are kept. Fees after {fmtMonth(monthOf(f.date))} stop.</Alert>
        <Field label="Effective date" required hint="The student is not on class rosters from this date."><Input type="date" min={student.joiningDate} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reason" required><Textarea value={f.reason} maxLength={500} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <label className="check"><input type="checkbox" checked={f.adjust} onChange={(e) => setF({ ...f, adjust: e.target.checked })} />Adjust the {fmtMonth(monthOf(f.date))} fee</label>
        {f.adjust && (
          <div className="form-grid">
            <Field label="Adjusted amount (₹)" required><Input type="number" min="0" step="1" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            <Field label="Adjustment reason"><Input value={f.adjustmentReason} maxLength={300} onChange={(e) => setF({ ...f, adjustmentReason: e.target.value })} placeholder="e.g. Left mid-month" /></Field>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function StudentDetail() {
  const { id } = useParams();
  const toast = useToast();
  const q = useApi(`/students/${id}`);
  const [tab, setTab] = useState('overview');
  const [disc, setDisc] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [temp, setTemp] = useState(null);
  const [busy, run] = useAction();

  return (
    <Async q={q} rows={8}>
      {(s) => {
        const active = s.status === 'active';
        return (
          <>
            <PageHead back={<Link to="/students" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Students</Link>}
              title={<span className="row"><Avatar name={s.name} />{s.name}</span>}
              subtitle={`${s.code} · ${classLabel(s.grade, s.board)}${s.school ? ` · ${s.school}` : ''}`}
              actions={(
                <>
                  {active ? <Badge tone="ok" dot>Active</Badge> : <Badge dot>Discontinued {s.endDate ? fmtDate(s.endDate) : ''}</Badge>}
                  <Link className="btn sm" to={`/students/${id}/edit`}><Pencil />Edit</Link>
                  {active && <Button size="sm" icon={KeyRound} onClick={() => setConfirmReset(true)}>Reset password</Button>}
                  {active && <Button size="sm" variant="danger-soft" icon={UserX} onClick={() => setDisc(true)}>Discontinue</Button>}
                </>
              )} />
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'report', label: 'Attendance & tests' }, { value: 'fees', label: 'Fees' }]} />
            {tab === 'overview' && (
              <div className="grid cols-2">
                <Card title="Profile">
                  <dl className="kv">
                    <dt>Email</dt><dd>{s.email}</dd>
                    <dt>Phone</dt><dd>{s.phone || '—'}</dd>
                    <dt>Joined</dt><dd>{fmtDate(s.joiningDate)}</dd>
                    <dt>Address</dt><dd className="pre-wrap">{s.address || '—'}</dd>
                    <dt>Father</dt><dd>{s.fatherName || '—'}{s.fatherOccupation ? ` · ${s.fatherOccupation}` : ''}</dd>
                    <dt>Mother</dt><dd>{s.motherName || '—'}{s.motherOccupation ? ` · ${s.motherOccupation}` : ''}</dd>
                    <dt>Last sign-in</dt><dd>{s.lastLoginAt ? fmtDateTime(s.lastLoginAt) : 'Never'}</dd>
                    {!active && <><dt>Discontinued</dt><dd>{fmtDate(s.endDate)} — {s.discontinueReason}</dd></>}
                  </dl>
                </Card>
                <Card title="Enrollment" subtitle="Current subjects and history">
                  <div className="chips" style={{ marginBottom: 14 }}>{s.subjects.length ? s.subjects.map((x) => <Badge key={x.id} tone="brand">{x.subject}</Badge>) : <span className="faint small">No active subjects</span>}</div>
                  {s.enrollmentHistory.length === 0 ? <Empty title="No enrollment" /> : (
                    <div className="list" style={{ margin: '0 -18px' }}>
                      {s.enrollmentHistory.map((e) => (
                        <div key={e.id} className="list-item small">
                          <div className="grow"><b>{e.subject}</b> <span className="faint">· {classLabel(e.grade, e.board)}</span></div>
                          <span className="xs faint nowrap">{fmtDate(e.startDate)} → {e.endDate ? fmtDate(e.endDate) : 'present'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}
            {tab === 'report' && <StudentReport endpoint={`/reports/student/${id}`} sectionTabs />}
            {tab === 'fees' && <FeesTab id={id} active={active} />}

            {disc && <DiscontinueModal student={s} open={disc} onClose={() => setDisc(false)} onDone={() => { setDisc(false); q.reload(); }} />}
            <Confirm open={confirmReset} title="Reset password?" confirmLabel="Reset password" busy={busy} onClose={() => setConfirmReset(false)}
              onConfirm={() => run(async () => {
                try { const r = await post(`/auth/reset-password/${s.userId}`); setConfirmReset(false); setTemp(r.temporaryPassword); } catch (e) { toast.error(e); }
              })}>
              {s.name} will be signed out everywhere and must set a new password using the temporary one.
            </Confirm>
            <TempPassword open={Boolean(temp)} title="Password reset" email={s.email} password={temp} onClose={() => setTemp(null)} />
          </>
        );
      }}
    </Async>
  );
}
