// Bildbearbeitung im Browser: verkleinern, drehen, zuschneiden, Kontrast.
import { detectPage, enhance, fullQuad, outputSize, rotateQuad, warp, type Quad } from '@smartscan/core';

export type Filter = 'color' | 'document';
export interface EditPage {
  id: string;
  blob: Blob;
  url: string;
  width: number;
  height: number;
  quad: Quad;
  filter: Filter;
}

/** Hält den Speicherbedarf auf älteren iPhones klein und reicht für ca. 220 dpi auf A4. */
const MAX_SIDE = 2600;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht gespeichert werden.'))), 'image/jpeg', quality));

async function decode(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // berücksichtigt die Drehung aus der Kamera (EXIF)
    return img;
  } catch {
    throw new Error('Dieses Bild kann nicht gelesen werden. Bitte als JPG oder PNG speichern.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function detectQuad(img: CanvasImageSource, width: number, height: number): Quad {
  const s = Math.min(1, 320 / Math.max(width, height));
  const w = Math.round(width * s), h = Math.round(height * s);
  const { ctx } = canvasOf(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const q = detectPage({ data: ctx.getImageData(0, 0, w, h).data, width: w, height: h });
  return q ? (q.map((p) => ({ x: p.x / s, y: p.y / s })) as Quad) : fullQuad(width, height);
}

/** detect: Blattrand suchen (Fotos). Scanner liefern schon gerade Seiten. */
export async function openPage(source: Blob, detect: boolean): Promise<EditPage> {
  const img = await decode(source);
  const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.round(img.naturalWidth * s), height = Math.round(img.naturalHeight * s);
  const { canvas, ctx } = canvasOf(width, height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await toJpeg(canvas, 0.92);
  return {
    id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), width, height,
    quad: detect ? detectQuad(canvas, width, height) : fullQuad(width, height), filter: 'color',
  };
}

export async function autoCrop(page: EditPage): Promise<EditPage> {
  return { ...page, quad: detectQuad(await decode(page.blob), page.width, page.height) };
}

/** Dreht um 90° im Uhrzeigersinn, die Auswahl dreht mit. */
export async function rotatePage(page: EditPage): Promise<EditPage> {
  const img = await decode(page.blob);
  const { canvas, ctx } = canvasOf(page.height, page.width);
  ctx.translate(page.height, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  const blob = await toJpeg(canvas, 0.95);
  const url = URL.createObjectURL(blob);
  URL.revokeObjectURL(page.url);
  return { ...page, blob, url, width: page.height, height: page.width, quad: rotateQuad(page.quad, page.height) };
}

/** Wendet Zuschnitt und Filter an und liefert die fertige JPEG-Seite. */
export async function renderPage(page: EditPage): Promise<Uint8Array> {
  const img = await decode(page.blob);
  const src = canvasOf(page.width, page.height);
  src.ctx.drawImage(img, 0, 0);
  const { width, height } = outputSize(page.quad);
  const pixels = warp(src.ctx.getImageData(0, 0, page.width, page.height), page.quad, width, height);
  src.canvas.width = 0; // Speicher auf iOS sofort freigeben
  if (page.filter === 'document') enhance(pixels);
  const out = canvasOf(width, height);
  out.ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  return new Uint8Array(await (await toJpeg(out.canvas, 0.85)).arrayBuffer());
}
