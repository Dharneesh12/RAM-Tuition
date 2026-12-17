import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { UserPlus, Search, Users } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { qs } from '../../lib/api.js';
import { Async, Card, Empty, Avatar, Field, Select, PageHead, ClassPicker, Badge, Stat, cx } from '../../ui/kit.jsx';
import { fmtDate, classLabel, money, pct } from '../../lib/format.js';

export default function Students() {
  const nav = useNavigate();
  const [f, setF] = useState({ grade: '', board: '', subjectId: '' });
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t); }, [search]);
  const q = useApi(`/students${qs({ ...f, status, q: debounced })}`);

  return (
    <>
      <PageHead title="Students" subtitle="Filter by class, board and subject. Names in red have a latest test score below 50%."
        actions={<Link className="btn primary" to="/students/new"><UserPlus />Enroll student</Link>} />
      <div className="filters">
        <Field label="Search" className="search">
          <div className="input-icon"><Search aria-hidden /><input className="input" placeholder="Name, ID or email" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        </Field>
        <ClassPicker value={f} onChange={setF} allowAll />
        <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Discontinued' }, { value: 'all', label: 'All' }]} /></Field>
      </div>
      <Async q={q}>
        {(rows) => {
          const flagged = rows.filter((r) => r.flagged).length;
          const due = rows.reduce((a, r) => a + (r.feeDueNow || 0), 0);
          return (
            <div className="stack">
              <div className="grid stats">
                <Stat label="Students shown" value={rows.length} />
                <Stat label="Below 50% (latest)" value={flagged} />
                <Stat label="Fees due now" value={money(due)} />
                <Stat label="Active" value={rows.filter((r) => r.status === 'active').length} />
              </div>
              <Card pad={false}>
                {rows.length === 0 ? <Empty icon={Users} title="No students match" action={<Link className="btn primary sm" to="/students/new"><UserPlus />Enroll student</Link>} /> : (
                  <div className="table-wrap">
                    <table className="table cards">
                      <thead><tr><th>Student</th><th>Class</th><th>Subjects</th><th>Joined</th><th className="num">Latest score</th><th className="num">Fees due</th><th>Status</th></tr></thead>
                      <tbody>
                        {rows.map((s) => {
                          const worst = s.latestScores.reduce((m, x) => (m === null || x.pct < m.pct ? x : m), null);
                          return (
                            <tr key={s.id} className={cx('click', s.flagged && 'row-low')} onClick={() => nav(`/students/${s.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && nav(`/students/${s.id}`)}>
                              <td className="primary" data-label="Student">
                                <div className="row"><Avatar name={s.name} size="sm" /><div className="grow"><div className={cx('bold', s.flagged && 'name-low')}>{s.name}</div><div className="xs faint">{s.code}{s.flagged ? ' · Below 50%' : ''}</div></div></div>
                              </td>
                              <td data-label="Class" className="nowrap">{classLabel(s.grade, s.board)}</td>
                              <td data-label="Subjects"><span className="small">{s.subjects.map((x) => x.name).join(', ') || '—'}</span></td>
                              <td data-label="Joined" className="nowrap">{fmtDate(s.joiningDate)}</td>
                              <td data-label="Latest score" className="num">{worst ? <span className={cx('score', worst.below && 'low')}>{pct(worst.pct)}</span> : <span className="faint">—</span>}</td>
                              <td data-label="Fees due" className="num">{s.feeDueNow ? <b>{money(s.feeDueNow)}</b> : <span className="faint">—</span>}</td>
                              <td data-label="Status">{s.status === 'active' ? <Badge tone="ok" dot>Active</Badge> : <Badge dot>Discontinued</Badge>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          );
        }}
      </Async>
    </>
  );
}
