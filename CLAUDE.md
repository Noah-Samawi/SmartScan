# Hinweise für KI-Assistenten (Claude Code, Cursor)

- Sprache der Oberfläche und Kommentare: Deutsch.
- Alles ist TypeScript. Paketmanager: pnpm (Workspaces). Keine neuen Sprachen/Toolchains einführen.
- Logik ohne UI gehört nach `packages/core` und bekommt einen Vitest-Test in `packages/core/test`.
- `rules.ts` und `path.ts` in `packages/core` dürfen keine Imports haben (werden nach Deno kopiert, `pnpm shared`).
- Datenbankänderungen nur als neue Datei in `supabase/migrations/` (nie alte Migrationen ändern). RLS: `owner_id = auth.uid()`.
- Schwellen der Auto-Ablage nie hart codieren: `AUTO_FILE_THRESHOLD`, `REVIEW_THRESHOLD`.
- Vor dem Abschluss: `pnpm test && pnpm typecheck && pnpm build`.
