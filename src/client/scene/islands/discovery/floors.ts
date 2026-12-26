import * as THREE from 'three';
import type { Batch } from '../../batch';
import type { Vec } from '../../../../shared/world/terrain';
import { band, D, deg, disc, patch, polar } from './parts';

/** Inlays in the ground. They are painted one over the other, so nothing here has a height that matters. */
const Y = 0.05, line = (g: Batch, a: Vec, b: Vec, w: number, c: string) => { const l = Math.hypot(b.x - a.x, b.z - a.z), u = ((b.z - a.z) / l) * w / 2, v = ((b.x - a.x) / l) * w / 2; g.add(patch([{ x: a.x - u, z: a.z + v }, { x: b.x - u, z: b.z + v }, { x: b.x + u, z: b.z - v }, { x: a.x + u, z: a.z - v }]), c, 0, Y, 0, { shade: 0 }); };
/** A star with four long and four short points. */
const star = (g: Batch, c: Vec, r: number, color: string) => { for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, k = i % 2 ? 0.55 : 1; g.add(patch([c, polar(r * 0.3, a - 0.393, c), polar(r * k, a, c), polar(r * 0.3, a + 0.393, c)]), color, 0, Y, 0, { shade: 0 }); } };

/** Signs without letters, one where each venue begins: a stopwatch, a labyrinth, a pair of rings, a gear. */
const EMBLEMS = {
  track: (g: Batch, c: Vec) => { band(g, c, 0.72, 0.94, Y, D.copper, 24); g.add(new THREE.PlaneGeometry(0.34, 0.3), D.copper, c.x, Y, c.z - 1.06, { rx: -Math.PI / 2, shade: 0 }); line(g, c, polar(0.52, deg(-52), c), 0.16, D.ink); disc(g, c, 0.14, Y, D.ink, 12); },
  hedge: (g: Batch, c: Vec) => { [[0.95, -60, 250], [0.64, 120, 430], [0.33, -60, 250]].forEach(([r, a0, a1]) => band(g, c, r! - 0.17, r!, Y, D.leafDark, 20, deg(a0!), deg(a1!))); },
  twin: (g: Batch, c: Vec) => { for (const [u, k] of [[-0.36, D.leaf], [0.36, D.violet]] as const) band(g, { x: c.x + u, z: c.z }, 0.42, 0.62, Y, k, 22); band(g, { x: c.x - 0.36, z: c.z }, 0.42, 0.62, Y, D.leaf, 5, deg(-70), deg(5)); },
  lab: (g: Batch, c: Vec) => { band(g, c, 0.36, 0.72, Y, D.copper, 24); for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; g.add(patch([polar(0.7, a - 0.2, c), polar(0.96, a - 0.13, c), polar(0.96, a + 0.13, c), polar(0.7, a + 0.2, c)]), D.copper, 0, Y, 0, { shade: 0 }); } },
};
export function emblem(g: Batch, kind: keyof typeof EMBLEMS, c: Vec) { disc(g, c, 1.42, Y, D.white, 24); band(g, c, 1.24, 1.32, Y, D.sky, 24); EMBLEMS[kind](g, c); }

/** Star pictures of this island's own sky: places as [distance, degrees] around the middle, and which ones belong together. */
const SKY: { stars: readonly (readonly [number, number])[]; lines: readonly (readonly [number, number])[] }[] = [
  { stars: [[7.6, 8], [6.4, 16], [5.2, 10], [4.6, 26], [6.0, 34], [7.4, 30]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1], [4, 5]] },
  { stars: [[7.8, 62], [6.9, 72], [5.8, 66], [4.7, 76], [5.4, 92], [6.6, 98]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] },
  { stars: [[7.7, 126], [6.5, 122], [5.1, 118], [5.6, 138], [7.1, 146], [4.7, 150]], lines: [[0, 1], [1, 2], [1, 3], [3, 4], [3, 5]] },
  { stars: [[7.5, 178], [6.3, 184], [5.0, 178], [4.8, 200], [6.2, 206], [7.7, 200]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]] },
  { stars: [[7.6, 238], [6.6, 230], [5.2, 236], [4.7, 254], [5.9, 262], [7.4, 268]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] },
  { stars: [[7.7, 304], [6.4, 298], [5.3, 306], [4.7, 290], [5.6, 324]], lines: [[0, 1], [1, 2], [2, 3], [2, 4]] },
];
/** The place under the tower is a map of the night sky, big enough to be read from the deck. */
export function starFloor(g: Batch, c: Vec) {
  disc(g, c, 9, Y, D.white, 44); disc(g, c, 8.65, Y, '#5a92d8', 44); band(g, c, 8.2, 8.28, Y, '#a9cff5', 44);
  for (const { stars, lines } of SKY) { const p = stars.map(([r, a]) => polar(r, deg(a), c)); for (const [i, j] of lines) line(g, p[i]!, p[j]!, 0.07, '#a9cff5'); p.forEach((q, i) => (i === 1 ? star(g, q, 0.42, '#ffe08a') : disc(g, q, i % 2 ? 0.13 : 0.2, Y, '#ffffff', 8))); }
  disc(g, c, 3.75, Y, D.white, 36); disc(g, c, 3.5, Y, D.gravel, 36); band(g, c, 3.2, 3.28, Y, D.copper, 36);
}
/** The place at the dock: rings on water after a drop has fallen. */
export function rippleFloor(g: Batch, c: Vec) { disc(g, c, 7.6, Y, D.white, 44); [[6.75, 0.3], [5.45, 0.42], [4.05, 0.56], [2.5, 0.72]].forEach(([r, w], i) => band(g, c, r! - w!, r!, Y, i % 2 ? '#bfe5f9' : D.sky, 40)); disc(g, c, 0.7, Y, D.copper, 16); }
/** The place in front of the laboratory: one big gear with the machine in its middle. */
export function gearFloor(g: Batch, c: Vec) { band(g, c, 5.3, 5.62, Y, D.sky, 48); for (let i = 0; i < 20; i++) { const a = ((i + 0.5) / 20) * Math.PI * 2; g.add(patch([polar(5.58, a - 0.075, c), polar(6.15, a - 0.055, c), polar(6.15, a + 0.055, c), polar(5.58, a + 0.075, c)]), D.sky, 0, Y, 0, { shade: 0 }); } }
