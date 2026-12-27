import * as THREE from 'three';
import type { Board, IslandDef, Obstacle, Vec } from '../../../../shared/world/terrain';
import { ball, box, cyl, plinth, type Batch, type PropMaker } from '../../kit';
import { arc, arch, arched, belt, D, deg, DIAL, disc, faceted, frond, hoop, polar, sweep, towards, tube, turned, type Layers, type V3 } from './parts';

/** A bush cut into a spiral: a rope of leaves that winds up and gets thinner. */
function spiral() {
  const n = 40, m = 4, c = new THREE.CatmullRomCurve3(Array.from({ length: 30 }, (_, i) => { const u = i / 29, a = u * Math.PI * 2 * 3.1, r = 0.62 * (1 - u) ** 0.85; return new THREE.Vector3(Math.cos(a) * r, 0.55 + u * 2.5, Math.sin(a) * r); })), g = new THREE.TubeGeometry(c, n, 1, m), p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) { const u = Math.floor(i / (m + 1)) / n, o = c.getPointAt(u), k = 0.42 - 0.3 * u; p.setXYZ(i, o.x + (p.getX(i) - o.x) * k, o.y + (p.getY(i) - o.y) * k, o.z + (p.getZ(i) - o.z) * k); }
  return g;
}
const PETAL = new THREE.OctahedronGeometry(1, 0), PINK = '#ff9db4', CREAM = '#fff3c4';

