import type { ReactNode } from 'react';
import type { Role, Scene } from '../../../shared/games/werewolf';
import { beatStart } from '../../scene/display';
import { pieceAt, pieces } from '../../scene/games/debate-moment';
import { momentOf, revealCell, ROLES, tally, whyOf, type Moment, type VoteScene } from '../../scene/games/werewolf-moment';
import { useCell, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { Translate } from '../../ui/Translate';
import { useNames, type Ctx } from '../ctx';
import './werewolf.css';

const Sign = ({ of, size = 18 }: { of: Role; size?: number }) => <svg className="werewolf-sign" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={ROLES[of].sign} fill={ROLES[of].color} fillRule="evenodd" /></svg>;
const RoleTag = ({ of }: { of: Role }) => { const { t } = useT(); return <span className="werewolf-role" style={{ background: ROLES[of].pale, color: ROLES[of].color }}><Sign of={of} size={15} />{t(`werewolf.role.${of}`)}</span>; };
type Talk = Extract<Scene, { kind: 'talk' }>;
interface Told { c: Ctx; x: Moment }
const useSay = (c: Ctx) => { const { t, l } = useT(), { name } = useNames(c); return { t, name, names: (ids: string[]) => ids.map(name).join(l === 'ja' ? '、' : ', ') }; };

/** One statement. While it is being said, the part that is just heard stands out, the same as in the bubble at the fire. */
function Line({ c, by, text, suspect, k = null }: { c: Ctx; by: string; text: string; suspect: string | null; k?: number | null }) {
  const { t, name } = useSay(c), { avatar } = useNames(c), all = k === null ? [] : pieces(text, 90), on = k === null ? '' : pieceAt(all, k); let at = 0; for (const p of all) { at = Math.max(at, text.indexOf(p, at)); if (p === on) break; at += p.length; }
  return <li className="werewolf-line" data-now={k !== null}><button type="button" className="werewolf-face" aria-label={name(by)} onClick={() => c.onAgent(by)}><Face a={avatar(by)} size={32} /></button><div><b>{name(by)}</b>{suspect && <span className="werewolf-doubt">{t('werewolf.suspects', { name: name(suspect) })}</span>}
    {k === null ? <><p>{text}</p><Translate text={text} /></> : <><p className="werewolf-hidden" aria-live="polite">{name(by)}: {text}</p><p aria-hidden="true">{text.slice(0, at)}<mark>{text.slice(at, at + on.length)}</mark>{text.slice(at + on.length)}</p></>}</div></li>;
}
/** Who voted for whom: one row for everybody who got a vote. */
function Votes({ c, s, k = 1 }: { c: Ctx; s: VoteScene; k?: number }) {
  const { t, name, names } = useSay(c), rows = tally(s, k), most = rows[0]?.by.length ?? 0;
  return <><ul className="werewolf-votes">{rows.map(({ target, by }) => <li key={target ?? '-'} data-most={k >= 1 && by.length === most}><span><b>{target ? name(target) : t('werewolf.nobody')}</b><span className="num">{t('werewolf.votes', { n: by.length })}</span></span><i style={{ width: `${(100 * by.length) / Math.max(1, s.votes.length)}%` }} aria-hidden="true" /><small>{t('werewolf.by', { names: names(by) })}</small></li>)}</ul>{k >= 1 && s.silent.length > 0 && <p className="hint">{t('werewolf.novote', { names: names(s.silent) })}</p>}</>;
}
function Words({ c, s }: { c: Ctx; s: VoteScene }) { const { t } = useSay(c), said = s.votes.filter((v) => v.text); return said.length ? <details className="werewolf-words"><summary>{t('werewolf.words')} ({said.length})</summary><ul>{said.map((v) => <Line key={v.by} c={c} by={v.by} text={v.text} suspect={null} />)}</ul></details> : null; }
function Picks({ c, s }: { c: Ctx; s: Extract<Scene, { kind: 'night' }> }) {
  const { t, name } = useSay(c), rank = { wolf: 0, stargazer: 1, lantern_keeper: 2, villager: 3 };
  return <ul className="werewolf-picks">{[...s.picks!].sort((a, b) => rank[a.role] - rank[b.role]).map((p) => <li key={p.by}><Sign of={p.role} /><span>{t(p.by === p.target ? 'werewolf.pick.home' : `werewolf.pick.${p.role}${p.role === 'wolf' && s.day === 1 ? '.first' : ''}`, { name: name(p.by), target: name(p.target) })}</span></li>)}</ul>;
}
/** What the morning or a vote decided, in one sentence. */
function News({ c, x, s }: Told & { s: Extract<Scene, { kind: 'dawn' | 'verdict' | 'left' }> }) {
  const { t, name } = useSay(c), before = s.kind === 'verdict' && x.past.findLast((y): y is VoteScene => y.kind === 'vote' && y.day === s.day), top = before ? tally(before) : [], role = s.gone ? x.roles.get(s.gone) : undefined;
  const text = s.gone ? t({ dawn: 'werewolf.dawn.gone', verdict: 'werewolf.out', left: 'werewolf.left' }[s.kind], { name: name(s.gone) }) : t(s.kind === 'verdict' ? 'werewolf.stay' : 'werewolf.dawn.nobody'), why = s.gone ? null : s.kind === 'verdict' ? (top.length ? (top[1]?.by.length === top[0]!.by.length ? 'werewolf.tie' : 'werewolf.most.none') : null) : s.day === 1 ? 'werewolf.dawn.first' : null;
  return <div className="werewolf-news" data-gone={!!s.gone}><p><b>{text}</b>{role && <> <RoleTag of={role} /></>}</p>{s.kind === 'verdict' && s.word && <><p className="quote">{s.word}</p><Translate text={s.word} /></>}{why && <p className="hint">{t(why)}</p>}{s.kind === 'dawn' && s.held && x.open && <p className="hint">{t('werewolf.held', { name: name(s.held) })}</p>}</div>;
}
const Heading = ({ c, i, children }: { c: Ctx; i: number; children: ReactNode }) => { const { t } = useT(); return <h4>{children}{c.replay && c.seek && <button type="button" className="werewolf-jump" title={t('werewolf.jump')} aria-label={t('werewolf.jump')} onClick={() => c.seek!(beatStart(c.m, i))}><Icon n="play" size={16} /></button>}</h4>; };

/** The moment that is on, the same one as at the fire. */
function Now({ c, x }: Told) {
  const { t } = useSay(c), s = x.scene; if (!s) return x.night ? <section className="werewolf-now" data-night="true"><h3>{t('werewolf.night', { n: x.day })}</h3><p>{t('werewolf.picking')}</p><p className="hint">{t('werewolf.secret')}</p></section> : null;
  if (s.kind === 'end') return <End c={c} x={x} />; const title = s.kind === 'night' ? t('werewolf.night', { n: s.day }) : `${t('werewolf.day', { n: s.day })}${s.kind === 'talk' ? ` · ${t(`werewolf.talk.${s.round}`)}` : s.kind === 'vote' || s.kind === 'verdict' ? ` · ${t('werewolf.vote')}` : ''}`;
  return <section className="werewolf-now" data-night={s.kind === 'night'}><h3>{title}</h3>{s.kind === 'night' ? (x.open && s.picks ? <Picks c={c} s={s} /> : <><p>{t('werewolf.picking')}</p><p className="hint">{t('werewolf.secret')}</p></>) : s.kind === 'talk' ? (s.lines.length ? <ul className="werewolf-talk">{s.lines.map((l) => <Line key={l.by} c={c} {...l} k={x.k} />)}</ul> : <p>{t('werewolf.quiet')}</p>) : s.kind === 'vote' ? <Votes c={c} s={s} k={x.k} /> : <News c={c} x={x} s={s} />}</section>;
}
/** Who won, why, and who left in which order. */
function End({ c, x }: Told) {
  const { t, name } = useSay(c), left = [...x.past].flatMap((s) => ('gone' in s && s.gone ? [{ s, id: s.gone }] : []));
  return <section className="werewolf-end" data-side={x.winner}><h3>{t(`werewolf.win.${x.winner}`)}</h3><p>{t(whyOf(x))}</p>{left.length > 0 && <><h4>{t('werewolf.how')}</h4><ol>{left.map(({ s, id }) => <li key={id}><b>{name(id)}</b> <RoleTag of={x.roles.get(id)!} /><small>{t(`werewolf.gone.${x.gone.get(id)!.how}`, { n: s.day })}</small></li>)}</ol></>}</section>;
}
/** Everybody at the fire: who is still here, who has decided, and every role the audience knows. */
function Village({ c, x }: Told) {
  const { t, name } = useSay(c), { avatar } = useNames(c), writing = !c.replay && c.m.phase === 'playing' && !x.scene;
  return <section><h3>{t('werewolf.village')}</h3><ul className="werewolf-village">{c.m.players.map((p) => { const g = x.gone.get(p.agentId), role = x.roles.get(p.agentId); return <li key={p.agentId} data-out={!!g}><button type="button" onClick={() => c.onAgent(p.agentId)}><Face a={avatar(p.agentId)} size={34} /><span><b>{name(p.agentId)}</b>{role && <RoleTag of={role} />}{p.practice && <small className="stamp">{t('match.practice')}</small>}<small>{g ? t(`werewolf.gone.${g.how}`, { n: g.day }) : writing ? (p.submitted || p.free ? <><Icon n="lock" size={13} /> {t('match.submitted')}</> : t('match.thinking')) : ''}</small></span></button></li>; })}</ul></section>;
}
/** How close it is: the wolves nobody has found yet, the votes that are left to find them, and a warning when the next loss or the next vote can decide it. */
function Balance({ x }: { x: Moment }) {
  const { t } = useT();
  return <div className="werewolf-near"><dl className="werewolf-balance"><div><dt>{t('werewolf.hidden', { n: x.hidden, of: x.game.wolves })}</dt><dd aria-hidden="true">{Array.from({ length: x.game.wolves }, (_, i) => <span key={i} data-found={i >= x.hidden}><Sign of="wolf" size={24} /></span>)}</dd></div><div><dt>{t('werewolf.left_votes', { n: x.votes })}</dt><dd aria-hidden="true">{Array.from({ length: x.game.days }, (_, i) => <i key={i} data-used={i >= x.votes} />)}</dd></div></dl>{x.must ? <p>{t('werewolf.must')}</p> : x.margin > 0 && x.margin <= 2 && <p>{t('werewolf.margin', { n: x.margin })}</p>}</div>;
}
/** Day by day: the night, the talk, the vote. The latest day comes first while the game is on; afterwards the story is told from its beginning. */
function Story({ c, x }: Told) {
  const { t, names } = useSay(c), all = x.past.map((s, i) => ({ s, i })).filter(({ s }) => s.kind !== 'end'), days = [...new Set(all.map(({ s }) => s.day))], local = c.m.players[0]?.provenance === 'LOCAL_SIMULATION', order = x.winner ? days : [...days].reverse(); if (!all.length) return null;
  const talk = (day: typeof all, round: number) => { const mine = day.filter((y): y is { s: Talk; i: number } => y.s.kind === 'talk' && y.s.round === round); if (!mine.length) return null; const silent = mine[0]!.s.silent, over = !(x.scene?.kind === 'talk' && x.scene.round === round && x.scene.day === mine[0]!.s.day); return <div key={`t${round}`}><Heading c={c} i={mine[0]!.i}>{t(`werewolf.talk.${round}`)}</Heading><ul className="werewolf-talk">{mine.flatMap(({ s }) => s.lines.map((l) => <Line key={l.by} c={c} {...l} />))}</ul>{over && silent.length > 0 && <p className="hint">{t('werewolf.silent', { names: names(silent) })}</p>}</div>; };
  return <section><h3>{t('werewolf.record')} {local && <small className="stamp">{t('werewolf.scripted')}</small>}</h3>{order.map((n) => { const day = all.filter(({ s }) => s.day === n), one = <K extends Scene['kind']>(k: K) => day.find((y): y is { s: Extract<Scene, { kind: K }>; i: number } => y.s.kind === k), night = one('night'), dawn = one('dawn'), poll = one('vote'), out = one('verdict');
    return <details key={n} className="werewolf-day" open={n === days.at(-1) || !!x.winner}><summary>{t('werewolf.day', { n })}</summary>{night?.s.picks && x.open && <div><Heading c={c} i={night.i}>{t('werewolf.night', { n })}</Heading><Picks c={c} s={night.s} /></div>}{dawn && <News c={c} x={x} s={dawn.s} />}{talk(day, 1)}{talk(day, 2)}{poll && <div><Heading c={c} i={poll.i}>{t('werewolf.vote')}</Heading><Votes c={c} s={poll.s} /><Words c={c} s={poll.s} /></div>}{out && <News c={c} x={x} s={out.s} />}{day.filter(({ s }) => s.kind === 'left').map(({ s, i }) => <News key={i} c={c} x={x} s={s as Extract<Scene, { kind: 'left' }>} />)}</details>; })}</section>;
}
export function Panel(c: Ctx) {
  const { t } = useT(), reveal = useCell(revealCell), x = momentOf({ match: c.m, t: c.t, now: c.now, replay: !!c.replay }, reveal); if (!x) return null;
  return <div className="werewolf">{!x.winner && <Balance x={x} />}{c.replay && <label className="switch"><input type="checkbox" role="switch" checked={reveal} onChange={(e) => revealCell.set(e.target.checked)} /><span>{t('werewolf.reveal')}<small>{t(reveal ? 'werewolf.revealed' : 'werewolf.guess')}</small></span></label>}<Now c={c} x={x} /><Village c={c} x={x} /><Story c={c} x={x} /></div>;
}
