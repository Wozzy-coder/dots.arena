import * as THREE from 'three';
import { ARENA_BOARD, DOME, LOUNGE, ZONE_BOARD } from '../../../../shared/world/land/battle';
import type { Board, Venue } from '../../../../shared/world/terrain';
import { ball, box, cyl, plinth } from '../../kit';
import { N, type City, type Site } from './city';
import { along, area, bow, cap, hoop, lathe, out, panel, rectLine, ringLine, sheet, slab, tube, type Edge, type P3 } from './shapes';
import { door, sign } from './things';
import { paint, ringOf, strip } from './town';

const PI = Math.PI, side = (b: Board) => b.size * b.cell, mix = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
/** A thin rod between two points. */
const rod = (c: City, a: P3, b: P3) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), g = new THREE.CylinderGeometry(0.05, 0.05, d.length(), 4, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); p.add(q).multiplyScalar(0.5); c.spark.add(g, '#9a92dc', p.x, p.y, p.z, { shade: 0 }); };
/** Leans towards the middle of a court and lights it; its lamp grows with it. It throws no shadow on the court. */
function mast(c: City, x: number, z: number, mid: { x: number; z: number }, h: number, color: string) {
  const s = c.site(x, z, Math.atan2(x - mid.x, z - mid.z)), k = h / 10, lean = 2.6 * k; s.add(cyl(0.32, 0.4, 0.3, 12), N.deep, 0, 0.15).lit(tube([[0, 0.2, 0], [0, h * 0.45, -lean * 0.2], [0, h * 0.8, -lean * 0.66], [0, h, -lean]], 0.07 + 0.06 * k, 12, 6), '#bdb6f2', 0, 0, 0, { to: 'lamp', shade: 0.5 });
  const head = s.sub(0, h, -lean, PI, 0.75), w = 1 + 1.3 * k; head.lit(panel(w, w * 0.56, 0.2 + 0.2 * k, 0.2, 2), '#aaa4e6', 0, 0.1, -0.14, { to: 'lamp', shade: 0.2 }).lit(panel(w * 0.87, w * 0.43, 0.12 + 0.2 * k, 0.03, 2), '#e4fcff', 0, 0.1, 0.07, { to: 'lamp' }).halo(0, 0.1, 0.3, w * 1.1, color, 0.45); c.post(x, z, 0.5, h);
}
/** Rings of light where the players of a game stand. */
const pads = (c: City, v: Venue, color: string) => { for (const p of v.players) { strip(c, ringOf(p.x, p.z, 0.78, 20), 0.12, color, true, 0, 0.075); c.haze.pool(p.x, p.z, 1.3, color, 0.3, 0.12); } };

