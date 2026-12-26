import * as THREE from 'three';
import { COURT } from '../../../../shared/world/land/battle';
import type { IslandDef, PathLine, Vec } from '../../../../shared/world/terrain';
import { ball, box, circle, COAST, curve, cyl, ribbon, shore } from '../../kit';
import { N, type City } from './city';
import { along, area, hoop, lathe, out, panel, rectLine, ringLine, sheet, slab, tube, type Edge, type P3 } from './shapes';
import { sign } from './things';

const PI = Math.PI;
export const paint = (c: City, g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, ry = 0) => c.flat.add(g, color, x, y, z, { shade: 0, ry });
/** A strip of light on the ground and the shine beside it. */
export const strip = (c: City, l: readonly Vec[], w: number, color: string, closed = false, k = 0.24, y = 0.085) => { c.lamp.add(ribbon([...l], w, y, closed), color, 0, 0, 0, { shade: 0 }); if (k) c.haze.line(l, w + 1.8, color, k, y + 0.03, closed); };
export const ringOf = (x: number, z: number, r: number, n = 56): Vec[] => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * 2 * PI) * r, z: z + Math.sin((i / n) * 2 * PI) * r }));
/** Points of a road with their directions, so that a line can be drawn beside it. */
const edges = (p: readonly Vec[]): Edge[] => p.map((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { ...q, nx: (b.z - a.z) / l, nz: -(b.x - a.x) / l }; });
const arrow = sheet(2, 1, (u, v) => [(u - 0.5) * 1.3, 0, 0.45 - Math.abs(u - 0.5) * 1.3 - v * 0.3]), ringPlate = (r0: number, r1: number) => new THREE.RingGeometry(r0, r1, 56).rotateX(-PI / 2);
const MID = { x: 0, z: 8, r: 13 }, outside = (p: Vec) => Math.hypot(p.x - MID.x, p.z - MID.z) > MID.r;
/** The roads, each bent just enough to pass beside what stands in its way. */
export const roads = (def: IslandDef): readonly PathLine[] => def.paths.map(([a, b, k]) => {
  const free = (q: number) => curve(a, b, q, 24).every((p) => !outside(p) || def.obstacles.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + 2.05));
  for (let i = 0; i < 60; i++) { const q = k + (i % 2 ? -0.01 : 0.01) * i; if (free(q)) return [a, b, q]; } return [a, b, k];
});

/** The promenade along the coast, and the roads with a line of light on both sides; small arrows point to where a road leads. */
export function streets(c: City, lines: readonly PathLine[], colors: readonly string[]) {
  const coast = (off: number, n = 120) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * PI, r = shore(COAST, a) - off; return { x: Math.cos(a) * r, z: Math.sin(a) * r }; });
  paint(c, ribbon(coast(6.7), 3, 0.02, true), N.slate); strip(c, coast(5.1), 0.26, N.cyan, true, 0.26); coast(8.1, 72).forEach(({ x, z }, i) => { if (Math.abs(x) < 3 && z > 0) return; c.extra.add(new THREE.CylinderGeometry(0.05, 0.08, 0.7, 5, 1, true), N.deep, x, 0.35, z); c.bulbs.push({ x, y: 0.78, z, r: 0.16, color: '#cfe6ff', turn: i / 24 }); });
  lines.forEach(([a, b, k], i) => {
    const e = edges(curve(a, b, k, 32)), col = colors[i]!, from = e.findIndex(outside), rest = e.slice(from - 1), end = b.z > 48;
    paint(c, ribbon(rest, 3.4, 0.045), N.road); for (const s of [-1.6, 1.6]) { const l = out(rest, s), stop = end ? -1 : l.findIndex((q) => Math.hypot(q.x - b.x, q.z - b.z) < 1.85); strip(c, stop < 0 ? l : l.slice(0, stop + 1), 0.18, col); }
    for (let j = from + 2; j < e.length - 2; j += 3) { const q = e[j]!; c.lamp.add(arrow, col, q.x, 0.085, q.z, { ry: Math.atan2(-q.nz, q.nx), s: 0.8, shade: 0 }); }
    if (!end) { paint(c, circle(1.95, 32).rotateX(-PI / 2), N.road, b.x, 0.047, b.z); strip(c, ringOf(b.x, b.z, 1.75, 32), 0.18, col, true); }
  });
}

