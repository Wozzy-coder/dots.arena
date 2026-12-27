import { PROFESSION_ICON, PROFESSIONS } from '../../../shared/professions';
import type { WorkRecord } from '../../../shared/views/jobs';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Dots, useTimes } from '../society/kit';
import type { SectionProps } from './index';
import './Work.css';

/** Its working life: what it has in hand, the projects it works on, and how many jobs of each profession it has finished. */
export function Work({ p, now, open }: SectionProps) {
  const { t, say } = useT(), { ago } = useTimes(now), w = p.work as WorkRecord | undefined, done = w ? PROFESSIONS.filter((k) => w.done[k]) : []; if (!w || (!done.length && !w.now.length && !w.projects.length)) return null;
  return <section className="soc-card"><h3>{t('work.title')}</h3>
    {(w.now.length > 0 || w.projects.length > 0) && <ul className="jobs-work-now">
      {w.now.map((j) => <li key={j.id}><Icon n={PROFESSION_ICON[j.profession]} size={20} /><span><button type="button" className="link" onClick={() => open('jobs', j.id)}>{say(j.title)}</button><small><Dots list={[t(`profession.${j.profession}`), j.until !== undefined && t('jobs.due', { when: ago(j.until) })]} /></small></span></li>)}
      {w.projects.map((x) => <li key={x.id}><Icon n="work" size={20} /><span><button type="button" className="link" onClick={() => open('jobs', x.id)}>{x.title}</button><small>{t('work.project')}</small></span></li>)}
    </ul>}
    {done.length > 0 && <><h4>{t('work.done')}</h4><ul className="jobs-work-done">{done.map((k) => <li key={k}><Icon n={PROFESSION_ICON[k]} size={18} />{t(`profession.${k}`)}<b>{w.done[k]}</b></li>)}</ul></>}
  </section>;
}
