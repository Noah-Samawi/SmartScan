// Kopiert abhängigkeitsfreie Logik aus packages/core nach supabase/functions/_shared,
// damit App und Edge Function (Deno) dieselben Regeln verwenden.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  ['packages/core/src/classify/rules.ts', 'supabase/functions/_shared/rules.ts'],
  ['packages/core/src/folders/path.ts', 'supabase/functions/_shared/path.ts'],
];
mkdirSync(join(root, 'supabase/functions/_shared'), { recursive: true });
for (const [from, to] of files) {
  copyFileSync(join(root, from), join(root, to));
  console.log(`kopiert: ${from} -> ${to}`);
}
