/**
 * One beat of the tactics games, for everybody at once and always in the same order: stances, steps, bolts, losses. It knows nothing of rounds,
 * points or names, so the scripted players can imagine with it what the real game would do.
 */
import { DIRS, type Dir, type Order, type OrderKind } from '../types';

/** Column and row, counted from 0 in the north-west corner. */
export type Pos = [number, number];
/** An area: first column, first row, last column, last row. */
export type Box = [number, number, number, number];
export type Goods = 'health' | 'energy' | 'shield';
export interface Item { x: number; y: number; kind: Goods }
/** `walls`: row by row, 1 = pillar. */
export interface Ground { size: number; walls: string }
/** One fighter, as far as a beat is concerned. */
export interface Body {
  x: number; y: number; hp: number; en: number; team: number | null; out: boolean;
  /** picked up: swallows all hits of one beat */ shield: boolean;
  /** the same from a pillar, until it moves */ cover: boolean;
  /** guarded in the beat before, so it cannot guard now */ tired: boolean;
}
export const MAX_ENERGY = 5, ENERGY_PER_ROUND = 1, CHARGE = 2, HIT = 2, NEAR = 2, SPARK = 1, BACK = 2, FIRST_AID = 2, BATTERY = 3;
export const COST: Record<OrderKind, number> = { move: 0, dash: 1, shoot: 1, guard: 0, dodge: 1, cover: 0, charge: 0, wait: 0 };

export const STEP: Record<Dir, Pos> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const square = (x: number, y: number) => `${String.fromCharCode(65 + x)}${y + 1}`;
export const parseSquare = (s: string): Pos => [s.charCodeAt(0) - 65, Number(s.slice(1)) - 1];
export const same = (a: Pos, b: Pos) => a[0] === b[0] && a[1] === b[1];
export const inside = (b: Box, x: number, y: number) => x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3];
export const onBoard = (g: Ground, x: number, y: number) => inside([0, 0, g.size - 1, g.size - 1], x, y);
export const open = (g: Ground, x: number, y: number) => onBoard(g, x, y) && g.walls[y * g.size + x] === '0';
export const next = (p: Pos, d: Dir): Pos => [p[0] + STEP[d][0], p[1] + STEP[d][1]];
export const pillarNear = (g: Ground, x: number, y: number) => DIRS.some((d) => { const p = next([x, y], d); return onBoard(g, ...p) && !open(g, ...p); });
const mates = (a: Body, b: Body) => a.team !== null && a.team === b.team;

export interface Deed {
  do: OrderKind; dir?: Dir; got?: Item[];
  /** Why nothing came of it: a pillar or the edge, somebody in the way, no energy, no pillar beside, guarded before, nothing handed in. */
  no?: 'wall' | 'bump' | 'energy' | 'cover' | 'tired' | 'late';
}
export interface Strike { who: number; dmg: number; /** by the sparks beside the impact */ spark?: true; /** what kept it off or made it smaller */ by?: 'dodge' | 'cover' | 'shield' | 'guard' }
export interface Shot { by: number; dir: Dir; /** last square of the bolt; null = a pillar or the edge right in front */ to: Pos | null; hits: Strike[]; /** a guard threw the bolt back at whoever shot it */ back?: Strike }

