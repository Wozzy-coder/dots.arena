import type { LocalText, Mode } from '../types';

/** Units: metres. One island is a disc around 0,0; every island has its own coordinates. */
export interface Vec { x: number; z: number }
export type IslandId = string;
export type VenueId = string;
/** What stands there. `port` is where travellers arrive, `plaza` where everybody meets. */
export type VenueKind = 'plaza' | 'port' | 'game' | 'market' | 'homes' | 'hall' | 'room';
export interface Track { kind: 'track'; cx: number; cz: number; straight: number; r: number; width: number }
export interface Board { x: number; z: number; cell: number; size: number }
/** Geometry a game is drawn on. Games ask the venue, never an island, so any island can host any game. */
export type Ground =
  | Track
  | { kind: 'boards'; boards: readonly Board[] }
  | { kind: 'stage'; x: number; z: number; r: number };
export interface Venue {
  id: VenueId; island: IslandId; kind: VenueKind;
  /** Games that are played here. */
  modes: readonly Mode[];
  center: Vec; entry: Vec; radius: number; facing: Vec;
  /** Places to stand for visitors, and for those who play. */
  spots: readonly Vec[]; players: readonly Vec[];
  ground?: Ground;
}
export interface Obstacle extends Vec { r: number; kind: string; /** size, turn: for the picture only */ s?: number; a?: number }
/** Areas nobody can walk through. */
export type Solid = { k: 'circle'; x: number; z: number; r: number } | { k: 'rect'; x0: number; z0: number; x1: number; z1: number } | { k: 'oval'; cx: number; cz: number; straight: number; r: number };
export type PathLine = readonly [Vec, Vec, number];
export interface IslandDef {
  id: IslandId; theme: string; name: LocalText; about: LocalText;
  /** Position on the world map, 0..100. */
  map: { x: number; y: number };
  waterR: number; walkR: number;
  venues: readonly Venue[]; port: VenueId; plaza: VenueId;
  obstacles: readonly Obstacle[]; solids: readonly Solid[];
  /** For drawing: from, to, and how much the curve bends. */
  paths: readonly PathLine[];
}

export const grid = (x: number, z: number, cols: number, rows: number, dx: number, dz: number): Vec[] =>
  Array.from({ length: cols * rows }, (_, i) => ({ x: x + (i % cols) * dx, z: z + Math.floor(i / cols) * dz }));
export const ring = (n: number, r: number, cx = 0, cz = 0, a0 = 0): Vec[] =>
  Array.from({ length: n }, (_, i) => ({ x: cx + Math.cos(a0 + (i / n) * Math.PI * 2) * r, z: cz + Math.sin(a0 + (i / n) * Math.PI * 2) * r }));
/** The space a game board needs, with a margin around it. */
export const boardSolid = (b: Board, margin: number): Solid => ({ k: 'rect', x0: b.x - margin, z0: b.z - margin, x1: b.x + b.size * b.cell + margin, z1: b.z + b.size * b.cell + margin });

/** Position on a race oval for a lap fraction; lane 0 is innermost. Starts on the home (south) straight. */
export function trackPoint(t: Track, frac: number, lane: number): Vec & { heading: number } {
  const { cx, cz, straight: s, r } = t, off = (lane - 2.5) * 0.95, rr = r + off, h = s / 2;
  const p = ((frac % 1) + 1) % 1;
  if (p < 0.3) return { x: cx - h + (p / 0.3) * s, z: cz + rr, heading: Math.PI / 2 };
  if (p < 0.5) { const a = Math.PI / 2 - ((p - 0.3) / 0.2) * Math.PI; return { x: cx + h + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, heading: Math.PI / 2 + ((p - 0.3) / 0.2) * Math.PI }; }
  if (p < 0.8) return { x: cx + h - ((p - 0.5) / 0.3) * s, z: cz - rr, heading: -Math.PI / 2 };
  const a = -Math.PI / 2 - ((p - 0.8) / 0.2) * Math.PI;
  return { x: cx - h + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, heading: -Math.PI / 2 + ((p - 0.8) / 0.2) * Math.PI };
}

