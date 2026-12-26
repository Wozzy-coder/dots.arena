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

/** Walkability and path finding for one island. Shared by navigation, the server and the renderer. */
export class Terrain {
  private readonly half: number; private readonly n: number; private readonly walk: Uint8Array;
  constructor(readonly def: IslandDef) {
    this.half = Math.ceil(def.walkR) + 3; this.n = this.half * 2 + 1; const { n, half } = this;
    this.walk = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.walk[j * n + i] = this.isWalkable(i - half, j - half) ? 1 : 0;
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
  private clear(a: Vec, b: Vec) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
    for (let i = 1; i < n; i++) if (!this.isWalkable(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }
  /** A* on a 1 m grid with string pulling. Returns waypoints ending exactly at the (nearest walkable) goal. */
  findPath(from: Vec, to: Vec): Vec[] {
    const goal = this.nearestWalkable(to), start = this.nearestWalkable(from), { n: N, half, walk } = this;
    if (this.clear(start, goal)) return [goal];
    const s = this.cell(start.z) * N + this.cell(start.x), g = this.cell(goal.z) * N + this.cell(goal.x);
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
        const n = nj * N + ni; if (n !== g && !walk[n]) continue;
        if (di && dj && (!walk[j * N + ni] || !walk[nj * N + i])) continue;
        const c = G[k]! + (di && dj ? 1.414 : 1);
        if (c < G[n]!) { G[n] = c; prev[n] = k; push(c + h(n), n); }
      }
    }
    if (prev[g] === -1 && g !== s) return [];
    const pts: Vec[] = [goal];
    for (let k = prev[g]!; k !== -1 && k !== s; k = prev[k]!) pts.push({ x: (k % N) - half, z: Math.floor(k / N) - half });
    pts.reverse();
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
