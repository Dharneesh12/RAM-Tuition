import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Inbox, AlertTriangle, CheckCircle2, Info, AlertCircle, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { initials, avatarColor, pct, fmtMonth, addMonths, classLabel, daysInMonth } from '../lib/format.js';
import { useAuth } from '../lib/context.jsx';

export const cx = (...a) => a.filter(Boolean).join(' ');

export function Button({ variant, size, icon: Icon, loading, children, className, block, ...rest }) {
  return (
    <button type="button" className={cx('btn', variant, size, block && 'block', !children && 'icon', className)} disabled={loading || rest.disabled} {...rest}>
      {loading ? <span className="spinner" /> : Icon ? <Icon aria-hidden /> : null}
      {children}
    </button>
  );
}

export function PageHead({ title, subtitle, actions, back }) {
  return (
    <div className="page-head">
      <div className="grow">
        {back}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className, pad, flush, footer, subtitle }) {
  return (
    <section className={cx('card', flush && 'flush', className)}>
      {(title || actions) && (
        <div className="card-head">
          <div className="grow">
            {title && <h2>{title}</h2>}
            {subtitle && <div className="small muted" style={{ marginTop: 2 }}>{subtitle}</div>}
          </div>
          {actions && <div className="row wrap">{actions}</div>}
        </div>
      )}
      <div className={pad === false ? '' : 'card-body'}>{children}</div>
      {footer && <div className="card-foot">{footer}</div>}
    </section>
  );
}

export function Stat({ label, value, sub, icon: Icon, tone }) {
  return (
    <div className="card stat">
      <div className="row between">
        <span className="stat-label">{label}</span>
        {Icon && <span className={cx('stat-icon', tone)}><Icon /></span>}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Badge({ tone, children, icon: Icon, dot }) {
  return <span className={cx('badge', tone)}>{dot && <span className="dot" />}{Icon && <Icon aria-hidden />}{children}</span>;
}

export function Avatar({ name, size }) {
  return <span className={cx('avatar', size)} style={{ background: avatarColor(name) }} aria-hidden>{initials(name)}</span>;
}

export function Empty({ icon: Icon = Inbox, title, children, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon /></div>
      {title && <h3>{title}</h3>}
      {children && <p className="small">{children}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function Skeleton({ rows = 3, height = 18 }) {
  return (
    <div className="stack sm" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height, width: `${90 - (i % 3) * 15}%` }} />)}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <Empty icon={AlertTriangle} title={error?.status === 403 ? 'Access restricted' : 'Could not load this'} action={onRetry && <Button size="sm" icon={RefreshCw} onClick={onRetry}>Try again</Button>}>
      {error?.message}
    </Empty>
  );
}

// Renders loading / error / content for a useApi result.
export function Async({ q, children, rows = 4 }) {
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  if (q.loading && !q.data) return <div style={{ padding: 4 }}><Skeleton rows={rows} /></div>;
  if (!q.data) return null;
  return children(q.data);
}

export function Alert({ tone = 'info', children, title }) {
  const Icon = { info: Info, warn: AlertTriangle, danger: AlertCircle, ok: CheckCircle2 }[tone];
  return (
    <div className={cx('alert', tone)} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon aria-hidden />
      <div className="alert-text">{title && <div className="bold">{title}</div>}{children}</div>
    </div>
  );
}

// ---------- Modal (bottom sheet on phones) ----------
export function Modal({ open, onClose, title, children, footer, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector('input, select, textarea, button:not(.modal-x)')?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={cx('modal', wide && 'wide')} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" size="sm" icon={X} className="modal-x" onClick={onClose} aria-label="Close" />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ open, title, children, confirmLabel = 'Confirm', danger, busy, onConfirm, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
    </>}>
      <div className="muted">{children}</div>
    </Modal>
  );
}

// ---------- Form fields ----------
export function Field({ label, hint, error, required, children, className }) {
  const id = useId();
  const child = React.isValidElement(children) ? React.cloneElement(children, { id: children.props.id || id, 'aria-invalid': error ? true : undefined }) : children;
  return (
    <div className={cx('field', className)}>
      {label && <label htmlFor={id} className={required ? 'req' : undefined}>{label}</label>}
      {child}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}
export const Input = React.forwardRef((p, ref) => <input ref={ref} {...p} className={cx('input', p.className)} />);
export const Textarea = (p) => <textarea {...p} className={cx('textarea', p.className)} />;
export function Select({ options, placeholder, className, ...p }) {
  return (
    <select {...p} className={cx('select', className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (typeof o === 'object'
        ? <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>
        : <option key={o} value={o}>{o}</option>))}
    </select>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Tabs({ value, onChange, tabs }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={value === t.value} className={value === t.value ? 'on' : ''} onClick={() => onChange(t.value)}>{t.label}</button>
      ))}
    </div>
  );
}

// ---------- Domain widgets ----------
export function ScoreChip({ marks, max, pctValue, below }) {
  const p = pctValue ?? (max ? (marks / max) * 100 : null);
  return (
    <span className="row" style={{ gap: 6, display: 'inline-flex' }}>
      <span className={cx('score', below && 'low')}>{marks !== undefined && max !== undefined ? `${Number(marks)}/${Number(max)}` : pct(p)}</span>
      {marks !== undefined && max !== undefined && <span className={cx('xs', below ? 'score low' : 'faint')}>{pct(p)}</span>}
      {below && <Badge tone="danger">Below 50%</Badge>}
    </span>
  );
}

