import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ItemDef } from '../../shared/items';
import { createRng, type Rng } from '../../shared/rng';
import { BUILT_IN, islandDef } from '../../shared/world/islands';
import { ball, Batch, box, cone, cyl } from './kit';

/**
 * Every piece of furniture of the catalogue as a small model in its two colours, so that variants which agents voted for work as well.
 * Floor things stand on 0,0,0 in the middle of their cells and open towards +z; wall things hang around 0,0,0 with the wall behind them.
 */
type V3 = [number, number, number]; type Pt = [number, number];
type Put = { rx?: number; ry?: number; rz?: number; s?: number | V3; shade?: number };
export const WOOD = '#b98052', DARK = '#7d573e', CREAM = '#fff1d8', WHITE = '#fffdf7', INK = '#2b2d4f', BRASS = '#d9b23a', LEAF = '#5fae72';
const A = new THREE.Color(), B = new THREE.Color(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
export const mix = (a: string, b: string, k: number) => `#${A.set(a).lerp(B.set(b), k).getHexString()}`;
/** Lighter (up to 1) or darker (down to -1). */
export const tone = (c: string, k: number) => mix(c, k < 0 ? '#1c1830' : '#fffaee', Math.abs(k));

// ---------- shapes ----------
/** A box with soft edges. */
export const soft = (w: number, h: number, d: number, r = 0.04, n = 1) => new RoundedBoxGeometry(w, h, d, n, r);
export const lathe = (pts: [number, number][], n = 20) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
export const tube = (pts: V3[], r: number, n = 14, k = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, k);
/** A straight round bar from one point to another. */
export const rod = (a: V3, b: V3, r0: number, r1 = r0, n = 8) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), l = d.length(); return cyl(r1, r0, l, n).applyMatrix4(new THREE.Matrix4().compose(p.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l)), new THREE.Vector3(1, 1, 1))); };
const limb = (a: V3, b: V3, r: number) => { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), l = d.length(); return new THREE.CapsuleGeometry(r, l, 3, 9).applyMatrix4(new THREE.Matrix4().compose(p.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(l)), new THREE.Vector3(1, 1, 1))); };
/** An outline in x and y with a thickness towards +z. */
export const plate = (pts: [number, number][] | THREE.Shape, depth: number, bevel = 0, curve = 8) => new THREE.ExtrudeGeometry(pts instanceof THREE.Shape ? pts : new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: curve });
export const facet = (g: THREE.BufferGeometry) => { const f = g.toNonIndexed(); f.computeVertexNormals(); return f; };
export const star = (n: number, r0: number, r1: number, a0 = Math.PI / 2): [number, number][] => Array.from({ length: n * 2 }, (_, i) => { const a = a0 + (i / n) * Math.PI, r = i % 2 ? r1 : r0; return [Math.cos(a) * r, Math.sin(a) * r]; });
/** An outline made thicker towards its left side, e.g. the rail on top of a wall. */
export const band = (pts: Pt[], t: number): Pt[] => [...pts, ...pts.map((p, i): Pt => { const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [p[0] - (dy / l) * t, p[1] + (dx / l) * t]; }).reverse()];
/** The same outline with round corners. */
export const rounded = (pts: [number, number][], k = 0.35) => { const s = new THREE.Shape(), n = pts.length, on = (i: number, j: number, t: number) => [pts[i]![0] + (pts[j]![0] - pts[i]![0]) * t, pts[i]![1] + (pts[j]![1] - pts[i]![1]) * t] as const; pts.forEach((p, i) => { const a = on(i, (i + n - 1) % n, k), b = on(i, (i + 1) % n, k); if (i) s.lineTo(a[0], a[1]); else s.moveTo(a[0], a[1]); s.quadraticCurveTo(p[0], p[1], b[0], b[1]); }); s.closePath(); return s; };
/** A leaf that grows along +x, folded along its middle, its tip hanging down. */
export const leaf = (l: number, w: number, droop = 0.25, fold = 0.5) => {
  const n = 4, pos: number[] = [], at = (i: number, k: number): V3 => { const s = i / n, q = Math.sin(Math.PI * Math.pow(s, 0.72)) * w * 0.5; return [s * l, Math.abs(k) * fold * q - droop * l * s * s, k * q]; };
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) for (const t of [[at(i, 0), at(i + 1, 0), at(i + 1, k)], [at(i, 0), at(i + 1, k), at(i, k)]]) pos.push(...t.flat(), ...[t[0]!, t[2]!, t[1]!].flat());
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
};

// ---------- collecting ----------
/** Light that a thing throws around itself. A room paints it on its floor and walls; it is not a light of the engine. */
export interface Lamp { x: number; y: number; z: number; color: string; power: number; reach: number; /** flickers */ fire?: boolean }
interface Mover { color: string; at: THREE.Matrix4; put: (t: number, o: THREE.Object3D) => void }
/** Parts of many things: lit, shining by themselves, see-through, and small ones that move. A whole room costs a handful of draw calls. */
export class Parts {
  solid = new Batch(); glow = new Batch(); glass = new Batch(); lamps: Lamp[] = []; movers: Mover[] = []; wheels: { batch: Batch; at: THREE.Matrix4; speed: number }[] = []; private at = new THREE.Matrix4(); private n = { solid: 0, glow: 0, glass: 0 };
  /** What follows stands here, turned to the left by `turn` and `k` times as large. */
  to(x: number, y: number, z: number, turn = 0, k = 1) { this.at = new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), S.setScalar(k)); return this; }
  private put(kind: 'solid' | 'glow' | 'glass', g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, o: Put) { const s = o.s ?? 1; this.n[kind]++; this[kind].add((g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), typeof s === 'number' ? S.setScalar(s) : S.set(...s))).applyMatrix4(this.at), color, 0, 0, 0, { shade: o.shade }); return this; }
  add(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) { return this.put('solid', g, color, x, y, z, o); }
  shine(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) { return this.put('glow', g, color, x, y, z, { shade: 0, ...o }); }
  pane(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) { return this.put('glass', g, color, x, y, z, { shade: 0, ...o }); }
  /** A small round part that moves; `put` sets its position, turn and size for a time. */
  move(color: string, put: Mover['put']) { this.movers.push({ color, at: this.at, put }); return this; }
  /** Parts that turn together around the upright axis of this place. */
  wheel(fill: (p: Parts) => void, tilt: number, y: number, speed: number) { const p = new Parts(); fill(p); this.wheels.push({ batch: p.solid, at: this.at.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, y, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, tilt)), new THREE.Vector3(1, 1, 1))), speed }); return this; }
  light(x: number, y: number, z: number, color: string, power: number, reach: number, fire?: boolean) { const p = new THREE.Vector3(x, y, z).applyMatrix4(this.at); this.lamps.push({ x: p.x, y: p.y, z: p.z, color, power, reach, fire }); return this; }
  has(kind: 'solid' | 'glow' | 'glass') { return this.n[kind] > 0; }
}
/** The moving parts of a room, or of one thing. */
export class Movers {
  root = new THREE.Group(); readonly mesh: THREE.InstancedMesh | null = null; private o = new THREE.Object3D(); readonly spin: { mesh: THREE.Mesh; at: THREE.Matrix4; speed: number }[];
  constructor(private p: Parts) {
    if (p.movers.length) { const m = (this.mesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(ball(1), new THREE.MeshBasicMaterial(), p.movers.length)); m.frustumCulled = false; p.movers.forEach((x, i) => m.setColorAt(i, A.set(x.color))); this.root.add(m); }
    this.spin = p.wheels.map(({ batch, at, speed }) => ({ mesh: batch.mesh({ cast: false }), at, speed })); for (const s of this.spin) this.root.add(s.mesh); this.update(0);
  }
  update(t: number) {
    const { mesh, o } = this; if (mesh) { this.p.movers.forEach((m, i) => { o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); m.put(t, o); o.updateMatrix(); mesh.setMatrixAt(i, M.multiplyMatrices(m.at, o.matrix)); }); mesh.instanceMatrix.needsUpdate = true; }
    for (const s of this.spin) { s.mesh.matrix.copy(s.at).multiply(M.makeRotationY(t * s.speed)); s.mesh.matrixWorldNeedsUpdate = true; }
  }
}
export const glowing = () => new THREE.MeshBasicMaterial({ vertexColors: true }), seeThrough = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false });
/** One thing on its own, ready for a scene. `userData.tick(seconds)` moves what moves. */
export function furniture(item: ItemDef): THREE.Object3D {
  const p = new Parts(), root = new THREE.Group(); furnish(p, item); if (p.has('solid')) root.add(p.solid.mesh());
  if (p.has('glow')) root.add(new THREE.Mesh(p.glow.mesh().geometry, glowing())); if (p.has('glass')) root.add(new THREE.Mesh(p.glass.mesh().geometry, seeThrough()));
  const live = new Movers(p); root.add(live.root); root.userData.tick = (t: number) => live.update(t); return root;
}
/** Puts a thing where `p` is at. Whatever has no model yet is a parcel, so that nobody walks around thin air. */
export function furnish(p: Parts, item: ItemDef) { const make = MODELS[item.base ?? item.id]; if (make) make(p, ...item.colors, createRng(item.base ?? item.id)); else p.add(soft(0.8, 0.6, 0.8, 0.05), item.colors[0], 0, 0.3, 0).add(soft(0.83, 0.61, 0.16, 0.03), item.colors[1], 0, 0.3, 0); }
/** Higher than a window sill: nothing to put in front of a window. */
export const TALL = new Set(['bookshelf', 'fireplace', 'arcade', 'trophy_case', 'aquarium']);
/** Hangs above the heads of people instead of at eye height. */
export const HIGH = new Set(['bunting']);

