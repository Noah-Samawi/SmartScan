-- SmartScan DMS – Datenbankschema v1.0 (freigegeben 2026-12-06) für Supabase (PostgreSQL 15+/17, pgvector 0.8)
-- Als Migration: supabase/migrations/<timestamp>_init.sql
-- Entscheidungen: 1 Hauptordner pro Dokument + Tags; Auto-Ablage ab 0,85, Vorschlag (status review) 0,70–0,85;
-- keine eigene Dateiverschlüsselung (Supabase-Standard + biometrische App-Sperre).
-- Nutzer kommen aus Supabase Auth (auth.users), Dateien aus Supabase Storage,
-- Zugriff über Row Level Security (owner_id = auth.uid()).

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
SET search_path = public, extensions;

-- ---------------------------------------------------------------
-- Sync-Infrastruktur: globale Änderungsnummer + Trigger
-- ---------------------------------------------------------------
CREATE SEQUENCE sync_seq;

CREATE FUNCTION touch_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.server_seq := nextval('sync_seq');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------
-- Nutzer und Geräte
-- ---------------------------------------------------------------
-- Profil zum Supabase-Auth-Nutzer (E-Mail, Passwort, OAuth liegen in auth.users)
CREATE TABLE app_user (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name  text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE device (            -- Handy, Desktop, Tablet
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  name            text NOT NULL,
  platform        text NOT NULL CHECK (platform IN ('windows','macos','linux','ios','android')),
  last_pulled_seq bigint NOT NULL DEFAULT 0,   -- Sync-Cursor
  last_seen_at    timestamptz
);

-- Gemeinsame Sync-Spalten (per Copy in jeder synchronisierten Tabelle):
--   server_seq bigint, version int, updated_at, deleted_at (Tombstone), updated_by_device

-- ---------------------------------------------------------------
-- Scan-Quellen (Scanner/MFP, Scan-to-Folder, Handykamera)
-- ---------------------------------------------------------------
CREATE TABLE scan_source (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN
                   ('escl','wsd','wia','twain','ica','sane','folder_import','mobile_camera','file_upload')),
  vendor         text,                 -- HP, Brother, Canon, Epson, Kyocera …
  model          text,
  address        text,                 -- IP/URI, USB-ID oder Ordnerpfad
  device_id      uuid REFERENCES device(id),  -- an welchem Rechner angeschlossen/überwacht
  capabilities   jsonb NOT NULL DEFAULT '{}', -- DPI, Duplex, ADF, Farbmodi
  settings       jsonb NOT NULL DEFAULT '{}', -- Standardprofil
  enabled        boolean NOT NULL DEFAULT true,
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);

-- ---------------------------------------------------------------
-- Kategorien (Banken, Behörden, Rechnungen, Mahnungen …)
-- ---------------------------------------------------------------
CREATE TABLE category (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid REFERENCES app_user(id) ON DELETE CASCADE, -- NULL = System-Vorgabe
  parent_id      uuid REFERENCES category(id),
  name           text NOT NULL,
  folder_pattern text NOT NULL DEFAULT '{category}/{correspondent}', -- Auto-Ordner; '{year}' optional
  keywords       text[] NOT NULL DEFAULT '{}',  -- harte Signale, z. B. {'Mahnung','Zahlungserinnerung'}
  centroid       vector(1536),                  -- Mittelwert bestätigter Dokumente
  centroid_n     int NOT NULL DEFAULT 0,
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);
CREATE UNIQUE INDEX category_owner_name_uq ON category (coalesce(owner_id,'00000000-0000-0000-0000-000000000000'), parent_id, lower(name))
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------
-- Korrespondenten (Absender: Sparkasse, Finanzamt, Telekom …)
-- ---------------------------------------------------------------
CREATE TABLE correspondent (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  name           text NOT NULL,
  aliases        text[] NOT NULL DEFAULT '{}',
  identifiers    jsonb NOT NULL DEFAULT '{}',   -- IBAN, USt-ID, Kundennr., Aktenzeichen-Muster
  default_category_id uuid REFERENCES category(id),
  centroid       vector(1536),
  centroid_n     int NOT NULL DEFAULT 0,
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);

