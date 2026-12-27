import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { CAMP, FIRE, MILL, MOOT } from '../../../shared/world/land/kingdom';
import type { Vec } from '../../../shared/world/terrain';
import { terrainOf } from '../../../shared/world/islands';
import { Batch, circle, curve, disc, land, ribbon, scenery, shore, type PropMaker } from '../kit';
import type { Air, BuildIsland, Coast } from '../view';
import { nearby } from './grade';
import { castle } from './kingdom/castle';
import { clouds, doves, fires, smoke } from './kingdom/motion';
import { apple, bush, drywall, fence, field, haystack, meadow, oak, pine, pond, rock, sheep, shoreline, SUN } from './kingdom/nature';
import { camp, fireside, harbour, moot, rowboat, ship } from './kingdom/places';
import { barrel, crate, guildhall, house, lamp, mill, sails, tavern, well, type HouseLook } from './kingdom/village';
import { K, painted, Works } from './kingdom/works';

/** Late afternoon: a low, warm sun from the south-east, honey on the horizon, a calm blue sea. */
const AIR: Air = {
  sky: { top: '#86b6d9', low: '#ffe2ae', glow: '#b9803a', sun: [0.62, 0.3, 0.48] }, fog: '#f3d6a6',
  sea: { near: '#aedacb', deep: '#4d98b8', far: '#f0dcb8', foam: '#fff6e2' },
  hemi: { up: '#d2d6fa', down: '#ecc08f', power: 1.95 }, sun: { color: '#ffcf90', power: 3.75, from: [60, 43, 46] },
};
const COAST: Coast = { r: 63.2, waves: [[2, 1.1, 2.5], [3, 1.7, 0], [5, 0.9, 5.5], [8, 0.5, 1]] };
const HOUSES: HouseLook[] = [
  { w: 4.2, d: 4.1, low: 2.1, up: 2, rise: 3.3, roof: K.brick, wall: K.plaster, shutters: '#4d7f8c', chimney: [1.3, -1.2], smoke: 0.8 },
  { w: 4.4, d: 3.9, low: 2, up: 1.9, rise: 3.2, roof: K.green, wall: K.plasterWarm, shutters: '#a8432f', long: true, dormers: [1.15], chimney: [-1.8, -0.6] },
  { w: 4.1, d: 4.2, low: 2.3, up: 2.2, rise: 3.7, roof: K.slate, wall: K.plaster, shutters: '#b5862f', chimney: [-1.2, -1.4] },
  { w: 4.4, d: 3.9, low: 2, up: 2, rise: 3.3, roof: K.brick, wall: K.plasterRose, shutters: '#4f7a4a', long: true, dormers: [-1.2, 1.2], chimney: [1.75, -0.5], smoke: 0.7 },
  { w: 4.2, d: 4.1, low: 2.1, up: 1.9, rise: 3.4, roof: K.green, wall: K.plaster, shutters: '#a8432f', chimney: [1.2, -1.3], smoke: 0.8 },
  { w: 4.4, d: 3.9, low: 2, up: 1.9, rise: 3.2, roof: K.slate, wall: K.plasterWarm, shutters: '#4d7f8c', long: true, dormers: [1.2], chimney: [-1.7, 0.4] },
];
/** The last steps of a road, from the entry of its venue to where it is needed. */
const DOORSTEPS: [Vec, Vec, number][] = [[{ x: -20, z: 6 }, { x: -26, z: 6 }, 0], [{ x: -28, z: -22 }, { x: -28.4, z: -24.6 }, 0]];
/** Where the roads end, feet have found the rest of the way. */
const TRAILS: [number, number, number, number, number, number][] = [
  [-36.6, 5.4, -39, 3, 0.1, 2.6], [19.6, 5.2, 30, 4, 0.02, 2.6], [30, -22.6, 34.2, -24.6, 0, 2.6],
  [-28.5, -1, -28.4, -19.5, -0.1, 1.9], [-29.5, 12.4, -23.4, 27.6, -0.12, 1.9], [-3, -23, -24.5, -21.4, 0.07, 1.9], [3, -23.4, 14.6, -21.6, -0.1, 1.7], [28.4, 13.4, 16.4, 33, -0.16, 1.9], [-15.4, 34.6, 11.5, 37.6, 0.12, 1.8],
];
const LAWN: [number, number, number, string, number][] = [[-9, -17, 6, '#a9bd5e', 0.7], [11, -20, 5, '#a9bd5e', 0.7], [-20, -8, 7, '#b0c264', 0.6], [-31, -12, 5.5, '#78994a', 0.6], [22, 10.5, 5, '#7f9f4c', 0.5], [-26, 14.6, 5, '#7f9f4c', 0.55], [0, 24, 5.5, '#b0c264', 0.55], [30, 27, 6, '#a9bd5e', 0.55], [45, 2, 6, '#78994a', 0.5], [18, 43, 5.5, '#b6b768', 0.5], [-16, 46, 6, '#b6b768', 0.45], [-2, 34, 6, '#7f9f4c', 0.5], [31, -5, 5, '#b0c264', 0.6], [-45, -26, 7, '#6d8f45', 0.6], [-49, 9, 5, '#7f9f4c', 0.5]];

