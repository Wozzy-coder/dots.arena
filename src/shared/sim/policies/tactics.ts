import { stepsTo } from '../../games/tactics-board';
import { COST, inside, MAX_ENERGY, next, open, parseSquare, pillarNear, resolveBeat, STEP, type Body, type Box, type Goods, type Ground, type Item, type Pos } from '../../games/tactics-beat';
import type { Rng } from '../../rng';
import { DIRS, ORDERS, ORDERS_PER_TURN, type Dir, type Order, type OrderKind } from '../../types';
import type { Persona } from '../residents';
import type { Policy } from './policy';

/** What somebody cares about on the board. Everybody plays the same way: imagine some plans, imagine what the others might do, take what one likes best. */
export interface Taste {
  attack: number; safety: number; centre: number; thrift: number;
  /** how gladly it uses each order */ likes: Partial<Record<OrderKind, number>>;
  /** own plans it thinks through, rounds of the others it imagines, and how carelessly it judges */ plans: number; futures: number; haste: number;
}
export function tasteOf(me: Persona): Taste {
  const { competitive: c, sociable: s, creative: v, curious: q, calm } = me.traits, bold = me.race.boldness;
  return {
    attack: 0.7 + c * 0.6 + bold * 0.4, safety: 0.55 + calm * 0.6 + (1 - bold) * 0.4, centre: 0.6 + c * 0.3 + s * 0.4, thrift: 0.1 + calm * 0.25,
    likes: { move: 2.2 + q, dash: 0.3 + v * 0.7 + bold * 0.4, shoot: 1.6 + c + bold, guard: 0.6 + calm * 0.7, dodge: 0.3 + v * 0.8, cover: 0.3 + calm * 1.1, charge: 0.7 + calm * 0.6 + (1 - bold) * 0.4, wait: 0.05 },
    plans: 26, futures: 5, haste: 0.5 + (1 - calm) * 0.4,
  };
}

