import type { ReactNode } from 'react';
import { HAND_INS, LEVELS, type Mark } from '../../../shared/games/puzzles';
import { KINDS, tell, tellLine } from '../../../shared/games/puzzles-make';
import type { Msg } from '../../../shared/view';
import { beatStart } from '../../scene/display';
import { answerOf, momentOf, puzzleOf, SIGNS, type Moment, type Solver } from '../../scene/games/puzzles-moment';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { useNames, Who, type Ctx } from '../ctx';
import { Deciding } from './turn';
import './puzzles.css';

const Q = (q: number) => `Q${q + 1}`;
const Sign = ({ q, size = 30 }: { q: number; size?: number }) => <svg className="puzzles-sign" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6.500" fill={SIGNS[q]!.color} /><path d={SIGNS[q]!.path} transform="translate(3 3) scale(.75)" fill="none" stroke="#fffaf0" strokeWidth="2.800" strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** Points with their sign, for sums that can also go down. */
const plus = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const Star = ({ n }: { n: number }) => { const { t } = useT(); return <span className="puzzles-star" data-ok={n > 0}><Icon n="star" size={13} /> <span className="puzzles-hidden">{t('review.star')}: </span>{plus(n)}</span>; };

/** The words of a puzzle. Once its answer is known, it also says which statements were true and how the answer comes about. */
function Words({ x, q, solved = false }: { x: Moment; q: number; solved?: boolean }) {
  const { t, l } = useT(), p = puzzleOf(x.game, q), told = tell(p, l), kind = KINDS[p.kind], truth = solved ? kind.truth?.(p, p.key) : undefined, why = solved ? kind.why?.(p, p.key) : null;
  return <div className="puzzles-words"><p>{told.story}</p>{told.clues.length > 0 && <ul>{told.clues.map((c, i) => { const ok = truth?.[i]; return <li key={i} data-ok={ok ?? undefined}>{c}{typeof ok === 'boolean' && <em>{t(ok ? 'puzzles.true' : 'puzzles.false')}</em>}</li>; })}</ul>}<p><b>{told.question}</b></p>{solved && <p className="puzzles-answer"><span>{t('puzzles.answer', { x: answerOf(x.game, q) })}</span>{why && <small>{tellLine(p, why, l)}</small>}</p>}</div>;
}
const Title = ({ x, q, children }: { x: Moment; q: number; children?: ReactNode }) => { const { t, l } = useT(), p = puzzleOf(x.game, q); return <><Sign q={q} /><b>{Q(q)} {tell(p, l).title}</b><small className="puzzles-level">{t(`puzzles.level.${LEVELS[p.level]}`)}</small>{children}</>; };
/** What somebody said to one puzzle: before the answer is out only the first thing, afterwards everything with its mark. */
function Said({ x, q, m }: { x: Moment; q: number; m: Mark }) {
  const { t, l } = useT(), p = puzzleOf(x.game, q), value = KINDS[p.kind].value?.(p), text = (k: string) => answerOf(x.game, q, k)[l] + (value ? ` (${value(k.split(' '))})` : ''); if (!m.a.length) return <span className="puzzles-said"><i>{t('puzzles.none')}</i></span>;
  return <span className="puzzles-said">{(x.out || x.q !== q ? m.a : m.a.slice(0, 1)).map((k, i) => { const ok = m.at === i + 1; return <span key={k} data-ok={x.out || x.q !== q ? ok : undefined}>{text(k)}{(x.out || x.q !== q) && (!value || ok) && <Icon n={ok ? 'check' : 'close'} size={13} />}</span>; })}</span>;
}