-- ---------------------------------------------------------------
-- Ordner (Baum, manuell oder automatisch erzeugt)
-- ---------------------------------------------------------------
CREATE TABLE folder (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  parent_id      uuid REFERENCES folder(id),
  name           text NOT NULL,
  path           text NOT NULL,            -- materialisiert: 'Rechnungen/Telekom/2026'
  origin         text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','auto_rule','auto_cluster')),
  category_id    uuid REFERENCES category(id),
  correspondent_id uuid REFERENCES correspondent(id),
  year           int,
  centroid       vector(1536),
  centroid_n     int NOT NULL DEFAULT 0,
  confirmed      boolean NOT NULL DEFAULT true,  -- auto_cluster-Ordner starten als Vorschlag (false)
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);
CREATE UNIQUE INDEX folder_path_uq ON folder (owner_id, lower(path)) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------
-- Dokumente
-- ---------------------------------------------------------------
CREATE TABLE document (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  folder_id        uuid REFERENCES folder(id),
  category_id      uuid REFERENCES category(id),
  correspondent_id uuid REFERENCES correspondent(id),
  scan_source_id   uuid REFERENCES scan_source(id),
  title            text,                     -- Anzeigename, z. B. aus Namensvorlage
  subject          text,                     -- erkannter Betreff/Thema des Briefs
  file_name        text,                     -- Dateiname beim Export, z. B. '2026-11-03_AOK_Beitragsbescheid.pdf'
  doc_type         text,                     -- frei: 'Rechnung', 'Mahnung', 'Bescheid' …
  doc_date         date,                     -- Datum auf dem Dokument
  due_date         date,                     -- Fälligkeit (Rechnung/Mahnung)
  amount           numeric(12,2),
  currency         char(3),
  reference_no     text,                     -- Rechnungs-/Aktenzeichen
  language         text DEFAULT 'de',
  page_count       int NOT NULL DEFAULT 0,
  original_sha256  bytea,                    -- Dublettenerkennung
  file_path        text,                     -- Storage-Pfad im Bucket 'documents': <owner_id>/<document_id>/document.pdf
  status           text NOT NULL DEFAULT 'inbox'
                   CHECK (status IN ('inbox','processing','review','filed','error')),
  ocr_status       text NOT NULL DEFAULT 'pending'
                   CHECK (ocr_status IN ('pending','running','done','failed')),
  classified_by    text CHECK (classified_by IN ('rule','embedding','llm','user')),
  classify_score   real,
  extracted        jsonb NOT NULL DEFAULT '{}', -- IBAN, Beträge, Adressen …
  scanned_at       timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);

CREATE TABLE document_page (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES document(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  page_no        int NOT NULL,
  image_path     text NOT NULL,  -- Storage: <owner_id>/<document_id>/p<page_no>.jpg
  thumb_path     text,
  sha256         bytea,
  width_px       int, height_px int, dpi int,
  ocr_text       text,
  ocr_confidence real,
  ocr_layout     jsonb,          -- Wort-Boxen für durchsuchbares PDF / Markieren
  ocr_engine     text,           -- 'tesseract-5', 'paddleocr', 'vision-llm' …
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id),
  UNIQUE (document_id, page_no)
);

