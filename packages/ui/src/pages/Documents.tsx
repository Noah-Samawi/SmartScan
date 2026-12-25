import { useEffect, useMemo, useState } from 'react';
import { moveDocument, searchDocuments } from '@smartscan/api';
import type { DocumentRow } from '@smartscan/core';
import { useApp } from '../context';
import { formatDate, formatMoney } from '../state';
import { DocumentSheet } from '../components/DocumentSheet';
import { Icon } from '../components/Icon';

const STATUS: Record<DocumentRow['status'], string> = {
  inbox: 'Eingang', processing: 'Wird gelesen', review: 'Prüfen', filed: '', error: 'Nicht gelesen',
};

export function DocumentsPage({ filter, folderId, onBack }: { filter?: 'review'; folderId?: string; onBack?: () => void }) {
  const { db, archive, notify } = useApp();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Set<string> | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const folderPath = useMemo(() => new Map(archive.folders.map((f) => [f.id, f.path])), [archive.folders]);
  const senders = useMemo(() => new Map(archive.correspondents.map((c) => [c.id, c.name])), [archive.correspondents]);
  const folder = folderId ? folderPath.get(folderId) : undefined;

  useEffect(() => {
    if (query.trim().length < 2) return setHits(null);
    const t = setTimeout(() => {
      searchDocuments(db, query).then((ids) => setHits(new Set(ids))).catch(() => setHits(new Set()));
    }, 300);
    return () => clearTimeout(t);
  }, [db, query]);

  const q = query.trim().toLowerCase();
  const docs = archive.documents
    .filter((d) => (filter === 'review' ? d.status === 'review' || d.status === 'inbox' || d.status === 'error' : true))
    .filter((d) => {
      if (!folderId) return true;
      const p = d.folder_id ? folderPath.get(d.folder_id) : undefined;
      return p !== undefined && folder !== undefined && (p === folder || p.startsWith(`${folder}/`));
    })
    .filter((d) => {
      if (q.length < 2) return true;
      const own = [d.title, d.file_name, d.reference_no, d.doc_type, d.folder_id && folderPath.get(d.folder_id), d.correspondent_id && senders.get(d.correspondent_id)];
      return hits?.has(d.id) || own.some((s) => s && s.toLowerCase().includes(q));
    });
  const open = archive.documents.find((d) => d.id === openId);

  return (
    <>
      <div className="heading">
        {onBack && <button className="icon" aria-label="Zurück zu den Ordnern" onClick={onBack}><Icon name="back" /></button>}
        <h1>{folder ?? (filter === 'review' ? 'Prüfen' : 'Dokumente')}</h1>
      </div>
      <input className="search" type="search" aria-label="Dokumente suchen" placeholder="Suchen: Text, Absender, Betreff …" value={query} onChange={(e) => setQuery(e.target.value)} />
      {docs.length === 0 && !archive.loading && (
        <div className="empty">
          {q ? `Nichts gefunden für „${query}“.` : filter === 'review' ? 'Alles erledigt. Hier erscheinen Dokumente, bei denen der Ordner unklar ist.'
            : folderId ? 'In diesem Ordner liegt noch nichts.' : 'Noch keine Dokumente. Tippe auf „Scannen“, um das erste aufzunehmen.'}
        </div>
      )}
      <div className="list">
        {docs.map((d) => (
          <div key={d.id} className="card doc">
            <button className="doc-main" onClick={() => setOpenId(d.id)}>
              <span className="thumb"><Icon name="docs" /></span>
              <span className="doc-text">
                <span className="title">{d.title ?? 'Dokument'}</span>
                <span className="meta">
                  {d.folder_id ? folderPath.get(d.folder_id) : 'Eingang'} · {formatDate(d.doc_date ?? d.scanned_at)}
                  {d.amount !== null && ` · ${formatMoney(d.amount, d.currency ?? 'EUR')}`}
                </span>
                {STATUS[d.status] && <span className={`badge ${d.status}`}>{STATUS[d.status]}</span>}
              </span>
              <Icon name="next" size={18} />
            </button>
            {d.status === 'review' && d.folder_id && (
              <button className="primary confirm"
                onClick={() => void moveDocument(db, d.id, d.folder_id!).then(() => { notify('Abgelegt'); return archive.reload(); })
                  .catch((e: Error) => notify(`Fehler: ${e.message}`))}>
                Ordner bestätigen
              </button>
            )}
          </div>
        ))}
      </div>
      {open && <DocumentSheet doc={open} onClose={() => setOpenId(null)} />}
    </>
  );
}
