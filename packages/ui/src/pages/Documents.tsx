import { useEffect, useMemo, useState } from 'react';
import { deleteDocument, moveDocument, reprocessDocument, renameDocument, searchDocuments, signedUrl } from '@smartscan/api';
import type { DocumentRow } from '@smartscan/core';
import { useApp } from '../context';
import { formatDate, formatMoney } from '../state';

const STATUS: Record<DocumentRow['status'], string> = {
  inbox: 'Eingang', processing: 'Wird erkannt', review: 'Zu prüfen', filed: '', error: 'Fehler',
};

export function DocumentsPage({ filter }: { filter?: 'review' }) {
  const { db, platform, archive, notify } = useApp();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Set<string> | null>(null);
  const folderPath = useMemo(() => new Map(archive.folders.map((f) => [f.id, f.path])), [archive.folders]);

  useEffect(() => {
    if (query.trim().length < 2) return setHits(null);
    const t = setTimeout(() => {
      searchDocuments(db, query).then((ids) => setHits(new Set(ids))).catch(() => setHits(new Set()));
    }, 300);
    return () => clearTimeout(t);
  }, [db, query]);

  const q = query.toLowerCase();
  const docs = archive.documents
    .filter((d) => (filter === 'review' ? d.status === 'review' || d.status === 'inbox' || d.status === 'error' : true))
    .filter((d) => !hits || hits.has(d.id) || (d.title ?? '').toLowerCase().includes(q));

  async function act(fn: () => Promise<unknown>, ok?: string) {
    try {
      await fn();
      if (ok) notify(ok);
      await archive.reload();
    } catch (e) {
      notify(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <>
      <h1>{filter === 'review' ? 'Zu prüfen' : 'Dokumente'}</h1>
      <div className="toolbar">
        <input type="search" placeholder="Suchen (Volltext, Absender, Betreff) …" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {docs.length === 0 && <div className="meta">Keine Dokumente.</div>}
      <div className="list">
        {docs.map((d) => (
          <div key={d.id} className="card doc">
            <div className="thumb">PDF</div>
            <div>
              <div className="title">
                {d.title ?? 'Dokument'}
                {STATUS[d.status] && <span className={`badge ${d.status}`}>{STATUS[d.status]}</span>}
              </div>
              <div className="meta">
                {d.folder_id ? folderPath.get(d.folder_id) : 'Eingang'} · {formatDate(d.doc_date ?? d.scanned_at)}
                {d.amount !== null && ` · ${formatMoney(d.amount, d.currency ?? 'EUR')}`}
                {d.due_date && ` · fällig ${formatDate(d.due_date)}`}
              </div>
              {d.file_name && <div className="meta">{d.file_name}</div>}
            </div>
            <div className="actions">
              {d.status === 'review' && d.folder_id && (
                <button className="primary" onClick={() => void act(() => moveDocument(db, d.id, d.folder_id!), 'Bestätigt')}>
                  Bestätigen
                </button>
              )}
              {d.file_path && (
                <button onClick={() => void signedUrl(db, d.file_path!).then((u) => platform.openUrl(u))}>Öffnen</button>
              )}
              {d.file_path && platform.printPdf && (
                <button onClick={() => void signedUrl(db, d.file_path!).then((u) => platform.printPdf!(u))}>Drucken</button>
              )}
              <select
                value=""
                onChange={(e) => e.target.value && void act(() => moveDocument(db, d.id, e.target.value), 'Verschoben')}
              >
                <option value="">Verschieben …</option>
                {archive.folders.map((f) => (
                  <option key={f.id} value={f.id}>{f.path}</option>
                ))}
              </select>
              <button
                onClick={() => {
                  const name = prompt('Neuer Dateiname', d.file_name ?? d.title ?? '');
                  if (name) void act(() => renameDocument(db, d.id, name), 'Umbenannt');
                }}
              >
                Umbenennen
              </button>
              {(d.status === 'error' || d.status === 'inbox') && (
                <button onClick={() => void act(() => reprocessDocument(db, d.id), 'Erkennung neu gestartet')}>Neu erkennen</button>
              )}
              <button className="danger" onClick={() => confirm('Dokument löschen?') && void act(() => deleteDocument(db, d.id), 'Gelöscht')}>
                Löschen
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
