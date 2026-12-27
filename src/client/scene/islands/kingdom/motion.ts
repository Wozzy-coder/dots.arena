import * as THREE from 'three';
import type { Rng } from '../../../../shared/rng';
import { ball, Batch } from '../../kit';
import type { Vent } from './works';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), wave = Math.sin;
const put = (m: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => m.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz)));
const many = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const mesh = new THREE.InstancedMesh(g, m, n); mesh.frustumCulled = false; return mesh; };

const TONGUES = [[0, 0, 1.1, '#fff3b0'], [0.24, 0.16, 0.86, '#ffd257'], [-0.22, 0.2, 0.9, '#ffbf3f'], [0.08, -0.28, 0.92, '#ffa838'], [-0.3, -0.12, 0.66, '#ff8f2e'], [0.36, -0.14, 0.6, '#ff8a2c']] as const, SPARKS = 6;
/** Flames and sparks of every fire on the island, one mesh: all the flames first, then the sparks, which weak devices leave out. A flame is pale at its foot and red at its tip. */
export function fires(list: readonly Vent[]) {
  const T = TONGUES.length, flames = list.length * T, g = new THREE.LatheGeometry([[0.12, 0], [0.34, 0.24], [0.2, 0.66], [0, 1.2]].map(([a, b]) => new THREE.Vector2(a, b)), 6), p = g.attributes.position!; g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => { const u = p.getY(i) / 1.2; return [1, 1 - u * 0.55, 1 - u * 0.75]; }).flat(), 3));
  const mesh = many(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), flames + list.length * SPARKS); list.forEach((_, f) => { TONGUES.forEach((t, i) => mesh.setColorAt(f * T + i, C.set(t[3]))); for (let i = 0; i < SPARKS; i++) mesh.setColorAt(flames + f * SPARKS + i, C.set(i % 2 ? '#ffe08a' : '#ffc05a')); });
  return { mesh, sparks(on: boolean) { mesh.count = flames + (on ? list.length * SPARKS : 0); }, update(t: number) {
    list.forEach((f, k) => {
      const s = f.s * 1.05; TONGUES.forEach(([x, z, h], i) => { const q = i * 2.4 + k * 1.3, up = h * (0.95 + 0.2 * wave(t * 8.3 + q) + 0.13 * wave(t * 13.7 + q * 2)); put(mesh, k * T + i, f.x + (x + 0.05 * wave(t * 5 + q)) * s, f.y, f.z + (z + 0.05 * wave(t * 4.3 + q * 3)) * s, s * h * 0.85, s * up * 1.3, s * h * 0.85, z * 0.5 + 0.13 * wave(t * 6.1 + q), q, -x * 0.5 + 0.13 * wave(t * 5.2 + q)); });
      for (let i = 0; i < SPARKS; i++) { const u = (t * (0.32 + i * 0.03) + i / SPARKS + k * 0.37) % 1, a = i * 2.4 + k, r = (0.15 + u * 0.5) * s, q = 0.09 * s * (1 - u); put(mesh, flames + k * SPARKS + i, f.x + Math.cos(a + u * 2) * r, f.y + (0.9 + u * 2.6) * s, f.z + Math.sin(a + u * 2) * r, q, q, q); }
    }); mesh.instanceMatrix.needsUpdate = true;
  } };
}
/** Smoke: soft puffs that always look at the camera. They grow, drift with the wind and thin out; the second axis of an instance carries how thick it is. */
export function smoke(list: readonly Vent[]) {
  const n = 7, seg = 9, pos: number[] = [], col: number[] = [], ring = [[0, 0.75], [0.6, 0.62], [1, 0]] as const; for (let r = 1; r < 3; r++) for (let i = 0; i < seg; i++) for (const [a, b] of [[r - 1, i], [r, i], [r, i + 1], [r - 1, i], [r, i + 1], [r - 1, i + 1]] as const) { const t = (b / seg) * Math.PI * 2; pos.push(Math.cos(t) * ring[a]![0], Math.sin(t) * ring[a]![0], 0); col.push(1, 1, 1, ring[a]![1]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); const m = new THREE.MeshBasicMaterial({ color: '#fff3df', vertexColors: true, transparent: true, depthWrite: false });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.); mvPosition.xy += position.xy * length(instanceMatrix[0].xyz); vColor.a *= length(instanceMatrix[1].xyz); gl_Position = projectionMatrix * mvPosition;'); };
  const mesh = many(g, m, list.length * n); mesh.renderOrder = 3;
  return { mesh, update(t: number) { list.forEach((v, k) => { for (let i = 0; i < n; i++) { const u = (t * 0.07 + i / n + k * 0.17) % 1, s = v.s * (0.3 + u * 1.05); put(mesh, k * n + i, v.x - u * u * 3.6 * v.s + wave(t * 0.7 + i) * 0.1, v.y + u * 4.8 * v.s, v.z - u * u * 1.7 * v.s + wave(i * 2.1) * 0.12, s, Math.max(0.01, Math.min(1, u * 9) * Math.pow(1 - u, 1.2)), s); } }); mesh.instanceMatrix.needsUpdate = true; } };
}
/** White doves that circle around a high place. */
export function doves(cx: number, cy: number, cz: number, n = 7) {
  const g = new THREE.BufferGeometry(), v = [0, 0, 0.42, -0.09, 0, -0.1, 0.09, 0, -0.1, 0, 0, -0.1, -0.12, 0.03, -0.45, 0.12, 0.03, -0.45]; for (const k of [-1, 1]) v.push(...(k > 0 ? [0, 0.02, 0.16, 0, 0.02, -0.14, 0.42, 0.24, -0.02, 0, 0.02, -0.14, 0.78, 0.2, -0.26, 0.42, 0.24, -0.02] : [0, 0.02, 0.16, -0.42, 0.24, -0.02, 0, 0.02, -0.14, 0, 0.02, -0.14, -0.42, 0.24, -0.02, -0.78, 0.2, -0.26])); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  const mesh = many(g, new THREE.MeshBasicMaterial({ color: '#fffaf0', side: THREE.DoubleSide }), n);
  return { mesh, update(t: number) { for (let i = 0; i < n; i++) { const a = t * (0.2 + (i % 3) * 0.012) + i * 0.42 + (i > 3 ? 2.6 : 0), r = 12 + (i % 4) * 1.9, beat = wave(t * (6.5 + (i % 3)) + i * 1.9), glide = wave(t * 0.4 + i) > 0.35; put(mesh, i, cx + Math.cos(a) * r, cy + wave(t * 0.5 + i * 1.3) * 1.3 + (i % 3) * 0.8, cz + Math.sin(a) * r, 1.15, glide ? 0.75 : beat * 1.5, 1.15, 0, -a, -0.22); } mesh.instanceMatrix.needsUpdate = true; } };
}
/** Evening clouds, low over the horizon, all the way around. */
export function clouds(rng: Rng, n = 8) {
  const b = new Batch(); for (const [x, y, z, s] of [[0, 0, 0, 2.7], [3, -0.5, 0.3, 1.8], [-2.8, -0.55, -0.2, 1.7], [1.2, 0.8, -0.4, 1.6]] as const) b.add(ball(1), '#ffe9cf', x, y, z, { s: [s * 1.3, s * 0.62, s], shade: 0.2 }); const proto = b.mesh({ cast: false, receive: false }), mesh = many(proto.geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), n); proto.material.dispose();
  const list = Array.from({ length: n }, (_, i) => ({ a: (i / n) * Math.PI * 2 + rng.next() * 0.3, r: 215 + rng.next() * 80, y: 30 + rng.next() * 34, s: 3 + rng.next() * 3 }));
  return { mesh, update(t: number) { list.forEach((c, i) => { const a = c.a + t * 0.0012; put(mesh, i, Math.cos(a) * c.r, c.y, Math.sin(a) * c.r, c.s, c.s * 0.8, c.s, 0, Math.PI / 2 - a, 0); }); mesh.instanceMatrix.needsUpdate = true; } };
}
