import { useState } from 'react';
import { PARTS, type DebateShow, type SpeechBeat } from '../../../shared/games/debate';
import { verdictScore } from '../../../shared/games/match';
import { DEBATE_CRITERIA, type DebateCriterion, type Verdict } from '../../../shared/types';
import { beatStart } from '../../scene/display';
import { leanOf, momentOf, pieceAt, pieces, SIDES, type Moment } from '../../scene/games/debate-moment';
import { api, errorKey, hasKey, settingsCell, useCell, useT } from '../../store';
import { Icon } from '../../ui/icons';
import { Translate } from '../../ui/Translate';
import { useNames, Who, type Ctx } from '../ctx';
import './debate.css';

const Sign = ({ of, size }: { of: number; size: number }) => <svg className="debate-sign" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={SIDES[of]!.sign} fill={SIDES[of]!.color} /></svg>;
/** How often each mark counts, read off the formula of the engine. */
const NONE = Object.fromEntries(DEBATE_CRITERIA.map((k) => [k, 0])) as Record<DebateCriterion, number>, WEIGHT = Object.fromEntries(DEBATE_CRITERIA.map((k) => [k, Math.round(verdictScore({ ...NONE, [k]: 1 } as unknown as Verdict) * 10)])) as Record<DebateCriterion, number>;
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);