interface Area { box: Box; cost: number }
interface Seen { ground: Ground; me: number; who: Body[]; habits: Taste['likes'][]; items: Item[]; centre: { box: Box; worth: number } | null; zone: { now: Area; then: Area | null } | null; last: boolean }
type Json = Record<string, any>;
const boxOf = (s: string): Box => { const [a, b = a] = s.split('-') as [string, string?]; return [...parseSquare(a), ...parseSquare(b!)] as Box; };
/** How somebody plays judged by what it has done so far, mixed with what is usual. */
function habitsOf(line: string): Taste['likes'] {
  const n = Object.fromEntries([...line.matchAll(/(\d+) (\w+)/g)].map(([, k, what]) => [what!, Number(k)])), sum = Object.values(n).reduce((a, b) => a + b, 0);
  return Object.fromEntries(ORDERS.map((k) => [k, 0.6 + (sum ? (2.4 * (n[k] ?? 0)) / sum : 0.3)]));
}
/** The board as this player reads it from its own observation. */
export function read(v: Json): Seen {
  const rows = (v.map as string[]).slice(1).map((r) => r.slice(3).split(' ')), goods: Record<string, Goods> = { h: 'health', e: 'energy', s: 'shield' }, who = v.fighters as Json[], area = (a?: Json): Area | null => (a ? { box: boxOf(a.squares), cost: a.damage_outside } : null), now = area(v.safe_zone?.at_the_end_of_this_round);
  return {
    ground: { size: rows.length, walls: rows.flat().map((x) => (x === '#' ? '1' : '0')).join('') }, me: who.findIndex((f) => f.seat === v.you), habits: who.map((f) => habitsOf(f.orders_so_far)),
    items: rows.flatMap((r, y) => r.flatMap((k, x) => (goods[k] ? [{ x, y, kind: goods[k] }] : []))),
    who: who.map((f): Body => { const [x, y] = f.square ? parseSquare(f.square) : [-9, -9]; return { x, y, hp: f.health ?? 0, en: f.energy ?? 0, shield: !!f.shield, cover: !!f.in_cover, tired: !!f.cannot_guard_in_beat_1, out: !f.square, team: f.team ?? null }; }),
    centre: v.centre ? { box: boxOf(v.centre.squares), worth: v.centre.points_per_round } : null, zone: now ? { now, then: area(v.safe_zone.at_the_end_of_the_next_round) } : null, last: v.round === v.rounds,
  };
}
const foes = (s: Seen, i: number) => s.who.flatMap((b, j) => (j !== i && !b.out && (b.team === null || b.team !== s.who[i]!.team) ? [j] : []));
/** Three orders one after the other that are possible on an empty board, picked by liking. */
function imagine(s: Seen, i: number, likes: Taste['likes'], rng: Rng): Order[] {
  const b = { ...s.who[i]! }, plan: Order[] = [], goal = s.zone ? (s.zone.then ?? s.zone.now).box : s.centre?.box, others = foes(s, i).map((j) => s.who[j]!);
  const far = (x: number, y: number) => (goal ? Math.max(goal[0] - x, x - goal[2], 0) + Math.max(goal[1] - y, y - goal[3], 0) : 0);
  for (let k = 0; k < ORDERS_PER_TURN; k++) {
    const can: { o: Order; w: number }[] = [], add = (what: OrderKind, w: number, dir?: Dir) => { if (w > 0 && b.en >= COST[what]) can.push({ o: dir ? { do: what, dir } : { do: what }, w: w * (likes[what] ?? 1) }); };
    for (const d of DIRS) {
      const [dx, dy] = STEP[d], p = next([b.x, b.y], d); if (!open(s.ground, ...p)) continue; const closer = far(b.x, b.y) - far(...p), way = closer > 0 ? 0 : closer < 0 ? 2 : 1;
      add('move', [0.55, 0.28, 0.12][way]!, d); add('dodge', [0.2, 0.12, 0.06][way]!, d); if (open(s.ground, ...next(p, d))) add('dash', way ? 0.18 : 0.5, d);
      add('shoot', others.reduce((n, f) => { const along = (f.x - b.x) * dx + (f.y - b.y) * dy, off = Math.abs((f.x - b.x) * dy) + Math.abs((f.y - b.y) * dx); return n + (along > 0 ? [1.4, 0.9, 0.35][off] ?? 0 : 0); }, 0), d);
    }
    if (!b.tired) add('guard', 0.5); add('dodge', 0.12); add('wait', 0.2); if (b.en < MAX_ENERGY) add('charge', b.en < 2 ? 1.2 : 0.45); if (!b.cover && pillarNear(s.ground, b.x, b.y)) add('cover', 0.9);
    const { o } = rng.weighted(can, (c) => c.w); plan.push(o); resolveBeat(s.ground, [b], [], [o]);
  }
  return plan;
}
/** What a round is worth to this player if everybody did exactly this. */
function judge(s: Seen, mine: Order[], others: (Order[] | null)[], t: Taste): number {
  const who = s.who.map((b) => ({ ...b })), items = [...s.items], me = who[s.me]!, was = s.who[s.me]!, rivals = foes(s, s.me); let v = 0;
  const goods: Record<Goods, number> = { energy: 1.2, health: 1.6 * t.safety, shield: 1.6 * t.safety };
  for (let k = 0; k < ORDERS_PER_TURN && !me.out; k++) {
    const { did, shots } = resolveBeat(s.ground, who, items, who.map((_, i) => (i === s.me ? mine[k]! : others[i]?.[k] ?? { do: 'wait' as const })));
    for (const x of shots) { for (const h of x.hits) v += x.by === s.me ? h.dmg * t.attack : h.who === s.me ? -h.dmg * t.safety : 0; if (x.back) v += x.by === s.me ? -x.back.dmg * t.safety : x.hits[0]!.who === s.me ? x.back.dmg * t.attack : 0; }
    for (const g of did[s.me]?.got ?? []) v += goods[g.kind];
  }
  if (me.out) return v - 4 * t.safety;
  const at: Pos = [me.x, me.y], off = (b: Box) => stepsTo(s.ground, at, (x, y) => inside(b, x, y)) ?? 9; v += rivals.filter((i) => who[i]!.out).length * 2;
  if (!s.last) v += (me.en - was.en) * t.thrift + (me.cover ? 0.6 * t.safety : 0);
  if (s.centre) {
    const { box, worth } = s.centre, here = who.flatMap((b, i) => (!b.out && inside(box, b.x, b.y) ? [i] : [])), theirs = here.filter((i) => rivals.includes(i)).length, n = off(box);
    v += n ? (s.last ? 0 : -0.18 * n * t.centre) : theirs ? 0.4 : worth * t.centre; if (theirs && theirs === here.length) v -= (0.6 * worth * t.centre) / Math.max(1, rivals.length - 1);
  }
  if (s.zone) { const { now, then } = s.zone; if (off(now.box)) v -= now.cost * 1.2; if (then) { const n = off(then.box); v -= Math.max(0, n - 1) * 0.35 * then.cost + n * 0.1; } }
  return v;
}
export function plan(v: Json, t: Taste, rng: Rng): Order[] {
  const s = read(v), me = s.who[s.me]!, gap = (i: number) => Math.abs(s.who[i]!.x - me.x) + Math.abs(s.who[i]!.y - me.y), near = foes(s, s.me).sort((a, b) => gap(a) - gap(b)).slice(0, 3);
  const futures = Array.from({ length: t.futures }, () => s.who.map((b, i) => (b.out || i === s.me || (!near.includes(i) && b.team === null) ? null : imagine(s, i, s.habits[i]!, rng)))); let best: Order[] = [], top = -Infinity;
  for (let n = 0; n < t.plans; n++) {
    const mine = imagine(s, s.me, t.likes, rng), worth = futures.reduce((sum, f) => sum + judge(s, mine, f, t), 0) / futures.length + (rng.next() - 0.5) * 2 * t.haste;
    if (worth > top) { top = worth; best = mine; }
  }
  return best;
}
/** Used by both games; the taste makes the difference. */
export const tacticsPolicy: Policy = (o, me, rng) => ({ type: 'battle_orders', orders: plan(o.view, tasteOf(me), rng) });