/** The crossing in the middle: stripes where the roads come in, rings of light, and three ribbons that swirl up to one bright dot. */
export function crossing(c: City, lines: readonly PathLine[]) {
  const { x, z, r } = MID, s = c.site(x, z); paint(c, ringPlate(r, r + 0.45), N.haze, x, 0.06, z); paint(c, ringPlate(7.2, r), N.square, x, 0.06, z); paint(c, ringPlate(2.2, 7.2), N.deep, x, 0.06, z);
  strip(c, ringOf(x, z, r - 0.25), 0.22, N.white, true, 0.2); strip(c, ringOf(x, z, 7.2), 0.18, N.magenta, true, 0.24); strip(c, ringOf(x, z, 3.6, 44), 0.22, N.cyan, true, 0.3);
  for (const [a, b, k] of lines) { const q = curve(a, b, k, 60).find((v) => Math.hypot(v.x - x, v.z - z) > r - 1.8)!, w = Math.atan2(q.x - x, q.z - z); for (let i = -3; i <= 3; i++) paint(c, new THREE.PlaneGeometry(0.36, 1.8).rotateX(-PI / 2), N.pale, q.x + Math.cos(w) * i * 0.66, 0.075, q.z - Math.sin(w) * i * 0.66, w); }
  s.add(lathe([[2.4, 0], [2.4, 0.35], [2.2, 0.5], [1.5, 0.62], [1.5, 1], [1.3, 1.16], [0.4, 1.3], [0.16, 3], [0.1, 12.4], [0, 12.4]], 32), N.pale, 0, 0, 0, { shade: 0.2 }).lit(along(ringLine(0, 0, 2.41, 40), [0, 0.18], [0, 0.32]), N.cyan, 0, 0, 0, { to: 'lamp' }).lit(along(ringLine(0, 0, 1.51, 32), [0, 0.8], [0, 0.94]), N.magenta, 0, 0, 0, { to: 'lamp' });
  [N.cyan, N.magenta, N.yellow].forEach((col, i) => s.lit(tube(Array.from({ length: 26 }, (_, j): P3 => { const k = j / 25, a = (i / 3) * 2 * PI + k * 6.6, q = 1.15 + 0.95 * Math.sin(k * PI) - 0.75 * k; return [Math.cos(a) * q, 1.1 + k * 11.4, Math.sin(a) * q]; }), 0.16, 48, 4), col));
  s.lit(ball(2), N.white, 0, 13.3, 0, { s: 0.85 }).halo(0, 13.3, 0, 3.4, '#cfe9ff', 0.36).halo(0, 6, 0, 5.4, N.violet, 0.2, 1.5); c.haze.pool(x, z, 11, N.violet, 0.24); c.post(x, z, 2.7, 1.2); c.post(x, z, 2.2, 14.2);
}

