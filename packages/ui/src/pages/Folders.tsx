import { useState } from 'react';
import { createFolder, prepareExport, renameFolder } from '@smartscan/api';
import { useApp } from '../context';
import { Icon } from '../components/Icon';
import { DocumentsPage } from './Documents';

export function FoldersPage() {
  const { db, platform, archive, notify, ask } = useApp();
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const counts = new Map<string, number>();
  for (const d of archive.documents) if (d.folder_id) counts.set(d.folder_id, (counts.get(d.folder_id) ?? 0) + 1);
  const total = (path: string) =>
    archive.folders.reduce((n, f) => n + (f.path === path || f.path.startsWith(`${path}/`) ? counts.get(f.id) ?? 0 : 0), 0);

  if (openId && archive.folders.some((f) => f.id === openId)) return <DocumentsPage folderId={openId} onBack={() => setOpenId(null)} />;

  async function doExport(folderId: string | null, name: string, mode: 'folder' | 'zip') {
    setBusy(true);
    try {
      const items = await prepareExport(db, folderId);
      if (items.length === 0) return notify('Keine Dokumente in diesem Ordner.');
      const res = await platform.exportArchive!(items, mode, name);
      if (res) notify(`${res.count} PDFs gespeichert: ${res.path}`);
    } catch (e) {
      notify(`Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }
  const failed = (e: Error) => notify(`Fehler: ${e.message}`);

  return (
    <>
      <h1>Ordner</h1>
      <div className="toolbar">
        <button
          onClick={async () => {
            const path = await ask('Neuer Ordner (z. B. „Bank/Sparkasse“)');
            if (path) void createFolder(db, path).then(() => archive.reload()).catch(failed);
          }}
        >
          Neuer Ordner
        </button>
        {platform.exportArchive && (
          <>
            <button className="primary" disabled={busy} onClick={() => void doExport(null, 'SmartScan-Archiv', 'folder')}>Alles als Ordner speichern</button>
            <button disabled={busy} onClick={() => void doExport(null, 'SmartScan-Archiv', 'zip')}>Alles als ZIP</button>
          </>
        )}
      </div>
      {archive.folders.length === 0 && !archive.loading && (
        <div className="empty">Noch keine Ordner. Sie entstehen automatisch, sobald ein Dokument erkannt wurde.</div>
      )}
      <div className="list">
        {archive.folders.map((f) => (
          <div key={f.id} className="card folder" style={{ marginLeft: Math.min(3, f.path.split('/').length - 1) * 16 }}>
            <button className="doc-main" onClick={() => setOpenId(f.id)}>
              <span className="thumb"><Icon name="folder" /></span>
              <span className="doc-text">
                <span className="title">{f.name}</span>
                <span className="meta">{total(f.path) === 1 ? '1 Dokument' : `${total(f.path)} Dokumente`}</span>
              </span>
            </button>
            <div className="actions">
              {platform.exportArchive && (
                <>
                  <button disabled={busy} onClick={() => void doExport(f.id, f.name, 'folder')}>Als Ordner</button>
                  <button disabled={busy} onClick={() => void doExport(f.id, f.name, 'zip')}>Als ZIP</button>
                </>
              )}
              <button
                onClick={async () => {
                  const name = await ask('Neuer Name', { initial: f.name });
                  if (!name || name === f.name) return;
                  if (name.includes('/')) return notify('Ein Ordnername darf kein „/“ enthalten.');
                  void renameFolder(db, f.id, name).then(() => archive.reload()).catch(failed);
                }}
              >
                Umbenennen
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
