import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Bakes many small coloured shapes into one vertex-coloured mesh: hundreds of props, a single draw call. */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: string | number, x = 0, y = 0, z = 0, o: { rx?: number; ry?: number; rz?: number; s?: number | [number, number, number]; shade?: number } = {}) {
    const geo = g.index ? g.toNonIndexed() : g.clone(), s = o.s ?? 1, c = new THREE.Color(color);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)));
    const p = geo.attributes.position!, col = new Float32Array(p.count * 3);
    geo.computeBoundingBox(); const b = geo.boundingBox!, h = b.max.y - b.min.y || 1, sh = o.shade ?? 0.12;
    for (let i = 0; i < p.count; i++) { const k = 1 - sh + sh * 1.3 * ((p.getY(i) - b.min.y) / h); col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.parts.push(geo); return this;
  }
  mesh(o: { flat?: boolean; cast?: boolean; receive?: boolean; roughness?: number } = {}) {
    const g = mergeGeometries(this.parts)!; this.parts.forEach((p) => p.dispose()); this.parts = [];
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.roughness ?? 0.85, metalness: 0, flatShading: !!o.flat }));
    m.castShadow = o.cast ?? true; m.receiveShadow = o.receive ?? true; m.matrixAutoUpdate = false; return m;
  }
}
/** Flat ribbon that follows a list of points. */
export function ribbon(pts: { x: number; z: number }[], width: number, y: number, closed = false) {
  const pos: number[] = [], n = pts.length;
  const side = (i: number) => { const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!, b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!, dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return [(-dz / l) * width / 2, (dx / l) * width / 2] as const; };
  for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n, a = pts[i]!, b = pts[j]!, [ax, az] = side(i), [bx, bz] = side(j); pos.push(a.x - ax, y, a.z - az, a.x + ax, y, a.z + az, b.x + bx, y, b.z + bz, a.x - ax, y, a.z - az, b.x + bx, y, b.z + bz, b.x - bx, y, b.z - bz); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); return g;
}
