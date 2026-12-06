# Dokumentation

- `ANLEITUNG-MAC.md` – Schritt für Schritt: Cursor, Supabase, API-Schlüssel, Starten.
- `schema.sql`, `queries.sql` – Datenbankschema v1.0 und Beispielabfragen zum Nachlesen.
  Maßgeblich für die Datenbank sind die Dateien in `supabase/migrations/` (`pnpm`/`supabase db push` nutzt nur diese).
  Hinweis: Beispielabfrage 7 in `queries.sql` läuft so nicht (pgvector kennt kein Vektor × Zahl);
  die korrekte Fassung steht in `supabase/migrations/20261206170100_workflow.sql` (`update_folder_centroid`).
