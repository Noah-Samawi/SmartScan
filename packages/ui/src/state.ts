import { useCallback, useEffect, useState } from 'react';
import {
  listCategories,
  listCorrespondents,
  listDocuments,
  listFolders,
  subscribeArchive,
  type Db,
} from '@smartscan/api';
import type { Category, Correspondent, DocumentRow, Folder } from '@smartscan/core';

export interface Archive {
  documents: DocumentRow[];
  folders: Folder[];
  correspondents: Correspondent[];
  categories: Category[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

/** Lädt das Archiv und hält es per Supabase Realtime aktuell (Handy ↔ Desktop). */
export function useArchive(db: Db, enabled: boolean): Archive {
  const [state, setState] = useState<Omit<Archive, 'reload'>>({
    documents: [], folders: [], correspondents: [], categories: [], loading: true, error: null,
  });

  const reload = useCallback(async () => {
    try {
      const [documents, folders, correspondents, categories] = await Promise.all([
        listDocuments(db), listFolders(db), listCorrespondents(db), listCategories(db),
      ]);
      setState({ documents, folders, correspondents, categories, loading: false, error: null });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }));
    }
  }, [db]);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeArchive(db, () => {
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), 300); // Änderungen bündeln
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [db, enabled, reload]);

  return { ...state, reload };
}

export const formatDate = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('de-DE') : '–';

export const formatMoney = (n: number | null, currency = 'EUR') =>
  n === null ? '' : n.toLocaleString('de-DE', { style: 'currency', currency });
