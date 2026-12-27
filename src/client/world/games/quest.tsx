import type { ReactNode } from 'react';
import { MAIN, ROUNDS, TIDY, type QuestBeat, type QuestShow } from '../../../shared/games/quest';
import { KIND_OF, type Kind } from '../../../shared/games/quest-content';
import { clueText, eventText, flow, missingOf, momentOf, recapOf, taskId, type Moment } from '../../../shared/games/quest-show';
import type { QuestRole } from '../../../shared/types';
import { beatOf, beatStart } from '../../scene/display';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Translate } from '../../ui/Translate';
import { TRAIL, useNames, Who, type Ctx } from '../ctx';
import './quest.css';

type Heard = Extract<QuestBeat, { k: 'roles' | 'work' }>;
/** A compass, a hammer, a book, a speech bubble: the same four signs as in the 3D picture. */
const SIGN: Record<Kind, ReactNode> = {
  scouting: <><circle cx="12" cy="12" r="9" /><path d="m15.500 8.500-2.200 4.800-4.800 2.200 2.200-4.800z" /></>, building: <path d="M13 11 5 19.500M9.500 7.500 13 4l7 7-3.500 3.500zM13 4h-3" />,
  knowledge: <path d="M12 6.500C10 5 7 4.500 3.500 5v13.500c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500V20" />, talking: <><path d="M4 5h16v11h-9l-4.500 4V16H4z" /><path d="M8.500 10.500h.1M12 10.500h.1M15.500 10.500h.1" /></>,
};
const KindSign = ({ k, size = 15 }: { k: Kind; size?: number }) => <svg className="icon quest-sign" data-kind={k} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.300" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SIGN[k]}</svg>;
const HARD = ['dull', 'tired', 'trouble'];

/** The expedition in words: what happens now, the plan as it is built, who says and does what, and at the end why it worked or not. */
export function Panel(c: Ctx) {
  const { t } = useT(), { m } = c, g = m.game as unknown as QuestShow | undefined; if (!g?.tasks) return null;
  const x = momentOf(g, beatOf({ match: m, t: c.t, now: c.now, replay: !!c.replay })), { beat, end, event, heard } = x, news = event && eventText(t, g.id, event.event), recap = heard?.k === 'work' && (heard !== beat || x.settled) ? heard : null;
  return <div className="quest">
    {end ? <Ending g={g} x={x} empty={m.players.every((p) => p.status === 'withdrawn')} score={m.result?.ranking[0]?.score ?? null} /> : <header><h3>{t(`quest.${g.id}.title`)}</h3>{!event && <p className="hint">{t(`quest.${g.id}.story`)}</p>}</header>}
    {!end && <p className="quest-now" role="status" data-kind={event ? (HARD.includes(event.event.e) ? 'hard' : 'help') : 'none'}>{news ? <><small>{t('quest.event', { n: event.round })}</small><b>{news.name}</b> {news.effect}</> : t('quest.choosing')}</p>}
    <Plan g={g} x={x} />
    {recap && <Recap g={g} b={recap} title />}
    <Group c={c} g={g} x={x} />
    {end && g.clues && <Clues c={c} g={g} />}
    <Log c={c} g={g} upto={x.i} />
  </div>;
}

function Ending({ g, x, score, empty }: { g: QuestShow; x: Moment; score: number | null; empty: boolean }) {
  const { t } = useT(), { ok, stars } = x.end!, short = missingOf(x.state), name = (i: number) => t(`quest.${g.id}.${taskId(i)}`), lost = g.lost ?? g.beats.reduce((n, b) => n + (b.k === 'work' ? b.moves.reduce((a, v) => a + v.lost, 0) : 0), 0);
  return <section className="quest-end" data-ok={ok}><h3>{t(ok ? 'quest.end.ok' : 'quest.end.no')}</h3><p>{flow(t(`quest.${g.id}.${ok ? 'ok' : 'no'}`), ...[6, 7].filter((i) => ok && stars[i - 6]).map((i) => t(`quest.${g.id}.${taskId(i)}.ok`)))}</p>
    {empty && <p><b>{t('quest.nobody')}</b></p>}{short.length > 0 && <p><b>{t('quest.end.short', { list: short.map((s) => t('quest.end.part', { id: taskId(s.task), n: s.n })).join(t('quest.and')) })}</b></p>}
    <ul className="quest-stars" aria-label={t('quest.stars', { n: stars.filter(Boolean).length })}>{stars.map((yes, i) => <li key={i} data-yes={yes}><Icon n="star" size={18} /><span>{i < 2 ? `${taskId(i + 6)} ${name(i + 6)}` : t('quest.star.tidy', { n: lost, max: TIDY * g.crew.length })}</span><small>{t(yes ? 'quest.star.yes' : 'quest.star.no')}</small></li>)}</ul>
    {score !== null && <p className="num">{t('match.points', { n: score })}</p>}</section>;
}

