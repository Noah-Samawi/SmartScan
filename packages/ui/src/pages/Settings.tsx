import { useEffect, useRef, useState } from 'react';
import { prepareExport, uploadScan } from '@smartscan/api';
import { useApp } from '../context';
import { hasPin, setPin } from '../components/AppLock';
import { NewPassword } from '../components/Login';

const MIRROR_KEY = 'smartscan.mirrorFolder';
const WATCH_KEY = 'smartscan.watchFolder';

/** Spiegelt das Archiv automatisch in einen PC-Ordner, sobald sich etwas ändert. */
export function useMirror() {
  const { db, platform, archive } = useApp();
  const last = useRef('');
  useEffect(() => {
    const target = localStorage.getItem(MIRROR_KEY);
    if (!target || !platform.mirrorArchive) return;
    const signature = archive.documents.map((d) => `${d.id}:${d.server_seq}`).join(',') + archive.folders.map((f) => f.path).join(',');
    if (signature === last.current) return;
    last.current = signature;
    const t = setTimeout(() => {
      void prepareExport(db, null).then((items) => platform.mirrorArchive!(items, target)).catch(console.error);
    }, 2000);
    return () => clearTimeout(t);
  }, [db, platform, archive.documents, archive.folders]);
}

/** Scan-to-Folder: neue Dateien im überwachten Ordner automatisch übernehmen. */
export function useWatchFolder() {
  const { db, platform, notify, recognize } = useApp();
  useEffect(() => {
    const path = localStorage.getItem(WATCH_KEY);
    if (!path || !platform.watchFolder) return;
    return platform.watchFolder(path, (file) => {
      const job = file.isPdf
        ? uploadScan(db, { pdf: file.bytes, sourceKind: 'folder_import' })
        : uploadScan(db, { pages: [file.bytes], sourceKind: 'folder_import' });
      job.then((res) => (res.duplicate ? notify(`Schon im Archiv: ${file.name}`) : recognize(res.documentId))).catch((e) => notify(`Import fehlgeschlagen: ${e.message}`));
    });
  }, [db, platform, notify, recognize]);
}

export function SettingsPage() {
  const { db, platform, notify, ask } = useApp();
  const [mirror, setMirror] = useState(localStorage.getItem(MIRROR_KEY));
  const [watch, setWatch] = useState(localStorage.getItem(WATCH_KEY));
  const [pinOn, setPinOn] = useState(hasPin());
  const [email, setEmail] = useState('');
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    void db.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ''));
  }, [db]);

  if (changing) {
    return <NewPassword db={db} onCancel={() => setChanging(false)} onDone={() => { setChanging(false); notify('Dein neues Passwort ist gespeichert.'); }} />;
  }

  return (
    <>
      <h1>Einstellungen</h1>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="title">Konto</div>
        <div className="meta">{email}</div>
        <div className="toolbar">
          <button onClick={() => setChanging(true)}>Passwort ändern</button>
          <button className="danger" onClick={() => void db.auth.signOut({ scope: 'local' })}>Abmelden</button>
        </div>
      </div>
      {platform.chooseMirrorFolder && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="title">PC-Ordner automatisch synchronisieren</div>
          <div className="meta">Das sortierte Archiv wird als echte Ordnerstruktur mit PDFs in diesen Ordner gespiegelt.</div>
          <div className="toolbar" style={{ marginTop: 8 }}>
            <span>{mirror ?? 'Aus'}</span>
            <button
              onClick={() =>
                void platform.chooseMirrorFolder!().then((p) => {
                  if (!p) return;
                  localStorage.setItem(MIRROR_KEY, p);
                  setMirror(p);
                  notify('Synchronisierung eingeschaltet. Sie startet bei der nächsten Änderung.');
                })
              }
            >
              Ordner wählen
            </button>
            {mirror && (
              <button onClick={() => { localStorage.removeItem(MIRROR_KEY); setMirror(null); }}>Ausschalten</button>
            )}
          </div>
        </div>
      )}
      {platform.chooseWatchFolder && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="title">Scan-to-Folder</div>
          <div className="meta">Neue PDFs/JPGs in diesem Ordner (z. B. Scanziel des Druckers) werden automatisch übernommen.</div>
          <div className="toolbar" style={{ marginTop: 8 }}>
            <span>{watch ?? 'Aus'}</span>
            <button
              onClick={() =>
                void platform.chooseWatchFolder!().then((p) => {
                  if (!p) return;
                  localStorage.setItem(WATCH_KEY, p);
                  setWatch(p);
                  notify('Ordner wird überwacht (nach Neustart der App aktiv).');
                })
              }
            >
              Ordner wählen
            </button>
            {watch && <button onClick={() => { localStorage.removeItem(WATCH_KEY); setWatch(null); }}>Ausschalten</button>}
          </div>
        </div>
      )}
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="title">App-Sperre</div>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <span>{pinOn ? 'PIN aktiv' : 'Aus'}</span>
          <button
            onClick={async () => {
              const pin = await ask('Neue PIN (mind. 4 Ziffern)', { secret: true });
              if (!pin) return;
              if (!/^\d{4,}$/.test(pin)) return notify('Die PIN braucht mindestens 4 Ziffern.');
              void setPin(pin).then(() => setPinOn(true));
            }}
          >
            PIN festlegen
          </button>
          {pinOn && <button onClick={() => void setPin(null).then(() => setPinOn(false))}>Ausschalten</button>}
        </div>
      </div>
      <div className="card">
        <div className="title">Automatische Erkennung</div>
        <div className="meta">
          Ist die Cloud-KI (OpenAI) verfügbar, liest sie Absender, Art, Datum und Betrag. Dafür wird das Dokument an OpenAI geschickt.
          Ohne KI liest die App den Text auf diesem Gerät. Ist der Ordner unklar, fragt sie unter „Prüfen“ nach.
        </div>
      </div>
    </>
  );
}
