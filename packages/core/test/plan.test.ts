import { describe, expect, it } from 'vitest';
import { buildExportPlan } from '../src/export/plan';
import type { DocumentRow, Folder } from '../src/types';

const folder = (id: string, path: string, parent_id: string | null): Folder => ({
  id, path, parent_id, name: path.split('/').at(-1)!, origin: 'auto_rule',
  category_id: null, correspondent_id: null, confirmed: true,
});
const doc = (id: string, folder_id: string | null, file_name: string): DocumentRow => ({
  id, folder_id, file_name, category_id: null, correspondent_id: null, title: null, subject: null,
  doc_type: null, doc_date: '2026-11-03', due_date: null, amount: null, currency: null, reference_no: null,
  page_count: 1, file_path: `u/${id}/document.pdf`, status: 'filed', classify_score: 1, extracted: {},
  scanned_at: '2026-11-03T10:00:00Z', server_seq: 1,
});

const folders = [folder('bank', 'Bank', null), folder('spk', 'Bank/Sparkasse', 'bank'), folder('aok', 'Gesundheit/AOK', null)];
const docs = [
  doc('1', 'spk', '2026-11-03_Sparkasse_Kontoauszug.pdf'),
  doc('2', 'spk', '2026-11-03_Sparkasse_Kontoauszug.pdf'),
  doc('3', 'aok', '2026-11-03_AOK_Beitragsbescheid.pdf'),
  doc('4', null, 'Unsortiert.pdf'),
];

describe('buildExportPlan', () => {
  it('exportiert das ganze Archiv als Ordnerbaum', () => {
    expect(buildExportPlan(folders, docs).map((e) => e.relativePath).sort()).toEqual([
      'Bank/Sparkasse/2026-11-03_Sparkasse_Kontoauszug (2).pdf',
      'Bank/Sparkasse/2026-11-03_Sparkasse_Kontoauszug.pdf',
      'Eingang/Unsortiert.pdf',
      'Gesundheit/AOK/2026-11-03_AOK_Beitragsbescheid.pdf',
    ]);
  });
  it('exportiert nur einen Ordner samt Unterordnern', () => {
    expect(buildExportPlan(folders, docs, 'bank').map((e) => e.relativePath)).toEqual([
      'Bank/Sparkasse/2026-11-03_Sparkasse_Kontoauszug.pdf',
      'Bank/Sparkasse/2026-11-03_Sparkasse_Kontoauszug (2).pdf',
    ]);
  });
});
