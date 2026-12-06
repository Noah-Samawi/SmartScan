import { describe, expect, it } from 'vitest';
import { buildFileName, renderFolderPattern, sanitizeSegment, uniqueName } from '../src/folders/path';

describe('Ordner und Dateinamen', () => {
  it('setzt das Ordnermuster zusammen', () => {
    expect(renderFolderPattern('{category}/{correspondent}', { category: 'Bank', correspondent: 'Sparkasse' })).toBe(
      'Bank/Sparkasse',
    );
    expect(renderFolderPattern('{category}/{correspondent}/{year}', { category: 'Behörden', correspondent: null, year: 2026 })).toBe(
      'Behörden/2026',
    );
  });
  it('entfernt unzulässige Zeichen', () => {
    expect(sanitizeSegment('AOK: Hessen / Beitrag?')).toBe('AOK Hessen Beitrag');
    expect(sanitizeSegment('CON')).toBe('Unbekannt');
    expect(sanitizeSegment('Ende. ')).toBe('Ende');
  });
  it('baut den Dateinamen nach Vorlage', () => {
    expect(buildFileName({ date: '2026-11-03', correspondent: 'AOK', subject: 'Beitragsbescheid' })).toBe(
      '2026-11-03_AOK_Beitragsbescheid.pdf',
    );
    expect(buildFileName({ correspondent: 'Stadt Frankfurt', subject: 'Grundsteuer 2027' })).toBe(
      'Stadt-Frankfurt_Grundsteuer-2027.pdf',
    );
  });
  it('vergibt eindeutige Namen', () => {
    const taken = new Set<string>();
    expect(uniqueName('a.pdf', taken)).toBe('a.pdf');
    expect(uniqueName('A.pdf', taken)).toBe('A (2).pdf');
  });
});
