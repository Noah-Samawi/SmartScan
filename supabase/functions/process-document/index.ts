// Edge Function: erkennt einen gescannten Brief und legt ihn automatisch ab.
// Aufruf aus der App: supabase.functions.invoke('process-document', { body: { document_id } })
// Läuft mit dem JWT des Nutzers, daher greift Row Level Security.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { detectCategory, extractFields } from '../_shared/rules.ts';
import { buildFileName, renderFolderPattern } from '../_shared/path.ts';

const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const VISION_MODEL = Deno.env.get('OPENAI_VISION_MODEL') ?? 'gpt-6-luna';
const EMBED_MODEL = Deno.env.get('OPENAI_EMBEDDING_MODEL') ?? 'text-embedding-3-small';
// Schwellen sind Konfiguration (Noah: ab 0,85 automatisch ablegen, 0,70–0,85 zur Bestätigung, darunter Eingang)
const AUTO_FILE = Number(Deno.env.get('AUTO_FILE_THRESHOLD') ?? '0.85');
const REVIEW = Number(Deno.env.get('REVIEW_THRESHOLD') ?? '0.70');

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface Extraction {
  full_text: string;
  correspondent: string | null;
  subject: string | null;
  doc_type: string | null;
  category: string | null;
  doc_date: string | null;
  due_date: string | null;
  amount: number | null;
  currency: string | null;
  iban: string | null;
  reference_no: string | null;
  confidence: number;
}

const nullable = (type: string) => ({ type: [type, 'null'] });
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['full_text', 'correspondent', 'subject', 'doc_type', 'category', 'doc_date', 'due_date',
    'amount', 'currency', 'iban', 'reference_no', 'confidence'],
  properties: {
    full_text: { type: 'string' },
    correspondent: nullable('string'),
    subject: nullable('string'),
    doc_type: nullable('string'),
    category: nullable('string'),
    doc_date: nullable('string'),
    due_date: nullable('string'),
    amount: nullable('number'),
    currency: nullable('string'),
    iban: nullable('string'),
    reference_no: nullable('string'),
    confidence: { type: 'number' },
  },
};

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function openai(path: string, body: unknown) {
  const res = await fetch(`https://api.openai.com/v1/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`OpenAI ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function recognize(images: string[], pdfData: string | null, categories: string[]): Promise<Extraction> {
  const prompt = `Du liest gescannte deutsche Briefe (Bank, Behörden, Krankenkasse, Rechnungen, Mahnungen …).
Gib zurück: den vollständigen Text (full_text), den Absender als kurzen Namen ohne Rechtsform-Zusätze
(z. B. "Sparkasse Frankfurt", "AOK Hessen", "Finanzamt Frankfurt"), den Betreff als kurzes Thema (max. 6 Wörter),
den Dokumenttyp (z. B. Rechnung, Mahnung, Bescheid, Kontoauszug, Vertrag), die passende Kategorie aus dieser Liste
oder null: ${categories.join(', ')}. Datumsangaben als YYYY-MM-DD. Betrag als Zahl (Gesamtbetrag).
confidence = wie sicher du dir bei Absender und Kategorie bist (0 bis 1).`;
  const json = await openai('chat/completions', {
    model: VISION_MODEL,
    messages: [
      { role: 'system', content: prompt },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Hier sind die Seiten des Briefs.' },
          ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
          ...(pdfData ? [{ type: 'file', file: { filename: 'brief.pdf', file_data: pdfData } }] : []),
        ],
      },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'letter', strict: true, schema: SCHEMA } },
  });
  return JSON.parse(json.choices[0].message.content) as Extraction;
}

async function embed(text: string): Promise<number[]> {
  const json = await openai('embeddings', { model: EMBED_MODEL, input: text.slice(0, 24000), dimensions: 1536 });
  return json.data[0].embedding as number[];
}