/** Everybody thinks: how many each has solved, not which. */
function Solving({ c, x }: { c: Ctx; x: Moment }) {
  const { t } = useT(), { m } = c, on = Math.floor(Math.max(0, c.now - m.phaseStartedAt) / 9000) % x.game.puzzles.length;
  return <><ul className="puzzles-desks">{x.players.map((p) => { const gone = p.left || m.players.find((y) => y.agentId === p.id)?.status === 'withdrawn'; return <li key={p.id}><Who c={c} id={p.id} /><Lamps p={p} label={t('puzzles.solved', { n: p.solved })} /><small>{gone ? t('match.withdrawn') : p.done ? <><Icon n="check" size={13} /> {t('puzzles.done')}</> : t('puzzles.handins', { n: p.used, of: HAND_INS })}</small></li>; })}</ul>
    <p className="hint"><Icon n="lock" size={15} /> {t('puzzles.sealed')}</p>
    <section><h3>{t('puzzles.along')}</h3><div className="puzzles-list">{x.game.puzzles.map((_, q) => <details key={q} open={q === 0} data-now={q === on}><summary><Title x={x} q={q} /></summary><Words x={x} q={q} /></details>)}</div></section></>;
}
const Lamps = ({ p, label }: { p: Solver; label: string }) => <svg className="puzzles-lamps" width="104" height="24" viewBox="0 0 104 24" role="img" aria-label={label}><rect width="104" height="24" rx="12" fill="#26324f" />{[0, 1, 2, 3, 4].map((i) => <circle key={i} cx={14 + i * 19} cy="12" r={i < p.solved ? 7.5 : 5.5} fill={i < p.solved ? '#ffc93c' : '#5a6b8c'} />)}</svg>;

