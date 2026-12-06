-- SmartScan DMS – Funktionen für den Kern-Workflow (Auto-Ordner, Umbenennen, Verschieben, Lernen)
SET search_path = public, extensions;

-- Legt einen Ordnerpfad wie 'Bank/Sparkasse' an (fehlende Ebenen werden erzeugt) und gibt die ID der letzten Ebene zurück.
CREATE FUNCTION ensure_folder_path(p_path text, p_category uuid DEFAULT NULL, p_correspondent uuid DEFAULT NULL,
                                   p_origin text DEFAULT 'auto_rule')
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, extensions AS $$
DECLARE
  seg text;
  segs text[] := string_to_array(trim(both '/' from p_path), '/');
  cur_path text := '';
  parent uuid := NULL;
  fid uuid;
  i int := 0;
BEGIN
  IF p_path IS NULL OR trim(p_path) = '' THEN RAISE EXCEPTION 'Leerer Ordnerpfad'; END IF;
  FOREACH seg IN ARRAY segs LOOP
    i := i + 1;
    cur_path := CASE WHEN cur_path = '' THEN seg ELSE cur_path || '/' || seg END;
    SELECT id INTO fid FROM folder
      WHERE owner_id = auth.uid() AND lower(path) = lower(cur_path) AND deleted_at IS NULL;
    IF fid IS NULL THEN
      INSERT INTO folder (parent_id, name, path, origin, category_id, correspondent_id)
      VALUES (parent, seg, cur_path, p_origin,
              CASE WHEN i = 1 OR i = array_length(segs, 1) THEN p_category END,
              CASE WHEN i = array_length(segs, 1) THEN p_correspondent END)
      RETURNING id INTO fid;
    END IF;
    parent := fid;
  END LOOP;
  RETURN fid;
END $$;

-- Benennt einen Ordner um und passt die Pfade aller Unterordner an.
CREATE FUNCTION rename_folder(p_folder uuid, p_new_name text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public AS $$
DECLARE old_path text; new_path text; parent_path text;
BEGIN
  SELECT f.path, p.path INTO old_path, parent_path
    FROM folder f LEFT JOIN folder p ON p.id = f.parent_id WHERE f.id = p_folder;
  IF old_path IS NULL THEN RAISE EXCEPTION 'Ordner nicht gefunden'; END IF;
  new_path := CASE WHEN parent_path IS NULL THEN p_new_name ELSE parent_path || '/' || p_new_name END;
  UPDATE folder SET name = p_new_name, origin = 'manual', confirmed = true WHERE id = p_folder;
  UPDATE folder SET path = new_path || substr(path, length(old_path) + 1)
    WHERE owner_id = auth.uid() AND deleted_at IS NULL
      AND (id = p_folder OR path LIKE old_path || '/%');
END $$;

-- Führt den Ordner-Zentroid nach (lernt aus bestätigten Dokumenten).
CREATE FUNCTION update_folder_centroid(p_folder uuid, p_document uuid, p_model text DEFAULT 'text-embedding-3-small')
RETURNS void LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = public, extensions AS $$
  UPDATE folder f SET
    -- pgvector kennt kein Vektor * Zahl, daher gewichteter Mittelwert über die Elemente
    centroid = CASE WHEN f.centroid IS NULL THEN e.embedding
               ELSE l2_normalize((
                 SELECT array_agg((c * f.centroid_n + x) / (f.centroid_n + 1) ORDER BY i)::vector
                 FROM unnest(f.centroid::real[], e.embedding::real[]) WITH ORDINALITY AS t(c, x, i)
               )) END,
    centroid_n = f.centroid_n + 1
  FROM document_embedding e
  WHERE f.id = p_folder AND e.document_id = p_document AND e.model = p_model;
$$;

-- Nutzer verschiebt ein Dokument: gilt als Bestätigung, die App lernt daraus.
CREATE FUNCTION move_document(p_document uuid, p_folder uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, extensions AS $$
BEGIN
  UPDATE document SET folder_id = p_folder, status = 'filed', classified_by = 'user' WHERE id = p_document;
  UPDATE classification_suggestion SET decision = 'rejected', decided_at = now()
    WHERE document_id = p_document AND decision IS NULL;
  PERFORM update_folder_centroid(p_folder, p_document);
END $$;

-- Bester passender Ordner über Ordner-Zentroide.
CREATE FUNCTION match_folders(p_document_id uuid, p_limit int DEFAULT 3, p_model text DEFAULT 'text-embedding-3-small')
RETURNS TABLE (folder_id uuid, path text, similarity real)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT f.id, f.path, (1 - (f.centroid <=> e.embedding))::real
  FROM folder f, document_embedding e
  WHERE e.document_id = p_document_id AND e.model = p_model
    AND f.centroid IS NOT NULL AND f.deleted_at IS NULL
  ORDER BY f.centroid <=> e.embedding
  LIMIT p_limit;
$$;
