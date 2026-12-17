import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { qs } from '../../lib/api.js';
import { Async, Card, Empty, Field, Select, PageHead, Stat, MonthNav, ClassPicker, Avatar, Segmented, Alert } from '../../ui/kit.jsx';
import { FeeStatusToggle } from './StudentDetail.jsx';
import { money, classLabel, monthOf, fmtMonth } from '../../lib/format.js';

export default function Fees() {
  const { today } = useAuth();
  const [scope, setScope] = useState('month');
  const [month, setMonth] = useState(monthOf(today));
  const [f, setF] = useState({ grade: '', board: '' });
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const q = useApi(`/fees${qs({ month: scope === 'month' ? month : undefined, grade: f.grade, board: f.board, status, q: debounced })}`);

  return (
    <>
      <PageHead title="Student fees" subtitle="One record per student per month. Mark each month Paid or Unpaid; totals update immediately." />
      <div className="filters">
        <Field label="View"><Segmented value={scope} onChange={setScope} options={[{ value: 'month', label: 'One month' }, { value: 'all', label: 'All months' }]} /></Field>
        {scope === 'month' && <Field label="Month"><MonthNav value={month} onChange={setMonth} /></Field>}
        <ClassPicker value={{ ...f, subjectId: '' }} onChange={(v) => setF({ grade: v.grade, board: v.board })} allowAll showSubject={false} />
        <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'all', label: 'All' }, { value: 'paid', label: 'Paid' }, { value: 'unpaid', label: 'Unpaid' }]} /></Field>
        <Field label="Search" className="search"><div className="input-icon"><Search aria-hidden /><input className="input" placeholder="Name or ID" value={search} onChange={(e) => setSearch(e.target.value)} /></div></Field>
      </div>
      <Async q={q} rows={6}>
        {(d) => (
          <div className="stack">
            <div className="grid stats">
              <Stat label={scope === 'month' ? `Billed · ${fmtMonth(month)}` : 'Billed (filtered)'} value={money(d.totals.total)} />
              <Stat label="Collected" value={money(d.totals.collected)} />
              <Stat label="Outstanding" value={money(d.totals.outstanding)} sub={d.totals.future ? `${money(d.totals.future)} not yet due` : undefined} />
              <Stat label="Due now · whole centre" value={money(d.overall.dueNow)} sub={`Advances held: ${money(d.advanceTotal)}`} />
            </div>
            {d.totals.credit > 0 && <Alert tone="warn">Some receipts exceed adjusted dues by {money(d.totals.credit)} — review on each student’s Fees tab.</Alert>}
            <Card pad={false}>
              {d.rows.length === 0 ? <Empty icon={Wallet} title="No fee records match" /> : (
                <div className="table-wrap">
                  <table className="table cards">
                    <thead><tr><th>Student</th><th>Class</th>{scope === 'all' && <th>Month</th>}<th className="num">Fee</th><th>Status</th><th className="num">Outstanding</th></tr></thead>
                    <tbody>
                      {d.rows.map((r) => {
                        const due = r.adjustedAmount ?? r.amount;
                        return (
                          <tr key={r.id}>
                            <td className="primary" data-label="Student">
                              <Link to={`/students/${r.studentId}`} className="row" style={{ color: 'inherit' }}>
                                <Avatar name={r.name} size="sm" />
                                <div><div className="bold">{r.name}</div><div className="xs faint">{r.code}{r.studentStatus !== 'active' ? ' · discontinued' : ''}</div></div>
                              </Link>
                            </td>
                            <td data-label="Class" className="nowrap">{classLabel(r.grade, r.board)}</td>
                            {scope === 'all' && <td data-label="Month" className="nowrap">{fmtMonth(r.month)}</td>}
                            <td data-label="Fee" className="num">{r.adjustedAmount !== null ? <><s className="xs faint">{money(r.amount)}</s> {money(due)}</> : money(r.amount)}</td>
                            <td data-label="Status"><FeeStatusToggle fee={r} onChanged={q.reload} /></td>
                            <td data-label="Outstanding" className="num">{r.status === 'unpaid' && due > 0 ? <b style={{ color: r.month <= d.currentMonth ? 'var(--danger)' : undefined }}>{money(due)}</b> : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </Async>
    </>
  );
}
