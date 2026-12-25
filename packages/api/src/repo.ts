import {
  buildExportPlan,
  imagesToPdf,
  sha256Hex,
  type Category,
  type Correspondent,
  type DocumentRow,
  type ExportEntry,
  type Folder,
} from '@smartscan/core';
import type { Db } from './client';

export type ScanSourceKind = 'escl' | 'wsd' | 'wia' | 'twain' | 'ica' | 'sane' | 'folder_import' | 'mobile_camera' | 'file_upload';

const BUCKET = 'documents';

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error instanceof Error ? error : new Error((error as { message?: string }).message ?? 'Unbekannter Datenbankfehler');
  return data as T;
}

export const listDocuments = (db: Db) =>
  must<DocumentRow[]>(db.from('document').select('*').is('deleted_at', null).order('scanned_at', { ascending: false }));

export const listFolders = (db: Db) =>
  must<Folder[]>(db.from('folder').select('*').is('deleted_at', null).order('path'));

export const listCorrespondents = (db: Db) =>
  must<Correspondent[]>(db.from('correspondent').select('*').is('deleted_at', null).order('name'));

export const listCategories = (db: Db) =>
  must<Category[]>(db.from('category').select('*').is('deleted_at', null).order('name'));

export async function searchDocuments(db: Db, query: string): Promise<string[]> {
  const rows = await must<{ document_id: string }[]>(
    db.from('document_text').select('document_id').textSearch('tsv', query, { type: 'websearch', config: 'german' }).limit(200),
  );
  return rows.map((r) => r.document_id);
}

export interface UploadScanInput {
  /** JPEG-Seiten (Scanner, Kamera). Alternativ `pdf` für importierte PDF-Dateien. */
  pages?: Uint8Array[];
  pdf?: Uint8Array;
  sourceKind: ScanSourceKind;
  scanSourceId?: string | null;
}

export interface UploadResult {
  documentId: string;
  duplicate: boolean;
}

/**
 * Kern-Workflow Schritt 1: Seiten + PDF hochladen und Dokument anlegen.
 * Danach recognizeDocument() aufrufen, das den Brief liest und einordnet.
 */
export async function uploadScan(db: Db, input: UploadScanInput): Promise<UploadResult> {
  const pages = input.pages ?? [];
  if (pages.length === 0 && !input.pdf) throw new Error('Keine Seiten gescannt');
  const { data: auth } = await db.auth.getUser();
  const ownerId = auth.user?.id;
  if (!ownerId) throw new Error('Nicht angemeldet');

  const pdf = input.pdf ?? (await imagesToPdf(pages));
  const hash = await sha256Hex(pdf);

  // Dublette? (gleiches PDF schon im Archiv)
  const existing = await must<{ id: string }[]>(
    db.from('document').select('id').eq('original_sha256', `\\x${hash}`).is('deleted_at', null).limit(1),
  );
  if (existing[0]) return { documentId: existing[0].id, duplicate: true };

  const documentId = crypto.randomUUID();
  const base = `${ownerId}/${documentId}`;
  for (const [i, bytes] of pages.entries()) {
    const { error } = await db.storage.from(BUCKET).upload(`${base}/p${i + 1}.jpg`, bytes, { contentType: 'image/jpeg' });
    if (error) throw error;
  }
  const { error: pdfErr } = await db.storage.from(BUCKET).upload(`${base}/document.pdf`, pdf, { contentType: 'application/pdf' });
  if (pdfErr) throw pdfErr;

  await must(
    db.from('document').insert({
      id: documentId,
      status: 'processing',
      page_count: pages.length || 1,
      original_sha256: `\\x${hash}`,
      file_path: `${base}/document.pdf`,
      scan_source_id: input.scanSourceId ?? null,
      title: 'Wird erkannt …',
    }),
  );
  if (pages.length > 0) {
    await must(
      db.from('document_page').insert(
        pages.map((_, i) => ({ document_id: documentId, page_no: i + 1, image_path: `${base}/p${i + 1}.jpg` })),
      ),
    );
  }

  return { documentId, duplicate: false };
}

/** Liest den Text auf dem Gerät (Tesseract), wenn die Cloud-KI nicht verfügbar ist. */
export type LocalOcr = (source: { pages: Blob[]; pdf: Blob | null }) => Promise<string>;

