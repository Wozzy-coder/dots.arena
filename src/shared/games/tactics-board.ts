import type { Rng } from '../rng';
import { DIRS } from '../types';
import type { Seat } from './module';
import type { Rules } from './tactics';
import { flight, inside, next, open, same, type Body, type Box, type Ground, type Item, type Pos } from './tactics-beat';

/** A square together with all squares that look the same from another start: turned by quarters, and mirrored as well. */
const turned = (size: number, mirrored: boolean) => ([x, y]: Pos): Pos[] => {
  const m = size - 1, four = (a: number, b: number): Pos[] => [[a, b], [m - b, a], [m - a, m - b], [b, m - a]], all = [...four(x, y), ...(mirrored ? four(y, x) : [])];
  return all.filter((p, i) => all.findIndex((q) => same(p, q)) === i);
};
/** Squares from a square to the nearest one that fits, on foot around the pillars. */
export function stepsTo(g: Ground, from: Pos, fits: (x: number, y: number) => boolean): number | null {
  const seen = new Set([from[1] * g.size + from[0]]); let ring = [from];
  for (let n = 0; ring.length; n++) { if (ring.some((p) => fits(...p))) return n; ring = ring.flatMap((p) => DIRS.map((d) => next(p, d)).filter((q) => { const k = q[1] * g.size + q[0]; if (!open(g, ...q) || seen.has(k)) return false; seen.add(k); return true; })); }
  return null;
}
export interface Layout { walls: string; starts: Pos[]; items: Item[] }
/** A board that looks the same from every start. Nobody can be hit where the game begins, there are no dead ends, and the centre stays open. */
export function layout(rng: Rng, r: Rules): Layout {
  const n = r.size, orbit = turned(n, r.mirrored), cells = Array.from({ length: n * n }, (_, i): Pos => [i % n, Math.floor(i / n)]);
  const build = (start: Pos, items: Item[], picks: Pos[]): Layout => { const w = new Array<string>(n * n).fill('0'); for (const [x, y] of picks.flatMap(orbit)) w[y * n + x] = '1'; return { walls: w.join(''), starts: orbit(start), items }; };
  const fair = ({ walls, starts }: Layout) => {
    const g: Ground = { size: n, walls }, who = starts.map(([x, y]): Body => ({ x, y, hp: 1, en: 1, team: null, out: false, shield: false, cover: false, tired: false })), free = cells.filter((p) => open(g, ...p));
    if (free.some((p) => DIRS.filter((d) => open(g, ...next(p, d))).length < 2) || DIRS.some((d) => { const f = flight(g, who, 0, d); return f.hit >= 0 || f.beside.length > 0; })) return false;
    let seen = 0; stepsTo(g, starts[0]!, () => { seen++; return false; }); return seen === free.length;
  };
  for (let i = 0; i < 400; i++) {
    const start = rng.pick(r.starts), items = (r.items ?? []).flatMap(({ kind, at }) => orbit(rng.pick(at)).map(([x, y]): Item => ({ x, y, kind }))), taken = [...orbit(start), ...items.map((k): Pos => [k.x, k.y])];
    const free = cells.filter((p) => !(r.centre && inside(r.centre.box, ...p)) && !taken.some((q) => same(p, q))), want = rng.pick(r.pillars), picks: Pos[] = [];
    for (let have = 0, k = 0; have < want && k < 20; k++) { const p = rng.pick(free); if (picks.some((q) => orbit(q).some((o) => same(o, p)))) continue; picks.push(p); have += orbit(p).length; }
    const b = build(start, items, picks); if (fair(b)) return b;
  }
  return build(r.starts[0]!, [], []);
}
/** Which start each seat gets: spread evenly, turned and shuffled by the seed, team mates side by side. */
export function placing(rng: Rng, seats: Seat[], starts: Pos[], size: number): Pos[] {
  const mid = (size - 1) / 2, angle = ([x, y]: Pos) => Math.atan2(y - mid, x - mid), ring = [...starts].sort((a, b) => angle(a) - angle(b)), first = rng.int(ring.length), out: Pos[] = [];
  const teams = rng.shuffle([...new Set(seats.map((p) => p.team))]), order = rng.shuffle(seats.map((_, i) => i)).sort((a, b) => teams.indexOf(seats[a]!.team) - teams.indexOf(seats[b]!.team));
  order.forEach((seat, i) => { out[seat] = ring[(Math.round((i * ring.length) / seats.length) + first) % ring.length]!; }); return out;
}
/** Every safe zone lies somewhere inside the one before, with enough open ground to stand on. */
export function zonesOf(rng: Rng, widths: readonly number[], g: Ground): Box[] {
  const pick = (from: Box, w: number): Box => { const x = from[0] + rng.int(from[2] - from[0] + 2 - w), y = from[1] + rng.int(from[3] - from[1] + 2 - w); return [x, y, x + w - 1, y + w - 1]; };
  const room = (b: Box) => { let n = 0; for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) if (open(g, x, y)) n++; return n / (b[2] - b[0] + 1) ** 2; };
  for (let i = 0; ; i++) { let b: Box = [0, 0, g.size - 1, g.size - 1]; const all = widths.map((w) => (b = pick(b, w))); if (i > 200 || all.every((z) => room(z) > 0.7)) return all; }
}
