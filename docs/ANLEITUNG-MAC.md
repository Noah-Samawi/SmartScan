# SmartScan DMS auf dem Mac starten

Dauer: etwa 20 Minuten. Du brauchst ein Supabase-Konto und einen OpenAI-API-Schlüssel.

## 1. Programme installieren (einmalig)

1. **Node.js 22 oder neuer** (LTS) von https://nodejs.org herunterladen und installieren.
2. **Cursor** von https://cursor.com installieren.
3. Im Terminal einmal `sudo corepack enable` ausführen (aktiviert pnpm, fragt nach deinem Mac-Passwort).

## 2. Projekt öffnen

1. `smartscan-dms.zip` herunterladen und per Doppelklick entpacken. Den Ordner `smartscan-dms` auf den Schreibtisch legen.
2. In Cursor: **File → Open Folder…** → `smartscan-dms` wählen.
3. Terminal in Cursor öffnen: **Terminal → New Terminal** (oder Ctrl + `).
4. Ausführen:
   ```bash
   node scripts/setup.mjs
   ```
   Das legt `.env` an, installiert alle Pakete und lässt die Tests laufen.

## 3. Supabase-Projekt anlegen

1. Auf https://supabase.com anmelden → **New project**. Region: **Central EU (Frankfurt)**. Datenbank-Passwort notieren.
2. **Project Settings → API** (bzw. **API Keys**): die **Project URL** und den **anon / publishable key** kopieren.
3. In Cursor die Datei `.env` öffnen und eintragen:
   ```
   VITE_SUPABASE_URL=https://<dein-projekt>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```
   Den `service_role`-Schlüssel nie in die `.env` der App schreiben.
4. Für den schnellen Start: **Authentication → Sign In / Providers → Email** → „Confirm email“ ausschalten. Sonst musst du nach dem Registrieren die Bestätigungs-Mail anklicken.

## 4. OpenAI-Schlüssel

1. Auf https://platform.openai.com → **API keys** → **Create new secret key**.
2. In `.env` eintragen: `OPENAI_API_KEY=sk-...`
   Über die API werden deine Daten standardmäßig nicht zum Training genutzt.
3. Optional das Modell ändern: `OPENAI_VISION_MODEL=` (muss Bilder verstehen).

## 5. Datenbank und KI-Funktion hochladen

Im Cursor-Terminal nacheinander:

```bash
npx supabase login                                  # öffnet den Browser
npx supabase link --project-ref <ref>               # <ref> = der Teil vor .supabase.co in deiner URL
npx supabase db push                                # legt Tabellen, Ordner-Funktionen und Speicher an
npx supabase secrets set OPENAI_API_KEY=sk-... OPENAI_VISION_MODEL=gpt-6-luna \
  OPENAI_EMBEDDING_MODEL=text-embedding-3-small AUTO_FILE_THRESHOLD=0.85 REVIEW_THRESHOLD=0.70
pnpm functions:deploy                               # lädt die Erkennung (process-document) hoch
```

Falls `functions:deploy` nach Docker fragt: `npx supabase functions deploy process-document --use-api`.

## 6. App starten

```bash
pnpm dev
```

Es öffnet sich das Fenster „SmartScan DMS“. **Konto anlegen**, dann anmelden.

- **Scannen:** Mac und Drucker im selben WLAN → **Scannen → Scanner suchen**. macOS fragt einmal nach Zugriff aufs lokale Netzwerk: erlauben.
- **Datei importieren:** Unter „Scannen“ eine PDF oder ein Foto wählen. Nach einigen Sekunden steht der Brief erkannt im richtigen Ordner.
- **Herunterladen:** **Ordner → Als Ordner / Als ZIP** oder **Ganzes Archiv als Ordner speichern**.
- **Automatisch spiegeln:** **Einstellungen → PC-Ordner automatisch synchronisieren**.

## 7. Auf GitHub sichern

In Cursor links **Source Control** → **Publish to GitHub** → **private** wählen. Cursor legt das Repo an und lädt den Code hoch.
Die Datei `.env` wird dabei nicht hochgeladen (steht in `.gitignore`).

## Handy-App (später)

- Android: Android Studio installieren, dann in `apps/mobile`: `npx cap add android`, danach `pnpm --filter @smartscan/mobile android`.
- iPhone: Xcode aus dem App Store, in `apps/mobile`: `npx cap add ios`, danach `pnpm --filter @smartscan/mobile ios`.

## Wenn etwas nicht klappt

| Meldung | Lösung |
| --- | --- |
| `Supabase-URL oder Anon-Key fehlt` | `.env` ausfüllen, `pnpm dev` neu starten |
| Dokument bleibt auf „Wird erkannt“ oder „Fehler“ | Supabase → **Edge Functions → process-document → Logs** ansehen; meist fehlt `OPENAI_API_KEY` oder der Modellname stimmt nicht |
| Kein Scanner gefunden | Drucker im selben WLAN? Lokales-Netzwerk-Zugriff erlauben (Systemeinstellungen → Datenschutz → Lokales Netzwerk) |
| `pnpm: command not found` | `sudo corepack enable` ausführen |
