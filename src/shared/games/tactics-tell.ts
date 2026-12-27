/** What an agent reads: the board as a small map, everything it would otherwise have to count out, and what happened in the round before. Facts only. */
import { DIRS, type Dir } from '../types';
import type { Fighter, Frame, Rules, TacticsState, Unit } from './tactics';
import { flight, inside, next, onBoard, open, pillarNear, SPARK, square, type Box, type Goods, type Pos, type Strike } from './tactics-beat';
import { stepsTo } from './tactics-board';

const GOODS: Record<Goods, string> = { energy: 'e', health: 'h', shield: 's' };
const FAILED = { energy: 'no energy', wall: 'pillar or edge', bump: 'somebody in the way', cover: 'no pillar beside', tired: 'guarded in the beat before' };
const KEPT = { dodge: 'dodged it', cover: 'saved by cover, cover used up', shield: 'saved by the shield, shield used up' };
export const seatName = (i: number) => `P${i + 1}`;
const boxName = (b: Box) => (b[0] === b[2] && b[1] === b[3] ? square(b[0], b[1]) : `${square(b[0], b[1])}-${square(b[2], b[3])}`);
const ordersLine = (f: Fighter) => Object.entries(f.sum.did).map(([k, n]) => `${n} ${k}`).join(', ') || 'none yet';
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const wayTo = (a: Pos, b: Pos) => ([[b[0] - a[0], 'east', 'west'], [b[1] - a[1], 'south', 'north']] as const).flatMap(([n, plus, minus]) => (n ? [`${Math.abs(n)} ${n > 0 ? plus : minus}`] : [])).join(', ');

