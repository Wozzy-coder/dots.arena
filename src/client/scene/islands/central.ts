import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { COTTAGES, SPRINT_BOARD, STAGE, STALLS, SWAP_BOARDS, TRACK } from '../../../shared/world/land/central';
import { band, DARK, glowing, INK, lathe, leaf, LEAF, Movers, Parts, plate, rod, rounded, soft, star, tone, WOOD } from '../furniture';
import { ball, Batch, box, C, circle, clouds, cone, cyl, DAY, disc, land, meadow, paintMesh, plinth, raceTrack, roads, scenery, type PropMaker } from '../kit';
import type { BuildIsland } from '../view';

const both = [-1, 1] as const;
/** A door or a tongue of cloth: straight below, round above. */
const ARCH = (w: number, h: number) => { const s = new THREE.Shape(), r = w / 2; s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r); s.absarc(0, h - r, r, 0, Math.PI); return s; };

// ---------- the same shapes with fewer triangles ----------
/** Small round things: smooth, although it is only an icosahedron. */
const bead = () => { const g = ball(0); return g.setAttribute('normal', g.attributes.position!.clone()); };
/** A post without its ends, which stand in the ground or in something else. */
const post = (rt: number, rb: number, h: number, n: number) => new THREE.CylinderGeometry(rt, rb, h, n, 1, true);
/** Round crowns that grow into each other. Triangles inside one of the others are left out: nobody can see them. */
function crowns(b: Batch, color: string, balls: readonly (readonly [x: number, y: number, z: number, wide: number, high: number])[], detail: number) {
  balls.forEach(([x, y, z, w, h], i) => {
    const g = ball(detail), p = g.attributes.position!, keep: number[] = [], hidden = (k: number) => balls.some(([u, v, q, a, c], j) => j !== i && ((p.getX(k) * w + x - u) / a) ** 2 + ((p.getY(k) * h + y - v) / c) ** 2 + ((p.getZ(k) * w + z - q) / a) ** 2 < (detail > 1 ? 0.85 : 0.95));
    for (let k = 0; k < p.count; k += 3) if (!(hidden(k) && hidden(k + 1) && hidden(k + 2))) keep.push(k, k + 1, k + 2); g.setIndex(keep); b.add(g, color, x, y, z, { s: [w, h, w], shade: 0.3 });
  });
}
/** What small things are collected in when triangles count: the smallest are left out. */
class Coarse extends Batch { override add(...[g, color, x, y, z, o]: Parameters<Batch['add']>) { g.computeBoundingSphere(); const s = o?.s ?? 1; return g.boundingSphere!.radius * (typeof s === 'number' ? s : Math.max(...s)) < 0.21 ? this : super.add(g, color, x, y, z, o); } }
const tree = (fruit: Batch, detail: number): PropMaker => (b, o, s, r, rng) => {
  const g = rng.pick(['#6fbf73', '#82cc7c', '#5fb58a', '#97d27a']), h = 2 * s, c = Math.cos(r), q = Math.sin(r); b.add(post(0.2 * s, 0.32 * s, h, 8), '#a8745a', o.x, h / 2, o.z); crowns(b, g, [[o.x, h + 1.1 * s, o.z, 1.65 * s, 1.5 * s], [o.x + c * 0.95 * s, h + 0.55 * s, o.z + q * 0.95 * s, s, s], [o.x - c * 0.8 * s, h + 0.8 * s, o.z - q * 0.9 * s, 0.95 * s, 0.95 * s]], detail);
  if (rng.chance(0.35)) for (let i = 0; i < 6; i++) { const a = rng.next() * 6.28; fruit.add(bead(), rng.pick([C.coral, C.gold, C.pink]), o.x + Math.cos(a) * 1.5 * s, h + 0.8 * s + rng.next(), o.z + Math.sin(a) * 1.5 * s, { s: 0.16 }); }
};