/** Grid Arena: a bright court in a frame of light, low stands in the west and north, four masts and two big screens. */
export function arena(c: City, v: Venue) {
  const b = ARENA_BOARD, x0 = b.x, z0 = b.z, x1 = b.x + side(b), z1 = b.z + side(b), rim = rectLine(x0, z0, x1, z1, 0.02, 1), wide = (d: number) => rectLine(x0 - d, z0 - d, x1 + d, z1 + d, d + 0.4, 5); plinth(c.props, b, N.deep, N.court, 0.78);
  paint(c, area(wide(3.1), rectLine(x0 - 0.7, z0 - 0.7, x1 + 0.7, z1 + 0.7, 0.1, 1)), N.square, 0, 0.03); for (const [p, q] of [[[0.16, 0.06], [0.16, 0.2]], [[0.16, 0.2], [0.38, 0.2]], [[0.38, 0.2], [0.38, 0.06]]] as const) c.lamp.add(along(rim, p, q, true), N.cyan, 0, 0, 0, { shade: 0 });
  c.haze.line(wide(1.5), 2.4, N.cyan, 0.26, 0.13, true); strip(c, wide(3.1), 0.14, N.cyan, true, 0); pads(c, v, N.cyan);
  // the stands: three steps around the corner
  const R = 3, turn = Array.from({ length: 9 }, (_, i) => { const a = PI + (i / 8) * (PI / 2), nx = Math.cos(a), nz = Math.sin(a); return { x: x0 + R + nx * R, z: z0 + R + nz * R, nx, nz }; }), l: Edge[] = [{ x: x0, z: z1 - 0.8, nx: -1, nz: 0 }, ...turn, { x: x1 - 0.8, z: z0, nx: 0, nz: -1 }];
  const steps = [[2.6, 0], [2.6, 0.45], [3.6, 0.45], [3.6, 0.9], [4.6, 0.9], [4.6, 1.35], [5.6, 1.35], [5.6, 2.1], [5.9, 2.1], [5.9, 0]] as const; steps.slice(1).forEach((q, i) => c.props.add(along(l, steps[i]!, q), i % 2 ? N.paleDark : N.slate, 0, 0, 0, { shade: 0 })); for (const e of [l[0]!, l.at(-1)!]) c.props.add(cap(e, steps), N.pale);
  for (const [d, y] of [[2.6, 0.4], [3.6, 0.85], [4.6, 1.3], [5.6, 2.05]] as const) c.lamp.add(along(l, [d - 0.02, y - 0.05], [d - 0.02, y + 0.05]), d > 5 ? N.white : N.cyan, 0, 0, 0, { shade: 0 });
  const seat = box(0.62, 0.16, 0.5); [3.2, 4.2, 5.2].forEach((d, row) => { const p = out(l, d); let k = 0.5; for (let i = 1; i < p.length; i++) { const a = p[i - 1]!, q = p[i]!, len = Math.hypot(q.x - a.x, q.z - a.z), at = (u: number, w: number, t: number) => u + (w - u) * t; for (; k < len; k += 0.98) { const t = k / len, x = at(a.x, q.x, t), z = at(a.z, q.z, t); c.extra.add(seat, mix(mix(N.cyan, N.magenta, Math.min(1, Math.max(0, (x - x0 + (z1 - z)) / 36))), N.slate, 0.3), x, 0.53 + row * 0.45, z, { ry: Math.atan2(at(a.nx, q.nx, t), at(a.nz, q.nz, t)) }); } k -= len; } });
  // the one in front is low, so that nothing covers the court
  for (const [x, z, h] of [[x1 + 0.5, z0 - 0.5, 10], [x0 - 0.5, z0 - 0.5, 10], [x0 - 0.5, z1 + 0.5, 10], [x1 + 0.5, z1 + 0.5, 1.7]] as const) mast(c, x, z, v.center, h, N.cyan);
  for (const [x, z, a, w, h, kind] of [[x0 + 9.5, z0 - 7.4, 0, 10.4, 5, 0], [x0 - 7.6, z0 + 8, PI / 2, 9, 4.6, 1]] as const) { const s = c.site(x, z, a); for (const k of [-w * 0.3, w * 0.3]) s.add(cyl(0.22, 0.3, 4.2, 10), N.pale, k, 2.1, -0.5); sign(s.sub(0, 3.6 + h / 2, 0, 0, -0.16), w, h, kind, N.cyan, N.magenta); if (a) c.block(x - 1.2, x + 1.2, z - w / 2, z + w / 2, 9.4); else c.block(x - w / 2, x + w / 2, z - 1.2, z + 1.2, 9.4); }
  c.block(x0 - 5.9, x0 - 2.5, z0 - 5.9, z1 - 0.7, 2.2); c.block(x0 - 5.9, x1 - 0.7, z0 - 5.9, z0 - 2.5, 2.2);
}

