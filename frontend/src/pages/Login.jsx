import React, { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, CalendarCheck2, LineChart, ShieldCheck, Wallet } from 'lucide-react';
import { useAuth } from '../lib/context.jsx';
import { Button, Field, Alert } from '../ui/kit.jsx';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    try {
      await login(email.trim(), password, remember);
    } catch (err) {
      setError(err.message);
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-art" aria-hidden>
        <span className="orb" style={{ width: 380, height: 380, right: -120, top: -120 }} />
        <span className="orb" style={{ width: 260, height: 260, left: -80, bottom: -60 }} />
        <div className="row" style={{ position: 'relative' }}>
          <div className="brand-mark" style={{ background: 'rgba(255,255,255,.18)', boxShadow: 'none' }}>RT</div>
          <div><div className="brand-name" style={{ color: '#fff' }}>Ram Tuition Centre</div><div className="xs" style={{ color: 'rgba(255,255,255,.7)' }}>Learning management</div></div>
        </div>
        <div style={{ position: 'relative' }}>
          <h2>Every class, mark and milestone in one place.</h2>
          <p>Schedules, attendance, test reports, assignments and fees for directors, teachers and students.</p>
          <div className="auth-feature"><span><CalendarCheck2 /></span>Daily classes & attendance</div>
          <div className="auth-feature"><span><LineChart /></span>Monthly progress reports</div>
          <div className="auth-feature"><span><Wallet /></span>Fee and staff pay tracking</div>
        </div>
        <div className="row xs" style={{ position: 'relative', color: 'rgba(255,255,255,.75)' }}><ShieldCheck size={15} />Encrypted sessions · role-based access</div>
      </div>

      <div className="auth-panel">
        <form className="auth-card stack" onSubmit={submit} noValidate>
          <div className="row mobile-only" style={{ marginBottom: 6 }}>
            <div className="brand-mark">RT</div>
            <div><div className="brand-name">Ram Tuition Centre</div><div className="brand-sub">Learning management</div></div>
          </div>
          <div>
            <h1>Sign in</h1>
            <p className="muted" style={{ marginTop: 6 }}>Use the email and password given to you by the centre.</p>
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Email">
            <div className="input-icon">
              <Mail aria-hidden />
              <input className="input" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
            </div>
          </Field>
          <Field label="Password">
            <div className="input-icon" style={{ position: 'relative' }}>
              <Lock aria-hidden />
              <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} />
              <button type="button" className="btn ghost icon sm" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: 5, top: 5 }}>
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </Field>
          <div className="row between wrap">
            <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Keep me signed in</label>
            <span className="xs faint">Forgot password? Ask the director to reset it.</span>
          </div>
          <Button type="submit" variant="primary" size="lg" block loading={busy}>Sign in</Button>
          <p className="xs faint" style={{ textAlign: 'center' }}>Only use "Keep me signed in" on your own device.</p>
        </form>
      </div>
    </div>
  );
}
