import { useEffect, useState } from 'react';
import { uploadScan } from '@smartscan/api';
import type { EsclScanOptions } from '@smartscan/core';
import { useApp } from '../context';
import type { ScannerInfo } from '../platform';

export function ScanPage() {
  const { db, platform, notify, archive } = useApp();
  const [scanners, setScanners] = useState<ScannerInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState('');
  const [opts, setOpts] = useState<EsclScanOptions>({ source: 'Feeder', duplex: true, resolution: 300, colorMode: 'RGB24' });
  const [status, setStatus] = useState<string | null>(null);

  async function search() {
    if (!platform.listScanners) return;
    setSearching(true);
    try {
      const list = await platform.listScanners();
      setScanners(list);
      if (!selected && list[0]) setSelected(list[0].id);
    } finally {
      setSearching(false);
    }
  }
  useEffect(() => {
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload(pages: Uint8Array[], kind: Parameters<typeof uploadScan>[1]['sourceKind'], pdf?: Uint8Array) {
    setStatus('Lade hoch …');
    const res = await uploadScan(db, { pages, pdf, sourceKind: kind });
    setStatus(res.duplicate ? 'Dieses Dokument ist schon im Archiv.' : 'Hochgeladen. Die KI erkennt und sortiert den Brief jetzt.');
    await archive.reload();
  }

  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setStatus(`Fehler: ${msg}`);
      notify(`Fehler: ${msg}`);
    }
  }

  return (
    <>
      <h1>Scannen</h1>
      {platform.listScanners && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="toolbar">
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {scanners.length === 0 && <option value="">Kein Scanner gefunden</option>}
              {scanners.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.kind.toUpperCase()})</option>
              ))}
            </select>
            <button onClick={() => void search()} disabled={searching}>{searching ? 'Suche …' : 'Scanner suchen'}</button>
          </div>
          <div className="toolbar">
            <select value={opts.source} onChange={(e) => setOpts({ ...opts, source: e.target.value as 'Platen' | 'Feeder' })}>
              <option value="Feeder">Einzug (mehrere Seiten)</option>
              <option value="Platen">Glas (eine Seite)</option>
            </select>
            <label className="row">
              <input type="checkbox" checked={opts.duplex} onChange={(e) => setOpts({ ...opts, duplex: e.target.checked })} /> Duplex
            </label>
            <select value={opts.resolution} onChange={(e) => setOpts({ ...opts, resolution: Number(e.target.value) })}>
              <option value={200}>200 dpi</option>
              <option value={300}>300 dpi</option>
            </select>
            <select value={opts.colorMode} onChange={(e) => setOpts({ ...opts, colorMode: e.target.value as EsclScanOptions['colorMode'] })}>
              <option value="RGB24">Farbe</option>
              <option value="Grayscale8">Graustufen</option>
            </select>
            <button
              className="primary"
              disabled={!selected}
              onClick={() =>
                void run(async () => {
                  setStatus('Scanne …');
                  const pages = await platform.scan!(selected, opts);
                  const kind = scanners.find((s) => s.id === selected)?.kind ?? 'escl';
                  await upload(pages, kind);
                })
              }
            >
              Jetzt scannen
            </button>
          </div>
        </div>
      )}
      <div className="toolbar">
        {platform.cameraScan && (
          <button
            className="primary"
            onClick={() =>
              void run(async () => {
                const pages = await platform.cameraScan!();
                if (pages.length > 0) await upload(pages, 'mobile_camera');
              })
            }
          >
            Mit Kamera scannen
          </button>
        )}
        <label className="row">
          <span>Datei importieren (PDF, JPG):</span>
          <input
            type="file"
            accept="application/pdf,image/jpeg"
            multiple
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              void run(async () => {
                for (const f of files) {
                  const bytes = new Uint8Array(await f.arrayBuffer());
                  if (f.type === 'application/pdf') await upload([], 'file_upload', bytes);
                  else await upload([bytes], 'file_upload');
                }
              });
            }}
          />
        </label>
      </div>
      {status && <div className="card">{status}</div>}
    </>
  );
}