/** Shrinking Zone: a field that seems to lie lower than the ground, and above it a ring-shaped truss that hangs full of light. It rests on the corners of the field, where nobody walks, and throws no shadow on it; a screen stands on it. */
export function zone(c: City, v: Venue) {
  const b = ZONE_BOARD, s = side(b), cx = b.x + s / 2, cz = b.z + s / 2, rim = rectLine(b.x, b.z, b.x + s, b.z + s, 0.02, 2), R = 18.4, H = 7.6; plinth(c.props, b, N.ink, N.field, 0.1);
  paint(c, area(ringOf(cx, cz, 19.6, 72), rectLine(b.x - 0.8, b.z - 0.8, b.x + s + 0.8, b.z + s + 0.8, 0.8, 4)), N.square, 0, 0.03); strip(c, ringOf(cx, cz, 19.4, 72), 0.2, N.magenta, true, 0.24); pads(c, v, N.magenta);
  for (const [p, q, col] of [[[0.02, 0.1], [0.34, 0.42], N.violet], [[0.34, 0.42], [0.58, 0.42], N.pale], [[0.58, 0.42], [0.66, 0], N.slate]] as const) c.props.add(along(rim, p, q, true), col, 0, 0, 0, { shade: 0.1 });
  c.lamp.add(along(rim, [0.38, 0.435], [0.54, 0.435], true), N.magenta, 0, 0, 0, { shade: 0 }); c.haze.line(rectLine(b.x - 1.3, b.z - 1.3, b.x + s + 1.3, b.z + s + 1.3, 1.8, 5), 2.6, N.magenta, 0.28, 0.13, true);
  for (const [r, w, y, col] of [[R, 0.13, H + 0.9, '#d3cdfb'], [R - 0.55, 0.13, H, '#a59de4'], [R + 0.55, 0.13, H, '#b5aeee'], [R, 0.1, H - 0.16, N.magenta]] as const) c.lamp.add(hoop(r, w, 72, 3), col, cx, y, cz, { rx: PI / 2, shade: 0 }); c.haze.line(ringOf(cx, cz, R, 72), 2.2, N.magenta, 0.24, H - 0.1, true);
  for (let i = 0; i < 48; i++) { const a = (i / 48) * 2 * PI, q = ((i + 0.5) / 48) * 2 * PI, at = (r: number, y: number, w: number): P3 => [cx + Math.cos(w) * r, y, cz + Math.sin(w) * r]; for (const r of [R - 0.55, R + 0.55]) { rod(c, at(r, H, a), at(R, H + 0.9, q)); rod(c, at(R, H + 0.9, q), at(r, H, a + (2 * PI) / 48)); } const [x, y, z] = at(R - 0.62, H - 0.2, a); c.bulbs.push({ x, y, z, r: 0.19, color: i % 4 ? '#ff9ccb' : N.white, turn: i / 16 }); }
  for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * 2 * PI, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R, l = i % 2 ? 1.1 : 2.1, col = i % 2 ? N.violet : N.magenta, y = H - 0.5 - l / 2; c.glow.add(new THREE.CylinderGeometry(0.13, 0.13, l, 7, 1, true), col, x, y, z, { shade: 0 }); for (const q of [H - 0.45, y - l / 2]) c.extra.add(cyl(0.16, 0.16, 0.14, 7), N.pale, x, q, z); if (!(i % 2)) c.haze.halo(x, y, z, 1.3, col, 0.3, 1.5).pool(x, z, 2.6, col, 0.26); }
  for (let i = 0; i < 4; i++) for (const k of [-1, 1]) { const d = (i + 0.5) * (PI / 2), leg = (r: number, turn: number, y: number, o = 0): P3 => [cx + Math.cos(d + k * turn) * (r + o), y, cz + Math.sin(d + k * turn) * (r + o)], way = (o: number) => [leg(16.1, 0.01, 0.3, o), leg(16.12, 0.015, 2.4, o), leg(16.7, 0.06, 5, o), leg(R, 0.17, H, o)]; c.lamp.add(tube(way(0), 0.15, 10, 6), '#c3bcf6', 0, 0, 0, { shade: 0.35 }); c.glow.add(tube(way(-0.15), 0.07, 10, 4), N.magenta, 0, 0, 0, { shade: 0 }); if (k > 0) c.props.add(cyl(0.26, 0.32, 0.5, 12), N.slate, ...leg(16.1, 0, 0.3)); }
  const a = (300 * PI) / 180, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R, top = c.site(x, z, -0.42, H + 0.9); for (const k of [-2.7, 2.7]) top.add(cyl(0.12, 0.16, 1.4, 8), N.pale, k, 0.5, -0.3); sign(top.sub(0, 3.5, 0, 0, -0.12), 8.6, 4.4, 2, N.magenta, N.yellow); c.block(x - 4.6, x + 4.6, z - 2.6, z + 2.6, H + 7, H + 0.8);
}

