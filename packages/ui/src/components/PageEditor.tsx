import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { fullQuad, isConvex, type Quad } from '@smartscan/core';
import { autoCrop, renderPage, rotatePage, type EditPage } from '../imaging';
import { Icon } from './Icon';

const CORNERS = ['Ecke oben links', 'Ecke oben rechts', 'Ecke unten rechts', 'Ecke unten links'];

/** Seiten vor dem Speichern zuschneiden, drehen, aufhellen, löschen oder ergänzen. */
export function PageEditor({ pages, onChange, onAdd, onCancel, onSave }: {
  pages: EditPage[];
  onChange: (pages: EditPage[]) => void;
  /** Weitere Seite aufnehmen; fehlt, wenn die Quelle das nicht kann. */
  onAdd?: () => void;
  onCancel: () => void;
  onSave: (pages: Uint8Array[]) => Promise<void>;
}) {
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const count = useRef(pages.length);
  const stage = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const page = pages[Math.min(index, pages.length - 1)];

  // Neu aufgenommene Seite gleich zeigen
  useEffect(() => {
    if (pages.length > count.current) setIndex(pages.length - 1);
    count.current = pages.length;
  }, [pages.length]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!page) return null;
  const pad = 24; // Platz, damit Ecken am Bildrand greifbar bleiben
  const scale = Math.max(0.01, Math.min((box.width - pad * 2) / page.width, (box.height - pad * 2) / page.height));
  const w = page.width * scale, h = page.height * scale;

  const replace = (next: EditPage) => onChange(pages.map((p) => (p.id === next.id ? next : p)));
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function moveCorner(i: number, x: number, y: number) {
    const quad = page!.quad.map((p, k) =>
      k === i ? { x: Math.min(page!.width, Math.max(0, x)), y: Math.min(page!.height, Math.max(0, y)) } : p) as Quad;
    if (isConvex(quad)) replace({ ...page!, quad });
  }
  function drag(i: number, e: PointerEvent<HTMLButtonElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.parentElement!.getBoundingClientRect();
    moveCorner(i, (e.clientX - r.left) / scale, (e.clientY - r.top) / scale);
  }

  const tool = (icon: Parameters<typeof Icon>[0]['name'], label: string, onClick: () => void, active = false) => (
    <button type="button" className={`tool ${active ? 'active' : ''}`} disabled={busy !== null} onClick={onClick}>
      <Icon name={icon} /><span>{label}</span>
    </button>
  );

  return (
    <div className="editor" role="dialog" aria-modal="true" aria-label="Scan bearbeiten">
      <header>
        <button type="button" disabled={busy !== null} onClick={onCancel}>Abbrechen</button>
        <strong>Seite {pages.indexOf(page) + 1} von {pages.length}</strong>
        <button type="button" className="primary" disabled={busy !== null}
          onClick={() => void run('Speichere …', async () => {
            const out: Uint8Array[] = [];
            for (const p of pages) out.push(await renderPage(p)); // nacheinander, schont den Speicher
            await onSave(out);
          })}>
          Speichern
        </button>
      </header>
      <div className="stage" ref={stage}>
        {box.width > 0 && (
          <div className="sheet-image" style={{ width: w, height: h }}>
            <img src={page.url} alt="" draggable={false} className={page.filter} />
            <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
              <path fillRule="evenodd" className="shade"
                d={`M0 0H${w}V${h}H0Z M${page.quad.map((p) => `${p.x * scale} ${p.y * scale}`).join('L')}Z`} />
              <polygon points={page.quad.map((p) => `${p.x * scale},${p.y * scale}`).join(' ')} />
            </svg>
            {page.quad.map((p, i) => (
              <button key={i} type="button" className="corner" aria-label={`${CORNERS[i]} verschieben`}
                style={{ left: p.x * scale, top: p.y * scale }}
                onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={(e) => drag(i, e)}
                onKeyDown={(e) => {
                  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                  if (!d) return;
                  e.preventDefault();
                  moveCorner(i, p.x + (d[0]! * 4) / scale, p.y + (d[1]! * 4) / scale);
                }} />
            ))}
          </div>
        )}
        {busy && <div className="busy">{busy}</div>}
      </div>
      {error && <div className="error editor-error" role="alert">{error}</div>}
      <div className="strip">
        {pages.length > 1 && pages.map((p, i) => (
          <button key={p.id} type="button" className={p.id === page.id ? 'active' : ''} aria-label={`Seite ${i + 1}`} onClick={() => setIndex(i)}>
            <img src={p.url} alt="" />
          </button>
        ))}
      </div>
      <footer>
        {tool('rotate', 'Drehen', () => void run('Drehe …', async () => replace(await rotatePage(page))))}
        {tool('crop', 'Auto-Rand', () => void run('Suche Rand …', async () => replace(await autoCrop(page))))}
        {tool('full', 'Ganzes Bild', () => replace({ ...page, quad: fullQuad(page.width, page.height) }))}
        {tool('contrast', 'Dokument', () => replace({ ...page, filter: page.filter === 'document' ? 'color' : 'document' }), page.filter === 'document')}
        {onAdd && tool('plus', 'Seite', onAdd)}
        {tool('trash', 'Entfernen', () => {
          URL.revokeObjectURL(page.url);
          if (pages.length === 1) return onCancel();
          setIndex(Math.max(0, pages.indexOf(page) - 1));
          onChange(pages.filter((p) => p.id !== page.id));
        })}
      </footer>
    </div>
  );
}
