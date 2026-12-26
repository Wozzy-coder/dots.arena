import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import { ball, box, circle, cone, cyl } from '../../kit';
import { SIGNS } from './cloth';
import { carved, chimney, door, flowers, gable, lantern, pane, roof, spire, timber, type RoofLook } from './parts';
import { bead, facet, K, leafy, lump, plank, relief, strip, tone, tube, type Site, type Works } from './works';

const SIDES = [0, Math.PI / 2, Math.PI, -Math.PI / 2] as const;
const lathe = (pts: number[][], n: number) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n);
export interface HouseLook { w: number; d: number; low: number; up: number; rise: number; roof: string; wall: string; shutters: string; /** ridge along the front instead of a gable over the door */ long?: boolean; dormers?: number[]; chimney: [number, number]; smoke?: number }
/** A timber-framed house for a circle of 3.4 m: stone below, a wider floor above, a steep roof. All four sides are worth looking at. */
export function house(w: Works, x: number, z: number, a: number, o: HouseLook, rng: Rng) {
  const s = w.site(x, z, a), jut = 0.28, W = o.w + jut * 2, D = o.d + jut * 2, y0 = o.low + o.up;
  s.add(lump(o.w + 0.16, 0.4, o.d + 0.16), K.stoneDark, 0, 0.18).add(lump(o.w, o.low, o.d), K.stone, 0, o.low / 2, 0, { shade: 0.18 }).add(box(W, o.up, D), o.wall, 0, o.low + o.up / 2, 0, { shade: 0.1 }).add(box(W + 0.12, 0.2, D + 0.12), K.beam, 0, o.low + 0.02);
  SIDES.forEach((ry, i) => {
    const side = i % 2 === 1, low = s.sub((Math.sin(ry) * o.w) / 2, 0, (Math.cos(ry) * o.d) / 2, ry), up = s.sub((Math.sin(ry) * W) / 2, o.low + 0.1, (Math.cos(ry) * D) / 2, ry), wide = side ? D : W;
    if (i === 0) { door(low, -0.95, 1.05, 1.95, { color: o.shutters }); pane(low, 1, 1.35, 0.95, 0.95, { shutters: o.shutters, flowers: rng }); lantern(low, -0.07, 1.75, 0.28, 0.9); } else pane(low, side ? 0.5 : 0.8, 1.35, 0.85, 0.85);
    timber(up, wide, o.up - 0.1, { at: side ? [0] : [-0.24, 0.24].map((k) => k * wide * 0.18), brace: 0.62, to: i === 2 ? 'deco' : 'solid' }); for (const k of [-1, 1]) pane(up, k * wide * 0.257, (o.up - 0.1) * 0.52, 0.72, 0.92, { flowers: !side && rng.chance(0.75) ? rng : undefined });
  });
  const r = o.long ? s.sub(0, 0, 0, Math.PI / 2) : s, [span, deep] = o.long ? [D, W] : [W, D], look: RoofLook = { half: span / 2 + 0.55, rise: o.rise, len: deep + 0.9, y: y0 - 0.26, color: o.roof }; gable(r, look, deep, o.wall, 0.55); roof(r, look);
  for (const ry of [0, Math.PI]) { const f = r.sub(0, y0, (Math.cos(ry) * deep) / 2, ry); f.add(plank(span * 0.52, 0.17, 0.1), K.beam, 0, o.rise * 0.36, 0.03).add(plank(0.17, o.rise * 0.42, 0.1), K.beam, 0, o.rise * 0.56, 0.03); for (const k of [-1, 1]) f.add(plank(0.15, o.rise * 0.36, 0.09), K.beam, k * span * 0.2, o.rise * 0.18, 0.03, { rz: k * 0.4, to: 'deco' }); pane(f, 0, o.rise * 0.18, 0.55, 0.62, { round: true, bars: [1, 0] }); }
  for (const u of o.dormers ?? []) dormer(s, u, y0 + o.rise * 0.2, D * 0.27, o.roof, o.wall);
  chimney(s, o.chimney[0], o.chimney[1], y0, y0 + o.rise + 0.5, 0.66, o.smoke ?? 0);
  w.soft.skirt(x, z, o.w + 0.2, o.d + 0.2, a, 1.5); w.post(x, z, 3.5, y0 + o.rise + 1); return s;
}
/** A little window house on a roof that slopes towards +z. */
function dormer(s: Site, x: number, y: number, z: number, color: string, wall: string) {
  const f = s.sub(x, y, z), look: RoofLook = { half: 0.88, rise: 0.82, len: 2.3, y: 1, color, rows: 2, bell: 0.1, z: 0.05 }; f.add(lump(1.15, 1.15, 1.9), wall, 0, 0.5); pane(f.sub(0, 0, 0.95), 0, 0.58, 0.62, 0.66); gable(f, look, 1.88, wall, 0.3); roof(f, look);
}
/** Ivy that climbs a wall from (`x`, 0) upwards. */
function ivy(s: Site, x: number, w: number, h: number, rng: Rng, n = 22) { for (let i = 0; i < n; i++) { const v = i / n, r = 0.26 + rng.next() * 0.2; s.add(leafy(), rng.pick(['#5d8c3c', '#4f7f38', '#6b9a41', '#557f36']), x + (rng.next() - 0.5) * w * (1.2 - v * 0.8), 0.2 + v * h, 0.03, { s: [r, r * 0.85, 0.15], rz: rng.next() * 3, shade: 0.3, to: 'deco' }); } }

