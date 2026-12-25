import { useCallback, useEffect, useRef } from 'react';
import { recognizeDocument, type Db } from '@smartscan/api';
import type { Archive } from './state';
import { readText } from './ocr';

/** Älter als das: die Erkennung wurde unterbrochen (z. B. App geschlossen). */
export const STALE_MS = 3 * 60_000;

export type Recognize = (documentId: string) => Promise<void>;

/** Erkennt Dokumente nacheinander und holt Unterbrochenes beim Start einmal nach. */
export function useRecognition(db: Db, archive: Archive, notify: (msg: string) => void): Recognize {
  const queue = useRef<Promise<void>>(Promise.resolve());
  const resumed = useRef(new Set<string>());
  const { reload } = archive;

  const recognize = useCallback<Recognize>((id) => {
    resumed.current.add(id);
    const job = queue.current.then(async () => {
      try {
        const res = await recognizeDocument(db, id, readText);
        if (res.reason === 'unreadable') notify('Kein Text gefunden. Bitte schärfer oder heller scannen.');
        else if (res.status === 'filed') notify(`Abgelegt in ${res.folder}`);
        else if (res.status === 'review') notify(`Vorschlag: ${res.folder}. Bitte unter „Prüfen“ bestätigen.`);
        else notify('Kein passender Ordner erkannt. Das Dokument liegt im Eingang.');
      } catch (e) {
        console.error(e);
        notify('Der Text konnte nicht gelesen werden. Prüfe die Internetverbindung und tippe auf „Neu erkennen“.');
      }
      await reload();
    });
    queue.current = job;
    return job;
  }, [db, notify, reload]);

  useEffect(() => {
    for (const d of archive.documents) {
      const stale = Date.now() - Date.parse(d.scanned_at) > STALE_MS;
      // 'error' ohne Grund stammt aus alten Versionen, die nur die KI kannten
      const open = (d.status === 'processing' && stale) || (d.status === 'error' && !d.extracted?.['error']);
      if (open && !resumed.current.has(d.id)) void recognize(d.id);
    }
  }, [archive.documents, recognize]);

  return recognize;
}