/** What grows and stands on the fixed places of the island. */
export function plants(L: Layers, def: IslandDef): Record<string, PropMaker> {
  const { glass, glow, deco } = L, nth = (o: Obstacle) => def.obstacles.filter((x) => x.kind === o.kind).indexOf(o), rope = spiral(), leaf = frond(), prism = faceted(turned([[0.8, 0], [1, 0.22], [1, 0.7], [0, 1]], 6)), tub = turned([[1, 0], [1, 0.22], [0.9, 0.28], [0, 0.28]], 14), ring = belt(1.03, 0.08, 0.09, 14);
  const pot = (b: Batch, o: Obstacle, s = 1) => { b.add(tub, D.white, o.x, 0, o.z, { s: [s, 1, s] }); deco.add(ring, D.copper, o.x, 0, o.z, { s: [s, 1, s], shade: 0 }); };
  const crown = (b: Batch, x: number, y: number, z: number, n: number, long: number, turn: number) => { for (let i = 0; i < n; i++) (i % 2 ? deco : b).add(leaf, [D.leaf, D.leafLight, D.leafDark][i % 3]!, x, y, z, { ry: turn + (i / n) * Math.PI * 2, s: long * (i % 2 ? 1 : 0.88), shade: 0.25 }); };
  return {
    // Pairs that frame a way have the same cut.
    cone: (b, o, _s, r) => {
      const cut = [0, 0, 1, 1, 2, 2, 0, 1, 0][nth(o) % 9]; pot(b, o);
      if (cut === 0) b.add(rope, D.leaf, o.x, 0, o.z, { ry: r, shade: 0.34 }).add(cyl(0.06, 0.08, 2.4, 5), D.trunk, o.x, 1.3, o.z).add(ball(1), D.leafLight, o.x, 3.1, o.z, { s: 0.17 });
      else if (cut === 1) { b.add(cyl(0.09, 0.11, 2.4, 5), D.trunk, o.x, 1.2, o.z); [[0.92, 0.44], [0.7, 1.14], [0.48, 1.8], [0.27, 2.4]].forEach(([w, y], k) => b.add(turned([[0, 0], [w!, 0.14], [w! * 0.76, 0.42], [0, 0.54]], 16, true), k % 2 ? D.leafLight : D.leaf, o.x, y!, o.z, { shade: 0.3 })); }
      else b.add(turned([[0.7, 0.2], [0.9, 0.5], [0.5, 1.75], [0, 3.05]], 18, true), D.leafDark, o.x, 0, o.z, { shade: 0.34 });
    },
    ball: (b, o) => {
      pot(b, o, 0.86); b.add(cyl(0.09, 0.12, 1.2, 6), D.trunk, o.x, 0.7, o.z);
      if ([2, 4, 5].includes(nth(o))) b.add(ball(2), D.leaf, o.x, 1.04, o.z, { s: 0.8, shade: 0.3 }).add(ball(1), D.leafLight, o.x, 2.12, o.z, { s: 0.53, shade: 0.3 }); else b.add(ball(2), D.leaf, o.x, 1.66, o.z, { s: 1, shade: 0.34 });
    },
    lamp: (b, o) => { const a = towards(o, DIAL); b.add(turned([[0.2, 0], [0.2, 0.1], [0.07, 0.24], [0.05, 2.52]], 6), D.white, o.x, 0, o.z); deco.add(new THREE.TorusGeometry(0.42, 0.05, 3, 16), D.copper, o.x, 2.92, o.z, { ry: a }); glow.add(ball(1), CREAM, o.x, 2.92, o.z, { s: 0.26, shade: 0 }); },
    crystal: (b, o, _s, r) => {
      const c = [[D.violet, D.lilac, D.sky], [D.sky, '#e6f6ff', D.blue], [D.lilac, D.violet, '#e6f6ff']][nth(o) % 3]!; b.add(turned([[1.24, 0], [1.24, 0.16], [1.02, 0.24], [0, 0.24]], 14), D.stone, o.x, 0, o.z).add(prism, c[0]!, o.x, 0.12, o.z, { s: [0.44, 2.95, 0.44], ry: r, shade: 0.3 });
      for (let i = 0; i < 6; i++) { const a = r + i * 1.047 + (i % 2) * 0.2, k = i % 3, h = [1.95, 1.3, 1.6][k]!, w = [0.31, 0.24, 0.27][k]!; (i % 2 ? deco : b).add(prism, c[(i + 1) % 3]!, o.x + Math.cos(a) * 0.42, 0.14, o.z + Math.sin(a) * 0.42, { s: [w, h, w], ry: -a, rz: -(0.2 + k * 0.13), shade: 0.3 }); }
    },
    // Palms lean out to the sea.
    palm: (b, o, _s, r) => { const a = Math.atan2(o.z - DIAL.z, o.x - DIAL.x) + (r - 3.14) * 0.12, u = Math.cos(a), w = Math.sin(a), h = 4.5; b.add(tube([[o.x, -0.1, o.z], [o.x + u * 0.12, h * 0.35, o.z + w * 0.12], [o.x + u * 0.45, h * 0.7, o.z + w * 0.45], [o.x + u, h, o.z + w]], 0.18, 7, 6), '#d9c3a3', 0, 0, 0, { shade: 0.3 }); crown(b, o.x + u, h - 0.1, o.z + w, 10, 2.7, r); for (let i = 0; i < 3; i++) deco.add(ball(0), D.copper, o.x + u + Math.cos(r + i * 2.1) * 0.22, h - 0.14, o.z + w + Math.sin(r + i * 2.1) * 0.22, { s: 0.16 }); },
    dome: (b, o) => {
      const { x, z } = o, a = towards(o, DIAL), R = 3.3, y = 0.46, i = nth(o); L.shapes.push({ k: 'post', x, z, r: 3.8, y0: 0, y1: 1 });
      b.add(turned([[3.6, 0], [3.6, 0.42], [3.4, 0.5], [3.2, 0.5], [3.2, 0.36]], 24), D.white, x, 0, z).add(belt(3.63, 0.2, 0.1), D.copper, x, 0, z, { shade: 0 }).add(new THREE.CircleGeometry(3.22, 24), D.leafDark, x, 0.37, z, { rx: -Math.PI / 2, shade: 0 });
      glass.add(new THREE.SphereGeometry(R, 22, 6, 0, Math.PI * 2, 0, Math.PI / 2), D.sky, x, y, z, { shade: 0 });
      for (let k = 0; k < 4; k++) (k % 2 ? deco : b).add(arch(R + 0.02, 0.055), D.white, x, y, z, { ry: a + (k + 0.5) * (Math.PI / 4), shade: 0 }); for (const e of [0.55, 1.08]) deco.add(hoop((R + 0.02) * Math.cos(e), 0.05, 24), D.white, x, y + R * Math.sin(e), z, { shade: 0 }); b.add(ball(1), D.copper, x, y + R + 0.12, z, { s: 0.2 });
      const dx = x + Math.sin(a) * 3.12, dz = z + Math.cos(a) * 3.12; b.add(arched(1.7, 2.25, 0.9, 7), D.white, dx, 0, dz, { ry: a }).add(arched(1.25, 1.95, 0.94, 7), D.blue, dx, 0, dz, { ry: a, shade: 0.2 }); deco.add(ball(0), D.gold, dx + Math.sin(a) * 0.5 + Math.cos(a) * 0.4, 0.95, dz + Math.cos(a) * 0.5 - Math.sin(a) * 0.4, { s: 0.08 });
      // A palm house, a flower house, a cactus house.
      if (i === 0) { deco.add(tube([[x, 0.3, z], [x + 0.1, 1.2, z], [x + 0.35, 2.1, z]], 0.13, 4), D.trunk); crown(deco, x + 0.35, 2.05, z, 8, 1.9, 0.3); for (let k = 0; k < 6; k++) { const q = polar(2.2, k * 1.05 + 0.4, o); deco.add(ball(1), k % 2 ? D.leafLight : D.leaf, q.x, 0.65, q.z, { s: 0.5 }); } }
      if (i === 1) for (const [u, w, h, c] of [[0, 0, 1.75, D.violet], [1.4, 0.7, 1.05, PINK], [-1.3, 0.9, 1.15, D.gold], [0.2, -1.6, 0.95, D.lilac], [-0.9, -1.2, 1.3, PINK]] as const) { deco.add(cyl(0.06, 0.09, h, 5), D.leafDark, x + u, 0.35 + h / 2, z + w); for (let k = 0; k < 7; k++) { const q = (k / 7) * Math.PI * 2; deco.add(PETAL, c, x + u + Math.cos(q) * 0.42, 0.42 + h, z + w + Math.sin(q) * 0.42, { ry: -q, rz: 0.5, s: [0.46, 0.09, 0.24] }); } deco.add(ball(0), CREAM, x + u, 0.45 + h, z + w, { s: 0.2 }); }
      if (i === 2) for (const [u, w, h] of [[0, -0.1, 2.0], [1.4, 0.8, 1.0], [-1.4, 0.5, 1.35], [0.3, 1.7, 0.75], [-0.7, -1.6, 1.0]] as const) { deco.add(new THREE.CapsuleGeometry(0.34, h, 3, 8), h > 1.5 ? D.leaf : D.leafLight, x + u, 0.4 + h / 2 + 0.2, z + w, { shade: 0.3 }).add(ball(0), PINK, x + u, 0.98 + h, z + w, { s: 0.17 }); if (h > 1.5) for (const k of [-1, 1]) deco.add(tube([[x + u, 1.1 + k * 0.15, z + w], [x + u + k * 0.75, 1.15 + k * 0.15, z + w], [x + u + k * 0.8, 1.95 + k * 0.15, z + w]], 0.17, 6), D.leaf); }
    },
  };
}

