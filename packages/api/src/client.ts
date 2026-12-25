import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type Db = SupabaseClient;

/** webLinks: Links aus E-Mails (Passwort zurücksetzen, Konto bestätigen) in der Adresszeile auswerten. */
export function createDb(url: string, anonKey: string, webLinks = false): Db {
  if (!url || !anonKey) {
    throw new Error('Supabase-URL oder Anon-Key fehlt. Bitte .env ausfüllen (siehe .env.example).');
  }
  return createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: webLinks },
  });
}
