-- SmartScan DMS – Beispielabfragen

-- 1) Ähnliche Dokumente zu :doc (Top 20, Cosinus-Ähnlichkeit)
--    Abfragevektor als Unterabfrage, damit der HNSW-Index greift.
SET hnsw.ef_search = 100;
SET hnsw.iterative_scan = relaxed_order;  -- pgvector >= 0.8: genug Treffer trotz WHERE-Filter
SELECT d.id, d.title, 1 - (e.embedding <=> (SELECT embedding FROM document_embedding WHERE document_id = :'doc' AND model = 'text-embedding-3-small')) AS similarity
FROM document_embedding e
JOIN document d ON d.id = e.document_id AND d.deleted_at IS NULL
WHERE e.model = 'text-embedding-3-small' AND e.document_id <> :'doc'
ORDER BY e.embedding <=> (SELECT embedding FROM document_embedding WHERE document_id = :'doc' AND model = 'text-embedding-3-small')
LIMIT 20;

-- 2) Kategorie-Vorschlag per k-NN-Abstimmung (k = 15, nur bestätigte Nachbarn)
WITH q AS (SELECT embedding, model FROM document_embedding WHERE document_id = :'doc'),
nn AS (
  SELECT d.category_id, 1 - (e.embedding <=> q.embedding) AS sim
  FROM q JOIN document_embedding e ON e.model = q.model
  JOIN document d ON d.id = e.document_id
  WHERE d.id <> :'doc' AND d.status = 'filed' AND d.category_id IS NOT NULL AND d.deleted_at IS NULL
  ORDER BY e.embedding <=> q.embedding
  LIMIT 15)
SELECT c.name, round(sum(sim)::numeric / (SELECT sum(sim) FROM nn)::numeric, 3) AS vote_share,
       round(max(sim)::numeric, 3) AS best_sim, count(*) AS n
FROM nn JOIN category c ON c.id = nn.category_id
GROUP BY c.name ORDER BY vote_share DESC;

-- 3) Bester passender Ordner über Ordner-Zentroide
SELECT f.path, 1 - (f.centroid <=> q.embedding) AS similarity
FROM folder f, (SELECT embedding FROM document_embedding WHERE document_id = :'doc') q
WHERE f.centroid IS NOT NULL AND f.deleted_at IS NULL
ORDER BY f.centroid <=> q.embedding LIMIT 3;

-- 4) Hybride Suche: Volltext + Semantik (Reciprocal Rank Fusion)
WITH ft AS (
  SELECT document_id, row_number() OVER (ORDER BY ts_rank(tsv, query) DESC) AS r
  FROM document_text, websearch_to_tsquery('german', :'text') query
  WHERE tsv @@ query LIMIT 50),
sem AS (
  SELECT document_id, row_number() OVER (ORDER BY embedding <=> :'qvec'::vector) AS r
  FROM document_embedding ORDER BY embedding <=> :'qvec'::vector LIMIT 50)
SELECT coalesce(ft.document_id, sem.document_id) AS document_id,
       coalesce(1.0/(60+ft.r),0) + coalesce(1.0/(60+sem.r),0) AS score
FROM ft FULL JOIN sem USING (document_id)
ORDER BY score DESC LIMIT 20;

-- 5) Sync-Pull: alles seit Cursor des Geräts
SELECT * FROM document WHERE owner_id = :'owner' AND server_seq > :cursor ORDER BY server_seq LIMIT 500;

-- 6) Sync-Push mit Konfliktprüfung (optimistisch)
UPDATE document SET title = :'title', updated_by_device = :'device'
WHERE id = :'id' AND version = :base_version
RETURNING version, server_seq;   -- 0 Zeilen = Konflikt -> Client holt Serverstand

-- 7) Zentroid eines Ordners neu berechnen (nach Ablegen, Verschieben oder Entfernen)
--    In Supabase liegt pgvector im Schema extensions (search_path ggf. setzen).
--    pgvector kennt kein vector * Skalar, daher Mittelwert per avg(vector), danach normalisiert (pgvector >= 0.7).
UPDATE folder f SET
  centroid   = (SELECT l2_normalize(avg(e.embedding))
                FROM document_embedding e JOIN document d ON d.id = e.document_id
                WHERE d.folder_id = f.id AND d.deleted_at IS NULL AND e.model = 'text-embedding-3-small'),
  centroid_n = (SELECT count(*) FROM document d WHERE d.folder_id = f.id AND d.deleted_at IS NULL)
WHERE f.id = :'folder';