/** Hedges cut to a line, low enough to look over, and rows of lavender. */
const HEDGE = [[-0.34, 0], [-0.3, 0.46], [0.3, 0.46], [0.34, 0]] as const, LEAVES = [[-0.4, 0], [-0.32, 0.3], [0.32, 0.3], [0.4, 0]] as const, TUFT = new THREE.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), CUSHION = new THREE.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2);
export const hedge = (b: Batch, pts: readonly Vec[], closed = false, color: string = D.leafDark) => b.add(sweep(pts, HEDGE, closed), color, 0, 0, 0, { shade: 0.3 });
/** Flowers in a row: one round cushion beside the other on a strip of leaves, one for every point. */
export const flowers = (b: Batch, pts: readonly Vec[], closed = false, color: string = D.violet, light: string = D.lilac) => { b.add(sweep(pts, LEAVES, closed), D.leaf, 0, 0, 0, { shade: 0.3 }); pts.forEach((p, i) => b.add(TUFT, i % 3 ? color : light, p.x, 0.24, p.z, { ry: i, s: [0.37, 0.34 + (i % 2) * 0.07, 0.37], shade: 0.26 })); };
/** Rows of lavender that follow circles around one point, from one angle to another. */
export const lavender = (b: Batch, rows: readonly (readonly [r: number, a0: number, a1: number])[], c: Vec = DIAL) => { for (const [r, a0, a1] of rows) flowers(b, arc(r, deg(a0), deg(a1), c, 0.68)); };
/** A small tree with a round crown, high enough to walk under. */
export const tree = (b: Batch, p: Vec, color: string, s = 1) => { b.add(cyl(0.1 * s, 0.16 * s, 2 * s, 5), D.trunk, p.x, 1 * s, p.z).add(ball(2), color, p.x, 2.75 * s, p.z, { s: [1.25 * s, 1.08 * s, 1.25 * s], shade: 0.34 }); };
/** A round bed, like a planet on its orbit: a hedge around flowers, and one tree in the middle. */
export function bed(L: Layers, c: Vec, r: number, bloom: string, crown: string) {
  disc(L.ground, c, r + 0.3, 0.02, D.white, 32); disc(L.ground, c, r, 0.03, D.gravel, 32); hedge(L.props, arc(r - 0.45, 0, Math.PI * 2, c, 0.95).slice(1), true); flowers(L.deco, arc(r - 1.3, 0, Math.PI * 2, c, 0.68).slice(1), true, bloom, CREAM); tree(L.props, c, crown, 0.9);
}

