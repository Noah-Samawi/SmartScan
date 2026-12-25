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
  'Auto',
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

/** Kurze Schlagwörter (bis 4 Zeichen) zählen nur als ganzes Wort: 'Amt' steckt sonst in 'Gesamtbetrag'. */
function containsKeyword(haystack: string, keyword: string): boolean {
  const k = normalize(keyword);
  if (k.length > 4) return haystack.includes(k);
  const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(haystack);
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
    const hits = rule.keywords.filter((k) => k && containsKeyword(haystack, k));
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

const DOC_TYPES: Array<[RegExp, string]> = [
  [/(?<![\p{L}])(?:mahnung|zahlungserinnerung)(?![\p{L}])/iu, 'Mahnung'],
  [/(?<![\p{L}])kontoauszug(?![\p{L}])/iu, 'Kontoauszug'],
  [/bescheid(?![\p{L}])/iu, 'Bescheid'],
  [/(?<![\p{L}])kündigung(?:sbestätigung)?(?![\p{L}])/iu, 'Kündigung'],
  [/(?<![\p{L}])versicherungsschein(?![\p{L}])/iu, 'Versicherungsschein'],
  [/rechnung(?![\p{L}])|rechnungsnummer|rechnungs-?nr/iu, 'Rechnung'],
  [/(?<![\p{L}])gutschrift(?![\p{L}])/iu, 'Gutschrift'],
  [/(?<![\p{L}])angebot(?![\p{L}])/iu, 'Angebot'],
  [/(?<![\p{L}])lieferschein(?![\p{L}])/iu, 'Lieferschein'],
  [/(?<![\p{L}])vertrag(?![\p{L}])/iu, 'Vertrag'],
  [/(?<![\p{L}])(?:quittung|kassenbon|kassenbeleg)(?![\p{L}])/iu, 'Quittung'],
];

/** Dokumenttyp aus typischen Wörtern, z. B. 'Rechnung'. */
export function detectDocType(text: string): string | null {
  const s = text.normalize('NFC');
  return DOC_TYPES.find(([re]) => re.test(s))?.[1] ?? null;
}

// \b kennt keine Umlaute, daher eigene Wortgrenzen
const LEGAL_FORM =
  /(?<![\p{L}\p{N}])(?:gmbh\s*&\s*co\.?\s*kga?a?|gmbh|ggmbh|mbh|ag|se|kgaa|kg|ohg|gbr|ug(?:\s*\(haftungsbeschränkt\))?|e\.\s?v\.?|e\.\s?k\.?|eg|ltd\.?|inc\.?)(?![\p{L}\p{N}])/iu;
const INSTITUTION =
  /(?:finanzamt|sparkasse|volksbank|bank(?![\p{L}])|stadtwerke|krankenkasse|(?<![\p{L}])(?:aok|barmer|dak|tk|adac|huk|vodafone|telekom|o2)(?![\p{L}])|versicherung(?:en)?(?![\p{L}])|jobcenter|agentur für arbeit|familienkasse|landratsamt|bürgeramt|ordnungsamt|autohaus|universität|klinikum|praxis)/iu;

/**
 * Absender ohne KI: zuerst bekannte Absender im Text, dann eine typische Firmenzeile im Briefkopf.
 * Bekannte Absender sorgen dafür, dass gleiche Post wieder im gleichen Ordner landet.
 */
export function detectCorrespondent(text: string, known: Array<{ name: string; aliases?: string[] }> = []): string | null {
  const s = text.normalize('NFC');
  const flat = normalize(s).replace(/\s+/g, ' ');
  const hits = known
    .filter((k) => [k.name, ...(k.aliases ?? [])].some((a) => a.trim().length >= 3 && containsWord(flat, a)))
    .sort((a, b) => b.name.length - a.name.length);
  if (hits[0]) return hits[0].name;

  const lines = s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 3).slice(0, 25);
  const line = lines.find((l) => LEGAL_FORM.test(l) && !/^(?:herrn?|frau|an|firma)\b/i.test(l)) ?? lines.find((l) => INSTITUTION.test(l) && l.length <= 60);
  if (!line) return null;
  // Absenderzeile über dem Adressfeld: 'Muster GmbH · Hauptstr. 1 · 60311 Frankfurt'
  const part = line.split(/\s*[·•|,;]\s*|\s+[-–—]\s+/).find((p) => LEGAL_FORM.test(p) || INSTITUTION.test(p)) ?? line;
  const m = LEGAL_FORM.exec(part);
  const name = (m && m.index > 2 ? part.slice(0, m.index) : part)
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}).]+$/gu, '').trim();
  return name.length >= 2 ? name.slice(0, 60) : null;
}

function containsWord(haystack: string, word: string): boolean {
  const escaped = normalize(word).replace(/\s+/g, ' ').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(haystack);
}
