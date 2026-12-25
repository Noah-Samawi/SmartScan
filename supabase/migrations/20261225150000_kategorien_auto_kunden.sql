-- Neue System-Kategorien 'Auto' und 'Kunden'.
-- 'Kunden' hat bewusst keine Schlagwörter: Wörter wie "Kundennummer" stehen auf fast jeder
-- fremden Rechnung. Diese Kategorie vergibt nur die KI (siehe process-document).
INSERT INTO category (name, keywords)
SELECT v.name, v.keywords
FROM (VALUES
  ('Auto',   '{Kfz,TÜV,Fahrzeug,Kennzeichen,Autohaus,Werkstatt,Hauptuntersuchung,Fahrgestellnummer}'::text[]),
  ('Kunden', '{}'::text[])
) AS v(name, keywords)
WHERE NOT EXISTS (
  SELECT 1 FROM category c
  WHERE c.owner_id IS NULL AND c.parent_id IS NULL AND c.deleted_at IS NULL AND lower(c.name) = lower(v.name)
);

-- Schlagwörter der System-Kategorien schärfen: 'IBAN', 'Bank', 'Stadt', 'Betrag' und 'Beitrag' stehen auf
-- fast jeder Rechnung und haben sie in falsche Ordner gezogen.
UPDATE category SET keywords = '{Kontoauszug,Kontostand,Girokonto,Depotauszug,Wertpapierabrechnung,Kreditkartenabrechnung}'
  WHERE owner_id IS NULL AND name = 'Bank';
UPDATE category SET keywords = '{Bescheid,Finanzamt,Aktenzeichen,Amt,Behörde,Stadtverwaltung,Landratsamt,Jobcenter,Familienkasse,Ordnungsamt}'
  WHERE owner_id IS NULL AND name = 'Behörden';
UPDATE category SET keywords = '{Rechnung,Rechnungsnummer,Rechnungsdatum,Rechnungsbetrag,Gesamtbetrag,fällig}'
  WHERE owner_id IS NULL AND name = 'Rechnungen';
UPDATE category SET keywords = '{Versicherungsschein,Versicherungsnummer,Versicherungsbeitrag,Police,Haftpflicht,Hausrat}'
  WHERE owner_id IS NULL AND name = 'Versicherungen';
