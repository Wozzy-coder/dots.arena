/** What a tactics game looks like at one moment, and how it is told. The 3D picture and the panel read both from here, so they always show the same. */
import { BEAT_MS, CLOSE_MS, type Frame, type TacticsShow, type Unit } from '../../../shared/games/tactics';
import { BATTERY, FIRST_AID, inside, STEP, type Box, type Deed, type Item, type Shot, type Strike } from '../../../shared/games/tactics-beat';
import type { Dir } from '../../../shared/types';
import type { SpectatorMatch } from '../../../shared/games/match';
import { beatOf, type Display } from '../display';

/** Share of a beat in which everybody steps, the bolts fly, a guard sends one back, and whoever has no health left goes out. */
export const WALK = [0.06, 0.38] as const, FLY = [0.42, 0.6] as const, BACK = [0.62, 0.78] as const, FALL = 0.82;
/** The end of a round: the centre and the zone count, then the zone moves. */
const COUNT = 0.2, SHRINK = [0.45, 0.95] as const;
/** Colours of the seats, the same as in every panel. A number or a name always stands next to them. */
export const SEAT_COLORS = ['#e8604c', '#3f6fd1', '#c98a00', '#8d4fc9', '#1f8a70', '#c2477f', '#5b6472', '#7a5a2e'];

export interface Figure {
  /** column and row, with fractions while it moves */ x: number; y: number; hp: number; en: number; pts: number; shield: boolean; cover: boolean; out: boolean; /** left the match */ gone: boolean;
  /** what it does in this beat */ did: Deed | null; walking: boolean; /** where it looks */ face: Dir | null; /** health it has just lost */ lost: number;
}
export interface Flying extends Shot { from: [number, number]; end: [number, number]; /** 0..1 on the way there and back; outside of that it is not in the air */ way: number; home: number }
export interface Moment {
  /** number of the moment, -1 before the first */ i: number; frame: Frame | null; /** 0..1 through it */ k: number; round: number;
  /** plan = everybody thinks about `round` */ now: 'plan' | 'beat' | 'end' | 'over'; figures: Figure[]; shots: Flying[]; items: Item[];
  /** the safe zone this round ends with, while it moves on somewhere in between, and the one after it */ zone: Box | null; next: Box | null;
  /** seats that are alone in the centre with their side */ holds: number[];
}
const part = (k: number, [a, b]: readonly [number, number]) => Math.max(0, Math.min(1, (k - a) / (b - a))), soft = (k: number) => k * k * (3 - 2 * k);
const ended = (m: SpectatorMatch) => m.phase === 'showcase' || m.phase === 'finished' || m.phase === 'void';
export const showOf = (m: SpectatorMatch | null | undefined) => (m && m.phase !== 'lobby' && m.phase !== 'void' && m.game && 'pillars' in m.game ? (m.game as TacticsShow) : null);