export interface RecognizeResult {
  status: DocumentRow['status'];
  folder: string | null;
  /** 'unreadable' = kein Text gefunden */
  reason?: string;
}

/** Kern-Workflow Schritt 2: Text lesen, benennen und in den Ordner legen. */
export async function recognizeDocument(db: Db, documentId: string, ocr: LocalOcr): Promise<RecognizeResult> {
  type Reply = RecognizeResult & { needs_ocr?: boolean };
  const invoke = async (body: Record<string, unknown>) => {
    const { data, error } = await db.functions.invoke<Reply>('process-document', { body });
    if (error) throw error;
    return data!;
  };
  const first = await invoke({ document_id: documentId });
  if (!first.needs_ocr) return first;
  try {
    const { file_path } = await must<{ file_path: string }>(
      db.from('document').select('file_path').eq('id', documentId).single(),
    );
    const rows = await must<{ image_path: string }[]>(
      db.from('document_page').select('image_path').eq('document_id', documentId).order('page_no'),
    );
    const load = async (path: string) => {
      const { data, error } = await db.storage.from(BUCKET).download(path);
      if (error) throw error;
      return data;
    };
    const pages = await Promise.all(rows.map((r) => load(r.image_path)));
    const text = await ocr({ pages, pdf: pages.length === 0 ? await load(file_path) : null });
    return await invoke({ document_id: documentId, ocr_text: text });
  } catch (e) {
    await db.from('document').update({ status: 'error', ocr_status: 'failed', extracted: { error: 'failed' } }).eq('id', documentId);
    throw e;
  }
}

/** Vorschaubild der ersten Seite; null bei importierten PDFs. */
export async function previewUrl(db: Db, documentId: string): Promise<string | null> {
  const { data } = await db.from('document_page').select('image_path').eq('document_id', documentId).order('page_no').limit(1);
  return data?.[0] ? signedUrl(db, data[0].image_path as string) : null;
}

export async function moveDocument(db: Db, documentId: string, folderId: string) {
  await must(db.rpc('move_document', { p_document: documentId, p_folder: folderId }));
}

export async function renameFolder(db: Db, folderId: string, newName: string) {
  await must(db.rpc('rename_folder', { p_folder: folderId, p_new_name: newName }));
}

export async function createFolder(db: Db, path: string): Promise<string> {
  return must<string>(db.rpc('ensure_folder_path', { p_path: path, p_origin: 'manual' }));
}

export async function renameDocument(db: Db, documentId: string, fileName: string) {
  const name = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  await must(db.from('document').update({ file_name: name, title: name.replace(/\.pdf$/i, '') }).eq('id', documentId));
}

export async function deleteDocument(db: Db, documentId: string) {
  await must(db.from('document').update({ deleted_at: new Date().toISOString() }).eq('id', documentId));
}

export async function signedUrl(db: Db, path: string, seconds = 600): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error) throw error;
  return data.signedUrl;
}

export interface DownloadItem extends ExportEntry {
  url: string;
}

/**
 * Kern-Workflow Schritt 3: Exportliste für einen Ordner (oder alles) mit Download-Links.
 * Die Desktop-App schreibt daraus eine Ordnerstruktur oder ein ZIP.
 */
export async function prepareExport(db: Db, rootFolderId: string | null): Promise<DownloadItem[]> {
  const [folders, documents] = await Promise.all([listFolders(db), listDocuments(db)]);
  const plan = buildExportPlan(folders, documents, rootFolderId);
  if (plan.length === 0) return [];
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(plan.map((p) => p.storagePath), 3600);
  if (error) throw error;
  return plan.map((p, i) => ({ ...p, url: data[i]?.signedUrl ?? '' })).filter((p) => p.url);
}

/** Live-Aktualisierung: ruft onChange bei jeder Änderung an Dokumenten/Ordnern auf. */
export function subscribeArchive(db: Db, onChange: () => void): () => void {
  const channel = db
    .channel('archive')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'document' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'folder' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'correspondent' }, onChange)
    .subscribe();
  return () => {
    void db.removeChannel(channel);
  };
}