const rock = (detail: number): PropMaker => (b, o, s, r) => { const g = () => (detail > 1 ? new THREE.DodecahedronGeometry(1, 1) : ball(1)); b.add(g(), '#cfc6d8', o.x, 0.35, o.z, { s: [1.3 * s, 0.9 * s, 1.1 * s], ry: r }).add(g(), '#bdb4cb', o.x + 0.9, 0.2, o.z + 0.4, { s: 0.5 * s, ry: r }); };
const lamp = (detail: number): PropMaker => (b, o) => { b.add(post(0.08, 0.12, 2.9, 3 + 2 * detail), C.ink, o.x, 1.45, o.z).add(detail > 1 ? ball(1) : bead(), '#fff0b8', o.x, 3.05, o.z, { s: 0.36, shade: 0 }).add(cone(0.42, 0.3, 12), C.coral, o.x, 3.45, o.z); };
const palm = (detail: number): PropMaker => (b, o, _s, r, rng) => {
  const lean = (rng.next() - 0.5) * 0.5, n = 6; let x = o.x, y = 0; for (let i = 0; i < n; i++) { b.add(post(0.2 - i * 0.012, 0.25 - i * 0.012, 0.85, 4 + 2 * detail), i % 2 ? '#c99a6b' : '#bd8c5e', x, y + 0.42, o.z, { rz: -lean * i * 0.12 }); y += 0.8; x += lean * i * 0.12; }
  for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + r; b.add(detail > 1 ? ball(1) : new THREE.SphereGeometry(1, 6, 3), i % 2 ? '#5fc08a' : '#79cf8f', x + Math.cos(a) * 1.15, y + 0.05, o.z + Math.sin(a) * 1.15, { ry: -a, rz: -0.42, s: [1.45, 0.1, 0.42] }); } b.add(bead(), '#a8745a', x, y - 0.1, o.z, { s: 0.3 });
};
/** The home street: colours of roof and door, and the way its houses look. */
const STREET = [[C.turq, '#c8576a'], [C.coral, '#4f8fc4'], [C.gold, C.mintDark], ['#8f9be8', '#e08a4a']] as const, LOOK = -0.62;
/** Round houses with a domed roof. Those of the home street have lit windows, a garden behind a low fence and a letter box, and look down to the plaza. */
const cottage = (plain: Batch, detail: number): PropMaker => (b, o, _s, _r, rng) => {
  const home = COTTAGES.findIndex(([x, z]) => x === o.x && z === o.z), any = rng.pick([C.coral, C.turq, C.gold]), roof = STREET[home]?.[0] ?? any, door = STREET[home]?.[1] ?? C.wood, a = home < 0 ? Math.atan2(-o.x, -o.z) : LOOK;
  const on = (q: number, d: number) => [o.x + Math.sin(a + q) * d, o.z + Math.cos(a + q) * d] as const, put = (to: Batch, g: THREE.BufferGeometry, color: string, q: number, d: number, y: number, more: { rx?: number; s?: [number, number, number]; shade?: number; turn?: number } = {}) => { const [x, z] = on(q, d); to.add(g.rotateX(more.rx ?? 0), color, x, y, z, { ry: a + q + (more.turn ?? 0), s: more.s, shade: more.shade }); };
  const n = 16 + 4 * detail; b.add(post(2.2, 2.4, 2.3, n), C.white, o.x, 1.15, o.z).add(new THREE.SphereGeometry(2.65, n, 4 * detail, 0, Math.PI * 2, 0, Math.PI / 2), roof, o.x, 2.2, o.z, { s: [1, 0.8, 1], shade: 0.2 }).add(circle(2.65, n), roof, o.x, 2.2, o.z, { rx: Math.PI / 2, shade: 0 }).add(bead(), C.cream, o.x, 4.35, o.z, { s: 0.24 });
  // The wall leans inwards a little, and so do door and windows.
  put(plain, plate(ARCH(1.22, 1.72), 0.12, 0, 1 + 2 * detail), C.cream, 0, 2.27, 0, { rx: -0.087 }); put(plain, plate(ARCH(0.94, 1.56), 0.12, 0, 1 + 2 * detail), door, 0, 2.31, 0, { rx: -0.087 }); put(plain, cyl(0.17, 0.17, 0.1, 6 * detail), home < 0 ? '#aee6ee' : '#ffe39a', 0, 2.33, 1.12, { rx: Math.PI / 2 }); put(plain, bead(), C.gold, 0.13, 2.41, 0.72, { s: [0.06, 0.06, 0.06] }); put(plain, new THREE.CylinderGeometry(0.85, 0.9, 0.12, 12, 1, false, -Math.PI / 2, Math.PI), '#e8ddc8', 0, 2.36, 0.06);
  for (const k of both) { const q = k * 0.76; put(plain, cyl(0.52, 0.52, 0.14, 8 * detail), C.cream, q, 2.26, 1.4, { rx: Math.PI / 2 - 0.087 }); put(plain, cyl(0.4, 0.4, 0.16, 8 * detail), home < 0 ? '#aee6ee' : '#ffe39a', q, 2.27, 1.4, { rx: Math.PI / 2 - 0.087, shade: 0 }); if (detail > 1) for (const [w, h] of [[0.8, 0.06], [0.06, 0.8]] as const) put(plain, box(w, h, 0.06), C.cream, q, 2.35, 1.4, { rx: -0.087 }); }
  if (home < 0) return; const [u, v] = on(2.4, 1.25); b.add(cyl(0.24, 0.28, 1.3, 8), C.white, u, 4, v).add(cyl(0.31, 0.31, 0.16, 8), roof, u, 4.68, v);
  // Flower beds along the wall, the fence around them, the letter box.
  for (const k of both) {
    for (let i = 0; i < 4; i++) { const q = k * (0.52 + i * 0.27); put(plain, bead(), i % 2 ? '#6fbf73' : '#5fb58a', q, 2.62, 0.16, { s: [0.36, 0.3, 0.27] }); if (detail > 1) for (const [n, c] of [C.coral, C.gold, C.white].entries()) put(plain, ball(0), c, q + (n - 1) * 0.07, 2.74 + (n % 2) * 0.1, 0.42 - (n % 2) * 0.12, { s: [0.075, 0.075, 0.075] }); }
    for (let i = 0; i < 4 * detail; i++) put(plain, box(0.13, 0.62, 0.05), C.white, k * (0.36 + (i * 0.3) / detail), 3.18, 0.31, { shade: 0 }); for (const y of detail > 1 ? [0.24, 0.46] : [0.4]) for (let i = 0; i < 3; i++) put(plain, box(1.13, 0.06, 0.04), '#efe6d6', k * (0.53 + i * 0.35), 3.09, y, { shade: 0 });
  }
  const at = on(-0.3, 3.55), q = a - 0.2; plain.add(box(0.1, 0.95, 0.1), C.wood, at[0], 0.47, at[1], { ry: q }).add(box(0.34, 0.2, 0.52), door, at[0], 1, at[1], { ry: q }).add(new THREE.CylinderGeometry(0.17, 0.17, 0.52, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), door, at[0], 1.1, at[1], { ry: q }).add(box(0.03, 0.24, 0.12), C.gold, at[0] + Math.cos(q) * 0.19, 1.24, at[1] - Math.sin(q) * 0.19, { ry: q });
};