/** The inn by the fire (TAVERN, front towards +x): crooked, with a round corner tower, a bay window and a moon on its sign. */
export function tavern(w: Works, rng: Rng) {
  // Nothing here is quite upright: the upper floors lean, the ridge hangs through.
  const s = w.site(-43, 3.5, Math.PI / 2, 0, (p) => { const up = Math.max(0, p.y - 2.4), k = Math.min(1, up / 6); p.x += up * 0.035 - Math.sin(p.x * 0.5) * k * 0.12; p.y -= k * 0.5 * Math.max(0, 1 - ((p.x + 1.5) / 5) ** 2); p.z += up * 0.045 * Math.sin(p.x * 0.35 + 1); });
  const cx = -1.4, W = 8.2, D = 5.4, z0 = -0.5, low = 2.6, up = 2.3, f = z0 + D / 2;
  s.add(lump(12.4, 0.14, 7.6), K.stoneDark, -0.1, 0.04, 0.15).add(lump(12.2, 0.12, 1.5), K.woodLight, -0.1, 0.1, 3.1, { shade: 0 }); for (let i = 0; i < 9; i++) s.add(new THREE.PlaneGeometry(0.05, 1.5), K.woodDark, -5.4 + i * 1.32, 0.17, 3.1, { rx: -Math.PI / 2, shade: 0, to: 'deco' });
  s.add(lump(W, low, D), K.stone, cx, low / 2, z0, { shade: 0.18 }).add(new THREE.BoxGeometry(W + 0.6, up, D + 0.7, 3, 1, 1), K.plasterWarm, cx, low + up / 2, z0).add(new THREE.BoxGeometry(W + 0.75, 0.22, D + 0.85, 3, 1, 1), K.beam, cx, low + 0.02, z0);
  const look: RoofLook = { half: D / 2 + 1, rise: 4.1, len: W + 1.6, y: low + up - 0.3, color: K.brick, cuts: 5, z: cx, bell: 0.36 }, r = s.sub(0, 0, z0, Math.PI / 2); gable(r, look, W + 0.6, K.plasterWarm, 0.68); roof(r, look);
  // the ground floor of the front: a wide lit window, the door under its own small roof
  const g = s.sub(0, 0, f); pane(g, -2.9, 1.45, 2.9, 1.5, { bars: [5, 2], deep: true }); g.add(box(3.4, 0.2, 0.7), K.woodDark, -2.9, 0.58, 0.2).add(box(3.5, 0.16, 0.8), tone(K.brick, 0.95), -2.9, 2.42, 0.25, { rx: 0.35 }); flowers(g, -2.9, 0.72, 0.34, 3.1, rng); pane(g, -5.1, 1.45, 0.8, 1.1, { round: true });
  door(g, 0.55, 1.35, 2.15, { color: '#7d3a2a', frame: K.woodLight }); g.add(box(2.3, 0.14, 1.25), tone(K.brick, 0.95), 0.55, 2.72, 0.55, { rx: 0.42 }); for (const x of [-0.35, 1.45]) g.add(tube(0.07, 0.09, 2.5, 6), K.beam, x, 1.25, 1.02); lantern(g, -0.55, 1.95, 0.3, 1.1); lantern(g, 1.6, 1.95, 0.3, 1.1);
  const u = s.sub(cx, low + 0.1, f + 0.35); timber(u, W + 0.6, up - 0.1, { at: [1.2, 2.6], brace: 0.7 }); pane(u, 1.9, 1.15, 0.95, 1.05, { flowers: rng }); pane(u, 3.35, 1.15, 0.7, 0.95);
  for (const [ry, len, x, z] of [[Math.PI, W + 0.6, cx, z0 - D / 2 - 0.35], [-Math.PI / 2, D + 0.7, cx - W / 2 - 0.3, z0], [Math.PI / 2, D + 0.7, cx + W / 2 + 0.3, z0]] as const) {
    const b = s.sub(x, low + 0.1, z, ry), wall = s.sub(x + Math.sin(ry) * -0.3, 0, z + Math.cos(ry) * -0.35, ry); timber(b, len, up - 0.1, { at: [-len * 0.17, len * 0.17], brace: 0.8 }); for (const k of [-1, 1]) pane(b, k * len * 0.28, 1.15, 0.8, 0.95); pane(wall, len * 0.15, 1.4, 0.9, 0.95);
    if (ry === Math.PI) { ivy(wall, -2.6, 1.8, 4.4, rng); dormer(b, 1.6, up + 0.8, -1.7, K.brick, K.plasterWarm); dormer(b, -1.9, up + 0.8, -1.7, K.brick, K.plasterWarm); } else { b.add(plank(3.1, 0.18, 0.1), K.beam, 0, up + 1.35, 0.03).add(plank(0.18, 1.5, 0.1), K.beam, 0, up + 2.1, 0.03); pane(b, 0, up + 0.62, 0.8, 0.85, { round: true }); }
  }
  // cross gable over the bay window
  const c = s.sub(-3, 0, 0), cz = f + 0.85, cl: RoofLook = { half: 2.65, rise: 3.7, len: 4.9, y: low + up - 0.35, color: K.brick, z: cz - 1.95, cuts: 2, bell: 0.36 }; c.add(box(4, up, 2.4), K.plasterWarm, 0, low + up / 2, cz - 1.2).add(box(4.15, 0.24, 2.5), K.beam, 0, low + 0.02, cz - 1.2); gable(c, { ...cl, z: cz - 1.9 }, 3.8, K.plasterWarm, 0.65); roof(c, cl); for (const x of [-1.8, 1.8]) c.add(tube(0.1, 0.1, 0.95, 6), K.beam, x, low - 0.25, cz - 0.35, { rx: 0.75 });
  const cf = c.sub(0, low + 0.1, cz); timber(cf, 4, up - 0.1, { at: [-0.98, 0.98], rail: 0.5 }); pane(cf, 0, 1.32, 1.6, 1.25, { bars: [3, 1], flowers: rng }); for (const k of [-1, 1]) pane(cf, k * 1.45, 1.32, 0.55, 1.05); cf.add(plank(2.7, 0.18, 0.1), K.beam, 0, up + 1.18, 0.03).add(plank(0.18, 1.5, 0.1), K.beam, 0, up + 1.9, 0.03); pane(cf, 0, up + 0.55, 0.75, 0.75, { round: true, bars: [1, 0] });
  // corner tower with a pointed, slightly bent hat
  const t = s.sub(4.35, 0, 0.55); t.add(tube(1.6, 1.78, 2.7, 14), K.stone, 0, 1.35, 0, { shade: 0.18 }).add(cyl(1.88, 1.88, 0.24, 14), K.beam, 0, 2.7).add(tube(1.84, 1.84, 2.6, 14), K.plasterWarm, 0, 4.1); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; t.add(plank(0.16, 2.6, 0.1), K.beam, Math.sin(a) * 1.8, 4.1, Math.cos(a) * 1.8, { ry: a }); if (i % 2 === 0) pane(t.sub(Math.sin(a + 0.314) * 1.76, 0, Math.cos(a + 0.314) * 1.76, a + 0.314), 0, 4.2, 0.62, 1); } t.add(tube(1.96, 1.96, 0.2, 14), K.beam, 0, 5.4);
  pane(t.sub(0, 0, 1.63), 0, 1.5, 0.8, 1.1, { round: true }); spire(t, 2.55, 4.9, 5.6, tone(K.brick, 0.92)); ivy(t.sub(1.25, 0, 1.05, 0.87), 0, 1.5, 2.6, rng, 15);
  chimney(s, -5.95, -0.9, 0, 10.6, 1.15, 1.5);
  // barrels, a bench and the sign on its post
  for (const [x, z, k] of [[-5.6, 3.2, 1], [-4.85, 3.45, 0.85]] as const) barrel(s, x, z, k); s.add(box(1.7, 0.1, 0.45), K.woodLight, 3, 0.52, 3.2); for (const x of [2.4, 3.6]) s.add(lump(0.12, 0.45, 0.4), K.woodDark, x, 0.3, 3.2);
  s.add(tube(0.1, 0.14, 4.3, 7), K.beam, 5.75, 2.15, 3.2).add(box(1.9, 0.12, 0.12), K.beam, 5.1, 4.1, 3.2).add(box(0.08, 0.9, 0.08), K.beam, 5.45, 3.8, 3.2, { rz: -0.8 }); const hang = s.out(4.75, 4.05, 3.2), turn = s.heading, put = (g: THREE.BufferGeometry, color: string, dy: number) => w.cloth.swing(g.rotateY(turn).translate(hang.x, hang.y + dy, hang.z), color, hang, turn, 0.05);
  put(cyl(0.78, 0.78, 0.12, 18).rotateX(Math.PI / 2), K.gold, -1.05); put(cyl(0.68, 0.68, 0.16, 18).rotateX(Math.PI / 2), '#27335c', -1.05); for (const e of [0, 1]) put(relief(SIGNS.moon![0]!.map(([x, y]) => [x * 0.5, y * 0.5] as const), 0.03).translate(0, 0, 0.08).rotateY(e * Math.PI), '#ffe6a3', -1.05); for (const x of [-0.35, 0.35]) put(tube(0.025, 0.025, 0.5, 4).translate(x, 0, 0), K.iron, -0.22);
  w.soft.skirt(-43, 3.5, 12.6, 7.6, Math.PI / 2, 1.6, 0.4); w.block(-46.8, -39.6, -2.4, 9.8, 9.6); w.post(-42.4, -0.8, 2.4, 11);
}
export function barrel(s: Site, x: number, z: number, k = 1) { s.add(lathe([[0.33, 0], [0.45, 0.5], [0.34, 1], [0, 0.97]], 9), K.wood, x, 0, z, { s: k, shade: 0.2 }); for (const y of [0.22, 0.78]) s.add(tube(0.42 * k, 0.42 * k, 0.08 * k, 9), K.iron, x, y * k, z, { shade: 0 }); return s; }
export function crate(s: Site, x: number, z: number, k = 0.7, ry = 0, y = 0) { s.add(lump(k, k, k), K.woodLight, x, y + k / 2, z, { ry, shade: 0.2 }); for (const e of [-0.47, 0.47]) s.add(box(k * 1.05, k * 0.14, k * 1.05), K.wood, x, y + k / 2 + e * k, z, { ry, shade: 0, to: 'deco' }); return s; }

