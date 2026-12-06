import { useState } from 'react';
import { createFolder, prepareExport, renameFolder } from '@smartscan/api';
import { useApp } from '../context';

export function FoldersPage() {
  const { db, platform, archive, notify } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const counts = new Map<string, number>();
  for (const d of archive.documents) if (d.folder_id) counts.set(d.folder_id, (counts.get(d.folder_id) ?? 0) + 1);

  async function doExport(folderId: string | null, name: string, mode: 'folder' | 'zip') {
    if (!platform.exportArchive) {
      notify('Export als Ordner/ZIP gibt es in der Desktop-App (Windows/Mac/Linux).');
      return;
    }
    setBusy(folderId ?? 'all');
    try {
      const items = await prepareExport(db, folderId);
      if (items.length === 0) return notify('Keine Dokumente in diesem Ordner.');
      const res = await platform.exportArchive(items, mode, name);
      if (res) notify(`${res.count} PDFs gespeichert: ${res.path}`);
    } catch (e) {
      notify(`Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h1>Ordner</h1>
      <div className="toolbar">
        <button className="primary" disabled={busy !== null} onClick={() => void doExport(null, 'SmartScan-Archiv', 'folder')}>
          Ganzes Archiv als Ordner speichern
        </button>
        <button disabled={busy !== null} onClick={() => void doExport(null, 'SmartScan-Archiv', 'zip')}>
          Ganzes Archiv als ZIP
        </button>
        <button
          onClick={() => {
            const path = prompt('Neuer Ordner (z. B. "Bank/Sparkasse")');
            if (path) void createFolder(db, path).then(() => archive.reload());
          }}
        >
          Neuer Ordner
        </button>
      </div>
      <div className="list">
        {archive.folders.map((f) => {
          const depth = f.path.split('/').length - 1;
          return (
            <div key={f.id} className="card folder" style={{ marginLeft: depth * 20 }}>
              <div>
                <div className="title">
                  {f.name}
                  {f.origin !== 'manual' && <span className="badge">automatisch</span>}
                </div>
                <div className="meta">{counts.get(f.id) ?? 0} Dokumente · {f.path}</div>
              </div>
              <div className="actions">
                <button disabled={busy !== null} onClick={() => void doExport(f.id, f.name, 'folder')}>Als Ordner</button>
                <button disabled={busy !== null} onClick={() => void doExport(f.id, f.name, 'zip')}>Als ZIP</button>
                <button
                  onClick={() => {
                    const name = prompt('Neuer Name', f.name);
                    if (name && name !== f.name)
                      void renameFolder(db, f.id, name).then(() => archive.reload()).catch((e) => notify(String(e.message ?? e)));
                  }}
                >
                  Umbenennen
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