/** Kingdom Island: a village under a castle in the light of a late golden afternoon. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), rng = createRng('kingdom'), w = new Works(), of = (id: string) => def.venues.find((v) => v.id === id)!, at = (a: number) => shore(COAST, a);
  const patches = [[-42, -26, 17, '#5f8a40'], [28, -44, 15, '#5f8a40'], [-42, 26, 16, '#6b9344'], [44, 24, 15, '#6b9344'], [24, -22, 17, '#b3b659'], [36, -12, 13, '#a9b557'], [-8, 41, 10, '#75994a'], [0, 4, 26, '#a4b860']].map(([x, z, r, c]) => ({ x: x as number, z: z as number, r: r as number, c: new THREE.Color(c as string) })), sand = new THREE.Color('#e4c996');
  const ground = land({ coast: COAST, seed: 'kingdom', a: '#98b657', b: '#80a44d', sand: '#e4c996', wet: '#c3a473', beach: 4.6, paint: (x, z, c) => { for (const p of patches) c.lerp(p.c, 0.75 * Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / p.r)); const south = Math.max(0, (z - 40) / 17) * Math.max(0, 1 - Math.abs(x - 16) / 40), d = Math.hypot(x, z) - 46; c.lerp(sand, Math.min(1, Math.max(0, (d - 2.5) / 6) * south * 2.4)); } }); root.add(ground);
  // --- roads, worn ways and the square with its golden sun
  for (const [a, b, k] of [...def.paths, ...DOORSTEPS]) { const p = curve(a, b, k, k ? Math.max(6, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 2)) : 1); for (const [wd, y, c] of [[3.9, 0.02, '#b59f7c'], [3.2, 0.035, '#d9c59c']] as const) { w.flat.add(ribbon(p, wd, y), c, 0, 0, 0, { shade: 0 }); for (const e of [a, b]) if (Math.hypot(e.x, e.z - 4) > 12 && Math.hypot(e.x + 26, e.z - 6) > 1) w.flat.add(circle(wd / 2, 18), c, e.x, y, e.z, { rx: -Math.PI / 2, shade: 0 }); } }
  for (const [x, z, r, c, al] of LAWN) w.worn.spot(x, z, r, { color: c, alpha: al, y: 0.012, core: 0.5, sx: 1.25 });
  for (const [x0, z0, x1, z1, k, wd] of TRAILS) w.worn.trail(curve({ x: x0, z: z0 }, { x: x1, z: z1 }, k, Math.max(4, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2))), wd, { alpha: wd > 2 ? 0.95 : 0.6 });
  const square = w.site(0, 4), cobbles = new Batch(), tones = ['#bba784', '#d8c7a3', '#c9b48c', '#a99675', '#e0d0ae'], hex = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 6 }, (_, i) => new THREE.Vector3(Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3), 0))).setIndex([0, 1, 2, 0, 2, 3, 0, 3, 5, 3, 4, 5]); hex.computeVertexNormals();
  for (const [r, y, c] of [[13.4, 0.037, '#b59f7c'], [12.9, 0.042, '#cdba97'], [7.1, 0.047, '#b9a27c'], [6.75, 0.052, '#dccaa4']] as const) disc(w.flat, r, y, c, 0, 4);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, L = i % 2 ? 5.4 : 6.6, p = (q: number, r: number) => new THREE.Vector3(Math.sin(q) * r, 0, Math.cos(q) * r), g = new THREE.BufferGeometry().setFromPoints([p(a, L), p(a + 0.19, 2.5), p(a - 0.19, 2.5)]); g.computeVertexNormals(); square.add(g, i % 2 ? '#c3a05e' : '#d19a45', 0, 0.057, 0, { to: 'flat' }); }
  const stone = (x: number, z: number, r: number) => cobbles.add(hex, rng.pick(tones), x, 0.061, z, { s: r, rx: -Math.PI / 2, rz: rng.next() * 6, shade: 0 });
  for (let i = 0; i < 6; i++) { const r = 7.75 + i * 0.94, n = Math.round((r * Math.PI * 2) / 1.12); for (let j = 0; j < n; j++) { const a = ((j + (i % 2) / 2) / n) * Math.PI * 2; stone(Math.cos(a) * r, 4 + Math.sin(a) * r, 0.42 + rng.next() * 0.09); } }
  for (const [a, b, k] of def.paths) { const L = Math.hypot(b.x - a.x, b.z - a.z), p = curve(a, b, k, Math.round(L / 1.15)); p.forEach((q, i) => { const n = p[i + 1] ?? q, m = p[i - 1] ?? q, dx = n.x - m.x, dz = n.z - m.z, l = Math.hypot(dx, dz) || 1; if (Math.hypot(q.x, q.z - 4) < 13) return; for (const t of [-1.2, -0.4, 0.4, 1.2]) if (rng.chance(0.62)) stone(q.x - (dz / l) * (t + rng.next() * 0.2) + rng.next() * 0.3, q.z + (dx / l) * (t + rng.next() * 0.2) + rng.next() * 0.3, 0.26 + rng.next() * 0.16); }); }
  // --- places
  castle(w, rng); tavern(w, rng); fireside(w, of('tavern'), FIRE, rng); guildhall(w, rng); moot(w, of('moot'), MOOT, rng); camp(w, CAMP, rng); well(w, 0, 4, rng); const berth = harbour(w, 22.7, 47.6, 0.73, rng), hub = mill(w, MILL.x, MILL.z, -0.42);
  // --- what the data place: houses, lamps, trees, rocks, barrels
  let n = 0; const grow = oak(w), own: Record<string, PropMaker> = { pine, rock,
    // A tree whose shadow would lie on the map table is still a young one.
    oak: (b, o, s, a, r) => grow(b, o, Math.hypot(o.x - SUN.x * 8 - CAMP.x, o.z - SUN.z * 8 - CAMP.z) < 5 ? 0.74 : s, a, r),
    house: (_, o, _s, a) => { house(w, o.x, o.z, a, HOUSES[n++ % HOUSES.length]!, rng); }, lamp: (_, o) => lamp(w, o.x, o.z, Math.atan2(-o.x, 4 - o.z)), barrel: (_, o) => { const s = w.site(o.x, o.z, rng.next() * 6); barrel(s, -0.12, 0, 0.95); crate(s, 0.42, 0.3, 0.42, 0.4); w.soft.spot(o.x, o.z, 1.1, { alpha: 0.36 }); } };
  scenery(w.solid, def, rng, own); for (const o of def.obstacles) if (o.kind === 'pine' || o.kind === 'rock') w.soft.spot(o.x, o.z, 2.2, { alpha: 0.38 });
  // --- farmland, garden and pond, where no way leads through
  field(w, { x: 27.6, z: -14.6, a: 0.41, w: 9.6, d: 6.2, crop: 'wheat', open: [3] }, rng); field(w, { x: 22.4, z: -29.6, a: 0.41, w: 8.6, d: 6.4, crop: 'cabbage', open: [2] }, rng); field(w, { x: 38.6, z: -16.4, a: 0.41, w: 7, d: 6, crop: 'soil' }, rng); field(w, { x: 33.6, z: 19.4, a: -0.34, w: 7.6, d: 5.6, crop: 'lavender', open: [3] }, rng);
  for (const [x, z, k] of [[28, -36.4, 1.15], [31.2, -38.2, 0.95], [40.6, -36, 1.05]] as const) haystack(w, x, z, k); pond(w, 32.8, 29, 3.4, rng);
  fence(w, [{ x: 42.5, z: -31 }, { x: 47.6, z: -31.6 }, { x: 52, z: -20.5 }, { x: 50.8, z: -13 }, { x: 46.6, z: -12.4 }]); for (const [x, z, a] of [[47.6, -27.8, 0.7], [49.2, -23.4, 2.4], [46.6, -21.4, -1.2], [48.6, -16.4, 3.6]] as const) { sheep(w.site(x, z, a)); w.hint.spot(x, z, 0.9, { alpha: 0.34 }); }
  drywall(w, { x: -52, z: -8 }, { x: -44.5, z: -14 }, rng); drywall(w, { x: -44.5, z: -14 }, { x: -38, z: -15.4 }, rng); for (const [x, z, s] of [[-49.4, -5.6, 1], [-42.6, -9.4, 1.1], [-38.4, -11.6, 0.95], [-39.6, -7.4, 0.85]] as const) apple(w, x, z, s, rng);
  // --- coast, flowers
  rowboat(w, 6.4, 56.4, 2.2);
  const harbourAt = Math.atan2(54, 29); shoreline(w, at, rng, (a) => Math.abs(Math.atan2(Math.sin(a - harbourAt), Math.cos(a - harbourAt))) < 0.17);
  const terrain = terrainOf(def.id), ways = [...def.paths.flatMap(([a, b, k]) => curve(a, b, k, 14)), ...TRAILS.flatMap(([a, b, c, d, k]) => curve({ x: a, z: b }, { x: c, z: d }, k, 9))], built = [[27.6, -14.6, 6.6], [22.4, -29.6, 6.2], [38.6, -16.4, 5.4], [33.6, 19.4, 5.6], [32.8, 29, 4.6]] as const, free = (x: number, z: number) => terrain.isWalkable(x, z) && Math.hypot(x, z - 4) > 14 && !ways.some((p) => Math.hypot(p.x - x, p.z - z) < 2.3) && !built.some(([fx, fz, r]) => Math.hypot(fx - x, fz - z) < r) && !w.shapes.some((s) => s.k === 'post' && Math.hypot(s.x - x, s.z - z) < s.r + 0.7) && !def.venues.some((v) => v.kind !== 'plaza' && Math.hypot(v.facing.x - x, v.facing.z - z) < v.radius * 0.6);
  for (const [x, z, s] of [[-37, -20, 1], [-48, -1.6, 0.9], [18, -7, 0.8], [30, 13.6, 0.9], [44, 18, 1.1], [-27, 20, 0.8], [-45, 33, 1], [-17, 43, 0.9], [2, 38, 0.8], [-20, -36, 1], [17.5, -40, 1]] as const) if (free(x, z)) bush(w, x, z, s, rng); meadow(w, free, rng, 34, 70);
  // --- one mesh for everything of a kind
  const solid = w.solid.mesh(), fine = w.fine.mesh(), deco = w.deco.mesh({ cast: false }), glow = w.glow.mesh({ cast: false, receive: false }), stones = painted(cobbles, -2), cloth = w.cloth.mesh(), flat = painted(w.flat, -3), soft = w.soft.mesh(), hint = w.hint.mesh(), worn = w.worn.mesh(); glow.material.dispose(); (glow as THREE.Mesh).material = new THREE.MeshBasicMaterial({ vertexColors: true });
  /* what moves is one mesh, with its windows and lanterns painted on */ const loose = (draw: (x: Works) => void) => { const x = new Works(), all = new Batch(); Object.assign(x, { solid: all, deco: all, glow: all }); draw(x); const m = x.solid.mesh(); m.matrixAutoUpdate = true; m.rotation.order = 'YXZ'; return m; }, wheel = loose((x) => sails(x.site(0, 0))), boat = loose((x) => ship(x.site(0, 0))); wheel.position.copy(hub); wheel.rotation.y = -0.42; boat.position.copy(berth); boat.rotation.y = 0.79;
  const fire = fires(w.fires), smog = smoke(w.smoke), birds = doves(-1, 25, -42), sky = clouds(rng), grade = nearby(ground, [fine]), all = { worn, flat, stones, soft, hint, solid, fine, deco, glow, cloth, fire: fire.mesh, smoke: smog.mesh, birds: birds.mesh, clouds: sky.mesh, wheel, boat }; for (const [name, m] of Object.entries(all)) { m.name = name; root.add(m); } let begun = false;
  return {
    root, air: AIR, coast: COAST, shapes: w.shapes, tint: { wall: ['#8a9a4f', '#a8674a'], floor: '#e2d2ac', trim: '#a8402f', accent: K.gold, dark: K.ink, light: K.cream },
    shots: {
      home: { x: 1, y: 1, z: 4.4, theta: 0.16, phi: 0.98, r: 151 }, k_square: { x: 0, y: 1.8, z: 1, theta: -0.14, phi: 1.14, r: 33 }, tavern: { x: -34.6, y: 3, z: 5, theta: 1.2, phi: 1.15, r: 30 }, moot: { x: 34.6, y: 3, z: 4, theta: -1.25, phi: 1.21, r: 30 },
      castle: { x: 0, y: 10, z: -31, theta: 0.14, phi: 1.25, r: 49 }, guildhall: { x: -28.5, y: 4.2, z: -27, theta: 0.42, phi: 1.2, r: 29 }, camp: { x: -22, y: 1.5, z: 32.6, theta: 2.2, phi: 1.1, r: 24 }, k_port: { x: 21.8, y: 2.6, z: 45.6, theta: 1.72, phi: 1.17, r: 36 },
    },
    signs: { tavern: { x: -42, y: 11 }, castle: { z: -28.5, y: 11.4 }, guildhall: { y: 11.6 }, moot: { y: 6.4 }, k_square: { y: 5.8 }, camp: { y: 5 }, k_port: { x: 22, z: 47, y: 10 } },
    quality: (q) => { const more = q !== 'low'; grade(q); fire.sparks(more); for (const m of [deco, hint, worn, stones, smog.mesh, sky.mesh, birds.mesh]) m.visible = more; },
    update(t, _dt, still) {
      if (still && begun) return; begun = true; const k = still ? 3 : t; w.cloth.time.value = k; wheel.rotation.z = k * 0.32; fire.update(k); smog.update(k); birds.update(k); sky.update(k);
      boat.position.y = berth.y - 0.62 + Math.sin(k * 0.9) * 0.09; boat.rotation.z = Math.sin(k * 0.7 + 1) * 0.045; boat.rotation.x = Math.sin(k * 0.6) * 0.02;
    },
  };
};
