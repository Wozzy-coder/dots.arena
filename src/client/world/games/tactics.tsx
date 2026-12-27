import { useId, type ReactNode } from 'react';
import { SHOOTOUT } from '../../../shared/games/shootout';
import type { TacticsShow } from '../../../shared/games/tactics';
import { MAX_ENERGY, square, STEP, type Deed, type Goods } from '../../../shared/games/tactics-beat';
import type { Dir, OrderKind } from '../../../shared/types';
import { beatStart } from '../../scene/display';
import { BACK, endLines, FALL, linesOf, momentOf, orderText, outcomeOf, scoreOf, SEAT_COLORS, showOf, standing, type Figure, type Line, type Moment } from '../../scene/games/tactics-moment';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { useNames, Who, type Ctx } from '../ctx';
import './tactics.css';

const C = 10, POINTS = SHOOTOUT.centre!.points, TURN: Record<Dir, number> = { N: 0, E: 90, S: 180, W: 270 };
/** What the rounds have brought up to now, one group per beat, newest last. The moment that is on is told once it has happened. */
interface Told { round: number; beats: { i: number; beat: number; lines: Line[] }[] }
interface View { c: Ctx; g: TacticsShow; m: Moment; name: (seat: number) => string }

const GOODS: Record<Goods, ReactNode> = {
  health: <path d="M-1.100-3.400h2.200v2.300h2.300v2.200h-2.300v2.300h-2.200v-2.300h-2.300v-2.200h2.300z" fill="#d63a4d" />,
  energy: <path d="M.9-4-2.600.7h2.100L-1.100 4 2.600-.9H.4z" fill="#8a5a00" />,
  shield: <path d="M0-3.700 3.100-2.600V.1C3.100 2 1.800 3.200 0 4-1.800 3.200-3.100 2-3.100.1v-2.700z" fill="#1277a8" />,
};
/** A sign for each order: an arrow for everything with a direction, otherwise what it looks like. */
const SIGN: Record<OrderKind, ReactNode> = {
  move: <path d="M12 20V5M6 11l6-6 6 6" />, dash: <path d="M12 21v-9M6 12l6-6 6 6M6 6l6-6 6 6" transform="translate(0 2)" />, shoot: <><circle cx="12" cy="6.500" r="3.600" fill="currentColor" /><path d="M12 14.500V22M6.500 13v4.500M17.500 13v4.500" /></>,
  guard: <path d="M4 10c4-4 12-4 16 0M6.500 15c3-3 8-3 11 0" />, dodge: <path d="M5 8c5-5 11-3 12 3M17 5v6h-6M7 20c4 0 7-1 9-4" />, cover: <path d="M5 20V5h7v15zM16 20v-8M19.500 20v-5" />, charge: <path d="M13 3 6 13h5l-1 8 7-11h-5z" />, wait: <path d="M6 12h.1M12 12h.1M18 12h.1" />,
};
function Order({ d, on }: { d: Deed; on: boolean }) {
  const { t } = useT(), bad = !!d.no && d.no !== 'late';
  return <span className="tactics-order" data-on={on} data-bad={bad}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={d.dir ? { transform: `rotate(${TURN[d.dir]}deg)` } : undefined}>{SIGN[d.do]}</svg><span>{orderText(t, d)}{bad && <small>{t('tactics.failed')}</small>}</span></span>;
}

