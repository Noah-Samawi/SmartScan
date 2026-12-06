// Einmalige Einrichtung: `node scripts/setup.mjs` (oder `pnpm run setup`)
// Prüft Node/pnpm, legt .env an, installiert Pakete, prüft Tests. Läuft auf Windows, macOS und Linux.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';

const sh = (cmd) => execSync(cmd, { stdio: 'inherit' });
const has = (cmd) => {
  try {
    execSync(`${cmd} --version`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`Node ${process.versions.node} ist zu alt. Bitte Node 22 oder neuer installieren: https://nodejs.org`);
  process.exit(1);
}
if (!has('pnpm')) {
  console.log('pnpm fehlt, aktiviere es über corepack …');
  sh('corepack enable');
}
if (!existsSync('.env')) {
  copyFileSync('.env.example', '.env');
  console.log('.env angelegt. Bitte VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY und OPENAI_API_KEY eintragen.');
}
sh('pnpm install');
sh('pnpm shared');
sh('pnpm test');
sh('pnpm typecheck');

console.log(`
Fertig. Nächste Schritte:
  1. Supabase: Projekt anlegen (supabase.com) ODER lokal mit Docker: pnpm db:start
  2. Datenbank:  npx supabase link --project-ref <ref>  &&  npx supabase db push
  3. KI-Schlüssel: npx supabase secrets set --env-file .env
  4. Edge Function: pnpm functions:deploy
  5. App starten: pnpm dev          (Desktop)
                  pnpm dev:mobile   (im Browser; Handy: pnpm --filter @smartscan/mobile android|ios)
`);
