import * as THREE from 'three';
import { createRng } from '../../../shared/rng';
import { HEDGE_BOARD, TWIN_BOARDS } from '../../../shared/world/land/discovery';
import type { Vec, Venue } from '../../../shared/world/terrain';
import { Batch, curve, paintMesh, ribbon, scenery } from '../kit';
import { venueFrom, type Air, type BuildIsland, type Coast } from '../view';
import { course } from './discovery/course';
import { dial } from './discovery/dial';
import { emblem } from './discovery/floors';
import { bed, lavender, lookout, mount, parterre, plants } from './discovery/garden';
import { engine, lab } from './discovery/lab';
import { band, D, deg, DIAL, disc, lit, polar, type Layers } from './discovery/parts';
import { beach, clouds, dock, flow, hours, kites, raked, windmills } from './discovery/shore';
import { starTable, tower } from './discovery/tower';
import { Graded, nearby } from './grade';

/** A circle around the sundial with twelve gentle waves, one for every hour. */
const SHORE: Coast = { r: 61, waves: [[1, 2, Math.PI], [12, 0.55, 0]] };
const MORNING: Air = {
  sky: { top: '#86c9f7', low: '#f3fbff', glow: '#6e5f40', sun: [-0.62, 0.5, 0.45] }, fog: '#e0f2fb', sea: { near: '#c2f4f3', deep: '#64bfeb', far: '#c9e9f8', foam: '#ffffff' },
  hemi: { up: '#e9f5ff', down: '#dbe6c4', power: 1.7 }, sun: { color: '#fff2dc', power: 2.45, from: [-50, 62, 48] },
};
const LAWN = 51.5, ORBITS = [19, 23.5, 28.5, 34, 40, 46, LAWN];