/** The guilds' long hall (GUILDHALL): one great roof, a carved gable over the door, a row of small banners, a notice board. */
export function guildhall(w: Works, rng: Rng) {
  const s = w.site(-28.5, -29.9), W = 11.4, D = 6, low = 0.7, up = 3.3, y0 = low + up, carve = '#a3542f';
  s.add(lump(W + 0.5, low, D + 0.5), K.stoneDark, 0, low / 2).add(lump(W, up, D), K.plaster, 0, low + up / 2, 0, { shade: 0.14 }).add(box(W + 0.14, 0.24, D + 0.14), K.beam, 0, low + 0.08).add(box(W + 0.2, 0.26, D + 0.2), K.beam, 0, y0 - 0.1);
  const look: RoofLook = { half: D / 2 + 1.05, rise: 5.1, len: W + 1.6, y: y0 - 0.5, color: K.green, bell: 0.36, rows: 6, trim: '#8c4a2a' }, r = s.sub(0, 0, 0, Math.PI / 2); gable(r, look, W, K.plaster, 1.05); roof(r, look);
  SIDES.forEach((ry, i) => { const side = i % 2 === 1, f = s.sub((Math.sin(ry) * W) / 2, low, (Math.cos(ry) * D) / 2, ry), len = side ? D : W, posts = side ? [-1, 1] : [-4.2, -2.9, 2.9, 4.2]; timber(f, len, up, { at: posts, brace: side ? 0.8 : 0 }); for (const x of side ? [0] : i ? [-3.5, -1.2, 1.2, 3.5] : [-4.95, -3.55, 3.55, 4.95]) pane(f, x, 1.75, 0.82, 1.55, { round: true, bars: [1, 2] }); if (side) { pane(f, 0, up + 1.35, 1.1, 1.3, { round: true, bars: [1, 1] }); f.add(plank(2.3, 0.2, 0.1), K.beam, 0, up + 2.5, 0.03).add(plank(0.2, 1.7, 0.1), K.beam, 0, up + 3.3, 0.03); for (const k of [-1, 1]) f.add(plank(0.18, 2.5, 0.1), K.beam, k * 1.55, up + 1.15, 0.03, { rz: k * 0.52, to: 'deco' }); } });
  // the gable: carved boards with golden studs, and two horns that cross at the top
  const px = 2.75, z1 = 3.9, gl: RoofLook = { half: px + 0.95, rise: 5.9, len: 5.4, y: y0 - 0.5, color: K.green, z: z1 - 2.1, bell: 0.34, rows: 6, trim: '#8c4a2a' }; s.add(lump(px * 2, y0, 3), K.plaster, 0, y0 / 2, z1 - 1.5, { shade: 0.14 }).add(lump(px * 2 + 0.3, low, 3.2), K.stoneDark, 0, low / 2, z1 - 1.5); gable(s, { ...gl, z: z1 - 2 }, 4, K.plaster, 0.95); roof(s, gl);
  const f = s.sub(0, 0, z1), top = gl.y + gl.rise; for (const k of [1, -1] as const) { carved(f, gl, k, 0.66, carve); f.add(relief(strip([[-0.28, -0.42, 0.17], [0.12, 0.35, 0.18], [0.5, 0.95, 0.17], [0.78, 1.5, 0.14], [0.72, 2, 0.11], [0.38, 2.15, 0.07]]).map(([x, y]) => [k * x, y] as const), 0.14), carve, 0, top, 0.7 + (k > 0 ? 0 : 0.03), { shade: 0 }).add(ball(0), K.gold, k * 0.34, top + 2.14, 0.77, { s: 0.15 }); } f.add(cyl(0.3, 0.3, 0.12, 10), K.gold, 0, top - 0.02, 0.88, { rx: Math.PI / 2, shade: 0 });
  timber(f.sub(0, low, 0), px * 2, up, { at: [-1.62, 1.62], t: 0.26 }); f.add(plank(px * 2 + 0.2, 0.3, 0.16), '#8c4a2a', 0, y0 + 0.1, 0.04); door(f.sub(0, 0.3, 0.02), 0, 2.3, 3, { color: '#8a4526', frame: carve }); f.add(plank(0.07, 2.7, 0.05), K.woodDark, 0, 1.6, 0.21); for (const k of [-1, 1]) { lantern(f, k * 1.62, 2.7, 0.32, 1.25); f.add(plank(1.95, 0.16, 0.1), K.beam, k * 1.15, y0 + 1.5, 0.03, { rz: -k * 0.95 }); }
  f.add(tube(1.05, 1.05, 0.12, 18, true), carve, 0, y0 + 1.75, 0.06, { rx: Math.PI / 2, shade: 0 }).add(circle(0.86, 18), K.pane, 0, y0 + 1.75, 0.13, { to: 'glow' }).add(tube(0.2, 0.2, 0.1, 10, true), K.gold, 0, y0 + 1.75, 0.16, { rx: Math.PI / 2, shade: 0 }); for (let i = 0; i < 4; i++) f.add(plank(0.08, 1.8, 0.06), '#8c4a2a', 0, y0 + 1.75, 0.15, { rz: (i * Math.PI) / 4 });
  for (let i = 0; i < 3; i++) s.add(lump(3.4 - i * 0.35, 0.16, 0.5), i % 2 ? K.stoneLight : K.stone, 0, 0.08 + i * 0.12, z1 + 0.85 - i * 0.3);
  // eight guilds, eight colours, eight signs, in front of the eaves
  const line = [['#c8452f', 'star', '#ffe9b0'], ['#2e62bd', 'wave', '#f6efe0'], ['#e8ab33', 'peak', '#6b3d22'], ['#4d8a4a', 'leaf', '#f6efe0'], ['#7a4a9c', 'moon', '#ffe6a3'], ['#f0e3c4', 'drop', '#2e62bd'], ['#2f8f8a', 'gem', '#ffe9b0'], ['#8c3a2c', 'key', '#ffd877']] as const, eave = D / 2 + 1.32;
  line.forEach(([color, sign, signColor], i) => { const q = s.out(i < 4 ? -6.2 + i * 0.76 : 3.92 + (i - 4) * 0.76, 3.5, eave); w.cloth.add({ x: q.x, y: q.y, z: q.z, a: 0, w: 0.64, h: 1.35, color, trim: tone(color, 0.8), sign, signColor, hold: 'top', tail: i % 2 ? 'swallow' : 'point' }); }); for (const k of [-1, 1]) { s.add(box(3.1, 0.08, 0.08), K.woodDark, k * 5.06, 3.54, eave); for (const x of [3.7, 6.42]) s.add(box(0.07, 0.07, 0.5), K.woodDark, k * x, 3.56, eave - 0.2); }
  // bell on the ridge
  const b = s.sub(-3.4, y0 + 4.1, 0); b.add(box(1.3, 1, 1.3), K.plaster, 0, 0.5); for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) b.add(box(0.16, 1.2, 0.16), K.beam, x, 1.55, z); b.add(cone(0.36, 0.6, 8), K.gold, 0, 1.6).add(facet(cyl(0, 1.25, 1.7, 4)), K.green, 0, 2.95, 0, { ry: Math.PI / 4 }).add(ball(0), K.gold, 0, 3.9, 0, { s: 0.18 }); chimney(s, 3.6, -1.6, y0 + 1.4, y0 + 5.6, 0.85, 1); ivy(s.sub(W / 2, 0, 0, Math.PI / 2), 1.9, 1.7, 3.6, rng);
  // notice board beside the way in
  const n = s.sub(-6.3, 0, 5.6, 0.62); for (const x of [-0.95, 0.95]) n.add(tube(0.08, 0.1, 2.3, 6), K.beam, x, 1.15); n.add(box(2, 1.15, 0.1), K.wood, 0, 1.45).add(box(2.4, 0.1, 0.55), carve, 0, 2.3, 0.05, { rx: 0.25 }); for (const [x, y, c, q] of [[-0.6, 1.65, '#fff7e2', 0.06], [-0.05, 1.5, '#ffe4a8', -0.05], [0.55, 1.66, '#fff7e2', 0.03], [-0.5, 1.18, '#f6d3c0', -0.08], [0.45, 1.16, '#dfeaf0', 0.07]] as const) n.add(plank(0.4, 0.46, 0.02), c, x, y, 0.07, { rz: q, shade: 0 }).add(bead(), K.brick, x, y + 0.19, 0.1, { s: 0.04 }); { const p = s.out(-6.3, 0, 5.6); w.soft.spot(p.x, p.z, 1.6, { alpha: 0.3 }); }
  w.soft.skirt(-28.5, -29.9, W + 0.5, D + 0.5, 0, 1.6, 0.4).skirt(-28.5, -27.4, px * 2 + 0.3, 3.2, 0, 1.1, 0.3); w.block(-34.8, -22.2, -34, -25.9, 9.4);
}