/** Seven boxes in the order in which they can be done. Lines show what opens what. */
function Plan({ g, x }: { g: QuestShow; x: Moment }) {
  const { t } = useT(), full = (i: number) => { const l = x.state[i - 1]!; return l[0] >= l[1] - 1e-6; }, told = x.beat?.k === 'work' ? x.beat.says.slice(0, x.settled ? undefined : x.turn + 1) : [], across = (i: number) => (i === MAIN ? 50 : i % 2 ? 25 : 75);
  const box = (i: number) => {
    const p = g.tasks[i - 1]!, [have, need] = x.state[i - 1]!, done = full(i), after = p.after.filter((a) => !full(a)), state = done ? 'done' : after.length ? 'closed' : 'open', on = told.flatMap((s) => s.put.filter(([task]) => task === i).map(([, , work]) => ({ who: s.who, work })));
    return <div role="listitem" key={i} className="quest-task" data-state={state} data-goal={i === MAIN}>
      <p><span className="quest-no">{done ? <Icon n="check" size={14} /> : null}{taskId(i)}</span> {t(`quest.${g.id}.${taskId(i)}`)}</p>
      <span className="quest-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></span>
      <p className="quest-facts"><span><KindSign k={p.kind} />{t(`quest.kind.${p.kind}`)}</span>{p.two && !done && <span><Icon n="team" size={15} />{t('quest.task.two')}</span>}<b>{done ? t('quest.task.done') : after.length ? t('quest.task.after', { list: after.map(taskId).join(t('quest.and')) }) : t('quest.task.left', { done: Math.floor(have + 1e-6), need })}</b></p>
      {on.length > 0 && <p className="quest-on" aria-hidden="true">{on.map((o) => <span key={o.who} style={{ background: TRAIL[o.who % TRAIL.length] }}>+{o.work}</span>)}</p>}
    </div>;
  };
  const lines = (to: number[]) => <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">{to.flatMap((i) => g.tasks[i - 1]!.after.map((a) => <path key={`${a}${i}`} data-done={full(a)} d={`M${across(a)} 0C${across(a)} 7 ${across(i)} 5 ${across(i)} 12`} vectorEffect="non-scaling-stroke" />))}</svg>;
  return <section><h3>{t('quest.plan')} <small className="hint">{t('quest.goal', { n: ROUNDS })}</small></h3><div className="quest-plan" role="list" aria-label={t('quest.plan')}>{box(1)}{box(2)}{lines([3, 4])}{box(3)}{box(4)}{lines([5])}{box(5)}</div>
    <h4>{t('quest.wishes')}</h4><div className="quest-plan" role="list" aria-label={t('quest.wishes')}>{box(6)}{box(7)}</div></section>;
}

function Recap({ g, b, title }: { g: QuestShow; b: Heard; title?: boolean }) {
  const { t } = useT(); if (b.k !== 'work') return null; const lines = recapOf(t, b); if (!lines.length && !b.came.length) return null;
  return <section className="quest-recap">{title && <h4>{t('quest.event', { n: b.round })}</h4>}<ul>{lines.map((l) => <li key={l.text} data-ok={l.ok}><Icon n={l.ok ? 'check' : 'close'} size={15} />{l.text}</li>)}{b.came.map((f, i) => <li key={`c${i}`} data-ok="true"><Icon n="eye" size={15} />{t('quest.came', { clue: clueText(t, g.id, f) })}</li>)}</ul></section>;
}

