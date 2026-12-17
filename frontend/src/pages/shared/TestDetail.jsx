import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { put, del } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Alert, Avatar, PageHead, Stat, Input, Select, Textarea, Field, ScoreChip, Confirm, cx } from '../../ui/kit.jsx';
import { fmtDate, classLabel, pct } from '../../lib/format.js';

const below = (m, max) => m !== '' && m !== null && Number(m) * 2 < Number(max);

function suggest(bands, marks, max) {
  if (marks === '' || marks === null || !(max > 0)) return '';
  const p = (Number(marks) / max) * 100;
  return bands.find((b) => p >= b.min)?.label || '';
}

function ResultRow({ r, max, bands, value, onChange, editable }) {
  const [open, setOpen] = useState(false);
  const v = value;
  const graded = v.status === 'graded';
  const low = graded && below(v.marks, max);
  const overMax = graded && v.marks !== '' && Number(v.marks) > max;
  if (!editable) {
    return (
      <div className="list-item" style={{ alignItems: 'flex-start' }}>
        <Avatar name={r.name} size="sm" />
        <div className="grow">
          <div className={cx('bold', r.below && 'name-low')}>{r.name}</div>
          {r.status === 'graded' && (r.mistakes || r.practiceTopics) && (
            <div className="xs muted" style={{ marginTop: 4 }}>
              {r.mistakes && <div><b>Mistakes:</b> {r.mistakes}</div>}
              {r.practiceTopics && <div><b>Practise:</b> {r.practiceTopics}</div>}
            </div>
          )}
        </div>
        <div className="stack sm" style={{ alignItems: 'flex-end' }}>
          {r.status === 'graded' ? <ScoreChip marks={r.marks} max={max} below={r.below} /> : r.status === 'absent' ? <Badge>Absent</Badge> : <Badge tone="warn">Not entered</Badge>}
          {r.gradeLabel && <Badge tone="brand">Grade {r.gradeLabel}</Badge>}
        </div>
      </div>
    );
  }
  return (
    <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
      <div className="row wrap" style={{ gap: 10 }}>
        <Avatar name={r.name} size="sm" />
        <div className="grow" style={{ minWidth: 140 }}>
          <div className={cx('bold truncate', low && 'name-low')}>{r.name}</div>
          <div className="xs faint">{r.studentCode}{low ? ' · Below 50%' : ''}</div>
        </div>
        <Select className="sm" style={{ width: 130 }} value={v.status} onChange={(e) => onChange({ ...v, status: e.target.value })} aria-label={`Status for ${r.name}`}
          options={[{ value: '', label: 'Not entered' }, { value: 'graded', label: 'Graded' }, { value: 'absent', label: 'Absent' }]} />
        {graded && (
          <div className="row" style={{ gap: 6 }}>
            <Input className={cx('sm', 'tnum')} style={{ width: 84, borderColor: overMax ? 'var(--danger)' : undefined }} type="number" inputMode="decimal" min="0" max={max} step="0.5"
              value={v.marks} aria-label={`Marks for ${r.name}`}
              onChange={(e) => { const marks = e.target.value; onChange({ ...v, marks, gradeLabel: v.gradeTouched ? v.gradeLabel : suggest(bands, marks, max) }); }} />
            <span className="small faint nowrap">/ {max}</span>
            <span className={cx('small bold tnum', low && 'score low')} style={{ width: 52, textAlign: 'right' }}>{v.marks === '' ? '' : pct((Number(v.marks) / max) * 100)}</span>
          </div>
        )}
        {graded && <Button size="sm" variant="ghost" icon={open ? ChevronUp : ChevronDown} onClick={() => setOpen(!open)} aria-expanded={open}>Feedback</Button>}
      </div>
      {graded && open && (
        <div className="form-grid three" style={{ paddingLeft: 0 }}>
          <Field label="Grade" hint="Suggested from marks; you can change it.">
            <Select className="sm" value={v.gradeLabel} onChange={(e) => onChange({ ...v, gradeLabel: e.target.value, gradeTouched: true })} placeholder="—" options={bands.map((b) => b.label)} />
          </Field>
          <Field label="Mistakes made"><Textarea rows={2} value={v.mistakes} maxLength={1000} onChange={(e) => onChange({ ...v, mistakes: e.target.value })} style={{ minHeight: 64 }} /></Field>
          <Field label="Topics to practise"><Textarea rows={2} value={v.practiceTopics} maxLength={1000} onChange={(e) => onChange({ ...v, practiceTopics: e.target.value })} style={{ minHeight: 64 }} /></Field>
        </div>
      )}
    </div>
  );
}

