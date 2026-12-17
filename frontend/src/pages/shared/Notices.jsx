import React, { useState } from 'react';
import { Plus, Megaphone, Trash2 } from 'lucide-react';
import { useApi, useAction, useCombos } from '../../lib/hooks.js';
import { useAuth, useToast } from '../../lib/context.jsx';
import { post, del, qs } from '../../lib/api.js';
import { Async, Card, Button, Badge, Empty, Modal, Field, Input, Textarea, Select, ClassPicker, PageHead, Alert, Avatar, Confirm } from '../../ui/kit.jsx';
import { fmtDate, classLabel } from '../../lib/format.js';

const AUD_LABEL = { all: 'Everyone', staff: 'Staff', students: 'All students' };

function audienceText(n) {
  if (n.audience !== 'class') return AUD_LABEL[n.audience];
  return `${classLabel(n.grade, n.board)}${n.subject ? ` · ${n.subject}` : ''}`;
}

function NewNotice({ open, onClose, onDone }) {
  const { user, today } = useAuth();
  const toast = useToast();
  const isDirector = user.role === 'director';
  const combos = useCombos(user.role);
  const [f, setF] = useState({ title: '', message: '', audience: isDirector ? 'all' : 'class', grade: '', board: '', subjectId: '', publishDate: today, expiryDate: '' });
  const [err, setErr] = useState('');
  const [busy, run] = useAction();
  const options = isDirector
    ? [{ value: 'all', label: 'Everyone' }, { value: 'students', label: 'All students' }, { value: 'staff', label: 'Staff only' }, { value: 'class', label: 'A specific class' }]
    : [{ value: 'class', label: 'My class' }, { value: 'staff', label: 'Staff only' }];
  const submit = () => run(async () => {
    setErr('');
    if (!f.title.trim() || !f.message.trim()) return setErr('Enter a title and a message.');
    if (f.audience === 'class' && (!f.grade || !f.board)) return setErr('Choose the class and board.');
    try {
      await post('/notices', {
        title: f.title, message: f.message, audience: f.audience, publishDate: f.publishDate, expiryDate: f.expiryDate || null,
        ...(f.audience === 'class' ? { grade: Number(f.grade), board: f.board, subjectId: f.subjectId ? Number(f.subjectId) : null } : {}),
      });
      toast.success('Notice posted');
      onDone();
    } catch (e) { setErr(e.message); }
  });
  return (
    <Modal open={open} onClose={onClose} title="Post a notice" wide footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Post notice</Button></>}>
      <div className="stack">
        {err && <Alert tone="danger">{err}</Alert>}
        <Field label="Title" required><Input value={f.title} maxLength={150} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Message" required><Textarea rows={5} value={f.message} maxLength={5000} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
        <Field label="Audience" required><Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} options={options} /></Field>
        {f.audience === 'class' && (
          <div className="form-grid three">
            <ClassPicker value={f} onChange={(v) => setF({ ...f, ...v })} combos={combos} allowAll={false} />
          </div>
        )}
        {f.audience === 'class' && <p className="xs faint">Leave the subject empty to address everyone in the class{isDirector ? '' : ' you teach'}.</p>}
        <div className="form-grid">
          <Field label="Publish on"><Input type="date" value={f.publishDate} onChange={(e) => setF({ ...f, publishDate: e.target.value })} /></Field>
          <Field label="Expires on" hint="Optional. Hidden from readers after this date."><Input type="date" min={f.publishDate} value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function Notices() {
  const { user } = useAuth();
  const toast = useToast();
  const canPost = user.role !== 'student';
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const q = useApi(`/notices${qs({ includeExpired: user.role === 'director' && showAll ? '1' : undefined })}`);
  return (
    <>
      <PageHead title="Notice board" subtitle={canPost ? 'Announcements for the centre, staff or specific classes.' : 'Announcements from the centre and your teachers.'}
        actions={(
          <>
            {user.role === 'director' && <label className="check small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />Show expired</label>}
            {canPost && <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>Post notice</Button>}
          </>
        )} />
      <Async q={q}>
        {(rows) => (rows.length === 0
          ? <Card><Empty icon={Megaphone} title="No notices">Nothing has been posted yet.</Empty></Card>
          : (
            <div className="grid cols-2">
              {rows.map((n) => (
                <Card key={n.id}>
                  <div className="stack sm">
                    <div className="row between top">
                      <h3 className="grow">{n.title}</h3>
                      {n.canDelete && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Delete notice" onClick={() => setToDelete(n)} />}
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <Badge tone="brand">{audienceText(n)}</Badge>
                      {n.status !== 'live' && <Badge tone={n.status === 'expired' ? undefined : 'info'}>{n.status === 'expired' ? 'Expired' : 'Scheduled'}</Badge>}
                    </div>
                    <p className="pre-wrap" style={{ fontSize: '0.93rem' }}>{n.message}</p>
                    <div className="row" style={{ marginTop: 6 }}>
                      <Avatar name={n.authorName} size="sm" />
                      <div className="xs faint">{n.authorName} · {fmtDate(n.publishDate)}{n.expiryDate ? ` · until ${fmtDate(n.expiryDate)}` : ''}</div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ))}
      </Async>
      {canPost && open && <NewNotice open={open} onClose={() => setOpen(false)} onDone={() => { setOpen(false); q.reload(); }} />}
      <Confirm open={Boolean(toDelete)} title="Delete notice?" danger confirmLabel="Delete" onClose={() => setToDelete(null)}
        onConfirm={async () => { try { await del(`/notices/${toDelete.id}`); toast.success('Notice deleted'); setToDelete(null); q.reload(); } catch (e) { toast.error(e); } }}>
        “{toDelete?.title}” will be removed for everyone.
      </Confirm>
    </>
  );
}
