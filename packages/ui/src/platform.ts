import type { DownloadItem } from '@smartscan/api';
import type { EsclScanOptions } from '@smartscan/core';

/** Ein gefundener Scanner/MFP (eSCL im Netz, WIA, SANE …). */
export interface ScannerInfo {
  id: string;
  name: string;
  kind: 'escl' | 'wia' | 'sane' | 'ica' | 'twain' | 'wsd';
  address?: string;
}

export interface ExportResult {
  path: string;
  count: number;
}

/**
 * Was die jeweilige Hülle (Electron oder Capacitor) kann.
 * Fehlende Funktionen blendet die Oberfläche einfach aus.
 */
export interface Platform {
  kind: 'desktop' | 'mobile' | 'web';
  listScanners?(): Promise<ScannerInfo[]>;
  scan?(scannerId: string, options: EsclScanOptions): Promise<Uint8Array[]>;
  cameraScan?(): Promise<Uint8Array[]>;
  /** Schreibt die Dateien als Ordnerstruktur oder ZIP auf den Rechner. null = abgebrochen. */
  exportArchive?(items: DownloadItem[], mode: 'folder' | 'zip', suggestedName: string): Promise<ExportResult | null>;
  /** Wählt einen PC-Ordner, der automatisch gespiegelt wird. */
  chooseMirrorFolder?(): Promise<string | null>;
  mirrorArchive?(items: DownloadItem[], target: string): Promise<ExportResult>;
  /** Scan-to-Folder: überwacht einen Ordner, neue Dateien kommen über onFile. */
  chooseWatchFolder?(): Promise<string | null>;
  watchFolder?(path: string | null, onFile: (file: { name: string; bytes: Uint8Array; isPdf: boolean }) => void): () => void;
  printPdf?(url: string): Promise<void>;
  openUrl(url: string): void;
  biometricUnlock?(): Promise<boolean>;
}
