import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import type { Obstacle } from '../../../../shared/world/terrain';
import { ball, box, circle, cone, cyl, type PropMaker } from '../../kit';
import { N, type City, type Site } from './city';
import { band, frame, hoop, lathe, panel, ringLine, along, sheet, slab, tube, type P3 } from './shapes';

const PI = Math.PI;
/** A door with a round top, a frame, a step in front. It looks along `+z`. Lit from inside, or, without a colour, open. */
export function door(s: Site, w = 1.5, h = 2.4, color: string | null = N.amber) {
  const arch = (r: number, y: number) => { const q = new THREE.Shape(); q.moveTo(-r, 0); q.lineTo(r, 0); q.lineTo(r, y - r); q.absarc(0, y - r, r, 0, PI, false); return q; }, edge = arch(w / 2 + 0.16, h + 0.16); if (!color) edge.holes.push(arch(w / 2, h));
  s.add(new THREE.ExtrudeGeometry(edge, { depth: 0.3, bevelEnabled: false, curveSegments: 5 }), N.white, 0, 0, -0.2).add(slab(w + 1, 0.9, 0.3, 0.12, 2), N.pale, 0, 0, 0.3); if (color) s.lit(new THREE.ShapeGeometry(arch(w / 2, h), 6), color, 0, 0, 0.115).add(box(0.07, h, 0.05), N.paleDark, 0, h / 2, 0.13);
}
/** A big moving sign with a frame of light. `turned` = it stands on its short side, and what moves in it runs upwards. */
export function sign(s: Site, w: number, h: number, kind: number, a: string, b: string, turned = false) {
  s.add(panel(w + 0.44, h + 0.44, 0.45, 0.32, 2), N.ink, 0, 0, -0.35, { shade: 0 }); for (const g of frame(w + 0.44, h + 0.44, 0.45, 0.13, 0.34)) s.lit(g, a, 0, 0, 0, { to: 'lamp' });
  const at = s.m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.03)); if (turned) at.multiply(new THREE.Matrix4().makeRotationZ(PI / 2)); s.c.screens.push({ at, w: turned ? h : w, h: turned ? w : h, kind, a, b }); s.halo(0, 0, 0.4, w * 0.9, a, 0.13, h / w);
}
const PANES = [N.amber, N.amber, '#ffe6b8', '#ffe6b8', '#ffd08a', '#8fb6ff', '#7a86e8', N.cyan];
/** One storey of a round tower: a dark band with panes, most of them lit, each by somebody else's lamp. */
function storey(s: Site, r: number, y: number, h: number, rng: Rng, skip?: (a: number) => boolean) {
  const n = Math.max(8, Math.round((2 * PI * r) / 1.05)), at = (q: number, a: number, v: number): P3 => [Math.cos(a) * q, v, Math.sin(a) * q];
  s.add(sheet(n * 2, 1, (u, v) => at(r + 0.03, -u * 2 * PI, y + h * v)), N.deep, 0, 0, 0, { shade: 0 });
  for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * 2 * PI, w = (0.74 * PI) / n; if (!rng.chance(0.2) && !skip?.(a)) s.lit(sheet(1, 1, (u, v) => at(r + 0.06, a + w * (1 - 2 * u), y + 0.1 + (h - 0.2) * v)), rng.pick(PANES)); }
}
/** Storeys at equal distances, from `y` upwards. */
const storeys = (s: Site, r: number, y: number, n: number, rng: Rng, skip?: (a: number, y: number) => boolean) => { for (let k = 0; k < n; k++) storey(s, r, y + k * 1.45, 0.85, rng, skip && ((a) => skip(a, y + k * 1.45 + 0.42))); };
/** A ring of light around something round. Low ones have no reflection: the thing itself would cover it. */
const ringAt = (s: Site, r: number, y: number, color: string, t = 0.08) => { const l = ringLine(0, 0, r, 32); s.lit(along(l, [t, y - t], [t, y + t]), color, 0, 0, 0, { to: y < 1 ? 'lamp' : 'glow' }).lit(along(l, [t, y + t], [-t, y + t]), color, 0, 0, 0, { to: 'lamp' }); };
/** A light on a pole, on top of a house. */
const beacon = (s: Site, x: number, y: number, z: number, h: number, color: string, k = 0.8) => s.add(cyl(0.05, 0.08, h, 5), N.pale, x, y + h / 2, z).lit(ball(1), color, x, y + h + 0.1, z, { s: 0.24, to: 'lamp' }).halo(x, y + h + 0.1, z, 1.7, color, k);

