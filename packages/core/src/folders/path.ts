// Ordnerpfade und Dateinamen, die auf Windows, macOS und Linux gültig sind.

const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001F]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Macht aus beliebigem Text einen gültigen Datei-/Ordnernamen. */
export function sanitizeSegment(input: string, fallback = 'Unbekannt'): string {
  let s = input.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/[. ]+$/, ''); // Windows mag keine Punkte/Leerzeichen am Ende
  if (s.length > 80) s = s.slice(0, 80).trim();
  if (!s || RESERVED.test(s)) return fallback;
  return s;
}

export interface PatternValues {
  category?: string | null;
  correspondent?: string | null;
  year?: number | null;
}

/**
 * Setzt ein Ordnermuster wie '{category}/{correspondent}' oder
 * '{category}/{correspondent}/{year}' zusammen. Leere Teile fallen weg.
 */
export function renderFolderPattern(pattern: string, v: PatternValues): string {
  return pattern
    .split('/')
    .map((part) =>
      part
        .replace('{category}', v.category ?? '')
        .replace('{correspondent}', v.correspondent ?? '')
        .replace('{year}', v.year ? String(v.year) : ''),
    )
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => sanitizeSegment(p))
    .join('/');
}

export const DEFAULT_FILE_TEMPLATE = '{date}_{correspondent}_{subject}';

export interface FileNameValues {
  date?: string | null; // YYYY-MM-DD
  correspondent?: string | null;
  subject?: string | null;
  doc_type?: string | null;
}

/** Erzeugt z. B. '2026-11-03_AOK_Beitragsbescheid.pdf'. */
export function buildFileName(v: FileNameValues, template = DEFAULT_FILE_TEMPLATE): string {
  const subject = v.subject ?? v.doc_type ?? 'Dokument';
  const raw = template
    .replace('{date}', v.date ?? '')
    .replace('{correspondent}', v.correspondent ?? '')
    .replace('{subject}', subject)
    .replace('{doc_type}', v.doc_type ?? '');
  const parts = raw
    .split('_')
    .map((p) => sanitizeSegment(p, '').replace(/\s+/g, '-'))
    .filter(Boolean);
  return `${parts.join('_') || 'Dokument'}.pdf`;
}

/** Hängt ' (2)', ' (3)' … an, bis der Name frei ist (Vergleich ohne Groß/Klein). */
export function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}
