import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api, qs } from '../../lib/api.js';
import { Card, Empty, PageHead, Button, Field, Select, Badge, Skeleton, ErrorState } from '../../ui/kit.jsx';
import { fmtDateTime } from '../../lib/format.js';

const ENTITIES = ['student', 'staff', 'class_session', 'test', 'assignment', 'fee_month', 'staff_payment', 'staff_attendance', 'notice', 'work_log', 'user', 'subject', 'file'];
const label = (a) => a.replace(/[._]/g, ' ');

export default function Audit() {
  const [entity, setEntity] = useState('');
  const [rows, setRows] = useState([]);
  const [state, setState] = useState({ loading: true, error: null, more: true });

  const load = async (before, reset) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api(`/audit${qs({ entity, before, limit: 50 })}`);
      setRows((r) => (reset ? data : [...r, ...data]));
      setState({ loading: false, error: null, more: data.length === 50 });
    } catch (error) { setState({ loading: false, error, more: false }); }
  };
  useEffect(() => { setRows([]); load(undefined, true); }, [entity]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHead title="Audit trail" subtitle="Every change, deactivation, fee update and password event, newest first." />
      <div className="filters"><Field label="Record type"><Select value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="All" options={ENTITIES.map((e) => ({ value: e, label: label(e) }))} /></Field></div>
      <Card pad={false}>
        {state.error ? <ErrorState error={state.error} onRetry={() => load(undefined, true)} /> : rows.length === 0 && !state.loading ? <Empty icon={ShieldCheck} title="No activity yet" /> : (
          <div className="list">
            {rows.map((r) => (
              <div key={r.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="stat-icon"><ShieldCheck /></div>
                <div className="grow">
                  <div className="row wrap" style={{ gap: 6 }}><b style={{ textTransform: 'capitalize' }}>{label(r.action)}</b><Badge>{label(r.entity)}{r.entityId ? ` #${r.entityId}` : ''}</Badge></div>
                  <div className="xs faint">{r.actorName || 'System'} · {fmtDateTime(r.createdAt)}{r.ip ? ` · ${r.ip}` : ''}</div>
                  {r.details && <details style={{ marginTop: 4 }}><summary className="xs" style={{ cursor: 'pointer', color: 'var(--text-2)' }}>Details</summary><pre className="xs" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'var(--bg-sunken)', padding: 10, borderRadius: 8, margin: '6px 0 0' }}>{JSON.stringify(r.details, null, 2)}</pre></details>}
                </div>
              </div>
            ))}
            {state.loading && <div style={{ padding: 18 }}><Skeleton rows={3} /></div>}
          </div>
        )}
      </Card>
      {state.more && !state.loading && rows.length > 0 && <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}><Button onClick={() => load(rows[rows.length - 1].id)}>Load more</Button></div>}
    </>
  );
}