/** Discovery Island: a research garden in clear morning light. Everything is round and exact and laid out around the sundial, like planets around a sun. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), small = new Batch(), props = new Graded(small, 1.2), L: Layers = { root, ground: new Batch(), props, deco: new Batch(), glass: new Batch(), glow: new Batch(), shapes: [], moves: [], extras: [] }, { ground: g, deco } = L, rng = createRng('discovery'), at = (id: string): Venue => venueFrom(def, id);
  const soil = beach(SHORE); root.add(soil);
  // --- the lawn, mown in circles, with a kerb and a mark for every hour
  ORBITS.forEach((r, i) => band(g, DIAL, i ? ORBITS[i - 1]! : 0, r, 0.01, i % 2 ? D.lawnDark : D.lawn, 60)); band(g, DIAL, LAWN, LAWN + 0.6, 0.012, D.white, 72);
  for (let i = 0; i < 12; i++) { const p = polar(LAWN + 0.3, deg(i * 30)); disc(g, p, i % 3 ? 0.9 : 1.3, 0.014, D.white, 18); disc(g, p, i % 3 ? 0.6 : 0.95, 0.016, i % 3 ? D.sky : D.copper, 18); }
  // --- water: a ring around the dial, fed from two of the glass houses
  const houses = def.obstacles.filter((o) => o.kind === 'dome'), rill = (a: Vec, b: Vec) => { for (const [w, c] of [[1.15, D.white], [0.7, D.water]] as const) g.add(ribbon([a, b], w, 0.015), c, 0, 0, 0, { shade: 0 }); };
  for (const h of houses) { band(g, h, 3.4, 5.05, 0.014, D.white, 32); band(g, h, 3.4, 4.75, 0.016, D.water, 32); } const rills = houses.slice(0, 2).map((h) => { const a = Math.atan2(h.z - DIAL.z, h.x - DIAL.x); return [polar(-4.6, a, h), polar(13.8, a)] as const; }); for (const r of rills) rill(...r); flow(L, rills);
  band(g, DIAL, 13, 14.55, 0.017, D.white, 60); band(g, DIAL, 13.2, 14.3, 0.018, D.water, 60);
  // --- gravel: a place to stand at every venue, and the roads that lead there
  const lane = (pts: readonly Vec[], w: number, y: number, c: string) => { g.add(ribbon([...pts], w, y), c, 0, 0, 0, { shade: 0 }); for (const e of [pts[0]!, pts.at(-1)!]) disc(g, e, w / 2, y, c, w > 4 ? 26 : 14); }, roads = [...def.paths.map(([a, b, k]) => curve(a, b, k, 14)), [at('lab').entry, { x: 0, z: -24 }]];
  const courts = [[[{ x: -42.6, z: 1 }, { x: -25.4, z: 1 }], 5.4], [[{ x: 19.4, z: -19.2 }, { x: 19.4, z: -4 }], 6], [[{ x: -16, z: 19 }, { x: 9.6, z: 19 }], 7.2]] as const;
  for (const [p, w] of courts) lane(p, w + 0.6, 0.02, D.white); for (const p of roads) lane(p, 3.8, 0.021, D.white);
  for (const [p, w] of courts) { lane(p, w, 0.03, D.gravel); lane(p, w - 0.9, 0.031, D.sky); lane(p, w - 1.1, 0.032, D.gravel); } for (const p of roads) lane(p, 3.2, 0.034, D.gravel);
  for (const [id, colors] of [['track', [D.sky, D.copper]], ['hedge', [D.leaf]], ['twin', [D.leaf, D.violet]]] as const) at(id).players.forEach((p, i) => { disc(g, p, 0.46, 0.04, D.white, 18); disc(g, p, 0.34, 0.041, colors[i % colors.length]!, 16); });
  dial(L); lab(L); engine(L, at('lab')); tower(L, at('tower')); starTable(L, at('tower')); course(L); dock(L, { x: 39, z: 40 }, { x: 46, z: 47 }); for (const id of ['track', 'hedge', 'twin', 'lab'] as const) emblem(g, id, at(id).entry);
  // --- mazes, and balconies to look into them
  parterre(L, HEDGE_BOARD, 'west', D.violet); TWIN_BOARDS.forEach((b, i) => parterre(L, b, 'south', i ? D.sky : D.violet)); lookout(L, { x: 34, z: -28 }, deg(200), { x: 34, z: -12 }); lookout(L, { x: -35.4, z: -18.6 }, deg(165), { x: -35.4, z: -8 });
  // --- the quiet corners, where no way leads: lavender, round beds, a hill, kites on the beach
  lavender(deco, [[44, 214, 226], [46, 213, 227], [48, 212, 228], [45, 312, 324], [47, 310, 325], [49, 308, 325]]);
  for (const [x, z, r, bloom, crown] of [[-17.2, -44.5, 2.6, D.violet, D.leafLight], [16.6, -45.4, 2.3, '#ff9db4', D.leafLight]] as const) bed(L, { x, z }, r, bloom, crown);
  mount(L, { x: -35, z: 28 }, 5.4, 3.3); kites(L, polar(55.3, deg(230))); windmills(L, [[62, -44, 13, -0.5], [73, -30, 15, -0.35], [55, -61, 14.5, -0.6]]); hours(L, 66.5); raked(L, [[100, 2.4], [152, 2], [262, 2.3], [335, 2.2]]);
  scenery(props, def, rng, plants(L, def));
  clouds(L, rng); const fine = small.mesh(), extra = deco.mesh(), grade = nearby(soil, fine, extra), paint = paintMesh(g), glass = L.glass.mesh({ cast: false, receive: false, roughness: 0.12 }), pane = glass.material as THREE.MeshStandardMaterial;
  // Painted one over the other without writing depth: nothing flickers, however far away the camera is.
  (paint.material as THREE.Material).depthWrite = false; soil.renderOrder = -2; paint.renderOrder = -1; Object.assign(pane, { transparent: true, depthWrite: false });
  // Glass is clear in front, shines at its edge, and mirrors the sun as one soft patch.
  pane.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    float rim = 1. - abs(dot(normalize(normal), normalize(vViewPosition))), sun = dot(inverseTransformDirection(normal, viewMatrix), vec3(-.54, .67, .51)), shine = smoothstep(.93, .955, sun) * (1. - smoothstep(.984, .99, sun) * .75);
    diffuseColor.a = min(.9, mix(.17, .8, rim * rim) + shine * .5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), max(rim * .5, shine));`); };
  fine.name = 'fine'; root.add(paint, props.mesh(), fine, extra, ...L.extras, glass, lit(L.glow)); for (const m of L.moves) m(0);
  return {
    root, air: MORNING, coast: SHORE, shapes: L.shapes, tint: { wall: ['#58b56f', '#9486e6'], floor: D.gravel, trim: D.copper, accent: D.gold, dark: D.ink, light: '#ffffff' },
    shots: {
      home: { x: 1, y: 0, z: 4, theta: 0.2, phi: 0.95, r: 139 }, d_plaza: { x: 0, y: 2.6, z: -2, theta: 0.4, phi: 1.14, r: 33 }, track: { x: -4, y: 0, z: 35, theta: 0, phi: 0.92, r: 60 }, hedge: { x: 34, y: 0, z: -12, theta: 0, phi: 0.42, r: 40 }, twin: { x: -35.4, y: 0, z: -7.4, theta: 0, phi: 0.5, r: 36 },
      lab: { x: 0, y: 3.2, z: -31.5, theta: 0.22, phi: 1.16, r: 30 }, tower: { x: 35.6, y: 6.1, z: 12, theta: -1.0, phi: 1.26, r: 39 }, d_port: { x: 39.6, y: 0.6, z: 40, theta: 0.42, phi: 1.08, r: 34 },
    },
    signs: { d_plaza: { y: 9.6 }, track: { y: 5.2 }, hedge: { z: -23, y: 3 }, twin: { x: -35.4, z: -14, y: 3 }, lab: { y: 14.6, z: -43 }, tower: { y: 18.6 }, d_port: { x: 41, z: 42, y: 4 } },
    quality: (q) => { grade(q); for (const o of L.extras) o.visible = q !== 'low'; },
    update: (t, _dt, still) => { if (!still) for (const m of L.moves) m(t); },
  };
};