/** A bridge between two houses: a deck, a round roof of glass and a line of light on both sides. */
function bridge(c: City, a: P3, b: P3, lift: number, color: string) {
  const dx = b[0] - a[0], dz = b[2] - a[2], L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L, n = 12, at = (u: number, o: number, y: number): P3 => [a[0] + dx * u + nx * o, a[1] + (b[1] - a[1]) * u + Math.sin(u * PI) * lift + y, a[2] + dz * u + nz * o], add = (p: [number, number], q: [number, number], col: string, to: 'props' | 'lamp' = 'props') => c[to].add(sheet(n, 1, (u, v) => at(u, p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v)), col, 0, 0, 0, { shade: 0 });
  add([-1, 0], [1, 0], N.paleDark); add([1, -0.34], [-1, -0.34], N.slate); add([1, 0], [1, -0.34], N.pale); add([-1, -0.34], [-1, 0], N.pale); add([1.02, -0.1], [1.02, -0.24], color, 'lamp'); add([-1.02, -0.24], [-1.02, -0.1], color, 'lamp');
  c.glass.add(sheet(n, 6, (u, v) => { const [o, y] = bow(0.98, 1.55, 1 - v); return at(u, o, y); }), '#cfeaff', 0, 0, 0, { shade: 0 }); for (let i = 0; i <= 4; i++) c.extra.add(tube(Array.from({ length: 7 }, (_, j): P3 => { const [o, y] = bow(1, 1.57, j / 6); return at(i / 4, o, y); }), 0.06, 8, 4), N.pale, 0, 0, 0, { shade: 0 });
}

