import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Download, UserPlus, Trash2, CheckCheck } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useToast } from '../../lib/context.jsx';
import { put, post, del } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Avatar, PageHead, Stat, Modal, Confirm, Alert, cx } from '../../ui/kit.jsx';
import { fmtDate, classLabel, fmtMonth } from '../../lib/format.js';

export default function AssignmentDetail() {
  const { id } = useParams();
  const toast = useToast();
  const nav = useNavigate();
  const q = useApi(`/assignments/${id}`);
  const [vals, setVals] = useState({});
  const [busy, run] = useAction();
  const [addOpen, setAddOpen] = useState(false);
  const [toAdd, setToAdd] = useState([]);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => { if (q.data) setVals(Object.fromEntries(q.data.rows.map((r) => [r.studentId, r.completed]))); }, [q.data]);
  const dirty = useMemo(() => (q.data?.rows || []).filter((r) => vals[r.studentId] !== r.completed), [q.data, vals]);

  const save = () => run(async () => {
    try {
      await put(`/assignments/${id}/status`, { entries: dirty.map((r) => ({ studentId: r.studentId, completed: vals[r.studentId] })) });
      toast.success('Completion saved'); q.reload();
    } catch (e) { toast.error(e); }
  });

  return (
    <Async q={q} rows={6}>
      {(d) => {
        const a = d.assignment;
        const done = d.rows.filter((r) => vals[r.studentId]).length;
        return (
          <>
            <PageHead back={<Link to="/assignments" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Assignments</Link>}
              title={a.title} subtitle={`${classLabel(a.grade, a.board)} · ${a.subject} · ${fmtMonth(a.month)}`}
              actions={(
                <>
                  {a.fileId && <a className="btn" href={`/api/files/${a.fileId}`} rel="noopener"><Download />{a.filename}</a>}
                  {d.editable && d.notAssigned.length > 0 && <Button icon={UserPlus} onClick={() => { setToAdd([]); setAddOpen(true); }}>Assign to new students</Button>}
                  {d.editable && done === 0 && d.rows.every((r) => !r.completed) && <Button variant="danger-soft" icon={Trash2} onClick={() => setConfirmDel(true)} aria-label="Delete assignment" />}
                </>
              )} />
            <div className="grid stats" style={{ marginBottom: 16 }}>
              <Stat label="Posted" value={fmtDate(a.postedDate)} />
              <Stat label="Due" value={a.dueDate ? fmtDate(a.dueDate) : '—'} />
              <Stat label="Completed" value={`${done}/${d.rows.length}`} />
              <Stat label="Not completed" value={d.rows.length - done} />
            </div>
            {a.description && <Card title="Instructions" className="" ><p className="pre-wrap muted">{a.description}</p></Card>}
            <div style={{ height: 16 }} />
            <Card pad={false} title="Students" actions={d.editable && d.rows.length > 0 && <Button size="sm" icon={CheckCheck} onClick={() => setVals(Object.fromEntries(d.rows.map((r) => [r.studentId, true])))}>All completed</Button>}>
              <div className="list" style={{ marginTop: 10 }}>
                {d.rows.length === 0 ? <Empty title="No students assigned">Nobody was enrolled on the posted date.</Empty> : d.rows.map((r) => (
                  <div key={r.studentId} className="mark-row">
                    <Avatar name={r.name} size="sm" />
                    <div className="grow"><div className="bold truncate">{r.name}</div><div className="xs faint">{r.studentCode}</div></div>
                    {d.editable ? (
                      <div className="mark-toggle" role="radiogroup" aria-label={`Completion for ${r.name}`}>
                        <button type="button" role="radio" aria-checked={vals[r.studentId] === true} className={cx('p', vals[r.studentId] && 'on')} onClick={() => setVals({ ...vals, [r.studentId]: true })}>Done</button>
                        <button type="button" role="radio" aria-checked={vals[r.studentId] === false} className={cx('a', vals[r.studentId] === false && 'on')} onClick={() => setVals({ ...vals, [r.studentId]: false })}>Not done</button>
                      </div>
                    ) : r.completed ? <Badge tone="ok">Completed</Badge> : <Badge tone="danger">Not completed</Badge>}
                  </div>
                ))}
              </div>
            </Card>
            {d.editable && d.rows.length > 0 && (
              <div className="sticky-bar">
                <span className="small muted">{dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'All changes saved'}</span>
                <Button variant="primary" icon={Save} loading={busy} disabled={!dirty.length} onClick={save}>Save</Button>
              </div>
            )}
            <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Assign to students who joined later" footer={<>
              <Button onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={!toAdd.length} onClick={async () => {
                try { await post(`/assignments/${id}/assign`, { studentIds: toAdd }); toast.success('Students added'); setAddOpen(false); q.reload(); } catch (e) { toast.error(e); }
              }}>Assign</Button>
            </>}>
              <div className="stack sm">
                <Alert tone="info">These students are enrolled now but were not when the assignment was posted, so they aren’t marked overdue automatically.</Alert>
                {d.notAssigned.map((s) => (
                  <label key={s.id} className="check" style={{ padding: '6px 0' }}>
                    <input type="checkbox" checked={toAdd.includes(s.id)} onChange={(e) => setToAdd(e.target.checked ? [...toAdd, s.id] : toAdd.filter((x) => x !== s.id))} />
                    {s.name} <span className="xs faint">joined {fmtDate(s.joiningDate)}</span>
                  </label>
                ))}
              </div>
            </Modal>
            <Confirm open={confirmDel} title="Delete assignment?" danger confirmLabel="Delete" onClose={() => setConfirmDel(false)}
              onConfirm={async () => { try { await del(`/assignments/${id}`); toast.success('Assignment deleted'); nav('/assignments'); } catch (e) { toast.error(e); } }}>
              This removes the assignment and its attachment for all students.
            </Confirm>
          </>
        );
      }}
    </Async>
  );
}
