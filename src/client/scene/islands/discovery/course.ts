import * as THREE from 'three';
import { D_TRACK as T } from '../../../../shared/world/land/discovery';
import { trackPoint } from '../../../../shared/world/terrain';
import { ball, Batch, box, cyl, raceTrack } from '../../kit';
import { arch, band, D, disc, sweep, turned, type Layers } from './parts';

/** The test course: a blue track with sensors along it, a ring that measures who runs through it, a stand and a big stopwatch. */
export function course(L: Layers) {
  const { ground: g, props: b, deco, glow } = L, at = (p: number, out: number) => trackPoint(T, p, out);
  L.shapes.push(raceTrack(g, b, T, { edge: D.white, ground: '#7dbff0', line: '#d6eefc', rail: D.white, gate: D.copper, gateTrim: D.gold, dark: D.ink, light: '#ffffff' }));
  // a mark across the track at every quarter
  for (const [p, c] of [[0.15, D.violet], [0.4, D.copper], [0.65, D.violet], [0.9, D.copper]] as const) { const a = at(p, -0.75), e = at(p, 5.75); g.add(new THREE.PlaneGeometry(0.22, Math.hypot(a.x - e.x, a.z - e.z)), c, (a.x + e.x) / 2, 0.07, (a.z + e.z) / 2, { rx: -Math.PI / 2, rz: a.heading - Math.PI / 2, shade: 0 }); }
  // sensors on the rail; a light runs along them
  const n = 20, posts = Array.from({ length: n }, (_, i) => at((i + 0.5) / n, 6.1)); posts.forEach((p, i) => deco.add(cyl(0.05, 0.09, 0.5, 5), D.white, p.x, 1.1, p.z).add(box(0.26, 0.26, 0.34), i % 2 ? D.copper : D.blue, p.x, 1.42, p.z, { ry: p.heading }));
  const lamp = new THREE.InstancedMesh(ball(0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), n), M = new THREE.Matrix4(), on = new THREE.Color('#fff2a8'), off = new THREE.Color('#9fc6e2'), now = new THREE.Color(); posts.forEach((p, i) => { lamp.setMatrixAt(i, M.makeScale(0.13, 0.13, 0.13).setPosition(p.x, 1.67, p.z)); lamp.setColorAt(i, off); }); L.root.add(lamp); L.extras.push(lamp);
  L.moves.push((t) => { for (let i = 0; i < n; i++) lamp.setColorAt(i, now.copy(off).lerp(on, Math.max(0, 1 - (n - (((i - t * 5) % n) + n) % n) / 5))); lamp.instanceColor!.needsUpdate = true; });
  // the measuring ring over the far straight
  const x = T.cx + 4, z = T.cz - T.r; b.add(arch(4.05, 0.24, 22, 5), D.white, x, 0.2, z, { ry: Math.PI / 2, shade: 0.05 }); deco.add(arch(3.82, 0.08, 22), D.copper, x, 0.2, z, { ry: Math.PI / 2, shade: 0 }); for (let i = 1; i < 12; i++) { const a = (i / 12) * Math.PI; glow.add(ball(0), i % 2 ? '#bdf1ff' : '#fff2a8', x + 0.24, 0.2 + Math.sin(a) * 4.05, z + Math.cos(a) * 4.05, { s: 0.12, shade: 0 }); }
  // the green inside, mown in stripes
  g.add(new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: 60 }, (_, i) => trackPoint({ ...T, r: T.r - 3.75 }, i / 60, 2.5)).map((p) => new THREE.Vector2(p.x, -p.z)))), D.lawn, 0, 0.03, 0, { rx: -Math.PI / 2, shade: 0 }); for (const i of [1, 3, 5]) g.add(new THREE.PlaneGeometry(4.2, 6.9), D.lawnDark, T.cx - 12.6 + i * 4.2, 0.035, T.cz, { rx: -Math.PI / 2, shade: 0 });
  // the stand: three rows of seats under a light roof
  const sx = T.cx - 5.5, sz = T.cz + 1.9; for (let k = 0; k < 3; k++) { b.add(box(9.4, 0.42 * (k + 1), 0.84), D.white, sx, 0.21 * (k + 1), sz - k * 0.84, { shade: 0.1 }); for (let i = 0; i < 9; i++) deco.add(box(0.72, 0.1, 0.5), (i + k) % 3 ? D.sky : D.copperLight, sx - 4 + i, 0.42 * (k + 1) + 0.1, sz - k * 0.84 + 0.08, { shade: 0 }).add(box(0.72, 0.42, 0.09), (i + k) % 3 ? D.sky : D.copperLight, sx - 4 + i, 0.42 * (k + 1) + 0.32, sz - k * 0.84 - 0.2, { shade: 0 }); }
  for (let i = 0; i < 5; i++) deco.add(new THREE.CircleGeometry(0.42, 14), D.sky, sx - 3.6 + i * 1.8, 1.2, sz - 2.29, { ry: Math.PI, shade: 0 }); b.add(box(9.6, 2.1, 0.16), D.white, sx, 1.05, sz - 2.2).add(sweep(Array.from({ length: 2 }, (_, i) => ({ x: sx - 5.1 + i * 10.2, z: sz - 0.9 })), [[-1.75, 3.2], [-1.75, 3.32], [-0.6, 3.66], [0.6, 3.62], [1.9, 3.16], [1.9, 3.04], [0.6, 3.48], [-0.6, 3.52], [-1.75, 3.2]]), D.white, 0, 0, 0, { shade: 0.06 }); for (const u of [-4.6, -1.53, 1.53, 4.6]) b.add(cyl(0.07, 0.07, 3.4, 6), D.copper, sx + u, 1.7, sz - 2.1); for (const u of [-5.1, 5.1]) b.add(box(0.1, 0.16, 3.7), D.copper, sx + u, 3.3, sz - 0.95, { shade: 0 });
  L.shapes.push({ k: 'box', x0: sx - 5.3, x1: sx + 5.3, y0: 0, y1: 3.8, z0: sz - 2.8, z1: sz + 1.1 });
  // the stopwatch beside the finish
  const w = { x: T.cx - 17.2, z: T.cz + 1.6 }, face = 0.35; b.add(turned([[0.5, 0], [0.5, 0.14], [0.14, 0.3], [0.12, 1.5]], 10), D.white, w.x, 0, w.z).add(cyl(1.18, 1.18, 0.34, 28).rotateX(Math.PI / 2), D.copper, w.x, 2.55, w.z, { ry: face, shade: 0.1 }).add(cyl(0.2, 0.2, 0.26, 8), D.gold, w.x, 3.86, w.z).add(new THREE.CircleGeometry(1.02, 28), '#ffffff', w.x + Math.sin(face) * 0.18, 2.55, w.z + Math.cos(face) * 0.18, { ry: face, shade: 0 }); for (const [r, k, c] of [[1.02, 0.18, '#ffffff'], [0.62, 0.19, D.sky]] as const) deco.add(new THREE.CircleGeometry(r, 22), c, w.x - Math.sin(face) * k, 2.55, w.z - Math.cos(face) * k, { ry: face + Math.PI, shade: 0 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = 0.84; deco.add(ball(0), i % 3 ? D.sky : D.ink, w.x + Math.cos(a) * r * Math.cos(face) + Math.sin(face) * 0.19, 2.55 + Math.sin(a) * r, w.z - Math.cos(a) * r * Math.sin(face) + Math.cos(face) * 0.19, { s: i % 3 ? 0.05 : 0.09, shade: 0 }); }
  const hand = new Batch().add(box(0.09, 0.86, 0.05), D.ink, 0, 0.3, 0, { shade: 0 }).add(cyl(0.14, 0.14, 0.08, 10).rotateX(Math.PI / 2), '#ff7f6b', 0, 0, 0, { shade: 0 }).mesh({ cast: false }); hand.matrixAutoUpdate = true; hand.position.set(w.x + Math.sin(face) * 0.24, 2.55, w.z + Math.cos(face) * 0.24); hand.rotation.order = 'YXZ'; hand.rotation.y = face; L.root.add(hand); L.moves.push((t) => { hand.rotation.z = -Math.floor(t * 2) * (Math.PI / 30); });
  L.shapes.push({ k: 'post', ...w, r: 1.3, y0: 0, y1: 4.1 });
  // a round pool with a weather station on its island
  const q = { x: T.cx + 11, z: T.cz }; disc(g, q, 2.9, 0.045, D.white, 32); disc(g, q, 2.55, 0.05, D.water, 32); band(g, q, 1.55, 1.63, 0.055, '#c9efff', 32); b.add(turned([[0.9, 0], [0.9, 0.16], [0, 0.16]], 16), D.white, q.x, 0, q.z).add(cyl(0.06, 0.09, 3.1, 6), D.white, q.x, 1.65, q.z).add(box(0.5, 0.5, 0.5), D.white, q.x, 1.5, q.z); for (let i = 0; i < 3; i++) { const a = i * 2.094; deco.add(cyl(0.025, 0.025, 0.6, 3), D.copper, q.x + Math.cos(a) * 0.3, 3.2, q.z + Math.sin(a) * 0.3, { ry: -a, rz: Math.PI / 2 }).add(ball(0), D.copper, q.x + Math.cos(a) * 0.62, 3.2, q.z + Math.sin(a) * 0.62, { s: 0.17 }); }
}