export function Ring({ value, size = 92, stroke = 9, label, tone }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
  const color = tone || (value === null || value === undefined ? 'var(--border-strong)' : v >= 75 ? 'var(--ok)' : v >= 50 ? 'var(--warn)' : 'var(--danger)');
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-sunken)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c - (v / 100) * c} style={{ transition: 'stroke-dashoffset .6s ease' }} />
      </svg>
      <div className="ring-label"><b>{value === null || value === undefined ? 'N/A' : `${Math.round(v)}%`}</b>{label && <span>{label}</span>}</div>
    </div>
  );
}

export function Progress({ value, tone }) {
  return <div className={cx('progress', tone)} role="progressbar" aria-valuenow={Math.round(value || 0)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} /></div>;
}

export function MonthNav({ value, onChange, min, max, months }) {
  if (months) {
    return <Select className="sm" value={value} onChange={(e) => onChange(e.target.value)} options={months.map((m) => ({ value: m, label: fmtMonth(m) }))} style={{ width: 'auto', minWidth: 170 }} />;
  }
  const prevOk = !min || value > min;
  const nextOk = !max || value < max;
  return (
    <div className="row" style={{ gap: 4 }}>
      <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={!prevOk} onClick={() => onChange(addMonths(value, -1))} aria-label="Previous month" />
      <span className="bold nowrap" style={{ minWidth: 120, textAlign: 'center' }}>{fmtMonth(value)}</span>
      <Button size="sm" variant="ghost" icon={ChevronRight} disabled={!nextOk} onClick={() => onChange(addMonths(value, 1))} aria-label="Next month" />
    </div>
  );
}

// Grade / board / subject selector. `combos` restricts choices (staff mappings).
export function ClassPicker({ value, onChange, combos, required, allowAll, showSubject = true }) {
  const { meta } = useAuth();
  const grades = combos ? [...new Set(combos.map((c) => c.grade))].sort((a, b) => a - b) : meta.grades;
  const boards = combos ? [...new Set(combos.filter((c) => !value.grade || c.grade === Number(value.grade)).map((c) => c.board))] : meta.boards;
  const subjects = combos
    ? combos.filter((c) => (!value.grade || c.grade === Number(value.grade)) && (!value.board || c.board === value.board)).map((c) => ({ id: c.subjectId, name: c.subject }))
    : meta.subjects.filter((s) => s.active);
  const uniqSubjects = [...new Map(subjects.map((s) => [s.id, s])).values()];
  const set = (k, v) => {
    const next = { ...value, [k]: v };
    if (k === 'grade') { next.board = ''; next.subjectId = ''; }
    if (k === 'board') next.subjectId = '';
    if (combos && k !== 'subjectId') {
      const opts = combos.filter((c) => (!next.grade || c.grade === Number(next.grade)) && (!next.board || c.board === next.board));
      if (!next.board && new Set(opts.map((o) => o.board)).size === 1) next.board = opts[0].board;
      if (showSubject && next.board && new Set(opts.map((o) => o.subjectId)).size === 1) next.subjectId = String(opts[0].subjectId);
    }
    onChange(next);
  };
  const ph = allowAll ? 'All' : 'Select';
  return (
    <>
      <Field label="Class" required={required}><Select value={value.grade} onChange={(e) => set('grade', e.target.value)} placeholder={ph} options={grades.map((g) => ({ value: String(g), label: `Class ${g}` }))} /></Field>
      <Field label="Board" required={required}><Select value={value.board} onChange={(e) => set('board', e.target.value)} placeholder={ph} options={boards} /></Field>
      {showSubject && <Field label="Subject" required={required}><Select value={value.subjectId} onChange={(e) => set('subjectId', e.target.value)} placeholder={ph} options={uniqSubjects.map((s) => ({ value: String(s.id), label: s.name }))} /></Field>}
    </>
  );
}

export function ClassTag({ grade, board, subject }) {
  return <span className="badge brand">{classLabel(grade, board)}{subject ? ` · ${subject}` : ''}</span>;
}

// Month calendar coloured by day status.
export function AttendanceCalendar({ month, present = [], absent = [], pending = [] }) {
  const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const offset = (first + 6) % 7;
  const total = daysInMonth(month);
  const st = {};
  for (const d of present) st[d] = 'present';
  for (const d of absent) st[d] = 'absent';
  for (const d of pending) st[d] = 'pending';
  return (
    <div>
      <div className="month-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="h">{d}</div>)}
        {Array.from({ length: offset }, (_, i) => <div key={`b${i}`} className="c blank" />)}
        {Array.from({ length: total }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`;
          return <div key={d} className={cx('c', st[d])} title={st[d] ? `${d}: ${st[d]}` : d}>{i + 1}</div>;
        })}
      </div>
      <div className="legend" style={{ marginTop: 10 }}>
        <span><i style={{ background: 'var(--ok-soft)', border: '1px solid var(--ok)' }} />Present</span>
        <span><i style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)' }} />Absent</span>
        <span><i style={{ background: 'var(--warn-soft)', border: '1px solid var(--warn)' }} />Pending</span>
      </div>
    </div>
  );
}

export function Toasts({ toasts, dismiss }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.type === 'error' ? AlertCircle : t.type === 'success' ? CheckCircle2 : Info;
        return (
          <div key={t.id} className={cx('toast', t.type)} role={t.type === 'error' ? 'alert' : 'status'} onClick={() => dismiss(t.id)}>
            <Icon aria-hidden /><div className="grow">{t.message}</div>
          </div>
        );
      })}
    </div>
  );
}
