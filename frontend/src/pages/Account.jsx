import React, { useState } from 'react';
import { ShieldCheck, LogOut } from 'lucide-react';
import { useAuth, useToast } from '../lib/context.jsx';
import { post } from '../lib/api.js';
import { Button, Field, Input, Alert, Card, PageHead, Avatar } from '../ui/kit.jsx';
import { fmtDate } from '../lib/format.js';

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}

export function ChangePasswordForm({ onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const s = strength(f.next);
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (f.next.length < 8 || !/[A-Za-z]/.test(f.next) || !/\d/.test(f.next)) { setErr('Use at least 8 characters with letters and numbers.'); return; }
    if (f.next !== f.confirm) { setErr('The new passwords do not match.'); return; }
    setBusy(true);
    try {
      await post('/auth/change-password', { currentPassword: f.current, newPassword: f.next });
      toast.success('Password updated. Other devices were signed out.');
      setF({ current: '', next: '', confirm: '' });
      onDone?.();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {err && <Alert tone="danger">{err}</Alert>}
      <Field label="Current password" required><Input type="password" autoComplete="current-password" value={f.current} onChange={set('current')} /></Field>
      <Field label="New password" required hint="At least 8 characters, with letters and numbers.">
        <Input type="password" autoComplete="new-password" value={f.next} onChange={set('next')} />
      </Field>
      {f.next && (
        <div className="row" style={{ gap: 6 }} aria-label="Password strength">
          {[0, 1, 2, 3, 4].map((i) => <span key={i} style={{ flex: 1, height: 5, borderRadius: 4, background: i < s ? (s < 3 ? 'var(--warn)' : 'var(--ok)') : 'var(--bg-sunken)' }} />)}
          <span className="xs faint" style={{ width: 52, textAlign: 'right' }}>{s < 3 ? 'Weak' : s < 4 ? 'Good' : 'Strong'}</span>
        </div>
      )}
      <Field label="Confirm new password" required><Input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></Field>
      <Button type="submit" variant="primary" loading={busy}>Update password</Button>
    </form>
  );
}

export function ForcePasswordChange() {
  const { reload, logout, user } = useAuth();
  return (
    <div className="center-screen" style={{ padding: 16 }}>
      <div className="card card-pad" style={{ width: '100%', maxWidth: 440 }}>
        <div className="stack">
          <div className="row">
            <div className="stat-icon"><ShieldCheck /></div>
            <div><h1 style={{ fontSize: '1.2rem' }}>Set your password</h1><div className="small muted">{user.email}</div></div>
          </div>
          <Alert tone="info">You signed in with a temporary password. Choose a new password to continue.</Alert>
          <ChangePasswordForm onDone={reload} />
          <Button variant="ghost" icon={LogOut} onClick={logout}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}

export function AccountPage() {
  const { user, profile } = useAuth();
  return (
    <>
      <PageHead title="Account" subtitle="Your profile and sign-in security." />
      <div className="grid cols-2">
        <Card title="Profile">
          <div className="row" style={{ marginBottom: 16 }}>
            <Avatar name={user.name} size="lg" />
            <div><div className="bold" style={{ fontSize: '1.05rem' }}>{user.name}</div><div className="small muted">{user.email}</div></div>
          </div>
          <dl className="kv">
            <dt>Role</dt><dd style={{ textTransform: 'capitalize' }}>{user.role === 'staff' ? 'Teacher' : user.role}</dd>
            {profile?.code && <><dt>ID</dt><dd>{profile.code}</dd></>}
            {profile?.grade && <><dt>Class</dt><dd>Class {profile.grade} · {profile.board}</dd></>}
            {profile?.joiningDate && <><dt>Joined</dt><dd>{fmtDate(profile.joiningDate)}</dd></>}
          </dl>
          <p className="xs faint" style={{ marginTop: 16 }}>To change your name or email, contact the director.</p>
        </Card>
        <Card title="Change password" subtitle="Changing it signs you out on other devices.">
          <ChangePasswordForm />
        </Card>
      </div>
    </>
  );
}
