// Typen passend zum Supabase-Schema (supabase/migrations/*_init.sql)

export type DocumentStatus = 'inbox' | 'processing' | 'review' | 'filed' | 'error';

export interface Category {
  id: string;
  owner_id: string | null;
  parent_id: string | null;
  name: string;
  folder_pattern: string;
  keywords: string[];
}

export interface Correspondent {
  id: string;
  name: string;
  aliases: string[];
  identifiers: Record<string, string>;
  default_category_id: string | null;
}

export interface Folder {
  id: string;
  parent_id: string | null;
  name: string;
  path: string;
  origin: 'manual' | 'auto_rule' | 'auto_cluster';
  category_id: string | null;
  correspondent_id: string | null;
  confirmed: boolean;
  deleted_at?: string | null;
}

export interface DocumentRow {
  id: string;
  folder_id: string | null;
  category_id: string | null;
  correspondent_id: string | null;
  title: string | null;
  subject: string | null;
  file_name: string | null;
  doc_type: string | null;
  doc_date: string | null;
  due_date: string | null;
  amount: number | null;
  currency: string | null;
  reference_no: string | null;
  page_count: number;
  file_path: string | null;
  status: DocumentStatus;
  classify_score: number | null;
  extracted: Record<string, unknown>;
  scanned_at: string;
  server_seq: number;
  deleted_at?: string | null;
}

/** Was die KI (oder die Regeln) aus einem Brief herausliest. */
export interface Extraction {
  full_text: string;
  correspondent: string | null;
  subject: string | null;
  doc_type: string | null;
  category: string | null;
  doc_date: string | null; // YYYY-MM-DD
  due_date: string | null;
  amount: number | null;
  currency: string | null;
  iban: string | null;
  reference_no: string | null;
  confidence: number; // 0..1
}
