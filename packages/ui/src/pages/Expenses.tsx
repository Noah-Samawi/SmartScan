import { useApp } from '../context';
import { formatMoney } from '../state';

/** Ausgaben: erkannte Beträge aus Rechnungen und Mahnungen, nach Monat und Absender. */
export function ExpensesPage() {
  const { archive } = useApp();
  const names = new Map(archive.correspondents.map((c) => [c.id, c.name]));
  const withAmount = archive.documents.filter((d) => d.amount !== null);
  const byMonth = new Map<string, number>();
  const bySender = new Map<string, number>();
  for (const d of withAmount) {
    const month = (d.doc_date ?? d.scanned_at).slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + d.amount!);
    const sender = d.correspondent_id ? names.get(d.correspondent_id) ?? '–' : '–';
    bySender.set(sender, (bySender.get(sender) ?? 0) + d.amount!);
  }
  const open = withAmount
    .filter((d) => d.due_date && d.due_date >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));

  return (
    <>
      <h1>Ausgaben</h1>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="title">Demnächst fällig</div>
        <table>
          <tbody>
            {open.map((d) => (
              <tr key={d.id}><td>{d.due_date}</td><td>{d.title}</td><td className="num">{formatMoney(d.amount, d.currency ?? 'EUR')}</td></tr>
            ))}
            {open.length === 0 && <tr><td className="meta">Nichts fällig.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="title">Nach Monat</div>
        <table>
          <tbody>
            {[...byMonth].sort((a, b) => b[0].localeCompare(a[0])).map(([m, sum]) => (
              <tr key={m}><td>{m}</td><td className="num">{formatMoney(sum)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <div className="title">Nach Absender</div>
        <table>
          <tbody>
            {[...bySender].sort((a, b) => b[1] - a[1]).map(([s, sum]) => (
              <tr key={s}><td>{s}</td><td className="num">{formatMoney(sum)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
