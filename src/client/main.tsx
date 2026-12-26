import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/m-plus-rounded-1c/500.css';
import '@fontsource/m-plus-rounded-1c/800.css';
import './styles.css';
import './fresh';
import { useT } from './store';

const pages = { '/trainer': [lazy(() => import('./pages/Trainer')), 'trainer.title'], '/agent': [lazy(() => import('./pages/Agent')), 'console.title'], '/authorize': [lazy(() => import('./pages/Authorize')), 'auth.approve'], '/operator': [lazy(() => import('./pages/Operator')), 'operator.title'] } as const, World = lazy(() => import('./world/WorldPage'));
/** A page that cannot be loaded or drawn says so instead of staying empty. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> { state = { broken: false }; static getDerivedStateFromError() { return { broken: true }; } render() { return this.state.broken ? <Broken /> : this.props.children; } }
function Broken() { const { t } = useT(); return <div className="boot" role="alert"><p>{t('ui.broken')}</p><button type="button" className="btn primary" onClick={() => location.reload()}>{t('ui.retry')}</button></div>; }
function App() {
  const { l, t } = useT(), hit = pages[location.pathname.replace(/\/$/, '') as keyof typeof pages], Page = hit?.[0] ?? World;
  useEffect(() => { document.documentElement.lang = l; document.title = hit ? `${t(hit[1])} | DOTS ARENA` : `DOTS ARENA | ${t('app.tagline')}`; }, [l]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Guard><Suspense fallback={<p className="boot" role="status">{t('ui.loading')}</p>}><Page /></Suspense></Guard>;
}
createRoot(document.getElementById('root')!).render(<App />);