/** The plate of a maze with a border of flowers, a small tree at each corner and an arch of leaves, all within the space nobody walks on. */
export function parterre(L: Layers, b: Board, gate: 'west' | 'south', bloom: string) {
  const { props } = L, s = b.size * b.cell, m = 0.66, x0 = b.x - m / 2 - 0.04, z0 = b.z - m / 2 - 0.04, w = s + m + 0.08; plinth(props, b, D.white, D.gravel, m);
  const row = [[-0.2, 0.06], [-0.17, 0.22], [0.17, 0.22], [0.2, 0.06]] as const, top = [[-0.12, 0.21], [-0.07, 0.29], [0.07, 0.29], [0.12, 0.21]] as const, light = bloom === D.violet ? D.lilac : '#d3edfd';
  // seen from far a line of colour, from near one small flower cushion beside the other
  const side = (x: number, z: number, dx: number, dz: number) => { const l = w - 1.4, n = Math.round(l / 0.42), on = (d: number) => ({ x: x + dx * (0.7 + d), z: z + dz * (0.7 + d) }), p = [on(0), on(l)]; props.add(sweep(p, row), D.leaf, 0, 0, 0, { shade: 0.3 }).add(sweep(p, top), bloom, 0, 0, 0, { shade: 0.3 }); for (let i = 0; i < n; i++) { const q = on(((i + 0.5) / n) * l), out = i % 2 ? 0.035 : -0.035; props.add(CUSHION, i % 3 ? bloom : light, q.x + dz * out, 0.2, q.z + dx * out, { ry: i * 1.3, s: [0.2, 0.2 + (i % 4) * 0.025, 0.2], shade: 0.3 }); } };
  side(x0, z0, 1, 0); side(x0, z0 + w, 1, 0); side(x0, z0, 0, 1); side(x0 + w, z0, 0, 1);
  const e = 0.3; for (const [x, z] of [[b.x - e, b.z - e], [b.x + s + e, b.z - e], [b.x - e, b.z + s + e], [b.x + s + e, b.z + s + e]] as const) props.add(turned([[0.28, 0.05], [0.36, 0.5], [0, 0.5]], 10), D.copper, x, 0, z).add(turned([[0, 0.45], [0.37, 0.55], [0.32, 0.95], [0, 1.9]], 10, true), D.leaf, x, 0, z, { shade: 0.3 });
  const c = gate === 'west' ? { x: b.x - 0.3, z: b.z + b.cell / 2 } : { x: b.x + s / 2, z: b.z + s + 0.3 }, ry = gate === 'west' ? Math.PI / 2 : 0;
  props.add(arch(1.0, 0.2, 12, 5), D.leafDark, c.x, 1.25, c.z, { ry, shade: 0.2 }); for (const k of [-1, 1]) props.add(cyl(0.2, 0.22, 1.2, 6), D.leafDark, c.x + Math.cos(ry) * k, 0.65, c.z - Math.sin(ry) * k); L.deco.add(new THREE.TorusGeometry(0.24, 0.07, 4, 12), D.copper, c.x, 2.56, c.z, { ry }); L.glow.add(ball(0), CREAM, c.x, 2.56, c.z, { s: 0.16, shade: 0 });
}

