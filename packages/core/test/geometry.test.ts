import { describe, expect, it } from 'vitest';
import { detectPage, fullQuad, isConvex, outputSize, rotateQuad, warp, type Pixels, type Quad } from '../src';

function image(w: number, h: number, color: (x: number, y: number) => number): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = color(x, y);
    data[o + 3] = 255;
  }
  return { data, width: w, height: h };
}
const inside = (q: Quad, x: number, y: number) =>
  q.every((a, i) => { const b = q[(i + 1) % 4]!; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });

describe('Zuschneiden', () => {
  const sheet: Quad = [{ x: 40, y: 30 }, { x: 160, y: 45 }, { x: 150, y: 250 }, { x: 25, y: 235 }];

  it('findet ein schräges Blatt mit Schrift auf dunklem Tisch', () => {
    const q = detectPage(image(200, 280, (x, y) => (inside(sheet, x, y) ? (y % 12 < 2 && x > 60 && x < 130 ? 40 : 235) : 60)));
    expect(q).not.toBeNull();
    q!.forEach((p, i) => expect(Math.hypot(p.x - sheet[i]!.x, p.y - sheet[i]!.y)).toBeLessThan(5));
  });
  it('erfindet kein Blatt, wenn das Bild gleichmäßig hell ist', () => {
    expect(detectPage(image(100, 140, (x) => 230 + (x % 3)))).toBeNull();
  });
  it('zieht das Blatt gerade: innen nur Blattfarbe', () => {
    const img = image(200, 280, (x, y) => (inside(sheet, x, y) ? 235 : 60));
    const { width, height } = outputSize(sheet);
    const out = warp(img, sheet, width, height);
    let dark = 0;
    for (let y = 4; y < height - 4; y++) for (let x = 4; x < width - 4; x++) if (out[(y * width + x) * 4]! < 200) dark++;
    expect(dark).toBe(0);
  });
  it('lässt das Bild bei voller Auswahl unverändert', () => {
    const img = image(20, 30, (x, y) => x * 5 + y);
    expect([...warp(img, fullQuad(20, 30), 20, 30)]).toEqual([...img.data]);
  });
  it('dreht die Ecken mit; viermal ergibt wieder das Original', () => {
    let q = sheet;
    for (const h of [280, 200, 280, 200]) q = rotateQuad(q, h);
    expect(q).toEqual(sheet);
    expect(rotateQuad(fullQuad(200, 280), 280)).toEqual(fullQuad(280, 200));
  });
  it('erkennt gekreuzte Ecken und begrenzt die Größe', () => {
    expect(isConvex([sheet[1], sheet[0], sheet[2], sheet[3]])).toBe(false);
    expect(outputSize(fullQuad(3000, 6000), 2400)).toEqual({ width: 1200, height: 2400 });
  });
});
