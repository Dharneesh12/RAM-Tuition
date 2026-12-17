import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Pencil, KeyRound, UserX, Wallet, Plus, Trash2, CalendarDays } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, del, qs } from '../../lib/api.js';
import { Async, Card, Button, Badge, Avatar, PageHead, Tabs, Modal, Field, Input, Select, Textarea, Alert, Stat, Confirm, Empty } from '../../ui/kit.jsx';
import TempPassword from '../../ui/TempPassword.jsx';
import { SessionRow } from '../shared/Schedule.jsx';
import { fmtDate, fmtMonth, fmtDateTime, money, classLabel, monthOf, addDays, fmtDay, fmtTime } from '../../lib/format.js';

export function PaymentModal({ staff, open, onClose, onDone }) {
  const { today } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ month: monthOf(today), amount: '', paidOn: today, method: 'Cash', note: '' });
  const [busy, run] = useAction();
  useEffect(() => { if (open) setF({ month: monthOf(today), amount: staff?.rate ? String(staff.rate.monthlyAmount) : '', paidOn: today, method: 'Cash', note: '' }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!staff) return null;
  return (
    <Modal open={open} onClose={onClose} title={`Record payment — ${staff.name}`} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} disabled={!(Number(f.amount) > 0)} onClick={() => run(async () => {
        try { await post('/hr/payments', { staffId: staff.staffId ?? staff.id, ...f, amount: Number(f.amount) }); toast.success('Payment recorded'); onDone(); } catch (e) { toast.error(e); }
      })}>Save payment</Button>
    </>}>
      <div className="form-grid">
        <Field label="For month" required><Input type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>
        <Field label="Amount (₹)" required><Input type="number" min="1" step="1" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Paid on" required><Input type="date" max={today} value={f.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} /></Field>
        <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} options={['Cash', 'Bank transfer', 'UPI', 'Cheque', 'Other']} /></Field>
        <Field label="Note" className="span-2"><Input value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function RateModal({ staff, open, onClose, onDone }) {
  const { today } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ effectiveMonth: monthOf(today), monthlyAmount: '', workingDays: '' });
  const [busy, run] = useAction();
  useEffect(() => { if (open) setF({ effectiveMonth: monthOf(today), monthlyAmount: String(staff.rate?.monthlyAmount ?? ''), workingDays: String(staff.rate?.workingDays ?? '') }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open={open} onClose={onClose} title="Change pay and working days" footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} onClick={() => run(async () => {
        try { await post(`/staff/${staff.id}/pay-rate`, { effectiveMonth: f.effectiveMonth, monthlyAmount: Number(f.monthlyAmount), workingDays: Number(f.workingDays) }); toast.success('Pay updated'); onDone(); } catch (e) { toast.error(e); }
      })}>Save</Button>
    </>}>
      <div className="stack">
        <Alert tone="info">Applies from the chosen month onward. Earlier months and recorded payments keep their original values.</Alert>
        <div className="form-grid three">
          <Field label="Effective from" required><Input type="month" value={f.effectiveMonth} onChange={(e) => setF({ ...f, effectiveMonth: e.target.value })} /></Field>
          <Field label="Monthly pay (₹)" required><Input type="number" min="0" step="1" value={f.monthlyAmount} onChange={(e) => setF({ ...f, monthlyAmount: e.target.value })} /></Field>
          <Field label="Working days" required><Input type="number" min="0" max="31" step="1" value={f.workingDays} onChange={(e) => setF({ ...f, workingDays: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function DeactivateModal({ staff, open, onClose, onDone }) {
  const { today } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [actions, setActions] = useState({});
  const [busy, run] = useAction();
  const up = useApi(open ? `/staff/${staff.id}/upcoming${qs({ from: date })}` : null);
  const sessions = up.data || [];
  const orphan = sessions.filter((s) => Number(s.otherTeachers) === 0);
  const ready = orphan.every((s) => actions[s.id]?.action === 'cancel' || (actions[s.id]?.action === 'reassign' && actions[s.id].replacementId));
  const submit = () => run(async () => {
    try {
      const list = Object.entries(actions).map(([sid, a]) => ({ sessionId: Number(sid), action: a.action, ...(a.replacementId ? { replacementId: Number(a.replacementId) } : {}) }));
      const r = await post(`/staff/${staff.id}/deactivate`, { date, reason, actions: list });
      toast.success(`Deactivated. ${r.reassigned} reassigned, ${r.cancelled} cancelled.`);
      onDone();
    } catch (e) { toast.error(e); }
  });
  return (
    <Modal open={open} onClose={onClose} title={`Deactivate ${staff.name}`} wide footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="danger" loading={busy} disabled={!ready || up.loading} onClick={submit}>Deactivate</Button>
    </>}>
      <div className="stack">
        <Alert tone="warn">Sign-in is disabled immediately and they can no longer be assigned classes. Past classes, work logs, attendance and payments are kept.</Alert>
        <div className="form-grid">
          <Field label="Effective date" required><Input type="date" min={staff.joiningDate} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Reason"><Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <h3>Upcoming classes</h3>
        {up.loading ? <div className="skel" style={{ height: 60 }} /> : sessions.length === 0 ? <p className="small muted">No upcoming classes.</p> : (
          <div className="stack sm">
            {sessions.map((s) => {
              const a = actions[s.id] || {};
              const solo = Number(s.otherTeachers) === 0;
              return (
                <div key={s.id} className="card card-pad" style={{ padding: 12 }}>
                  <div className="row between wrap">
                    <div><div className="bold small">{s.subject} · {classLabel(s.grade, s.board)}</div><div className="xs faint">{fmtDay(s.date)} · {fmtTime(s.startTime)}{solo ? '' : ' · has co-teacher'}</div></div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Select className="sm" style={{ width: 150 }} value={a.action || (solo ? '' : 'remove')} onChange={(e) => setActions({ ...actions, [s.id]: { action: e.target.value } })}
                        placeholder={solo ? 'Choose…' : undefined}
                        options={[...(solo ? [] : [{ value: 'remove', label: 'Co-teacher continues' }]), { value: 'reassign', label: 'Reassign', disabled: !s.replacements.length }, { value: 'cancel', label: 'Cancel class' }]} />
                      {a.action === 'reassign' && (
                        <Select className="sm" style={{ width: 160 }} value={a.replacementId || ''} onChange={(e) => setActions({ ...actions, [s.id]: { action: 'reassign', replacementId: e.target.value } })}
                          placeholder="Pick teacher" options={s.replacements.map((r) => ({ value: String(r.id), label: r.name }))} />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!ready && <p className="xs" style={{ color: 'var(--warn)' }}>Choose what happens to each class that would have no teacher.</p>}
      </div>
    </Modal>
  );
}

function PaymentsTab({ staff }) {
  const toast = useToast();
  const q = useApi(`/hr/payments?staffId=${staff.id}`);
  const [open, setOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const byMonth = {};
  for (const p of q.data || []) (byMonth[p.month] ||= []).push(p);
  return (
    <Card title="Payment history" subtitle="Month-wise" pad={false} actions={<Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>Record payment</Button>}>
      <Async q={q}>
        {(rows) => (rows.length === 0 ? <Empty icon={Wallet} title="No payments recorded" /> : (
          <div className="list" style={{ marginTop: 8 }}>
            {Object.entries(byMonth).map(([m, list]) => (
              <div key={m} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="bold">{fmtMonth(m)}</div>
                  {list.map((p) => (
                    <div key={p.id} className="row between small" style={{ marginTop: 4 }}>
                      <span className="muted">{fmtDate(p.paidOn)} · {p.method || '—'}{p.note ? ` · ${p.note}` : ''}</span>
                      <span className="row" style={{ gap: 4 }}><b className="tnum">{money(p.amount)}</b><Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete payment" onClick={() => setToDelete(p)} /></span>
                    </div>
                  ))}
                </div>
                <Badge tone="ok">{money(list.reduce((a, p) => a + p.amount, 0))}</Badge>
              </div>
            ))}
          </div>
        ))}
      </Async>
      <PaymentModal staff={staff} open={open} onClose={() => setOpen(false)} onDone={() => { setOpen(false); q.reload(); }} />
      <Confirm open={Boolean(toDelete)} danger title="Delete payment?" confirmLabel="Delete" onClose={() => setToDelete(null)}
        onConfirm={async () => { try { await del(`/hr/payments/${toDelete.id}`); toast.success('Payment deleted'); setToDelete(null); q.reload(); } catch (e) { toast.error(e); } }}>
        {toDelete && `${money(toDelete.amount)} for ${fmtMonth(toDelete.month)} will be removed. This is recorded in the audit trail.`}
      </Confirm>
    </Card>
  );
}

export default function StaffDetail() {
  const { id } = useParams();
  const { today } = useAuth();
  const toast = useToast();
  const q = useApi(`/staff/${id}`);
  const [tab, setTab] = useState('overview');
  const [rateOpen, setRateOpen] = useState(false);
  const [deact, setDeact] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [temp, setTemp] = useState(null);
  const [busy, run] = useAction();
  const sessions = useApi(tab === 'classes' ? `/sessions${qs({ from: today, to: addDays(today, 30), staffId: id })}` : null);
  const work = useApi(tab === 'work' ? `/work-logs${qs({ staffId: id, from: addDays(today, -60), to: today })}` : null);

  return (
    <Async q={q} rows={8}>
      {(s) => {
        const active = s.status === 'active';
        return (
          <>
            <PageHead back={<Link to="/staff" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Staff</Link>}
              title={<span className="row"><Avatar name={s.name} />{s.name}</span>} subtitle={`${s.code} · ${s.email}`}
              actions={(
                <>
                  {active ? <Badge tone="ok" dot>Active</Badge> : <Badge dot>Inactive since {fmtDate(s.endDate)}</Badge>}
                  <Link className="btn sm" to={`/staff/${id}/edit`}><Pencil />Edit</Link>
                  {active && <Button size="sm" icon={KeyRound} onClick={() => setConfirmReset(true)}>Reset password</Button>}
                  {active && <Button size="sm" variant="danger-soft" icon={UserX} onClick={() => setDeact(true)}>Deactivate</Button>}
                </>
              )} />
            <div className="grid stats" style={{ marginBottom: 16 }}>
              <Stat label="Monthly pay" value={s.rate ? money(s.rate.monthlyAmount) : '—'} sub={s.rate ? `since ${fmtDate(s.rate.effectiveFrom)}` : undefined} />
              <Stat label="Working days" value={s.rate?.workingDays ?? '—'} />
              <Stat label="Class mappings" value={s.mappings.length} />
              <Stat label="Last sign-in" value={<span style={{ fontSize: '0.95rem' }}>{s.lastLoginAt ? fmtDateTime(s.lastLoginAt) : 'Never'}</span>} />
            </div>
            <Tabs value={tab} onChange={setTab} tabs={[{ value: 'overview', label: 'Overview' }, { value: 'classes', label: 'Upcoming classes' }, { value: 'work', label: 'Work done' }, { value: 'payments', label: 'Payments' }]} />
            {tab === 'overview' && (
              <div className="grid cols-2">
                <Card title="Teaches">
                  <div className="chips">{s.mappings.length ? s.mappings.map((m) => <Badge key={m.id} tone="brand">{classLabel(m.grade, m.board)} · {m.subject}</Badge>) : <span className="faint small">No active mappings</span>}</div>
                  <div className="divider" style={{ margin: '14px 0' }} />
                  <div className="xs bold faint" style={{ marginBottom: 6 }}>HISTORY</div>
                  {s.mappingHistory.map((m) => (
                    <div key={m.id} className="row between small" style={{ padding: '4px 0' }}>
                      <span>{classLabel(m.grade, m.board)} · {m.subject}</span>
                      <span className="xs faint">{fmtDate(m.startDate)} → {m.endDate ? fmtDate(m.endDate) : 'present'}</span>
                    </div>
                  ))}
                </Card>
                <Card title="Pay and working days" actions={active && <Button size="sm" icon={Pencil} onClick={() => setRateOpen(true)}>Change</Button>}>
                  <dl className="kv" style={{ marginBottom: 12 }}><dt>Phone</dt><dd>{s.phone || '—'}</dd><dt>Joined</dt><dd>{fmtDate(s.joiningDate)}</dd></dl>
                  <div className="xs bold faint" style={{ marginBottom: 6 }}>RATE HISTORY</div>
                  {s.rates.map((r) => (
                    <div key={r.id} className="row between small" style={{ padding: '4px 0' }}>
                      <span>From {fmtDate(r.effectiveFrom)}</span>
                      <span><b className="tnum">{money(r.monthlyAmount)}</b> · {r.workingDays} days</span>
                    </div>
                  ))}
                </Card>
              </div>
            )}
            {tab === 'classes' && (
              <Card pad={false} title="Next 30 days">
                <Async q={sessions}>{(rows) => (rows.length === 0 ? <Empty icon={CalendarDays} title="No upcoming classes" /> : <div className="list">{rows.map((x) => <SessionRow key={x.id} s={x} showDate />)}</div>)}</Async>
              </Card>
            )}
            {tab === 'work' && (
              <Card pad={false} title="Last 60 days">
                <Async q={work}>{(rows) => (rows.length === 0 ? <Empty title="No work logged" /> : (
                  <div className="list">{rows.map((w) => (
                    <div key={w.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                      <div className="grow"><div className="bold small">{w.topic}</div><div className="xs faint">{fmtDay(w.workDate)} · {classLabel(w.grade, w.board)} · {w.subject}</div>{w.notes && <p className="small muted pre-wrap">{w.notes}</p>}</div>
                    </div>
                  ))}</div>
                ))}</Async>
              </Card>
            )}
            {tab === 'payments' && <PaymentsTab staff={s} />}

            <RateModal staff={s} open={rateOpen} onClose={() => setRateOpen(false)} onDone={() => { setRateOpen(false); q.reload(); }} />
            {deact && <DeactivateModal staff={s} open={deact} onClose={() => setDeact(false)} onDone={() => { setDeact(false); q.reload(); }} />}
            <Confirm open={confirmReset} title="Reset password?" confirmLabel="Reset password" busy={busy} onClose={() => setConfirmReset(false)}
              onConfirm={() => run(async () => { try { const r = await post(`/auth/reset-password/${s.userId}`); setConfirmReset(false); setTemp(r.temporaryPassword); } catch (e) { toast.error(e); } })}>
              {s.name} will be signed out everywhere and must set a new password.
            </Confirm>
            <TempPassword open={Boolean(temp)} title="Password reset" email={s.email} password={temp} onClose={() => setTemp(null)} />
          </>
        );
      }}
    </Async>
  );
}
