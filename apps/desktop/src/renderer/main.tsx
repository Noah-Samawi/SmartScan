import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createDb } from '@smartscan/api';
import { SmartScanApp, type Platform } from '@smartscan/ui';
import '@smartscan/ui/styles.css';
import type { DesktopApi } from '../preload';

declare global {
  interface Window {
    smartscan: DesktopApi;
  }
}

const bridge = window.smartscan;
const platform: Platform = {
  kind: 'desktop',
  listScanners: bridge.listScanners,
  scan: bridge.scan,
  exportArchive: bridge.exportArchive,
  chooseMirrorFolder: bridge.chooseMirrorFolder,
  mirrorArchive: bridge.mirrorArchive,
  chooseWatchFolder: bridge.chooseWatchFolder,
  watchFolder: (path, onFile) => bridge.watchFolder(path, onFile as (f: unknown) => void),
  printPdf: bridge.printPdf,
  openUrl: (url) => void bridge.openUrl(url),
};

const db = createDb(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SmartScanApp db={db} platform={platform} />
  </StrictMode>,
);
