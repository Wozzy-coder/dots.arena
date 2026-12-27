import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng } from '../../../shared/rng';
import { land, paintMesh, scenery } from '../kit';
import { venueFrom, type Air, type BuildIsland } from '../view';
import { nearby } from './grade';
import { City, N } from './battle/city';
import { horizon } from './battle/far';
import { bulbs, flags, glowMaterial, gold, reflection, screens, shine, water, wet } from './battle/light';
import { makers } from './battle/things';
import { court, crossing, roads, station, streets } from './battle/town';
import { rail, Train } from './battle/train';
import { arena, CUP, cup, hall, lounge, zone } from './battle/venues';

const DUSK: Air = {
  sky: { top: '#161d66', low: '#cc69ae', glow: '#b0561c', sun: [-0.86, 0.06, 0.3], stars: true }, fog: '#7a62b4', sea: null,
  hemi: { up: '#bcc4ff', down: '#9a78d2', power: 2.1 }, sun: { color: '#ffbcd2', power: 2.1, from: [-52, 66, 46] },
};
/** Broad washes of light on the ground around the places: x, z, radius, colour, strength. */
const WASH = [[-32, -2, 21, '#3f8fd0', 0.5], [30, -10, 25, '#a347b0', 0.5], [0, -28, 17, '#c98a5a', 0.45], [30, 30, 15, '#d08a50', 0.5], [-30, 29, 13, '#7a5fd8', 0.4], [0, 8, 18, '#6a55d0', 0.35], [0, 44, 14, '#3f8fd0', 0.4]] as const;

/** Battle Island: a sports city by the sea, shortly after sunset. */
export const build: BuildIsland = (def) => {
  const root = new THREE.Group(), c = new City(), rng = createRng('battle'), t = { value: 3 }, tone = new THREE.Color(), lines = roads(def);
  const ground = land({ seed: 'battle', a: N.ground, b: N.groundDark, sand: '#d9b0c8', wet: '#9d86bd', beach: 9.4, paint: (x, z, k) => { for (const [wx, wz, r, col, s] of WASH) k.lerp(tone.set(col), s * Math.max(0, 1 - Math.hypot(x - wx, z - wz) / r) ** 1.3); } }); ground.renderOrder = -4; wet(ground.material as THREE.Material, DUSK.sky.low);
  streets(c, lines, [N.cyan, N.magenta, N.yellow, N.white, N.amber, N.violet]); crossing(c, lines); arena(c, venueFrom(def, 'arena')); zone(c, venueFrom(def, 'zone')); hall(c); lounge(c); court(c); station(c); rail(c); scenery(c.props, def, rng, makers(c)); horizon(c, rng);
  const shining = glowMaterial(t), flat = paintMesh(c.flat); flat.renderOrder = -3; wet(flat.material as THREE.Material, DUSK.sky.low); const glow = shine(c.glow, shining), spark = shine(c.spark, shining), mirror = reflection(glow.geometry, t), extra = c.extra.mesh(), fine = c.fine.mesh(), grade = nearby(ground, fine, extra), glass = c.glass.mesh({ cast: false, receive: false, roughness: 0.2 }); Object.assign(glass.material, { transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
  const prize = new THREE.Mesh(mergeGeometries(cup().map((g) => { const x = g.toNonIndexed(); x.deleteAttribute('uv'); return x; })), gold()); prize.position.set(...CUP); prize.scale.setScalar(1.12); prize.castShadow = true; prize.geometry.userData.thin = null; // Its shine follows every curve.
  fine.name = 'fine'; const train = new Train(shining); root.add(water(DUSK.sky, { shallow: '#6fb4f0', deep: '#4a63cc', foam: '#ecd9ff', shine: N.cyan }, t), ground, flat, mirror, c.props.mesh(), fine, extra, glow, spark, shine(c.lamp, shining), glass, c.haze.mesh(), screens(c.screens, t), flags(c.flags, t), bulbs(c.bulbs, t), prize, train.root);
  return {
    root, air: DUSK, tint: { wall: [N.cyan, N.magenta], floor: N.court, trim: N.magenta, accent: N.yellow, dark: N.ink, light: N.white }, shapes: c.shapes,
    shots: {
      home: { x: 0, y: 0, z: 9, theta: 0.12, phi: 0.95, r: 146 }, b_plaza: { x: 0, y: 4.5, z: 8, theta: 0.35, phi: 1.16, r: 36 }, arena: { x: -31.5, y: 0, z: -3, theta: 0.45, phi: 0.74, r: 44 }, zone: { x: 30.5, y: 1, z: -10, theta: 0.1, phi: 0.72, r: 60 },
      trophy: { x: 0, y: 5.5, z: -36, theta: 0.1, phi: 1.24, r: 44 }, lounge: { x: 28, y: 2, z: 29, theta: -2, phi: 1.12, r: 28 }, b_port: { x: 0, y: 4, z: 54, theta: 2.5, phi: 1.24, r: 46 },
    },
    signs: { b_plaza: { y: 15.4 }, arena: { y: 10, z: -18.4 }, zone: { x: 22.5, y: 11, z: -28 }, trophy: { y: 16.4, z: -41 }, lounge: { x: 30.5, y: 6.4, z: 31 }, b_port: { y: 8.2, z: 51.2 } },
    quality: (q) => { grade(q); mirror.visible = spark.visible = q !== 'low'; },
    update: (_t, dt, still) => { if (!still) t.value += dt; train.update(t.value); prize.rotation.y = Math.sin(t.value * 0.4) * 0.7; },
  };
};
