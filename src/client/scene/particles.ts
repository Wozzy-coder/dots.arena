import * as THREE from 'three';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const PARTY = ['#ff7f6b', '#ffc857', '#35c4c0', '#ffb3c1', '#fffdf7'];
/** Short-lived instanced particles: dust, confetti, cheers, arrivals. */
export class Particles {
  mesh: THREE.InstancedMesh; private p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s: number; g: number; spin: number }[] = []; private i = 0;
  constructor(readonly cap = 260) { this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), cap); this.mesh.frustumCulled = false; this.mesh.geometry.userData.make = () => new THREE.OctahedronGeometry(1.1, 0); for (let i = 0; i < cap; i++) { this.p.push({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s: 0, g: 0, spin: 0 }); this.mesh.setColorAt(i, COL.set('#fff')); } }
  emit(x: number, y: number, z: number, o: { color: string; v: number; up: number; life: number; size: number; g: number }) { const a = Math.random() * 6.28, v = o.v * (0.4 + Math.random() * 0.6), i = (this.i = (this.i + 1) % this.cap); Object.assign(this.p[i]!, { x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: o.up * (0.6 + Math.random() * 0.6), life: o.life, max: o.life, s: o.size * (0.6 + Math.random() * 0.7), g: o.g, spin: Math.random() * 9 }); this.mesh.setColorAt(i, COL.set(o.color)); this.mesh.instanceColor!.needsUpdate = true; }
  burst(x: number, y: number, z: number, n = 70) { for (let i = 0; i < n; i++) this.emit(x, y, z, { color: PARTY[i % 5]!, v: 4.2, up: 7, life: 2.4, size: 0.12, g: 7 }); }
  hearts(x: number, y: number, z: number) { for (let i = 0; i < 9; i++) this.emit(x, y, z, { color: PARTY[i % 2 ? 0 : 3]!, v: 1.1, up: 2.4, life: 1.3, size: 0.12, g: 0.6 }); }
  /** Somebody arrives from, or leaves for, another island. */
  puff(x: number, y: number, z: number) { for (let i = 0; i < 16; i++) this.emit(x, y + (i / 16) * 1.6, z, { color: i % 3 ? '#fffdf7' : '#9be8f0', v: 1.5, up: 2.2, life: 0.9, size: 0.13, g: 0.4 }); }
  /** A hit: a few hard sparks. */
  sparks(x: number, y: number, z: number, color: string, n = 14) { for (let i = 0; i < n; i++) this.emit(x, y, z, { color, v: 3.4, up: 2.6, life: 0.55, size: 0.09, g: 5 }); }
  clear() { for (const q of this.p) q.life = 0; }
  update(dt: number) { let last = -1; this.p.forEach((q, i) => { if (q.life <= 0) { M.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, M); return; } last = i; q.life -= dt; q.vy -= q.g * dt; q.x += q.vx * dt; q.y = Math.max(0.05, q.y + q.vy * dt); q.z += q.vz * dt; const k = q.s * Math.min(1, (q.life / q.max) * 2.2); M.compose(P.set(q.x, q.y, q.z), Q.setFromAxisAngle(UP, q.life * q.spin), S.set(k, k * 0.7, k)); this.mesh.setMatrixAt(i, M); }); this.mesh.count = last + 1; this.mesh.instanceMatrix.needsUpdate = true; }
}
