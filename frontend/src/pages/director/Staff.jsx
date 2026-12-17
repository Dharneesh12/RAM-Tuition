import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { UserPlus, GraduationCap } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { Async, Card, Empty, Avatar, Field, Select, PageHead, Badge } from '../../ui/kit.jsx';
import { fmtDate, money, classLabel } from '../../lib/format.js';

export default function Staff() {
  const nav = useNavigate();
  const [status, setStatus] = useState('active');
  const q = useApi(`/staff?status=${status}`);
  return (
    <>
      <PageHead title="Staff" subtitle="Teachers, their class-subject mappings, working days and pay."
        actions={<Link className="btn primary" to="/staff/new"><UserPlus />Enroll staff</Link>} />
      <div className="filters">
        <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }]} /></Field>
      </div>
      <Card pad={false}>
        <Async q={q}>
          {(rows) => (rows.length === 0 ? <Empty icon={GraduationCap} title="No staff yet" action={<Link className="btn primary sm" to="/staff/new"><UserPlus />Enroll staff</Link>} /> : (
            <div className="table-wrap">
              <table className="table cards">
                <thead><tr><th>Name</th><th>Teaches</th><th>Joined</th><th className="num">Working days</th><th className="num">Monthly pay</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} className="click" onClick={() => nav(`/staff/${s.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/staff/${s.id}`)}>
                      <td className="primary" data-label="Name"><div className="row"><Avatar name={s.name} size="sm" /><div><div className="bold">{s.name}</div><div className="xs faint">{s.code} · {s.email}</div></div></div></td>
                      <td data-label="Teaches"><div className="chips" style={{ gap: 4, justifyContent: 'flex-end' }}>{s.mappings.length ? s.mappings.map((m) => <Badge key={`${m.grade}${m.board}${m.subjectId}`} tone="brand">{classLabel(m.grade, m.board)} · {m.subject}</Badge>) : <span className="faint">—</span>}</div></td>
                      <td data-label="Joined" className="nowrap">{fmtDate(s.joiningDate)}</td>
                      <td data-label="Working days" className="num">{s.rate?.workingDays ?? '—'}</td>
                      <td data-label="Monthly pay" className="num">{s.rate ? money(s.rate.monthlyAmount) : '—'}</td>
                      <td data-label="Status">{s.status === 'active' ? <Badge tone="ok" dot>Active</Badge> : <Badge dot>Inactive</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Async>
      </Card>
    </>
  );
}
