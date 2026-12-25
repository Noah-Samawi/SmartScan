// Geometrie für das Zuschneiden: Blatt im Foto finden und gerade ziehen. Ohne DOM, damit testbar.

export interface Point { x: number; y: number }
/** Ecken im Uhrzeigersinn: oben links, oben rechts, unten rechts, unten links. */
export type Quad = [Point, Point, Point, Point];
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

export const fullQuad = (w: number, h: number): Quad => [
  { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h },
];

export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) a += q[i]!.x * q[(i + 1) % 4]!.y - q[(i + 1) % 4]!.x * q[i]!.y;
  return Math.abs(a) / 2;
}

/** Wahr, wenn sich die Kanten nicht kreuzen und das Viereck nicht eingedrückt ist. */
export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!, c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross === 0 || (sign !== 0 && Math.sign(cross) !== sign)) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Größe des geradegezogenen Blatts, begrenzt auf maxSide Pixel an der langen Kante. */
export function outputSize(q: Quad, maxSide = 2400): { width: number; height: number } {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = Math.max(d(q[0], q[1]), d(q[3], q[2]));
  const h = Math.max(d(q[0], q[3]), d(q[1], q[2]));
  const s = Math.min(1, maxSide / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Projektive Abbildung vom Einheitsquadrat auf das Viereck (Heckbert). */
function squareToQuad(q: Quad): [number, number, number, number, number, number, number, number] {
  const [a, b, c, d] = q;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = det === 0 ? 0 : (sx * dy2 - dx2 * sy) / det;
  const h = det === 0 ? 0 : (dx1 * sy - sx * dy1) / det;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h];
}

/** Schneidet das Viereck aus und zieht es zu einem Rechteck gerade (bilinear). */
export function warp(src: Pixels, q: Quad, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const [a, b, c, d, e, f, g, h] = squareToQuad(q);
  const out = new Uint8ClampedArray(width * height * 4);
  const { data, width: sw, height: sh } = src;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const w = g * u + h * v + 1;
      const px = Math.min(sw - 1, Math.max(0, (a * u + b * v + c) / w - 0.5));
      const py = Math.min(sh - 1, Math.max(0, (d * u + e * v + f) / w - 0.5));
      const x0 = px | 0, y0 = py | 0;
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const fx = px - x0, fy = py - y0;
      const p00 = (y0 * sw + x0) * 4, p10 = (y0 * sw + x1) * 4, p01 = (y1 * sw + x0) * 4, p11 = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = data[p00 + k]! * (1 - fx) + data[p10 + k]! * fx;
        const bottom = data[p01 + k]! * (1 - fx) + data[p11 + k]! * fx;
        out[o + k] = top * (1 - fy) + bottom * fy;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Dreht Ecken mit, wenn das Bild um 90° im Uhrzeigersinn gedreht wird (height = alte Bildhöhe). */
export function rotateQuad(q: Quad, height: number): Quad {
  const r = q.map((p) => ({ x: height - p.y, y: p.x }));
  return [r[3]!, r[0]!, r[1]!, r[2]!];
}

/**
 * Sucht ein helles Blatt auf dunklerem Grund. Für ein verkleinertes Bild gedacht (ca. 300 px).
 * null = nichts Eindeutiges gefunden, dann gilt das ganze Bild.
 */
export function detectPage(img: Pixels): Quad | null {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const gray = new Uint8Array(n);
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < n; i++) {
    const v = (data[i * 4]! * 77 + data[i * 4 + 1]! * 150 + data[i * 4 + 2]! * 29) >> 8;
    gray[i] = v;
    hist[v]!++;
  }
  // Schwelle nach Otsu
  let total = 0;
  for (let i = 0; i < 256; i++) total += i * hist[i]!;
  let sumB = 0, nB = 0, best = 0, threshold = 127, contrast = 0;
  for (let i = 0; i < 256; i++) {
    nB += hist[i]!;
    if (nB === 0) continue;
    if (nB === n) break;
    sumB += i * hist[i]!;
    const diff = (total - sumB) / (n - nB) - sumB / nB;
    const between = nB * (n - nB) * diff * diff;
    if (between > best) { best = between; threshold = i; contrast = diff; }
  }
  if (contrast < 35) return null;

  // Größte zusammenhängende helle Fläche
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let bestSize = 0;
  let quad: Quad | null = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || gray[s]! <= threshold) continue;
    let sp = 0, size = 0;
    stack[sp++] = s;
    seen[s] = 1;
    let tl = s, tr = s, br = s, bl = s;
    const sum = (i: number) => (i % w) + ((i / w) | 0);
    const dif = (i: number) => (i % w) - ((i / w) | 0);
    while (sp > 0) {
      const i = stack[--sp]!;
      size++;
      if (sum(i) < sum(tl)) tl = i;
      if (sum(i) > sum(br)) br = i;
      if (dif(i) > dif(tr)) tr = i;
      if (dif(i) < dif(bl)) bl = i;
      const x = i % w;
      const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of next) {
        if (j >= 0 && j < n && !seen[j] && gray[j]! > threshold) { seen[j] = 1; stack[sp++] = j; }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      const p = (i: number, ox: number, oy: number): Point => ({ x: (i % w) + ox, y: ((i / w) | 0) + oy });
      quad = [p(tl, 0, 0), p(tr, 1, 0), p(br, 1, 1), p(bl, 0, 1)];
    }
  }
  if (!quad || !isConvex(quad)) return null;
  const area = quadArea(quad);
  if (area < n * 0.15 || area > n * 0.97) return null;
  // Fläche muss das Viereck gut füllen (Schrift macht Löcher), sonst war es kein Blatt
  if (bestSize < area * 0.6 || bestSize > area * 1.15) return null;
  return quad;
}

/** Macht aus einem Foto ein Dokument: Graustufen, heller Hintergrund, kräftige Schrift. Ändert die Pixel direkt. */
export function enhance(data: Uint8ClampedArray): void {
  const hist = new Array<number>(256).fill(0);
  const n = data.length / 4;
  for (let i = 0; i < n; i++) {
    const v = (data[i * 4]! * 77 + data[i * 4 + 1]! * 150 + data[i * 4 + 2]! * 29) >> 8;
    data[i * 4] = v;
    hist[v]!++;
  }
  const percentile = (p: number) => {
    let sum = 0;
    for (let i = 0; i < 256; i++) if ((sum += hist[i]!) >= n * p) return i;
    return 255;
  };
  // Der größte Teil einer Seite ist Papier: ab dem Median gilt alles als weiß
  const low = percentile(0.01);
  const high = Math.max(low + 30, percentile(0.5) * 0.95);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    data[o] = data[o + 1] = data[o + 2] = ((data[o]! - low) * 255) / (high - low);
  }
}