/** The way of a bolt: straight on until a pillar, the edge or somebody. Where it ends, sparks fly to the squares beside. Team mates are never hit. */
export function flight(g: Ground, who: readonly Body[], by: number, dir: Dir) {
  const me = who[by]!, foe = (p: Pos) => who.findIndex((b, i) => i !== by && !b.out && b.x === p[0] && b.y === p[1] && !mates(me, b));
  let at: Pos = [me.x, me.y], n = 0, hit = -1; while (hit < 0 && open(g, ...next(at, dir))) { at = next(at, dir); n++; hit = foe(at); }
  return { n, to: at, hit, damage: n <= NEAR ? HIT + 1 : HIT, beside: n ? DIRS.map((d) => foe(next(at, d))).filter((i) => i >= 0) : [] };
}
/** One square for everybody who wants to. Two who want the same one or want to swap both stay, and so does whoever would run into somebody who stays. */
function stepAll(g: Ground, who: Body[], want: (Dir | null)[]) {
  const to = who.map((b, i) => { const p = want[i] && !b.out ? next([b.x, b.y], want[i]!) : null; return p && open(g, ...p) ? p : null; }), at = (i: number): Pos => [who[i]!.x, who[i]!.y];
  for (let again = true; again;) {
    const stop = to.map((p, i) => !!p && who.some((b, j) => { const q = to[j]; return j !== i && !b.out && (q ? same(q, p) || (same(at(j), p) && same(at(i), q)) : same(at(j), p)); }));
    again = stop.includes(true); stop.forEach((x, i) => { if (x) to[i] = null; });
  }
  to.forEach((p, i) => { if (p) [who[i]!.x, who[i]!.y] = p; }); return to;
}
const AIMED: readonly OrderKind[] = ['move', 'dash', 'shoot', 'dodge'], STEPS: readonly (readonly OrderKind[])[] = [['move', 'dash', 'dodge'], ['dash']];
/** Resolves one beat for everybody and says what happened. Changes `who` and `items`. `aimed` = what each would have lost by simply standing there. */
export function resolveBeat(g: Ground, who: Body[], items: Item[], orders: (Order | null)[]): { did: (Deed | null)[]; shots: Shot[]; aimed: number[] } {
  const did = who.map((b, i): Deed | null => { const o = orders[i]; return b.out ? null : o ? { do: o.do, ...(o.dir && AIMED.includes(o.do) ? { dir: o.dir } : {}) } : { do: 'wait', no: 'late' }; });
  const does = (i: number, k: OrderKind) => did[i]?.do === k && !did[i]!.no, was = who.map((b): Pos => [b.x, b.y]), loss = who.map(() => 0);
  who.forEach((b, i) => {
    const d = did[i]; if (!d) return; const tired = b.tired; b.tired = d.do === 'guard' && !tired;
    if (d.do === 'guard' && tired) d.no = 'tired'; else if (b.en < COST[d.do]) d.no = 'energy'; else if (d.do === 'cover' && !pillarNear(g, b.x, b.y)) d.no = 'cover'; if (d.no) return;
    b.en -= COST[d.do]; if (d.do === 'cover') b.cover = true; else if (d.dir && d.do !== 'shoot') b.cover = false;
  });
  for (const kinds of STEPS) stepAll(g, who, who.map((_, i) => (kinds.some((k) => does(i, k)) ? did[i]!.dir ?? null : null))).forEach((p, i) => {
    const k = p ? items.findIndex((x) => same([x.x, x.y], p)) : -1, b = who[i]!; if (k < 0) return; const item = items.splice(k, 1)[0]!; (did[i]!.got ??= []).push(item);
    if (item.kind === 'shield') b.shield = true; else if (item.kind === 'health') b.hp += FIRST_AID; else b.en = Math.min(MAX_ENERGY, b.en + BATTERY);
  });
  who.forEach((b, i) => { const d = did[i]; if ((does(i, 'move') || does(i, 'dash')) && same([b.x, b.y], was[i]!)) d!.no = open(g, ...next(was[i]!, d!.dir!)) ? 'bump' : 'wall'; });

  const strike = (i: number, base: number, spark?: true): Strike => {
    const b = who[i]!, by = does(i, 'dodge') ? 'dodge' : b.cover ? 'cover' : b.shield ? 'shield' : does(i, 'guard') ? 'guard' : undefined;
    const dmg = by && by !== 'guard' ? 0 : base + (does(i, 'charge') ? 1 : 0) - (by ? 1 : 0); loss[i]! += dmg; return { who: i, dmg, ...(spark ? { spark } : {}), ...(by ? { by } : {}) };
  };
  const shooters = who.flatMap((_, i) => (does(i, 'shoot') ? [i] : [])), shots = shooters.map((by): Shot => {
    const dir = did[by]!.dir!, f = flight(g, who, by, dir), hits = [...(f.hit >= 0 ? [strike(f.hit, f.damage)] : []), ...f.beside.map((i) => strike(i, SPARK, true))];
    return { by, dir, to: f.n ? f.to : null, hits, ...(does(f.hit, 'guard') ? { back: strike(by, BACK) } : {}) };
  });
  const aimed = who.map((b, i) => {
    if (b.out) return 0; const now: Pos = [b.x, b.y]; [b.x, b.y] = was[i]!;
    const sum = shooters.reduce((n, by) => { if (by === i) return n; const f = flight(g, who, by, did[by]!.dir!); return n + (f.hit === i ? f.damage : 0) + (f.beside.includes(i) ? SPARK : 0); }, 0); [b.x, b.y] = now; return sum;
  });
  // A direct hit that hurts gives its energy back; cover and shield swallow everything of one beat, then they are gone.
  for (const x of shots) if (x.hits.some((h) => !h.spark && h.dmg)) who[x.by]!.en += COST.shoot;
  for (const h of shots.flatMap((s) => (s.back ? [...s.hits, s.back] : s.hits))) if (h.by === 'cover' || h.by === 'shield') who[h.who]![h.by] = false;
  who.forEach((b, i) => { if (does(i, 'charge')) b.en = Math.min(MAX_ENERGY, b.en + CHARGE); b.hp = Math.max(0, b.hp - loss[i]!); if (!b.hp) b.out = true; });
  return { did, shots, aimed };
}