/** A round balcony with a curved stair and a telescope, to look over the hedges. `a` = where the stair begins, `to` = what one looks at. */
export function lookout(L: Layers, c: Vec, a: number, to: Vec) {
  const { props: b, deco } = L, h = 2.9, n = 15, turn = (k: number) => a + (k / n) * Math.PI * 1.15; L.shapes.push({ k: 'post', x: c.x, z: c.z, r: 2.4, y0: h - 0.6, y1: h + 1.6 }, { k: 'post', x: c.x, z: c.z, r: 0.7, y0: 0, y1: h });
  b.add(turned([[1.3, 0], [1.3, 0.14], [1, 0.2], [0, 0.2]], 16), D.stone, c.x, 0, c.z).add(turned([[0.5, 0.15], [0.34, 0.9], [0.4, 1.7], [1.1, 2.4], [2.05, h - 0.1]], 18, true), D.white, c.x, 0, c.z, { shade: 0.2 }).add(turned([[2.05, h - 0.1], [2.2, h - 0.1], [2.2, h + 0.06], [0, h + 0.06]], 26), D.white, c.x, 0, c.z, { shade: 0 }).add(belt(2.23, h - 0.06, 0.08, 26), D.copper, c.x, 0, c.z, { shade: 0 }).add(new THREE.RingGeometry(1.25, 1.55, 26), D.sky, c.x, h + 0.07, c.z, { rx: -Math.PI / 2, shade: 0 });
  for (let k = 0; k < n; k++) { const p = polar(2.62, turn(k), c), y = ((k + 1) / n) * h; b.add(box(0.86, 0.1, 0.62), k % 2 ? D.white : D.stone, p.x, y, p.z, { ry: -turn(k) }); if (k % 3 === 0) { const q = polar(3.0, turn(k), c); deco.add(cyl(0.025, 0.025, 0.95, 3), D.copper, q.x, y + 0.45, q.z); } }
  const along = (r: number, up: number) => Array.from({ length: n }, (_, k): V3 => { const p = polar(r, turn(k), c); return [p.x, ((k + 1) / n) * h + up, p.z]; }); const open = turn(n - 0.5), end = ([[2.98, turn(n - 0.45)], [2.62, turn(n + 0.35)], [2.08, open + 0.32]] as const).map(([r, q]): V3 => { const p = polar(r, q, c); return [p.x, h + 1, p.z]; }); b.add(tube(along(2.62, -0.1), 0.09, 14, 4), D.shade);
  // the outer rail goes on around the last step and meets the one of the platform
  deco.add(tube([...along(3.0, 0.95), ...end], 0.045, 24, 4), D.copper); const rail = Array.from({ length: 21 }, (_, k): V3 => { const p = polar(2.08, open + 0.32 + (k / 20) * (Math.PI * 2 - 0.64), c); return [p.x, h + 1.0, p.z]; }); deco.add(tube(rail, 0.05, 26, 4), D.copper); rail.forEach((p, k) => { if (k % 2 === 0) deco.add(cyl(0.03, 0.03, 1, 4), D.white, p[0], h + 0.5, p[2]); });
  const ry = towards(c, to); b.add(cyl(0.05, 0.16, 1.1, 6), D.white, c.x, h + 0.6, c.z).add(cyl(0.15, 0.1, 1.15, 10).rotateX(Math.PI / 2 + 0.22), D.blue, c.x, h + 1.25, c.z, { ry }).add(belt(0.17, 0.4, 0.16, 10).rotateX(Math.PI / 2 + 0.22), D.copper, c.x, h + 1.25, c.z, { ry, shade: 0 });
}

