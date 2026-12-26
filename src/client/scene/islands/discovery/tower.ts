import * as THREE from 'three';
import { TOWER } from '../../../../shared/world/land/discovery';
import type { Vec, Venue } from '../../../../shared/world/terrain';
import { ball, Batch, box, cyl } from '../../kit';
import { starFloor } from './floors';
import { arched, band, belt, D, disc, hoop, patch, polar, towards, tube, turned, type Layers, type V3 } from './parts';

const DECK = 11.8;
/** Middle of the ring the players stand in. */
const circle = (v: Venue): Vec => ({ x: v.players.reduce((s, p) => s + p.x, 0) / v.players.length, z: v.players.reduce((s, p) => s + p.z, 0) / v.players.length });

/** The observation tower: a slim shaft, a stair that winds up around it, a deck, and a dome that follows the stars. */
export function tower(L: Layers, v: Venue) {
  const { props: b, deco, glow } = L, { x, z } = TOWER, mid = circle(v), a0 = Math.atan2(mid.z - z, mid.x - x);
  b.add(turned([[TOWER.r, 0], [TOWER.r, 0.22], [3.9, 0.22], [3.9, 0.42], [0, 0.42]], 36), D.stone, x, 0, z).add(turned([[1.95, 0.4], [1.62, 1.1], [1.4, 3.6], [1.28, 8], [1.3, 10.2]], 20, true), D.white, x, 0, z, { shade: 0.1 }).add(turned([[1.3, 10.1], [1.7, 10.75], [3.1, 11.5], [3.75, DECK]], 28, true), D.blue, x, 0, z, { shade: 0.2 }).add(turned([[3.75, DECK], [3.98, DECK], [3.98, DECK + 0.3], [0, DECK + 0.3]], 34), D.white, x, 0, z, { shade: 0 }).add(belt(4.01, DECK + 0.09, 0.12, 34), D.copper, x, 0, z, { shade: 0 });
  for (const y of [3.4, 6.2, 9]) deco.add(belt(1.36 + (9 - y) * 0.022, y - 0.09, 0.18, 20), D.sky, x, 0, z, { shade: 0 });
  // the stair, from beside the lower door up to the upper one, right under the deck
  const n = 44, turns = 2.738, rise = 8.6 / n, ang = (k: number) => a0 + 0.55 + (k / n) * turns * Math.PI * 2, rail: V3[] = [], edge: V3[] = [];
  for (let k = 0; k < n; k++) { const a = ang(k), p = polar(2.02, a, TOWER), y = 0.58 + k * rise, q = polar(2.66, a, TOWER), e = polar(2.6, a, TOWER); b.add(box(1.36, 0.1, 0.62), k % 2 ? D.white : D.stone, p.x, y, p.z, { ry: -a, shade: 0 }); rail.push([q.x, y + 0.95, q.z]); edge.push([e.x, y - 0.05, e.z]); if (k % 3 === 0) deco.add(cyl(0.025, 0.025, 0.95, 3), D.copper, q.x, y + 0.47, q.z); }
  const end = ang(n + 0.35), sill = 0.58 + n * rise, land = polar(1.95, end, TOWER); for (const a of [end - 0.15, end + 0.36]) { const q = polar(2.72, a, TOWER); rail.push([q.x, sill + 0.95, q.z]); deco.add(cyl(0.025, 0.025, 0.95, 3), D.copper, q.x, sill + 0.47, q.z); }
  deco.add(tube(rail, 0.055, 68, 4), D.copper); b.add(tube(edge, 0.09, 60, 4), D.sky).add(box(1.7, 0.12, 2.1), D.white, land.x, sill - 0.01, land.z, { ry: -end, shade: 0 });
  for (const [a, r, y, w, h, d] of [[a0, 1.62, 0.4, 1.3, 2.3, 0.7], [end, 1.3, sill + 0.05, 1.05, 1.75, 0.6]] as const) { const q = polar(r, a, TOWER), ry = Math.PI / 2 - a; b.add(arched(w, h, d, 6), D.white, q.x, y, q.z, { ry }).add(arched(w - 0.32, h - 0.28, d + 0.08, 6), D.blue, q.x, y, q.z, { ry }); }
  // deck and observatory
  deco.add(hoop(3.8, 0.06, 34, 4), D.copper, x, DECK + 1.3, z); for (let k = 0; k < 16; k++) { const p = polar(3.8, (k / 16) * Math.PI * 2, TOWER); deco.add(cyl(0.035, 0.035, 1, 4), D.white, p.x, DECK + 0.8, p.z); }
  b.add(turned([[2.35, DECK + 0.3], [2.35, DECK + 0.8]], 28), D.white, x, 0, z).add(turned([[2.32, DECK + 0.8], [2.32, DECK + 1.62]], 28), D.window, x, 0, z, { shade: 0.3 }).add(turned([[2.35, DECK + 1.62], [2.35, DECK + 1.9], [2.55, DECK + 1.95], [2.55, DECK + 2.2], [0, DECK + 2.2]], 28), D.white, x, 0, z); for (let k = 0; k < 12; k++) { const p = polar(2.33, k * 0.5236, TOWER); deco.add(box(0.12, 0.84, 0.12), D.white, p.x, DECK + 1.2, p.z, { ry: -k * 0.5236, shade: 0 }); }
  const top = new Batch().add(new THREE.SphereGeometry(2.42, 26, 7, 0, Math.PI * 2, 0, Math.PI / 2), D.copper, 0, 0, 0, { shade: 0.2 }).add(new THREE.SphereGeometry(2.46, 3, 9, Math.PI / 2 - 0.24, 0.48, 0, Math.PI * 0.47), D.ink, 0, 0, 0, { shade: 0 }); for (const s of [-1, 1]) top.add(new THREE.TorusGeometry(2.45, 0.08, 3, 11, Math.PI * 0.47), D.white, 0, 0, 0, { ry: -Math.PI / 2 + s * 0.24, shade: 0 });
  top.add(cyl(0.46, 0.4, 2.7, 14), D.white, 0, 1.55, 1.75, { rx: 0.85, shade: 0.1 }).add(cyl(0.53, 0.53, 0.32, 14), D.copper, 0, 2.42, 2.74, { rx: 0.85, shade: 0 }).add(new THREE.CircleGeometry(0.44, 14).rotateX(-Math.PI / 2), '#bfeaff', 0, 2.53, 2.87, { rx: 0.85, shade: 0 }).add(belt(0.47, -0.06, 0.12, 14), D.copper, 0, 1.75, 1.98, { rx: 0.85, shade: 0 });
  const dome = top.mesh(); dome.matrixAutoUpdate = true; dome.position.set(x, DECK + 2.2, z); L.root.add(dome); L.moves.push((t) => { dome.rotation.y = -1.1 + Math.sin(t * 0.045) * 1.6; }); b.add(cyl(0.02, 0.05, 1.4, 4), D.white, x, DECK + 5.1, z); glow.add(ball(0), '#ff8f70', x, DECK + 5.85, z, { s: 0.15, shade: 0 });
  L.shapes.push({ k: 'post', x, z, r: 2.8, y0: 0, y1: 10.6 }, { k: 'post', x, z, r: 4.2, y0: 10.6, y1: DECK + 1.6 }, { k: 'ball', x, y: DECK + 2.4, z, r: 3.2 });
}

