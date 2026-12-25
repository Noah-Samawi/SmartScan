// Kopiert die Texterkennung (Tesseract, deutsche Sprachdaten) in die Apps. Läuft vor dev und build.
// So liest die App Dokumente auf dem Gerät, ohne Daten von fremden Servern nachzuladen.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fromUi = createRequire(join(root, 'packages/ui/package.json'));
const tesseract = dirname(fromUi.resolve('tesseract.js/package.json'));
const core = dirname(createRequire(join(tesseract, 'package.json')).resolve('tesseract.js-core/package.json'));
const lang = dirname(fromUi.resolve('@tesseract.js-data/deu/package.json'));
const files = [
  join(tesseract, 'dist/worker.min.js'),
  ...['', '-simd', '-relaxedsimd'].map((v) => join(core, `tesseract-core${v}-lstm.wasm.js`)),
  join(lang, '4.0.0_best_int/deu.traineddata.gz'),
];
for (const target of ['apps/mobile/public/ocr', 'apps/desktop/src/renderer/public/ocr']) {
  const dir = join(root, target);
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    const to = join(dir, f.split(/[\\/]/).pop());
    if (!existsSync(to) || statSync(to).size !== statSync(f).size) copyFileSync(f, to);
  }
}
