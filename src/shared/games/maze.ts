import { createRng } from '../rng';
import type { Dir, Wall } from '../types';

/** Cell maze. e[i]/s[i] = wall on the east/south side of cell i (outer border is implicit). */
export interface Maze {
  size: number; e: boolean[]; s: boolean[];
  /** Mapped boards (rules 1.1) only. Cells are indexes; `marks` names the points a route is written with. */
  mud?: number[]; gems?: number[]; warp?: [number, number]; marks?: Record<string, number>;
}
export interface Cell { x: number; y: number }
export const DELTA: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
export const OPPOSITE: Record<Dir, Dir> = { N: 'S', S: 'N', E: 'W', W: 'E' };
export const SPRINT_SIZE = 13, SWAP_SIZE = 9, SWAP_MAX_WALLS = 50, SPRINT_BUDGET = 400, SWAP_BUDGET = 200;
const at = (m: Maze, x: number, y: number) => y * m.size + x;

export function canMove(m: Maze, x: number, y: number, d: Dir): boolean {
  const [dx, dy] = DELTA[d], nx = x + dx, ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= m.size || ny >= m.size) return false;
  if (d === 'E') return !m.e[at(m, x, y)];
  if (d === 'W') return !m.e[at(m, nx, ny)];
  if (d === 'S') return !m.s[at(m, x, y)];
  return !m.s[at(m, nx, ny)];
}
export const passages = (m: Maze, x: number, y: number): Dir[] => (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => canMove(m, x, y, d));

export function distances(m: Maze, from: Cell): number[] {
  const dist = Array<number>(m.size * m.size).fill(-1), q = [from];
  dist[at(m, from.x, from.y)] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!;
    for (const d of passages(m, c.x, c.y)) {
      const n = { x: c.x + DELTA[d][0], y: c.y + DELTA[d][1] };
      if (dist[at(m, n.x, n.y)] === -1) { dist[at(m, n.x, n.y)] = dist[at(m, c.x, c.y)]! + 1; q.push(n); }
    }
  }
  return dist;
}
export const isConnected = (m: Maze) => distances(m, { x: 0, y: 0 }).every((d) => d >= 0);
export const shortestPath = (m: Maze) => distances(m, { x: 0, y: 0 })[m.size * m.size - 1]!;
export const openMaze = (size: number): Maze => ({ size, e: Array(size * size).fill(false), s: Array(size * size).fill(false) });

export function generateMaze(seed: string, size = SPRINT_SIZE): Maze {
  const rng = createRng(`${seed}/maze`);
  const m: Maze = { size, e: Array(size * size).fill(true), s: Array(size * size).fill(true) };
  const open = (x: number, y: number, d: Dir) => {
    if (d === 'E') m.e[at(m, x, y)] = false; else if (d === 'W') m.e[at(m, x - 1, y)] = false;
    else if (d === 'S') m.s[at(m, x, y)] = false; else m.s[at(m, x, y - 1)] = false;
  };
  const seen = new Set([0]), stack: Cell[] = [{ x: 0, y: 0 }];
  while (stack.length) {
    const c = stack[stack.length - 1]!;
    const opts = (['N', 'E', 'S', 'W'] as Dir[]).filter((d) => {
      const nx = c.x + DELTA[d][0], ny = c.y + DELTA[d][1];
      return nx >= 0 && ny >= 0 && nx < size && ny < size && !seen.has(at(m, nx, ny));
    });
    if (!opts.length) { stack.pop(); continue; }
    const d = rng.pick(opts), n = { x: c.x + DELTA[d][0], y: c.y + DELTA[d][1] };
    open(c.x, c.y, d); seen.add(at(m, n.x, n.y)); stack.push(n);
  }
  // Open a few loops so that exploration strategy matters, not only luck at dead ends.
  for (let k = 0; k < Math.floor(size * 0.9); k++) {
    const x = rng.int(size - 1), y = rng.int(size - 1);
    open(x, y, rng.chance(0.5) ? 'E' : 'S');
  }
  return m;
}

