import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/m-plus-rounded-1c/500.css';
import '@fontsource/m-plus-rounded-1c/800.css';
import './styles.css';
import './fresh';
import { useT } from './store';

const pages = { '/trainer': [lazy(() => import('./pages/Trainer')), 'trainer.title'], '/agent': [lazy(() => import('./pages/Agent')), 'console.title'], '/authorize': [lazy(() => import('./pages/Authorize')), 'auth.approve'], '/operator': [lazy(() => import('./pages/Operator')), 'operator.title'] } as const, World = lazy(() => import('./world/WorldPage'));
/** Whether a part of the page did not arrive, in the words of the different browsers. Everything else is a mistake of the page itself. */
const notLoaded = (e: unknown) => /dynamically imported module|importing a module script|preload css|loading (?:css )?chunk/i.test(String(e));
/** A page that cannot be loaded or drawn says which of the two it is instead of staying empty. */
class Guard extends Component<{ children: ReactNode }, { why?: 'ui.broken' | 'ui.crashed' }> { state: { why?: 'ui.broken' | 'ui.crashed' } = {}; static getDerivedStateFromError(e: unknown) { return { why: notLoaded(e) ? 'ui.broken' : 'ui.crashed' }; } render() { return this.state.why ? <Broken why={this.state.why} /> : this.props.children; } }
function Broken({ why }: { why: string }) { const { t } = useT(); return <div className="boot" role="alert"><p>{t(why)}</p><button type="button" className="btn primary" onClick={() => location.reload()}>{t('ui.restart')}</button></div>; }
function App() {
  const { l, t } = useT(), hit = pages[location.pathname.replace(/\/$/, '') as keyof typeof pages], Page = hit?.[0] ?? World;
  useEffect(() => { document.documentElement.lang = l; document.title = hit ? `${t(hit[1])} | DOTS ARENA` : `DOTS ARENA | ${t('app.tagline')}`; }, [l]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Guard><Suspense fallback={<p className="boot" role="status">{t('ui.loading')}</p>}><Page /></Suspense></Guard>;
}
createRoot(document.getElementById('root')!).render(<App />);