/** Four towers of one family, each with its own shape: stacked drums, a capsule in a spiral of light, a mushroom, a pair of twins. All look at the crossing in the middle. */
const TOWERS: Record<string, (s: Site, rng: Rng) => void> = {
  drums(s, rng) {
    let y = 0; for (const [r, h, x, n] of [[3, 6.6, 0, 3], [2.55, 5.4, 0.3, 3], [2.05, 4.2, -0.15, 2]] as const) { const q = s.sub(x, y, 0); q.add(lathe([[r, 0], [r, h - 0.5], [r - 0.12, h - 0.18], [r - 0.5, h], [0, h]], 26), N.pale, 0, 0, 0, { shade: 0.2 }); storeys(q, r, y ? 0.85 : 2.05, n, rng); ringAt(q, r - 0.42, h + 0.02, y ? N.magenta : N.cyan); y += h; }
    beacon(s, -0.15, y, 0, 3, N.magenta); for (let i = 0; i < 5; i++) { const a = i * 1.26; s.add(ball(1), i % 2 ? N.leaf : N.leafLight, 0.1 + Math.cos(a) * 2.45, 6.95, Math.sin(a) * 2.45, { s: 0.34, to: 'extra' }); } sign(s.sub(1.5, 9.4, 3.2, 0.35), 1.3, 6.4, 5, N.cyan, N.magenta, true);
  },
  spiral(s, rng) {
    const r = 2.75, h = 17.4, turn = (y: number) => y * 0.42, dome = Array.from({ length: 6 }, (_, i): [number, number] => { const a = ((i + 1) / 6) * (PI / 2); return [Math.cos(a) * r, h - r + Math.sin(a) * r]; });
    s.add(lathe([[r, 0], [r, h - r], ...dome], 26), N.pale, 0, 0, 0, { shade: 0.22 }); storeys(s, r, 2.5, 8, rng, (a, y) => Math.abs(Math.atan2(Math.sin(a + turn(y)), Math.cos(a + turn(y)))) < 0.42);
    for (const [k, w, col] of [[0, 0.42, N.magenta], [0.02, 0.17, N.white]] as const) s.lit(sheet(40, 1, (u, v) => { const y = 0.6 + u * (h - r - 0.3), a = (0.5 - v) * w - turn(y); return [Math.cos(a) * (r + 0.09 + k), y, Math.sin(a) * (r + 0.09 + k)]; }), col); ringAt(s, 1.7, h - r + 2.2, N.magenta); beacon(s, 0, h, 0, 1, N.yellow, 0.7);
  },
  mushroom(s, rng) {
    s.add(lathe([[2.9, 0], [2.9, 0.28], [2.5, 0.42], [1.35, 0.5], [1.1, 1.2], [1.1, 4.4], [2.6, 5.7], [3.5, 6.2], [3.6, 6.5], [3.3, 6.52]], 28), N.pale, 0, 0, 0, { shade: 0.2 }).add(lathe([[3.3, 8], [3.65, 8.1], [3.5, 8.45], [2.2, 9], [0, 9.2]], 28), N.pale); storey(s, 3.25, 6.55, 1.45, rng); for (const [r, y, col] of [[3.66, 6.42, N.cyan], [3.66, 8.12, N.magenta], [2.75, 0.4, N.cyan]] as const) ringAt(s, r, y, col, 0.07);
    beacon(s, 0, 9.1, 0, 1.8, N.cyan); const p = s.out(0, 0, 0); s.c.haze.pool(p.x, p.z, 5, N.cyan, 0.3);
  },
  twins(s, rng) {
    s.add(slab(6, 4.6, 1.8, 0.4), N.slate); for (const [x, z, h, col, n] of [[-1.35, -0.4, 13.2, N.yellow, 7], [1.4, 0.35, 10, N.magenta, 4]] as const) { const q = s.sub(x, 0.4, z), r = 1.45; q.add(lathe([[r, 0], [r, h - 0.7], [r - 0.2, h - 0.2], [r - 0.7, h], [0, h]], 24), N.pale, 0, 0, 0, { shade: 0.22 }); storeys(q, r, 2.5, n, rng); ringAt(q, r - 0.6, h + 0.03, col); }
    for (const y of [4.7, 7.6]) s.add(box(1.6, 0.9, 0.8), N.deep, 0, y, 0, { ry: -0.27 }).lit(box(1.62, 0.36, 0.84), y < 5 ? N.cyan : N.amber, 0, y + 0.05, 0, { ry: -0.27 }); beacon(s, -1.35, 13.6, -0.4, 2, N.yellow); sign(s.sub(-1.35, 9.6, 1.4), 1.1, 4.6, 0, N.yellow, N.magenta, true);
  },
};
/** What each tower needs: its shape, where its door is, and the space the camera must not enter. */
const TOWER = [{ kind: 'drums', y: 0, z: 3, posts: [[3.4, 17.2, 0]] }, { kind: 'spiral', y: 0, z: 2.75, posts: [[3.2, 18.4, 0]] }, { kind: 'mushroom', y: 0.45, z: 1.15, posts: [[4, 9.6, 5], [3.1, 5, 0]] }, { kind: 'twins', y: 0.4, z: 1.75, posts: [[3.3, 15, 0]] }] as const;

