import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import type { Vec } from '../../../../shared/world/terrain';
import { ball, Batch, box, cyl, shore } from '../../kit';
import type { Coast } from '../../view';
import { rippleFloor } from './floors';
import { band, belt, D, deg, hoop, polar, tube, turned, type Layers } from './parts';

const SEA = -0.62;
/** Sand from under the lawn down into the sea. The lawn is painted on a flat disc, so nearly all points can go to where the ground bends. */
export function beach(coast: Coast) {
  const segs = 96, edges = [16, 6.4, 5.4, 4.7, 4.4, 3.6, 2.6, 1.5, 0], pos = [0, 0, 0], col: number[] = [], idx: number[] = [], dry = new THREE.Color(D.sand), wet = new THREE.Color(D.wet); dry.toArray(col, 0);
  edges.forEach((e, i) => { for (let j = 0; j < segs; j++) { const a = (j / segs) * Math.PI * 2, r = shore(coast, a) + 3 - e, k = i * segs + j + 1, n = i * segs + ((j + 1) % segs) + 1; pos.push(Math.cos(a) * r, -(Math.max(0, 6.2 - e) ** 1.6) * 0.13, Math.sin(a) * r); (e > 4.5 ? dry : wet).toArray(col, k * 3); if (i) idx.push(k - segs, n - segs, k, n - segs, n, k); else idx.push(0, n, k); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); m.receiveShadow = true; return m;
}

/** The research dock: a pier to a round platform on the water, with a crane, and the island's little submarine beside it. */
export function dock(L: Layers, from: Vec, to: Vec) {
  const { props: b, ground: g, deco } = L, dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, ry = Math.atan2(ux, uz), at = (u: number, w: number) => ({ x: from.x + ux * u + uz * w, z: from.z + uz * u - ux * w }), R = 4.6, mid = at(10.2, 0);
  // where travellers arrive
  rippleFloor(g, { x: 32.7, z: 33.7 });
  // pier
  for (let i = 0; i < 8; i++) { const p = at(-1.5 + i, 0); b.add(box(3.2, 0.14, 0.92), i % 2 ? D.white : D.stone, p.x, 0.03, p.z, { ry, shade: 0 }); } for (const w of [-1.66, 1.66]) { const p = at(1.9, w); b.add(box(0.14, 0.22, 7.8), D.blue, p.x, 0.04, p.z, { ry }); for (const u of [-1.7, 1.3, 4.3]) { const s = at(u, w * 1.02); b.add(cyl(0.13, 0.13, 2.4, 7), D.white, s.x, -0.2, s.z).add(ball(0), D.copper, s.x, 1.05, s.z, { s: 0.22 }); } }
  // platform on a blue float
  b.add(turned([[R - 0.5, SEA - 0.5], [R + 0.1, SEA + 0.1], [R + 0.1, -0.16], [R - 0.1, 0.12], [0, 0.12]], 40), D.white, mid.x, 0, mid.z, { shade: 0.05 }).add(turned([[R + 0.1, -0.46], [R + 0.26, -0.38], [R + 0.26, -0.2], [R + 0.1, -0.12]], 40), D.blue, mid.x, 0, mid.z, { shade: 0 }); [[3.75, D.sky], [3.3, D.white], [1.75, D.copper], [1.5, D.white]].forEach(([r, k], i) => b.add(new THREE.CircleGeometry(r as number, 36), k as string, mid.x, 0.13 + i * 0.01, mid.z, { rx: -Math.PI / 2, shade: 0 }));
  for (let i = 0; i < 9; i++) { const a = -ry - Math.PI / 2 + 0.55 + (i / 8) * (Math.PI * 2 - 1.1), p = polar(R - 0.3, a, mid); deco.add(cyl(0.05, 0.05, 0.9, 5), D.white, p.x, 0.55, p.z).add(ball(0), i % 2 ? D.copper : D.blue, p.x, 1.05, p.z, { s: 0.15 }); }
  // crane with a diving bell, boxes for samples, a life ring
  const k = polar(2.9, 0.1, mid), hook = polar(6.9, -0.25, mid); b.add(turned([[0.62, 0.12], [0.62, 0.42], [0.3, 0.52], [0.24, 3.1], [0, 3.1]], 12), D.white, k.x, 0, k.z).add(belt(0.65, 0.2, 0.12, 12), D.copper, k.x, 0, k.z, { shade: 0 }).add(tube([[k.x, 2.9, k.z], [k.x + (hook.x - k.x) * 0.2, 4.2, k.z + (hook.z - k.z) * 0.2], [k.x + (hook.x - k.x) * 0.65, 4.8, k.z + (hook.z - k.z) * 0.65], [hook.x, 4.3, hook.z]], 0.15, 12, 6), D.copper).add(cyl(0.025, 0.025, 1.5, 3), D.ink, hook.x, 3.55, hook.z).add(turned([[0.36, 1.9], [0.42, 1.95], [0.42, 2.1], [0.34, 2.15], [0.32, 2.5], [0.12, 2.8], [0, 2.8]], 14, true), D.blue, hook.x, 0, hook.z).add(belt(0.44, 1.98, 0.1, 14), D.copper, hook.x, 0, hook.z, { shade: 0 });
  for (const [r, a, y, s, q] of [[3.0, 2.7, 0, 0.85, D.sky], [2.6, 3.05, 0, 0.62, D.copperLight], [3.0, 2.72, 0.85, 0.52, D.white]] as const) { const p = polar(r, a, mid); deco.add(box(s, s, s), q, p.x, 0.13 + y + s / 2, p.z, { ry: a + s }).add(box(s + 0.03, 0.09, s + 0.03), D.white, p.x, 0.13 + y + s * 0.72, p.z, { ry: a + s, shade: 0 }); }
  const ring = polar(R - 0.28, 1.62, mid); deco.add(new THREE.TorusGeometry(0.34, 0.1, 5, 16), '#ff7f6b', ring.x, 0.72, ring.z + 0.12);
  submarine(L, polar(8.0, -0.32, mid), 0.95);
}

function submarine(L: Layers, p: Vec, way: number) {
  const cream = '#fff3cf', s = new Batch().add(ball(3), D.gold, 0, 0, 0, { s: [1.05, 0.98, 1.95], shade: 0.18 }).add(new THREE.TorusGeometry(1, 0.1, 4, 24), cream, 0, 0, 0.75, { s: [0.96, 0.9, 1], shade: 0 }).add(turned([[0.62, 0.7], [0.55, 1.35], [0.62, 1.4], [0.62, 1.52], [0, 1.52]], 16), D.gold, 0, 0, -0.15).add(belt(0.64, 1.38, 0.14, 16), D.copper, 0, 0, -0.15, { shade: 0 }).add(tube([[0.15, 1.5, -0.3], [0.15, 2.2, -0.3], [0.15, 2.38, -0.12], [0.15, 2.38, 0.12]], 0.07, 8), D.copper);
  s.add(ball(2), D.window, 0, 0.12, 1.42, { s: [0.62, 0.6, 0.62], shade: 0.2 }).add(new THREE.TorusGeometry(0.62, 0.1, 5, 20), D.copper, 0, 0.12, 1.42).add(hoop(0.36, 0.09, 12, 4), D.copper, 0, 0, -2, { rx: Math.PI / 2 }).add(box(0.08, 0.55, 0.12), D.white, 0, 0, -2, { rz: 0.6 }).add(box(0.55, 0.08, 0.12), D.white, 0, 0, -2, { rz: 0.6 }).add(box(0.07, 0.8, 0.5), cream, 0, 0.78, -1.45, { rx: -0.3 });
  for (const w of [-1, 1]) { for (const u of [-0.6, 0.12]) s.add(new THREE.CircleGeometry(0.2, 12), D.window, w * 1.05, 0.2, u, { ry: w * Math.PI / 2, shade: 0 }).add(new THREE.TorusGeometry(0.22, 0.06, 3, 12), D.copper, w * 1.02, 0.2, u, { ry: Math.PI / 2, shade: 0 }); s.add(box(0.7, 0.07, 0.42), cream, w * 1.1, -0.1, -1.25, { ry: w * 0.25 }); }
  const boat = s.mesh(); boat.matrixAutoUpdate = true; boat.scale.setScalar(1.15); boat.rotation.order = 'YXZ'; L.root.add(boat);
  L.moves.push((t) => { boat.position.set(p.x, SEA + 0.34 + Math.sin(t * 0.9) * 0.08, p.z); boat.rotation.set(Math.sin(t * 0.7) * 0.035, way + Math.sin(t * 0.23) * 0.05, Math.sin(t * 0.8 + 1) * 0.05); });
}

/** Twelve buoys in the shallow water carry on the hours of the sundial. */
export function hours(L: Layers, r: number) {
  const proto = new Batch().add(turned([[0.3, -0.35], [0.72, 0], [0.66, 0.34], [0.2, 0.62], [0.13, 1.7], [0, 1.7]], 12), D.white, 0, 0, 0).add(belt(0.74, 0, 0.17, 12), D.copper, 0, 0, 0, { shade: 0 }).add(belt(0.2, 0.95, 0.3, 8), D.blue, 0, 0, 0, { shade: 0 }).add(ball(1), D.gold, 0, 1.86, 0, { s: 0.24, shade: 0 }).mesh(), m = new THREE.InstancedMesh(proto.geometry, proto.material, 12), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(); m.frustumCulled = false; L.root.add(m); L.extras.push(m);
  L.moves.push((t) => { for (let i = 0; i < 12; i++) { const p = polar(r, deg(i * 30)); m.setMatrixAt(i, M.compose(P.set(p.x, SEA + Math.sin(t * 0.8 + i * 1.7) * 0.09, p.z), Q.setFromEuler(E.set(Math.sin(t * 0.6 + i) * 0.1, 0, Math.cos(t * 0.7 + i * 2) * 0.1)), S.setScalar(i % 3 ? 1 : 1.45))); } m.instanceMatrix.needsUpdate = true; });
}

/** Light that travels along the straight channels, from the glass houses to the ring around the sundial. */
export function flow(L: Layers, rills: readonly (readonly [from: Vec, to: Vec])[]) {
  const n = 9, m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#d9f4ff' }), n * rills.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); m.frustumCulled = false; L.root.add(m); L.extras.push(m);
  L.moves.push((t) => { rills.forEach(([a, b], j) => { Q.setFromAxisAngle(up, Math.atan2(b.x - a.x, b.z - a.z)); for (let i = 0; i < n; i++) { const u = (i / n + t * 0.022 + (i % 3) * 0.02) % 1, k = Math.sin(u * Math.PI), side = ((i * 5) % 3 - 1) * 0.17; m.setMatrixAt(j * n + i, M.compose(P.set(a.x + (b.x - a.x) * u + side * Math.cos(Math.atan2(b.x - a.x, b.z - a.z)), 0.035, a.z + (b.z - a.z) * u - side * Math.sin(Math.atan2(b.x - a.x, b.z - a.z))), Q, S.set(1, 1, Math.min(1, k * 4) * (0.8 + (i % 3) * 0.4)))); } }); m.instanceMatrix.needsUpdate = true; });
}

/** Circles raked into the sand of the beach around a smooth stone. */
export const raked = (L: Layers, at: readonly (readonly [deg: number, r: number])[]) => { for (const [a, r] of at) { const c = polar(55, deg(a)); for (let k = 0; k < 4; k++) band(L.ground, c, r - k * r * 0.21 - 0.13, r - k * r * 0.21, 0.013, '#e9d7ab', 26 - k * 3); L.deco.add(ball(1), D.stone, c.x, 0.1, c.z, { s: [r * 0.17, r * 0.13, r * 0.15], ry: a, shade: 0.2 }); } };

/** Wind wheels in the shallow water. */
export function windmills(L: Layers, at: readonly (readonly [x: number, z: number, h: number, turn: number])[]) {
  const blade = new Batch(); for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; blade.add(new THREE.OctahedronGeometry(1, 0), D.white, Math.cos(a) * 2.7, Math.sin(a) * 2.7, 0, { rz: a, s: [2.7, 0.3, 0.07], shade: 0 }); } blade.add(ball(1), D.copper, 0, 0, 0.1, { s: 0.42 });
  const proto = blade.mesh(), rotor = new THREE.InstancedMesh(proto.geometry, proto.material, at.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  for (const [x, z, h, a] of at) L.props.add(turned([[1.5, SEA - 0.6], [1.5, SEA + 0.5], [0.55, SEA + 0.6], [0.24, h]], 10), D.white, x, 0, z, { shade: 0.06 }).add(belt(1.53, SEA + 0.22, 0.2, 12), D.gold, x, 0, z, { shade: 0 }).add(new THREE.CapsuleGeometry(0.34, 0.9, 3, 8).rotateX(Math.PI / 2), D.white, x, h, z, { ry: a, shade: 0 });
  rotor.frustumCulled = false; L.root.add(rotor); L.moves.push((t) => { at.forEach(([x, z, h, a], i) => rotor.setMatrixAt(i, M.compose(P.set(x + Math.sin(a) * 0.85, h, z + Math.cos(a) * 0.85), Q.setFromEuler(E.set(0, a, t * (0.55 + i * 0.09) + i)), S))); rotor.instanceMatrix.needsUpdate = true; });
}

/** Small clouds that travel around the island, one mesh for all of them. They stay so far out that none ever hides the island from a camera. */
export function clouds(L: Layers, rng: Rng, n = 9) {
  const b = new Batch(); for (const [x, y, z, s] of [[0, 0, 0, 2.6], [2.7, -0.4, 0.3, 1.9], [-2.6, -0.5, -0.2, 1.8], [0.9, 1.0, -0.4, 1.7]] as const) b.add(ball(1), '#ffffff', x, y, z, { s: [s, s * 0.72, s], shade: 0 });
  const proto = b.mesh(), sky = new THREE.InstancedMesh(proto.geometry, new THREE.MeshStandardMaterial({ color: '#eef5fb', emissive: '#a9c6de', emissiveIntensity: 0.42, roughness: 1 }), n), M = new THREE.Matrix4(), S = new THREE.Vector3(); sky.frustumCulled = false; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rng.next() * 0.4, r = 108 + rng.next() * 34, s = 1.4 + rng.next() * 1.5; sky.setMatrixAt(i, M.makeRotationY(-a + 1.57).scale(S.setScalar(s)).setPosition(Math.cos(a) * r, 20 + rng.next() * 18, Math.sin(a) * r)); }
  L.root.add(sky); L.extras.push(sky); L.moves.push((t) => { sky.rotation.y = t * 0.004; });
}

/** Three kites on long strings, held by a winch on the beach. They lean with the wind that also carries the smoke of the laboratory. */
export function kites(L: Layers, { x, z }: Vec) {
  const b = new Batch(), long = 10.5, y = 1.3; L.props.add(turned([[0.62, 0], [0.62, 0.14], [0.2, 0.26], [0.15, 0.85], [0.42, 0.92], [0.42, 1.3], [0, 1.3]], 14), D.white, x, 0, z).add(belt(0.44, 0.98, 0.22, 14), D.copper, x, 0, z, { shade: 0 }); b.add(cyl(0.02, 0.02, long, 3), '#ffffff', 0, long / 2, 0, { shade: 0 }); const s = new THREE.Shape(); s.moveTo(0, 1.6); s.lineTo(1.1, 0.25); s.lineTo(0, -1.45); s.lineTo(-1.1, 0.25); s.closePath();
  b.add(new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false }), '#ffffff', 0, long + 0.1, 0, { rx: -0.35, shade: 0.12 }).add(box(0.09, 3, 0.1), '#5b6f96', 0, long + 0.18, 0.02, { rx: -0.35, shade: 0 }).add(box(2.1, 0.09, 0.1), '#5b6f96', 0, long + 0.34, -0.04, { rx: -0.35, shade: 0 }); for (let i = 1; i < 6; i++) b.add(new THREE.OctahedronGeometry(0.22, 0), '#ffffff', Math.sin(i * 1.4) * 0.2, long - 1.15 - i * 0.5, 0.48 + i * 0.1, { s: [1.4, 0.7, 0.5] });
  const proto = b.mesh({ receive: false }); proto.geometry.userData.thin = null; /* thinner strings would flicker */ const m = new THREE.InstancedMesh(proto.geometry, proto.material, 3), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(x, y, z), S = new THREE.Vector3(); m.castShadow = true; m.frustumCulled = false; [D.violet, '#ff9a6b', D.sky].forEach((c, i) => m.setColorAt(i, new THREE.Color(c))); L.root.add(m);
  L.moves.push((t) => { for (let i = 0; i < 3; i++) m.setMatrixAt(i, M.compose(P, Q.setFromEuler(E.set(0.58 + Math.sin(t * 0.5 + i * 2) * 0.08, 1.75 + i * 0.42 + Math.sin(t * 0.31 + i) * 0.12, Math.sin(t * 0.7 + i) * 0.08)), S.setScalar(0.85 + i * 0.22))); m.instanceMatrix.needsUpdate = true; });
}
