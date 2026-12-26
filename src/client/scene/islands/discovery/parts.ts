import * as THREE from 'three';
import type { Vec } from '../../../../shared/world/terrain';
import type { Batch } from '../../batch';
import type { Shape } from '../../solid';

/** Colours of Discovery Island: white stone, clear sky, fresh green, copper and a little violet. */
export const D = {
  white: '#f4f7f9', stone: '#dfe8ee', shade: '#c5d3df', sky: '#8fd0f6', blue: '#4b9be8', deep: '#2f64b4', ink: '#22385c', copper: '#d9875a', copperLight: '#f1b68e', violet: '#a18cec', lilac: '#cdc0f9',
  leaf: '#62bd75', leafDark: '#469f62', leafLight: '#8bd486', lawn: '#b3df93', lawnDark: '#a3d486', gravel: '#f3ecdd', sand: '#f8edd2', wet: '#e6d9b8', water: '#7fd2f4', window: '#8ed3f6', gold: '#ffc94f', trunk: '#b98f6d',
} as const;
/** Everything round on this island is measured from the sundial in its middle. */
export const DIAL = { x: 0, z: -2 };

/** What the parts of the island are put into: a few batches for all that stands still. What moves adds itself to `root` and to `moves`. */
export interface Layers {
  root: THREE.Group; /** painted on the ground, one over the other in this order */ ground: Batch; /** buildings and plants */ props: Batch; /** what a slow device can do without */ deco: Batch; glass: Batch; /** lamps and screens: bright, whatever the light does */ glow: Batch;
  shapes: Shape[]; moves: ((t: number) => void)[]; /** moving things a slow device can do without */ extras: THREE.Object3D[];
}

type Outline = readonly (readonly [number, number])[];
const soup = (pos: number[], nrm?: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); else g.computeVertexNormals(); return g; };
/** A turned body: an outline [radius, height], from the bottom up, goes round the axis. Its edges stay crisp unless it is `soft`. */
export function turned(p: Outline, n = 28, soft = false) {
  const pos: number[] = [], nrm: number[] = [], side = p.slice(1).map(([r, y], i) => { const [q, w] = p[i]!, l = Math.hypot(r - q, y - w) || 1; return [(y - w) / l, (q - r) / l] as const; });
  const normal = (i: number, s: number) => { if (!soft) return side[s]!; const a = side[Math.max(0, i - 1)]!, b = side[Math.min(side.length - 1, i)]!, l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1; return [(a[0] + b[0]) / l, (a[1] + b[1]) / l] as const; };
  side.forEach((_, s) => {
    const v = (i: number, k: number) => { const a = (k / n) * Math.PI * 2, [r, y] = p[i]!, [u, w] = normal(i, s); pos.push(Math.cos(a) * r, y, Math.sin(a) * r); nrm.push(Math.cos(a) * u, w, Math.sin(a) * u); };
    for (let k = 0; k < n; k++) { if (p[s]![0]) { v(s, k); v(s + 1, k); v(s, k + 1); } if (p[s + 1]![0]) { v(s, k + 1); v(s + 1, k); v(s + 1, k + 1); } }
  });
  return soup(pos, nrm);
}
/** A body with the same section all along a line on the ground: hedges, kerbs, beds. The section [side, height] goes from left to right over the top. */
export function sweep(pts: readonly Vec[], section: Outline, closed = false) {
  const pos: number[] = [], n = pts.length, across = pts.map((_, i) => { const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!, b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [-(b.z - a.z) / l, (b.x - a.x) / l] as const; });
  const v = (i: number, k: number) => { const [u, y] = section[k]!; pos.push(pts[i]!.x + across[i]![0] * u, y, pts[i]!.z + across[i]![1] * u); };
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < section.length - 1; k++) { const j = (i + 1) % n; v(i, k); v(i, k + 1); v(j, k); v(j, k); v(i, k + 1); v(j, k + 1); }
  if (!closed) for (let k = 1; k < section.length - 1; k++) { v(0, 0); v(0, k + 1); v(0, k); v(n - 1, 0); v(n - 1, k); v(n - 1, k + 1); }
  return soup(pos);
}
/** A flat piece of any convex outline, facing up. */
export function patch(pts: readonly Vec[]) {
  const turn = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]!; return s + p.x * q.z - q.x * p.z; }, 0), l = turn < 0 ? pts : [...pts].reverse(), pos: number[] = [];
  for (let i = 1; i < l.length - 1; i++) for (const p of [l[0]!, l[i]!, l[i + 1]!]) pos.push(p.x, 0, p.z); return soup(pos);
}
/** Flat faces instead of smooth ones, for crystals. */
export const faceted = (g: THREE.BufferGeometry) => { const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); return f; };
export type V3 = readonly [number, number, number];
export const tube = (pts: readonly V3[], r: number, n = 12, m = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, m);
/** A ring that lies flat. */
export const hoop = (r: number, t: number, n = 28, m = 3) => new THREE.TorusGeometry(r, t, m, n).rotateX(Math.PI / 2);
/** Half a ring that stands on its two ends. */
export const arch = (r: number, t: number, n = 16, m = 3) => new THREE.TorusGeometry(r, t, m, n, Math.PI);
/** A narrow band around something round, much lighter than a ring. */
export const belt = (r: number, y: number, h: number, n = 28) => turned([[r, y], [r, y + h]], n);
/** A long leaf that rises and then hangs down, along x, one metre long. */
export function frond(n = 4) {
  const pos: number[] = [], at = (i: number) => { const u = i / n; return { x: u, y: 0.55 * u - 0.95 * u * u, w: 0.17 * Math.sin(Math.PI * (0.14 + 0.86 * u)) }; };
  for (let i = 0; i < n; i++) { const a = at(i), b = at(i + 1), T = [a.x, a.y + 0.05, 0], t = [b.x, b.y + 0.05, 0], R = [a.x, a.y, a.w], r = [b.x, b.y, b.w], E = [a.x, a.y, -a.w], e = [b.x, b.y, -b.w]; for (const q of [T, R, r, T, r, t, T, e, E, T, t, e, E, e, r, E, r, R]) pos.push(...q); }
  return soup(pos);
}

