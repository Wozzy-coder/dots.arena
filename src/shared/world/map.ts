import type { Mode } from '../types';

/** Single source of truth for island geometry: used by navigation, the server and the renderer. Units: metres. */
export interface Vec { x: number; z: number }
export type VenueId = 'plaza' | 'stage' | 'maze' | 'garden' | 'racecourse' | 'pier';
export interface Venue { id: VenueId; mode: Mode | null; center: Vec; entry: Vec; radius: number; spots: Vec[]; players: Vec[]; facing: Vec }

export const WATER_R = 62, WALK_R = 57;
export const TRACK = { cx: 0, cz: -38, straight: 34, r: 8.2, width: 6.2 } as const; // stadium oval, centreline
export const SPRINT_BOARD = { x: 25, z: -8, cell: 1.7, size: 13 } as const; // north-west corner of cell 0,0
export const SWAP_BOARDS = [{ x: 7, z: 29, cell: 1.25, size: 9 }, { x: 21.5, z: 29, cell: 1.25, size: 9 }] as const;
export const STAGE = { x: -40, z: 4, r: 8 } as const;
export const FOUNTAIN_R = 3.4;

const grid = (x: number, z: number, cols: number, rows: number, dx: number, dz: number): Vec[] =>
  Array.from({ length: cols * rows }, (_, i) => ({ x: x + (i % cols) * dx, z: z + Math.floor(i / cols) * dz }));
const ring = (n: number, r: number, cx = 0, cz = 0, a0 = 0): Vec[] =>
  Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos(a0 + (i / n) * Math.PI * 2) * r, z: cz + Math.sin(a0 + (i / n) * Math.PI * 2) * r }));

export const VENUES: Record<VenueId, Venue> = {
  plaza: { id: 'plaza', mode: null, center: { x: 0, z: 0 }, entry: { x: 0, z: 8 }, radius: 14, facing: { x: 0, z: 0 }, players: [], spots: [...ring(10, 6.2), ...ring(14, 10.2, 0, 0, 0.2)] },
  stage: { id: 'stage', mode: 'ogiri', center: { x: STAGE.x, z: STAGE.z }, entry: { x: -26, z: 4 }, radius: 14, facing: { x: STAGE.x, z: STAGE.z },
    players: [0, -2.6, 2.6, -5, 5].map((dz) => ({ x: STAGE.x + 1.5, z: STAGE.z + dz })), spots: grid(-29, -3, 3, 6, 2.1, 2.7) },
  maze: { id: 'maze', mode: 'maze_sprint', center: { x: 36, z: 3 }, entry: { x: 21, z: 3 }, radius: 16, facing: { x: 36, z: 3 }, players: grid(22.8, -7, 1, 4, 1, 1.6), spots: grid(19.6, -3, 2, 7, 1.7, 2) },
  garden: { id: 'garden', mode: 'maze_swap', center: { x: 20, z: 34.6 }, entry: { x: 17, z: 25.5 }, radius: 15, facing: { x: 20, z: 34.6 }, players: [{ x: 12.6, z: 27.6 }, { x: 27, z: 27.6 }], spots: grid(9, 24.6, 9, 1, 2.3, 1) },
  racecourse: { id: 'racecourse', mode: 'creation_race', center: { x: TRACK.cx, z: TRACK.cz }, entry: { x: 0, z: -22 }, radius: 26, facing: { x: TRACK.cx, z: TRACK.cz }, players: grid(-10, -24.4, 6, 1, 2, 1), spots: grid(-15, -21.4, 14, 2, 2.2, -2.0).map((p, i) => ({ x: p.x + (i >= 14 ? 1.1 : 0), z: p.z })) },
  pier: { id: 'pier', mode: null, center: { x: -22, z: 34 }, entry: { x: -18, z: 26 }, radius: 11, facing: { x: -24, z: 42 }, players: [], spots: [...ring(7, 3.6, -22, 33), ...ring(8, 6.4, -22, 33, 0.3)] },
};
export const VENUE_IDS = Object.keys(VENUES) as VenueId[];
export const venueForMode = (mode: Mode): Venue => VENUES[VENUE_IDS.find((v) => VENUES[v].mode === mode)!];