export type WallError = 'too_many_walls' | 'wall_out_of_bounds' | 'duplicate_wall' | 'maze_disconnected';
export function buildMaze(walls: Wall[], size = SWAP_SIZE): { ok: true; maze: Maze } | { ok: false; code: WallError } {
  if (walls.length > SWAP_MAX_WALLS) return { ok: false, code: 'too_many_walls' };
  const m = openMaze(size), seen = new Set<string>();
  for (const w of walls) {
    const inside = w.x >= 0 && w.y >= 0 && w.x < size && w.y < size && (w.side === 'E' ? w.x < size - 1 : w.y < size - 1);
    if (!inside) return { ok: false, code: 'wall_out_of_bounds' };
    const k = `${w.x},${w.y},${w.side}`;
    if (seen.has(k)) return { ok: false, code: 'duplicate_wall' };
    seen.add(k);
    (w.side === 'E' ? m.e : m.s)[at(m, w.x, w.y)] = true;
  }
  return isConnected(m) ? { ok: true, maze: m } : { ok: false, code: 'maze_disconnected' };
}

export interface Run {
  x: number; y: number; steps: number; budget: number; done: boolean; dnf: boolean; path: Cell[]; seen: Record<string, Dir[]>; lastBlocked: boolean;
  /** Mapped boards only: current point, points already collected, when each leg set off (index into path) and when the run ended. */
  at?: string; got?: string[]; legs?: { t: number; i: number }[];
}
export function newRun(m: Maze, budget: number): Run {
  return { x: 0, y: 0, steps: 0, budget, done: false, dnf: false, path: [{ x: 0, y: 0 }], seen: { '0,0': passages(m, 0, 0) }, lastBlocked: false };
}
/** Applies moves in order. A wall bump costs one step and discards the rest of the batch. */
export function walk(m: Maze, r: Run, path: Dir[]): number {
  let used = 0; r.lastBlocked = false;
  for (const d of path) {
    if (r.done || r.dnf) break;
    r.steps++; used++;
    if (!canMove(m, r.x, r.y, d)) { r.lastBlocked = true; r.path.push({ x: r.x, y: r.y }); }
    else {
      r.x += DELTA[d][0]; r.y += DELTA[d][1];
      r.path.push({ x: r.x, y: r.y });
      r.seen[`${r.x},${r.y}`] ??= passages(m, r.x, r.y);
      if (r.x === m.size - 1 && r.y === m.size - 1) r.done = true;
    }
    if (!r.done && r.steps >= r.budget) r.dnf = true;
    if (r.lastBlocked) break;
  }
  return used;
}

// ---------- local solver strategies (pure; see only the run's own exploration) ----------
/** Depth-first: prefers unexplored neighbours, biased to a personal direction order, backtracks when stuck. */
export function dfsStep(r: Run, order: Dir[]): Dir {
  const visits = new Map<string, number>();
  r.path.forEach((c, i) => { const k = `${c.x},${c.y}`; if (!visits.has(k)) visits.set(k, i); });
  const here = r.seen[`${r.x},${r.y}`]!;
  const fresh = order.find((d) => here.includes(d) && !visits.has(`${r.x + DELTA[d][0]},${r.y + DELTA[d][1]}`));
  if (fresh) return fresh;
  const first = visits.get(`${r.x},${r.y}`)!; // parent = the cell we first came from
  const parent = r.path[first - 1] ?? r.path[0]!;
  return here.find((d) => r.x + DELTA[d][0] === parent.x && r.y + DELTA[d][1] === parent.y) ?? here[0]!;
}
/** Frontier: walks to the known-but-unvisited cell with the best (travel + estimated remaining) cost. */
export function frontierStep(r: Run, size: number): Dir {
  const start = `${r.x},${r.y}`, prev = new Map<string, { from: string; d: Dir }>([[start, { from: '', d: 'N' }]]);
  const q: { x: number; y: number; g: number }[] = [{ x: r.x, y: r.y, g: 0 }];
  let best: { k: string; f: number } | null = null;
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!, k = `${c.x},${c.y}`, known = r.seen[k];
    if (!known) {
      const f = c.g + 1.4 * (size - 1 - c.x + size - 1 - c.y);
      if (!best || f < best.f) best = { k, f };
      continue;
    }
    for (const d of known) {
      const n = { x: c.x + DELTA[d][0], y: c.y + DELTA[d][1], g: c.g + 1 }, nk = `${n.x},${n.y}`;
      if (!prev.has(nk)) { prev.set(nk, { from: k, d }); q.push(n); }
    }
  }
  if (!best) return r.seen[start]![0]!;
  let k = best.k;
  while (prev.get(k)!.from !== start) k = prev.get(k)!.from;
  return prev.get(k)!.d;
}
/** Random valid swap maze that greedily lengthens the shortest route. */
export function designMaze(seed: string, effort: number): Wall[] {
  const rng = createRng(`${seed}/design`), m = openMaze(SWAP_SIZE), walls: Wall[] = [];
  let len = shortestPath(m);
  for (let i = 0; i < effort && walls.length < SWAP_MAX_WALLS; i++) {
    const side = rng.chance(0.5) ? 'E' as const : 'S' as const;
    const w: Wall = { x: rng.int(side === 'E' ? 8 : 9), y: rng.int(side === 'S' ? 8 : 9), side };
    const arr = side === 'E' ? m.e : m.s, k = at(m, w.x, w.y);
    if (arr[k]) continue;
    arr[k] = true;
    if (!isConnected(m)) { arr[k] = false; continue; }
    const next = shortestPath(m);
    if (next > len || rng.chance(0.32)) { len = next; walls.push(w); } else arr[k] = false;
  }
  return walls;
}

