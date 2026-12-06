// Export als Ordnerstruktur oder ZIP, Spiegel in einen PC-Ordner und Scan-to-Folder-Import.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { ZipArchive } from 'archiver';
import { watch, type FSWatcher } from 'chokidar';

export interface DownloadItem {
  relativePath: string;
  documentId: string;
  url: string;
  serverSeq: number;
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download fehlgeschlagen (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Schreibt alle Dateien als echte Ordnerstruktur unter target. */
export async function exportFolder(items: DownloadItem[], target: string) {
  for (const it of items) {
    const file = join(target, ...it.relativePath.split('/'));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await download(it.url));
  }
  return { path: target, count: items.length };
}

/** Schreibt alle Dateien in ein ZIP mit derselben Ordnerstruktur. */
export async function exportZip(items: DownloadItem[], zipPath: string) {
  const out = createWriteStream(zipPath);
  const zip = new ZipArchive({ zlib: { level: 6 } });
  const done = new Promise<void>((resolve, reject) => {
    out.on('close', () => resolve());
    zip.on('error', reject);
  });
  zip.pipe(out);
  for (const it of items) zip.append(await download(it.url), { name: it.relativePath });
  await zip.finalize();
  await done;
  return { path: zipPath, count: items.length };
}

const MANIFEST = '.smartscan-sync.json';
type Manifest = Record<string, { relativePath: string; serverSeq: number }>;

/**
 * Spiegelt das Archiv in einen PC-Ordner: lädt nur neue/geänderte PDFs,
 * verschiebt umbenannte und entfernt gelöschte (nur Dateien, die die App selbst angelegt hat).
 */
export async function mirror(items: DownloadItem[], target: string) {
  await mkdir(target, { recursive: true });
  const manifestPath = join(target, MANIFEST);
  let manifest: Manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
  } catch {
    /* erster Lauf */
  }
  const next: Manifest = {};
  let changed = 0;
  for (const it of items) {
    const prev = manifest[it.documentId];
    const file = join(target, ...it.relativePath.split('/'));
    await mkdir(dirname(file), { recursive: true });
    const exists = await stat(file).then(() => true, () => false);
    if (prev && prev.relativePath !== it.relativePath && prev.serverSeq === it.serverSeq) {
      const old = join(target, ...prev.relativePath.split('/'));
      if (await stat(old).then(() => true, () => false)) {
        await rename(old, file);
        changed++;
      } else if (!exists) {
        await writeFile(file, await download(it.url));
        changed++;
      }
    } else if (!prev || !exists || prev.serverSeq !== it.serverSeq) {
      await writeFile(file, await download(it.url));
      if (prev && prev.relativePath !== it.relativePath) await rm(join(target, ...prev.relativePath.split('/')), { force: true });
      changed++;
    }
    next[it.documentId] = { relativePath: it.relativePath, serverSeq: it.serverSeq };
  }
  for (const [id, prev] of Object.entries(manifest)) {
    if (!next[id]) {
      await rm(join(target, ...prev.relativePath.split('/')), { force: true });
      changed++;
    }
  }
  await writeFile(manifestPath, JSON.stringify(next, null, 2));
  return { path: target, count: changed };
}

let watcher: FSWatcher | null = null;

/** Scan-to-Folder: meldet neue PDF/JPG-Dateien und verschiebt sie danach nach '_importiert'. */
export function watchFolder(path: string | null, onFile: (f: { name: string; bytes: Uint8Array; isPdf: boolean }) => void) {
  void watcher?.close();
  watcher = null;
  if (!path) return;
  watcher = watch(path, {
    ignoreInitial: false,
    depth: 0,
    ignored: (p) => p.includes('_importiert'),
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 250 },
  });
  watcher.on('add', async (file) => {
    if (!/\.(pdf|jpe?g)$/i.test(file)) return;
    const bytes = new Uint8Array(await readFile(file));
    onFile({ name: basename(file), bytes, isPdf: /\.pdf$/i.test(file) });
    const doneDir = join(path, '_importiert');
    await mkdir(doneDir, { recursive: true });
    await rename(file, join(doneDir, `${Date.now()}_${basename(file)}`));
  });
}
