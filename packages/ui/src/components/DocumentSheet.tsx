import { useEffect, useRef, useState } from 'react';
import { createFolder, deleteDocument, moveDocument, previewUrl, renameDocument, signedUrl } from '@smartscan/api';
import type { DocumentRow } from '@smartscan/core';
import { useApp } from '../context';
import { formatDate, formatMoney } from '../state';
import { STALE_MS } from '../recognition';
import { Icon } from './Icon';

const NEW_FOLDER = '__neu__';

/** Ein Dokument mit Vorschau, erkannten Angaben und allen Aktionen. */
export function DocumentSheet({ doc, onClose }: { doc: DocumentRow; onClose: () => void }) {
  const { db, platform, archive, notify, ask, recognize } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  // Links vorab holen: iPhones blockieren Fenster, die erst nach einer Wartezeit aufgehen
  useEffect(() => {
    let live = true;
    previewUrl(db, doc.id).then((u) => live && setPreview(u)).catch(() => undefined);
    if (doc.file_path) signedUrl(db, doc.file_path, 3600).then((u) => live && setPdf(u)).catch(() => undefined);
    return () => { live = false; };
  }, [db, doc.id, doc.file_path]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      notify(ok);
      await archive.reload();
    } catch (e) {
      notify(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const sender = archive.correspondents.find((c) => c.id === doc.correspondent_id)?.name;
  const rows: Array<[string, string | null | undefined]> = [
    ['Absender', sender],
    ['Art', doc.doc_type],
    ['Datum', doc.doc_date && formatDate(doc.doc_date)],
    ['Betrag', doc.amount !== null ? formatMoney(doc.amount, doc.currency ?? 'EUR') : null],
    ['Fällig am', doc.due_date && formatDate(doc.due_date)],
    ['Nummer', doc.reference_no],
    ['Datei', doc.file_name],
  ];
  const waiting = doc.status === 'processing' && Date.now() - Date.parse(doc.scanned_at) < STALE_MS;

  return (
    <dialog ref={ref} className="doc-sheet" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="doc-sheet-body">
        <div className="heading">
          <h2>{doc.title ?? 'Dokument'}</h2>
          <button className="icon" aria-label="Schließen" onClick={onClose}><Icon name="close" /></button>
        </div>
        {preview && <img className="preview" src={preview} alt="Vorschau der ersten Seite" />}
        {doc.status === 'processing' && <p className="meta">Der Text wird gerade gelesen. Das dauert meist unter einer Minute.</p>}
        {doc.status === 'error' && <p className="error">Der Text konnte nicht gelesen werden. Tippe auf „Neu erkennen“.</p>}
        {doc.extracted?.['error'] === 'unreadable' && (
          <p className="error">Auf dem Bild war kein Text lesbar. Scanne das Blatt heller und schärfer oder lege es selbst in einen Ordner.</p>
        )}
        <dl>{rows.map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <label className="field">
          <span>Ordner</span>
          <select
            value={doc.folder_id ?? ''}
            onChange={async (e) => {
              const value = e.target.value;
              if (value === NEW_FOLDER) {
                const path = await ask('Neuer Ordner (z. B. „Auto/Werkstatt“)');
                if (path) await act(async () => moveDocument(db, doc.id, await createFolder(db, path)), `Verschoben nach ${path}`);
              } else if (value) {
                await act(() => moveDocument(db, doc.id, value), 'Verschoben. Gleiche Post landet künftig auch dort.');
              }
            }}
          >
            {!doc.folder_id && <option value="">Eingang (noch kein Ordner)</option>}
            {archive.folders.map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}
            <option value={NEW_FOLDER}>+ Neuer Ordner …</option>
          </select>
        </label>
        <div className="sheet-actions">
          {pdf && <a className="button primary" href={pdf} target="_blank" rel="noreferrer">PDF öffnen</a>}
          {doc.status === 'review' && doc.folder_id && (
            <button onClick={() => void act(() => moveDocument(db, doc.id, doc.folder_id!), 'Abgelegt')}>Ordner bestätigen</button>
          )}
          <button
            onClick={async () => {
              const name = await ask('Neuer Dateiname', { initial: doc.file_name ?? doc.title ?? '' });
              if (name) await act(() => renameDocument(db, doc.id, name), 'Umbenannt');
            }}
          >
            Umbenennen
          </button>
          {pdf && platform.printPdf && <button onClick={() => void platform.printPdf!(pdf)}>Drucken</button>}
          {doc.status !== 'filed' && (
            <button disabled={waiting} onClick={() => { notify('Text wird neu gelesen …'); void recognize(doc.id); }}>Neu erkennen</button>
          )}
          <button
            className="danger"
            onClick={() => {
              if (!confirm('Dokument löschen?')) return;
              void act(() => deleteDocument(db, doc.id), 'Gelöscht').then(onClose);
            }}
          >
            Löschen
          </button>
        </div>
      </div>
    </dialog>
  );
}
