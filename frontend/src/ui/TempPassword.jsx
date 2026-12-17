import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Modal, Button, Alert } from './kit.jsx';

// Shows a one-time temporary password. It is never stored in readable form,
// so this is the only time it can be seen.
export default function TempPassword({ open, email, password, onClose, title = 'Account created' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(password); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<Button variant="primary" onClick={onClose}>I’ve shared it</Button>}>
      <div className="stack">
        <p className="muted">Share these sign-in details privately. The temporary password is shown only once; the user must set their own password at first sign-in.</p>
        <div><div className="label">Email</div><div className="bold">{email}</div></div>
        <div>
          <div className="label" style={{ marginBottom: 6 }}>Temporary password</div>
          <div className="secret">{password}</div>
        </div>
        <Button icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Copied' : 'Copy password'}</Button>
        <Alert tone="warn">If it is lost, use “Reset password” to issue a new one.</Alert>
      </div>
    </Modal>
  );
}