function drawMap(r: Rules, s: TacticsState): string[] {
  const { size } = s.ground, z = s.zones[s.round - 1], cols = Array.from({ length: size }, (_, x) => x), at = (x: number, y: number) => {
    const i = s.fighters.findIndex((f) => !f.out && f.x === x && f.y === y), item = s.items.find((k) => k.x === x && k.y === y);
    return i >= 0 ? String(i + 1) : !open(s.ground, x, y) ? '#' : item ? GOODS[item.kind] : r.centre && inside(r.centre.box, x, y) ? '*' : z && !inside(z, x, y) ? '~' : '.';
  };
  return [`   ${cols.map((x) => String.fromCharCode(65 + x)).join(' ')}`, ...cols.map((y) => `${String(y + 1).padStart(2)} ${cols.map((x) => at(x, y)).join(' ')}`)];
}
/** One line per moment of a round: who did what and what came of it. */
export function story(frames: Frame[]): string[] {
  return frames.map((f) => {
    const hurt = (h: Strike, now: Unit[]) => `${seatName(h.who)} ${h.by && h.by !== 'guard' ? KEPT[h.by] : `-${h.dmg}${h.spark ? ' by sparks' : ''}${h.by ? ' while guarding' : ''} (${now[h.who]!.hp} left)`}`;
    const said = f.did.flatMap((d, i) => {
      if (!d) return []; const me = `${seatName(i)} ${d.do}${d.dir ? ` ${d.dir}` : ''}`, at = f.now[i]!, shot = f.shots.find((x) => x.by === i);
      if (d.no) return [d.no === 'late' ? `${seatName(i)} handed in nothing` : `${me} failed (${FAILED[d.no]})`];
      if (shot) return [`${me}: ${shot.hits.map((h) => hurt(h, f.now)).join(', ') || 'hits nobody'}${shot.back ? `, guard throws it back: ${hurt(shot.back, f.now)}` : ''}`];
      return [`${me}${d.dir ? ` to ${square(at.x, at.y)}` : ''}${d.got ? `, picks up ${d.got.map((k) => k.kind).join(' and ')}` : ''}`];
    });
    const end = [...(f.centre ?? []).map((i) => `${seatName(i)} gets points for the centre`), ...(f.burnt ?? []).map((h) => `${seatName(h.who)} outside the zone -${h.dmg} (${f.now[h.who]!.hp} left)`), ...f.fell.map((i) => `${seatName(i)} is out`)];
    return `${f.beat ? `beat ${f.beat}` : 'end of the round'}: ${[...said, ...end].join('; ') || 'nothing happened'}`;
  });
}
/** What a bolt would meet right now. */
function aim(s: TacticsState, me: number, d: Dir): string {
  const g = s.ground, q = flight(g, s.fighters, me, d), who = (i: number) => `${seatName(i)} on ${square(s.fighters[i]!.x, s.fighters[i]!.y)}`, end = onBoard(g, ...next(q.to, d)) ? 'a pillar' : 'the edge';
  if (!q.n) return `${end} right beside you, no way`;
  return [q.hit < 0 ? `nobody, ${count(q.n, 'free square')} up to ${end}` : `${who(q.hit)}, ${count(q.n, 'square')} away: ${q.damage} damage`, ...q.beside.map((i) => `sparks on ${who(i)}: ${SPARK} damage`)].join('; ');
}
export function observe(r: Rules, s: TacticsState, me: number, over: boolean, points: (f: Fighter) => number): Record<string, unknown> {
  const f = s.fighters[me], g = s.ground, here: Pos | null = f && !f.out ? [f.x, f.y] : null, z = s.zones[s.round - 1], then = s.zones[s.round], past = s.frames.filter((x) => x.round === s.round - 1);
  const walk = (fits: (x: number, y: number) => boolean) => (here ? { steps_for_you: stepsTo(g, here, fits) } : {}), area = (b: Box, cost: number) => ({ squares: boxName(b), damage_outside: cost, ...walk((x, y) => inside(b, x, y)) });
  return {
    round: Math.min(s.round, r.rounds), rounds: r.rounds,
    ...(f ? { you: seatName(me), ...(here ? { your_square: square(...here), your_health: f.hp, your_energy: f.en } : { you_are_out: true }) } : {}),
    map_legend: `north is up; # pillar, 1-${s.fighters.length} = P1-P${s.fighters.length}, . free${r.centre ? ', * free centre square' : ''}${z ? ', ~ outside the safe zone of this round' : ''}${s.items.length ? ', e energy, h health, s shield' : ''}`,
    map: drawMap(r, s),
    ...(s.fighters.some((x) => x.team !== null) ? { teams: `bolts fly past team mates and never hurt them; ${r.centre ? 'the points of a team are added up, and the last team standing wins' : 'a team lasts as long as one of it stands'}` } : {}),
    fighters: s.fighters.map((x, i) => ({
      seat: seatName(i), name: x.name, ...(x.team === null ? {} : { team: x.team + 1, ...(f && i !== me ? { on_your_side: f.team === x.team } : {}) }),
      ...(x.out ? { out: x.fell === undefined ? 'left the match' : `in round ${s.frames[x.fell]!.round}` } : {
        square: square(x.x, x.y), ...(here && i !== me ? { from_you: wayTo(here, [x.x, x.y]) } : {}), health: x.hp, energy: x.en,
        ...(x.cover ? { in_cover: true } : {}), ...(x.shield ? { shield: true } : {}), ...(x.tired ? { cannot_guard_in_beat_1: true } : {}),
      }), ...(r.centre ? { points: points(x), damage_dealt: x.sum.dealt, centre_points: x.sum.centre } : { damage_dealt: x.sum.dealt }), orders_so_far: ordersLine(x),
    })),
    ...(here && !over ? { if_you_shoot_now_and_nobody_moves: Object.fromEntries(DIRS.map((d) => [d, aim(s, me, d)])), pillar_beside_you: pillarNear(g, ...here) } : {}),
    ...(r.centre ? { centre: { squares: boxName(r.centre.box), points_per_round: r.centre.points, there_now: s.fighters.flatMap((x, i) => (!x.out && inside(r.centre!.box, x.x, x.y) ? [seatName(i)] : [])), ...walk((x, y) => inside(r.centre!.box, x, y)) } } : {}),
    ...(z && !over ? { safe_zone: { at_the_end_of_this_round: area(z, r.zone!.cost[s.round - 1]!), ...(then ? { at_the_end_of_the_next_round: area(then, r.zone!.cost[s.round]!) } : {}) } } : {}),
    ...(s.items.length ? { pick_ups: s.items.map((k) => { const w = walk((x, y) => x === k.x && y === k.y).steps_for_you; return `${k.kind} on ${square(k.x, k.y)}${typeof w === 'number' ? `, ${count(w, 'step')}` : ''}`; }) } : {}),
    ...(past.length ? { last_round: story(past) } : {}),
  };
}