export function momentOf(d: Pick<Display, 'match' | 't' | 'now' | 'replay'>): Moment | null {
  const g = showOf(d.match); if (!g) return null;
  const at = beatOf(d), last = g.beats.length - 1, i = at?.i ?? -1, frame = at ? g.beats[i]! : null, k = frame ? Math.min(1, at!.at / (frame.beat ? BEAT_MS : CLOSE_MS)) : 1, over = ended(d.match) && (!frame || (i === last && k >= 1));
  // Nobody has to look at the end of a round for longer than it lasts: then the next one is being planned.
  const planning = !over && k >= 1 && (!frame || i === last), round = Math.min(g.rounds, (frame?.round ?? 0) + Number(!frame || planning));
  const before = i > 0 ? g.beats[i - 1]!.now : g.seats.map((s) => s.start), walk = soft(part(k, WALK)), hit = k >= FLY[1], back = k >= BACK[1], counted = k >= COUNT;
  const figures = g.seats.map((s, n): Figure => {
    const a = before[n]!, b = frame?.now[n] ?? a, did = frame?.did[n] ?? null, gone = s.left !== undefined && (s.left <= i || (s.left === i + 1 && (planning || over))), go = did?.dir && (did.no === 'bump' || did.no === 'wall') ? Math.sin(Math.PI * part(k, WALK)) * 0.24 : 0, [dx, dy] = did?.dir ? STEP[did.dir] : [0, 0];
    const strikes = frame?.shots.flatMap((x) => x.hits.filter((h) => h.who === n)) ?? [], returned = frame?.shots.flatMap((x) => (x.back?.who === n ? [x.back] : [])) ?? [], sum = (l: Strike[]) => l.reduce((v, h) => v + h.dmg, 0), burnt = sum(frame?.burnt?.filter((h) => h.who === n) ?? []), fell = !!frame?.fell.includes(n), aid = b.hp + sum(strikes) + sum(returned) + burnt - a.hp;
    const done = frame ? (frame.beat ? back : counted) : true, hp = done ? b.hp : Math.max(0, a.hp + (walk >= 1 && b.hp > 0 ? Math.max(0, aid) : 0) - (hit ? sum(strikes) : 0)), late = frame?.beat ? hit : counted;
    return { x: a.x + (b.x - a.x) * walk + dx * go, y: a.y + (b.y - a.y) * walk + dy * go, hp, en: late ? b.en : a.en, pts: late ? b.pts : a.pts, shield: !!(late ? b : a).shield, cover: !!(late ? b : a).cover || (did?.do === 'cover' && !did.no && k < FLY[1] + 0.2), out: !!a.out || gone || (!!b.out && (fell ? k >= FALL : true)), gone, did, walking: !!did && !!(b.x - a.x || b.y - a.y) && walk > 0 && walk < 1, face: faceOf(g, i, n), lost: frame && k < 1 ? (hit ? sum(strikes) : 0) + (back ? sum(returned) : 0) + (counted ? burnt : 0) : 0 };
  });
  const shots = !frame || k >= 1 ? [] : frame.shots.map((x): Flying => {
    const a = frame.now[x.by]!, [dx, dy] = STEP[x.dir], struck = x.hits.some((h) => !h.spark), e = x.to ?? [a.x, a.y], far = struck ? -0.35 : 0.42;
    return { ...x, from: [a.x + dx * 0.4, a.y + dy * 0.4], end: [e[0] + dx * far, e[1] + dy * far], way: (k - FLY[0]) / (FLY[1] - FLY[0]), home: x.back ? (k - BACK[0]) / (BACK[1] - BACK[0]) : -1 };
  });
  const taken = g.beats.slice(0, i + (walk >= 1 ? 1 : 0)).flatMap((b) => b.did.flatMap((x) => x?.got ?? [])), items = g.items.filter((q) => !taken.some((x) => x.x === q.x && x.y === q.y));
  // While a round is planned and played its own zone counts; at the end of it the next one takes over.
  const r = frame && !planning ? frame.round - 1 : round - 1, moved = frame && !frame.beat && !planning && !over && g.zones[r + 1] && frame.round < g.rounds ? soft(part(k, SHRINK)) : 0, z = g.zones[r] ?? null, then = g.zones[r + 1] ?? null, final = over || r + 1 >= g.rounds;
  const zone = z && then && moved ? (z.map((v, n) => v + (then[n]! - v) * moved) as Box) : z, here = figures.flatMap((f, n) => (!f.out && g.centre && inside(g.centre, Math.round(f.x), Math.round(f.y)) ? [n] : [])), sides = new Set(here.map((n) => g.seats[n]!.team ?? `s${n}`));
  return { i, frame, k, round, now: over ? 'over' : planning ? 'plan' : frame!.beat ? 'beat' : 'end', figures, shots, items, zone, next: final ? null : moved > 0.5 ? g.zones[r + 2] ?? null : then, holds: sides.size === 1 ? here : [] };
}
/** The way somebody went or shot last; before that, towards the middle. */
function faceOf(g: TacticsShow, i: number, n: number): Dir | null {
  for (let q = i; q >= 0; q--) { const d = g.beats[q]!.did[n]?.dir; if (d) return d; }
  const { x, y } = g.seats[n]!.start, c = (g.size - 1) / 2, dx = c - x, dy = c - y; return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
}