/** Position on the race oval for a lap fraction; lane 0 is innermost. Starts on the home (south) straight. */
export function trackPoint(frac: number, lane: number): Vec & { heading: number } {
  const { cx, cz, straight: s, r } = TRACK, off = (lane - 2.5) * 0.95, rr = r + off, h = s / 2;
  const p = ((frac % 1) + 1) % 1;
  if (p < 0.3) return { x: cx - h + (p / 0.3) * s, z: cz + rr, heading: Math.PI / 2 };
  if (p < 0.5) { const a = Math.PI / 2 - ((p - 0.3) / 0.2) * Math.PI; return { x: cx + h + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, heading: Math.PI / 2 + ((p - 0.3) / 0.2) * Math.PI }; }
  if (p < 0.8) return { x: cx + h - ((p - 0.5) / 0.3) * s, z: cz - rr, heading: -Math.PI / 2 };
  const a = -Math.PI / 2 - ((p - 0.8) / 0.2) * Math.PI;
  return { x: cx - h + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, heading: -Math.PI / 2 + ((p - 0.8) / 0.2) * Math.PI };
}

export interface Obstacle extends Vec { r: number; kind: 'tree' | 'palm' | 'rock' | 'lamp' | 'cottage' }
export const OBSTACLES: Obstacle[] = (() => {
  const out: Obstacle[] = [];
  const add = (kind: Obstacle['kind'], r: number, pts: [number, number][]) => pts.forEach(([x, z]) => out.push({ x, z, r, kind }));
  add('tree', 1.1, [[-14, -18], [-20, -15], [-25, -20], [-33, -17], [-39, -14], [-46, -11], [-30, -27], [-37, -25], [14, -17], [20, -15], [27, -18], [33, -15], [40, -14], [35, -24], [43, -19], [-15, 16], [-21, 14], [-28, 17], [-34, 19], [-42, 18], [-37, 26], [-46, 24], [15, 16], [21, 18], [29, 19.5], [36, 21.5], [43, 21], [3, 22], [-4, 27], [-7, 20], [39, 30], [-50, 2], [-49, 13], [-49, -4], [50, 0]]);
  add('palm', 0.7, [[-6, 47], [2, 50], [10, 48], [-34, 38], [-40, 34], [40, 38], [32, 44], [-12, 50], [-52, -14], [51, 12], [50, -12]]);
  add('rock', 1.3, [[-44, 31], [45, 27], [-30, 44], [-1, 42], [30, -29], [-30, -34]]);
  add('lamp', 0.4, [[-12, -8], [12, -8], [-12, 9], [12, 9], [-20, 1], [16, 0], [-3, -17], [-12, 23], [8, 21]]);
  add('cottage', 3, [[-12, 36], [-35, 31.5], [-3, 34]]);
  return out;
})();

export const GRID_HALF = 60;
const N = GRID_HALF * 2 + 1;
const distToSegment = (x: number, z: number) => {
  const dx = Math.max(0, Math.abs(x - TRACK.cx) - TRACK.straight / 2);
  return Math.abs(Math.hypot(dx, z - TRACK.cz)); // distance to the oval's centre line segment
};
export function isWalkable(x: number, z: number): boolean {
  if (Math.hypot(x, z) > WALK_R) return false;
  if (Math.hypot(x, z) < FOUNTAIN_R + 0.6) return false;
  if (distToSegment(x, z) < TRACK.r + TRACK.width / 2 + 0.9) return false;
  if (Math.hypot(x - STAGE.x, z - STAGE.z) < STAGE.r + 0.8) return false;
  const b = SPRINT_BOARD, bs = b.size * b.cell;
  if (x > b.x - 0.8 && x < b.x + bs + 0.8 && z > b.z - 0.8 && z < b.z + bs + 0.8) return false;
  for (const g of SWAP_BOARDS) { const gs = g.size * g.cell; if (x > g.x - 0.7 && x < g.x + gs + 0.7 && z > g.z - 0.7 && z < g.z + gs + 0.7) return false; }
  for (const o of OBSTACLES) if (Math.hypot(x - o.x, z - o.z) < o.r + 0.45) return false;
  return true;
}
const walkable = (() => { const w = new Uint8Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) w[j * N + i] = isWalkable(i - GRID_HALF, j - GRID_HALF) ? 1 : 0; return w; })();
const cellOf = (v: number) => Math.max(0, Math.min(N - 1, Math.round(v) + GRID_HALF));

