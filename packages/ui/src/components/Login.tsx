import { useState, type ReactNode } from 'react';
import type { Db } from '@smartscan/api';
import { authMessage, linkError, MIN_PASSWORD, webUrl } from '../auth';

type Mode = 'in' | 'up' | 'forgot';
const TITLE: Record<Mode, string> = { in: 'Anmelden', up: 'Konto erstellen', forgot: 'Passwort zurücksetzen' };

function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="center">
      <div className="card login">
        <div className="logo">SmartScan</div>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

function PasswordField({ label, value, onChange, fresh }: { label: string; value: string; onChange: (v: string) => void; fresh: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <label className="field">
      <span>{label}</span>
      <span className="password">
        <input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} required
          minLength={fresh ? MIN_PASSWORD : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} />
        <button type="button" onClick={() => setShow(!show)}>{show ? 'Verbergen' : 'Anzeigen'}</button>
      </span>
    </label>
  );
}

export function Login({ db }: { db: Db }) {
  const [mode, setMode] = useState<Mode>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(linkError ? 'Dieser Link ist abgelaufen oder wurde schon benutzt. Fordere einen neuen an.' : null);
  const [done, setDone] = useState<string | null>(null);

  const go = (m: Mode) => { setMode(m); setError(null); setDone(null); };

  async function submit() {
    setBusy(true);
    setError(null);
    const address = email.trim();
    const redirect = webUrl();
    try {
      if (mode === 'in') {
        const res = await db.auth.signInWithPassword({ email: address, password });
        if (res.error) setError(authMessage(res.error));
      } else if (mode === 'up') {
        const res = await db.auth.signUp({ email: address, password, options: { data: { name: name.trim() }, emailRedirectTo: redirect } });
        if (res.error) setError(authMessage(res.error));
        else if (!res.data.session) setDone(`Fast fertig: Wir haben eine E-Mail an ${address} geschickt. Öffne den Link darin und melde dich dann an. Hast du schon ein Konto, kommt keine E-Mail.`);
      } else {
        const res = await db.auth.resetPasswordForEmail(address, { redirectTo: redirect });
        if (res.error) setError(authMessage(res.error));
        else setDone(`Wenn es ein Konto für ${address} gibt, kommt gleich eine E-Mail mit einem Link für ein neues Passwort. Schau auch im Spam-Ordner nach.`);
      }
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthFrame title="Schau in dein Postfach">
        <p>{done}</p>
        <button className="primary" onClick={() => go('in')}>Zur Anmeldung</button>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title={TITLE[mode]}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {mode === 'up' && (
          <label className="field"><span>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
        )}
        <label className="field"><span>E-Mail</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoCapitalize="none" required />
        </label>
        {mode !== 'forgot' && (
          <PasswordField label={mode === 'up' ? `Passwort (mindestens ${MIN_PASSWORD} Zeichen)` : 'Passwort'} value={password} onChange={setPassword} fresh={mode === 'up'} />
        )}
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary" disabled={busy}>
          {busy ? 'Einen Moment …' : mode === 'forgot' ? 'Link schicken' : TITLE[mode]}
        </button>
      </form>
      <div className="auth-links">
        {mode === 'in' && <button className="link" onClick={() => go('forgot')}>Passwort vergessen?</button>}
        {mode === 'in'
          ? <button className="link" onClick={() => go('up')}>Neues Konto erstellen</button>
          : <button className="link" onClick={() => go('in')}>Zurück zur Anmeldung</button>}
      </div>
    </AuthFrame>
  );
}

/** Neues Passwort setzen: nach dem Link aus der E-Mail oder aus den Einstellungen. */
export function NewPassword({ db, onDone, onCancel }: { db: Db; onDone: () => void; onCancel?: () => void }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (password !== repeat) return setError('Die beiden Passwörter sind nicht gleich.');
    setBusy(true);
    const res = await db.auth.updateUser({ password });
    setBusy(false);
    if (res.error) setError(authMessage(res.error));
    else onDone();
  }
  return (
    <AuthFrame title="Neues Passwort">
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <PasswordField label={`Neues Passwort (mindestens ${MIN_PASSWORD} Zeichen)`} value={password} onChange={setPassword} fresh />
        <PasswordField label="Noch einmal eingeben" value={repeat} onChange={setRepeat} fresh />
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Einen Moment …' : 'Passwort speichern'}</button>
        {onCancel && <button type="button" onClick={onCancel}>Abbrechen</button>}
      </form>
    </AuthFrame>
  );
}
