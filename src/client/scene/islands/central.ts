import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { SPRINT_BOARD, STAGE, STALLS, SWAP_BOARDS, TRACK } from '../../../shared/world/land/central';
import { band, DARK, glowing, INK, lathe, leaf, LEAF, Movers, Parts, plate, rod, rounded, soft, star, tone, WOOD } from '../furniture';
import { ball, Batch, box, C, circle, clouds, cone, cyl, DAY, disc, land, meadow, paintMesh, plinth, raceTrack, roads, scenery } from '../kit';
import type { BuildIsland } from '../view';

// ---------- market ----------
type Goods = (p: Parts) => void;
const both = [-1, 1] as const, TOP = 0.95;
/** A board on two sticks above the roof says without letters what is sold. */
const sign = (p: Parts, rim: string, fill: Goods) => { for (const k of both) p.add(rod([k * 0.2, 2.6, 0.75], [k * 0.2, 3, 0.75], 0.03, 0.03, 5), WOOD); p.add(cyl(0.47, 0.47, 0.1, 20), rim, 0, 3.2, 0.75, { rx: Math.PI / 2 }).add(cyl(0.38, 0.38, 0.13, 20), C.white, 0, 3.2, 0.75, { rx: Math.PI / 2 }); fill(p); };
const hat = (p: Parts, x: number, y: number, z: number, c: string, trim: string, rx = 0) => p.add(lathe([[0.31, 0], [0.31, 0.02], [0.15, 0.05], [0.13, 0.17], [0.07, 0.21], [0, 0.21]], 12), c, x, y, z, { rx }).add(cyl(0.147, 0.155, 0.05, 12), trim, x, y + 0.075 * Math.cos(rx), z + 0.075 * Math.sin(rx), { rx });
const flower = (p: Parts, x: number, y: number, z: number, c: string, s = 0.07) => p.add(ball(0), c, x, y, z, { s });
const potted = (p: Parts, x: number, y: number, z: number, c: string, k = 1) => p.add(cyl(0.15 * k, 0.11 * k, 0.24 * k, 9), c, x, y + 0.12 * k, z);
const leafy = (p: Parts, x: number, y: number, z: number, k: number, n = 7) => { for (let i = 0; i < n; i++) p.add(leaf(0.52 * k, 0.17 * k, 0.35, 0.3), i % 2 ? LEAF : '#7fcf8a', x, y, z, { ry: i * 2.4, rz: 1.15 - (i % 3) * 0.32 }); };
/** Four stalls: hats, scarves and what flies in the wind, plants, lamps and things for the home. */
const STALL_LOOKS: { main: string; soft: string; goods: Goods; sign: Goods }[] = [
  { main: C.coral, soft: '#ffe0d6', sign: (p) => p.add(cyl(0.3, 0.3, 0.05, 14), '#ecc97e', 0, 3.1, 0.82, { s: [1, 1, 0.5] }).add(ball(1), '#ecc97e', 0, 3.17, 0.8, { s: [0.17, 0.19, 0.09] }).add(box(0.35, 0.06, 0.1), C.coral, 0, 3.15, 0.82), goods: (p) => {
    for (const [u, h] of [[-1.05, 0.16], [-0.52, 0.3], [0, 0.16], [0.52, 0.3], [1.05, 0.16]] as const) p.add(cyl(0.035, 0.09, h, 7), WOOD, u, TOP + h / 2, 0.6);
    hat(p, -1.05, TOP + 0.15, 0.6, '#ecc97e', C.coral); p.add(cone(0.17, 0.46, 10), '#5b54a8', -0.52, TOP + 0.54, 0.6, { rz: 0.06 }).add(cyl(0.32, 0.32, 0.03, 12), '#5b54a8', -0.52, TOP + 0.31, 0.6).add(cyl(0.165, 0.18, 0.06, 10), C.gold, -0.52, TOP + 0.36, 0.6);
    p.add(new THREE.TorusGeometry(0.18, 0.04, 4, 10), LEAF, 0, TOP + 0.2, 0.6, { rx: Math.PI / 2 }); for (let i = 0; i < 7; i++) flower(p, Math.sin(i * 0.9) * 0.18, TOP + 0.23, 0.6 + Math.cos(i * 0.9) * 0.18, i % 2 ? '#ff9fc0' : C.white);
    p.add(cone(0.16, 0.42, 10), '#ff8fb0', 0.52, TOP + 0.5, 0.6).add(ball(0), '#ffe14d', 0.52, TOP + 0.72, 0.6, { s: 0.07 }).add(cyl(0.165, 0.17, 0.05, 10), '#ffe14d', 0.52, TOP + 0.31, 0.6).add(cyl(0.16, 0.16, 0.14, 10), '#2e3a59', 1.05, TOP + 0.21, 0.6).add(box(0.46, 0.03, 0.46), '#2e3a59', 1.05, TOP + 0.29, 0.6, { ry: 0.5 }).add(box(0.03, 0.16, 0.03), C.gold, 1.22, TOP + 0.23, 0.72);
    for (const [u, y, c, t] of [[-0.95, 2, '#ecc97e', C.turq], [-0.32, 1.78, C.white, C.coral], [0.32, 2, '#7fb7e6', C.white], [0.95, 1.78, C.gold, '#8d4fc9']] as const) hat(p, u, y, -0.78, c, t, 1.45);
  } },
  { main: C.turq, soft: '#d6f3f0', sign: (p) => p.add(new THREE.TorusGeometry(0.17, 0.065, 5, 14), C.coral, 0, 3.27, 0.83, { s: [1, 0.72, 0.6] }).add(box(0.13, 0.3, 0.06), C.coral, 0.1, 3.05, 0.83, { rz: 0.14 }).add(box(0.13, 0.07, 0.065), C.white, 0.12, 2.96, 0.83, { rz: 0.14 }), goods: (p) => {
    p.add(rod([-1.22, 2.02, 0.05], [1.22, 2.02, 0.05], 0.03, 0.03, 6), WOOD); for (const [i, [c, t]] of ([['#e8604c', '#fff1d8'], [C.gold, C.white], ['#8d4fc9', C.gold], ['#7fc98a', C.white], ['#3f6fd1', '#fff1d8'], ['#ff9fc0', C.white]] as const).entries()) { const u = -1 + i * 0.4, h = 0.82 + (i % 2) * 0.12; p.add(box(0.25, h, 0.06), c, u, 2.04 - h / 2, 0.05).add(box(0.255, 0.07, 0.065), t, u, 2.16 - h, 0.05).add(box(0.255, 0.07, 0.065), t, u, 2.32 - h, 0.05); }
    for (const [u, cs] of [[-0.95, ['#e8604c', '#fff1d8', '#3f6fd1']], [-0.45, [C.gold, '#ff9fc0']], [0.05, ['#7fc98a', C.white, '#8d4fc9']]] as const) cs.forEach((c, i) => p.add(box(0.4, 0.08, 0.32), c, u, TOP + 0.04 + i * 0.083, 0.62, { ry: i * 0.12 - 0.1 }));
    p.add(cyl(0.2, 0.17, 0.36, 10), '#c98a4b', 0.95, TOP + 0.18, 0.62); for (const [i, c] of [C.turq, C.coral, C.gold].entries()) p.add(rod([0.95, TOP + 0.2, 0.62], [0.82 + i * 0.13, TOP + 0.78, 0.56 + i * 0.05], 0.07, 0.03, 6), c).add(rod([0.82 + i * 0.13, TOP + 0.78, 0.56 + i * 0.05], [0.8 + i * 0.15, TOP + 0.9, 0.55 + i * 0.05], 0.015, 0.015, 4), INK);
    for (const [i, c] of [C.coral, C.gold, '#7fd3ff', '#ff9fc0'].entries()) { const u = 1.28 + ((i % 2) - 0.5) * 0.44, y = 3.05 + i * 0.27, v = -0.55 + (i > 1 ? 0.3 : 0); p.add(rod([1.28, 1.6, -0.5], [u, y - 0.25, v], 0.008, 0.008, 3), C.white, 0, 0, 0, { shade: 0 }).move(c, (t, o) => { o.position.set(u + Math.sin(t * 0.9 + i) * 0.05, y + Math.sin(t * 1.3 + i * 2) * 0.03, v + Math.cos(t * 0.7 + i) * 0.04); o.scale.set(0.23, 0.28, 0.23); }); }
  } },
  { main: C.mintDark, soft: '#e3f5dc', sign: (p) => { for (const k of both) p.add(leaf(0.4, 0.26, 0.1, 0.25), LEAF, 0, 3, 0.84, { rz: Math.PI / 2 - k * 0.62, ry: k > 0 ? 0.3 : -0.3 }); p.add(box(0.03, 0.26, 0.03), LEAF, 0, 3.05, 0.84); }, goods: (p) => {
    for (const [u, k, c] of [[-1.02, 1.2, C.coral], [-0.12, 1, C.gold], [0.98, 1.15, C.white]] as const) { potted(p, u, TOP, 0.6, c, k); leafy(p, u, TOP + 0.24 * k, 0.6, k); }
    for (const [u, c] of [[-0.56, C.white], [0.42, C.coral]] as const) { potted(p, u, TOP, 0.62, c, 0.85); p.add(new THREE.CapsuleGeometry(0.1, 0.24, 2, 7), '#5fae72', u, TOP + 0.42, 0.62).add(new THREE.CapsuleGeometry(0.05, 0.1, 2, 6), '#5fae72', u + 0.14, TOP + 0.42, 0.62); flower(p, u, TOP + 0.67, 0.62, '#ff9fc0', 0.07); }
    p.add(box(2.4, 0.06, 0.34), WOOD, 0, 1.55, -0.64); for (let i = 0; i < 6; i++) { const u = -1 + i * 0.4; potted(p, u, 1.58, -0.64, i % 2 ? C.coral : C.cream, 0.75); p.add(ball(1), i % 2 ? '#7fcf8a' : LEAF, u, 1.86, -0.64, { s: 0.15 }); for (let k = 0; k < 3; k++) flower(p, u + (k - 1) * 0.1, 1.95 - (k % 2) * 0.05, -0.54, ['#ff9fc0', C.gold, C.white][(i + k) % 3]!, 0.05); }
    for (const u of [-0.72, 0.72]) { p.add(rod([u, 2.4, 0.95], [u, 2.02, 0.95], 0.012, 0.012, 4), INK).add(new THREE.SphereGeometry(0.2, 10, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), WOOD, u, 2.02, 0.95); leafy(p, u, 2, 0.95, 0.75, 6); }
  } },
  { main: C.gold, soft: '#fff0c8', sign: (p) => p.shine(ball(1), '#ffd76a', 0, 3.25, 0.82, { s: [0.17, 0.18, 0.08] }).add(box(0.13, 0.11, 0.08), INK, 0, 3.04, 0.83), goods: (p) => {
    for (const [u, y, c] of [[-0.95, 1.98, '#ffb48a'], [-0.32, 1.86, '#ffe39a'], [0.32, 1.98, '#a9e6d2'], [0.95, 1.86, '#ffc0d4']] as const) p.add(rod([u, 2.5, 0.35], [u, y + 0.17, 0.35], 0.01, 0.01, 4), INK).shine(ball(2), c, u, y, 0.35, { s: [0.2, 0.18, 0.2], shade: 0.18 }).add(cyl(0.07, 0.07, 0.04, 8), INK, u, y + 0.18, 0.35).add(cyl(0.06, 0.06, 0.04, 8), INK, u, y - 0.18, 0.35);
    for (const [u, c] of [[-1, C.coral], [-0.42, C.turq]] as const) p.add(cyl(0.03, 0.12, 0.3, 9), C.white, u, TOP + 0.15, 0.62).add(lathe([[0.23, 0], [0.2, 0.1], [0.1, 0.17], [0, 0.18]], 12), c, u, TOP + 0.27, 0.62).shine(cyl(0.18, 0.18, 0.02, 10), '#fff0b8', u, TOP + 0.27, 0.62);
    p.add(cyl(0.05, 0.13, 0.14, 9), WOOD, 0.2, TOP + 0.07, 0.62).add(ball(2), '#58b7e0', 0.2, TOP + 0.34, 0.62, { s: 0.2 }).add(ball(1), '#7fc98a', 0.26, TOP + 0.4, 0.73, { s: [0.1, 0.08, 0.08] }).add(ball(1), '#7fc98a', 0.1, TOP + 0.29, 0.75, { s: [0.08, 0.06, 0.06] }).add(cyl(0.24, 0.24, 0.1, 16), INK, 0.85, TOP + 0.26, 0.6, { rx: Math.PI / 2 - 0.12 }).add(cyl(0.2, 0.2, 0.12, 16), C.cream, 0.85, TOP + 0.26, 0.6, { rx: Math.PI / 2 - 0.12 }).add(box(0.03, 0.15, 0.02), INK, 0.85, TOP + 0.33, 0.67).add(box(0.1, 0.03, 0.02), INK, 0.89, TOP + 0.26, 0.67);
    for (const [i, c] of ['#ffb3c1', '#58cdc8', '#3a4a86', C.coral].entries()) p.add(cyl(0.11, 0.11, 1.35, 9), c, -0.95 + i * 0.27, 1.15, -0.62, { rx: -0.14 }).add(cyl(0.05, 0.05, 1.36, 7), C.cream, -0.95 + i * 0.27, 1.15, -0.62, { rx: -0.14 });
    p.add(rod([0.85, 0.15, -0.5], [0.85, 1.65, -0.5], 0.025, 0.025, 6), INK).shine(lathe([[0.3, 0], [0.17, 0.36], [0, 0.36]], 12), '#ffe9a8', 0.85, 1.5, -0.5, { shade: 0.12 });
  } },
];
const ARCH = (w: number, h: number) => { const s = new THREE.Shape(), r = w / 2; s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r); s.absarc(0, h - r, r, 0, Math.PI); return s; };
/** Built as seen from in front: `u` to the right, the counter in front, a striped roof with a scalloped edge above. */
function stall(p: Parts, i: number) {
  const [x, z, a] = STALLS[i]!, look = STALL_LOOKS[i]!, n = 7, w = 3.05 / n, slab = band([[-1.06, 2.78], [0.2, 2.66], [0.85, 2.52], [1.25, 2.34]], 0.05); p.to(x, 0, z, a);
  p.add(box(2.76, 0.14, 1.9), DARK, 0, 0.05).add(box(2.56, 1.9, 0.07), look.soft, 0, 1.05, -0.88).add(box(2.5, 0.75, 0.46), look.main, 0, 0.5, 0.62).add(soft(2.7, 0.09, 0.62, 0.03), WOOD, 0, TOP - 0.045, 0.62); for (const u of [-0.8, 0, 0.8]) p.add(box(0.66, 0.5, 0.03), tone(look.main, 0.28), u, 0.5, 0.85);
  for (const u of both) p.add(cyl(0.055, 0.06, 2.5, 7), C.white, u * 1.31, 1.25, 0.8).add(cyl(0.055, 0.06, 2.75, 7), C.white, u * 1.31, 1.37, -0.86); p.add(box(2.62, 0.07, 0.07), C.white, 0, 2.44, 0.8);
  for (let k = 0; k < n; k++) { const c = k % 2 ? C.white : look.main, u = -1.525 + k * w; p.add(plate(slab, w), c, u + w, 0, 0, { ry: -Math.PI / 2, shade: 0.06 }).add(plate(ARCH(w, 0.3), 0.04, 0, 4), c, u + w / 2, 2.4, 1.2, { rz: Math.PI, shade: 0 }); }
  sign(p, look.main, look.sign); look.goods(p);
}
/** Round pavement between the stalls, and lights on strings from stall to stall. */
function square(flat: Batch, p: Parts) {
  const [x, z] = [-24.6, -18.4]; disc(flat, 7.1, 0.045, C.creamDark, x, z); disc(flat, 6.7, 0.055, C.cream, x, z); disc(flat, 4.5, 0.065, '#f6e2ba', x, z); disc(flat, 4.2, 0.075, C.cream, x, z);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; disc(flat, 0.26, 0.067, [C.coral, C.turq, C.mintDark, C.gold][i % 4]!, x + Math.cos(a) * 5.6, z + Math.sin(a) * 5.6); } flat.add(new THREE.ShapeGeometry(rounded(star(8, 1.7, 1.15), 0.4)), C.coral, x, 0.085, z, { rx: -Math.PI / 2, shade: 0 }).add(circle(0.85, 28), C.cream, x, 0.095, z, { rx: -Math.PI / 2, shade: 0 });
  p.to(0, 0, 0); for (let i = 0; i < STALLS.length - 1; i++) { const [a, b] = [STALLS[i]!, STALLS[i + 1]!].map(([sx, sz, q]) => new THREE.Vector3(sx + Math.sin(q) * 0.75, 3.62, sz + Math.cos(q) * 0.75)) as [THREE.Vector3, THREE.Vector3], n = Math.round(a.distanceTo(b) / 0.75), at = (k: number): [number, number, number] => [a.x + (b.x - a.x) * k, 3.62 - Math.sin(k * Math.PI) * 0.5, a.z + (b.z - a.z) * k]; p.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => new THREE.Vector3(...at(k / 8)))), 16, 0.018, 3), INK, 0, 0, 0, { shade: 0 }); for (let k = 1; k < n; k++) p.shine(ball(1), ['#fff0b8', '#ffd08a'][k % 2]!, ...((q) => [q[0], q[1] - 0.1, q[2]] as const)(at(k / n)), { s: 0.1 }); }
}