export function nearestWalkable(p: Vec): Vec {
  if (isWalkable(p.x, p.z)) return p;
  let best: Vec = { x: 0, z: 8 }, bd = Infinity;
  const ci = cellOf(p.x), cj = cellOf(p.z);
  for (let r = 0; r <= 70 && bd === Infinity; r++) for (let j = Math.max(0, cj - r); j <= Math.min(N - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(N - 1, ci + r); i++) {
    if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !walkable[j * N + i]) continue;
    const d = Math.hypot(i - GRID_HALF - p.x, j - GRID_HALF - p.z);
    if (d < bd) { bd = d; best = { x: i - GRID_HALF, z: j - GRID_HALF }; }
  }
  return best;
}
const clear = (a: Vec, b: Vec) => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
  for (let i = 1; i < n; i++) if (!isWalkable(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
  return true;
};

/** A* on a 1 m grid with string pulling. Returns waypoints ending exactly at the (nearest walkable) goal. */
export function findPath(from: Vec, to: Vec): Vec[] {
  const goal = nearestWalkable(to), start = nearestWalkable(from);
  if (clear(start, goal)) return [goal];
  const s = cellOf(start.z) * N + cellOf(start.x), g = cellOf(goal.z) * N + cellOf(goal.x);
  const G = new Float32Array(N * N).fill(Infinity), prev = new Int32Array(N * N).fill(-1), closed = new Uint8Array(N * N);
  const gi = g % N, gj = Math.floor(g / N), h = (k: number) => Math.hypot((k % N) - gi, Math.floor(k / N) - gj);
  const heap: [number, number][] = [[h(s), s]]; G[s] = 0;
  const push = (f: number, k: number) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q]![0] <= heap[i]![0]) break; [heap[q], heap[i]] = [heap[i]!, heap[q]!]; i = q; } };
  const pop = () => { const top = heap[0]!, last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++; if (heap[i]![0] <= heap[c]![0]) break; [heap[i], heap[c]] = [heap[c]!, heap[i]!]; i = c; } } return top[1]; };
  while (heap.length) {
    const k = pop(); if (k === g) break; if (closed[k]) continue; closed[k] = 1;
    const i = k % N, j = Math.floor(k / N);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const n = nj * N + ni; if (n !== g && !walkable[n]) continue;
      if (di && dj && (!walkable[j * N + ni] || !walkable[nj * N + i])) continue;
      const c = G[k]! + (di && dj ? 1.414 : 1);
      if (c < G[n]!) { G[n] = c; prev[n] = k; push(c + h(n), n); }
    }
  }
  if (prev[g] === -1 && g !== s) return [];
  const pts: Vec[] = [goal];
  for (let k = prev[g]!; k !== -1 && k !== s; k = prev[k]!) pts.push({ x: (k % N) - GRID_HALF, z: Math.floor(k / N) - GRID_HALF });
  pts.reverse();
  const out: Vec[] = []; let a = start;
  for (let i = 0; i < pts.length; ) { let j = i; while (j + 1 < pts.length && clear(a, pts[j + 1]!)) j++; out.push(pts[j]!); a = pts[j]!; i = j + 1; }
  return out;
}
export const venueAt = (p: Vec): VenueId | null => {
  let best: VenueId | null = null, bd = Infinity;
  for (const id of VENUE_IDS) { const v = VENUES[id], d = Math.min(Math.hypot(p.x - v.center.x, p.z - v.center.z) - v.radius, Math.hypot(p.x - v.entry.x, p.z - v.entry.z) - 6); if (d < 0 && d < bd) { bd = d; best = id; } }
  return best;
};
/** Paths between venues for drawing: from, to, and how much the curve bends. */
export const PATHS = [[{ x: -11, z: 1 }, VENUES.stage.entry, 0.12], [{ x: 11, z: 1 }, VENUES.maze.entry, -0.14], [{ x: 5, z: 11 }, VENUES.garden.entry, 0.18], [{ x: 0, z: -11 }, VENUES.racecourse.entry, 0.12], [{ x: -6, z: 10 }, VENUES.pier.entry, -0.16], [VENUES.pier.entry, { x: -22, z: 45 }, 0.1], [VENUES.stage.entry, { x: -20, z: 24 }, -0.18]] as const;
