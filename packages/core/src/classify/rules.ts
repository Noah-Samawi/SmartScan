// Regelbasierte Erkennung: läuft in der App und in der Edge Function.
// Diese Datei hat KEINE Abhängigkeiten, damit `pnpm shared` sie nach
// supabase/functions/_shared/ kopieren kann (Deno).

export interface CategoryRule {
  name: string;
  keywords: string[];
}

/** Reihenfolge = Vorrang. Eine Mahnung ist auch eine Rechnung, gewinnt aber. */
export const CATEGORY_PRIORITY = [
  'Mahnungen',
  'Gesundheit',
  'Behörden',
  'Bank',
  'Versicherungen',
  'Verträge',
  'Rechnungen',
];

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFC');
}

/**
 * Wählt die Kategorie mit den meisten Schlagwort-Treffern.
 * Bei Gleichstand entscheidet CATEGORY_PRIORITY. Ergebnis null = keine Regel greift.
 */
export function detectCategory(
  text: string,
  rules: CategoryRule[],
): { name: string; hits: string[]; score: number } | null {
  const haystack = normalize(text);
  let best: { name: string; hits: string[]; score: number } | null = null;
  for (const rule of rules) {
    const hits = rule.keywords.filter((k) => k && haystack.includes(normalize(k)));
    if (hits.length === 0) continue;
    const prio = CATEGORY_PRIORITY.indexOf(rule.name);
    // Vorrang-Kategorien bekommen einen kleinen Bonus
    const bonus = prio === -1 ? 0 : (CATEGORY_PRIORITY.length - prio) * 0.01;
    const score = Math.min(1, 0.5 + hits.length * 0.15) + bonus;
    if (!best || score > best.score) best = { name: rule.name, hits, score };
  }
  if (best) best.score = Math.min(1, Math.round(best.score * 100) / 100);
  return best;
}

const IBAN_RE = /\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?)\b/;
const DATE_RE = /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/g;
const AMOUNT_RE = /(\d{1,3}(?:\.\d{3})*,\d{2})\s?(?:€|EUR)|(?:€|EUR)\s?(\d{1,3}(?:\.\d{3})*,\d{2})/g;
const DUE_RE = /(?:zahlbar bis|fällig (?:am|bis)|bis spätestens|zahlungsziel)[^\d]{0,20}(\d{1,2}\.\d{1,2}\.\d{2,4})/i;
const REF_RE = /(?:rechnungs-?nr\.?|rechnungsnummer|aktenzeichen|az\.|kundennummer|vertragsnummer)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-\/]{3,})/i;

export function parseGermanDate(s: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(s.trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseGermanAmount(s: string): number {
  return Number(s.replace(/\./g, '').replace(',', '.'));
}

export interface RuleFields {
  iban: string | null;
  doc_date: string | null;
  due_date: string | null;
  amount: number | null;
  currency: string | null;
  reference_no: string | null;
}

/** Liest IBAN, Datum, Fälligkeit, Betrag und Aktenzeichen per Regex aus. */
export function extractFields(text: string): RuleFields {
  const iban = IBAN_RE.exec(text)?.[1]?.replace(/\s/g, '') ?? null;

  const dates: string[] = [];
  for (const m of text.matchAll(DATE_RE)) {
    const iso = parseGermanDate(m[0]);
    if (iso) dates.push(iso);
  }
  const dueRaw = DUE_RE.exec(text)?.[1];
  const due_date = dueRaw ? parseGermanDate(dueRaw) : null;
  const doc_date = dates.find((d) => d !== due_date) ?? null;

  // Größter Betrag ist meist der Gesamtbetrag
  let amount: number | null = null;
  for (const m of text.matchAll(AMOUNT_RE)) {
    const v = parseGermanAmount((m[1] ?? m[2])!);
    if (amount === null || v > amount) amount = v;
  }

  const reference_no = REF_RE.exec(text)?.[1] ?? null;
  return { iban, doc_date, due_date, amount, currency: amount === null ? null : 'EUR', reference_no };
}
