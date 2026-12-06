import { useState } from 'react';
import { useApp } from '../context';
import { formatMoney } from '../state';

export function CorrespondentsPage() {
  const { archive } = useApp();
  const [q, setQ] = useState('');
  const stats = new Map<string, { n: number; sum: number }>();
  for (const d of archive.documents) {
    if (!d.correspondent_id) continue;
    const s = stats.get(d.correspondent_id) ?? { n: 0, sum: 0 };
    s.n++;
    s.sum += d.amount ?? 0;
    stats.set(d.correspondent_id, s);
  }
  const list = archive.correspondents.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h1>Absender</h1>
      <div className="toolbar">
        <input type="search" placeholder="Absender suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="list">
        {list.map((c) => (
          <div key={c.id} className="card folder">
            <div>
              <div className="title">{c.name}</div>
              <div className="meta">
                {stats.get(c.id)?.n ?? 0} Dokumente{c.identifiers?.iban ? ` · IBAN ${c.identifiers.iban}` : ''}
              </div>
            </div>
            <div className="meta">{formatMoney(stats.get(c.id)?.sum || null)}</div>
          </div>
        ))}
      </div>
    </>
  );
}
