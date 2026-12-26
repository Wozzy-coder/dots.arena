import { lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/m-plus-rounded-1c/500.css';
import '@fontsource/m-plus-rounded-1c/800.css';
import './styles.css';
import { useT } from './store';

const pages = { '/trainer': [lazy(() => import('./pages/Trainer')), 'trainer.title'], '/agent': [lazy(() => import('./pages/Agent')), 'console.title'], '/authorize': [lazy(() => import('./pages/Authorize')), 'auth.approve'] } as const, World = lazy(() => import('./world/WorldPage'));
function App() {
  const { l, t } = useT(), hit = pages[location.pathname.replace(/\/$/, '') as keyof typeof pages], Page = hit?.[0] ?? World;
  useEffect(() => { document.documentElement.lang = l; document.title = hit ? `${t(hit[1])} | DOTS ARENA` : `DOTS ARENA | ${t('app.tagline')}`; }, [l]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Suspense fallback={<p className="boot" role="status">{t('ui.loading')}</p>}><Page /></Suspense>;
}
createRoot(document.getElementById('root')!).render(<App />);
