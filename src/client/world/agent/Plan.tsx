import type { PlanView } from '../../../shared/views/life';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Progress, Said, useRead, When } from '../society/kit';
import type { SectionProps } from './index';
import './Plan.css';

/** What it is up to, in its own words: its plan, the steps of it and when it hopes to be back. The goal itself stands at the top of the card. */
export function Plan({ id, src, now }: SectionProps) {
  const { t } = useT(), { v } = useRead<PlanView>(src, 'life', id, undefined, 20_000); if (!v || (!v.plan && !v.steps.length && !v.visit)) return null;
  const done = v.steps.filter((s) => s.doneAt).length, visit = v.visit;
  return <section className="growth-plan"><h3>{t('plan.title')}</h3>{v.plan && <Said>{v.plan}</Said>}
    {v.steps.length > 0 && <><Progress value={done} max={v.steps.length} text={t('plan.steps', { done, n: v.steps.length })} /><ol className="growth-steps">{v.steps.map((s, i) => <li key={i} data-done={!!s.doneAt}><i>{s.doneAt ? <Icon n="check" size={16} /> : i + 1}</i><span>{s.text}<small className="sr"> {t(s.doneAt ? 'plan.done' : 'plan.open')}</small></span></li>)}</ol></>}
    {visit && <div className="growth-visit"><h4>{t('plan.next')}</h4><p>{t(visit.state === 'now' ? 'plan.visit.now' : visit.at === null ? 'plan.visit.someday' : `plan.visit.${visit.state}`)}{visit.state !== 'now' && visit.at !== null && <> <b><When at={visit.at} now={now} /></b></>}</p><Said>{visit.intention}</Said></div>}
  </section>;
}
