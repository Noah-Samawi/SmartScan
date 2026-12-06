import { useState, type ReactNode } from 'react';
import { sha256Hex } from '@smartscan/core';
import type { Platform } from '../platform';

const KEY = 'smartscan.pin';

export async function setPin(pin: string | null) {
  if (!pin) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, await sha256Hex(new TextEncoder().encode(pin)));
}
export const hasPin = () => Boolean(localStorage.getItem(KEY));

/** App-Sperre: Face ID / Touch ID (falls die Plattform es kann) oder PIN. */
export function AppLock({ platform, children }: { platform: Platform; children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(!hasPin());
  const [pin, setPinInput] = useState('');
  const [wrong, setWrong] = useState(false);
  if (unlocked) return <>{children}</>;

  async function tryPin() {
    const ok = (await sha256Hex(new TextEncoder().encode(pin))) === localStorage.getItem(KEY);
    setWrong(!ok);
    if (ok) setUnlocked(true);
  }
  return (
    <div className="center">
      <form className="card login" onSubmit={(e) => { e.preventDefault(); void tryPin(); }}>
        <h1>Gesperrt</h1>
        {platform.biometricUnlock && (
          <button type="button" className="primary" onClick={() => void platform.biometricUnlock!().then((ok) => ok && setUnlocked(true))}>
            Mit Face ID / Touch ID entsperren
          </button>
        )}
        <input type="password" inputMode="numeric" placeholder="PIN" value={pin} onChange={(e) => setPinInput(e.target.value)} autoFocus />
        <button>Entsperren</button>
        {wrong && <div className="error">Falsche PIN</div>}
      </form>
    </div>
  );
}
