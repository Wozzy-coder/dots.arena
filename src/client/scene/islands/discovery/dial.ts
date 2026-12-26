import * as THREE from 'three';
import { DIAL_R } from '../../../../shared/world/land/discovery';
import { ball, Batch, box, cyl } from '../../kit';
import { arch, band, belt, D, DIAL, disc, hoop, patch, polar, turned, type Layers } from './parts';

/** The planets on their rings: radius, how the ring leans, how fast it turns, and who travels on it. */
const ORBITS = [
  { r: 2.05, lean: [0.2, 0.06], speed: 0.34, planets: [{ a: 0.4, s: 0.3, c: D.copperLight }] },
  { r: 3.25, lean: [-0.12, 0.13], speed: 0.21, planets: [{ a: 2.4, s: 0.5, c: D.blue, ring: D.white }] },
  { r: 4.5, lean: [0.1, -0.1], speed: 0.13, planets: [{ a: 4.4, s: 0.6, c: D.violet, moon: D.lilac }, { a: 1.2, s: 0.27, c: D.leafLight }] },
  { r: 5.8, lean: [-0.05, 0.08], speed: 0.08, planets: [{ a: 0.9, s: 0.72, c: '#ffb98a', ring: D.copper }, { a: 3.7, s: 0.34, c: D.sky }] },
] as const;

/** The square of the island is a sundial with twelve hours. Above its hand, planets turn around a small sun. */
export function dial(L: Layers) {
  const { ground: g, props: b, glow } = L, c = DIAL, y = 6.5;
  disc(g, c, 13.1, 0.03, D.white, 60); band(g, c, 10.35, 12.35, 0.04, D.stone, 56); for (const r of [10.35, 12.35]) band(g, c, r - 0.06, r + 0.06, 0.045, D.copper, 56);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, p = polar(11.35, a); if (i % 2) disc(g, p, 0.17, 0.05, D.violet, 8); else g.add(new THREE.PlaneGeometry(i % 6 ? 0.34 : 0.62, 1.3), i % 6 ? D.blue : D.copper, p.x, 0.05, p.z, { rx: -Math.PI / 2, rz: -a + Math.PI / 2, shade: 0 }); }
  // a star of long and short rays, each with a light and a dark side
  for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * Math.PI * 2; g.add(patch([polar(3, a - 0.26), polar(8.2, a), polar(3, a + 0.26)]), '#e4eff7', 0, 0.05, 0, { shade: 0 }); }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, main = i % 3 === 0, r = main ? 9.9 : 8.6; g.add(patch([polar(3, a - 0.24), polar(r, a), c]), main ? D.sky : '#b9def6', 0, 0.055, 0, { shade: 0 }).add(patch([polar(3, a + 0.24), polar(r, a), c]), main ? '#a9dbf8' : '#cfe8f8', 0, 0.055, 0, { shade: 0 }); }
  band(g, c, 3, 3.75, 0.06, D.white, 40); band(g, c, 3.6, 3.75, 0.065, D.copper, 40);
  b.add(turned([[3.15, 0], [3.15, 0.2], [2.8, 0.2], [2.8, 0.42], [DIAL_R, 0.42], [DIAL_R - 0.1, 0.95], [DIAL_R + 0.08, 1.05], [DIAL_R + 0.08, 1.2], [0, 1.2]], 40), D.white, c.x, 0, c.z).add(belt(DIAL_R + 0.11, 1.08, 0.12, 40), D.copper, c.x, 0, c.z, { shade: 0 }).add(new THREE.CircleGeometry(2.25, 40), D.sky, c.x, 1.21, c.z, { rx: -Math.PI / 2, shade: 0 });
  // the hand of the dial
  const s = new THREE.Shape(); s.moveTo(-2.15, 1.2); s.lineTo(0.5, 1.2); s.quadraticCurveTo(0.05, 3.2, 0.32, 5.5); s.lineTo(0.02, 5.7); s.closePath(); const eye = new THREE.Path(); eye.absarc(-0.42, 2.35, 0.52, 0, Math.PI * 2, true); s.holes.push(eye); const slope = Math.atan2(4.5, 2.17), long = Math.hypot(4.5, 2.17);
  b.add(new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: false, curveSegments: 9 }), D.copper, c.x, 0, c.z - 0.13, { shade: 0.2 }).add(box(long, 0.16, 0.42), D.white, c.x - 1.07, 3.47, c.z, { rz: slope, shade: 0 }).add(cyl(0.09, 0.14, 0.9, 8), D.white, c.x + 0.05, 5.85, c.z); for (const k of [-0.13, 0.13]) b.add(new THREE.TorusGeometry(0.52, 0.08, 4, 18), D.white, c.x - 0.42, 2.35, c.z + k, { shade: 0 });
  glow.add(ball(3), D.gold, c.x, y, c.z, { s: 0.92, shade: 0.12 }); b.add(hoop(1.12, 0.06, 28), D.white, c.x, y, c.z, { shade: 0 }).add(arch(1.12, 0.06, 18), D.white, c.x, y, c.z, { shade: 0 });
  for (const o of ORBITS) {
    const m = new Batch().add(hoop(o.r, 0.07, 46), D.white, 0, 0, 0, { shade: 0 });
    for (const p of o.planets) {
      const u = Math.cos(p.a), w = Math.sin(p.a), l = o.r - 1.1; m.add(ball(p.s > 0.45 ? 2 : 1), p.c, u * o.r, 0, w * o.r, { s: p.s, shade: 0.25 }).add(cyl(0.035, 0.035, l, 3), D.copper, u * (1.1 + l / 2), 0, w * (1.1 + l / 2), { ry: -p.a, rz: Math.PI / 2, shade: 0 });
      if ('ring' in p) m.add(hoop(p.s * 1.55, p.s * 0.12, 24, 4), p.ring, u * o.r, 0, w * o.r, { rx: 0.35, s: [1, 0.5, 1], shade: 0 }); if ('moon' in p) m.add(ball(1), p.moon, u * o.r + p.s * 1.25, p.s * 0.7, w * o.r, { s: p.s * 0.28 });
    }
    const turn = m.mesh(), lean = new THREE.Group(); turn.matrixAutoUpdate = true; lean.position.set(c.x, y, c.z); lean.rotation.set(o.lean[0], 0, o.lean[1]); lean.add(turn); L.root.add(lean); L.moves.push((t) => { turn.rotation.y = -t * o.speed; });
  }
  L.shapes.push({ k: 'post', x: c.x, z: c.z, r: 3.3, y0: 0, y1: 1.4 }, { k: 'post', x: c.x, z: c.z, r: 1.6, y0: 0, y1: 5.6 }, { k: 'ball', x: c.x, y, z: c.z, r: 3.6 });
}
