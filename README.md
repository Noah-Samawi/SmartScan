# SmartScan DMS

Briefe scannen, automatisch erkennen und in Ordner sortieren, per Klick als echte Ordnerstruktur oder ZIP auf den PC holen.
Eine React-Oberfläche für Windows, macOS, Linux (Electron) sowie iOS und Android (Capacitor). Backend: Supabase.

## Schnellstart

```bash
node scripts/setup.mjs   # einmalig: .env anlegen, Pakete installieren, Tests
pnpm dev                 # Desktop-App starten
```

Anleitung für den Mac: [docs/ANLEITUNG-MAC.md](docs/ANLEITUNG-MAC.md).

Voraussetzungen: Node 22+, pnpm (wird per corepack aktiviert). Für die Handy-Apps zusätzlich Android Studio bzw. Xcode.
Für die lokale Datenbank optional Docker (`pnpm db:start`), sonst ein Supabase-Projekt in der Cloud.

## Kern-Workflow

1. **Scannen** – WLAN-Scanner/MFP über eSCL (HP, Brother, Canon, Epson, Kyocera …), Windows über WIA, Linux über SANE,
   Scan-to-Folder (überwachter Ordner), Handykamera mit Kantenerkennung, oder Datei-Import (PDF/JPG).
2. **Bearbeiten** – Blattrand wird automatisch gesucht; Ecken ziehen, drehen, Dokument-Filter, Seiten ergänzen.
3. **Erkennen** – Edge Function `process-document` schickt die Seiten an eine Cloud-Vision-KI und liest
   Volltext, Absender, Betreff, Dokumenttyp, Datum, Fälligkeit, Betrag, IBAN und Aktenzeichen.
   Ist OpenAI nicht verfügbar (kein Guthaben, Störung), liest die App den Text selbst auf dem Gerät (Tesseract) und die Regeln ordnen ein.
4. **Einordnen** – Regeln (z. B. „Mahnung“ schlägt „Rechnung“), KI-Kategorie und Embedding-Ähnlichkeit (pgvector).
   Ordner nach Muster der Kategorie, z. B. `Bank/Sparkasse`, `Gesundheit/AOK`. Ähnliche Briefe landen immer wieder im selben Ordner.
   - Sicherheit ≥ 0,85 → automatisch abgelegt (`filed`)
   - 0,70 bis 0,85 → Vorschlag, kurz bestätigen („Zu prüfen“)
   - darunter → bleibt im Eingang
   Die Schwellen stehen in `.env` (`AUTO_FILE_THRESHOLD`, `REVIEW_THRESHOLD`).
   Gleicher Absender und gleiche Kategorie → gleicher Ordner wie beim letzten Mal, auch nach Umbenennen.
5. **Aufräumen** – Ordner und Dateien umbenennen, Dokumente verschieben. Jede Korrektur verbessert die Zuordnung.
6. **Herunterladen** – pro Ordner oder alles: „Als Ordner“ / „Als ZIP“. Optional spiegelt die Desktop-App das Archiv
   automatisch in einen PC-Ordner (Einstellungen).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `packages/core` | Reine TypeScript-Logik: eSCL-Client, Regeln, Ordner-/Dateinamen, Exportplan, PDF aus Bildern. Mit Tests. |
| `packages/api` | Supabase-Zugriff: Upload, Listen, Verschieben, Umbenennen, Export-Links, Realtime. |
| `packages/ui` | React-Oberfläche (Dokumente, Zu prüfen, Ordner, Scannen, Absender, Ausgaben, Einstellungen). |
| `apps/desktop` | Electron: Scanner-Suche und Scan, Export als Ordner/ZIP, PC-Ordner-Spiegel, Scan-to-Folder, Drucken. |
| `apps/mobile` | Capacitor: Dokumentenscanner (VisionKit / ML Kit). |
| `supabase/migrations` | Datenbankschema (pgvector, RLS, Realtime, Storage) und Workflow-Funktionen. |
| `supabase/functions` | Edge Function `process-document` (KI-Erkennung und Ablage). |

`packages/core/src/classify/rules.ts` und `folders/path.ts` werden mit `pnpm shared` nach `supabase/functions/_shared/`
kopiert, damit App und Edge Function dieselben Regeln nutzen. Nach Änderungen dort `pnpm shared` ausführen.

## Befehle

| Befehl | Zweck |
| --- | --- |
| `pnpm dev` | Desktop-App mit Hot Reload |
| `pnpm dev:mobile` | Oberfläche im Browser (ohne Kamera) |
| `pnpm --filter @smartscan/mobile android` / `ios` | Handy-App bauen und in Android Studio/Xcode öffnen (vorher einmal `npx cap add android` bzw. `ios` im Ordner `apps/mobile`) |
| `pnpm test` | Unit-Tests |
| `pnpm typecheck` | Typprüfung aller Pakete |
| `pnpm build` | Alles bauen |
| `pnpm --filter @smartscan/desktop dist` | Installer (exe/dmg/AppImage) |
| `pnpm db:start` / `pnpm db:reset` | Lokales Supabase (Docker) |
| `pnpm functions:serve` / `functions:deploy` | Edge Function lokal / deployen |

## Noch offen

- Scanner-Suche auf dem Handy (mDNS-Plugin); bis dahin scannt das Handy per Kamera.
- ICA (macOS) und TWAIN; der Mac scannt bis dahin über eSCL (WLAN) oder SANE.
- Face ID / Touch ID auf dem Handy (die PIN-Sperre ist schon da).
- Eigener E-Mail-Versand (SMTP) in Supabase: nötig, damit fremde Nutzer Bestätigungs- und Passwort-Mails bekommen.
- Konto in der App löschen.
- Offline-Datenbank (PowerSync), ZIP mit Passwort.