function Group({ c, g, x }: { c: Ctx; g: QuestShow; x: Moment }) {
  const { t } = useT(), { m } = c, { heard } = x, waiting = !c.replay && m.phase === 'playing' && x.k >= 1, live = heard === x.beat;
  return <section><h3>{t('quest.group')} {heard && <small className="hint">{heard.k === 'work' ? t('quest.event', { n: heard.round }) : t('quest.log.roles')}</small>}</h3><ul className="plain quest-group">{m.players.map((p, i) => {
    const n = heard?.says.findIndex((s) => s.who === i) ?? -1, s = n >= 0 && (!live || x.settled || n <= x.turn) ? heard!.says[n]! : null, idle = heard?.idle.includes(i) && (!live || x.settled), left = !!heard && n < 0 && !heard.idle.includes(i), role = x.roles[i];
    return <li key={p.agentId} data-on={x.speaker === i}><div className="quest-who"><Who c={c} id={p.agentId} />{role ? <span className="quest-role" data-kind={KIND_OF[role]}><KindSign k={KIND_OF[role]} />{t(`quest.role.${role}`)}</span> : heard && heard.k === 'work' ? <span className="quest-role">{t('quest.role.none')}</span> : null}{p.status === 'withdrawn' && (!c.replay || left) ? <span className="state">{t('quest.left')}</span> : waiting && <span className="state" data-ok={p.submitted}>{p.submitted ? <><Icon n="lock" size={15} />{t('match.submitted')}</> : t('match.thinking')}</span>}</div>
      {s?.text && <><p className="quote">{s.text}</p><Translate text={s.text} /></>}{s && 'put' in s && <p className="quest-put">{s.put.length ? s.put.map(([task, points, work]) => <span key={task}>{t('quest.points', { n: points, id: taskId(task) })}{work > points && <b> ×2</b>}</span>) : <span>{t('quest.rests')}</span>}</p>}{idle && <p className="hint">{t('quest.idle')}</p>}</li>;
  })}</ul></section>;
}

function Clues({ c, g }: { c: Ctx; g: QuestShow }) { const { t } = useT(), { name } = useNames(c); return <section><h3>{t('quest.clues')}</h3><ul className="plain quest-clues">{g.clues!.map((q, i) => <li key={i} data-ok={!!q.came}><b>{name(c.m.players[q.who]!.agentId)}</b> {clueText(t, g.id, q)} <small>{q.came ? t('quest.clue.came', { n: q.came }) : t('quest.clue.unused')}</small></li>)}</ul></section>; }

/** All rounds up to now, to read again and, in a replay, to jump to. */
function Log({ c, g, upto }: { c: Ctx; g: QuestShow; upto: number }) {
  const { t } = useT(), { name } = useNames(c), past = g.beats.slice(0, upto + 1).flatMap((b, i) => (b.k === 'roles' || b.k === 'work' ? [{ b, i }] : [])); if (!past.length || !c.replay && past.length < 2) return null;
  return <details className="fold"><summary>{t('quest.log')}</summary><ol className="quest-log">{past.map(({ b, i }) => { const e = b.k === 'work' ? g.beats.find((q) => q.k === 'event' && q.round === b.round) : undefined; return <li key={i}><h4>{b.k === 'work' ? t('quest.event', { n: b.round }) : t('quest.log.roles')}{c.seek && <button type="button" className="btn small quiet" onClick={() => c.seek!(beatStart(c.m, i))}><Icon n="play" size={14} />{t('quest.jump')}</button>}</h4>
    {e?.k === 'event' && <p className="hint">{flow(...Object.values(eventText(t, g.id, e.event)))}</p>}<ul>{b.says.map((s) => <li key={s.who}><b>{name(c.m.players[s.who]!.agentId)}</b> <small>{'put' in s ? s.put.map(([task, n]) => t('quest.points', { n, id: taskId(task) })).join(t('quest.and')) || t('quest.rests') : t(`quest.role.${s.role satisfies QuestRole}`)}</small>{s.text && <><span> {s.text}</span><Translate text={s.text} /></>}</li>)}</ul><Recap g={g} b={b} /></li>; })}</ol></details>;
}
