import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import { ball, box, circle, cone } from '../../kit';
import { arch, bead, facet, K, leafy, lump, plank, relief, sheet, tone, tube, type Put, type Site } from './works';

/** What houses, halls and towers are made of. Every part is put on a Site, whose `+z` points out of the wall it belongs to. */
const ROWS = [1, 0.93, 1.05, 0.96, 1.02, 0.9];

/** A window with warm light behind it. `x`, `y` = its middle. */
export function pane(s: Site, x: number, y: number, w: number, h: number, o: { frame?: string; bars?: [number, number]; shutters?: string; flowers?: Rng; round?: boolean; deep?: boolean } = {}) {
  const f = o.frame ?? K.beam, light = o.deep ? K.paneDeep : K.pane, n = w > 1 ? 7 : 4, z = o.round ? 0.12 : 0.145;
  if (o.round) s.add(relief(arch(w + 0.26, h + 0.16, n), 0.09), f, x, y - h / 2 - 0.03, 0).add(sheet(arch(w, h, n)), light, x, y - h / 2 + 0.03, z, { to: 'glow' }); else s.add(plank(w + 0.24, h + 0.24, 0.12), f, x, y, 0.05).add(new THREE.PlaneGeometry(w, h), light, x, y, z, { to: 'glow' });
  const [bx, by] = o.bars ?? [1, 1], bar = (u: number, v: number, a: number, b: number) => s.add(new THREE.PlaneGeometry(a, b), f, u, v, z + 0.03, { shade: 0, to: 'deco' }); for (let i = 1; i <= bx; i++) bar(x - w / 2 + (i * w) / (bx + 1), y - (o.round ? w * 0.06 : 0), 0.06, h - (o.round ? w * 0.12 : 0)); for (let i = 1; i <= by; i++) bar(x, y - h / 2 + (i * h) / (by + 1), w, 0.06);
  if (o.shutters) for (const k of [-1, 1]) s.add(plank(w * 0.46, h + 0.12, 0.07), o.shutters, x + k * (w * 0.73 + 0.15), y, 0.05);
  if (o.flowers) flowers(s, x, y - h / 2 - 0.2, 0.2, w + 0.24, o.flowers); return s;
}
export function flowers(s: Site, x: number, y: number, z: number, w: number, rng: Rng) {
  s.add(plank(w, 0.2, 0.28), K.woodDark, x, y, z - 0.06); const n = Math.max(3, Math.round(w / 0.27)), c = rng.pick([['#e8573f', '#ffd46b'], ['#fff3dc', '#e8573f'], ['#f08fa0', '#fff3dc'], ['#8a6fd1', '#ffd46b']]);
  s.add(leafy(), K.leaf, x, y + 0.13, z, { s: [w * 0.5, 0.13, 0.18], to: 'deco' }); for (let i = 0; i < n; i++) s.add(bead(), c[i % 2]!, x - w / 2 + ((i + 0.5) * w) / n, y + 0.22 + (i % 2) * 0.05, z + 0.06, { s: [0.13, 0.11, 0.13], shade: 0, to: 'deco' });
}
/** A plank door with a round top, standing on y = 0. */
export function door(s: Site, x: number, w: number, h: number, o: { color?: string; frame?: string } = {}) {
  s.add(relief(arch(w + 0.42, h + 0.22), 0.14), o.frame ?? K.stoneDark, x).add(sheet(arch(w, h)), o.color ?? K.wood, x, 0, 0.17); for (const k of [-0.25, 0.25]) s.add(new THREE.PlaneGeometry(0.05, h * 0.78), K.woodDark, x + k * w, h * 0.4, 0.195, { to: 'deco' }); for (const y of [0.24, 0.62]) s.add(plank(w * 0.86, 0.1, 0.04), K.iron, x, h * y, 0.2);
  s.add(bead(), K.gold, x + w * 0.32, h * 0.43, 0.23, { s: 0.08 }).add(lump(w + 0.7, 0.16, 0.7), K.stoneDark, x, 0.05, 0.42); return s;
}
/** A lantern of six lit panes; its middle is at `y`. */
export function lantern(s: Site, x: number, y: number, z: number, k = 1) {
  s.add(tube(0.15 * k, 0.12 * k, 0.32 * k, 6), K.pane, x, y, z, { to: 'glow' }).add(cone(0.24 * k, 0.2 * k, 6), K.iron, x, y + 0.26 * k, z).add(tube(0.17 * k, 0.13 * k, 0.07 * k, 6), K.iron, x, y - 0.19 * k, z); return s;
}
/** Timber on a wall of `w` × `h` that stands on y = 0: posts at both ends and at `at`, sill and head, braces in the outer fields. */
export function timber(s: Site, w: number, h: number, o: { at?: number[]; brace?: number; rail?: number; color?: string; t?: number; to?: Put['to'] } = {}) {
  const c = o.color ?? K.beam, t = o.t ?? 0.19, z = 0.03, to = o.to; for (const x of [-w / 2 + t / 2, ...(o.at ?? []), w / 2 - t / 2]) s.add(plank(t, h, 0.1), c, x, h / 2, z, { to });
  for (const y of [t / 2, h - t / 2, ...(o.rail ? [o.rail] : [])]) s.add(plank(w, t, 0.11), c, 0, y, z, { to });
  const b = o.brace ?? 0; if (b) for (const k of [-1, 1]) s.add(plank(t * 0.85, Math.hypot(b, h - t * 2), 0.09), c, k * (w / 2 - t - b / 2), h / 2, z, { rz: k * Math.atan2(b, h - t * 2), to: 'deco' }); return s;
}
export interface RoofLook { half: number; rise: number; len: number; y: number; color: string; z?: number; x?: number; rows?: number; cuts?: number; bell?: number; trim?: string; ridge?: string }
/** Height of a roof at `u` (0 ridge, 1 eave): steep at the top, flatter at the eave, as thatch and shingles like it. */
const slope = (o: RoofLook, u: number) => o.rise * (1 - u) * (1 - (o.bell ?? 0.3) * u);
/** A pitched roof whose ridge runs along z, laid in rows of shingles. The boards at its ends hide where the rows are cut. */
export function roof(s: Site, o: RoofLook) {
  const n = o.rows ?? 5, c = o.cuts ?? 1, x0 = o.x ?? 0, z = o.z ?? 0, at = (u: number) => [o.half * u, o.y + slope(o, u)] as const, trim = o.trim ?? K.beam;
  for (let i = 0; i < n; i++) { const [ax, ay] = at(i / n), [bx, by] = at((i + 1) / n), L = Math.hypot(bx - ax, by - ay), t = Math.atan2(ay - by, bx - ax); for (const k of [1, -1]) { const g = new THREE.BoxGeometry(L + 0.16, 0.16, o.len, 1, 1, c), f = [...g.index!.array]; g.setIndex([...(k > 0 ? f.slice(0, 6 * c) : f.slice(6 * c, 12 * c)), ...f.slice(12 * c, 24 * c)]); s.add(g, tone(o.color, ROWS[(i + (k > 0 ? 0 : 2)) % 6]!), x0 + k * ((ax + bx) / 2 + 0.03), (ay + by) / 2 + 0.07, z, { rz: -k * (t - 0.05), shade: 0.1 }); } }
  s.add(new THREE.CylinderGeometry(0.17, 0.17, o.len + 0.16, 6, c), o.ridge ?? tone(o.color, 0.8), x0, o.y + o.rise + 0.1, z, { rx: Math.PI / 2 });
  for (const e of [-1, 1]) for (let i = 0; i < 2; i++) { const [ax, ay] = at(i / 2), [bx, by] = at((i + 1) / 2 + (i ? 0.02 : 0)), L = Math.hypot(bx - ax, by - ay), t = Math.atan2(ay - by, bx - ax); for (const k of [1, -1]) s.add(box(L + 0.1, 0.38, 0.12), trim, x0 + (k * (ax + bx)) / 2, (ay + by) / 2 + 0.01, z + e * (o.len / 2 + 0.02), { rz: -k * t, shade: 0 }); }
  return s;
}
/** A carved board along one side (`k`) of a gable: its lower edge runs in waves, its studs are golden. */
export function carved(s: Site, o: RoofLook, k: 1 | -1, z: number, color: string, deep = 0.52, n = 7) {
  const at = (u: number, off: number): [number, number] => { const e = 0.01, dx = o.half * e, dy = slope(o, u + e) - slope(o, u), L = Math.hypot(dx, dy); return [k * (o.half * u - (dy / L) * off), o.y + slope(o, u) + (dx / L) * off]; };
  s.add(relief([...Array.from({ length: n + 1 }, (_, i) => at(i / n, 0.2)), ...Array.from({ length: n * 2 + 1 }, (_, i) => at(1 - i / (n * 2), -deep * (i % 2 ? 1 : 0.6)))], 0.16), color, 0, 0, z, { shade: 0 }); for (let i = 0; i < n; i++) { const [x, y] = at((i + 0.5) / n, -deep * 0.36); s.add(bead(), K.gold, x, y, z + 0.17, { s: [0.15, 0.15, 0.07], shade: 0, to: 'deco' }); } return s;
}
/** The walls below a pitched roof, at its two ends. */
export function gable(s: Site, o: RoofLook, depth: number, color: string, inset = 0.45) {
  const k = (o.half - inset) / o.half, y = (u: number) => o.y + slope(o, u) - 0.02, pts = [[-k, y(k) - 0.4], [k, y(k) - 0.4], [k, y(k)], [k / 2, y(k / 2)], [0, y(0)], [-k / 2, y(k / 2)], [-k, y(k)]].map(([u, v]) => [u! * o.half, v!] as const); for (const e of [0, 1]) s.add(sheet(pts), color, o.x ?? 0, 0, (o.z ?? 0) + (e ? -1 : 1) * (depth / 2), { ry: e * Math.PI, shade: 0.1 }); return s;
}
export function chimney(s: Site, x: number, z: number, y0: number, y1: number, w = 0.7, smoke = 0) {
  s.add(lump(w, y1 - y0, w), K.stone, x, (y0 + y1) / 2, z).add(box(w + 0.18, 0.18, w + 0.18), K.stoneDark, x, y1 - 0.05, z).add(tube(w * 0.24, w * 0.3, 0.34, 7, true), K.brick, x, y1 + 0.2, z); for (const [dx, dy, dz] of [[-0.12, 0.3, 0.5], [0.16, 0.72, 0.5], [0.5, 0.45, 0.1], [-0.5, 0.6, -0.1]] as const) s.add(box(w * 0.36, 0.16, w * 0.36), K.stoneDark, x + dx * w * (Math.abs(dx) > 0.4 ? 0.72 : 1), y0 + (y1 - y0) * dy, z + dz * w * (dz > 0.4 ? 0.72 : 1), { to: 'deco' });
  if (smoke) { const p = s.out(x, y1 + 0.4, z); s.w.smoke.push({ x: p.x, y: p.y, z: p.z, s: smoke }); } return s;
}
/** Battlements along x. */
export function crenels(s: Site, len: number, y: number, z: number, o: { w?: number; h?: number; d?: number; color?: string } = {}) {
  const w = o.w ?? 0.72, h = o.h ?? 0.72, n = Math.max(2, Math.round((len + 0.5) / (w * 1.75))), c = o.color ?? K.stone; for (let i = 0; i < n; i++) s.add(lump(w, h, o.d ?? 0.42), tone(c, i % 3 === 1 ? 0.95 : 1), -len / 2 + w / 2 + (i * (len - w)) / (n - 1), y + h / 2, z); return s;
}
/** Single stones that stand out of a wall. */
export function ashlars(s: Site, w: number, h: number, n: number, rng: Rng, y0 = 0.3) { for (let i = 0; i < n; i++) s.add(plank(0.5 + rng.next() * 0.5, 0.26 + rng.next() * 0.1, 0.09), rng.pick([K.slab, K.stoneMid, K.stoneMid]), (rng.next() - 0.5) * (w - 0.8), y0 + rng.next() * (h - y0 - 0.4), 0.02, { to: 'deco' }); return s; }