// ---------- models ----------
type Maker = (p: Parts, a: string, b: string, rng: Rng) => void;
const both = [-1, 1] as const;
const feet = (p: Parts, x: number, z: number, h: number, c: string, r = 0.05) => { for (const i of both) for (const k of both) p.add(cyl(r, r * 0.7, h, 8), c, i * x, h / 2, k * z); };
const cup = (p: Parts, x: number, y: number, z: number, k: number, c: string) => { p.add(lathe([[0, 0], [0.13, 0], [0.13, 0.05], [0.05, 0.08], [0.035, 0.17], [0.09, 0.2], [0.15, 0.28], [0.165, 0.42], [0.145, 0.42], [0.12, 0.3], [0, 0.26]], 14), c, x, y, z, { s: k }); for (const i of both) p.add(new THREE.TorusGeometry(0.075, 0.017, 5, 10), c, x + i * 0.165 * k, y + 0.32 * k, z, { s: k }); };
const pot = (p: Parts, c: string, r = 0.29, h = 0.42) => p.add(lathe([[0, 0], [r * 0.68, 0], [r * 0.92, h * 0.78], [r, h * 0.8], [r, h], [r * 0.84, h], [r * 0.8, h * 0.86], [0, h * 0.86]], 18), c).add(cyl(r * 0.8, r * 0.8, 0.02, 16), '#6b4a35', 0, h * 0.88, 0, { shade: 0 });