async function findOrCreateCorrespondent(db: SupabaseClient, name: string | null, iban: string | null) {
  if (!name) return null;
  const { data } = await db.from('correspondent').select('id, name, aliases, identifiers').is('deleted_at', null);
  const lower = name.toLowerCase();
  const hit = (data ?? []).find(
    (c) =>
      c.name.toLowerCase() === lower ||
      (c.aliases as string[]).some((a) => a.toLowerCase() === lower) ||
      (iban && (c.identifiers as Record<string, string>)?.iban === iban) ||
      lower.includes(c.name.toLowerCase()) ||
      c.name.toLowerCase().includes(lower),
  );
  if (hit) return hit as { id: string; name: string };
  const { data: created, error } = await db
    .from('correspondent')
    .insert({ name, identifiers: iban ? { iban } : {} })
    .select('id, name')
    .single();
  if (error) throw error;
  return created as { id: string; name: string };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  let documentId: string | undefined;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  try {
    documentId = (await req.json()).document_id;
    if (!documentId) return reply({ error: 'document_id fehlt' }, 400);
    if (!OPENAI_KEY) return reply({ error: 'OPENAI_API_KEY ist nicht gesetzt' }, 500);

    await db.from('document').update({ status: 'processing', ocr_status: 'running' }).eq('id', documentId);

    // 1. Seiten laden
    const { data: pages, error: pErr } = await db
      .from('document_page').select('page_no, image_path').eq('document_id', documentId).order('page_no');
    if (pErr) throw pErr;
    const images: string[] = [];
    for (const p of pages ?? []) {
      const { data: blob, error } = await db.storage.from('documents').download(p.image_path);
      if (error) throw error;
      images.push(`data:image/jpeg;base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`);
    }
    // Importierte PDFs haben keine Seitenbilder: dann das PDF selbst an die KI geben
    let pdfData: string | null = null;
    if (images.length === 0) {
      const { data: doc } = await db.from('document').select('file_path').eq('id', documentId).single();
      const { data: blob, error } = await db.storage.from('documents').download(doc!.file_path);
      if (error) throw error;
      pdfData = `data:application/pdf;base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
    }

    // 2. Kategorien (System + eigene)
    const { data: cats } = await db.from('category').select('id, name, keywords, folder_pattern').is('deleted_at', null);
    const categories = cats ?? [];

    // 3. KI-Erkennung, ergänzt um Regeln
    const ai = await recognize(images, pdfData, categories.map((c) => c.name));
    const rules = extractFields(ai.full_text);
    const fields = {
      doc_date: ai.doc_date ?? rules.doc_date,
      due_date: ai.due_date ?? rules.due_date,
      amount: ai.amount ?? rules.amount,
      currency: ai.currency ?? rules.currency,
      iban: ai.iban ?? rules.iban,
      reference_no: ai.reference_no ?? rules.reference_no,
    };

    // 4. Volltext + Embedding
    await db.from('document_text').upsert({ document_id: documentId, full_text: ai.full_text });
    await db.from('document_page').update({ ocr_text: ai.full_text, ocr_engine: `vision:${VISION_MODEL}` })
      .eq('document_id', documentId).eq('page_no', 1);
    const vector = await embed([ai.correspondent, ai.subject, ai.doc_type, ai.full_text].filter(Boolean).join('\n'));
    await db.from('document_embedding').upsert({ document_id: documentId, model: EMBED_MODEL, embedding: JSON.stringify(vector) });

    // 5. Kategorie: Regeln schlagen KI bei harten Signalen (z. B. "Mahnung"), sonst KI, sonst Ähnlichkeit
    const ruleCat = detectCategory(ai.full_text, categories);
    let category = categories.find((c) => c.name === ruleCat?.name && (ruleCat?.score ?? 0) >= 0.8)
      ?? categories.find((c) => c.name === ai.category)
      ?? categories.find((c) => c.name === ruleCat?.name);
    let method: 'rule' | 'llm' | 'knn' = category?.name === ruleCat?.name ? 'rule' : 'llm';
    let score = Math.max(ai.confidence, method === 'rule' ? ruleCat?.score ?? 0 : 0);
    const { data: knn } = await db.rpc('suggest_category', { p_document_id: documentId, p_model: EMBED_MODEL });
    const top = knn?.[0];
    if (top && top.vote_share >= 0.7 && top.best_similarity >= 0.85 && (!category || score < 0.6)) {
      category = categories.find((c) => c.id === top.category_id) ?? category;
      method = 'knn';
      score = top.vote_share;
    }

    // 6. Absender + Ordner
    const correspondent = await findOrCreateCorrespondent(db, ai.correspondent, fields.iban);
    // Ähnlicher Ordner aus der Vergangenheit hat Vorrang (gleiche Briefe → gleicher Ordner)
    const { data: folderMatch } = await db.rpc('match_folders', { p_document_id: documentId, p_model: EMBED_MODEL });
    let folderId: string | null = null;
    let folderPath: string | null = null;
    if (folderMatch?.[0] && folderMatch[0].similarity >= 0.9) {
      folderId = folderMatch[0].folder_id;
      folderPath = folderMatch[0].path;
    } else {
      folderPath = renderFolderPattern(category?.folder_pattern ?? '{category}/{correspondent}', {
        category: category?.name ?? 'Sonstiges',
        correspondent: correspondent?.name ?? null,
        year: fields.doc_date ? Number(fields.doc_date.slice(0, 4)) : null,
      });
      // Ordner nur anlegen, wenn der Brief dort landet oder vorgeschlagen wird
      if (score >= REVIEW) {
        const { data: fid, error } = await db.rpc('ensure_folder_path', {
          p_path: folderPath, p_category: category?.id ?? null, p_correspondent: correspondent?.id ?? null,
        });
        if (error) throw error;
        folderId = fid as string;
      }
    }

    // 7. Dokument aktualisieren
    const fileName = buildFileName({ date: fields.doc_date, correspondent: correspondent?.name, subject: ai.subject, doc_type: ai.doc_type });
    const filed = score >= AUTO_FILE;
    const suggest = !filed && score >= REVIEW;
    const { error: uErr } = await db.from('document').update({
      title: [correspondent?.name, ai.subject ?? ai.doc_type].filter(Boolean).join(' – ') || 'Dokument',
      subject: ai.subject,
      doc_type: ai.doc_type,
      file_name: fileName,
      category_id: category?.id ?? null,
      correspondent_id: correspondent?.id ?? null,
      // Unter der Vorschlagsschwelle bleibt der Brief im Eingang (ohne Ordner)
      folder_id: filed || suggest ? folderId : null,
      ...fields,
      extracted: { iban: fields.iban, ai_category: ai.category, rule_hits: ruleCat?.hits ?? [] },
      status: filed ? 'filed' : suggest ? 'review' : 'inbox',
      ocr_status: 'done',
      classified_by: method,
      classify_score: score,
    }).eq('id', documentId);
    if (uErr) throw uErr;

    await db.from('classification_suggestion').insert({
      document_id: documentId,
      target_type: folderId ? 'folder' : 'new_folder',
      target_id: folderId,
      proposed_path: folderPath,
      score,
      method,
      evidence: { rule_hits: ruleCat?.hits ?? [], knn: top ?? null },
      decision: filed ? 'auto_applied' : null,
      decided_at: filed ? new Date().toISOString() : null,
    });
    if (filed && folderId) await db.rpc('update_folder_centroid', { p_folder: folderId, p_document: documentId, p_model: EMBED_MODEL });

    return reply({ document_id: documentId, folder: folderPath, status: filed ? 'filed' : suggest ? 'review' : 'inbox', score });
  } catch (e) {
    console.error(e);
    if (documentId) await db.from('document').update({ status: 'error', ocr_status: 'failed' }).eq('id', documentId);
    return reply({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});