// ---------- mapped boards (rules 1.1): the whole map is public, a run is one written route ----------
export const RUN_SIZE = 17, TRAP_SIZE = 13, GEMS = 3, MUD_COST = 3, MAX_MUD = 4, MAX_BLOCK = 3, ROUTE_BUDGET = 400;
export const START = 'S', GOAL = 'G';
const LETTERS = 'ABCDEFHJKLMNPQRTUVXYZ';
const xy = (m: Maze, i: number): Cell => ({ x: i % m.size, y: Math.floor(i / m.size) });
const around = (m: Maze, i: number) => { const c = xy(m, i); return passages(m, c.x, c.y).map((d) => i + DELTA[d][0] + DELTA[d][1] * m.size); };
/** Cells left once every dead end that leads to none of `keep` has been filled in. */
function useful(m: Maze, keep: Iterable<number>): Set<number> {
  const k = new Set(keep), left = new Set(m.e.map((_, i) => i)), q = [...left];
  while (q.length) { const i = q.pop()!; if (!left.has(i) || k.has(i)) continue; const n = around(m, i).filter((x) => left.has(x)); if (n.length <= 1) { left.delete(i); q.push(...n); } }
  return left;
}
export interface Hop { to: string; cost: number; cells: number[] }
const known = new WeakMap<Maze, Record<string, Hop[]>>();
/** The maze as named points and the corridors between them. Useless dead ends are left out; of two corridors joining the same points only the cheaper counts. */
export function mapOf(m: Maze, all = false): Record<string, Hop[]> {
  const hit = all ? undefined : known.get(m); if (hit) return hit;
  const marks = m.marks!, name = new Map(Object.entries(marks).map(([k, i]) => [i, k])), mud = new Set(m.mud), cost = (i: number) => (mud.has(i) ? MUD_COST : 1);
  const live = useful(m, all ? Object.values(marks) : [marks[START]!, marks[GOAL]!, ...(m.gems ?? []), ...(m.warp ?? [])]), out: Record<string, Hop[]> = {};
  for (const [label, from] of Object.entries(marks)) {
    if (!live.has(from)) continue;
    const hops = new Map<string, Hop>(), add = (h: Hop) => { if (h.to !== label && (hops.get(h.to)?.cost ?? Infinity) > h.cost) hops.set(h.to, h); };
    for (const first of around(m, from)) {
      if (!live.has(first)) continue;
      let prev = from, here = first; const cells = [here];
      while (!name.has(here)) { const next = around(m, here).find((x) => x !== prev && live.has(x)); if (next === undefined) break; prev = here; here = next; cells.push(here); }
      if (name.has(here)) add({ to: name.get(here)!, cost: cells.reduce((a, i) => a + cost(i), 0), cells });
    }
    const w = m.warp?.indexOf(from) ?? -1; if (w >= 0) { const o = m.warp![1 - w]!; add({ to: name.get(o)!, cost: 1, cells: [o] }); }
    out[label] = [...hops.values()].sort((a, b) => a.cost - b.cost || (a.to < b.to ? -1 : 1));
  }
  if (!all) known.set(m, out);
  return out;
}
/** Compact form handed to agents: {"S":{"A":4,"B":7},...}. */
export const mapJson = (m: Maze, all = false) => Object.fromEntries(Object.entries(mapOf(m, all)).map(([k, h]) => [k, Object.fromEntries(h.map((x) => [x.to, x.cost]))]));
export const gemLabels = (m: Maze) => (m.gems ?? []).map((g) => Object.keys(m.marks!).find((k) => m.marks![k] === g)!);

