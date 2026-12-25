import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Db } from '@smartscan/api';
import { AppContext } from './context';
import { useArchive } from './state';
import { useRecognition } from './recognition';
import { isRecoveryLink } from './auth';
import type { Platform } from './platform';
import { Login, NewPassword } from './components/Login';
import { AppLock } from './components/AppLock';
import { Icon, type IconName } from './components/Icon';
import { useInputDialog } from './components/InputDialog';
import { DocumentsPage } from './pages/Documents';
import { FoldersPage } from './pages/Folders';
import { ScanPage } from './pages/Scan';
import { CorrespondentsPage } from './pages/Correspondents';
import { ExpensesPage } from './pages/Expenses';
import { SettingsPage, useMirror, useWatchFolder } from './pages/Settings';

type Page = 'docs' | 'review' | 'scan' | 'folders' | 'senders' | 'expenses' | 'settings' | 'more';
interface NavItem { id: Page; label: string; icon: IconName; secondary?: boolean }
/** secondary: auf dem Handy unter „Mehr“ */
const NAV: NavItem[] = [
  { id: 'docs', label: 'Dokumente', icon: 'docs' },
  { id: 'review', label: 'Prüfen', icon: 'review' },
  { id: 'scan', label: 'Scannen', icon: 'scan' },
  { id: 'folders', label: 'Ordner', icon: 'folder' },
  { id: 'senders', label: 'Absender', icon: 'user', secondary: true },
  { id: 'expenses', label: 'Ausgaben', icon: 'money', secondary: true },
  { id: 'settings', label: 'Einstellungen', icon: 'settings', secondary: true },
];

function Background() {
  useMirror();
  useWatchFolder();
  return null;
}

export function SmartScanApp({ db, platform }: { db: Db; platform: Platform }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(isRecoveryLink);
  const [toast, setToast] = useState<string | null>(null);
  const notify = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    void db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, [db]);

  if (session === undefined) return <div className="center meta">Lade …</div>;
  if (!session) return <Login db={db} />;
  if (recovery) {
    return <NewPassword db={db} onDone={() => { setRecovery(false); notify('Dein neues Passwort ist gespeichert.'); }} />;
  }
  return (
    <AppLock platform={platform}>
      {/* key: beim Kontowechsel nichts vom vorigen Konto behalten */}
      <Shell key={session.user.id} db={db} platform={platform} notify={notify} />
      {toast && <Toast key={toast} text={toast} />}
    </AppLock>
  );
}

/** Als Popover, damit Meldungen auch über geöffneten Dialogen sichtbar sind. */
function Toast({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.showPopover?.(), []);
  return <div ref={ref} popover="manual" className="toast" role="status">{text}</div>;
}

function Shell({ db, platform, notify }: { db: Db; platform: Platform; notify: (msg: string) => void }) {
  const [page, setPage] = useState<Page>('docs');
  // Erneutes Tippen auf denselben Menüpunkt führt zurück an den Anfang der Seite
  const [visit, setVisit] = useState(0);
  const { ask, dialog } = useInputDialog();
  const archive = useArchive(db, true);
  const recognize = useRecognition(db, archive, notify);
  const open = (id: Page) => { setPage(id); setVisit((v) => v + 1); window.scrollTo(0, 0); };

  const reviewCount = archive.documents.filter((d) => d.status === 'review' || d.status === 'inbox' || d.status === 'error').length;
  const secondary = NAV.filter((n) => n.secondary);
  const inMore = page === 'more' || secondary.some((n) => n.id === page);
  return (
    <AppContext.Provider value={{ db, platform, archive, notify, ask, recognize }}>
      <Background />
      <div className="app">
        <nav aria-label="Hauptmenü">
          <div className="brand">SmartScan DMS</div>
          {NAV.map((n) => (
            <button key={n.id} className={`${page === n.id ? 'active' : ''} ${n.secondary ? 'secondary' : ''} nav-${n.id}`}
              aria-current={page === n.id ? 'page' : undefined} onClick={() => open(n.id)}>
              <Icon name={n.icon} /><span>{n.label}</span>
              {n.id === 'review' && reviewCount > 0 && <span className="count">{reviewCount}</span>}
            </button>
          ))}
          <button className={`nav-more ${inMore ? 'active' : ''}`} onClick={() => open('more')}><Icon name="more" /><span>Mehr</span></button>
        </nav>
        <main key={visit}>
          {archive.error && (
            <div className="card error" role="alert">
              Die Dokumente konnten nicht geladen werden. <button onClick={() => void archive.reload()}>Erneut versuchen</button>
              <div className="meta">{archive.error}</div>
            </div>
          )}
          {page === 'docs' && <DocumentsPage />}
          {page === 'review' && <DocumentsPage filter="review" />}
          {page === 'folders' && <FoldersPage />}
          {page === 'scan' && <ScanPage />}
          {page === 'senders' && <CorrespondentsPage />}
          {page === 'expenses' && <ExpensesPage />}
          {page === 'settings' && <SettingsPage />}
          {page === 'more' && (
            <>
              <h1>Mehr</h1>
              <div className="list">
                {secondary.map((n) => (
                  <button key={n.id} className="card menu-row" onClick={() => open(n.id)}>
                    <Icon name={n.icon} /><span>{n.label}</span><Icon name="next" size={18} />
                  </button>
                ))}
              </div>
            </>
          )}
        </main>
        {dialog}
      </div>
    </AppContext.Provider>
  );
}