/** A tower mill beside the fields; the sails are a mesh of their own. Returns the axle. */
export function mill(w: Works, x: number, z: number, a: number) {
  const s = w.site(x, z, a), y = 9.2; s.add(tube(3, 3.35, 2.7, 16), K.stone, 0, 1.35, 0, { shade: 0.18 }).add(cyl(3.95, 3.95, 0.16, 16), K.woodLight, 0, 2.9, 0, { shade: 0 }).add(tube(2, 2.85, 6, 16), K.plaster, 0, 5.8, 0, { shade: 0.1 });
  for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; s.add(box(0.1, 0.85, 0.1), K.beam, Math.sin(t) * 3.8, 3.4, Math.cos(t) * 3.8, { ry: t }); if (i % 2) s.add(box(0.13, 1.7, 0.13), K.beam, Math.sin(t) * 3.45, 2.2, Math.cos(t) * 3.45, { ry: t, rx: 0.55 }); } s.add(new THREE.TorusGeometry(3.8, 0.06, 4, 16), K.beam, 0, 3.85, 0, { rx: Math.PI / 2 });
  door(s.sub(0, 0, 3.12), 0, 1.35, 2.15, { color: K.wood }); for (const [t, v, r] of [[0.75, 1.5, 3.12], [-0.8, 1.5, 3.12], [0.35, 4.9, 2.6], [-0.4, 7, 2.3], [2.3, 5, 2.6], [-2.2, 6, 2.45]] as const) pane(s.sub(Math.sin(t) * r, 0, Math.cos(t) * r, t), 0, v, 0.62, 0.95, { round: true });
  s.add(cyl(2.2, 2.05, 0.4, 16), K.beam, 0, 8.85).add(lathe([[2.35, 0], [2.05, 0.9], [1.3, 1.9], [0.5, 2.45], [0, 2.6]], 14), K.brick, 0, 9, 0, { shade: 0.2, s: [1, 1, 1.12] }).add(ball(0), K.gold, 0, 11.75, 0, { s: 0.24 }).add(cyl(0.22, 0.22, 1.6, 8), K.woodDark, 0, y + 0.35, 2.35, { rx: Math.PI / 2 });
  for (const [u, v, k] of [[2.2, 3.2, 0.5], [2.75, 2.7, 0.42], [-2.4, 2.9, 0.5]] as const) s.add(ball(1), '#e9dbbd', u, k * 0.7, v, { s: [k * 0.8, k, k * 0.7] }).add(cone(0.12, 0.2, 5), K.rope, u, k * 1.72, v);
  w.soft.spot(x, z, 5.4, { alpha: 0.5, core: 0.7 }); w.post(x, z, 4.1, 4); w.post(x, z, 3, 12); return s.out(0, y + 0.35, 3.2);
}
/** The four sails around their hub, drawn in the plane they turn in. */
export function sails(s: Site) {
  s.add(cyl(0.34, 0.34, 0.5, 8), K.gold, 0, 0, 0.1, { rx: Math.PI / 2 }); for (let i = 0; i < 4; i++) { const on = (g: THREE.BufferGeometry, c: string, x: number, y: number, z: number) => s.add(g.translate(x, y, z), c, 0, 0, 0, { rz: (i * Math.PI) / 2, shade: 0 }); on(box(0.17, 6, 0.14), K.beam, 0, 3, 0); on(box(1.25, 4.5, 0.035), i % 2 ? K.cream : '#e9d6ae', 0.72, 3.55, 0.03); for (let j = 0; j < 6; j++) on(box(1.35, 0.07, 0.09), K.beam, 0.68, 1.3 + j * 0.9, 0.03); on(box(0.07, 4.6, 0.09), K.beam, 1.36, 3.55, 0.03); on(box(1.25, 0.55, 0.08), K.brick, 0.72, 5.5, 0.03); } return s;
}