/** Things along the streets, by the kind of an obstacle. They take turns, so that neighbours differ. */
export function makers(c: City): Record<string, PropMaker> {
  let tower = 0, planter = 0, block = 0; const home = (o: Obstacle) => Math.atan2(-o.x, 8 - o.z), glow = [N.cyan, N.magenta, N.yellow, N.violet];
  return {
    tower: (_b, o, _s, _r, rng) => { const t = TOWER[tower++ % 4]!, s = c.site(o.x, o.z, home(o)); TOWERS[t.kind]!(s, rng); door(s.sub(0, t.y, t.z)); s.halo(0, 1.6, t.z + 0.5, 1.8, N.amber, 0.5); for (const [r, y1, y0] of t.posts) c.post(o.x, o.z, r, y1, y0); },
    planter: (_b, o, _s, _r, rng) => {
      const s = c.site(o.x, o.z), col = glow[planter++ % 4]!; s.add(lathe([[0.86, 0], [1.08, 0.3], [1.12, 0.56], [0.96, 0.6], [0, 0.6]], 16), N.pale).lit(along(ringLine(0, 0, 1.13, 18), [0, 0.36], [0, 0.48]), col, 0, 0, 0, { to: 'lamp' }); c.haze.pool(o.x, o.z, 2.2, col, 0.32);
      for (let i = 0; i < 4; i++) { const a = i * 2.1 + o.x, q = i ? 0.42 : 0; s.add(ball(1), i % 2 ? N.leaf : N.leafLight, Math.cos(a) * q, 0.9 + (i ? 0 : 0.42), Math.sin(a) * q, { s: i ? 0.46 : 0.56, shade: 0.35, whole: i < 2, to: i > 2 ? 'extra' : 'props' }); } for (let i = 0; i < 6; i++) { const a = rng.next() * 6.28; s.add(ball(0), i % 2 ? '#ffb7dc' : N.yellow, Math.cos(a) * 0.62, 1.05 + rng.next() * 0.5, Math.sin(a) * 0.62, { s: 0.1, shade: 0, to: 'extra' }); }
    },
    light: (_b, o) => { const s = c.site(o.x, o.z, home(o)), p = s.out(0, 0, 1.05); s.add(cyl(0.2, 0.26, 0.22, 8), N.deep, 0, 0.11).add(tube([[0, 0.2, 0], [0, 2.6, -0.12], [0, 3.9, 0.1], [0, 4.4, 0.55]], 0.07, 9, 4), N.pale).lit(hoop(0.52, 0.09, 18, 3), '#dff4ff', 0, 4.4, 1.05, { rx: PI / 2, to: 'lamp' }).halo(0, 4.4, 1.05, 1.7, '#a9d8ff', 0.55); c.haze.pool(p.x, p.z, 3.8, '#8fb8ff', 0.36); },
    palm: (_b, o, _s, r, rng) => {
      const s = c.site(o.x, o.z, r), h = 4.2 + rng.next() * 0.9, bend = 0.5 + rng.next() * 0.5, x = (y: number) => bend * (y / h) ** 2; s.add(cyl(0.42, 0.5, 0.22, 10), N.slate, 0, 0.11); for (let i = 0; i < 6; i++) { const y = ((i + 0.5) / 6) * h; s.add(new THREE.CylinderGeometry(0.17, 0.23, h / 6 + 0.05, 7, 1, true), i % 2 ? '#a5738f' : '#94648a', x(y), y, 0, { rz: -bend * 0.3 * (y / h), whole: true }); }
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 2 * PI, L = 1.9 + (i % 2) * 0.35; for (const f of [1, -1]) s.add(sheet(4, f > 0 ? 2 : 1, (u, v) => { const k = (v - 0.5) * f, w = Math.sin(Math.min(1, u * 1.25 + 0.12) * PI * 0.8) * 0.62, d = 0.12 + u * L, y = h + 0.1 + Math.sin(u * 2.1) * 0.62 - u * u * 1.15 - Math.abs(k) * w * 0.5; return [x(h) + Math.cos(a) * d - Math.sin(a) * k * w, y, Math.sin(a) * d + Math.cos(a) * k * w]; }), i % 2 ? N.leaf : N.leafLight, 0, 0, 0, { shade: 0.3, whole: true }); }
      s.add(ball(1), '#94648a', x(h), h, 0, { s: 0.3 }); for (let i = 0; i < 10; i++) { const y = 0.5 + (i / 10) * (h - 0.6), a = i * 1.5, p = s.out(x(y) + Math.cos(a) * 0.25, y, Math.sin(a) * 0.25); c.bulbs.push({ x: p.x, y: p.y, z: p.z, r: 0.09, color: i % 2 ? N.amber : '#ffd9e8', turn: i / 10 }); } c.haze.pool(o.x, o.z, 2, N.amber, 0.28);
    },
    block: (_b, o) => { const s = c.site(o.x, o.z, home(o)); BLOCKS[block++ % 3]!(s, c, o); },
  };
}
/** Big soft cubes to sit on. */
function cubes(s: Site, c: City, o: Obstacle) { for (const [x, y, z, a, col] of [[-0.62, 0, 0.3, 0.15, N.cyan], [0.62, 0, 0.35, -0.2, N.magenta], [0, 0, -0.75, 0.5, N.violet], [0.02, 0.98, -0.1, 0.75, N.yellow]] as const) s.sub(x, y, z, a).add(slab(0.98, 0.98, 0.2, 0.94, 2), N.pale, 0, 0.02, 0, { whole: true }).lit(band(1.02, 1.02, 0.22, 0.44, 0.54), col, 0, 0, 0, { to: 'lamp' }); c.haze.pool(o.x, o.z, 2.6, N.violet, 0.34); }
/** Two machines with drinks behind a bright front. */
function machines(s: Site, c: City) {
  for (const [x, col, drink] of [[-0.62, N.magenta, N.yellow], [0.62, N.cyan, N.magenta]] as const) { s.add(slab(1.12, 0.95, 0.2, 2.2, 2), N.pale, x, 0, 0).lit(sheet(1, 1, (u, v) => [(u - 0.5) * 0.9, 0.62 + v * 1.4, 0.49]), col, x).lit(band(1.16, 0.99, 0.22, 2.06, 2.15), col, x).add(box(0.7, 0.16, 0.06), N.deep, x, 0.4, 0.48); for (let i = 0; i < 9; i++) s.lit(circle(0.095, 7), i % 4 ? N.white : drink, x + ((i % 3) - 1) * 0.27, 0.92 + Math.floor(i / 3) * 0.42, 0.515, { to: 'spark' }); }
  s.halo(0, 1.4, 0.8, 1.7, N.violet, 0.4); const p = s.out(0, 0, 1.3); c.haze.pool(p.x, p.z, 2.3, N.magenta, 0.4);
}
/** A round bar for juice under a striped umbrella. */
function kiosk(s: Site, c: City, o: Obstacle) {
  s.add(lathe([[1.05, 0], [1.1, 0.9], [1.32, 0.94], [1.32, 1.04], [0.75, 1.05]], 22), N.pale).lit(along(ringLine(0, 0, 1.12, 22), [0, 0.72], [0, 0.82]), N.amber, 0, 0, 0, { to: 'lamp' }).add(cyl(0.07, 0.07, 1.6, 6), N.pale, 0, 1.6);
  for (let i = 0; i < 12; i++) for (const k of [1, -1]) s.add(sheet(1, 2, (u, v) => { const a = ((i + u * k) / 12) * 2 * PI, r = 0.05 + v * 1.42; return [Math.cos(a) * r, 2.78 - v * v * 0.55, Math.sin(a) * r]; }), (i + (k < 0 ? 1 : 0)) % 2 ? N.magenta : N.white, 0, k * 0.01, 0, { shade: 0, whole: true }); s.lit(ball(1), N.yellow, 0, 2.86, 0, { s: 0.17, to: 'lamp' });
  for (let i = 0; i < 5; i++) { const a = 0.5 + i * 0.52, col = [N.yellow, N.magenta, N.leafLight, N.cyan, N.amber][i]!; s.add(cone(0.1, 0.26, 7), N.white, Math.cos(a) * 1.05, 1.17, Math.sin(a) * 1.05, { rx: PI, to: 'extra' }).add(ball(0), col, Math.cos(a) * 1.05, 1.32, Math.sin(a) * 1.05, { s: 0.1, shade: 0, to: 'extra' }); } s.halo(0, 1.7, 0, 1.9, N.amber, 0.4); c.haze.pool(o.x, o.z, 2.8, N.amber, 0.4);
}
const BLOCKS: readonly ((s: Site, c: City, o: Obstacle) => void)[] = [cubes, machines, kiosk];
