import { useEffect, useRef, useState } from 'react';
import { prepareExport, uploadScan } from '@smartscan/api';
import { useApp } from '../context';
import { hasPin, setPin } from '../components/AppLock';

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
  const { db, platform, notify } = useApp();
  useEffect(() => {
    const path = localStorage.getItem(WATCH_KEY);
    if (!path || !platform.watchFolder) return;
    return platform.watchFolder(path, (file) => {
      const job = file.isPdf
        ? uploadScan(db, { pdf: file.bytes, sourceKind: 'folder_import' })
        : uploadScan(db, { pages: [file.bytes], sourceKind: 'folder_import' });
      job.then(() => notify(`Importiert: ${file.name}`)).catch((e) => notify(`Import fehlgeschlagen: ${e.message}`));
    });
  }, [db, platform, notify]);
}

export function SettingsPage() {
  const { db, platform, notify } = useApp();
  const [mirror, setMirror] = useState(localStorage.getItem(MIRROR_KEY));
  const [watch, setWatch] = useState(localStorage.getItem(WATCH_KEY));
  const [pinOn, setPinOn] = useState(hasPin());

  return (
    <>
      <h1>Einstellungen</h1>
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
            onClick={() => {
              const pin = prompt('Neue PIN (mind. 4 Ziffern)');
              if (pin && pin.length >= 4) void setPin(pin).then(() => setPinOn(true));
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
          Absender, Betreff, Dokumenttyp, Datum, Betrag und IBAN werden per Cloud-KI erkannt. Ab 85 % Sicherheit legt die App
          automatisch ab, zwischen 70 und 85 % fragt sie nach (Zu prüfen). Die Schwellen stehen in der Server-Konfiguration.
        </div>
        <div className="toolbar" style={{ marginTop: 8 }}>
          <button className="danger" onClick={() => void db.auth.signOut()}>Abmelden</button>
        </div>
      </div>
    </>
  );
}