-- Volltext (pro Dokument, aus allen Seiten zusammengesetzt)
CREATE TABLE document_text (
  document_id    uuid PRIMARY KEY REFERENCES document(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  full_text      text NOT NULL,
  tsv            tsvector GENERATED ALWAYS AS (to_tsvector('german', full_text)) STORED,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Embedding pro Dokument (Ähnlichkeit, Klassifikation, Ordner)
CREATE TABLE document_embedding (
  document_id    uuid NOT NULL REFERENCES document(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  model          text NOT NULL,           -- z. B. 'text-embedding-3-small' oder 'gemini-embedding-001'
  embedding      vector(1536) NOT NULL,   -- Cloud-API mit dimensions=1536, L2-normalisiert (HNSW max. 2000 Dim.)
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, model)
);

-- Chunk-Embeddings für semantische Suche in langen Dokumenten
CREATE TABLE document_chunk (
  id             bigserial PRIMARY KEY,
  document_id    uuid NOT NULL REFERENCES document(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  page_no        int,
  chunk_no       int NOT NULL,
  content        text NOT NULL,
  model          text NOT NULL,
  embedding      vector(1536) NOT NULL
);

-- Tags
CREATE TABLE tag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  name text NOT NULL, color text,
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id)
);
CREATE UNIQUE INDEX tag_owner_name_uq ON tag (owner_id, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE document_tag (
  document_id uuid NOT NULL REFERENCES document(id) ON DELETE CASCADE,
  tag_id      uuid NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  server_seq bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  updated_by_device uuid REFERENCES device(id),
  PRIMARY KEY (document_id, tag_id)
);

-- Klassifikationsvorschläge (nachvollziehbar, Nutzer bestätigt/verwirft)
CREATE TABLE classification_suggestion (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL REFERENCES document(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  target_type    text NOT NULL CHECK (target_type IN ('category','correspondent','folder','new_folder')),
  target_id      uuid,                 -- NULL bei new_folder
  proposed_path  text,                 -- bei new_folder
  score          real NOT NULL,
  method         text NOT NULL CHECK (method IN ('rule','knn','centroid','llm','cluster')),
  evidence       jsonb NOT NULL DEFAULT '{}', -- Nachbar-IDs, Keywords
  decision       text CHECK (decision IN ('accepted','rejected','auto_applied')),
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Scan-to-Folder-Import: welche Dateien wurden schon übernommen
CREATE TABLE import_file (
  id             bigserial PRIMARY KEY,
  scan_source_id uuid NOT NULL REFERENCES scan_source(id) ON DELETE CASCADE,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  file_path      text NOT NULL,
  sha256         bytea NOT NULL,
  document_id    uuid REFERENCES document(id) ON DELETE SET NULL,
  imported_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_source_id, sha256)
);

-- Lokale Backups (ZIP/Ordner)
CREATE TABLE backup_run (
  id             bigserial PRIMARY KEY,
  owner_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  device_id      uuid REFERENCES device(id),
  kind           text NOT NULL CHECK (kind IN ('zip','folder')),
  folder_id      uuid REFERENCES folder(id),  -- NULL = ganzes Archiv, sonst nur dieser Ordner (inkl. Unterordner)
  target_path    text NOT NULL,
  from_seq       bigint NOT NULL,      -- inkrementell: alles > from_seq
  to_seq         bigint,
  status         text NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','failed')),
  bytes          bigint,
  started_at     timestamptz NOT NULL DEFAULT now(),
  finished_at    timestamptz
);

-- Automatischer Spiegel des Archivs in einen lokalen PC-Ordner (Desktop-App)
CREATE TABLE local_sync_target (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL DEFAULT auth.uid() REFERENCES app_user(id) ON DELETE CASCADE,
  device_id        uuid NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  local_path       text NOT NULL,              -- z. B. 'C:\Users\...\Archiv' oder '~/Documents/Archiv'
  folder_id        uuid REFERENCES folder(id), -- NULL = ganzes Archiv
  last_synced_seq  bigint NOT NULL DEFAULT 0,  -- Stand des letzten Abgleichs
  enabled          boolean NOT NULL DEFAULT true,
  last_run_at      timestamptz,
  UNIQUE (device_id, local_path)
);

-- ---------------------------------------------------------------
-- Sync-Trigger auf allen synchronisierten Tabellen
-- ---------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['scan_source','category','correspondent','folder','document',
                           'document_page','tag','document_tag'] LOOP
    EXECUTE format('CREATE TRIGGER %I_sync BEFORE INSERT OR UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION touch_sync()', t, t);
    EXECUTE format('CREATE INDEX %I_sync_idx ON %I (server_seq)', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------
-- Indizes
-- ---------------------------------------------------------------
-- Vektor (Cosinus, HNSW)
CREATE INDEX document_embedding_hnsw ON document_embedding
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX document_chunk_hnsw ON document_chunk
  USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX document_chunk_doc_idx ON document_chunk (document_id);
CREATE INDEX document_embedding_owner_idx ON document_embedding (owner_id);

-- Volltext und unscharfe Suche
CREATE INDEX document_text_tsv_gin ON document_text USING gin (tsv);
CREATE INDEX document_title_trgm   ON document USING gin (title gin_trgm_ops);
CREATE INDEX document_subject_trgm ON document USING gin (subject gin_trgm_ops);
CREATE INDEX correspondent_name_trgm ON correspondent USING gin (name gin_trgm_ops);

-- Listen/Filter
CREATE INDEX document_folder_date_idx ON document (folder_id, doc_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX document_owner_status_idx ON document (owner_id, status) WHERE deleted_at IS NULL;
CREATE INDEX document_category_idx ON document (category_id) WHERE deleted_at IS NULL;
CREATE INDEX document_correspondent_idx ON document (correspondent_id, doc_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX document_due_idx ON document (owner_id, due_date) WHERE due_date IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX document_dup_uq ON document (owner_id, original_sha256)
  WHERE original_sha256 IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX folder_parent_idx ON folder (parent_id);
CREATE INDEX suggestion_open_idx ON classification_suggestion (document_id) WHERE decision IS NULL;

-- ---------------------------------------------------------------
-- Startkategorien (System)
-- ---------------------------------------------------------------
INSERT INTO category (name, keywords) VALUES
 ('Bank',         '{Kontoauszug,IBAN,Depot,Kreditkarte,Bank,Sparkasse}'),
 ('Behörden',     '{Bescheid,Finanzamt,Aktenzeichen,Amt,Behörde,Stadt}'),
 ('Gesundheit',   '{Krankenkasse,AOK,Arzt,Rezept,Beitragsbescheid,Versichertennummer}'),
 ('Rechnungen',   '{Rechnung,Rechnungsnummer,Betrag,fällig}'),
 ('Mahnungen',    '{Mahnung,Zahlungserinnerung,Mahngebühr,Inkasso}'),
 ('Verträge',     '{Vertrag,Kündigung,Laufzeit}'),
 ('Versicherungen','{Versicherung,Police,Beitrag,Versicherungsnummer}');

-- ---------------------------------------------------------------
-- Row Level Security: jeder sieht nur seine eigenen Zeilen
-- ---------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['device','scan_source','correspondent','folder','document','document_page',
                           'document_text','document_embedding','document_chunk','tag','document_tag',
                           'classification_suggestion','import_file','backup_run','local_sync_target'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO authenticated
                    USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()))',
                   t || '_owner', t);
  END LOOP;
END $$;

ALTER TABLE app_user ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_user_self ON app_user FOR ALL TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

-- Kategorien: System-Vorgaben (owner_id NULL) lesbar für alle, eigene voll
ALTER TABLE category ENABLE ROW LEVEL SECURITY;
CREATE POLICY category_read ON category FOR SELECT TO authenticated
  USING (owner_id IS NULL OR owner_id = (SELECT auth.uid()));
CREATE POLICY category_write ON category FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid())) WITH CHECK (owner_id = (SELECT auth.uid()));

-- Profil automatisch anlegen, wenn sich jemand registriert
CREATE FUNCTION handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.app_user (id, display_name) VALUES (NEW.id, NEW.raw_user_meta_data->>'name');
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ---------------------------------------------------------------
-- RPC-Funktionen (aufrufbar per supabase.rpc(...) aus der App)
-- ---------------------------------------------------------------
-- Ähnliche Dokumente; läuft mit den Rechten des Aufrufers (RLS greift)
CREATE FUNCTION match_documents(p_document_id uuid, p_limit int DEFAULT 20, p_model text DEFAULT 'text-embedding-3-small')
RETURNS TABLE (document_id uuid, title text, folder_id uuid, similarity real)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, extensions AS $$
DECLARE q vector(1536);
BEGIN
  SELECT embedding INTO q FROM document_embedding e WHERE e.document_id = p_document_id AND e.model = p_model;
  IF q IS NULL THEN RETURN; END IF;
  SET LOCAL hnsw.ef_search = 100;
  SET LOCAL hnsw.iterative_scan = relaxed_order;
  RETURN QUERY
    SELECT d.id, d.title, d.folder_id, (1 - (e.embedding <=> q))::real
    FROM document_embedding e JOIN document d ON d.id = e.document_id
    WHERE e.model = p_model AND e.document_id <> p_document_id AND d.deleted_at IS NULL
    ORDER BY e.embedding <=> q
    LIMIT p_limit;
END $$;

-- Kategorie-Vorschlag per k-NN-Abstimmung
CREATE FUNCTION suggest_category(p_document_id uuid, p_k int DEFAULT 15, p_model text DEFAULT 'text-embedding-3-small')
RETURNS TABLE (category_id uuid, name text, vote_share real, best_similarity real, n int)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  WITH q AS (SELECT embedding FROM document_embedding WHERE document_id = p_document_id AND model = p_model),
  nn AS (
    SELECT d.category_id, 1 - (e.embedding <=> q.embedding) AS sim
    FROM q, document_embedding e JOIN document d ON d.id = e.document_id
    WHERE e.model = p_model AND d.id <> p_document_id AND d.status = 'filed'
      AND d.category_id IS NOT NULL AND d.deleted_at IS NULL
    ORDER BY e.embedding <=> q.embedding
    LIMIT p_k)
  SELECT c.id, c.name, (sum(sim) / (SELECT sum(sim) FROM nn))::real, max(sim)::real, count(*)::int
  FROM nn JOIN category c ON c.id = nn.category_id
  GROUP BY c.id, c.name ORDER BY 3 DESC;
$$;

-- ---------------------------------------------------------------
-- Supabase Realtime: Änderungen live an Handy/Desktop
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE document, document_page, folder, category,
      correspondent, tag, document_tag, scan_source;
  END IF;
END $$;

-- ---------------------------------------------------------------
-- Supabase Storage: privater Bucket, Ordner = owner_id
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public) VALUES ('documents', 'documents', false)
      ON CONFLICT (id) DO NOTHING;
    CREATE POLICY documents_owner ON storage.objects FOR ALL TO authenticated
      USING (bucket_id = 'documents' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
      WITH CHECK (bucket_id = 'documents' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
  END IF;
END $$;
