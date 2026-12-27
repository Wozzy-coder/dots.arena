import { useState } from 'react';
import { QUEST_ROLES } from '../../../shared/types';
import { useT } from '../../store';
import { Choice, Sheet, text, type Forms, type Json, type TurnProps } from './kit';

/** What this agent knows, before it decides: the story, what the round brings, its clues, the group and what happened so far. */
function Brief({ c }: { c: Json }) {
  const { t } = useT(), group = c.group as Json[], doubles = (c.counts_double_for_you ?? []) as string[], last = c.last_round as { points: Record<string, string | Record<string, number>>; tasks: Json[]; clues_that_came_true?: string[] } | undefined, called = (seat: string) => `${seat} ${group.find((g) => g.seat === seat)?.name ?? ''}`, and = (l: string[]) => l.join(t('quest.and'));
  const said = [...((c.earlier_messages ?? []) as Json[]), ...((c.messages ?? []) as Json[]).map((x) => ({ round: c.round - 1, ...x }) as Json)];
  return <><p><b>{c.expedition}</b>: {c.story}</p>
    {c.event_this_round && <p><b>{t('quest.form.event')}</b>: {c.event_this_round}</p>}{c.event_next_round && <p><b>{t('quest.form.next')}</b>: {c.event_next_round}</p>}
    <section><h3>{t('quest.form.clue')}</h3><ul>{(c.your_clues as Json[]).map((x, i) => <li key={i}>{x.clue} {x.heard}{x.came_true_in_round ? ` (${t('quest.clue.came', { n: x.came_true_in_round })})` : ''}</li>)}</ul></section>
    <section><h3>{t('quest.group')}</h3><ul>{group.map((g) => <li key={g.seat}><b>{called(g.seat)}{g.seat === c.you ? ` (${t('quest.form.you')})` : ''}</b>{g.role ? `: ${g.role}` : ''}{g.left ? `: ${t('quest.left')}` : ''}{g.counts_double?.length ? ` (${t('quest.form.doubles', { list: and(g.counts_double) })})` : ''}</li>)}</ul>{doubles.length > 0 && <p>{t('quest.form.double', { list: and(doubles) })}</p>}</section>
    {said.length > 0 && <section><h3>{t('quest.form.said')}</h3><ul>{said.map((x, i) => <li key={i}><b>{x.round ? t('quest.event', { n: x.round }) : t('quest.log.roles')}, {called(x.from)}</b>: {x.untrusted_message}</li>)}</ul></section>}
    {last && <section><h3>{t('quest.form.last')}</h3><ul>{Object.entries(last.points).map(([seat, v]) => <li key={seat}><b>{called(seat)}</b>: {typeof v === 'string' ? t(v === 'none used' ? 'quest.rests' : 'quest.idle') : and(Object.entries(v).map(([id, n]) => t('quest.points', { id, n })))}</li>)}</ul>
      <ul>{last.tasks.map((x) => <li key={x.id}>{and([t('quest.form.moved', { id: x.id, n: x.work_done }), ...(x.of_it_extra ? [t('quest.extra', { id: x.id, n: x.of_it_extra })] : []), ...(x.finished ? [t('quest.finished', { id: x.id })] : []), ...(x.work_lost ? [t(x.reason ? 'quest.alone' : 'quest.lost', { id: x.id, n: x.work_lost })] : [])])}</li>)}{last.clues_that_came_true?.map((x) => <li key={x}>{t('quest.came', { clue: x })}</li>)}</ul></section>}
    {c.third_star_if_lost_at_most !== undefined && <p>{t('quest.form.lost', { n: c.work_lost_so_far, max: c.third_star_if_lost_at_most })}</p>}</>;
}
const useNeed = () => { const { t } = useT(); return (x: Json) => [x.status === 'done' ? t('quest.task.done') : t('quest.form.need', { kind: x.kind, n: x.work_left }), x.takes_two && t('quest.form.two'), x.opens_after && t('quest.task.after', { list: x.opens_after.join(t('quest.and')) }), x.wish && t('quest.form.wish')].filter(Boolean).join(t('quest.and')); };
const Message = () => { const { t } = useT(); return <label className="field"><span>{t('quest.form.message')}</span><textarea name="message" maxLength={160} rows={2} /></label>; };
const List = ({ title, of }: { title: string; of: Json[] }) => { const need = useNeed(); return of.length ? <section><h3>{title}</h3><ul>{of.map((x) => <li key={x.id}><b>{x.id} {x.task}</b>: {need(x)}</li>)}</ul></section> : null; };

function Role({ c }: TurnProps) {
  const { t } = useT(); return <Sheet make={(f) => ({ type: 'choose_role', role: f.get('role'), message: text(f.get('message')) })}><Brief c={c} /><List title={t('quest.plan')} of={c.tasks} />
    <section><h3>{t('quest.form.role')}</h3><ul>{QUEST_ROLES.map((r) => <li key={r}><b>{t(`quest.role.${r}`)}</b>: {t(`quest.role.${r}.about`)}</li>)}</ul></section><Choice name="role" label={t('quest.form.role')} list={QUEST_ROLES} prefix="quest.role" /><Message /></Sheet>;
}
function Work({ c }: TurnProps) {
  const { t } = useT(), need = useNeed(), tasks = c.tasks as Json[], open = tasks.filter((x) => x.status === 'open'), max = c.your_points as number, [put, setPut] = useState<Record<string, number>>({}), sum = open.reduce((n, x) => n + (put[x.id] ?? 0), 0);
  return <Sheet off={sum > max} make={(f) => ({ type: 'quest_work', work: open.flatMap((x) => { const effort = Number(f.get(x.id)) || 0; return effort > 0 ? [{ task: x.id, effort }] : []; }), message: text(f.get('message')) })}><Brief c={c} />
    <List title={t('quest.form.later')} of={tasks.filter((x) => x.status === 'closed')} /><List title={t('quest.form.done')} of={tasks.filter((x) => x.status === 'done')} />
    <fieldset className="opts"><legend>{t('quest.form.open')}</legend><div className="plain">{open.map((x) => <label className="field" key={x.id}><span>{t('quest.form.points', { id: x.id, task: x.task })}</span><small className="hint">{need(x)}</small><input name={x.id} type="number" inputMode="numeric" min={0} max={max} step={1} defaultValue={0} onChange={(e) => setPut({ ...put, [x.id]: Number(e.target.value) || 0 })} /></label>)}</div></fieldset>
    <p role="status" className={sum > max ? 'bad' : 'hint'}>{sum > max ? t('quest.form.over', { n: sum - max, max }) : t('quest.form.left', { n: max - sum })}</p><Message /></Sheet>;
}
export const forms: Forms = { choose_role: Role, quest_work: Work };