interface TowerLook { r: number; h: number; y?: number; color?: string; roof?: { h: number; color: string; out?: number }; crown?: boolean; sides?: number; slits?: number[]; windows?: [number, number][]; flag?: string; knob?: boolean }
/** A round tower: wider at the foot, a collar under its battlements or its pointed roof. */
export function tower(s: Site, x: number, z: number, o: TowerLook, rng: Rng) {
  const { r, h } = o, y = o.y ?? 0, c = o.color ?? K.stone, n = o.sides ?? 16, t = s.sub(x, y, z), collar = r * 1.16;
  t.add(tube(r * 0.94, r, h, n), c, 0, h / 2, 0, { shade: 0.16 }).add(tube(r * 1.02, r * 1.14, 0.7, n, true), K.stoneDark, 0, 0.35).add(tube(collar, r * 0.94, 0.55, n), K.stoneDark, 0, h - 0.27).add(tube(collar, collar, 0.5, n, true), c, 0, h + 0.22, 0, { shade: 0 });
  if (o.crown !== false) { const m = Math.max(6, Math.round((collar * Math.PI * 2) / 1.35)); for (let i = 0; i < m; i++) { const a = (i / m) * Math.PI * 2; t.add(lump(0.66, 0.66, 0.36), i % 3 ? c : K.stoneLight, Math.sin(a) * (collar - 0.16), h + 0.78, Math.cos(a) * (collar - 0.16), { ry: a }); } t.add(circle(collar - 0.34, n), K.slab, 0, h + 0.485, 0, { rx: -Math.PI / 2, shade: 0 }); }
  for (let i = 0; i < Math.round(r * h * 0.35); i++) { const a = rng.next() * 6.28, v = 1 + rng.next() * (h - 2.2), q = r * (1 - (0.06 * v) / h); t.add(plank(0.42 + rng.next() * 0.35, 0.28, 0.1), rng.pick([K.slab, K.stoneMid, K.stoneMid]), Math.sin(a) * (q - 0.02), v, Math.cos(a) * (q - 0.02), { ry: a, to: 'deco' }); }
  for (const a of o.slits ?? []) t.add(plank(0.16, 0.95, 0.06), K.ink, Math.sin(a) * r * 0.975, h * 0.5, Math.cos(a) * r * 0.975, { ry: a, shade: 0 });
  for (const [a, v] of o.windows ?? []) pane(t.sub(Math.sin(a) * r * 0.95, 0, Math.cos(a) * r * 0.95, a), 0, v, 0.55, 1.05, { round: true, frame: K.stoneDark, bars: [0, 1] });
  if (o.roof) spire(t, collar * (o.roof.out ?? 1.1), o.roof.h, h + (o.crown === false ? 0.42 : 0.5), o.roof.color, o.flag, o.crown === false ? 1 : 0.78); else if (o.flag) mast(t, h + 0.4, 2.7, o.flag);
  return t;
}
/** A pointed roof with a flared edge, a golden knob and, if wanted, a flag. */
export function spire(t: Site, r: number, h: number, y: number, color: string, flag?: string, k = 1) {
  const R = r * k, ring = [[R, -0.12], [R * 0.74, h * 0.18], [R * 0.38, h * 0.53], [0.05, h]].map(([a, b]) => new THREE.Vector2(a, b)); t.add(new THREE.LatheGeometry(ring, 14), color, 0, y, 0, { shade: 0.2 }).add(tube(R, R * 0.7, 0.16, 14), K.woodDark, 0, y - 0.2, 0, { shade: 0 }).add(ball(0), K.gold, 0, y + h + 0.1, 0, { s: 0.22 });
  if (flag) mast(t, y + h, 1.9, flag); else t.add(cone(0.07, 0.8, 5), K.gold, 0, y + h + 0.6); return t;
}
export function mast(t: Site, y: number, h: number, color: string, x = 0, z = 0, w = 1.9) { t.add(tube(0.045, 0.06, h, 5), K.woodDark, x, y + h / 2, z, { whole: true }).add(ball(0), K.gold, x, y + h, z, { s: 0.12 }); const p = t.out(x, y + h - 0.08, z); t.w.cloth.add({ x: p.x, y: p.y, z: p.z, a: -0.5, w, h: w * 0.5, color, trim: color === K.gold ? K.royal : K.gold, hold: 'side', tail: 'swallow' }); return t; }
/** A roof with four slopes and a short ridge along x. */
export function hipped(w: number, d: number, h: number, ridge: number) {
  const a = [-w / 2, 0, d / 2], b = [w / 2, 0, d / 2], c = [w / 2, 0, -d / 2], e = [-w / 2, 0, -d / 2], p = [-ridge / 2, h, 0], q = [ridge / 2, h, 0], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, q, a, q, p, b, c, q, c, e, p, c, p, q, e, a, p, a, e, b, e, c, b].flat(), 3)); return facet(g);
}
