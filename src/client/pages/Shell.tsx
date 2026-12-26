import type { ReactNode } from 'react';
import { LangSwitch } from '../ui/bits';
import { useT } from '../store';
export function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) { const { t } = useT(); return <div className="page" data-wide={wide}><header className="page-top"><a className="wordmark" href="/">DOTS ARENA</a><span className="grow" /><a href="/?world=online">{t('trainer.toWorld')}</a><LangSwitch /></header><main>{children}</main></div>; }