/** Champion Hall: shells one behind the other, each higher than the one before, with light between them. In front the steps, above the entrance the place for the cup. */
export function hall(c: City) {
  const s = c.site((DOME.x0 + DOME.x1) / 2, DOME.z0), front = DOME.z1 - DOME.z0, base = 0.88, shells = [[6.4, 6.2, 16.1], [9.4, 8.6, 13], [12.4, 11, 10.4], [15.2, 13.2, 7.6]] as const, glow = [N.yellow, N.magenta, N.violet, N.cyan];
  s.add(slab(31.6, 16.4, 4, base), N.slate, 0, 0, 8.4); for (let i = 0; i < 4; i++) { const y = (base * (i + 1)) / 4 - 0.012, z = front - 2.1 - i * 0.55; s.add(slab(18 - i * 0.7, 4, 0.5, y, 2), N.pale, 0, 0, z).add(slab(3.4, 4.02, 0.02, y + 0.015, 1), N.magenta, 0, 0, z, { shade: 0 }); for (const k of [-1, 1]) s.lit(box(6.6 - i * 0.35, 0.05, 0.05), N.yellow, k * (5.2 - i * 0.18), y - 0.05, z + 2.01, { to: 'lamp' }); }
  shells.forEach(([a, b, z], i) => {
    const last = i === 3, back = last ? 0.4 : shells[i + 1]![2] - 1.6, w = 0.6, n = 16 + i * 4, at = (ra: number, rb: number, zz: number, u: number): P3 => { const [x, y] = bow(ra, rb, u); return [x, base + y, zz]; };
    // ribs in two tones, like a real shell; the last one closes behind
    for (let j = 0; j < n; j++) s.add(sheet(2, last ? 8 : 1, (u, v) => { const k = last ? Math.sin((v * PI) / 2) : 1; return at(a * k, b * k, last ? z - (z - back) * Math.cos((v * PI) / 2) : back + (z - back) * v, (j + u) / n); }), j % 2 ? N.pale : '#d3d1fa', 0, 0, 0, { shade: 0.05 });
    if (last) for (let j = 2; j < n; j += 3) s.lit(sheet(1, 10, (u, v) => { const q = 0.04 + v * 0.96, k = Math.sin((q * PI) / 2); return at((a + 0.03) * k, (b + 0.03) * k, z - (z - back + 0.03) * Math.cos((q * PI) / 2), j / n + ((u - 0.5) * 0.006) / (0.2 + k)); }), N.cyan, 0, 0, 0, { to: 'lamp' });
    s.add(sheet(28, 1, (u, v) => at(a - w * v, b - w * v, z, u)), N.white, 0, 0, 0, { shade: 0 }).lit(sheet(28, 1, (u, v) => at(a - w - 0.28 * v, b - w - 0.28 * v, z - 0.04, u)), glow[i]!).add(sheet(28, 1, (u, v) => at(a - w, b - w, z - v * 1.6, u)), glow[i]!, 0, 0, 0, { shade: 0 });
    const [ia, ib] = i ? shells[i - 1]! : [0, 0]; s.add(sheet(28, 1, (u, v) => at(ia * v + (a - w) * (1 - v), ib * v + (b - w) * (1 - v), z - 1.55, u)), i ? N.deep : N.ink, 0, 0, 0, { shade: 0 });
    if (i) for (let j = 0, m = 9 + i * 4; j <= m; j++) { const p = s.out(...at((ia + a - w) / 2 + 0.1, (ib + b - w) / 2 + 0.1, z - 1.4, 0.03 + 0.94 * (j / m))); c.bulbs.push({ x: p.x, y: p.y, z: p.z, r: 0.22, color: mix(glow[i]!, N.white, 0.45), turn: Math.abs(j / m - 0.5) * 1.6 - i * 0.2 }); }
  });
  // the entrance: bright glass between posts, darker towards the edge
  const d = s.sub(0, base, shells[0][2] - 1.5); for (const [r0, r1, col] of [[0, 0.62, '#ffe3a6'], [0.62, 0.86, '#ffcf80'], [0.86, 1, '#f0a95c']] as const) d.lit(sheet(24, 1, (u, v) => { const [x, y] = bow(5.1 * (r1 + (r0 - r1) * v), 5 * (r1 + (r0 - r1) * v), u); return [x, y, 0]; }), col, 0, 0, 0, { to: 'lamp' });
  for (const x of [-2.6, 0, 2.6]) d.add(box(0.16, x ? 4.2 : 3.3, 0.16), N.pale, x, x ? 2.1 : 1.65, 0.1); d.add(box(7.5, 0.2, 0.22), N.pale, 0, 3.3, 0.1); for (const x of [-0.3, 0.3]) d.add(box(0.07, 0.9, 0.1), N.gold, x, 1.4, 0.2);
  s.halo(0, 2.6, front - 2, 6, N.amber, 0.3, 0.8); c.haze.pool(0, DOME.z1 + 1.5, 9, N.amber, 0.42, 0.13, 5); s.add(lathe([[1.15, 0], [1.05, 0.3], [0.8, 0.42], [0, 0.42]], 24), N.white, 0, base + 6.1, 15);
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) { const x = k * (10.4 + i * 2.1), h = 6.4 - i * 0.5, p = s.out(x + 0.08, h - 0.15, front - 1); s.add(cyl(0.07, 0.1, h, 7), N.pale, x, h / 2, front - 1).add(ball(1), N.gold, x, h + 0.1, front - 1, { s: 0.16 }); c.flags.push({ x: p.x, y: p.y, z: p.z, w: 2, h: 1.3, a: 0, color: [N.cyan, N.magenta, N.violet][i]!, mark: N.white }); }
  bridge(c, [-13.7, 6.4, -43.2], [-22.3, 6.9, -28.4], 0.9, N.cyan); bridge(c, [13.7, 6.4, -43.4], [23.7, 6.6, -34.6], 0.9, N.magenta);
  c.block(DOME.x0, DOME.x1, DOME.z0, DOME.z0 + 7.6, 14.2); c.block(-12.4, 12.4, DOME.z0 + 7, DOME.z0 + 10.4, 12); c.block(-9.4, 9.4, DOME.z0 + 10, DOME.z0 + 13, 9.6); c.block(-6.4, 6.4, DOME.z0 + 12.5, DOME.z0 + 16.6, 12);
}
/** Where the big cup stands: on the first shell, in front of the others. */
export const CUP: P3 = [0, 7.4, DOME.z0 + 15];
/** The cup itself; it turns, so it is a mesh of its own. */
export const cup = () => [lathe([[0, 0], [1, 0], [1.02, 0.22], [0.8, 0.34], [0.34, 0.6], [0.24, 1], [0.42, 1.24], [0.9, 1.5], [1.38, 2.1], [1.58, 2.9], [1.62, 3.5], [1.7, 3.6], [1.6, 3.68], [1.46, 3.6], [1.4, 2.9], [0, 2.7]], 32), ...[-1, 1].map((k) => new THREE.TorusGeometry(0.68, 0.13, 6, 16, PI * 1.25).rotateZ(-PI * 0.62).rotateY(k > 0 ? 0 : PI).translate(k * 1.62, 2.72, 0))];