/** Central Island: a bright seaside town around a fountain. The look of the first DOTS ARENA, kept as it was. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), flat = new Batch(), props = new Batch(), rng = createRng('props');
  root.add(land({ seed: 'grass', a: C.grass, b: C.grassDark, sand: C.sand, wet: '#e4c88f' })); roads(flat, def, C.creamDark, C.cream);
  // --- plaza
  disc(flat, 14.2, 0.04, C.creamDark); disc(flat, 13.6, 0.05, C.cream); disc(flat, 9.3, 0.06, C.coral); disc(flat, 8.9, 0.07, C.cream); disc(flat, 5.6, 0.08, C.mint); disc(flat, 5.2, 0.09, C.cream);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; disc(flat, 0.32, 0.075, i % 2 ? C.turq : C.gold, Math.cos(a) * 11.4, Math.sin(a) * 11.4); }
  props.add(cyl(3.3, 3.5, 0.7, 40), C.white, 0, 0.35).add(new THREE.TorusGeometry(3.25, 0.22, 10, 48), C.coral, 0, 0.72, 0, { rx: Math.PI / 2 }).add(cyl(0.45, 0.7, 1.9), C.white, 0, 1.2).add(new THREE.SphereGeometry(1.5, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, 0, 2.6, 0, { s: [1, 0.45, 1] }).add(ball(3), C.gold, 0, 3.05, 0, { s: 0.42 });
  // --- comedy stage: a scallop shell
  const { x: sx, z: sz, r: sr } = STAGE;
  props.add(cyl(sr, sr + 0.5, 0.9, 56), C.coral, sx, 0.45, sz).add(cyl(sr - 0.5, sr - 0.5, 0.06, 56), C.cream, sx, 0.93, sz, { shade: 0 });
  for (let i = 0; i < 9; i++) { const a = ((i - 4) / 4) * 1.18, h = 8.4 - Math.abs(i - 4) * 0.55; props.add(new THREE.CapsuleGeometry(0.98, h - 2, 6, 14), i % 2 ? C.pink : C.coral, sx - 5.4 + Math.abs(i - 4) * 0.16, 0.9 + Math.cos(a) * h * 0.46, sz + Math.sin(a) * h * 0.56, { rx: a, s: [0.42, 1, 1] }); }
  props.add(ball(2), C.gold, sx - 4.6, 1.5, sz, { s: 0.75 });
  for (const k of [-1, 1]) props.add(cyl(0.1, 0.14, 3.6, 10), C.ink, sx + 5.6, 2.6, sz + k * 6.0).add(cyl(0.5, 0.28, 0.7, 16), C.gold, sx + 5.4, 4.4, sz + k * 5.9, { rx: k * 0.7, rz: 0.7 });
  props.add(cyl(0.05, 0.05, 1.25, 8), C.ink, sx + 3.4, 1.55, sz).add(ball(1), C.ink, sx + 3.4, 2.2, sz, { s: 0.16 });
  for (let i = 0; i < 3; i++) props.add(box(1.1, 0.3, 0.7), i % 2 ? C.cream : C.pink, sx + sr + 0.45, 0.15, sz + (i - 1) * 0.72);
  // --- hedge maze plinth with its arch, garden plinths
  plinth(props, SPRINT_BOARD, C.mintDark, '#d9f3d0'); props.add(new THREE.TorusGeometry(1.5, 0.28, 10, 24, Math.PI), C.mintDark, SPRINT_BOARD.x - 1.4, 0.4, 3).add(ball(1), C.coral, SPRINT_BOARD.x - 1.4, 2.1, 3, { s: 0.3 });
  SWAP_BOARDS.forEach((g, i) => { const s = g.size * g.cell; props.add(box(s + 1.1, 0.24, s + 1.1), i ? C.turq : C.coral, g.x + s / 2, 0.02, g.z + s / 2, { shade: 0 }).add(box(s, 0.26, s), C.cream, g.x + s / 2, 0.03, g.z + s / 2, { shade: 0 }); });
  // --- racecourse
  const gate = raceTrack(flat, props, TRACK, { edge: C.white, ground: '#eab38c', line: '#f7cfae', rail: C.white, gate: C.coral, gateTrim: C.gold, dark: C.ink, light: C.white });
  disc(flat, 3, 0.05, C.turq, TRACK.cx - 7, TRACK.cz); disc(flat, 2.1, 0.05, C.turq, TRACK.cx - 10.4, TRACK.cz + 0.8);
  // --- pier, boat
  for (let i = 0; i < 15; i++) props.add(box(3.4, 0.16, 1.1), i % 2 ? '#d9a675' : '#cf9a68', -23 - i * 0.34, 0.12, 50 + i * 1.18, { ry: 0.28 }); for (const i of [0, 5, 10, 14]) for (const k of [-1, 1]) props.add(cyl(0.14, 0.14, 2.2, 8), C.wood, -23 - i * 0.34 + k * 1.6, 0.1, 50 + i * 1.18 - k * 0.45);
  props.add(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, -33, 0.25, 63, { s: [1.7, 0.7, 0.8], ry: 0.5 }).add(new THREE.TorusGeometry(1.45, 0.12, 6, 28), C.coral, -33, 0.25, 63, { rx: Math.PI / 2, s: [1.7, 0.82, 1] }).add(cyl(0.06, 0.06, 3.6, 6), C.wood, -33, 1.7, 63).add(cone(1.1, 2.6, 3), C.gold, -32.6, 2.2, 63, { s: [1, 1, 0.08] });
  // --- market and home street: goods of all kinds, houses with gardens
  const town = new Parts(); town.solid = props; STALLS.forEach((_, i) => stall(town, i)); square(flat, town);
  scenery(props, def, rng, { stall: () => {} });
  // bunting around the plaza
  const poles = def.obstacles.filter((o) => o.kind === 'lamp').slice(0, 4); for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3]] as const) { const p = poles[a]!, q = poles[b]!; for (let i = 1; i < 14; i++) { const k = i / 14, y = 2.8 - Math.sin(k * Math.PI) * 0.9; props.add(cone(0.24, 0.42, 3), [C.coral, C.gold, C.turq, C.pink][i % 4]!, p.x + (q.x - p.x) * k, y, p.z + (q.z - p.z) * k, { rx: Math.PI, s: [1, 1, 0.2], ry: Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2 }); } const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector3(p.x + (q.x - p.x) * (i / 14), 3.02 - Math.sin((i / 14) * Math.PI) * 0.9, p.z + (q.z - p.z) * (i / 14))); props.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.025, 4), C.white, 0, 0, 0, { shade: 0 }); }
  meadow(props, def, rng, 260, [C.coral, C.gold, C.white, C.pink, '#b79cf0'], '#79bf6c'); root.add(paintMesh(flat), props.mesh(), new THREE.Mesh(town.glow.mesh().geometry, glowing())); const live = new Movers(town); if (live.mesh) live.mesh.material = new THREE.MeshStandardMaterial({ roughness: 0.4 }); root.add(live.root);
  // --- moving bits
  const jet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8fbff', roughness: 0.2, transparent: true, opacity: 0.85 }), 90), pool = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshStandardMaterial({ color: '#6fdcd8', roughness: 0.15 })); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.62; pool.receiveShadow = true;
  const sky = clouds(rng), M = new THREE.Matrix4(); root.add(jet, pool, sky.root);
  const b = SPRINT_BOARD, half = (b.size * b.cell) / 2, [g0, g1] = SWAP_BOARDS as [typeof SPRINT_BOARD, typeof SPRINT_BOARD];
  return {
    root, air: DAY, tint: { wall: ['#5fc79c', '#58cdc8'], floor: C.cream, trim: C.coral, accent: C.gold, dark: C.ink, light: C.white },
    shots: {
      home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: 134 }, plaza: { x: 0, y: 1, z: 0, theta: 0.4, phi: 1.12, r: 31 }, stage: { x: STAGE.x + 1.6, y: 3.1, z: STAGE.z, theta: Math.PI / 2, phi: 1.3, r: 20 }, maze: { x: b.x + half, y: 0, z: b.z + half, theta: 0, phi: 0.42, r: 40 },
      garden: { x: (g0.x + g1.x + g1.size * g1.cell) / 2, y: 0, z: g0.z + (g0.size * g0.cell) / 2, theta: 0, phi: 0.46, r: 35 }, racecourse: { x: TRACK.cx, y: 0, z: TRACK.cz, theta: 0, phi: 0.92, r: 64 }, pier: { x: -23, y: 1, z: 38, theta: Math.PI - 0.55, phi: 1.24, r: 27 }, market: { x: -25, y: 1, z: -18, theta: 0.75, phi: 1.1, r: 27 }, homes: { x: 38, y: 1, z: -20, theta: -0.5, phi: 1.06, r: 29 },
    },
    signs: { stage: { x: STAGE.x - 3, y: 9.8 }, plaza: { y: 5.4 }, racecourse: { y: 3 } },
    shapes: [{ k: 'post', x: 0, z: 0, r: 3.7, y0: 0, y1: 1 }, { k: 'post', x: 0, z: 0, r: 1.7, y0: 0, y1: 3.5 }, { k: 'post', x: STAGE.x, z: STAGE.z, r: STAGE.r + 0.7, y0: 0, y1: 1.05 }, { k: 'box', x0: STAGE.x - 6.5, x1: STAGE.x - 4.1, y0: 0, y1: 8.4, z0: STAGE.z - 5.8, z1: STAGE.z + 5.8 }, gate],
    quality: (q) => { sky.root.visible = q !== 'low'; },
    update(t, dt, still) {
      for (let i = 0; i < 90; i++) { const a = (i % 15) * (Math.PI * 2 / 15), k = ((still ? 0 : t * 0.75) + i / 90 * 6) % 1, r = 0.5 + k * 2.0; M.makeTranslation(Math.cos(a) * r, 3.2 + k * 1.9 - k * k * 4.6, Math.sin(a) * r); jet.setMatrixAt(i, M); } jet.instanceMatrix.needsUpdate = true;
      if (!still) { sky.update(dt); live.update(t); }
    },
  };
};
