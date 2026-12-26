import { createRng } from '../rng';
import type { Dir, Wall } from '../types';

/** Cell maze. e[i]/s[i] = wall on the east/south side of cell i (outer border is implicit). */
export interface Maze { size: number; e: boolean[]; s: boolean[] }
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

export interface Run { x: number; y: number; steps: number; budget: number; done: boolean; dnf: boolean; path: Cell[]; seen: Record<string, Dir[]>; lastBlocked: boolean }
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