/** A small ball court: big colourful shapes on the floor, two hoops, a low fence that is open where the road ends. */
export function court(c: City) {
  const { x0, x1, z0, z1 } = COURT, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, s = c.site(cx, cz), W = 7.4, D = 6.4, half = (k: number, r: number, n = 20) => sheet(n, 1, (u, v) => { const a = PI / 2 - u * PI; return [k * (-W + Math.cos(a) * r * v), 0, -Math.sin(a) * r * v * k]; });
  s.add(slab(W * 2, D * 2, 2.2, 0.1, 4), '#5a48cf', 0, 0, 0, { shade: 0 }); const lay = (g: THREE.BufferGeometry, col: string, y: number) => s.add(g, col, 0, y, 0, { shade: 0 }), e = rectLine(-W, -D, W, D, 2.2, 6);
  lay(area([...e.slice(0, 7), { x: 0, z: D }, { x: 0, z: -D }, ...e.slice(21)]), '#ff6aa9', 0.113); lay(half(1, 4.4), N.yellow, 0.126); lay(half(-1, 4.4), N.cyan, 0.126); lay(circle(2.3, 32).rotateX(-PI / 2), N.pale, 0.139); lay(circle(1.5, 28).rotateX(-PI / 2), '#5a48cf', 0.152);
  s.lit(ribbon(rectLine(-W + 0.7, -D + 0.7, W - 0.7, D - 0.7, 1.6, 5), 0.1, 0.165, true), N.white, 0, 0, 0, { to: 'lamp' }).lit(box(0.1, 0.01, D * 2 - 1.4), N.white, 0, 0.165, 0, { to: 'lamp' });
  for (const k of [-1, 1]) { s.add(cyl(0.3, 0.4, 0.3, 10), N.deep, k * (W - 0.5), 0.2).add(tube([[k * (W - 0.5), 0.2, 0], [k * (W - 0.5), 2.2, 0], [k * (W - 0.8), 3, 0], [k * (W - 1.35), 3.3, 0]], 0.1, 10, 6), N.pale).add(panel(1.9, 1.35, 0.5, 0.1).rotateY((-k * PI) / 2), N.white, k * (W - 1.4), 3.55, 0).lit(hoop(0.32, 0.05, 16, 4).rotateY(PI / 2), k > 0 ? N.magenta : N.violet, k * (W - 1.53), 3.55, 0, { to: 'lamp' }).lit(hoop(0.42, 0.055, 18, 4), N.amber, k * (W - 2.05), 3.05, 0, { rx: PI / 2 }); c.post(cx + k * 6.8, cz, 0.6, 4.2); }
  const f = rectLine(-W - 0.2, -D - 0.2, W + 0.2, D + 0.2, 2.3, 4).slice(0, 15), line = [{ x: W + 0.2, z: 0.6, nx: 1, nz: 0 }, ...f, { x: 1.4, z: -D - 0.2, nx: 0, nz: -1 }]; for (const [a, b] of [[[0.04, 0.8], [0.04, 0.92]], [[0.04, 0.92], [-0.04, 0.92]], [[-0.04, 0.92], [-0.04, 0.8]]] as const) s.lit(along(line, a, b), N.violet, 0, 0, 0, { to: 'lamp' });
  for (let i = 1; i < line.length; i++) { const p = line[i - 1]!, q = line[i]!, n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / 2.2)); for (let j = 0; j < n; j++) s.add(cyl(0.05, 0.07, 0.85, 5), N.pale, p.x + ((q.x - p.x) * j) / n, 0.42, p.z + ((q.z - p.z) * j) / n, { to: 'extra' }); }
  for (const [x, z, col] of [[-1.3, 3.6, N.amber], [2.6, 4.4, N.magenta]] as const) s.add(ball(2), col, x, 0.44, z, { s: 0.28 }); c.haze.pool(cx, cz, 10.5, N.violet, 0.26, 0.2, 9); s.add(cyl(0.1, 0.13, 3.4, 8), N.pale, -W - 0.7, 1.7, -4.6); sign(s.sub(-W - 0.6, 4.4, -4.6, 0.62), 2.6, 1.9, 7, N.violet, N.amber);
}