// ---------- market ----------
type Goods = (p: Parts) => void;
const TOP = 0.95;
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
/** Built as seen from in front: `u` to the right, the counter in front, a striped roof with a scalloped edge above. */
function stall(p: Parts, i: number, plain: Batch, detail: number) {
  const [x, z, a] = STALLS[i]!, look = STALL_LOOKS[i]!, n = 7, w = 3.05 / n, slab = band([[-1.06, 2.78], [0.2, 2.66], [0.85, 2.52], [1.25, 2.34]], 0.05); p.to(x, 0, z, a);
  p.add(box(2.76, 0.14, 1.9), DARK, 0, 0.05).add(box(2.56, 1.9, 0.07), look.soft, 0, 1.05, -0.88).add(box(2.5, 0.75, 0.46), look.main, 0, 0.5, 0.62).add(soft(2.7, 0.09, 0.62, 0.03), WOOD, 0, TOP - 0.045, 0.62); for (const u of [-0.8, 0, 0.8]) p.add(box(0.66, 0.5, 0.03), tone(look.main, 0.28), u, 0.5, 0.85);
  for (const u of both) p.add(cyl(0.055, 0.06, 2.5, 7), C.white, u * 1.31, 1.25, 0.8).add(cyl(0.055, 0.06, 2.75, 7), C.white, u * 1.31, 1.37, -0.86); p.add(box(2.62, 0.07, 0.07), C.white, 0, 2.44, 0.8);
  for (let k = 0; k < n; k++) { const c = k % 2 ? C.white : look.main, u = -1.525 + k * w; p.add(plate(slab, w), c, u + w, 0, 0, { ry: -Math.PI / 2, shade: 0.06 }).add(plate(ARCH(w, 0.3), 0.04, 0, 2 + detail), c, u + w / 2, 2.4, 1.2, { rz: Math.PI, shade: 0 }); }
  sign(p, look.main, look.sign); const { solid } = p; p.solid = plain; look.goods(p); p.solid = solid;
}
const dot = (flat: Batch, r: number, y: number, color: string, x: number, z: number) => flat.add(circle(r, 14), color, x, y, z, { rx: -Math.PI / 2, shade: 0 });
/** Round pavement between the stalls. */
function square(flat: Batch) {
  const [x, z] = [-24.6, -18.4]; disc(flat, 7.1, 0.045, C.creamDark, x, z); disc(flat, 6.7, 0.055, C.cream, x, z); disc(flat, 4.5, 0.065, '#f6e2ba', x, z); disc(flat, 4.2, 0.075, C.cream, x, z);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; dot(flat, 0.26, 0.067, [C.coral, C.turq, C.mintDark, C.gold][i % 4]!, x + Math.cos(a) * 5.6, z + Math.sin(a) * 5.6); } flat.add(new THREE.ShapeGeometry(rounded(star(8, 1.7, 1.15), 0.4)), C.coral, x, 0.085, z, { rx: -Math.PI / 2, shade: 0 }).add(circle(0.85, 28), C.cream, x, 0.095, z, { rx: -Math.PI / 2, shade: 0 });
}
/** Lights on strings from stall to stall. */
function lights(p: Parts) {
  p.to(0, 0, 0); for (let i = 0; i < STALLS.length - 1; i++) { const [a, b] = [STALLS[i]!, STALLS[i + 1]!].map(([sx, sz, q]) => new THREE.Vector3(sx + Math.sin(q) * 0.75, 3.62, sz + Math.cos(q) * 0.75)) as [THREE.Vector3, THREE.Vector3], n = Math.round(a.distanceTo(b) / 0.75), at = (k: number): [number, number, number] => [a.x + (b.x - a.x) * k, 3.62 - Math.sin(k * Math.PI) * 0.5, a.z + (b.z - a.z) * k]; p.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, k) => new THREE.Vector3(...at(k / 8)))), 16, 0.018, 3), INK, 0, 0, 0, { shade: 0 }); for (let k = 1; k < n; k++) p.shine(bead(), ['#fff0b8', '#ffd08a'][k % 2]!, ...((q) => [q[0], q[1] - 0.1, q[2]] as const)(at(k / n)), { s: 0.1 }); }
}

