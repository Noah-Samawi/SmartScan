-- Neue Supabase-Projekte vergeben keine Tabellenrechte mehr an authenticated.
-- RLS bleibt die Zugriffskontrolle (owner_id = auth.uid()); ohne GRANT kommt 42501.

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.ensure_folder_path(text, uuid, uuid, text),
  public.rename_folder(uuid, text),
  public.move_document(uuid, uuid),
  public.update_folder_centroid(uuid, uuid, text),
  public.match_documents(uuid, int, text),
  public.suggest_category(uuid, int, text),
  public.match_folders(uuid, int, text)
TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
