import React, { useState } from 'react';
import { Plus, Pencil, Check, X } from 'lucide-react';
import { useAuth, useToast } from '../../lib/context.jsx';
import { useAction } from '../../lib/hooks.js';
import { post, patch } from '../../lib/api.js';
import { Card, Button, Input, PageHead, Badge, Alert } from '../../ui/kit.jsx';

export default function Settings() {
  const { meta, refreshMeta } = useAuth();
  const toast = useToast();
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null);
  const [busy, run] = useAction();
  const add = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    run(async () => { try { await post('/subjects', { name }); setName(''); await refreshMeta(); toast.success('Subject added'); } catch (ex) { toast.error(ex); } });
  };
  const update = (id, body) => run(async () => { try { await patch(`/subjects/${id}`, body); setEdit(null); await refreshMeta(); toast.success('Subject updated'); } catch (ex) { toast.error(ex); } });
  return (
    <>
      <PageHead title="Subjects" subtitle="Classes are fixed at 9–12 with State Board and CBSE boards. Manage the subjects offered here." />
      <div className="grid main-side">
        <Card title="Subjects" pad={false}>
          <div className="list">
            {meta.subjects.map((s) => (
              <div key={s.id} className="list-item">
                {edit?.id === s.id ? (
                  <>
                    <Input className="sm grow" value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Subject name" />
                    <Button size="sm" variant="primary" icon={Check} loading={busy} onClick={() => update(s.id, { name: edit.name })} aria-label="Save" />
                    <Button size="sm" variant="ghost" icon={X} onClick={() => setEdit(null)} aria-label="Cancel" />
                  </>
                ) : (
                  <>
                    <div className="grow bold">{s.name}</div>
                    {s.active ? <Badge tone="ok">Offered</Badge> : <Badge>Retired</Badge>}
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEdit({ id: s.id, name: s.name })} aria-label={`Rename ${s.name}`} />
                    <Button size="sm" onClick={() => update(s.id, { active: !s.active })}>{s.active ? 'Retire' : 'Restore'}</Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </Card>
        <div className="stack">
          <Card title="Add subject">
            <form className="stack" onSubmit={add}>
              <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Accountancy" aria-label="New subject name" />
              <Button type="submit" variant="primary" icon={Plus} loading={busy}>Add subject</Button>
            </form>
          </Card>
          <Alert tone="info">Retiring a subject hides it from new enrollments and mappings. Existing records stay intact.</Alert>
        </div>
      </div>
    </>
  );
}
