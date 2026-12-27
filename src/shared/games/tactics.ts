/**
 * Tactics in rounds: the game shared by the shootout and the battle royale. Everybody seals three orders; then three beats are resolved one
 * after the other (tactics-beat.ts) and the round ends with the centre or the zone. The board is public, only orders are sealed.
 */
import { createRng } from '../rng';
import { ORDERS_PER_TURN, type Order, type OrderKind } from '../types';
import { accept, refuse, type Beat, type GameModule, type RankLine, type Show } from './module';
import { COST, ENERGY_PER_ROUND, HIT, inside, MAX_ENERGY, resolveBeat, square, type Body, type Box, type Deed, type Goods, type Ground, type Item, type Pos, type Shot, type Strike } from './tactics-beat';
import { layout, placing, zonesOf } from './tactics-board';
import { observe, story } from './tactics-tell';

/** What the two games differ in. */
export interface Rules {
  mode: 'shootout' | 'battle_royale'; size: number; rounds: number; health: number; energy: number;
  /** Eight equal starts instead of four: the board is mirrored as well as turned. */
  mirrored: boolean; starts: readonly Pos[]; pillars: readonly number[];
  /** Points for whoever is here without a rival at the end of a round. */
  centre?: { box: Box; points: number };
  /** Width of the safe zone at the end of each round, and the health it costs to stand outside then. */
  zone?: { size: readonly number[]; cost: readonly number[] };
  /** Where a pick-up of this kind may lie; the seed takes one, and the symmetry of the board makes up to eight of it. */
  items?: readonly { kind: Goods; at: readonly Pos[] }[];
}
/** Length of a beat and of the end of a round in the broadcast; the last moment stays a little longer. */
export const BEAT_MS = 1700, CLOSE_MS = 1400, FINALE_MS = 1500;

/** The engine stops waiting for somebody who missed this many rounds in a row. */
const ABSENT = 2;

/** Everybody after a moment, in seat order. `pts` = points besides health. */
export interface Unit { x: number; y: number; hp: number; en: number; pts: number; shield?: true; cover?: true; out?: true }
/** One moment of the broadcast: beat 1 to 3 of a round, or its end (0) with the centre, the zone and new energy. */
export interface Frame extends Beat {
  round: number; beat: number; now: Unit[]; did: (Deed | null)[]; shots: Shot[];
  /** seats that are out since this moment */ fell: number[]; /** seats that got points for the centre */ centre?: number[]; /** seats hurt outside the zone */ burnt?: Strike[];
}
export interface TacticsShow extends Show {
  beats: Frame[]; size: number; health: number; rounds: number; pillars: Pos[]; centre: Box | null;
  seats: { id: string; team: number | null; start: Unit; /** gone for good before this moment */ left?: number }[];
  /** pick-ups at the start; who took one is told in the beats */ items: Item[];
  /** safe zone at the end of round 1, 2, … as far as it is known */ zones: Box[];
}
/** What somebody did, for the result and for learning from it. `aimed` = damage that was on its way to where it stood. */
export interface Tally { shots: number; hits: number; dealt: number; taken: number; aimed: number; spent: number; centre: number; did: Partial<Record<OrderKind, number>> }
export interface Fighter extends Body { id: string; name: string; start: Unit; sum: Tally; /** number of the moment it went out, and by what */ fell?: number; why?: 'hit' | 'zone'; /** left the match before this moment */ left?: number; /** rounds in a row without orders */ idle: number }
export interface TacticsState { round: number; ground: Ground; fighters: Fighter[]; sealed: Record<string, Order[]>; items: Item[]; laid: Item[]; zones: Box[]; frames: Frame[] }

const pointsOf = (f: Fighter) => f.hp + f.sum.dealt + f.sum.centre;
const unit = (f: Omit<Fighter, 'start'>): Unit => ({ x: f.x, y: f.y, hp: f.hp, en: f.en, pts: f.sum.dealt + f.sum.centre, ...(f.shield ? { shield: true as const } : {}), ...(f.cover ? { cover: true as const } : {}), ...(f.out ? { out: true as const } : {}) });
const sideOf = (f: Fighter) => (f.team === null ? f.id : `team ${f.team}`), standing = (s: TacticsState) => s.fighters.filter((f) => !f.out);
const decided = (s: TacticsState) => new Set(standing(s).map(sideOf)).size < 2, seatOf = (s: TacticsState, id: string | null) => s.fighters.findIndex((f) => f.id === id);
/** Walks through one's own three orders as if nobody else were there. An order that cannot work even then is refused, so that nobody loses a beat to a slip. */
function rehearse(s: TacticsState, f: Fighter, orders: readonly Order[]): { code: string } | { lines: string[] } {
  const me: Body = { ...f }, items = s.items.map((x) => ({ ...x })), lines: string[] = [], codes: Record<string, string> = { energy: 'order_energy', wall: 'order_blocked', cover: 'order_cover', tired: 'order_guard' };
  for (const [k, o] of orders.entries()) { const d = resolveBeat(s.ground, [me], items, [o]).did[0]!; if (d.no) return { code: codes[d.no]! }; lines.push(`beat ${k + 1}: ${o.do}${d.dir ? ` ${d.dir}` : ''}, then you are on ${square(me.x, me.y)} with ${me.en} energy`); }
  return { lines };
}