/** A green hill with a white path that winds up to its top, where a small model of the sky stands. */
export function mount(L: Layers, c: Vec, R: number, h: number) {
  const turns = 2.6, n = 24, steps = Math.round(turns * n), pitch = (R - 1.05) / turns, wide = pitch * 0.6, path: number[] = [], slope: number[] = [], at = (k: number) => ({ a: (k / n) * Math.PI * 2 - 0.9, r: R - 0.3 - (k / n) * pitch, y: 0.05 + (k / steps) * h });
  const put = (l: number[], ...v: [r: number, a: number, y: number][]) => { for (const [r, a, y] of v) l.push(Math.cos(a) * r, y, Math.sin(a) * r); };
  for (let k = 0; k < steps; k++) {
    const p = at(k), q = at(k + 1), low = k >= n ? at(k - n) : null, low2 = k + 1 >= n ? at(k + 1 - n) : null, foot = (l: typeof low, r: number) => (l ? { r: l.r - wide, y: l.y } : { r: r + 0.3, y: -0.02 }), f = foot(low, p.r), g = foot(low2, q.r);
    put(path, [p.r - wide, p.a, p.y], [q.r - wide, q.a, q.y], [p.r, p.a, p.y], [p.r, p.a, p.y], [q.r - wide, q.a, q.y], [q.r, q.a, q.y]); put(slope, [p.r, p.a, p.y], [q.r, q.a, q.y], [f.r, p.a, f.y], [f.r, p.a, f.y], [q.r, q.a, q.y], [g.r, q.a, g.y]);
  }
  const mesh = (l: number[], out: number) => { const g = new THREE.BufferGeometry(), n: number[] = []; for (let i = 0; i < l.length; i += 3) { const d = Math.hypot(l[i]!, l[i + 2]!) || 1, k = Math.hypot(out, 1); n.push((l[i]! / d) * out / k, 1 / k, (l[i + 2]! / d) * out / k); } g.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return g; }, top = at(steps), r = top.r;
  L.props.add(mesh(slope, 2.2), D.leaf, c.x, 0, c.z, { shade: 0.16 }).add(mesh(path, 0), '#fbf7ee', c.x, 0, c.z, { shade: 0 }).add(turned([[r + 0.02, h - 1.7], [r - 0.02, top.y], [0, top.y]], 22), D.leafLight, c.x, 0, c.z, { shade: 0.1 }).add(turned([[r * 0.82, top.y], [r * 0.82, top.y + 0.1], [0, top.y + 0.1]], 20), D.white, c.x, 0, c.z, { shade: 0 }).add(turned([[0.4, 0], [0.12, 0.2], [0.1, 0.42]], 10), D.white, c.x, top.y + 0.1, c.z).add(hoop(0.52, 0.045, 18), D.copper, c.x, top.y + 1, c.z, { rx: 0.5, shade: 0 }).add(new THREE.TorusGeometry(0.52, 0.045, 3, 18), D.copper, c.x, top.y + 1, c.z, { ry: 0.6, shade: 0 }).add(ball(1), D.gold, c.x, top.y + 1, c.z, { s: 0.2, shade: 0.1 });
  L.shapes.push({ k: 'post', x: c.x, z: c.z, r: R, y0: 0, y1: h * 0.4 }, { k: 'post', x: c.x, z: c.z, r: R * 0.55, y0: 0, y1: h });
}
