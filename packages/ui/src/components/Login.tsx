import { useState } from 'react';
import type { Db } from '@smartscan/api';

export function Login({ db }: { db: Db }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(mode: 'in' | 'up') {
    setBusy(true);
    setMessage(null);
    const { error } =
      mode === 'in'
        ? await db.auth.signInWithPassword({ email, password })
        : await db.auth.signUp({ email, password });
    setBusy(false);
    if (error) setMessage(error.message);
    else if (mode === 'up') setMessage('Konto angelegt. Bitte ggf. die E-Mail bestätigen und anmelden.');
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={(e) => { e.preventDefault(); void submit('in'); }}>
        <h1>SmartScan DMS</h1>
        <input type="email" placeholder="E-Mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button className="primary" disabled={busy}>Anmelden</button>
        <button type="button" disabled={busy} onClick={() => void submit('up')}>Konto anlegen</button>
        {message && <div className="meta">{message}</div>}
      </form>
    </div>
  );
}