export function tactics(r: Rules): GameModule<TacticsState, TacticsShow> {
  const over = (s: TacticsState) => decided(s) || s.round > r.rounds;
  /**
   * With a centre: the last side standing wins, everything else is decided by points, then health, then energy; whoever is out keeps its points.
   * Otherwise whoever lasted longer is ahead, in the same round whoever did more damage; those who stand at the end go by health first.
   */
  const ranks = (s: TacticsState): RankLine[] => s.fighters.map((f): RankLine => {
    const us = s.fighters.filter((x) => sideOf(x) === sideOf(f) && x.left === undefined), sum = (v: (x: Fighter) => number) => us.reduce((n, x) => n + v(x), 0), up = us.some((x) => !x.out), dealt = sum((x) => x.sum.dealt);
    const lasted = up ? r.rounds + 1 : Math.max(0, ...us.map((x) => (x.fell === undefined ? 0 : s.frames[x.fell]!.round))), points = sum(pointsOf), hp = sum((x) => x.hp);
    const parts = r.centre ? [up && decided(s) ? 1 : 0, points, hp, sum((x) => x.en)] : [lasted, hp, dealt];
    return { id: f.id, key: f.left === undefined ? parts.reduce((n, x) => n * 1000 + x, 0) : null, score: r.centre ? points : Math.min(lasted, r.rounds), note: `tactics.note.${f.left === undefined ? f.why ?? 'standing' : 'left'}` };
  });
  return {
    // The example stays possible in every situation: charging first pays for the shot, and nobody guards twice in a row.
    mode: r.mode, teams: true, examples: { battle_orders: { type: 'battle_orders', orders: [{ do: 'charge' }, { do: 'shoot', dir: 'N' }, { do: 'guard' }] } },
    setup(seed, seats) {
      const { walls, starts, items } = layout(createRng(`${seed}/board`), r), ground = { size: r.size, walls }, place = placing(createRng(`${seed}/places`), seats, starts, r.size);
      const fighters = seats.map((p, i): Fighter => { const f = { id: p.id, name: p.name, team: p.team ?? null, x: place[i]![0], y: place[i]![1], hp: r.health, en: r.energy, shield: false, cover: false, tired: false, out: false, idle: 0, sum: { shots: 0, hits: 0, dealt: 0, taken: 0, aimed: 0, spent: 0, centre: 0, did: {} } }; return { ...f, start: unit(f) }; });
      return { round: 1, ground, fighters, sealed: {}, items, laid: [...items], zones: r.zone ? zonesOf(createRng(`${seed}/zone`), r.zone.size, ground) : [], frames: [] };
    },
    stage: (s) => ({ key: 'round', n: Math.min(s.round, r.rounds), of: r.rounds }),
    pending: (s, id) => { const f = s.fighters[seatOf(s, id)]; return f && !f.out && !over(s) && !s.sealed[id] ? 'battle_orders' : null; },
    busy: (s, id) => { const f = s.fighters[seatOf(s, id)]; return !!f && !f.out && !over(s); },
    act(s, id, a) {
      const f = s.fighters[seatOf(s, id)]; if (!f || f.out || a.type !== 'battle_orders') return refuse('wrong_action'); if (s.sealed[id]) return refuse('already_submitted');
      const plan = rehearse(s, f, a.orders); if ('code' in plan) return refuse(plan.code); s.sealed[id] = a.orders; return accept({ if_nobody_gets_in_your_way: plan.lines });
    },
    step(s, now) {
      if (over(s)) return; for (const f of standing(s)) f.idle = s.sealed[f.id] ? 0 : f.idle + 1;
      const who = s.fighters, last = s.frames.at(-1); let t = Math.max(now, last ? last.t + last.ms : 0);
      const add = (ms: number, beat: number, why: 'hit' | 'zone', f: Pick<Frame, 'did' | 'shots' | 'centre' | 'burnt'>) => {
        const fell = who.flatMap((x, i) => (x.out && x.fell === undefined && x.left === undefined ? [i] : [])); for (const i of fell) { who[i]!.fell = s.frames.length; who[i]!.why = why; }
        s.frames.push({ t, ms, round: s.round, beat, now: who.map(unit), fell, ...f }); t += ms;
      };
      for (let b = 0; b < ORDERS_PER_TURN && !decided(s); b++) {
        const { did, shots, aimed } = resolveBeat(s.ground, who, s.items, who.map((f) => s.sealed[f.id]?.[b] ?? null)), taken = who.map(() => 0), blow = (by: number, h: Strike) => { who[by]!.sum.dealt += h.dmg; taken[h.who]! += h.dmg; };
        did.forEach((d, i) => { if (!d || d.no === 'late') return; const c = who[i]!.sum; c.did[d.do] = (c.did[d.do] ?? 0) + 1; if (d.no !== 'energy') c.spent += COST[d.do]; });
        for (const x of shots) { const c = who[x.by]!.sum; c.shots++; if (x.hits.some((h) => h.by !== 'dodge')) c.hits++; for (const h of x.hits) blow(x.by, h); if (x.back) blow(x.hits[0]!.who, x.back); }
        who.forEach((f, i) => { f.sum.taken += taken[i]!; f.sum.aimed += Math.max(aimed[i]!, taken[i]!); }); add(BEAT_MS, b + 1, 'hit', { did, shots });
      }
      if (!decided(s)) {
        const zone = s.zones[s.round - 1], cost = r.zone?.cost[s.round - 1] ?? 0, here = standing(s).filter((f) => r.centre && inside(r.centre.box, f.x, f.y)), hold = new Set(here.map(sideOf)).size === 1 ? here : [], burnt: Strike[] = [];
        for (const f of hold) f.sum.centre += r.centre!.points;
        for (const f of standing(s)) { if (zone && !inside(zone, f.x, f.y)) { f.hp = Math.max(0, f.hp - cost); f.out = !f.hp; burnt.push({ who: who.indexOf(f), dmg: cost }); } if (!f.out) f.en = Math.min(MAX_ENERGY, f.en + ENERGY_PER_ROUND); }
        add(CLOSE_MS, 0, 'zone', { did: who.map(() => null), shots: [], ...(hold.length ? { centre: hold.map((f) => who.indexOf(f)) } : {}), ...(burnt.length ? { burnt } : {}) });
      }
      s.sealed = {}; s.round++; if (over(s)) s.frames.at(-1)!.ms += FINALE_MS;
    },
    over,
    drop(s, id) {
      const f = s.fighters[seatOf(s, id)], go = (x: Fighter) => { x.out = true; x.left = s.frames.length; }; delete s.sealed[id]; if (!f || f.out) return; go(f);
      // Nobody wins only because somebody else was found to be away first.
      if (decided(s)) standing(s).filter((x) => x.idle >= ABSENT).forEach(go);
    },
    reseat(s, from, to) { const f = s.fighters[seatOf(s, from)]; delete s.sealed[from]; if (f) { f.id = to.id; f.name = to.name; f.idle = 0; } },
    ranks,
    observe: (s, id) => observe(r, s, seatOf(s, id), over(s), pointsOf),
    show: (s) => ({
      beats: s.frames, size: r.size, health: r.health, rounds: r.rounds, centre: r.centre?.box ?? null, items: s.laid,
      pillars: [...s.ground.walls].flatMap((w, i): Pos[] => (w === '1' ? [[i % r.size, Math.floor(i / r.size)]] : [])),
      // The zone of the next round is announced, the ones after it are not.
      zones: s.zones.slice(0, s.round + 1), seats: s.fighters.map((f) => ({ id: f.id, team: f.team, start: f.start, ...(f.left === undefined ? {} : { left: f.left }) })),
    }),
    metrics: (s) => s.fighters.filter((f) => f.left === undefined).flatMap((f) => {
      const { shots, hits, dealt, spent, aimed, taken } = f.sum, m = (metric: 'accuracy' | 'efficiency' | 'strategy', value: number) => ({ id: f.id, metric, value: Math.min(100, value) });
      return [
        ...(shots >= 3 ? [m('accuracy', (100 * hits) / shots)] : []), // bolts that reached somebody
        ...(spent >= 3 ? [m('efficiency', (100 * dealt) / (HIT * spent))] : []), // damage per energy; one full hit per energy is 100
        ...(aimed >= 4 ? [m('strategy', 100 * (1 - taken / aimed))] : []), // foresight: damage aimed at its place that it did not take
      ];
    }),
    review(s, id) {
      const f = s.fighters[seatOf(s, id)]; if (!f) return undefined; const top = ranks(s).filter((x) => x.key !== null).sort((a, b) => b.key! - a.key!)[0], w = s.fighters[seatOf(s, top?.id ?? null)];
      const facts = (x: Fighter) => ({ shots: x.sum.shots, shots_that_hit: x.sum.hits, damage_dealt: x.sum.dealt, damage_taken: x.sum.taken, damage_avoided: x.sum.aimed - x.sum.taken, energy_spent: x.sum.spent, ...(r.centre ? { centre_points: x.sum.centre } : {}), health_left: x.hp, orders: x.sum.did });
      const end = s.frames[f.fell ?? s.frames.length - 1]?.round;
      return { ...facts(f), energy_left: f.en, ...(f.fell === undefined ? {} : { out_in_round: s.frames[f.fell]!.round }), ...(w && w !== f ? { winner: { name: w.name, ...facts(w) } } : {}), ...(end ? { your_last_round: story(s.frames.filter((x) => x.round === end)) } : {}) };
    },
  };
}