const STARS = [[-0.82, -0.36], [-0.4, -0.7], [0.12, -0.5], [0.58, -0.72], [0.9, -0.14], [0.42, 0.12], [0.06, 0.58], [-0.5, 0.36], [-0.8, 0.5], [0.66, 0.66]] as const, LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [7, 8], [6, 9]] as const;
/** The table with the star map everybody plans on, and a small table for each of the four around it. */
export function starTable(L: Layers, v: Venue) {
  const { props: b, ground: g, deco, glow } = L, m = circle(v), y = 0.9; starFloor(g, m); v.players.forEach((p) => { disc(g, p, 0.72, 0.05, D.white, 24); band(g, p, 0.56, 0.64, 0.06, D.copper, 24); });
  b.add(turned([[0.8, 0], [0.8, 0.08], [0.3, 0.2], [0.24, 0.6], [1.12, y - 0.1], [1.24, y - 0.1], [1.24, y]], 26), D.white, m.x, 0, m.z).add(belt(1.26, y - 0.09, 0.08, 26), D.copper, m.x, 0, m.z, { shade: 0 }).add(new THREE.RingGeometry(1.12, 1.24, 26), D.copper, m.x, y, m.z, { rx: -Math.PI / 2, shade: 0 }).add(new THREE.CircleGeometry(1.12, 26), D.ink, m.x, y, m.z, { rx: -Math.PI / 2, shade: 0 });
  for (const [i, j] of LINES) { const [px, pz] = STARS[i], [qx, qz] = STARS[j], l = Math.hypot(qx - px, qz - pz), u = ((qz - pz) / l) * 0.012, w = ((qx - px) / l) * 0.012; b.add(patch([{ x: px - u, z: pz + w }, { x: qx - u, z: qz + w }, { x: qx + u, z: qz - w }, { x: px + u, z: pz - w }]), '#7fb4e6', m.x, y + 0.006, m.z, { shade: 0 }); }
  STARS.forEach(([u, w], i) => glow.add(ball(0), i % 4 ? '#ffffff' : '#ffe08a', m.x + u, y + 0.01, m.z + w, { s: i % 3 ? 0.035 : 0.055, shade: 0 }));
  v.players.forEach((p, i) => {
    const ry = towards(p, m), t = { x: p.x + Math.sin(ry) * 0.86, z: p.z + Math.cos(ry) * 0.86 }; b.add(turned([[0.24, 0], [0.24, 0.06], [0.06, 0.12], [0.05, 0.74], [0.32, 0.78], [0.32, 0.84], [0, 0.84]], 11), D.white, t.x, 0, t.z).add(new THREE.RingGeometry(0.25, 0.32, 11), D.sky, t.x, 0.845, t.z, { rx: -Math.PI / 2, shade: 0 });
    // on each a tool of its own: a globe, books, a small telescope, a compass
    if (i === 0) deco.add(ball(1), D.sky, t.x, 1.06, t.z, { s: 0.15 }).add(cyl(0.03, 0.08, 0.08, 6), D.copper, t.x, 0.88, t.z); else if (i === 1) deco.add(box(0.3, 0.05, 0.22), D.violet, t.x, 0.87, t.z, { ry: ry + 0.3 }).add(box(0.27, 0.05, 0.2), D.white, t.x, 0.92, t.z, { ry: ry - 0.1 }); else if (i === 2) deco.add(cyl(0.06, 0.045, 0.36, 7).rotateX(1.1), D.copper, t.x, 1.03, t.z, { ry }).add(cyl(0.02, 0.05, 0.16, 5), D.ink, t.x, 0.92, t.z); else deco.add(cyl(0.15, 0.15, 0.03, 12), D.gold, t.x, 0.86, t.z).add(cyl(0.11, 0.11, 0.04, 12), D.white, t.x, 0.86, t.z).add(box(0.03, 0.02, 0.18), '#ff7f6b', t.x, 0.89, t.z, { ry: 0.7 });
  });
}