const STEPS = [-1, 0, 1].flatMap((dj) => [-1, 0, 1].filter((di) => di || dj).map((di) => [di, dj, Math.hypot(di, dj)] as const));

/** Walkability and path finding for one island. Shared by navigation, the server and the renderer. */
export class Terrain {
  private readonly half: number; private readonly n: number; private readonly walk: Uint8Array; private readonly near: Int16Array;
  constructor(readonly def: IslandDef) {
    this.half = Math.ceil(def.walkR) + 3; this.n = this.half * 2 + 1; const { n, half } = this;
    this.near = new Int16Array(n * n).fill(-1); this.walk = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.walk[j * n + i] = this.isWalkable(i - half, j - half) ? 1 : 0;
  }
  isWalkable(x: number, z: number): boolean {
    const { walkR, solids, obstacles } = this.def; if (Math.hypot(x, z) > walkR) return false;
    for (const s of solids) {
      if (s.k === 'circle') { if (Math.hypot(x - s.x, z - s.z) < s.r) return false; }
      else if (s.k === 'rect') { if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return false; }
      else if (Math.hypot(Math.max(0, Math.abs(x - s.cx) - s.straight / 2), z - s.cz) < s.r) return false;
    }
    for (const o of obstacles) if (Math.hypot(x - o.x, z - o.z) < o.r + 0.45) return false;
    return true;
  }
  private cell(v: number) { return Math.max(0, Math.min(this.n - 1, Math.round(v) + this.half)); }
  nearestWalkable(p: Vec): Vec {
    if (this.isWalkable(p.x, p.z)) return p;
    const { n, half, walk } = this, ci = this.cell(p.x), cj = this.cell(p.z); let best: Vec = this.def.venues.find((v) => v.id === this.def.plaza)!.entry, bd = Infinity;
    for (let r = 0; r <= n && bd === Infinity; r++) for (let j = Math.max(0, cj - r); j <= Math.min(n - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(n - 1, ci + r); i++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !walk[j * n + i]) continue;
      const d = Math.hypot(i - half - p.x, j - half - p.z);
      if (d < bd) { bd = d; best = { x: i - half, z: j - half }; }
    }
    return best;
  }
  /** Whether somebody can walk straight from a to b, both walkable. Exact, because a corner cut by a hand's breadth holds a walker for ever; `room` keeps new lines a little away from round things. */
  clear(a: Vec, b: Vec, room = 0.03) {
    const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz; if (!len) return true;
    const passes = (x: number, z: number, r: number) => { const u = ((x - a.x) * dx + (z - a.z) * dz) / len; return u <= 0 || u >= 1 || Math.hypot(a.x + u * dx - x, a.z + u * dz - z) >= Math.min(r + room, Math.hypot(a.x - x, a.z - z), Math.hypot(b.x - x, b.z - z)); };
    const misses = (x0: number, z0: number, x1: number, z1: number) => { let u0 = 0, u1 = 1; for (const [p, d, lo, hi] of [[a.x, dx, x0, x1], [a.z, dz, z0, z1]] as const) { if (!d) { if (p <= lo || p >= hi) return true; continue; } const q = (lo - p) / d, w = (hi - p) / d; u0 = Math.max(u0, Math.min(q, w)); u1 = Math.min(u1, Math.max(q, w)); } return u0 >= u1; };
    for (const s of this.def.solids) {
      if (s.k === 'circle') { if (!passes(s.x, s.z, s.r)) return false; }
      else if (s.k === 'rect') { if (!misses(s.x0, s.z0, s.x1, s.z1)) return false; }
      else { const h = s.straight / 2; if (!passes(s.cx - h, s.cz, s.r) || !passes(s.cx + h, s.cz, s.r) || !misses(s.cx - h, s.cz - s.r, s.cx + h, s.cz + s.r)) return false; }
    }
    return this.def.obstacles.every((o) => passes(o.x, o.z, o.r + 0.45));
  }
  /** The neighbours that can be reached in a straight line from a grid point, one bit for each. Worked out when somebody passes there for the first time. */
  private links(k: number) {
    const known = this.near[k]!; if (known >= 0) return known; const { n, half, walk } = this, i = k % n, j = Math.floor(k / n), a = { x: i - half, z: j - half }; let bits = 0;
    STEPS.forEach(([di, dj], q) => { const ni = i + di, nj = j + dj; if (ni >= 0 && nj >= 0 && ni < n && nj < n && walk[nj * n + ni] && this.clear(a, { x: ni - half, z: nj - half })) bits |= 1 << q; });
    return (this.near[k] = bits);
  }
  /** Grid points around a place from which it can be reached in a straight line. */
  private around(p: Vec): number[] {
    const { n, half, walk } = this, ci = this.cell(p.x), cj = this.cell(p.z);
    for (let r = 1; r < 4; r++) { const out: number[] = []; for (let j = Math.max(0, cj - r); j <= Math.min(n - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(n - 1, ci + r); i++) if (walk[j * n + i] && this.clear(p, { x: i - half, z: j - half }, 0)) out.push(j * n + i); if (out.length) return out; }
    return [];
  }
  /** A* on a 1 m grid with string pulling. Returns waypoints ending exactly at the (nearest walkable) goal. */
  findPath(from: Vec, to: Vec): Vec[] {
    const goal = this.nearestWalkable(to), start = this.nearestWalkable(from), { n: N, half } = this;
    if (this.clear(start, goal)) return [goal];
    const at = (k: number): Vec => ({ x: (k % N) - half, z: Math.floor(k / N) - half }), end = N * N, last = new Set(this.around(goal));
    const G = new Float64Array(end + 1).fill(Infinity), prev = new Int32Array(end + 1).fill(-1), closed = new Uint8Array(end + 1);
    const h = (p: Vec) => Math.hypot(p.x - goal.x, p.z - goal.z), heap: [number, number][] = [];
    const push = (f: number, k: number) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q]![0] <= heap[i]![0]) break; [heap[q], heap[i]] = [heap[i]!, heap[q]!]; i = q; } };
    const pop = () => { const top = heap[0]!, tail = heap.pop()!; if (heap.length) { heap[0] = tail; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++; if (heap[i]![0] <= heap[c]![0]) break; [heap[i], heap[c]] = [heap[c]!, heap[i]!]; i = c; } } return top[1]; };
    const reach = (k: number, cost: number, by: number) => { if (cost < G[k]!) { G[k] = cost; prev[k] = by; push(cost + (k === end ? 0 : h(at(k))), k); } };
    for (const k of this.around(start)) { const p = at(k); reach(k, Math.hypot(p.x - start.x, p.z - start.z), -1); }
    while (heap.length) {
      const k = pop(); if (k === end) break; if (closed[k]) continue; closed[k] = 1; const bits = this.links(k);
      STEPS.forEach(([di, dj, d], q) => { if (bits & (1 << q)) reach(k + dj * N + di, G[k]! + d, k); });
      if (last.has(k)) reach(end, G[k]! + h(at(k)), k);
    }
    if (prev[end] === -1) return [];
    const pts: Vec[] = [goal]; for (let k = prev[end]!; k !== -1; k = prev[k]!) pts.push(at(k)); pts.reverse();
    const out: Vec[] = []; let a = start;
    for (let i = 0; i < pts.length; ) { let j = i; while (j + 1 < pts.length && this.clear(a, pts[j + 1]!)) j++; out.push(pts[j]!); a = pts[j]!; i = j + 1; }
    return out;
  }
  venueAt(p: Vec): VenueId | null {
    let best: VenueId | null = null, bd = Infinity;
    for (const v of this.def.venues) { const d = Math.min(Math.hypot(p.x - v.center.x, p.z - v.center.z) - v.radius, Math.hypot(p.x - v.entry.x, p.z - v.entry.z) - 6); if (d < 0 && d < bd) { bd = d; best = v.id; } }
    return best;
  }
}
