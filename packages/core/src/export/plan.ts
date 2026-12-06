import type { DocumentRow, Folder } from '../types';
import { buildFileName, sanitizeSegment, uniqueName } from '../folders/path';

export interface ExportEntry {
  /** Pfad relativ zum Exportziel, z. B. 'Bank/Sparkasse/2026-11-28_Sparkasse_Kontoauszug.pdf' */
  relativePath: string;
  documentId: string;
  /** Pfad im Supabase-Storage-Bucket 'documents' */
  storagePath: string;
  serverSeq: number;
}

/** Alle Ordner-IDs unterhalb (inkl.) von rootId. */
export function descendantIds(folders: Folder[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) {
        ids.add(f.id);
        grew = true;
      }
    }
  }
  return ids;
}

/**
 * Baut die Liste der Dateien für einen Export als Ordnerstruktur oder ZIP.
 * rootFolderId = null exportiert das ganze Archiv. Dokumente ohne Ordner landen in 'Eingang'.
 * Beim Export eines einzelnen Ordners beginnt der Pfad bei diesem Ordner.
 */
export function buildExportPlan(
  folders: Folder[],
  documents: DocumentRow[],
  rootFolderId: string | null = null,
): ExportEntry[] {
  const live = folders.filter((f) => !f.deleted_at);
  const byId = new Map(live.map((f) => [f.id, f]));
  const scope = rootFolderId ? descendantIds(live, rootFolderId) : null;
  const root = rootFolderId ? byId.get(rootFolderId) : undefined;
  const rootParentPath = root ? root.path.split('/').slice(0, -1).join('/') : '';

  const takenPerDir = new Map<string, Set<string>>();
  const entries: ExportEntry[] = [];

  const docs = documents
    .filter((d) => !d.deleted_at && d.file_path)
    .filter((d) => (scope ? d.folder_id !== null && scope.has(d.folder_id) : true))
    .sort((a, b) => (a.doc_date ?? a.scanned_at).localeCompare(b.doc_date ?? b.scanned_at));

  for (const d of docs) {
    const folder = d.folder_id ? byId.get(d.folder_id) : undefined;
    let dir = folder ? folder.path : 'Eingang';
    if (rootParentPath && dir.startsWith(rootParentPath + '/')) dir = dir.slice(rootParentPath.length + 1);
    dir = dir.split('/').map((s) => sanitizeSegment(s)).join('/');

    const name =
      d.file_name ?? buildFileName({ date: d.doc_date, subject: d.subject ?? d.title, doc_type: d.doc_type });
    const taken = takenPerDir.get(dir) ?? new Set<string>();
    takenPerDir.set(dir, taken);
    entries.push({
      relativePath: `${dir}/${uniqueName(sanitizeSegment(name, 'Dokument.pdf'), taken)}`,
      documentId: d.id,
      storagePath: d.file_path!,
      serverSeq: d.server_seq,
    });
  }
  return entries;
}