/** The well in the middle of the square (WELL_R). */
export function well(w: Works, x: number, z: number, rng: Rng) {
  const s = w.site(x, z); s.add(tube(2.45, 2.55, 0.16, 20, true), K.stoneDark, 0, 0.08, 0, { shade: 0 }).add(lathe([[1.95, 0.1], [1.85, 1.05], [1.35, 1.05], [1.35, 0.55]], 18), K.stone, 0, 0, 0, { shade: 0.2 }).add(circle(1.4, 18), '#4b87ad', 0, 0.62, 0, { rx: -Math.PI / 2 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; s.add(box(0.84, 0.2, 0.62), i % 2 ? K.stoneLight : K.slab, Math.sin(a) * 1.62, 1.1, Math.cos(a) * 1.62, { ry: a, shade: 0.05 }).add(plank(0.55, 0.3, 0.08), rng.pick([K.stoneDark, K.stoneLight, K.slab]), Math.sin(a + 0.26) * 1.9, 0.35 + (i % 3) * 0.2, Math.cos(a + 0.26) * 1.9, { ry: a + 0.26, to: 'deco' }); }
  for (const k of [-1, 1]) s.add(box(0.2, 2.6, 0.2), K.beam, k * 1.62, 2.2).add(box(0.12, 0.8, 0.12), K.beam, k * 1.4, 3.1, 0, { rz: k * 0.7 }); s.add(cyl(0.11, 0.11, 3.5, 7), K.woodLight, 0, 2.55, 0, { rz: Math.PI / 2 }).add(cyl(0.24, 0.24, 0.7, 8), K.rope, 0.2, 2.55, 0, { rz: Math.PI / 2 }).add(tube(0.02, 0.02, 0.85, 4), K.rope, 0.2, 2.1).add(cyl(0.27, 0.21, 0.42, 9), K.wood, 0.2, 1.62).add(box(0.09, 0.5, 0.09), K.iron, 1.86, 2.4);
  const look: RoofLook = { half: 1.75, rise: 1.45, len: 3.9, y: 3.3, color: K.brick, rows: 3, bell: 0.2 }; roof(s.sub(0, 0, 0, Math.PI / 2), look); for (const k of [-1, 1]) s.add(ball(0), K.gold, k * 1.98, 4.95, 0, { s: 0.15 });
  w.soft.spot(x, z, 3.6, { alpha: 0.42, core: 0.68, n: 18 }); w.post(x, z, 2.1, 1.2); w.shapes.push({ k: 'ball', x, y: 4, z, r: 1.9 });
}
/** A lantern on a wooden post that leans over the way. */
export function lamp(w: Works, x: number, z: number, a: number) {
  const s = w.site(x, z, a); s.add(tube(0.09, 0.14, 3.1, 7), K.beam, 0, 1.55).add(tube(0.24, 0.28, 0.24, 7, true), K.stoneDark, 0, 0.1).add(box(0.09, 0.09, 0.95), K.beam, 0, 2.98, 0.34).add(box(0.07, 0.07, 0.6), K.beam, 0, 2.72, 0.2, { rx: -0.8 }).add(tube(0.02, 0.02, 0.2, 4), K.iron, 0, 2.84, 0.7); lantern(s, 0, 2.45, 0.7, 1.35); const p = s.out(0, 0, 0.7); w.soft.spot(p.x, p.z, 2.5, { color: '#ffc968', alpha: 0.3 }).spot(x, z, 0.7, { alpha: 0.35 });
}