export default function TestDetail() {
  const { id } = useParams();
  const { meta } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const q = useApi(`/tests/${id}`);
  const [vals, setVals] = useState({});
  const [busy, run] = useAction();
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    if (q.data) {
      setVals(Object.fromEntries(q.data.rows.map((r) => [r.studentId, {
        status: r.status || '', marks: r.marks === null || r.marks === undefined ? '' : String(r.marks),
        mistakes: r.mistakes || '', practiceTopics: r.practiceTopics || '', gradeLabel: r.gradeLabel || '', gradeTouched: Boolean(r.gradeLabel),
      }])));
    }
  }, [q.data]);

  const dirty = useMemo(() => {
    if (!q.data) return [];
    return q.data.rows.filter((r) => {
      const v = vals[r.studentId];
      if (!v) return false;
      return v.status !== (r.status || '') || (v.status === 'graded' && (Number(v.marks) !== Number(r.marks) || v.mistakes !== (r.mistakes || '') || v.practiceTopics !== (r.practiceTopics || '') || v.gradeLabel !== (r.gradeLabel || '')));
    });
  }, [q.data, vals]);

  const save = () => run(async () => {
    const t = q.data.test;
    const entries = [];
    for (const r of dirty) {
      const v = vals[r.studentId];
      if (v.status === 'graded') {
        if (v.marks === '' || Number(v.marks) < 0 || Number(v.marks) > t.maxMarks) { toast.error(`Check the marks for ${r.name} (0–${t.maxMarks}).`); return; }
        entries.push({ studentId: r.studentId, status: 'graded', marks: Number(v.marks), mistakes: v.mistakes, practiceTopics: v.practiceTopics, gradeLabel: v.gradeLabel });
      } else if (v.status === 'absent') entries.push({ studentId: r.studentId, status: 'absent' });
      else entries.push({ studentId: r.studentId, status: 'clear' });
    }
    try { await put(`/tests/${id}/results`, { entries }); toast.success('Results saved'); q.reload(); } catch (e) { toast.error(e); }
  });

  return (
    <Async q={q} rows={8}>
      {(d) => {
        const t = d.test;
        const graded = d.rows.filter((r) => r.status === 'graded');
        const avg = graded.length ? graded.reduce((a, r) => a + r.pct, 0) / graded.length : null;
        const lows = graded.filter((r) => r.below).length;
        const canDelete = d.editable && d.rows.every((r) => !r.status);
        return (
          <>
            <PageHead back={<Link to="/tests" className="small row" style={{ gap: 4, marginBottom: 6 }}><ArrowLeft size={15} />Tests</Link>}
              title={t.title} subtitle={`${classLabel(t.grade, t.board)} · ${t.subject} · ${fmtDate(t.date)} · out of ${t.maxMarks}`}
              actions={canDelete && <Button variant="danger-soft" size="sm" icon={Trash2} onClick={() => setConfirmDel(true)}>Delete test</Button>} />
            <div className="grid stats" style={{ marginBottom: 16 }}>
              <Stat label="Students" value={d.rows.length} />
              <Stat label="Graded" value={graded.length} />
              <Stat label="Class average" value={pct(avg)} />
              <Stat label="Below 50%" value={lows} />
            </div>
            {!d.editable && t.date > meta.today && <div style={{ marginBottom: 14 }}><Alert>Results can be entered from the test date.</Alert></div>}
            <Card pad={false} title="Results" subtitle={d.editable ? 'Absent or not-entered results are never counted as zero.' : undefined}>
              <div className="list" style={{ marginTop: 10 }}>
                {d.rows.length === 0 ? <Empty title="No students">No students were enrolled in this class-subject on the test date.</Empty>
                  : d.rows.map((r) => vals[r.studentId] && (
                    <ResultRow key={r.studentId} r={r} max={t.maxMarks} bands={meta.gradeBands} editable={d.editable}
                      value={vals[r.studentId]} onChange={(v) => setVals({ ...vals, [r.studentId]: v })} />
                  ))}
              </div>
            </Card>
            {d.editable && d.rows.length > 0 && (
              <div className="sticky-bar">
                <span className="small muted">{dirty.length ? `${dirty.length} unsaved change${dirty.length === 1 ? '' : 's'}` : 'All changes saved'}</span>
                <Button variant="primary" icon={Save} loading={busy} disabled={!dirty.length} onClick={save}>Save results</Button>
              </div>
            )}
            <Confirm open={confirmDel} title="Delete this test?" danger confirmLabel="Delete" onClose={() => setConfirmDel(false)}
              onConfirm={async () => { try { await del(`/tests/${id}`); toast.success('Test deleted'); nav('/tests'); } catch (e) { toast.error(e); } }}>
              The test has no results yet, so nothing else is affected.
            </Confirm>
          </>
        );
      }}
    </Async>
  );
}
