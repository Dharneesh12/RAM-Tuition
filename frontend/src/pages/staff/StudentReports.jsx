import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users } from 'lucide-react';
import { useApi, useCombos } from '../../lib/hooks.js';
import { useAuth } from '../../lib/context.jsx';
import { qs } from '../../lib/api.js';
import { Async, Card, Empty, Avatar, Field, MonthNav, PageHead, ClassPicker, Badge, cx } from '../../ui/kit.jsx';
import { pct, monthOf } from '../../lib/format.js';

// Class-subject report: one row per student, red when the latest score is below 50%.
export function ClassReportTable({ grade, board, subjectId, month, onOpen }) {
  const q = useApi(grade && board && subjectId ? `/reports/class${qs({ grade, board, subjectId, month })}` : null);
  if (!grade || !board || !subjectId) return <Empty icon={Users} title="Choose a class and subject" />;
  return (
    <Async q={q}>
      {(d) => (d.students.length === 0 ? <Empty icon={Users} title="No students enrolled" /> : (
        <div className="table-wrap">
          <table className="table cards">
            <thead><tr><th>Student</th><th className="num">Attendance</th><th className="num">Present / absent</th><th className="num">Latest test</th><th className="num">Assignments</th></tr></thead>
            <tbody>
              {d.students.map((s) => (
                <tr key={s.id} className={cx('click', s.flagged && 'row-low')} onClick={() => onOpen(s.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(s.id)}>
                  <td className="primary" data-label="Student">
                    <div className="row"><Avatar name={s.name} size="sm" /><div><div className={cx('bold', s.flagged && 'name-low')}>{s.name}</div><div className="xs faint">{s.studentCode}{s.flagged ? ' · Below 50%' : ''}</div></div></div>
                  </td>
                  <td data-label="Attendance" className="num"><b>{pct(s.attendance.percentage)}</b></td>
                  <td data-label="Present / absent" className="num">{s.attendance.present} / {s.attendance.absent}{s.attendance.pending ? <span className="xs faint"> · {s.attendance.pending} pending</span> : ''}</td>
                  <td data-label="Latest test" className="num">{s.latest ? <span className={cx('score', s.latest.below && 'low')}>{pct(s.latest.pct)}</span> : <span className="faint">—</span>}</td>
                  <td data-label="Assignments" className="num">{s.assignments.total ? <Badge tone={s.assignments.completed === s.assignments.total ? 'ok' : undefined}>{s.assignments.completed}/{s.assignments.total}</Badge> : <span className="faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </Async>
  );
}

export default function StudentReports() {
  const { user, today } = useAuth();
  const combos = useCombos(user.role);
  const nav = useNavigate();
  const [f, setF] = useState({ grade: '', board: '', subjectId: '' });
  const [month, setMonth] = useState(monthOf(today));
  useEffect(() => {
    if (combos?.length && !f.grade) setF({ grade: String(combos[0].grade), board: combos[0].board, subjectId: String(combos[0].subjectId) });
  }, [combos]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHead title="Student reports" subtitle="Attendance and test progress for the classes and subjects you teach." />
      <div className="filters">
        <ClassPicker value={f} onChange={setF} combos={combos || []} required />
        <Field label="Month"><MonthNav value={month} onChange={setMonth} max={monthOf(today)} /></Field>
      </div>
      <Card pad={false}>
        <ClassReportTable {...f} month={month} onOpen={(id) => nav(`/students/${id}`)} />
      </Card>
    </>
  );
}
