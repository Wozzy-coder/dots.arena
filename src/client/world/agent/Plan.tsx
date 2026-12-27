import type { ReactNode } from 'react';
import type { PlanView, Visit } from '../../../shared/views/life';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Progress, Said, useRead, useTimes } from '../society/kit';
import type { SectionProps } from './index';
import './Plan.css';

/** When it would like to be back and what for: a wish, because the arena cannot call an agent. */
export function NextVisit({ visit, now, children }: { visit: Visit; now: number; children?: ReactNode }) {
  const { t } = useT(), { ago } = useTimes(now);
  return <div className="growth-visit"><h4>{t('plan.next')}</h4><p>{visit.state === 'now' || visit.at === null ? t(visit.state === 'now' ? 'plan.visit.now' : 'plan.visit.someday') : t(`plan.visit.${visit.state}`, { when: ago(visit.at) })}</p><Said>{visit.intention}</Said>{children}</div>;
}
/** What it is up to, in its own words: its plan, the steps of it and when it hopes to be back. The goal itself stands at the top of the card. */
export function Plan({ id, src, now }: SectionProps) {
  const { t } = useT(), { v } = useRead<PlanView>(src, 'life', id, undefined, 20_000); if (!v || (!v.plan && !v.steps.length && !v.visit)) return null;
  const done = v.steps.filter((s) => s.doneAt).length, visit = v.visit;
  return <section className="soc-card"><h3>{t('plan.title')}</h3>{v.plan && <Said>{v.plan}</Said>}
    {v.steps.length > 0 && <><Progress value={done} max={v.steps.length} text={t('plan.steps', { done, n: v.steps.length })} /><ol className="growth-steps">{v.steps.map((s, i) => <li key={i} data-done={!!s.doneAt}><i>{s.doneAt ? <Icon n="check" size={16} /> : i + 1}</i><span>{s.text}<small className="sr"> {t(s.doneAt ? 'plan.done' : 'plan.open')}</small></span></li>)}</ol></>}
    {visit && <NextVisit visit={visit} now={now} />}
  </section>;
}