/** The same scale as on the stage. */
function Scale({ m, still, label }: { m: Moment; still: boolean; label: string }) {
  const lean = leanOf(m, still), end = (k: number) => ({ x: 50 + k * 34 * Math.cos(lean), y: 16 - k * 34 * Math.sin(lean) });
  return <svg className="debate-scale" viewBox="0 0 100 82" role="img" aria-label={label}><path d="M50 14v60M36 76h28" stroke="#8f6440" strokeWidth="5" strokeLinecap="round" /><path d={`M${end(-1).x} ${end(-1).y}L${end(1).x} ${end(1).y}`} stroke="#d99a2b" strokeWidth="4.500" strokeLinecap="round" /><circle cx="50" cy="16" r="5.500" fill="#d99a2b" stroke="#8f6440" strokeWidth="2" />
    {[-1, 1].map((k, i) => { const { x, y } = end(k), n = m.heard.filter((b) => b.by === i && b.text !== null && b !== m.speech).length; return <g key={k} transform={`translate(${x} ${y})`}><path d="M-12 26 0 0 12 26" fill="none" stroke="#8f6440" strokeWidth="1.300" />{Array.from({ length: n }, (_, j) => <rect key={j} x={j === 2 ? -4 : j ? 0.500 : -8.500} y={j === 2 ? 14.500 : 20} width="8" height="5.500" rx="2" fill="#fffaf0" stroke={SIDES[i]!.color} strokeWidth="1.200" />)}<path d="M-14.500 25.500h29a14.500 9 0 0 1-29 0z" fill={SIDES[i]!.color} /></g>; })}</svg>;
}
/** A speech. While it is being given, the part that is just said stands out, the same as in the bubble on the stage. */
function Words({ text, k }: { text: string; k: number | null }) {
  if (k === null) return <><p className="debate-words">{text}</p><Translate text={text} /></>;
  const all = pieces(text), on = pieceAt(all, k); let at = 0; for (const p of all) { at = Math.max(at, text.indexOf(p, at)); if (p === on) break; at += p.length; }
  // A screen reader hears the whole speech once, not again with every part that lights up.
  return <><p className="debate-hidden" aria-live="polite">{text}</p><p className="debate-words" aria-hidden="true">{text.slice(0, at)}<mark>{text.slice(at, at + on.length)}</mark>{text.slice(at + on.length)}</p></>;
}
function Speech({ c, game, b, k = null }: { c: Ctx; game: DebateShow; b: SpeechBeat; k?: number | null }) {
  const { t, l } = useT(), side = game.sides[b.by]!, { name } = useNames(c), i = game.beats.indexOf(b);
  return <article className="debate-speech" data-side={b.by} data-now={k !== null}><header><Sign of={b.by} size={17} /><b>{name(side.id)}</b><span>{t(`debate.part.${PARTS[b.part]}`)}{k === null && ` · ${side.label[l]}`}</span>{k !== null ? <em>{t('debate.now')}</em> : c.replay && c.seek && <button type="button" className="debate-jump" aria-label={`${t('debate.jump')}: ${name(side.id)}, ${t(`debate.part.${PARTS[b.part]}`)}`} title={t('debate.jump')} onClick={() => c.seek!(beatStart(c.m, i))}><Icon n="play" size={16} /></button>}</header>{b.text === null ? <p className="hint">{t('debate.silent')}</p> : <Words text={b.text} k={k} />}</article>;
}
/** Who won, and where the difference came from. */
function Outcome({ c, x }: { c: Ctx; x: Moment }) {
  const { t, l } = useT(), { m } = c, { name } = useNames(c), votes = m.verdict?.votes ?? [], won = m.result?.winners ?? [], local = m.players[0]?.provenance === 'LOCAL_SIMULATION', ids = x.game.sides.map((s) => s.entry);
  if (!x.scores) return <section className="debate-outcome"><h3>{t('debate.verdict')}</h3>{won.length === 1 && <p className="lead"><b>{name(won[0]!)}: {t('debate.note.unjudged')}</b></p>}<p className="hint">{t('debate.unjudged')}</p></section>;
  const marks = DEBATE_CRITERIA.map((k) => ({ k, of: ids.map((id) => mean(votes.flatMap((v) => v.ballots.filter((b) => b.entry_id === id).map((b) => b[k])))) as [number, number] })), best = won.length === 1 ? x.game.sides.findIndex((s) => s.id === won[0]) : -1;
  const gain = ({ k, of }: (typeof marks)[number]) => (of[best]! - of[1 - best]!) * WEIGHT[k], top = best < 0 ? null : [...marks].sort((a, b) => gain(b) - gain(a))[0]!;
  const judge = (id: string) => (id === 'ai-judge' ? t('ogiri.aiJudge') : id.startsWith('simjudge-') ? t('ogiri.simJudge', { x: id.slice(-1).toUpperCase() }) : c.snap.agents.find((a) => a.id === id)?.name ?? t('ogiri.judge')), human = ids.map((id) => m.verdict?.entries.find((e) => e.id === id)?.human ?? 0);
  const head = (i: 0 | 1) => <th scope="col"><Sign of={i} size={16} /> {name(x.game.sides[i]!.id)}</th>, cell = (of: [number, number], i: 0 | 1) => { const bar = <i style={{ width: `${of[i] * 11}%`, background: SIDES[i].color }} aria-hidden="true" />, n = of[i].toFixed(1); return <td data-more={of[i] > of[1 - i]!}>{i ? <>{n}{bar}</> : <>{bar}{n}</>}</td>; };
  return <section className="debate-outcome"><h3>{t('debate.verdict')}</h3><p className="lead"><b>{best < 0 ? t('debate.drawn') : t('debate.won', { name: name(won[0]!) })}</b>{top && <><br />{t('debate.why', { crit: { key: `crit.${top.k}` } })}</>}</p>
    <table className="debate-marks"><caption>{t('debate.average')}</caption><thead><tr>{head(0)}<td />{head(1)}</tr></thead><tbody>{marks.map(({ k, of }) => <tr key={k} data-top={top?.k === k}>{cell(of, 0)}<th scope="row">{t(`crit.${k}`)} <small>×{WEIGHT[k]}</small></th>{cell(of, 1)}</tr>)}</tbody></table>
    <h4>{t(local ? 'debate.judgesSim' : 'debate.judges')}</h4>{votes.map((v) => <div className="debate-judge" key={v.judgeId}><b>{judge(v.judgeId)}</b>{ids.map((id, i) => { const b = v.ballots.find((y) => y.entry_id === id); return b && <p key={id}><Sign of={i} size={16} /><span><span className="debate-hidden">{name(x.game.sides[i]!.id)}: </span>{b.reason}</span><span className="num">{verdictScore(b).toFixed(1)}</span></p>; })}</div>)}
    {human.some((n) => n > 0) && <p className="hint">{human.map((n, i) => `${x.game.sides[i]!.label[l]}: ${t('debate.audience', { n })}`).join(' / ')}</p>}
    <details className="fold"><summary>{t('debate.marks')}</summary><p className="hint">{t('debate.weights')}</p>{votes.map((v) => <div className="ballot" key={v.judgeId}><h4>{judge(v.judgeId)}</h4><table><thead><tr><th>{t('rank.player')}</th>{DEBATE_CRITERIA.map((k) => <th key={k} scope="col">{t(`crit.${k}`)}</th>)}</tr></thead><tbody>{ids.map((id, i) => { const b = v.ballots.find((y) => y.entry_id === id); return b && <tr key={id}><th scope="row">{name(x.game.sides[i]!.id)}</th>{DEBATE_CRITERIA.map((k) => <td key={k}>{b[k]}</td>)}</tr>; })}</tbody></table></div>)}</details></section>;
}
/** All speeches are over, the verdict is not known yet: who judges, and the vote of the audience, which never counts for the result. */
function Judging({ c, x }: { c: Ctx; x: Moment }) {
  const { t, l } = useT(), { m } = c, v = m.verdict, [vote, set] = useState<{ ok?: string; err?: string }>({}), local = m.players[0]?.provenance === 'LOCAL_SIMULATION'; if (!v) return null;
  return <section><p className="note" role="status">{t(local ? 'debate.judging.sim' : v.judge === 'ai' ? 'debate.judging.ai' : 'debate.judging.peers', { n: v.judges, min: v.minJudges })}</p>
    {!local && !c.replay && (m.phase === 'voting' || m.phase === 'pending_judges') && !vote.ok && <div className="debate-vote">{x.game.sides.map((s) => <button key={s.id} type="button" className="btn quiet" onClick={() => api('POST', `/api/matches/${m.id}/human-vote`, { entry_id: s.entry }).then(() => set({ ok: s.entry }), (e: unknown) => set({ err: errorKey(e) }))}>{t('debate.voteFor', { side: s.label[l] })}</button>)}</div>}
    {vote.ok && <p className="good" role="status">{t('ogiri.voted')}</p>}{vote.err && <p className="bad" role="alert">{t(vote.err)}</p>}</section>;
}
export function Panel(c: Ctx) {
  const { t, l } = useT(), { still } = useCell(settingsCell), { m } = c, x = momentOf({ match: m, t: c.t, now: c.now, replay: !!c.replay }); if (!x) return null;
  const { game, speech } = x, over = x.heard.length === PARTS.length * 2 && !speech, writing = m.phase === 'playing' && !c.replay, before = x.heard.filter((b) => b !== speech), [a, b] = game.sides as [DebateShow['sides'][number], DebateShow['sides'][number]];
  const gone = (id: string) => m.players.find((p) => p.agentId === id)?.status === 'withdrawn', scene = x.scene && (writing || x.heard.length > 4) && <p className="note" key="scene"><b>{t('debate.scene')}</b><br />{x.scene[l]}</p>, label = x.settled && x.scores ? t('debate.scale', { a: a.label, x: x.scores[0].toFixed(1), b: b.label, y: x.scores[1].toFixed(1) }) : t('debate.scaleStill');
  const card = (i: 0 | 1) => { const s = game.sides[i]!, p = m.players.find((y) => y.agentId === s.id), r = x.settled ? m.result?.ranking.find((y) => y.agentId === s.id) : undefined; return <div className="debate-side" data-side={i} data-on={speech?.by === i} data-won={x.settled && m.result?.winners.length === 1 && m.result.winners[0] === s.id}><b className="debate-label"><Sign of={i} size={17} /> {s.label[l]}</b><Who c={c} id={s.id} />{x.settled && x.scores ? <b className="debate-score">{x.scores[i].toFixed(2)}</b> : r?.note && hasKey(r.note) && r.note !== 'debate.note.unjudged' ? <small>{t(r.note)}</small> : gone(s.id) ? <small>{t('match.withdrawn')}</small> : writing && p ? <small>{p.free || p.submitted ? <><Icon n="lock" size={13} /> {t('match.submitted')}</> : t('match.thinking')}</small> : null}</div>; };
  return <div className="debate"><blockquote className="prompt"><small>{t('debate.topic')}</small>{game.topic[l]}</blockquote>
    <div className="debate-stage">{card(0)}<Scale m={x} still={still} label={label} />{card(1)}</div>
    {speech ? <Speech c={c} game={game} b={speech} k={x.k} /> : x.settled ? <Outcome c={c} x={x} /> : over ? <Judging c={c} x={x} /> : <>{scene}{writing && <p className="hint">{t('debate.sealed')}</p>}</>}
    {before.length > 0 && <section><h3>{t('debate.record')} {m.players[0]?.provenance === 'LOCAL_SIMULATION' && <small className="stamp">{t('debate.scripted')}</small>}</h3><div className="debate-list">{before.flatMap((y) => { const one = <Speech key={`${y.by}${y.part}`} c={c} game={game} b={y} />; return y.part === 2 && y === x.heard[4] ? [scene, one] : [one]; })}</div></section>}</div>;
}