const mid = (v: number) => v * C + C / 2;
/** A player: number, where it looks, and what protects it. The second team is square. */
function Disc({ f, n, m, second }: { f: Figure; n: number; m: Moment; second: boolean }) {
  const [dx, dy] = f.face ? STEP[f.face] : [0, 0], stance = f.did && !f.did.no && m.k < 1 && m.now === 'beat' ? f.did.do : null, tone = SEAT_COLORS[n], turn = `rotate(${TURN[f.face ?? 'N']})`;
  return <g className="tactics-disc" style={{ transform: `translate(${mid(f.x)}px, ${mid(f.y)}px)` }}>
    {f.face && <path d="M-1.900-3.300 0-5.100 1.900-3.300z" fill={tone} transform={turn} />}{second ? <rect x="-3.500" y="-3.500" width="7" height="7" rx="1.300" fill={tone} stroke="#fff" strokeWidth=".7" /> : <circle r="3.800" fill={tone} stroke="#fff" strokeWidth=".7" />}
    {f.shield && <circle r="5" fill="none" stroke="#1277a8" strokeWidth=".9" />}{f.cover && <path d="M-4.600 1.900a5 5 0 0 0 9.200 0" fill="none" stroke="#a85d00" strokeWidth="1.300" />}{stance === 'guard' && <path d="M-4.600-1.900a5 5 0 0 1 9.200 0" fill="none" stroke="#0b7f9e" strokeWidth="1.300" transform={turn} />}{stance === 'dodge' && <circle r="4.900" fill="none" stroke="#2b2d4f" strokeWidth=".7" strokeDasharray="1.400 1.400" />}
    <text y="1.900" fontSize="5.400" fontWeight="800" textAnchor="middle" fill="#fff">{n + 1}</text>{f.lost > 0 && <text className="tactics-lost" x={dx ? 0 : 8} y={dy ? 1.900 : -5.500} fontSize="6" fontWeight="800" textAnchor="middle">−{f.lost}</text>}</g>;
}
/** The same moment as in the 3D picture, seen from above. North is up. */
function Board({ g, m, name }: View) {
  const { t } = useT(), id = useId(), L = g.size * C, at = mid, z = m.zone, first = m.holds[0];
  const box = (b: readonly number[]) => ({ x: b[0]! * C, y: b[1]! * C, width: (b[2]! - b[0]! + 1) * C, height: (b[3]! - b[1]! + 1) * C });
  const list = [...m.figures.map((f, n) => (f.out ? t('tactics.board.out', { name: name(n) }) : t('tactics.board.unit', { name: name(n), square: square(Math.round(f.x), Math.round(f.y)), hp: f.hp, en: f.en }))), ...(z ? [t('tactics.board.safe', { squares: `${square(Math.round(z[0]), Math.round(z[1]))}–${square(Math.round(z[2]), Math.round(z[3]))}` })] : [])].join(' ');
  return <svg className="tactics-board" viewBox={`-6 -6 ${L + 7} ${L + 7}`} role="img" aria-label={t('tactics.board.alt', { size: g.size, list })}>
    <defs><pattern id={`${id}s`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#f6c3d2" /><path d="M0 0v4" stroke="#d2517f" strokeWidth="1.600" /></pattern></defs>
    <g fontSize="3.900" fill="#5a5c80" textAnchor="middle">{Array.from({ length: g.size }, (_, i) => <g key={i}><text x={at(i)} y="-1.700">{String.fromCharCode(65 + i)}</text><text x="-3" y={at(i) + 1.400}>{i + 1}</text></g>)}</g>
    <rect width={L} height={L} fill="#f1eefc" />{g.centre && <rect {...box(g.centre)} fill="#ffe08f" stroke={first === undefined ? '#c98a00' : SEAT_COLORS[first]} strokeWidth="1.300" />}
    {z && <path fillRule="evenodd" fill={`url(#${id}s)`} opacity=".75" d={`M0 0H${L}V${L}H0zM${z[0] * C} ${z[1] * C}V${(z[3] + 1) * C}H${(z[2] + 1) * C}V${z[1] * C}z`} />}
    <path d={Array.from({ length: g.size + 1 }, (_, i) => `M${i * C} 0V${L}M0 ${i * C}H${L}`).join('')} stroke="#c9c1ee" strokeWidth=".5" />{z && <rect {...box(z)} fill="none" stroke="#b02a5b" strokeWidth="1.200" />}{m.next && <rect {...box(m.next)} fill="none" stroke="#2b2d4f" strokeWidth=".9" strokeDasharray="2.500 2" />}
    {g.pillars.map(([x, y]) => <g key={`${x},${y}`}><rect x={x * C + 1} y={y * C + 1} width="8" height="8" rx="1.400" fill="#4b4692" /><rect x={x * C + 3} y={y * C + 3} width="4" height="4" rx=".8" fill="#8d86d6" /></g>)}
    {m.items.map((k) => <g key={`${k.x},${k.y}`} transform={`translate(${at(k.x)} ${at(k.y)})`}><circle r="4.300" fill="#fff" stroke="#cbbfe8" strokeWidth=".5" />{GOODS[k.kind]}</g>)}
    {m.figures.map((f, n) => f.out && !f.gone && <path key={n} className="tactics-gone" d="M-2.600-2.600 2.600 2.600M2.600-2.600-2.600 2.600" transform={`translate(${at(f.x)} ${at(f.y)})`} stroke={SEAT_COLORS[n]} />)}
    {m.shots.map((s) => { const way = Math.max(0, Math.min(1, s.way)), home = Math.max(0, Math.min(1, s.home)), p = (k: number) => [at(s.from[0] + (s.end[0] - s.from[0]) * k), at(s.from[1] + (s.end[1] - s.from[1]) * k)] as const, [ax, ay] = p(0), [bx, by] = p(way), [hx, hy] = p(1 - home); return s.way > 0 && <g key={s.by} strokeLinecap="round"><path d={`M${ax} ${ay}L${bx} ${by}`} stroke={SEAT_COLORS[s.by]} strokeWidth="1.500" strokeDasharray=".1 2.400" />{s.back && home > 0 ? <><path d={`M${p(1)[0]} ${p(1)[1]}L${hx} ${hy}`} stroke="#0b7f9e" strokeWidth="1.500" /><circle cx={hx} cy={hy} r="1.700" fill="#0b7f9e" /></> : <circle cx={bx} cy={by} r={way < 1 ? 1.700 : 2.600} fill={way < 1 ? SEAT_COLORS[s.by] : 'none'} stroke={SEAT_COLORS[s.by]} strokeWidth=".9" />}</g>; })}
    {m.figures.map((f, n) => !f.out && <Disc key={n} f={f} n={n} m={m} second={(g.seats[n]!.team ?? 0) % 2 === 1} />)}</svg>;
}
function Key({ g, m }: { g: TacticsShow; m: Moment }) {
  const { t } = useT(), goods = [...new Set(m.items.map((x) => x.kind))], sign = (child: ReactNode) => <svg width="18" height="18" viewBox="-6 -6 12 12" aria-hidden="true">{child}</svg>;
  return <ul className="tactics-key">{g.centre && <li>{sign(<rect x="-4.500" y="-4.500" width="9" height="9" fill="#ffe08f" stroke="#c98a00" strokeWidth="1.400" />)}{t('tactics.key.centre')}</li>}{m.zone && <li>{sign(<rect x="-4.500" y="-4.500" width="9" height="9" fill="#f1eefc" stroke="#b02a5b" strokeWidth="1.600" />)}{t('tactics.key.zone')}</li>}{m.next && <li>{sign(<rect x="-4.500" y="-4.500" width="9" height="9" fill="none" stroke="#2b2d4f" strokeWidth="1.300" strokeDasharray="2.500 2" />)}{t('tactics.key.next')}</li>}{goods.map((k) => <li key={k}>{sign(GOODS[k])}{t(`tactics.key.${k}Up`)}</li>)}</ul>;
}

/** What is going on, who is ahead, and at the end who won and why. */
function Now({ g, m, name, told }: View & { told: Told[] }) {
  const { t } = useT(), f = m.frame, last = told.at(-1), fresh = m.now === 'beat' || m.now === 'end' ? last?.beats.find((b) => b.i === m.i)?.lines ?? [] : (last?.beats ?? []).flatMap((b) => b.lines).filter((l) => l.weight > 3), lines = [...fresh].sort((a, b) => b.weight - a.weight).slice(0, 3);
  const head = m.now === 'over' ? t('tactics.now.over') : m.now === 'plan' ? t('tactics.now.plan', { round: m.round }) : t(f!.beat ? 'tactics.now.beat' : 'tactics.now.end', { round: f!.round, beat: f!.beat });
  return <header className="tactics-now" data-now={m.now}><small>{head}</small><b>{standing(t, name, g, m)}</b>{lines.length > 0 && <div role="status">{(m.now === 'plan' || m.now === 'over') && <small>{t('tactics.log.round', { round: last!.round })}</small>}<ul>{lines.map((l, i) => <li key={i}>{l.text}</li>)}</ul></div>}</header>;
}
function Pips({ kind, n, max }: { kind: 'health' | 'energy'; n: number; max: number }) {
  const { t } = useT(); return <span className="tactics-pips" data-kind={kind} data-low={kind === 'health' && n <= 2}><span>{t(`tactics.${kind}`)}</span><i aria-hidden="true">{Array.from({ length: Math.max(max, n) }, (_, i) => <i key={i} data-on={i < n} />)}</i><b>{n}</b></span>;
}
function Players({ c, g, m }: View) {
  const { t } = useT(), { players, phase } = c.m, over = m.now === 'over', planning = !c.replay && phase === 'playing' && m.now === 'plan', round = m.frame?.round, places = over ? outcomeOf(g, m).places : [];
  const beats = [1, 2, 3].map((b) => ({ b, i: g.beats.findIndex((x) => x.round === round && x.beat === b) })), outAt = (n: number) => { const i = g.beats.findIndex((b) => b.fell.includes(n)); return i < 0 ? g.seats[n]!.left ?? 0 : i; };
  // At the end by place; before that whoever is still in it comes first, then whoever held out longest.
  const order = m.figures.map((_, n) => n).sort((a, b) => (over ? (places[a] ?? 99) - (places[b] ?? 99) : 0) || Number(m.figures[a]!.out) - Number(m.figures[b]!.out) || (m.figures[a]!.out ? outAt(b) - outAt(a) : 0) || a - b);
  return <section><h3>{t(over ? 'match.result' : 'tactics.players')} {round && !over && <small className="hint">{t('tactics.orders', { round })}</small>}</h3><ol className="tactics-players">{order.map((n) => {
    const f = m.figures[n]!, p = players[n]!, place = places[n], centre = g.beats.slice(0, m.i + 1).filter((b) => b.centre?.includes(n)).length * POINTS, tags = [f.cover && 'cover', f.shield && 'shield'].filter(Boolean) as string[];
    const state = f.gone ? t('tactics.note.left') : f.out ? t('tactics.out.round', { round: g.beats[outAt(n)]?.round ?? 1 }) : over ? t('tactics.note.standing') : null, waits = planning && <span className="state" data-ok={p.submitted}>{p.submitted ? <><Icon n="lock" size={15} />{t('match.submitted')}</> : t('match.thinking')}</span>;
    return <li key={p.agentId} data-out={f.out}><div className="tactics-head">{over && <span className="rank" data-first={place === 1}>{place ?? '–'}</span>}<span className="tactics-no" data-team={g.seats[n]!.team ?? undefined} style={{ background: SEAT_COLORS[n] }}>{n + 1}</span><Who c={c} id={p.agentId} />{g.centre && !f.gone && <b className="num">{t('tactics.points', { n: scoreOf(f) })}</b>}</div>
      {!f.out && <div className="tactics-vital"><Pips kind="health" n={f.hp} max={g.health} /><Pips kind="energy" n={f.en} max={MAX_ENERGY} />{tags.map((k) => <span key={k} className="stamp">{t(`tactics.key.${k}`)}</span>)}{waits}</div>}
      {state && <p className="hint">{state}</p>}{over && !f.gone && <p className="hint">{g.centre ? t('tactics.sum', { hp: f.hp, dealt: f.pts - centre, centre }) : t('tactics.dealt', { n: f.pts })}</p>}
      {round && !over && !f.gone && (!f.out || beats.some(({ i }) => i >= 0 && i <= m.i && g.beats[i]!.did[n])) && <div className="tactics-orders">{beats.map(({ b, i }) => { const d = i >= 0 && i <= m.i ? g.beats[i]!.did[n] : null; return d && d.no !== 'late' ? <Order key={b} d={d} on={i === m.i && m.now === 'beat'} /> : <span key={b} className="tactics-order" data-sealed="true">{m.now === 'beat' && b > m.frame!.beat && !f.out ? <><Icon n="lock" size={14} /><span className="tactics-hidden">{t('tactics.sealed')}</span></> : '–'}</span>; })}</div>}</li>;
  })}</ol></section>;
}
/** All rounds up to now, to read again and, in a replay, to jump to. */
function Log({ c, told, g, name }: View & { told: Told[] }) {
  const { t } = useT(); if (!told.length) return null;
  return <details className="fold"><summary>{t('tactics.log')}</summary><ol className="tactics-log">{told.map((r) => <li key={r.round}><h4>{t('tactics.log.round', { round: r.round })}{c.seek && <button type="button" className="btn small quiet" aria-label={t('tactics.log.jump', { round: r.round })} onClick={() => c.seek!(beatStart(c.m, r.beats[0]!.i))}><Icon n="play" size={14} /></button>}</h4>
    <ol>{r.beats.map(({ i, beat, lines }) => <li key={i}><b>{beat ? t('tactics.beat', { beat }) : t('tactics.beat.end')}</b><div>{beat > 0 && <p className="hint">{g.beats[i]!.did.flatMap((d, n) => (d && d.no !== 'late' ? [`${name(n)}: ${orderText(t, d)}`] : [])).join(' / ')}</p>}{lines.map((l, q) => <p key={q}>{l.text}</p>)}{!lines.length && <p className="hint">{t(beat ? 'tactics.log.quiet' : g.centre ? 'tactics.log.nobodyCentre' : 'tactics.log.zone')}</p>}</div></li>)}</ol></li>)}</ol></details>;
}
/** Both tactics games: the board from above, who has how much left, the orders of the round as they are uncovered, and what came of them. */
export function Panel(c: Ctx) {
  const { t } = useT(), { name: of } = useNames(c), g = showOf(c.m), m = momentOf({ match: c.m, t: c.t, now: c.now, replay: !!c.replay }); if (!g || !m) return null;
  const name = (n: number) => of(c.m.players[n]!.agentId), told: Told[] = [];
  for (const [i, f] of g.beats.slice(0, m.i + 1).entries()) { if (i === m.i && m.k < (f.beat ? BACK[1] : 0.2)) break; if (told.at(-1)?.round !== f.round) told.push({ round: f.round, beats: [] }); told.at(-1)!.beats.push({ i, beat: f.beat, lines: [...linesOf(t, name, f), ...(i < m.i || m.k >= FALL || !f.beat ? endLines(t, name, g, i, POINTS) : [])] }); }
  const view: View = { c, g, m, name }; return <div className="tactics"><Now {...view} told={told} /><Board {...view} /><Key g={g} m={m} /><Players {...view} /><Log {...view} told={told} /></div>;
}