/** A plate with a round top: doors and tall windows. It stands on y = 0 and looks along z. */
export const arched = (w: number, h: number, d: number, n = 8) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: n }).translate(0, 0, -d / 2); };

export const polar = (r: number, a: number, c: Vec = DIAL): Vec => ({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
export const arc = (r: number, a0: number, a1: number, c: Vec = DIAL, step = 1.3): Vec[] => { const n = Math.max(2, Math.ceil((r * Math.abs(a1 - a0)) / step)); return Array.from({ length: n + 1 }, (_, i) => polar(r, a0 + ((a1 - a0) * i) / n, c)); };
export const deg = (x: number) => (x * Math.PI) / 180;
/** Direction to turn something that looks along +z, so that it looks from a to b. */
export const towards = (a: Vec, b: Vec) => Math.atan2(b.x - a.x, b.z - a.z);

const FLAT = { rx: -Math.PI / 2, shade: 0 };
export const disc = (g: Batch, c: Vec, r: number, y: number, color: string, n = 40) => g.add(new THREE.CircleGeometry(r, n), color, c.x, y, c.z, FLAT);
/** A flat ring or a part of one, between two angles. */
export const band = (g: Batch, c: Vec, r0: number, r1: number, y: number, color: string, n = 64, a0 = 0, a1 = Math.PI * 2) => g.add(new THREE.RingGeometry(r0, r1, n, 1, -a1, a1 - a0), color, c.x, y, c.z, FLAT);
/** Colours as they are, whatever the light does: lamps, screens. */
export function lit(b: Batch): THREE.Mesh<THREE.BufferGeometry, THREE.Material> { const m = b.mesh({ cast: false, receive: false }); m.material.dispose(); return new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ vertexColors: true })); }
