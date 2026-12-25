import { useEffect, useRef, useState } from 'react';
import { uploadScan } from '@smartscan/api';
import type { EsclScanOptions } from '@smartscan/core';
import { useApp } from '../context';
import type { ScannerInfo } from '../platform';
import { openPage, type EditPage } from '../imaging';
import { Icon } from '../components/Icon';
import { PageEditor } from '../components/PageEditor';

type Kind = Parameters<typeof uploadScan>[1]['sourceKind'];

export function ScanPage() {
  const { db, platform, archive, recognize } = useApp();
  const [scanners, setScanners] = useState<ScannerInfo[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState('');
  const [opts, setOpts] = useState<EsclScanOptions>({ source: 'Platen', duplex: false, resolution: 300, colorMode: 'RGB24' });
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState<EditPage[]>([]);
  const kind = useRef<Kind>('file_upload');
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const urls = useRef(pages);
  urls.current = pages;
  useEffect(() => () => urls.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  async function search() {
    if (!platform.listScanners) return;
    setSearching(true);
    try {
      const list = await platform.listScanners();
      setScanners(list);
      setSelected((s) => (list.some((l) => l.id === s) ? s : list[0]?.id ?? ''));
    } finally {
      setSearching(false);
    }
  }
  useEffect(() => {
    void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(input: { pages?: Uint8Array[]; pdf?: Uint8Array }) {
    setStatus('Lade hoch …');
    const res = await uploadScan(db, { ...input, sourceKind: kind.current });
    await archive.reload();
    if (res.duplicate) return setStatus('Dieses Dokument ist schon im Archiv.');
    setStatus('Gespeichert. Text wird gelesen und der Ordner gesucht …');
    void recognize(res.documentId).then(() => setStatus(null));
  }

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(true);
    setStatus(label);
    try {
      await fn();
    } catch (e) {
      setStatus(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function edit(images: Blob[], source: Kind, detect: boolean) {
    kind.current = source;
    const opened: EditPage[] = [];
    for (const b of images) opened.push(await openPage(b, detect));
    setPages((p) => [...p, ...opened]);
    setStatus(null);
  }

  const toBlobs = (list: Uint8Array[]) => list.map((b) => new Blob([b as BlobPart], { type: 'image/jpeg' }));

  const takePhoto = () => {
    if (!platform.cameraScan) return camera.current?.click();
    // Der Scanner des Betriebssystems schneidet schon zu
    void run('Öffne Kamera …', async () => edit(toBlobs(await platform.cameraScan!()), 'mobile_camera', false));
  };

  function onFiles(input: HTMLInputElement, source: Kind) {
    const list = [...(input.files ?? [])];
    input.value = ''; // dieselbe Datei darf erneut gewählt werden
    if (list.length === 0) return;
    void run('Öffne …', async () => {
      const pdfs = list.filter((f) => f.type === 'application/pdf');
      const images = list.filter((f) => f.type !== 'application/pdf');
      kind.current = 'file_upload';
      for (const f of pdfs) await save({ pdf: new Uint8Array(await f.arrayBuffer()) });
      if (images.length > 0) await edit(images, source, true);
    });
  }

  const hasCamera = platform.kind !== 'desktop';
  return (
    <>
      <h1>Scannen</h1>
      <div className="scan-actions">
        {hasCamera && (
          <button className="primary big" disabled={busy} onClick={takePhoto}>
            <Icon name="camera" size={28} /><span>Foto aufnehmen</span>
          </button>
        )}
        <button className="big" disabled={busy} onClick={() => files.current?.click()}>
          <Icon name="image" size={28} /><span>Foto oder PDF wählen</span>
        </button>
      </div>
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={(e) => onFiles(e.target, 'mobile_camera')} />
      <input ref={files} hidden type="file" accept="image/*,application/pdf" multiple onChange={(e) => onFiles(e.target, 'file_upload')} />
      {status && <div className="card status" role="status">{status}</div>}
      {platform.listScanners && (
        <div className="card">
          <div className="title">Drucker / Scanner</div>
          <div className="toolbar">
            <select aria-label="Scanner" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {scanners.length === 0 && <option value="">Kein Scanner gefunden</option>}
              {scanners.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.kind.toUpperCase()})</option>)}
            </select>
            <button onClick={() => void search()} disabled={searching}>{searching ? 'Suche …' : 'Scanner suchen'}</button>
          </div>
          {!searching && scanners.length === 0 && (
            <div className="meta">Der Drucker muss eingeschaltet und im selben WLAN wie dieser Computer sein.</div>
          )}
          <div className="toolbar">
            <select aria-label="Papierquelle" value={opts.source} onChange={(e) => setOpts({ ...opts, source: e.target.value as 'Platen' | 'Feeder', duplex: false })}>
              <option value="Platen">Glas (eine Seite)</option>
              <option value="Feeder">Einzug (mehrere Seiten)</option>
            </select>
            <label className="row">
              <input type="checkbox" checked={opts.duplex} disabled={opts.source !== 'Feeder'} onChange={(e) => setOpts({ ...opts, duplex: e.target.checked })} /> Beidseitig
            </label>
            <select aria-label="Auflösung" value={opts.resolution} onChange={(e) => setOpts({ ...opts, resolution: Number(e.target.value) })}>
              <option value={200}>200 dpi</option>
              <option value={300}>300 dpi</option>
            </select>
            <select aria-label="Farbe" value={opts.colorMode} onChange={(e) => setOpts({ ...opts, colorMode: e.target.value as EsclScanOptions['colorMode'] })}>
              <option value="RGB24">Farbe</option>
              <option value="Grayscale8">Graustufen</option>
            </select>
            <button className="primary" disabled={!selected || busy}
              onClick={() => void run('Scanne …', async () => {
                const scanned = await platform.scan!(selected, opts);
                await edit(toBlobs(scanned), scanners.find((s) => s.id === selected)?.kind ?? 'escl', false);
              })}>
              Jetzt scannen
            </button>
          </div>
        </div>
      )}
      {pages.length > 0 && (
        <PageEditor
          pages={pages}
          onChange={setPages}
          onAdd={() => (kind.current === 'mobile_camera' ? takePhoto() : files.current?.click())}
          onCancel={() => {
            pages.forEach((p) => URL.revokeObjectURL(p.url));
            setPages([]);
            setStatus(null);
          }}
          onSave={async (jpegs) => {
            await save({ pages: jpegs });
            pages.forEach((p) => URL.revokeObjectURL(p.url));
            setPages([]);
          }}
        />
      )}
    </>
  );
}
