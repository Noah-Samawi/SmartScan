import { describe, expect, it } from 'vitest';
import { detectCategory, detectCorrespondent, detectDocType, extractFields } from '../src/classify/rules';

const rules = [
  { name: 'Bank', keywords: ['Kontoauszug', 'IBAN', 'Sparkasse'] },
  { name: 'Gesundheit', keywords: ['AOK', 'Krankenkasse', 'Beitragsbescheid'] },
  { name: 'Rechnungen', keywords: ['Rechnung', 'Rechnungsnummer', 'fällig'] },
  { name: 'Mahnungen', keywords: ['Mahnung', 'Zahlungserinnerung', 'Mahngebühr'] },
];

describe('detectCategory', () => {
  it('erkennt eine Mahnung vor einer Rechnung', () => {
    const text = 'Mahnung zur Rechnung Rechnungsnummer 4711. Bitte zahlen Sie die Mahngebühr.';
    expect(detectCategory(text, rules)?.name).toBe('Mahnungen');
  });
  it('erkennt Gesundheit bei AOK', () => {
    expect(detectCategory('AOK Hessen – Ihr Beitragsbescheid 2026', rules)?.name).toBe('Gesundheit');
  });
  it('erkennt eine Werkstattrechnung als Auto', () => {
    const auto = { name: 'Auto', keywords: ['Kfz', 'TÜV', 'Fahrzeug', 'Kennzeichen', 'Werkstatt'] };
    const text = 'Kfz-Werkstatt Muster: Rechnung, Rechnungsnummer 12. Fahrzeug mit Kennzeichen F-AB 123, TÜV neu';
    expect(detectCategory(text, [...rules, auto])?.name).toBe('Auto');
  });
  it('findet kurze Schlagwörter nur als ganzes Wort', () => {
    const amt = [{ name: 'Behörden', keywords: ['Amt'] }];
    expect(detectCategory('Gesamtbetrag 20,00 €', amt)).toBeNull();
    expect(detectCategory('Amt für Wohnungswesen', amt)?.name).toBe('Behörden');
  });
  it('gibt null ohne Treffer zurück', () => {
    expect(detectCategory('Liebe Grüße aus dem Urlaub', rules)).toBeNull();
  });
});

describe('extractFields', () => {
  const letter = `Stadtwerke Musterstadt
Musterstadt, 03.11.2026
Rechnungsnummer: RE-2026-00815
Gesamtbetrag 1.234,56 € zahlbar bis 17.11.2026
IBAN DE89 3704 0044 0532 0130 00`;

  it('liest Datum, Fälligkeit, Betrag, IBAN und Rechnungsnummer', () => {
    const f = extractFields(letter);
    expect(f.doc_date).toBe('2026-11-03');
    expect(f.due_date).toBe('2026-11-17');
    expect(f.amount).toBe(1234.56);
    expect(f.currency).toBe('EUR');
    expect(f.iban).toBe('DE89370400440532013000');
    expect(f.reference_no).toBe('RE-2026-00815');
  });
});

describe('Erkennung ohne KI', () => {
  it('liest den Absender aus der Zeile über dem Adressfeld', () => {
    expect(detectCorrespondent('Muster Energie GmbH · Hauptstr. 1 · 60311 Frankfurt\nHerrn\nMax Beispiel')).toBe('Muster Energie');
    expect(detectCorrespondent('Finanzamt Frankfurt\nPostfach 1\nBescheid für 2025')).toBe('Finanzamt Frankfurt');
  });
  it('erkennt einen bekannten Absender wieder, auch mitten im Text', () => {
    const known = [{ name: 'Telekom', aliases: ['Telekom Deutschland GmbH'] }];
    expect(detectCorrespondent('Ihre Rechnung\nTelekom Deutschland GmbH, Bonn', known)).toBe('Telekom');
    expect(detectCorrespondent('Telekommunikation allgemein', known)).toBeNull();
  });
  it('erkennt den Dokumenttyp, Mahnung vor Rechnung', () => {
    expect(detectDocType('Mahnung zur Rechnung 12')).toBe('Mahnung');
    expect(detectDocType('Kündigung Ihres Vertrags')).toBe('Kündigung');
    expect(detectDocType('Einkommensteuerbescheid 2025')).toBe('Bescheid');
    expect(detectDocType('Ihre Stromrechnung')).toBe('Rechnung');
    expect(detectDocType('Hallo')).toBeNull();
  });
});