/** Sky Station: a ring to walk through at the shore, a pier of light, and out over the water a round platform where the sky train stops. */
export const DECK = { z: 65.4, y: 6.4, r: 5.3 };
export function station(c: City) {
  const s = c.site(); paint(c, circle(9.2, 56).rotateX(-PI / 2), N.square, 0, 0.03, 42.6); strip(c, ringOf(0, 42.6, 9.1), 0.2, N.cyan, true);
  s.add(slab(5, 13.4, 1.4, 0.16, 4), N.pale, 0, 0, 57.8, { shade: 0 }).add(slab(3.4, 12.6, 1, 0.02, 3), N.slate, 0, 0.16, 57.8, { shade: 0 }); for (const k of [-1, 1]) { s.lit(ribbon([{ x: k * 2.1, z: 52 }, { x: k * 2.1, z: 63.6 }], 0.14, 0.18), N.cyan, 0, 0, 0, { to: 'lamp' }); for (const z of [60.5, 63.5]) s.add(cyl(0.2, 0.2, 1.4, 7), N.slate, k * 2, -0.6, z); for (let i = 0; i < 6; i++) { s.add(cyl(0.05, 0.07, 0.8, 5), N.deep, k * 2.36, 0.5, 52.6 + i * 2.1, { to: 'extra' }); c.bulbs.push({ x: k * 2.36, y: 1, z: 52.6 + i * 2.1, r: 0.16, color: N.cyan, turn: i / 7 }); } }
  // the ring to walk through
  s.add(hoop(4.1, 0.3, 40, 6), N.pale, 0, 3.05, 51.2, { shade: 0.2 }).lit(hoop(3.76, 0.08, 44, 4), N.cyan, 0, 3.05, 51.2); for (const k of [-1, 1]) s.add(slab(1.5, 1.3, 0.4, 0.5, 2), N.slate, k * 2.95, 0, 51.2); for (let i = 0; i < 26; i++) { const a = (-40 + (i / 25) * 260) * (PI / 180); for (const z of [50.87, 51.53]) c.bulbs.push({ x: Math.cos(a) * 4.1, y: 3.05 + Math.sin(a) * 4.1, z, r: 0.14, color: '#c9fbff', turn: i / 13 }); } s.halo(0, 3, 51.2, 5, N.cyan, 0.1);
  // the platform over the water
  const d = c.site(0, DECK.z, 0, DECK.y), R = DECK.r, open = (u: number) => 0.62 * PI + u * 1.76 * PI; d.add(lathe([[1.3, -1], [2.4, -0.86], [R - 0.8, -0.3], [R, -0.02], [R, 0.24], [0, 0.26]], 40), N.pale, 0, 0, 0, { shade: 0.2 }).add(ringPlate(1.6, R - 0.6), N.slate, 0, 0.27, 0, { shade: 0 }).lit(hoop(R + 0.02, 0.09, 48, 4), N.cyan, 0, 0.1, 0, { rx: PI / 2 });
  d.add(tube(Array.from({ length: 41 }, (_, i): P3 => [Math.cos(open(i / 40)) * (R - 0.2), 1.25, Math.sin(open(i / 40)) * (R - 0.2)]), 0.05, 44, 4), N.white); for (let i = 0; i <= 10; i++) d.add(cyl(0.035, 0.035, 1, 5), N.white, Math.cos(open(i / 10)) * (R - 0.2), 0.75, Math.sin(open(i / 10)) * (R - 0.2), { to: 'extra' }); d.add(sheet(36, 1, (u, v) => [Math.cos(open(u)) * (R - 0.2), 0.3 + v * 0.9, Math.sin(open(u)) * (R - 0.2)]), '#bfeaff', 0, 0, 0, { to: 'glass' });
  // the lift: a tube of glass with rings of light, legs beside it, and the roof on top
  s.add(new THREE.CylinderGeometry(1.15, 1.15, 10, 24, 1, true), '#bdf4ff', 0, 5.1, DECK.z, { to: 'glass' }); for (let i = 0; i < 6; i++) s.lit(along(ringLine(0, DECK.z, 1.17, 24), [0, 0.84 + i * 1.02], [0, 0.96 + i * 1.02]), i % 2 ? N.white : N.cyan); s.halo(0, 3.4, DECK.z, 2.8, N.cyan, 0.24, 1.4); for (const k of [-1, 0, 1]) { const a = PI / 2 + k * 2.1; s.add(tube([[Math.cos(a) * 3.8, -0.8, DECK.z + Math.sin(a) * 3.8], [Math.cos(a) * 2.6, 2.6, DECK.z + Math.sin(a) * 2.6], [Math.cos(a) * 2.9, 5.7, DECK.z + Math.sin(a) * 2.9]], 0.2, 10, 6), N.pale); }
  const lid = (w: number, v: number, y: number): P3 => { const q = 1.2 + v * 3.5; return [Math.cos(w) * q, y + 0.12 * q + 0.09 * Math.sin(w) * q, Math.sin(w) * q]; }; d.add(sheet(36, 2, (u, v) => lid(u * 2 * PI, v, 3.42 + 0.14 * (1 - v))), N.pale, 0, 0, 0, { shade: 0 }).add(sheet(36, 2, (u, v) => lid(-u * 2 * PI, v, 3.3)), N.paleDark, 0, 0, 0, { shade: 0 }).lit(sheet(36, 1, (u, v) => lid(-u * 2 * PI, 1, 3.3 + 0.12 * v)), N.magenta, 0, 0, 0, { to: 'lamp' }).lit(sheet(36, 1, (u, v) => { const [x, y, z] = lid(u * 2 * PI, 0.42 + 0.13 * v, 3.54); return [x, y, z]; }), N.cyan, 0, 0, 0, { to: 'lamp' }).add(lathe([[1.24, 0], [1.2, 0.34], [0.7, 0.5], [0, 0.55]], 20), N.pale, 0, 3.42).lit(ball(1), N.white, 0, 4.2, 0, { s: 0.3, to: 'lamp' }).halo(0, 4.2, 0, 1.5, '#d8fbff', 0.4);
  c.post(0, DECK.z, R + 0.4, DECK.y + 5, DECK.y - 1); c.post(0, DECK.z, 1.6, DECK.y);
}
