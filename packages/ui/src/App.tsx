import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Db } from '@smartscan/api';
import { AppContext } from './context';
import { useArchive } from './state';
import type { Platform } from './platform';
import { Login } from './components/Login';
import { AppLock } from './components/AppLock';
import { DocumentsPage } from './pages/Documents';
import { FoldersPage } from './pages/Folders';
import { ScanPage } from './pages/Scan';
import { CorrespondentsPage } from './pages/Correspondents';
import { ExpensesPage } from './pages/Expenses';
import { SettingsPage, useMirror, useWatchFolder } from './pages/Settings';

type Page = 'docs' | 'review' | 'folders' | 'scan' | 'senders' | 'expenses' | 'settings';
const NAV: Array<[Page, string]> = [
  ['docs', 'Dokumente'],
  ['review', 'Zu prüfen'],
  ['folders', 'Ordner'],
  ['scan', 'Scannen'],
  ['senders', 'Absender'],
  ['expenses', 'Ausgaben'],
  ['settings', 'Einstellungen'],
];

function Background() {
  useMirror();
  useWatchFolder();
  return null;
}

export function SmartScanApp({ db, platform }: { db: Db; platform: Platform }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [page, setPage] = useState<Page>('docs');
  const [toast, setToast] = useState<string | null>(null);
  const archive = useArchive(db, Boolean(session));

  useEffect(() => {
    void db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [db]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 5000);
  }, []);

  if (session === undefined) return <div className="center meta">Lade …</div>;
  if (!session) return <Login db={db} />;

  const reviewCount = archive.documents.filter((d) => d.status === 'review' || d.status === 'inbox').length;
  return (
    <AppLock platform={platform}>
      <AppContext.Provider value={{ db, platform, archive, notify }}>
        <Background />
        <div className={`app ${platform.kind === 'mobile' ? 'mobile' : ''}`}>
          <nav>
            <div className="brand">SmartScan DMS</div>
            {NAV.map(([id, label]) => (
              <button key={id} className={page === id ? 'active' : ''} onClick={() => setPage(id)}>
                {label}
                {id === 'review' && reviewCount > 0 && <span className="badge review">{reviewCount}</span>}
              </button>
            ))}
          </nav>
          <main>
            {archive.error && <div className="card error" style={{ marginBottom: 12 }}>{archive.error}</div>}
            {page === 'docs' && <DocumentsPage />}
            {page === 'review' && <DocumentsPage filter="review" />}
            {page === 'folders' && <FoldersPage />}
            {page === 'scan' && <ScanPage />}
            {page === 'senders' && <CorrespondentsPage />}
            {page === 'expenses' && <ExpensesPage />}
            {page === 'settings' && <SettingsPage />}
            {toast && (
              <div className="card" style={{ position: 'fixed', right: 16, bottom: 72, maxWidth: 420 }}>{toast}</div>
            )}
          </main>
        </div>
      </AppContext.Provider>
    </AppLock>
  );
}