const MODELS: Record<string, Maker> = {
  wooden_chair: (p, a, b) => {
    for (const x of both) p.add(rod([x * 0.31, 0, 0.3], [x * 0.27, 0.52, 0.25], 0.035, 0.045), a).add(rod([x * 0.31, 0, -0.27], [x * 0.27, 0.52, -0.25], 0.035, 0.045), a).add(rod([x * 0.27, 0.5, -0.26], [x * 0.29, 1.2, -0.36], 0.042, 0.036), a);
    p.add(soft(0.7, 0.08, 0.66, 0.035), a, 0, 0.54).add(soft(0.58, 0.11, 0.54, 0.05, 2), b, 0, 0.62, 0.01).add(soft(0.74, 0.22, 0.08, 0.04, 2), tone(a, 0.1), 0, 1.14, -0.35, { rx: -0.14 }).add(soft(0.54, 0.09, 0.05, 0.025), a, 0, 0.88, -0.31, { rx: -0.14 });
  },
  armchair: (p, a, b) => {
    p.add(soft(0.96, 0.34, 0.86, 0.12, 2), a, 0, 0.34, 0.03).add(soft(0.96, 0.86, 0.28, 0.14, 2), a, 0, 0.74, -0.33, { rx: -0.1 }).add(soft(0.56, 0.18, 0.68, 0.085, 2), tone(a, 0.24), 0, 0.54, 0.12).add(soft(0.42, 0.38, 0.17, 0.08, 2), b, 0.02, 0.81, -0.12, { rx: -0.3, rz: 0.1 });
    for (const x of both) p.add(soft(0.24, 0.36, 0.82, 0.12, 2), tone(a, -0.05), x * 0.38, 0.6, 0.06); feet(p, 0.36, 0.32, 0.18, DARK);
  },
  sofa: (p, a, b) => {
    p.add(soft(1.92, 0.32, 0.86, 0.1, 2), a, 0, 0.33, 0.03).add(soft(1.92, 0.84, 0.28, 0.14, 2), a, 0, 0.73, -0.33, { rx: -0.1 });
    for (const x of both) p.add(soft(0.25, 0.4, 0.84, 0.12, 2), tone(a, -0.06), x * 0.85, 0.6, 0.06).add(soft(0.7, 0.19, 0.7, 0.085, 2), tone(a, 0.24), x * 0.355, 0.54, 0.12).add(soft(0.42, 0.4, 0.17, 0.08, 2), x < 0 ? b : mix(b, '#ffc857', 0.6), x * 0.5, 0.82, -0.12, { rx: -0.3, rz: x * 0.16 });
    p.add(soft(0.3, 0.05, 0.42, 0.02), b, 0.85, 0.805, 0.14).add(soft(0.04, 0.34, 0.42, 0.018), b, 0.985, 0.64, 0.14).add(box(0.045, 0.05, 0.425), mix(b, '#ffc857', 0.6), 0.986, 0.54, 0.14); feet(p, 0.82, 0.32, 0.18, DARK);
  },
  low_table: (p, a, b) => {
    p.add(soft(1.86, 0.1, 0.88, 0.05, 2), a, 0, 0.5).add(soft(0.56, 0.02, 0.9, 0.01), b, 0, 0.555).add(soft(1.4, 0.04, 0.5, 0.02), tone(a, -0.12), 0, 0.2);
    for (const x of both) for (const z of both) p.add(rod([x * 0.78, 0, z * 0.33], [x * 0.7, 0.47, z * 0.28], 0.04, 0.06), tone(a, -0.12));
    p.add(ball(2), WHITE, -0.04, 0.66, 0, { s: [0.14, 0.12, 0.14] }).add(ball(1), '#ff7f6b', -0.04, 0.79, 0, { s: 0.028 }).add(rod([0.08, 0.64, 0], [0.19, 0.73, 0], 0.03, 0.02, 6), WHITE).add(new THREE.TorusGeometry(0.07, 0.016, 5, 10), WHITE, -0.19, 0.67, 0); for (const [x, z] of [[0.38, 0.14], [-0.44, -0.12]] as const) p.add(cyl(0.065, 0.045, 0.09, 12), tone(b, 0.4), x, 0.6, z).add(cyl(0.1, 0.1, 0.015, 14), tone(b, 0.4), x, 0.56, z);
    p.add(soft(0.34, 0.05, 0.24, 0.015), '#58b7e0', 0.36, 0.24, 0.04, { ry: 0.3 }).add(soft(0.3, 0.05, 0.22, 0.015), '#ffc857', 0.37, 0.29, 0.04, { ry: 0.1 });
  },
  desk: (p, a, b) => {
    p.add(soft(1.88, 0.09, 0.88, 0.04), a, 0, 0.84).add(soft(0.54, 0.76, 0.76, 0.04), tone(a, -0.1), 0.62, 0.42, 0).add(soft(0.1, 0.8, 0.74, 0.03), tone(a, -0.1), -0.84, 0.41, 0).add(soft(1.2, 0.34, 0.06, 0.02), tone(a, -0.16), -0.2, 0.6, -0.33);
    for (const y of [0.19, 0.43, 0.67]) p.add(soft(0.46, 0.2, 0.05, 0.02), b, 0.62, y, 0.385).add(ball(1), BRASS, 0.62, y, 0.43, { s: 0.03 });
    p.add(cyl(0.12, 0.13, 0.03, 16), INK, -0.64, 0.9, -0.2).add(tube([[-0.64, 0.9, -0.2], [-0.72, 1.2, -0.22], [-0.52, 1.42, -0.14]], 0.018), INK).add(cone(0.15, 0.17, 16), INK, -0.48, 1.38, -0.1, { rz: 0.35, rx: -0.2 }).shine(ball(1), '#fff0b8', -0.465, 1.3, -0.085, { s: 0.07 }).light(-0.42, 1.24, 0, '#ffe2a0', 0.75, 2.4);
    for (const x of both) p.add(soft(0.25, 0.025, 0.34, 0.01), WHITE, x * 0.125 - 0.1, 0.902, 0.1, { rz: x * 0.09 }); p.add(soft(0.56, 0.02, 0.38, 0.01), '#e8604c', -0.1, 0.89, 0.1).add(cyl(0.06, 0.05, 0.13, 12), tone(b, -0.08), 0.34, 0.95, -0.22); for (const [x, c, r] of [[0.32, '#ffc857', 0.12], [0.36, '#e8604c', -0.16], [0.34, '#58b7e0', 0.02]] as const) p.add(cyl(0.011, 0.011, 0.2, 5), c, x, 1.05, -0.22, { rz: r });
    for (const [i, c] of ['#4f9f6a', '#ffc857', '#8d6cc9'].entries()) p.add(soft(0.36 - i * 0.03, 0.06, 0.26, 0.015), c, 0.66, 0.92 + i * 0.06, -0.12, { ry: 0.15 - i * 0.16 });
  },
  bed: (p, a, b) => {
    feet(p, 0.84, 0.86, 0.14, DARK, 0.07); p.add(soft(1.88, 0.3, 1.94, 0.06), WOOD, 0, 0.25).add(soft(1.9, 0.98, 0.14, 0.07, 2), WOOD, 0, 0.62, -0.9).add(soft(1.5, 0.5, 0.05, 0.025), tone(WOOD, 0.2), 0, 0.82, -0.82).add(soft(1.9, 0.5, 0.12, 0.06, 2), WOOD, 0, 0.36, 0.92);
    p.add(soft(1.76, 0.26, 1.74, 0.1, 2), b, 0, 0.48, 0.02).add(soft(1.85, 0.24, 1.2, 0.1, 2), a, 0, 0.53, 0.27).add(soft(1.86, 0.1, 0.34, 0.05, 2), mix(a, b, 0.72), 0, 0.63, -0.26);
    for (const x of both) p.add(soft(0.72, 0.2, 0.44, 0.1, 2), tone(b, 0.2), x * 0.42, 0.69, -0.58, { rx: 0.22 }).add(ball(1), WOOD, x * 0.88, 1.16, -0.9, { s: 0.09 }); for (let i = 0; i < 10; i++) p.add(ball(1), tone(a, 0.5), -0.66 + (i % 5) * 0.33 + (i > 4 ? 0.16 : 0), 0.647, 0.12 + (i > 4 ? 0.36 : 0), { s: [0.06, 0.012, 0.06], shade: 0 }); p.add(soft(0.36, 0.3, 0.14, 0.07, 2), tone(a, -0.15), 0.05, 0.76, -0.4, { rx: -0.5, rz: 0.1 });
  },
  kotatsu: (p, a, b) => {
    const skirt = (r0: number, r1: number, h: number) => facet(cyl(r1 * Math.SQRT1_2, r0 * Math.SQRT1_2, h, 4)).rotateY(Math.PI / 4);
    p.add(skirt(1.74, 1.7, 0.08), tone(a, -0.2), 0, 0.05).add(skirt(1.7, 1.24, 0.34), a, 0, 0.26).add(skirt(1.715, 1.625, 0.06), CREAM, 0, 0.16, 0, { s: [1, 1, 1] }).add(soft(1.3, 0.1, 1.3, 0.045, 2), b, 0, 0.48).add(soft(1.12, 0.012, 1.12, 0.005), tone(b, 0.18), 0, 0.533);
    for (const x of both) for (const z of [-0.36, 0, 0.36]) { p.add(ball(1), CREAM, x * 0.755, 0.27, z, { rz: x * 0.6, s: [0.012, 0.075, 0.075], shade: 0 }).add(ball(1), CREAM, z, 0.27, x * 0.755, { rx: -x * 0.6, s: [0.075, 0.075, 0.012], shade: 0 }); }
    for (const [x, z] of [[0, 0.9], [0, -0.9], [0.9, 0], [-0.9, 0]] as const) p.add(soft(x ? 0.24 : 0.62, 0.12, x ? 0.62 : 0.24, 0.06, 2), mix(a, '#ffc857', 0.55), x * 0.985, 0.07, z * 0.985);
    p.add(lathe([[0, 0], [0.1, 0], [0.24, 0.1], [0.22, 0.1], [0.09, 0.03], [0, 0.03]], 18), DARK, 0.12, 0.54, 0.05); for (const [x, y, z] of [[0.02, 0.64, 0.04], [0.2, 0.64, 0], [0.12, 0.64, 0.17], [0.11, 0.73, 0.06]] as const) p.add(ball(1), '#ff9a3d', x, y, z, { s: [0.08, 0.07, 0.08] }); p.add(ball(0), LEAF, 0.11, 0.8, 0.06, { s: 0.022 });
    for (const [x, z] of [[-0.38, 0.32], [-0.3, -0.34]] as const) p.add(cyl(0.07, 0.055, 0.11, 12), tone(LEAF, 0.4), x, 0.59, z).add(cyl(0.058, 0.058, 0.01, 12), '#9ccf6a', x, 0.643, z);
  },
  floor_lamp: (p, a, b) => { p.add(cyl(0.25, 0.28, 0.06, 24), a, 0, 0.03).add(cyl(0.028, 0.028, 1.5, 10), a, 0, 0.8).add(ball(1), a, 0, 1.96, 0, { s: 0.045 }).shine(lathe([[0.37, 1.4], [0.21, 1.9], [0.19, 1.9], [0.35, 1.4]], 24), b, 0, 0, 0, { shade: 0.16 }).add(cyl(0.18, 0.33, 0.46, 14), b, 0, 1.655).add(new THREE.TorusGeometry(0.365, 0.014, 5, 24), a, 0, 1.4, 0, { rx: Math.PI / 2 }).light(0, 1.45, 0.1, b, 1, 3.8); },
  bookshelf: (p, a, b, rng) => {
    p.add(soft(1.94, 2.16, 0.06, 0.02), tone(a, -0.28), 0, 1.1, -0.37).add(soft(2, 0.1, 0.62, 0.03), a, 0, 2.18, -0.1).add(soft(1.94, 0.14, 0.58, 0.03), a, 0, 0.08, -0.1); for (const x of [-0.94, 0, 0.94]) p.add(soft(x ? 0.09 : 0.05, 2.08, 0.54, 0.02), a, x, 1.1, -0.1); const spine = [b, tone(b, 0.35), '#ffc857', '#58b7e0', '#4f9f6a', '#8d6cc9', CREAM, tone(b, -0.3)];
    for (let r = 0; r < 4; r++) { const y = 0.15 + r * 0.5; if (r) p.add(soft(1.84, 0.05, 0.52, 0.015), a, 0, y - 0.025, -0.1); for (const x0 of [-0.87, 0.06]) {
      let x = x0; const end = x0 + (rng.chance(0.4) ? 0.5 : 0.78); while (x < end) { const w = 0.055 + rng.next() * 0.05, h = 0.27 + rng.next() * 0.12; if (x + w > end) break; p.add(box(w - 0.006, h, 0.32 + rng.next() * 0.06), rng.pick(spine), x + w / 2, y + h / 2, -0.08); x += w; }
      if (end - x0 < 0.6) { const c = x0 + 0.67; if (r % 2) p.add(ball(2), rng.pick(['#58b7e0', '#ff9fc0', BRASS]), c, y + 0.12, -0.04, { s: 0.12 }); else { p.add(cyl(0.08, 0.06, 0.13, 12), CREAM, c, y + 0.065, -0.04); for (let i = 0; i < 5; i++) p.add(leaf(0.18, 0.1), LEAF, c, y + 0.13, -0.04, { ry: i * 1.26, rz: 0.7 }); } } } }
  },
  plant: (p, a, b) => { pot(p, b); for (let i = 0; i < 13; i++) { const t = i * 2.4, h = 0.5 + i * 0.065, k = 1 - i * 0.03, c = Math.cos(t), s = Math.sin(t), r = 0.1 + (i % 3) * 0.03; p.add(tube([[0, 0.34, 0], [c * r * 0.4, h * 0.75, s * r * 0.4], [c * r, h + 0.1, s * r]], 0.013, 5, 4), tone(a, -0.2)).add(leaf(0.46 * k, 0.32 * k, 0.45, 0.35), i % 3 ? a : tone(a, 0.18), c * r, h + 0.1, s * r, { ry: -t, rz: 0.55 + i * 0.045 }); } },
  cactus: (p, a, b) => {
    pot(p, CREAM, 0.27, 0.36); p.add(new THREE.TorusGeometry(0.245, 0.018, 5, 18), b, 0, 0.2, 0, { rx: Math.PI / 2 }); const body = (x: number, y: number, z: number, r: number, h: number) => { p.add(new THREE.CapsuleGeometry(r, h, 5, 14), a, x, y, z); for (let i = 0; i < 7; i++) { const t = (i / 7) * 6.283 + 0.2; p.add(new THREE.CapsuleGeometry(r * 0.16, h, 1, 4), tone(a, 0.22), x + Math.cos(t) * r * 0.93, y, z + Math.sin(t) * r * 0.93, { shade: 0.05 }); } };
    body(0, 0.76, 0, 0.18, 0.56); for (const [k, y] of [[1, 0.78], [-1, 0.64]] as const) { p.add(tube([[k * 0.14, y, 0], [k * 0.32, y, 0], [k * 0.36, y + 0.1, 0]], 0.075, 8, 9), a); body(k * 0.36, y + 0.21, 0, 0.09, 0.16); }
    for (let i = 0; i < 6; i++) p.add(ball(1), b, Math.cos(i * 1.047) * 0.08, 1.25, Math.sin(i * 1.047) * 0.08, { s: [0.06, 0.035, 0.06] }); p.add(ball(1), '#ffd76a', 0, 1.27, 0, { s: 0.045 }).add(ball(1), b, -0.36, 1.05, 0, { s: 0.055 });
  },
  aquarium: (p, a, b) => {
    p.add(soft(1.88, 0.6, 0.82, 0.05), WOOD, 0, 0.32); for (const x of both) p.add(soft(0.84, 0.44, 0.04, 0.02), tone(WOOD, 0.2), x * 0.45, 0.32, 0.41).add(ball(1), DARK, x * 0.1, 0.34, 0.45, { s: 0.03 }); p.add(soft(1.9, 0.07, 0.84, 0.025), INK, 0, 0.65).add(soft(1.9, 0.07, 0.84, 0.025), INK, 0, 1.53);
    p.shine(box(1.76, 0.8, 0.02), tone(a, -0.12), 0, 1.09, -0.36, { shade: 0.3 }).pane(box(1.8, 0.82, 0.76), a, 0, 1.09).add(soft(1.74, 0.12, 0.7, 0.05), '#f3dca6', 0, 0.74, 0).shine(soft(1.2, 0.03, 0.24, 0.01), WHITE, 0, 1.485, 0.12).light(0, 1.1, 0.7, a, 0.6, 2.8);
    for (const [x, z, h] of [[-0.68, -0.12, 0.5], [-0.56, 0.05, 0.36], [0.58, -0.14, 0.56], [0.7, 0.04, 0.4], [0.46, -0.02, 0.3]] as const) for (const k of both) p.add(leaf(h, 0.1, 0.12 * k, 0.2), k > 0 ? LEAF : tone(LEAF, 0.25), x, 0.78, z, { rz: Math.PI / 2 - k * 0.12, ry: k * 0.8 }); p.add(new THREE.TorusGeometry(0.14, 0.05, 6, 12, Math.PI), '#d8c4d8', -0.15, 0.78, -0.08).add(ball(1), '#ff8fb0', 0.18, 0.84, -0.1, { s: [0.09, 0.12, 0.09] }).add(ball(1), '#ffb3c1', 0.29, 0.81, -0.06, { s: 0.07 });
    [b, tone(b, 0.35), '#ffe14d', b].forEach((c, i) => { const w = 0.5 + i * 0.13, y = 0.93 + (i * 0.37 % 0.38), at = (t: number) => { const q = t * w + i * 1.9; return [Math.cos(q) * (0.6 - i * 0.06), y + Math.sin(t * 0.9 + i) * 0.04, Math.sin(q) * 0.2, q] as const; }; p.move(c, (t, o) => { const [x, h, z, q] = at(t); o.position.set(x, h, z); o.rotation.y = -q - Math.PI / 2 - Math.atan2(Math.cos(q) * 0.2, 0.6) * 0.3; o.scale.set(0.125, 0.085, 0.04); }).move(tone(c, 0.3), (t, o) => { const [x, h, z, q] = at(t), s = Math.sin(q) > 0 ? 1 : -1; o.position.set(x + s * 0.145, h, z); o.rotation.y = Math.sin(t * 9 + i) * 0.5; o.scale.set(0.045, 0.075, 0.02); }); });
    for (let i = 0; i < 5; i++) p.move('#f2fdff', (t, o) => { const k = (t * 0.28 + i / 5) % 1; o.position.set(-0.15 + Math.sin(k * 9 + i) * 0.03, 0.88 + k * 0.56, -0.02); o.scale.setScalar(0.012 + k * 0.012); });
  },
  piano: (p, a, b) => {
    const s = new THREE.Shape(); s.moveTo(-0.78, -0.42); s.lineTo(0.78, -0.42); s.lineTo(0.78, 0.02); s.bezierCurveTo(0.76, 0.42, 0.24, 0.3, 0.2, 0.62); s.bezierCurveTo(0.16, 0.92, -0.2, 0.94, -0.42, 0.94); s.quadraticCurveTo(-0.78, 0.94, -0.78, 0.6); s.closePath(); const body = (d: number) => plate(s, d, 0.018, 10).rotateX(-Math.PI / 2);
    p.add(body(0.26), a, 0, 0.58, 0.02).add(body(0.012), '#c9a36a', 0, 0.838, 0.0, { s: [0.93, 1, 0.92] }); for (let i = 0; i < 9; i++) p.add(rod([-0.62 + i * 0.13, 0.862, -0.12], [-0.6 + i * 0.075, 0.862, -0.74 + i * 0.062], 0.005, 0.005, 3), '#f7e2ae');
    p.add(body(0.02), tone(a, 0.06), -0.78 + 0.78 * Math.cos(0.62), 0.89 + 0.78 * Math.sin(0.62), 0, { rz: 0.62 }).add(rod([0.5, 0.86, -0.12], [0.28, 1.6, -0.12], 0.014), BRASS);
    p.add(soft(1.6, 0.17, 0.34, 0.03), a, 0, 0.66, 0.54).add(soft(1.36, 0.05, 0.22, 0.01), b, 0, 0.76, 0.58); for (const x of both) p.add(soft(0.11, 0.13, 0.34, 0.03), a, x * 0.745, 0.79, 0.54); for (let i = 0; i < 14; i++) if (![2, 6, 9, 13].includes(i)) p.add(box(0.045, 0.04, 0.13), '#20203a', -0.6 + i * 0.092, 0.8, 0.54); for (let i = 1; i < 14; i++) p.add(box(0.006, 0.004, 0.2), tone(b, -0.35), -0.68 + i * 0.097, 0.786, 0.585, { shade: 0 });
    p.add(soft(0.7, 0.4, 0.03, 0.012), a, 0, 1.04, 0.24, { rx: -0.25 }).add(soft(0.42, 0.3, 0.012, 0.005), WHITE, 0, 1.05, 0.265, { rx: -0.25 }); for (const [x, z] of [[-0.66, 0.5], [0.66, 0.5], [-0.3, -0.72]] as const) p.add(rod([x, 0, z], [x, 0.6, z], 0.045, 0.065, 10), a).add(ball(1), BRASS, x, 0.05, z, { s: 0.055 });
    p.add(soft(0.74, 0.13, 0.3, 0.06, 2), '#d6455d', 0, 0.46, 0.84); for (const x of both) p.add(cyl(0.03, 0.025, 0.4, 8), a, x * 0.3, 0.2, 0.84);
  },
  fireplace: (p, a, b, rng) => {
    const wall = new THREE.Shape([[-0.88, 0.1], [0.88, 0.1], [0.88, 1.44], [-0.88, 1.44]].map(([x, y]) => new THREE.Vector2(x, y))), hole = new THREE.Path(); hole.moveTo(-0.58, 0.1); hole.lineTo(-0.58, 0.72); hole.absarc(0, 0.72, 0.58, Math.PI, 0, true); hole.lineTo(0.58, 0.1); wall.holes.push(hole);
    p.add(plate(wall, 0.6), tone(a, -0.16), 0, 0, -0.4).add(soft(1.96, 0.13, 0.98, 0.04), tone(a, -0.18), 0, 0.065).add(box(1.1, 0.96, 0.1), '#3b2a2c', 0, 0.6, -0.36); for (const x of both) { p.add(box(0.06, 0.96, 0.6), '#4a3432', x * 0.56, 0.6, -0.1); for (let r = 0; r < 4; r++) p.add(soft(0.38 + (r % 2) * 0.03, 0.235, 0.7, 0.045), tone(a, rng.next() * 0.34 - 0.12), x * 0.74, 0.25 + r * 0.24, -0.08); }
    for (let i = 0; i < 7; i++) { const t = ((i - 3) / 3) * 0.62; p.add(soft(0.27, 0.34, 0.72, 0.05), tone(a, i === 3 ? 0.34 : rng.next() * 0.3 - 0.12), Math.sin(t) * 1.12, 0.32 + Math.cos(t) * 0.94, -0.08, { rz: -t }); } p.add(soft(2, 0.12, 0.86, 0.04), WOOD, 0, 1.48, -0.04).add(soft(1.7, 0.1, 0.64, 0.03), tone(a, -0.1), 0, 1.39, -0.1);
    p.add(facet(cyl(0.42, 0.88, 0.72, 4)).rotateY(Math.PI / 4), tone(a, 0.1), 0, 1.9, -0.14, { s: [1, 1, 0.52] }).add(soft(0.72, 0.14, 0.44, 0.04), tone(a, -0.12), 0, 2.28, -0.14);
    for (const [x, z, r] of [[0, 0, 0.2], [-0.06, 0.12, -0.25], [0.04, 0.05, 0.1]] as const) p.add(cyl(0.07, 0.07, 0.68, 8), '#7a5238', x, 0.24 + Math.abs(r) * 0.4, z - 0.08, { rz: Math.PI / 2 + r * 0.4, ry: r }); p.shine(ball(1), mix(b, '#ff4a2a', 0.4), 0, 0.19, -0.02, { s: [0.42, 0.05, 0.2] });
    for (let i = 0; i < 9; i++) { const hot = i % 3, x = (i - 4) * 0.075; p.move(hot === 0 ? '#ffe27a' : hot === 1 ? b : mix(b, '#ff4a2a', 0.45), (t, o) => { const f = 0.75 + 0.25 * Math.sin(t * (7 + i) + i * 2.1) + 0.12 * Math.sin(t * 17 + i), h = (0.3 - Math.abs(i - 4) * 0.035) * f; o.position.set(x + Math.sin(t * 5 + i) * 0.015, 0.26 + h * 0.8, (hot - 1) * 0.07 - 0.04); o.scale.set(0.07, h, 0.05); }); }
    for (let i = 0; i < 4; i++) p.move('#ffd76a', (t, o) => { const k = (t * 0.45 + i / 4) % 1; o.position.set(Math.sin(i * 2.4 + k * 5) * 0.18, 0.4 + k * 0.6, 0.02); o.scale.setScalar(0.016 * (1 - k)); });
    for (const x of both) p.add(cyl(0.05, 0.06, 0.05, 10), BRASS, x * 0.72, 1.565, 0).add(cyl(0.03, 0.03, 0.22, 8), CREAM, x * 0.72, 1.69, 0).shine(ball(1), '#ffd76a', x * 0.72, 1.84, 0, { s: [0.025, 0.05, 0.025] }); p.light(0, 0.55, 0.75, b, 1.7, 4.6, true);
  },
  arcade: (p, a, b) => {
    const side: [number, number][] = [[-0.42, 0.02], [0.2, 0.02], [0.22, 0.76], [0.42, 0.86], [0.42, 0.98], [0.08, 1.1], [-0.04, 1.62], [0.24, 1.72], [0.22, 1.98], [-0.42, 1.98]], cut = (w: number, inset: number) => plate(rounded(side.map(([z, y]) => [z * (1 - inset), 0.02 + (y - 0.02) * (1 - inset * 0.3)] as [number, number]), 0.12), w, inset ? 0 : 0.012, 3).rotateY(-Math.PI / 2);
    for (const x of both) p.add(cut(0.07, 0), a, x * 0.38 + 0.035, 0, 0); p.add(cut(0.72, 0.06), tone(a, -0.45), 0.36, 0, 0); for (const x of both) for (const [i, c] of [b, '#ff4f8b'].entries()) p.add(box(0.012, 0.09, 0.56), c, x * 0.43, 0.42 + i * 0.13, -0.08, { rx: -0.5, shade: 0 });
    p.shine(box(0.66, 0.2, 0.02), b, 0, 1.845, 0.232).shine(plate(star(5, 0.075, 0.035), 0.01), WHITE, 0, 1.845, 0.245).shine(box(0.64, 0.5, 0.02), '#152055', 0, 1.36, 0.03, { rx: -0.227 }); p.add(soft(0.68, 0.05, 0.36, 0.02), tone(a, 0.25), 0, 1.04, 0.25, { rx: 0.33 }).add(cyl(0.012, 0.012, 0.13, 6), WHITE, -0.18, 1.12, 0.25).add(ball(1), '#e8604c', -0.18, 1.2, 0.26, { s: 0.045 }); for (const [x, c] of [[0.04, '#ffe14d'], [0.14, b], [0.24, '#ff4f8b']] as const) p.shine(cyl(0.032, 0.032, 0.025, 10), c, x, 1.075, 0.25, { rx: 0.33 }); p.add(soft(0.3, 0.32, 0.03, 0.02), tone(a, -0.6), 0, 0.42, 0.225).shine(box(0.05, 0.07, 0.01), '#ffc857', 0, 0.46, 0.245);
    const on = (x: number, y: number): V3 => [x, 1.36 + y * 0.974, 0.045 - y * 0.225]; ['#ffe14d', '#ff4f8b', b, '#ff4f8b', b, '#ffe14d', WHITE, WHITE].forEach((c, i) => p.move(c, (t, o) => { const [x, y, z] = i < 6 ? on(-0.2 + (i % 3) * 0.17 + Math.sin(Math.floor(t * 2) * 0.8) * 0.06, 0.14 - Math.floor(i / 3) * 0.1) : i === 6 ? on(Math.sin(t * 1.4) * 0.22, -0.18) : on(Math.sin(Math.floor(t * 0.9) * 2.2) * 0.2, -0.16 + ((t * 0.9) % 1) * 0.32); o.position.set(x, y, z); o.scale.set(i < 6 ? 0.045 : i === 6 ? 0.07 : 0.014, i === 7 ? 0.035 : 0.026, 0.012); }));
    p.light(0, 1.3, 0.7, b, 0.8, 2.8);
  },
  telescope: (p, a, b) => {
    for (const t of [0.5, 2.6, 4.7]) p.add(rod([Math.cos(t) * 0.42, 0, Math.sin(t) * 0.42], [Math.cos(t) * 0.05, 1.02, Math.sin(t) * 0.05], 0.026, 0.036), WOOD).add(rod([Math.cos(t) * 0.23, 0.48, Math.sin(t) * 0.23], [0, 0.48, 0], 0.012, 0.012, 5), a); p.add(cyl(0.08, 0.1, 0.1, 14), b, 0, 1.05).add(ball(1), a, 0, 1.14, 0, { s: 0.08 });
    const d: V3 = [0.12, 0.55, 0.83], at = (k: number): V3 => [d[0] * k, 1.24 + d[1] * k, d[2] * k], seg = (u: number, v: number, r0: number, r1: number, c: string, n = 18) => p.add(rod(at(u), at(v), r0, r1, n), c); seg(-0.42, 0.24, 0.075, 0.1, a); seg(0.24, 0.5, 0.125, 0.13, b); seg(0.5, 0.53, 0.145, 0.145, a); seg(0.2, 0.25, 0.13, 0.13, a); seg(-0.45, -0.41, 0.09, 0.09, b); seg(-0.6, -0.45, 0.035, 0.045, b, 12); seg(0.531, 0.533, 0.115, 0.115, '#bfeaff'); p.add(rod([at(-0.3)[0], at(-0.3)[1] + 0.12, at(-0.3)[2]], [at(0.02)[0], at(0.02)[1] + 0.14, at(0.02)[2]], 0.025, 0.025, 8), b);
  },
  globe: (p, a, b) => {
    p.add(cyl(0.3, 0.34, 0.07, 24), b, 0, 0.035).add(lathe([[0.1, 0.07], [0.045, 0.16], [0.07, 0.3], [0.035, 0.42]], 14), b).add(new THREE.TorusGeometry(0.49, 0.025, 7, 30, Math.PI * 1.12), BRASS, 0, 0.95, 0, { rz: -Math.PI * 0.56 - 0.4 - Math.PI / 2 + Math.PI * 0.12 });
    p.wheel((q) => { q.add(ball(3), a, 0, 0, 0, { s: 0.42, shade: 0.1 }); const land = (la: number, lo: number, w: number, h: number, r: number) => { const g = ball(1).scale(w, h, 0.045).rotateZ(r).translate(0, 0, 0.405).rotateX(-la).rotateY(lo); q.add(g, '#8fcf7a'); q.add(ball(1).scale(w * 0.55, h * 0.5, 0.05).rotateZ(r).translate(0, 0, 0.412).rotateX(-la).rotateY(lo), '#f3dcb4'); }; land(0.5, 0.2, 0.17, 0.12, 0.3); land(-0.35, 0.6, 0.12, 0.17, -0.2); land(0.2, 1.7, 0.15, 0.1, 0.1); land(-0.5, 2.5, 0.12, 0.1, 0.6); land(0.55, 3.1, 0.2, 0.11, -0.1); land(-0.1, 3.9, 0.11, 0.15, 0.2); land(0.35, 5.1, 0.13, 0.14, 0.5); land(-0.6, 5.2, 0.13, 0.08, 0); for (const y of both) q.add(cyl(0.02, 0.02, 0.1, 8), BRASS, 0, y * 0.45, 0); }, -0.4, 0.95, 0.25);
  },
  horse_statue: (p, a, b) => {
    p.add(soft(0.92, 0.1, 0.66, 0.03), b, 0, 0.05).add(soft(0.8, 0.32, 0.54, 0.03), tone(b, 0.12), 0, 0.24).add(soft(0.9, 0.08, 0.62, 0.03), b, 0, 0.42).add(soft(0.34, 0.14, 0.02, 0.01), BRASS, 0, 0.25, 0.275);
    p.add(limb([-0.18, 0.86, 0], [0.12, 1.06, 0], 0.165), a).add(rod([0.1, 1.06, 0], [0.29, 1.46, 0], 0.14, 0.085, 12), a).add(ball(2), a, 0.29, 1.47, 0, { s: 0.09 }).add(limb([0.3, 1.47, 0], [0.47, 1.36, 0], 0.066), a); for (const z of both) p.add(cone(0.03, 0.1, 8), a, 0.25, 1.58, z * 0.045, { rz: 0.15 });
    for (let i = 0; i < 6; i++) p.add(ball(1), tone(a, -0.22), 0.2 - i * 0.045, 1.5 - i * 0.085, 0, { s: [0.06, 0.075, 0.045] }); p.add(tube([[-0.33, 0.92, 0], [-0.47, 0.9, 0], [-0.46, 0.66, 0], [-0.52, 0.52, 0]], 0.045, 10, 7), tone(a, -0.22));
    for (const z of both) { const k = z > 0 ? 0 : 0.07; p.add(limb([-0.22, 0.82, z * 0.09], [-0.12 + k, 0.64, z * 0.1], 0.068), a).add(limb([-0.12 + k, 0.64, z * 0.1], [-0.2 + k, 0.5, z * 0.1], 0.042), a).add(limb([0.16, 0.98, z * 0.09], [0.38 - k, 0.94 + k, z * 0.09], 0.048), a).add(limb([0.38 - k, 0.94 + k, z * 0.09], [0.34 - k, 0.78 + k, z * 0.09], 0.036), a); }
  },
  trophy_case: (p, a, b) => {
    p.add(soft(1.94, 0.44, 0.66, 0.04), a, 0, 0.23, -0.1).add(soft(2, 0.12, 0.72, 0.04), a, 0, 2.02, -0.1).add(soft(1.9, 1.5, 0.05, 0.02), tone(a, -0.34), 0, 1.22, -0.4).add(plate(rounded(star(5, 0.17, 0.09), 0.2), 0.05, 0.01), b, 0, 2.2, -0.08); for (const x of both) p.add(soft(0.08, 1.52, 0.08, 0.02), a, x * 0.92, 1.22, 0.18).add(soft(0.08, 1.52, 0.08, 0.02), a, x * 0.92, 1.22, -0.36).add(soft(0.86, 0.28, 0.03, 0.015), tone(a, 0.16), x * 0.46, 0.24, 0.24).add(ball(1), b, x * 0.08, 0.24, 0.27, { s: 0.028 });
    p.add(soft(1.8, 0.045, 0.5, 0.015), tone(a, 0.2), 0, 1.24, -0.1).shine(soft(1.7, 0.03, 0.1, 0.01), '#fff0c0', 0, 1.945, 0.08).pane(box(1.78, 1.46, 0.02), '#cfeeff', 0, 1.22, 0.2).light(0, 1.6, 0.6, '#ffe2a0', 0.45, 2.2);
    cup(p, 0, 1.27, -0.1, 1.25, b); cup(p, -0.55, 0.47, -0.1, 1.3, tone(b, 0.35)); cup(p, 0.55, 0.47, -0.1, 1.15, mix(b, '#e2785c', 0.35)); p.add(ball(2), '#ffd9e4', -0.56, 1.42, -0.1, { s: [0.16, 0.13, 0.1] }).add(cyl(0.12, 0.14, 0.05, 14), a, -0.56, 1.29, -0.1).add(cyl(0.13, 0.13, 0.03, 20), b, 0.56, 1.48, -0.06, { rx: Math.PI / 2 }).add(plate([[-0.1, 0], [0.1, 0], [0.04, -0.2], [-0.04, -0.2]], 0.02), '#3f6fd1', 0.56, 1.8, -0.08).add(cyl(0.16, 0.16, 0.04, 18), tone(a, 0.2), 0, 0.49, -0.1).add(ball(1), '#8fd0ff', 0, 0.63, -0.1, { s: [0.1, 0.15, 0.1] });
  },

  // Rugs: their rings and stripes lie side by side on one level, so that nothing flickers.
  round_rug: (p, a, b) => { const ring = (r0: number, r1: number, c: string) => p.add(new THREE.RingGeometry(r0, r1, 44), c, 0, 0.03, 0, { rx: -Math.PI / 2, shade: 0 }); ring(1.24, 1.4, a); ring(1.14, 1.24, b); ring(0.74, 1.14, tone(a, 0.3)); ring(0.64, 0.74, b); ring(0, 0.64, a); p.add(new THREE.CylinderGeometry(1.4, 1.42, 0.03, 44, 1, true), tone(a, -0.15), 0, 0.015); for (let i = 0; i < 40; i++) { const t = (i / 40) * 6.283; p.add(box(0.1, 0.02, 0.035), b, Math.cos(t) * 1.44, 0.012, Math.sin(t) * 1.44, { ry: -t }); } for (let i = 0; i < 12; i++) { const t = (i / 12) * 6.283; p.add(circleOn(0.12, 12), i % 2 ? b : a, Math.cos(t) * 0.94, 0.036, Math.sin(t) * 0.94, { shade: 0 }); } p.add(circleOn(0.26, 20), b, 0, 0.036, 0, { shade: 0 }); },
  striped_rug: (p, a, b) => { const c = [a, b, tone(a, 0.4), b, a, b, tone(a, 0.4), b, a]; c.forEach((x, i) => p.add(box(3.7 / 9, 0.03, 1.8), x, (i - 4) * (3.7 / 9), 0.015, 0, { shade: 0 })); for (const x of both) for (let i = 0; i < 13; i++) p.add(box(0.12, 0.02, 0.05), i % 2 ? b : tone(a, 0.4), x * 1.9, 0.012, -0.84 + i * 0.14); for (const x of [-4, 0, 4]) for (let i = 0; i < 4; i++) p.add(circleOn(0.1, 4), b, x * (3.7 / 9), 0.036, -0.63 + i * 0.42, { shade: 0 }); },
  star_rug: (p, a, b) => { const lay = (r0: number, r1: number, k: number, h: number) => plate(rounded(star(5, r0, r1), k), h, 0, 6).rotateX(-Math.PI / 2); p.add(lay(1.62, 1.02, 0.3, 0.03), a, 0, 0, 0.08, { shade: 0 }).add(lay(1.4, 0.88, 0.3, 0.006), tone(a, 0.22), 0, 0.03, 0.08, { shade: 0 }).add(lay(1.28, 0.8, 0.3, 0.006), a, 0, 0.034, 0.08, { shade: 0 }).add(lay(0.8, 0.44, 0.22, 0.008), b, 0, 0.038, 0.08, { shade: 0 }); for (let i = 0; i < 5; i++) { const t = Math.PI / 2 + (i / 5) * 6.283; p.add(circleOn(0.08, 10), b, Math.cos(t) * 1.02, 0.046, 0.08 - Math.sin(t) * 1.02, { shade: 0 }); } },

  sea_picture: (p, a, b) => {
    p.add(soft(1.78, 1.12, 0.1, 0.03), WHITE, 0, 0, 0.05).add(box(1.56, 0.9, 0.02), tone(a, 0.62), 0, 0, 0.1, { shade: 0.2 }).add(box(1.56, 0.36, 0.02), a, 0, -0.14, 0.106).add(box(1.56, 0.12, 0.02), tone(a, -0.12), 0, -0.02, 0.109).add(plate(wave(1.56, 0.2, 0.045, 1.4), 0.02), tone(a, 0.45), 0, -0.45, 0.11, { shade: 0 }).add(plate(wave(1.56, 0.15, 0.04, 1.4), 0.02), b, 0, -0.45, 0.118, { shade: 0 });
    p.add(cyl(0.12, 0.12, 0.02, 20), '#ffd76a', 0.46, 0.23, 0.108, { rx: Math.PI / 2, shade: 0 }).add(plate([[-0.17, 0], [0.17, 0], [0.11, -0.08], [-0.11, -0.08]], 0.02), '#e8604c', -0.3, -0.05, 0.12).add(plate([[0, 0], [0, 0.32], [0.17, 0.03]], 0.02), WHITE, -0.29, -0.02, 0.12, { shade: 0 }).add(plate([[0, 0.03], [0, 0.26], [-0.11, 0.05]], 0.02), '#ffd9c0', -0.32, -0.02, 0.12, { shade: 0 }); for (const [x, y, s] of [[-0.52, 0.3, 0.12], [-0.4, 0.32, 0.09], [0.12, 0.33, 0.08], [0.2, 0.31, 0.1]] as const) p.add(ball(1), WHITE, x, y, 0.112, { s: [s, s * 0.45, 0.012], shade: 0 });
  },
  wall_clock: (p, a, b) => {
    p.add(cyl(0.45, 0.45, 0.1, 36), b, 0, 0, 0.05, { rx: Math.PI / 2 }).add(cyl(0.385, 0.385, 0.02, 32), a, 0, 0, 0.1, { rx: Math.PI / 2, shade: 0.05 }); for (let i = 0; i < 12; i++) { const t = (i / 12) * 6.283, l = i % 3 ? 0.045 : 0.085; p.add(box(i % 3 ? 0.018 : 0.03, l, 0.01), b, Math.sin(t) * (0.34 - l / 2), Math.cos(t) * (0.34 - l / 2), 0.114, { rz: -t, shade: 0 }); } p.add(cyl(0.035, 0.035, 0.05, 12), '#e8604c', 0, 0, 0.125, { rx: Math.PI / 2 });
    // It shows the time of whoever is watching.
    const hand = (turns: (d: Date) => number, l: number, w: number) => p.move(b, (_t, o) => { const q = turns(new Date()) * 6.283; o.position.set(Math.sin(q) * l * 0.42, Math.cos(q) * l * 0.42, 0.122); o.rotation.z = -q; o.scale.set(w, l * 0.6, 0.008); }); hand((d) => ((d.getHours() % 12) + d.getMinutes() / 60) / 12, 0.2, 0.026); hand((d) => (d.getMinutes() + d.getSeconds() / 60) / 60, 0.29, 0.019);
  },
  island_map: (p, a, b) => {
    p.add(box(1.72, 1.02, 0.03), a, 0, 0, 0.03, { shade: 0.06 }).add(box(1.56, 0.86, 0.01), mix(a, '#6fc4d8', 0.55), 0, 0, 0.047, { shade: 0.04 }); for (const y of both) { p.add(cyl(0.045, 0.045, 1.86, 10), DARK, 0, y * 0.52, 0.05, { rz: Math.PI / 2 }); for (const x of both) p.add(ball(1), BRASS, x * 0.95, y * 0.52, 0.05, { s: 0.06 }); }
    // The islands lie where the world map has them.
    const at = (id: string): [number, number] => { const m = islandDef(id)!.map; return [(m.x - 50) * 0.0145, (50 - m.y) * 0.0078]; }, [cx, cy] = at('central'); for (const id of BUILT_IN) { const [x, y] = at(id), r = id === 'central' ? 0.15 : 0.12; p.add(ball(1), '#f6e3b0', x, y, 0.052, { s: [r * 1.25, r * 0.95, 0.012], shade: 0 }).add(ball(1), b, x, y, 0.056, { s: [r, r * 0.74, 0.016], shade: 0 }).add(ball(1), tone(b, 0.35), x + r * 0.3, y + r * 0.1, 0.062, { s: [r * 0.4, r * 0.3, 0.016], shade: 0 }); if (id !== 'central') for (let k = 2; k < 8; k++) p.add(ball(0), '#a8402f', cx + ((x - cx) * k) / 9, cy + ((y - cy) * k) / 9, 0.054, { s: [0.014, 0.014, 0.006], shade: 0 }); }
    p.add(plate(star(4, 0.085, 0.026), 0.008), '#a8402f', 0.63, -0.29, 0.05, { shade: 0 });
  },
  neon_sign: (p, a, b) => {
    p.add(soft(1.76, 0.96, 0.07, 0.05, 2), INK, 0, 0, 0.04); const line = (pts: V3[], c: string, closed = false) => p.shine(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), closed), 30, 0.024, 6, closed), c, 0, 0, 0.11);
    p.shine(new THREE.TorusGeometry(0.27, 0.026, 7, 28), a, -0.42, 0, 0.11); for (const x of both) p.shine(new THREE.CapsuleGeometry(0.03, 0.06, 3, 7), a, -0.42 + x * 0.09, 0.06, 0.11); p.shine(new THREE.TorusGeometry(0.1, 0.02, 6, 12, Math.PI), a, -0.42, -0.04, 0.11, { rz: Math.PI });
    line([[-0.02, -0.3, 0], [0.14, -0.2, 0], [0.3, -0.32, 0], [0.46, -0.2, 0], [0.62, -0.32, 0], [0.76, -0.22, 0]], b); const s = star(5, 0.26, 0.125); s.forEach(([x, y], i) => { const [u, v] = s[(i + 1) % s.length]!; p.shine(rod([x, y, 0], [u, v, 0], 0.023, 0.023, 6), b, 0.38, 0.12, 0.11); }); p.light(0, 0, 0.55, a, 1.15, 3.2).light(0.5, 0, 0.5, b, 0.5, 2.4);
  },
  dartboard: (p, a, b) => {
    p.add(cyl(0.46, 0.46, 0.07, 36), a, 0, 0, 0.035, { rx: Math.PI / 2 }); const ring = (r0: number, r1: number, f: (i: number) => string, z = 0.074) => { for (let i = 0; i < 14; i++) p.add(new THREE.RingGeometry(r0, r1, 3, 1, (i / 14) * 6.283, 6.283 / 14), f(i), 0, 0, z, { shade: 0 }); };
    ring(0.24, 0.37, (i) => (i % 2 ? CREAM : tone(a, 0.12))); ring(0.09, 0.2, (i) => (i % 2 ? CREAM : tone(a, 0.12))); ring(0.37, 0.41, (i) => (i % 2 ? '#4f9f6a' : b)); ring(0.2, 0.24, (i) => (i % 2 ? '#4f9f6a' : b)); p.add(circleOn(0.09, 16).rotateX(Math.PI / 2), '#4f9f6a', 0, 0, 0.074, { shade: 0 }).add(cyl(0.04, 0.04, 0.012, 12), b, 0, 0, 0.076, { rx: Math.PI / 2 });
    for (const [x, y, c] of [[0.06, 0.05, b], [-0.13, 0.16, '#ffc857'], [0.2, -0.12, '#58b7e0']] as const) { p.add(rod([x, y, 0.07], [x * 1.05, y + 0.02, 0.26], 0.008, 0.014, 6), '#8d93a8'); for (const r of [0, Math.PI / 2]) p.add(box(0.07, 0.008, 0.07), c, x * 1.05, y + 0.02, 0.28, { rz: r, shade: 0 }); }
  },
  bunting: (p, a, b) => { const at = (k: number): V3 => [-1.42 + k * 2.84, 0.16 - Math.sin(k * Math.PI) * 0.32, 0.06]; p.add(tube(Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.012, 20, 4), CREAM, 0, 0, 0, { shade: 0 }); for (const x of both) p.add(ball(1), BRASS, x * 1.42, 0.16, 0.05, { s: 0.045 }); for (let i = 0; i < 9; i++) { const [x, y, z] = at((i + 0.5) / 9), t = (i - 4) * 0.05; p.add(plate(rounded([[-0.14, 0], [0.14, 0], [0, -0.32]], 0.08), 0.016), [a, b, CREAM][i % 3]!, x, y, z, { rz: -t * 0.9, shade: 0.06 }); } },
  tapestry: (p, a, b) => {
    p.add(cyl(0.032, 0.032, 1.8, 10), DARK, 0, 0.66, 0.06, { rz: Math.PI / 2 }); for (const x of both) p.add(ball(1), b, x * 0.92, 0.66, 0.06, { s: 0.06 }); const cloth: [number, number][] = [[-0.76, 0.66], [-0.76, -0.56], [-0.38, -0.74], [0, -0.56], [0.38, -0.74], [0.76, -0.56], [0.76, 0.66]];
    p.add(plate(cloth, 0.03), b, 0, 0, 0.03, { shade: 0.05 }).add(plate(cloth.map(([x, y]) => [x * 0.92, y > 0 ? y : y * 0.92 + 0.01] as [number, number]), 0.01), a, 0, 0, 0.056, { shade: 0.1 }).add(box(1.4, 0.05, 0.012), b, 0, 0.5, 0.066, { shade: 0 });
    for (let i = 0; i < 12; i++) p.add(plate([[-0.045, 0], [0.045, 0], [0, i % 2 ? 0.17 : 0.12]], 0.008), b, Math.cos(i * 0.5236) * 0.225, 0.02 + Math.sin(i * 0.5236) * 0.225, 0.064, { rz: i * 0.5236 - Math.PI / 2, shade: 0 }); p.add(cyl(0.19, 0.19, 0.02, 24), b, 0, 0.02, 0.07, { rx: Math.PI / 2, shade: 0 }).add(cyl(0.12, 0.12, 0.02, 20), tone(a, 0.12), 0, 0.02, 0.075, { rx: Math.PI / 2, shade: 0 }); for (const x of both) for (const y of [0.3, -0.34]) p.add(plate(star(4, 0.1, 0.045), 0.01), tone(b, 0.35), x * 0.52, y, 0.064, { shade: 0 }); for (const x of [-0.38, 0.38]) p.add(cone(0.035, 0.12, 6), b, x, -0.8, 0.045);
  },
};
function circleOn(r: number, n: number) { return new THREE.CircleGeometry(r, n).rotateX(-Math.PI / 2); }
/** A strip of water or sand: flat below, waves on top. */
function wave(w: number, h: number, up: number, k: number): [number, number][] { return [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: 13 }, (_, i): [number, number] => [w / 2 - (i / 12) * w, h + Math.sin(i * k) * up * 0.5])]; }