/** Team Lounge: a pavilion of glass under a roof that lifts its edge towards the road; sofas and warm light inside. */
export function lounge(c: City) {
  const cx = (LOUNGE.x0 + LOUNGE.x1) / 2, cz = (LOUNGE.z0 + LOUNGE.z1) / 2, s = c.site(cx, cz), a = 6.1, b = 4.7, way = Math.atan2(22 - cz, 16 - cx), up = (x: number, z: number) => { const k = (x * Math.cos(way) + z * Math.sin(way)) / a; return 3.7 + 0.5 * k + 0.55 * k * k; }, at = (w: number, r: number, y?: number, g = 1): P3 => { const x = Math.cos(w) * r * (a + g), z = Math.sin(w) * r * (b + g * 0.9); return [x, y ?? up(x, z), z]; };
  s.add(cyl(1, 1, 0.24, 40), N.pale, 0, 0.12, 0, { s: [a + 0.35, 1, b + 0.3] }).add(cyl(1, 1, 0.04, 40), N.wood, 0, 0.26, 0, { s: [a - 0.1, 1, b - 0.1], shade: 0 }); c.lamp.add(along(ringLine(cx, cz, a + 0.36, 40, 0, 2 * PI, b + 0.31), [0, 0.14], [0, 0.22]), N.amber, 0, 0, 0, { shade: 0 }); c.haze.pool(cx, cz, 9.4, N.amber, 0.46, 0.1, 8);
  // the roof: a lens with a round window, seen from above and from below
  const roof = (v: number) => 0.4 + 0.6 * v; s.add(sheet(40, 3, (u, v) => { const [x, y, z] = at(u * 2 * PI, roof(v)); return [x, y + 0.2 * (1 - v * v), z]; }), N.pale, 0, 0, 0, { shade: 0 }).lit(sheet(40, 1, (u, v) => { const [x, y, z] = at(-u * 2 * PI, 1); return [x, y - 0.16 + 0.17 * v, z]; }), N.amber, 0, 0, 0, { to: 'lamp' }); ['#ffd6a0', '#f3b27f', '#dc8f6b'].forEach((col, i) => s.lit(sheet(40, 1, (u, v) => { const [x, y, z] = at(-u * 2 * PI, roof((i + v) / 3)); return [x, y - 0.16, z]; }), col, 0, 0, 0, { to: 'lamp' }));
  s.lit(sheet(32, 3, (u, v) => { const [x, y, z] = at(u * 2 * PI, 0.4 * v); return [x, y + 0.2 + 0.3 * (1 - v * v), z]; }), '#ffd99a', 0, 0, 0, { to: 'lamp' }).lit(sheet(32, 1, (u, v) => { const [x, y, z] = at(-u * 2 * PI, 0.4 * v); return [x, y - 0.16 + 0.3 * (1 - v), z]; }), '#ffe8c2', 0, 0, 0, { to: 'lamp' }); for (let i = 0; i < 4; i++) s.add(tube(Array.from({ length: 7 }, (_, j): P3 => { const v = Math.abs(j / 3 - 1), [x, y, z] = at((i / 4) * PI + (j < 3 ? PI : 0), 0.4 * v); return [x, y + 0.29 + 0.3 * (1 - v * v), z]; }), 0.06, 8, 4), N.pale, 0, 0, 0, { shade: 0 });
  const wall = (w: number, v: number, g = -0.35): P3 => { const [x, , z] = at(w, 1, 0, g); return [x, 0.26 + v * (up(x, z) - 0.44), z]; }, gap = 0.19; c.glass.add(sheet(40, 1, (u, v) => wall(way - gap - u * 2 * (PI - gap), v)), '#bfe4ff', cx, 0, cz, { shade: 0 });
  for (const [w, k] of [[0.9, 0.2], [1.24, 0.07], [2.75, 0.16], [3.02, 0.07], [4.1, 0.2], [4.42, 0.07], [5.5, 0.14]] as const) for (const g of [-0.33, -0.31]) c.glass.add(sheet(2, 1, (u, v) => wall(way - w - u * k - v * 0.22, 0.04 + v * 0.92, g)), N.white, cx, 0, cz, { shade: 0 });
  for (let i = 0; i < 14; i++) { const [x, , z] = at(way + ((i + 0.5) / 14) * 2 * PI, 1, 0, -0.35), h = up(x, z) - 0.4; s.add(cyl(0.06, 0.06, h, 6), N.white, x, h / 2 + 0.25, z); }
  // inside: two round sofas, a table, plants and a big lamp
  for (const [w0, w1, col] of [[0.35, 2.5, N.magenta], [3.5, 5.6, N.cyan]] as const) { const l = ringLine(0, 0, 2.5, 14, w0, w1, 1.9); for (const [p, q, k] of [[[-0.45, 0.28], [-0.45, 0.72], 0.75], [[-0.45, 0.72], [0.12, 0.76], 1], [[0.12, 0.76], [0.2, 1.3], 0.85], [[0.2, 1.3], [0.5, 1.3], 1], [[0.5, 1.3], [0.5, 0.28], 0.7]] as const) s.add(along(l, p, q), mix(N.deep, col, k), 0, 0, 0, { shade: 0 }); for (const e of [l[0]!, l.at(-1)!]) s.add(cap(e, [[-0.45, 0.28], [-0.45, 0.72], [0.12, 0.76], [0.2, 1.3], [0.5, 1.3], [0.5, 0.28]]), col); }
  s.add(cyl(0.95, 0.95, 0.09, 24), N.white, 0, 0.74, 0).add(cyl(0.1, 0.4, 0.46, 12), N.paleDark, 0, 0.5, 0); for (const [x, z, col] of [[-0.35, 0.1, N.yellow], [0.3, -0.3, N.cyan], [0.25, 0.4, N.magenta]] as const) s.lit(cyl(0.09, 0.07, 0.2, 7), col, x, 0.88, z, { to: 'lamp' }); s.lit(ball(2), '#fff0cf', 0, 2.55, 0, { s: [0.62, 0.42, 0.62], to: 'lamp' }).add(cyl(0.02, 0.02, 1, 4), N.pale, 0, 3.4, 0).halo(0, 2.5, 0, 2.6, N.amber, 0.22, 0.8);
  for (const w of [0.02, 3.05]) { const [x, , z] = at(w, 0.72, 0); s.add(cyl(0.36, 0.28, 0.5, 12), N.white, x, 0.5, z); for (let i = 0; i < 4; i++) s.add(ball(1), i % 2 ? N.leaf : N.leafLight, x + Math.cos(i * 1.7) * 0.24, 1 + i * 0.18, z + Math.sin(i * 1.7) * 0.24, { s: 0.36 }); }
  const [dx, , dz] = at(way, 1, 0, -0.1), gate = s.sub(dx, 0.2, dz, Math.atan2(Math.cos(way), Math.sin(way))); door(gate, 2, 2.6, null); strip(c, [gate.out(-0.9, 0, 0.9), gate.out(0.9, 0, 0.9)], 0.16, N.amber); c.block(LOUNGE.x0, LOUNGE.x1, LOUNGE.z0, LOUNGE.z1, 5); smile(s);
}
/** The sign of the lounge: a face on a pole behind the roof, on both sides, so that it smiles at the road and at the station. */
function smile(s: Site) { s.add(cyl(0.09, 0.13, 6, 8), N.pale, 5.8, 3, -4.3); for (const k of [0, 1]) sign(s.sub(5.8 + (k ? -0.13 : 0.13), 7, -4.3 + (k ? -0.15 : 0.15), 0.69 + k * PI), 2.1, 2.1, 6, N.yellow, N.amber); }