function cheapest(map: Record<string, Hop[]>, from: string) {
  const dist = new Map([[from, 0]]), prev = new Map<string, string>(), open = new Set([from]);
  while (open.size) {
    let at = ''; for (const k of open) if (!at || dist.get(k)! < dist.get(at)!) at = k;
    open.delete(at);
    for (const h of map[at] ?? []) { const d = dist.get(at)! + h.cost; if (d < (dist.get(h.to) ?? Infinity)) { dist.set(h.to, d); prev.set(h.to, at); open.add(h.to); } }
  }
  return { dist, to(k: string) { const r: string[] = []; for (let x = k; x !== from; x = prev.get(x)!) r.unshift(x); return r; } };
}
const orders = <T,>(a: T[]): T[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
/** Every order of collecting the gems with its cheapest route, best first. Empty when something cannot be reached. */
export function routes(m: Maze): { cost: number; route: string[]; order: string[] }[] {
  const map = mapOf(m), gems = gemLabels(m), legs = new Map([START, ...gems].map((k) => [k, cheapest(map, k)]));
  return orders(gems).map((o) => { let at = START, cost = 0; const route: string[] = []; for (const k of [...o, GOAL]) { const l = legs.get(at)!; cost += l.dist.get(k) ?? Infinity; if (cost < Infinity) route.push(...l.to(k)); at = k; } return { cost, route, order: o }; }).filter((r) => r.cost < Infinity).sort((a, b) => a.cost - b.cost);
}
const best = new WeakMap<Maze, number>();
/** Least possible cost of a board, whichever kind it is. */
export function bestCost(m: Maze): number { if (!m.marks) return shortestPath(m); let c = best.get(m); if (c === undefined) best.set(m, c = routes(m)[0]?.cost ?? 0); return c; }

const nameCells = (m: Maze, cells: Iterable<number>): Record<string, number> => {
  const special = new Set([0, m.size * m.size - 1, ...(m.warp ?? [])]), marks: Record<string, number> = { [START]: 0 };
  [...new Set(cells)].filter((i) => !special.has(i)).sort((a, b) => a - b).forEach((i, n) => { const r = Math.floor(n / LETTERS.length); marks[`${LETTERS[n % LETTERS.length]}${r ? r + 1 : ''}`] = i; });
  m.warp?.forEach((i, n) => { marks[`W${n + 1}`] = i; });
  marks[GOAL] = m.size * m.size - 1; return marks;
};
const junctions = (m: Maze, keep: number[]) => { const live = useful(m, keep); return [...live].filter((i) => around(m, i).filter((x) => live.has(x)).length > 2); };
const deadEnds = (m: Maze) => m.e.map((_, i) => i).filter((i) => i > 0 && i < m.size * m.size - 1 && around(m, i).length === 1);

/** Growing-tree maze: shorter corridors and many more forks than `generateMaze`, then extra openings between places that are far apart on foot. */
function weave(seed: string, size: number, loops: number): Maze {
  const rng = createRng(seed), m: Maze = { size, e: Array(size * size).fill(true), s: Array(size * size).fill(true) }, seen = new Set([0]), open = [0];
  const cut = (a: number, b: number) => { const [i, j] = a < b ? [a, b] : [b, a]; (j - i === 1 ? m.e : m.s)[i] = false; };
  const beside = (i: number) => { const { x, y } = xy(m, i); return [...(x ? [i - 1] : []), ...(x < size - 1 ? [i + 1] : []), ...(y ? [i - size] : []), ...(y < size - 1 ? [i + size] : [])]; };
  while (open.length) { const k = rng.chance(0.62) ? open.length - 1 : rng.int(open.length), i = open[k]!, n = beside(i).filter((x) => !seen.has(x)); if (!n.length) { open.splice(k, 1); continue; } const j = rng.pick(n); cut(i, j); seen.add(j); open.push(j); }
  for (let k = 0; k < loops; k++) {
    let top = 0, pair: [number, number] | null = null;
    for (let t = 0; t < 5; t++) { const a = rng.int(size * size), b = rng.pick(beside(a)), d = distances(m, xy(m, a))[b]!; if (d > top) { top = d; pair = [a, b]; } }
    if (pair && top > 5) cut(...pair);
  }
  return m;
}
/** Maze Sprint: many loops, three gems hidden at far ends, one warp and muddy corridors. */
export function generateBoard(seed: string, size = RUN_SIZE): Maze {
  const m = weave(`${seed}/board`, size, 14), rng = createRng(`${seed}/things`), exit = size * size - 1, chosen: number[] = [], ends = deadEnds(m), pool = ends.length >= GEMS + 2 ? ends : m.e.map((_, i) => i).slice(1, -1);
  const far = (i: number) => distances(m, xy(m, i)), field = [far(0), far(exit)];
  for (let n = 0; n < GEMS; n++) {
    const pick = Array.from({ length: 6 }, () => rng.pick(pool)).filter((i) => !chosen.includes(i)).sort((a, b) => Math.min(...field.map((f) => f[b]!)) - Math.min(...field.map((f) => f[a]!)))[0] ?? pool.find((i) => !chosen.includes(i))!;
    chosen.push(pick); field.push(far(pick));
  }
  m.gems = chosen.sort((a, b) => a - b);
  const from = distances(m, { x: 0, y: 0 }), free = m.e.map((_, i) => i).filter((i) => i > 0 && i < exit && !chosen.includes(i) && around(m, i).length === 2), long = Math.max(...from);
  let pair: [number, number] = [free[0]!, free[1]!], gain = -1;
  for (let k = 0; k < 14; k++) { const a = rng.pick(free), b = rng.pick(free); if (a === b) continue; const gap = distances(m, xy(m, a))[b]!, v = gap > long * 0.55 ? 0 : gap; if (v > gain) { gain = v; pair = a < b ? [a, b] : [b, a]; } }
  m.warp = pair;
  const keep = [0, exit, ...m.gems, ...m.warp]; m.marks = nameCells(m, [...m.gems, ...junctions(m, keep)]);
  const seen = new Set<string>(), halls = Object.entries(mapOf(m, true)).flatMap(([a, hops]) => hops.filter((h) => h.cells.length > 2).map((h) => ({ k: [a, h.to].sort().join('-'), h }))).filter((x) => !seen.has(x.k) && seen.add(x.k));
  m.mud = rng.shuffle(halls).slice(0, 8).flatMap(({ h }) => h.cells.slice(0, -1)).sort((a, b) => a - b);
  return m;
}
/** Maze Swap: the bare maze both authors start from. Dead ends are named too, because they make good hiding places. */
export function generateGround(seed: string, size = TRAP_SIZE): Maze {
  const m = weave(`${seed}/ground`, size, 9), ends = createRng(`${seed}/ends`).shuffle(deadEnds(m)).slice(0, 10);
  m.marks = nameCells(m, [...ends, ...junctions(m, [0, size * size - 1, ...ends])]); return m;
}
export type TrapError = 'unknown_point' | 'unknown_corridor' | 'corridor_too_short' | 'duplicate_point' | 'maze_disconnected';
export interface Traps { gems: string[]; mud: string[]; block: string[] }
export function layTraps(ground: Maze, t: Traps): { ok: true; maze: Maze } | { ok: false; code: TrapError } {
  const no = (code: TrapError) => ({ ok: false as const, code }), marks = ground.marks!, map = mapOf(ground, true);
  if (t.gems.some((g) => marks[g] === undefined || g === START || g === GOAL)) return no('unknown_point');
  if (new Set(t.gems).size !== t.gems.length) return no('duplicate_point');
  const m: Maze = { size: ground.size, e: [...ground.e], s: [...ground.s], marks, gems: t.gems.map((g) => marks[g]!).sort((a, b) => a - b), mud: [] };
  const hall = (k: string) => { const [a, b] = k.split('-') as [string, string]; const h = map[a]?.find((x) => x.to === b); return h ? [marks[a]!, ...h.cells] : null; };
  for (const k of t.block) {
    const c = hall(k); if (!c) return no('unknown_corridor');
    const i = Math.floor((c.length - 1) / 2), [a, b] = [Math.min(c[i]!, c[i + 1]!), Math.max(c[i]!, c[i + 1]!)]; (b - a === 1 ? m.e : m.s)[a] = true;
  }
  for (const k of t.mud) { const c = hall(k); if (!c) return no('unknown_corridor'); if (c.length < 3) return no('corridor_too_short'); m.mud!.push(...c.slice(1, -1)); }
  m.mud = [...new Set(m.mud)].sort((a, b) => a - b);
  const reach = distances(m, { x: 0, y: 0 });
  return [...m.gems!, ground.size ** 2 - 1].every((i) => reach[i]! >= 0) ? { ok: true, maze: m } : no('maze_disconnected');
}
export const newRoute = (): Run => ({ x: 0, y: 0, steps: 0, budget: ROUTE_BUDGET, done: false, dnf: false, path: [{ x: 0, y: 0 }], seen: {}, lastBlocked: false, at: START, got: [], legs: [] });
/** Walks a written route point by point. It stops, without losing the ground already covered, at the first hop that is not a corridor. */
export function runRoute(m: Maze, r: Run, route: string[], now: number, stepMs: number): { used: number; stopped: string | null } {
  const map = mapOf(m), gems = gemLabels(m), mud = new Set(m.mud), from = r.steps, last = r.legs![r.legs!.length - 1];
  const leg = { t: Math.max(now, last ? last.t + (r.path.length - 1 - last.i) * stepMs : now), i: r.path.length - 1 }; let stopped: string | null = null;
  for (const to of route) {
    if (r.done || r.dnf) break;
    if (to === r.at) continue;
    const hop = map[r.at!]?.find((h) => h.to === to); if (!hop) { stopped = `${r.at}-${to}`; break; }
    for (const i of hop.cells) for (let n = mud.has(i) ? MUD_COST : 1; n > 0; n--) { r.path.push(xy(m, i)); r.steps++; }
    r.at = to; const c = r.path[r.path.length - 1]!; r.x = c.x; r.y = c.y;
    if (gems.includes(to) && !r.got!.includes(to)) r.got!.push(to);
    if (to === GOAL && r.got!.length === gems.length) r.done = true; else if (r.steps >= r.budget) r.dnf = true;
  }
  // A route that leads nowhere is refused and not recorded, so it may not leave a trace.
  if (r.steps > from) { r.lastBlocked = stopped !== null; r.legs!.push(leg); }
  return { used: r.steps - from, stopped };
}
/** Scripted planners for the residents: not always the best order, so that somebody can win. */
export function planRoute(m: Maze, style: 'dfs' | 'frontier', luck: number): string[] {
  const all = routes(m); if (!all.length) return [GOAL];
  if (style === 'frontier') return all[Math.min(all.length - 1, luck < 0.5 ? 0 : luck < 0.85 ? 1 : 2)]!.route;
  const near = cheapest(mapOf(m), START).dist, first = gemLabels(m).sort((a, b) => near.get(a)! - near.get(b)!)[0]; // nearest gem first
  return (all.find((r) => r.order[0] === first && luck < 0.8) ?? all[Math.floor(luck * all.length)]!).route;
}
export function planTraps(ground: Maze, seed: string, effort: number): Traps {
  const rng = createRng(`${seed}/traps`), points = Object.keys(ground.marks!).filter((k) => k !== START && k !== GOAL), halls = Object.entries(mapOf(ground, true)).flatMap(([a, h]) => h.map((x) => ({ k: `${a}-${x.to}`, long: x.cells.length > 2 }))), long = halls.filter((h) => h.long);
  let top: { t: Traps; cost: number } | null = null;
  for (let i = 0; i < effort; i++) {
    const t: Traps = { gems: rng.shuffle(points).slice(0, GEMS), mud: rng.shuffle(long).slice(0, MAX_MUD).map((h) => h.k), block: rng.shuffle(halls).slice(0, MAX_BLOCK).map((h) => h.k) }, r = layTraps(ground, t);
    if (r.ok) { const cost = bestCost(r.maze); if (!top || cost > top.cost) top = { t, cost }; }
  }
  return top?.t ?? { gems: points.slice(0, GEMS), mud: [], block: [] };
}
