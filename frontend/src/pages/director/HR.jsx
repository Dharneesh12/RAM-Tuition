import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save, CheckCheck, Wallet, Briefcase } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { put } from '../../lib/api.js';
import { Async, Card, Button, Empty, Field, Input, PageHead, Tabs, Avatar, MonthNav, Badge, cx } from '../../ui/kit.jsx';
import { PaymentModal } from './StaffDetail.jsx';
import { money, monthOf, fmtDay, fmtMonth } from '../../lib/format.js';

const STATUSES = [
  { value: 'present', label: 'P', title: 'Present', cls: 'p' },
  { value: 'half_day', label: '½', title: 'Half day', cls: 'h' },
  { value: 'leave', label: 'L', title: 'Leave', cls: 'l' },
  { value: 'absent', label: 'A', title: 'Absent', cls: 'a' },
];

function DailySheet() {
  const { today } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState(today);
  const q = useApi(`/hr/attendance?date=${date}`);
  const [vals, setVals] = useState({});
  const [busy, run] = useAction();
  useEffect(() => { if (q.data) setVals(Object.fromEntries(q.data.rows.map((r) => [r.staffId, r.status]))); }, [q.data]);
  const dirty = useMemo(() => (q.data?.rows || []).filter((r) => (vals[r.staffId] ?? null) !== (r.status ?? null)), [q.data, vals]);
  const save = () => run(async () => {
    try {
      await put('/hr/attendance', { date, entries: dirty.map((r) => ({ staffId: r.staffId, status: vals[r.staffId] ?? null })) });
      toast.success('Staff attendance saved'); q.reload();
    } catch (e) { toast.error(e); }
  });
  return (
    <>
      <div className="filters"><Field label="Date"><Input type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field></div>
      <Card pad={false} title={fmtDay(date)} actions={q.data?.rows.length > 0 && <Button size="sm" icon={CheckCheck} onClick={() => setVals(Object.fromEntries(q.data.rows.map((r) => [r.staffId, vals[r.staffId] || 'present'])))}>Rest present</Button>}>
        <Async q={q}>
          {(d) => (d.rows.length === 0 ? <Empty icon={Briefcase} title="No staff employed on this date" /> : (
            <div style={{ marginTop: 10 }}>
              {d.rows.map((r) => (
                <div className="mark-row" key={r.staffId}>
                  <Avatar name={r.name} size="sm" />
                  <div className="grow"><div className="bold truncate">{r.name}</div><div className="xs faint">{r.code}</div></div>
                  <div className="mark-toggle" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                    {STATUSES.map((s) => (
                      <button key={s.value} type="button" role="radio" title={s.title} aria-label={s.title} aria-checked={vals[r.staffId] === s.value}
                        className={cx(s.cls === 'a' ? 'a' : 'p', vals[r.staffId] === s.value && 'on')}
                        style={vals[r.staffId] === s.value && (s.cls === 'h' || s.cls === 'l') ? { background: 'var(--warn)', color: '#fff' } : undefined}
                        onClick={() => setVals({ ...vals, [r.staffId]: vals[r.staffId] === s.value ? null : s.value })}>{s.label}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </Async>
      </Card>
      <p className="xs faint" style={{ marginTop: 8 }}>P = present · ½ = half day · L = leave · A = absent. Tap a selected status again to clear it.</p>
      {dirty.length > 0 && (
        <div className="sticky-bar">
          <span className="small muted">{dirty.length} unsaved change{dirty.length === 1 ? '' : 's'}</span>
          <Button variant="primary" icon={Save} loading={busy} onClick={save}>Save</Button>
        </div>
      )}
    </>
  );
}

function MonthlySummary() {
  const { today } = useAuth();
  const [month, setMonth] = useState(monthOf(today));
  const [pay, setPay] = useState(null);
  const q = useApi(`/hr/summary?month=${month}`);
  return (
    <>
      <div className="filters"><Field label="Month"><MonthNav value={month} onChange={setMonth} /></Field></div>
      <Card pad={false} title={`Staff summary · ${fmtMonth(month)}`} subtitle="Pay amount and working days in effect for this month. No automatic deductions are applied.">
        <Async q={q}>
          {(d) => (d.rows.length === 0 ? <Empty title="No staff in this month" /> : (
            <div className="table-wrap">
              <table className="table cards">
                <thead><tr><th>Staff</th><th className="num">Working days</th><th className="num">Present</th><th className="num">Half / leave / absent</th><th className="num">Pay amount</th><th className="num">Paid</th><th /></tr></thead>
                <tbody>
                  {d.rows.map((r) => {
                    const full = r.rate && r.paid >= r.rate.monthlyAmount && r.rate.monthlyAmount > 0;
                    return (
                      <tr key={r.staffId}>
                        <td className="primary" data-label="Staff"><Link to={`/staff/${r.staffId}`} className="row" style={{ color: 'inherit' }}><Avatar name={r.name} size="sm" /><div><div className="bold">{r.name}</div><div className="xs faint">{r.code}</div></div></Link></td>
                        <td data-label="Working days" className="num">{r.rate?.workingDays ?? '—'}</td>
                        <td data-label="Present" className="num"><b>{r.present}</b></td>
                        <td data-label="Half / leave / absent" className="num">{r.halfDay} / {r.leave} / {r.absent}</td>
                        <td data-label="Pay amount" className="num">{r.rate ? money(r.rate.monthlyAmount) : '—'}</td>
                        <td data-label="Paid" className="num">{r.paid ? <Badge tone={full ? 'ok' : 'warn'}>{money(r.paid)}</Badge> : <span className="faint">—</span>}</td>
                        <td data-label=""><Button size="sm" icon={Wallet} onClick={() => setPay({ ...r, id: r.staffId })}>Pay</Button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </Async>
      </Card>
      <PaymentModal staff={pay} open={Boolean(pay)} onClose={() => setPay(null)} onDone={() => { setPay(null); q.reload(); }} />
    </>
  );
}

export default function HR() {
  const [tab, setTab] = useState('daily');
  return (
    <>
      <PageHead title="Staff attendance & pay" subtitle="Record daily staff attendance and monthly payments." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'daily', label: 'Daily attendance' }, { value: 'monthly', label: 'Monthly summary & payments' }]} />
      {tab === 'daily' ? <DailySheet /> : <MonthlySummary />}
    </>
  );
}