/** One puzzle is looked at: the question, what everybody said, the answer, and where that leaves them. */
function Reveal({ c, x }: { c: Ctx; x: Moment }) {
  const { t, l } = useT(), { q } = x, p = puzzleOf(x.game, q), told = tell(p, l), ends = x.game.players;
  return <section className="puzzles-reveal" style={{ borderColor: SIGNS[q]!.color }}><header><Title x={x} q={q} /></header><p>{told.question}</p><p className="puzzles-answer" aria-live="polite" data-out={x.out}>{x.out ? t('puzzles.answer', { x: answerOf(x.game, q) }) : t('puzzles.soon')}</p>
    <ul>{x.players.map((s) => { const end = ends.find((y) => y.id === s.id)?.end, m = end?.marks[q]; return <li key={s.id} data-ok={x.out ? !!m?.p : undefined}><Who c={c} id={s.id} />{x.said && m ? <Said x={x} q={q} m={m} /> : <span className="puzzles-said"><i>…</i></span>}{x.out && m && <span className="puzzles-got">{plus(m.p)}{end!.star?.q === q && <Star n={end!.star.points} />}</span>}</li>; })}</ul></section>;
}
function Sofar({ c, x }: { c: Ctx; x: Moment }) {
  const { t } = useT(), most = Math.max(1, ...x.players.map((p) => p.points)), list = [...x.players].sort((a, b) => b.points - a.points);
  return <section><h3>{t('puzzles.sofar')}</h3><ol className="puzzles-bars">{list.map((p) => <li key={p.id}><Who c={c} id={p.id} /><span className="puzzles-bar" aria-hidden="true"><i style={{ width: `${(Math.max(0, p.points) / most) * 100}%` }} /></span><b>{p.points}</b></li>)}</ol></section>;
}
/** Who won and what made the difference to the one behind. */
function why(x: Moment, a: string, b: string, name: (id: string) => string): Msg | null {
  const [p, r] = [a, b].map((id) => x.game.players.find((y) => y.id === id)?.end); if (!p || !r) return null; const params = { name: name(a), other: name(b) }; if (p.points === r.points) return p.wrong < r.wrong ? { key: 'puzzles.why.wrong', params } : p.wrong === r.wrong ? { key: 'puzzles.why.plan', params } : null;
  const gaps = [...p.marks.map((m, q) => ({ q, n: m.p - r.marks[q]!.p })), { q: -1, n: (p.star?.points ?? 0) - (r.star?.points ?? 0) }].sort((u, v) => v.n - u.n), top = gaps[0]!; return top.q < 0 ? { key: 'puzzles.why.star', params: { ...params, n: top.n } } : { key: 'puzzles.why.q', params: { ...params, n: top.n, q: Q(top.q) } };
}
function Outcome({ c, x }: { c: Ctx; x: Moment }) {
  const { t, l } = useT(), { m } = c, { name } = useNames(c), rank = (id: string) => m.result?.ranking.find((r) => r.agentId === id)?.rank ?? null, won = m.result?.winners ?? [], list = [...x.game.players].sort((a, b) => (rank(a.id) ?? 99) - (rank(b.id) ?? 99)), n = list[0]?.end?.points ?? 0, next = list[won.length], reason = won.length === 1 && next && rank(next.id) !== null ? why(x, won[0]!, next.id, name) : null;
  const cell = (k: Mark, q: number) => <td key={q} data-p={k.a.length ? k.p : undefined}><span className="puzzles-hidden">{t(!k.a.length ? 'puzzles.none' : k.at ? `puzzles.try${k.at}` : 'puzzles.wrong')}: </span>{k.a.length ? k.p : '–'}</td>;
  return <><section className="puzzles-end"><h3>{t('puzzles.result')}</h3><p className="lead"><b>{won.length === 1 ? t('puzzles.won', { name: name(won[0]!), n }) : won.length ? t('puzzles.shared', { names: won.map(name).join(l === 'ja' ? '、' : ', '), n }) : t('puzzles.nobody')}</b>{reason && <><br />{t(reason.key, reason.params)}</>}</p>
    <div className="puzzles-wide"><table><thead><tr><th scope="col"><span className="puzzles-hidden">{t('rank.player')}</span></th>{x.game.puzzles.map((_, q) => <th key={q} scope="col"><Sign q={q} size={24} /><span className="puzzles-hidden">{Q(q)}</span></th>)}<th scope="col"><Icon n="star" size={17} /><span className="puzzles-hidden">{t('review.star')}</span></th><th scope="col">{t('puzzles.total')}</th></tr></thead>
      <tbody>{list.map((p) => p.end && <tr key={p.id} data-won={won.includes(p.id)}><th scope="row"><button type="button" onClick={() => c.onAgent(p.id)}><span className="rank" data-first={rank(p.id) === 1}>{rank(p.id) ?? '–'}</span><b>{name(p.id)}</b></button></th>{p.end.marks.map(cell)}<td>{p.end.star ? plus(p.end.star.points) : ''}</td><td><b>{p.end.points}</b></td></tr>)}</tbody></table></div><p className="hint">{t('puzzles.legend')}</p></section>
    <section><h3>{t('puzzles.answers')}</h3><div className="puzzles-list">{x.game.puzzles.map((_, q) => <details key={q}><summary><Title x={x} q={q} /><span className="puzzles-short">{answerOf(x.game, q)[l]}</span></summary>
      {c.replay && c.seek && <button type="button" className="btn small quiet" onClick={() => c.seek!(beatStart(m, q + 1))}><Icon n="play" size={15} /> {t('puzzles.jump')}</button>}<Words x={x} q={q} solved /><ul className="puzzles-who">{list.map((p) => { const k = p.end!.marks[q]!; return <li key={p.id} data-ok={k.p > 0}><b>{name(p.id)}</b><Said x={x} q={q} m={k} /><span className="puzzles-got">{plus(k.p)}{p.end!.star?.q === q && <Star n={p.end!.star.points} />}</span></li>; })}</ul></details>)}</div></section></>;
}
export function Panel(c: Ctx) {
  const { t } = useT(), { m } = c, x = momentOf({ match: m, t: c.t, now: c.now, replay: !!c.replay }), local = m.players[0]?.provenance === 'LOCAL_SIMULATION';
  // While an open match runs for a day, nobody sees anything of it: others may still begin.
  if (!x) return m.phase === 'playing' ? <div className="puzzles"><p className="note"><Icon n="lock" size={16} /> {t('puzzles.window')}</p><Deciding {...c} /></div> : null;
  return <div className="puzzles">{x.stage === 'solve' ? <Solving c={c} x={x} /> : x.stage === 'end' ? <Outcome c={c} x={x} /> : <>{x.stage === 'puzzle' ? <Reveal c={c} x={x} /> : <p className="note"><b>{t('puzzles.open')}</b><br />{t('puzzles.openText')}</p>}<Sofar c={c} x={x} /></>}{local && <p className="hint">{t('puzzles.scripted')}</p>}</div>;
}
