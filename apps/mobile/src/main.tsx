import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { DocumentScanner, ResponseType, ScanDocumentResponseStatus } from '@capgo/capacitor-document-scanner';
import { createDb } from '@smartscan/api';
import { SmartScanApp, type Platform } from '@smartscan/ui';
import '@smartscan/ui/styles.css';

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/^data:[^,]+,/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const native = Capacitor.isNativePlatform();
const platform: Platform = {
  kind: native ? 'mobile' : 'web',
  // Dokumentenscanner des Betriebssystems: VisionKit (iOS) bzw. ML Kit (Android), mit Kantenerkennung
  cameraScan: native
    ? async () => {
        const res = await DocumentScanner.scanDocument({
          responseType: ResponseType.Base64,
          croppedImageQuality: 85,
          maxNumDocuments: 24,
        });
        if (res.status === ScanDocumentResponseStatus.Cancel) return [];
        return (res.scannedImages ?? []).map(base64ToBytes);
      }
    : undefined,
  openUrl: (url) => window.open(url, '_blank'),
};

const db = createDb(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, !native);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SmartScanApp db={db} platform={platform} />
  </StrictMode>,
);