/** Central Island: a bright seaside town around a fountain. The look of the first DOTS ARENA, kept as it was. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), flat = new Batch(), props = new Batch();
  root.add(land({ seed: 'grass', a: C.grass, b: C.grassDark, sand: C.sand, wet: '#e4c88f' })); roads(flat, def, C.creamDark, C.cream);
  // --- plaza
  disc(flat, 14.2, 0.04, C.creamDark); disc(flat, 13.6, 0.05, C.cream); disc(flat, 9.3, 0.06, C.coral); disc(flat, 8.9, 0.07, C.cream); disc(flat, 5.6, 0.08, C.mint); disc(flat, 5.2, 0.09, C.cream);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; dot(flat, 0.32, 0.075, i % 2 ? C.turq : C.gold, Math.cos(a) * 11.4, Math.sin(a) * 11.4); }
  // --- hedge maze plinth with its arch, garden plinths
  plinth(props, SPRINT_BOARD, C.mintDark, '#d9f3d0');
  SWAP_BOARDS.forEach((g, i) => { const s = g.size * g.cell; props.add(box(s + 1.1, 0.24, s + 1.1), i ? C.turq : C.coral, g.x + s / 2, 0.02, g.z + s / 2, { shade: 0 }).add(box(s, 0.26, s), C.cream, g.x + s / 2, 0.03, g.z + s / 2, { shade: 0 }); });
  // --- racecourse
  const gate = raceTrack(flat, props, TRACK, { edge: C.white, ground: '#eab38c', line: '#f7cfae', rail: C.white, gate: C.coral, gateTrim: C.gold, dark: C.ink, light: C.white });
  disc(flat, 3, 0.05, C.turq, TRACK.cx - 7, TRACK.cz); disc(flat, 2.1, 0.05, C.turq, TRACK.cx - 10.4, TRACK.cz + 0.8);
  // --- pier, boat
  for (let i = 0; i < 15; i++) props.add(box(3.4, 0.16, 1.1), i % 2 ? '#d9a675' : '#cf9a68', -23 - i * 0.34, 0.12, 50 + i * 1.18, { ry: 0.28 }); for (const i of [0, 5, 10, 14]) for (const k of [-1, 1]) props.add(cyl(0.14, 0.14, 2.2, 8), C.wood, -23 - i * 0.34 + k * 1.6, 0.1, 50 + i * 1.18 - k * 0.45);
  props.add(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, -33, 0.25, 63, { s: [1.7, 0.7, 0.8], ry: 0.5 }).add(new THREE.TorusGeometry(1.45, 0.12, 6, 28), C.coral, -33, 0.25, 63, { rx: Math.PI / 2, rz: -0.5, s: [1.7, 0.82, 1] }).add(circle(1.45, 28), '#d9a675', -33, 0.2, 63, { rx: -Math.PI / 2, rz: 0.5, s: [1.7, 0.82, 1], shade: 0 }).add(cyl(0.06, 0.06, 3.6, 6), C.wood, -33, 1.7, 63).add(cone(1.1, 2.6, 3), C.gold, -32.6, 2.2, 63, { s: [1, 1, 0.08] });
  // --- market and home street
  square(flat); for (const [x, z] of COTTAGES) for (let i = 0; i < 4; i++) flat.add(circle(0.36 - i * 0.02, 9), i % 2 ? C.cream : C.creamDark, x + Math.sin(LOOK) * (3.5 + i * 0.78), 0.03, z + Math.cos(LOOK) * (3.5 + i * 0.78), { rx: -Math.PI / 2, shade: 0 });
  root.add(paintMesh(flat), props.mesh());
  // --- trees, houses, stalls and flowers: with fewer triangles in low quality, and small things never throw a shadow
  let grown: { root: THREE.Group; live: Movers; sky: ReturnType<typeof clouds>; fine: boolean } | null = null;
  const grow = (fine: boolean) => {
    if (grown?.fine === fine) return; if (grown) { grown.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } if (o instanceof THREE.InstancedMesh) o.dispose(); }); grown.root.removeFromParent(); }
    const rng = createRng('props'), tall = new Batch(), small = fine ? new Batch() : new Coarse(), town = new Parts(), detail = fine ? 2 : 1; town.solid = tall; STALLS.forEach((_, i) => stall(town, i, small, detail)); lights(town);
    // fountain
    tall.add(cyl(3.3, 3.5, 0.7, 20 * detail), C.white, 0, 0.35).add(new THREE.TorusGeometry(3.25, 0.22, 4 * detail, 20 * detail), C.coral, 0, 0.72, 0, { rx: Math.PI / 2 }).add(cyl(0.45, 0.7, 1.9), C.white, 0, 1.2).add(new THREE.SphereGeometry(1.5, 28, 4 * detail, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, 0, 2.6, 0, { s: [1, 0.45, 1] }).add(circle(1.48, 28), '#6fdcd8', 0, 2.57, 0, { rx: -Math.PI / 2, shade: 0 }).add(ball(detail), C.gold, 0, 3.05, 0, { s: 0.42 });
    // --- comedy stage: a scallop shell
    const { x: sx, z: sz, r: sr } = STAGE;
    tall.add(cyl(sr, sr + 0.5, 0.9, 28 * detail), C.coral, sx, 0.45, sz).add(cyl(sr - 0.5, sr - 0.5, 0.06, 28 * detail), C.cream, sx, 0.93, sz, { shade: 0 });
    for (let i = 0; i < 9; i++) { const a = ((i - 4) / 4) * 1.18, h = 8.4 - Math.abs(i - 4) * 0.55; tall.add(new THREE.CapsuleGeometry(0.98, h - 2, 1 + detail, 6 + 4 * detail), i % 2 ? C.pink : C.coral, sx - 5.4 + Math.abs(i - 4) * 0.16, 0.9 + Math.cos(a) * h * 0.46, sz + Math.sin(a) * h * 0.56, { rx: a, s: [0.42, 1, 1] }); }
    tall.add(ball(detail), C.gold, sx - 4.6, 1.5, sz, { s: 0.75 });
    for (const k of [-1, 1]) tall.add(cyl(0.1, 0.14, 3.6, 10), C.ink, sx + 5.6, 2.6, sz + k * 6.0).add(cyl(0.5, 0.28, 0.7, 16), C.gold, sx + 5.4, 4.4, sz + k * 5.9, { rx: k * 0.7, rz: 0.7 });
    tall.add(cyl(0.05, 0.05, 1.25, 8), C.ink, sx + 3.4, 1.55, sz).add(ball(1), C.ink, sx + 3.4, 2.2, sz, { s: 0.16 });
    for (let i = 0; i < 3; i++) tall.add(box(1.1, 0.3, 0.7), i % 2 ? C.cream : C.pink, sx + sr + 0.45, 0.15, sz + (i - 1) * 0.72);
    // the arch in front of the maze
    tall.add(new THREE.TorusGeometry(1.5, 0.28, 3 * detail + 2, 9 * detail, Math.PI), C.mintDark, SPRINT_BOARD.x - 1.4, 0.4, 3).add(ball(1), C.coral, SPRINT_BOARD.x - 1.4, 2.1, 3, { s: 0.3 });
    // bunting around the plaza
    const poles = def.obstacles.filter((o) => o.kind === 'lamp').slice(0, 4); for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3]] as const) { const p = poles[a]!, q = poles[b]!; for (let i = 1; i < 14; i++) { const k = i / 14, y = 2.8 - Math.sin(k * Math.PI) * 0.9; tall.add(cone(0.24, 0.42, 3), [C.coral, C.gold, C.turq, C.pink][i % 4]!, p.x + (q.x - p.x) * k, y, p.z + (q.z - p.z) * k, { rx: Math.PI, s: [1, 1, 0.2], ry: Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2 }); } const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector3(p.x + (q.x - p.x) * (i / 14), 3.02 - Math.sin((i / 14) * Math.PI) * 0.9, p.z + (q.z - p.z) * (i / 14))); tall.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14 * detail, 0.025, 3), C.white, 0, 0, 0, { shade: 0 }); }
    scenery(tall, def, rng, { stall: () => {}, tree: tree(small, detail), palm: palm(detail), lamp: lamp(detail), rock: rock(detail), cottage: cottage(small, detail) }); meadow(small, def, rng, fine ? 260 : 90, [C.coral, C.gold, C.white, C.pink, '#b79cf0'], '#79bf6c');
    const live = new Movers(town), sky = clouds(rng), all = new THREE.Group(); if (live.mesh) live.mesh.material = new THREE.MeshStandardMaterial({ roughness: 0.4 }); all.add(tall.mesh(), small.mesh({ cast: false }), new THREE.Mesh(town.glow.mesh().geometry, glowing()), live.root); if (fine) all.add(sky.root); root.add(all); grown = { root: all, live, sky, fine };
  };
  // --- moving bits
  const jet = new THREE.InstancedMesh(bead().scale(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial({ color: '#d8fbff', roughness: 0.2, transparent: true, opacity: 0.85 }), 75), pool = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshStandardMaterial({ color: '#6fdcd8', roughness: 0.15 })); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.76; pool.receiveShadow = true;
  const M = new THREE.Matrix4(); root.add(jet, pool);
  const b = SPRINT_BOARD, half = (b.size * b.cell) / 2, [g0, g1] = SWAP_BOARDS as [typeof SPRINT_BOARD, typeof SPRINT_BOARD];
  return {
    root, air: DAY, tint: { wall: ['#5fc79c', '#58cdc8'], floor: C.cream, trim: C.coral, accent: C.gold, dark: C.ink, light: C.white },
    shots: {
      home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: 134 }, plaza: { x: 0, y: 1, z: 0, theta: 0.4, phi: 1.12, r: 31 }, stage: { x: STAGE.x + 1.6, y: 3.1, z: STAGE.z, theta: Math.PI / 2, phi: 1.3, r: 20 }, maze: { x: b.x + half, y: 0, z: b.z + half, theta: 0, phi: 0.42, r: 40 },
      garden: { x: (g0.x + g1.x + g1.size * g1.cell) / 2, y: 0, z: g0.z + (g0.size * g0.cell) / 2, theta: 0, phi: 0.46, r: 35 }, racecourse: { x: TRACK.cx, y: 0, z: TRACK.cz, theta: 0, phi: 0.92, r: 64 }, pier: { x: -23, y: 1, z: 38, theta: Math.PI - 0.55, phi: 1.24, r: 27 }, market: { x: -24.6, y: 1.2, z: -18.4, theta: 0.3, phi: 1.1, r: 26 }, homes: { x: 38, y: 1, z: -20, theta: -0.5, phi: 1.06, r: 29 },
    },
    signs: { stage: { x: STAGE.x - 3, y: 9.8 }, plaza: { y: 5.4 }, racecourse: { y: 3 } },
    shapes: [{ k: 'post', x: 0, z: 0, r: 3.7, y0: 0, y1: 1 }, { k: 'post', x: 0, z: 0, r: 1.7, y0: 0, y1: 3.5 }, { k: 'post', x: STAGE.x, z: STAGE.z, r: STAGE.r + 0.7, y0: 0, y1: 1.05 }, { k: 'box', x0: STAGE.x - 6.5, x1: STAGE.x - 4.1, y0: 0, y1: 8.4, z0: STAGE.z - 5.8, z1: STAGE.z + 5.8 }, gate],
    quality: (q) => { grow(q !== 'low'); jet.count = q === 'low' ? 30 : 75; },
    update(t, dt, still) {
      for (let i = 0; i < jet.count; i++) { const a = (i % 15) * (Math.PI * 2 / 15), k = ((still ? 0 : t * 0.75) + i * 0.618) % 1, r = 0.5 + k * 2.0; M.makeTranslation(Math.cos(a) * r, 3.2 + k * 1.9 - k * k * 4.6, Math.sin(a) * r); jet.setMatrixAt(i, M); } jet.instanceMatrix.needsUpdate = true;
      if (!still) { grown?.sky.update(dt); grown?.live.update(t); }
    },
  };
};