type T = (key: string, params?: Record<string, string | number>) => string;
export interface Line { text: string; /** how much it matters for a short report */ weight: number; /** seats it is about */ who: number[] }
/** What came of a moment, in words. */
export function linesOf(t: T, name: (seat: number) => string, f: Frame): Line[] {
  const out: Line[] = [], say = (key: string, weight: number, who: number[], p: Record<string, string | number> = {}) => out.push({ text: t(`tactics.log.${key}`, p), weight, who });
  f.did.forEach((d, i) => { if (d?.no === 'late' && f.beat === 1) say('late', 2, [i], { who: name(i) }); if (d?.no === 'bump') say('bump', 1, [i], { who: name(i) }); for (const x of d?.got ?? []) say('got', 4, [i], { who: name(i), goods: t(`tactics.goods.${x.kind}`) }); });
  for (const s of f.shots) {
    if (!s.hits.length) say('miss', 1, [s.by], { by: name(s.by) });
    for (const h of s.hits) { const p = { by: name(s.by), who: name(h.who), n: h.dmg }, who = [s.by, h.who]; if (h.by === 'guard') { if (!h.spark) say('guard', 5, who, p); } else if (h.by) { if (!h.spark || h.by !== 'dodge') say(h.by, 4, who, p); } else say(h.spark ? 'spark' : 'hit', h.spark ? 5 : 6, who, p); }
    if (s.back) { const p = { by: name(s.by), who: name(s.hits.find((h) => !h.spark)!.who), n: s.back.dmg }; say(s.back.dmg ? 'back' : 'backOff', s.back.dmg ? 6 : 3, [s.by], p); }
  }
  for (const h of f.burnt ?? []) say('burnt', 5, [h.who], { who: name(h.who), n: h.dmg });
  return out;
}
/** The same for the centre, whoever went out, and whoever left between two moments. */
export function endLines(t: T, name: (seat: number) => string, g: TacticsShow, i: number, points: number): Line[] {
  const f = g.beats[i]!, line = (key: string, weight: number) => (n: number): Line => ({ text: t(`tactics.log.${key}`, { who: name(n), n: points }), weight, who: [n] });
  return [...(f.centre ?? []).map(line('centre', 5)), ...f.fell.map(line('fell', 9)), ...g.seats.flatMap((s, n) => (s.left === i + 1 ? [n] : [])).map(line('left', 8))];
}
export const orderText = (t: T, d: Pick<Deed, 'do' | 'dir'>) => (d.dir ? t('tactics.order.to', { order: t(`tactics.order.${d.do}`), dir: t(`tactics.dir.${d.dir}`) }) : t(`tactics.order.${d.do}`));
/** Points for the table of a game that is decided by points: health, damage dealt and the centre. */
export const scoreOf = (u: Pick<Unit, 'hp' | 'pts'>) => u.hp + u.pts;
/** Who is in front on points at this moment. Team mates share theirs. */
export function leadersOf(g: TacticsShow, m: Moment): { seats: number[]; points: number } {
  const side = (n: number) => g.seats[n]!.team ?? -1 - n, sum = (n: number) => m.figures.reduce((v, f, q) => (side(q) === side(n) && !f.gone ? v + scoreOf(f) : v), 0), all = m.figures.flatMap((f, n) => (f.gone ? [] : [n])), points = Math.max(0, ...all.map(sum));
  return { seats: all.filter((n) => sum(n) === points), points };
}
/** A word or two above the head of somebody: what just came of this moment. It is the only text a small screen has in the picture. */
export function popOf(t: T, g: TacticsShow, m: Moment, n: number, points: number): string | undefined {
  const { frame: f, k } = m; if (m.now === 'over') return outcomeOf(g, m).won.includes(n) ? t('tactics.pop.won') : undefined; if (!f || k >= 1) return undefined;
  const strikes = f.shots.flatMap((x) => x.hits.filter((h) => h.who === n)), back = f.shots.flatMap((x) => (x.back?.who === n ? [x.back] : [])), loss = strikes.reduce((v, h) => v + h.dmg, 0) + (k >= BACK[1] ? back.reduce((v, h) => v + h.dmg, 0) : 0), by = strikes.find((h) => h.by && !h.spark)?.by ?? strikes.find((h) => h.by && h.by !== 'dodge')?.by, d = f.did[n];
  if (f.fell.includes(n) && k >= FALL - 0.1) return t('tactics.pop.fell');
  if (!f.beat) { const burnt = f.burnt?.find((h) => h.who === n); return k < COUNT ? undefined : burnt ? t('tactics.pop.burnt', { n: burnt.dmg }) : f.centre?.includes(n) ? t('tactics.pop.centre', { n: points }) : undefined; }
  if (k >= FLY[1]) { if (by === 'guard') return t(loss ? 'tactics.pop.guard' : 'tactics.pop.guard0', { n: loss }); if (loss) return t('tactics.pop.hit', { n: loss }); if (by) return t(`tactics.pop.${by}`); }
  if (d?.no === 'late') return f.beat === 1 ? t('tactics.pop.late') : undefined; const got = d?.got?.[0]?.kind; if (k < WALK[1]) return undefined;
  return got ? t(`tactics.pop.${got === 'shield' ? 'gotShield' : got}`, { n: got === 'health' ? FIRST_AID : BATTERY }) : d?.no === 'bump' ? t('tactics.pop.bump') : undefined;
}
/** Places once it is over and what decided the first one: the same steps as in `ranks`, read off the last moment, so that nobody waits for the official result. */
export function outcomeOf(g: TacticsShow, m: Moment): { places: (number | null)[]; won: number[]; shared: boolean; why: string | null } {
  const side = (n: number) => g.seats[n]!.team ?? -1 - n, up = new Set(m.figures.flatMap((f, n) => (f.out ? [] : [side(n)]))), last = (n: number) => g.beats.find((b) => b.fell.includes(n))?.round ?? 0;
  const keys = m.figures.map((me, n): number[] | null => {
    if (me.gone) return null; const us = m.figures.flatMap((f, q) => (side(q) === side(n) && !f.gone ? [q] : [])), sum = (v: (f: Figure) => number) => us.reduce((x, q) => x + v(m.figures[q]!), 0), stands = up.has(side(n));
    return g.centre ? [Number(stands && up.size === 1), sum(scoreOf), sum((f) => f.hp), sum((f) => f.en)] : [stands ? g.rounds + 1 : Math.max(...us.map(last)), sum((f) => f.hp), sum((f) => f.pts)];
  });
  const ahead = (a: number[], b: number[]) => { const k = a.findIndex((x, q) => x !== b[q]); return k >= 0 && a[k]! > b[k]!; }, places = keys.map((k) => k && 1 + keys.filter((q) => q && ahead(q, k)).length), won = places.flatMap((p, n) => (p === 1 ? [n] : []));
  if (!won.length) return { places, won, shared: false, why: null }; const us = won[0]!, top = keys[us]!, step = Math.max(0, ...keys.flatMap((k) => { const q = k ? top.findIndex((x, z) => x !== k[z]) : -1; return q < 0 ? [] : [q]; }));
  const first = g.seats[us]!.team === null ? 'last' : 'team', why = g.centre ? [first, up.size ? 'points' : 'pointsOut', 'pointsHealth', 'pointsEnergy'] : [first, 'health', up.size ? 'healthDamage' : 'damage'];
  return { places, won, shared: new Set(won.map(side)).size > 1, why: why[step]! };
}
/** One line on how things stand, and at the end who won and why. */
export function standing(t: T, name: (seat: number) => string, g: TacticsShow, m: Moment): string {
  const list = (l: number[]) => l.map(name).join(t('tactics.and')), up = m.figures.flatMap((f, n) => (f.out ? [] : [n]));
  if (m.now !== 'over') { if (!g.centre) return t('tactics.lead.left', { n: up.length }); const { seats, points } = leadersOf(g, m), sides = new Set(seats.map((n) => g.seats[n]!.team ?? -1 - n)); return t(sides.size > 1 ? 'tactics.lead.level' : 'tactics.lead.points', { who: list(seats), n: points }); }
  const { won, shared, why } = outcomeOf(g, m); if (!won.length) return t('tactics.won.nobody'); if (shared) return t(won.length === m.figures.filter((f) => !f.gone).length ? 'tactics.won.draw' : 'tactics.won.shared', { who: list(won) });
  return `${t('tactics.won', { who: list(won) })} · ${t(`tactics.why.${why}`, { n: m.frame?.round ?? 1 })}`;
}
