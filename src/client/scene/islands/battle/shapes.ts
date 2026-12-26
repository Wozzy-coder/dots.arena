import * as THREE from 'three';
import type { Vec } from '../../../../shared/world/terrain';

export type P3 = [number, number, number];
/** A point of a line on the ground and which way is outside. Lines run clockwise as seen from above. */
export interface Edge extends Vec { nx: number; nz: number }

/** A surface from a function of two numbers between 0 and 1. It faces the side from which `u`, then `v`, turns to the left. */
export function sheet(nu: number, nv: number, f: (u: number, v: number) => P3) {
  const pos: number[] = [], idx: number[] = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pos.push(...f(i / nu, j / nv));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** Turned on a lathe: [radius, height] from the bottom to the top. */
export const lathe = (pts: readonly (readonly [number, number])[], n = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
export const tube = (pts: readonly P3[], r: number, n = 24, k = 6, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, k, closed);
export const hoop = (R: number, r: number, n = 40, k = 6) => new THREE.TorusGeometry(R, r, k, n);
/** A plate with round corners lying on y = 0. */
export function slab(w: number, d: number, r: number, h: number, n = 4) {
  const s = new THREE.Shape(), x = w / 2, y = d / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: n }).rotateX(-Math.PI / 2);
}
/** Outline of a rectangle with round corners. */
export function rectLine(x0: number, z0: number, x1: number, z1: number, r: number, n = 5): Edge[] {
  return ([[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]] as const).flatMap(([cx, cz, q]) => Array.from({ length: n + 1 }, (_, i) => { const a = (q + i / n) * (Math.PI / 2), nx = Math.cos(a), nz = Math.sin(a); return { x: cx + nx * r, z: cz + nz * r, nx, nz }; }));
}
export const ringLine = (cx: number, cz: number, rx: number, n: number, a0 = 0, a1 = Math.PI * 2, rz = rx): Edge[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n, nx = Math.cos(a) / rx, nz = Math.sin(a) / rz, l = Math.hypot(nx, nz); return { x: cx + Math.cos(a) * rx, z: cz + Math.sin(a) * rz, nx: nx / l, nz: nz / l }; });
/** The same line, further out. */
export const out = (l: readonly Edge[], d: number): Edge[] => l.map((e) => ({ ...e, x: e.x + e.nx * d, z: e.z + e.nz * d }));
/** Follows a line with one side of a profile, from `a` to `b`, each [outwards, up]. Up and over the top gives the faces one sees. */
export const along = (l: readonly Edge[], a: readonly [number, number], b: readonly [number, number], closed = false) => { const n = l.length - (closed ? 0 : 1); return sheet(n, 1, (u, v) => { const e = l[Math.round(u * n) % l.length]!, d = a[0] + (b[0] - a[0]) * v; return [e.x + e.nx * d, a[1] + (b[1] - a[1]) * v, e.z + e.nz * d]; }); };
/** A painted area, with a hole where something else lies: nothing is painted twice at almost the same height. */
export const area = (outer: readonly Vec[], hole?: readonly Vec[]) => { const v = (l: readonly Vec[]) => l.map((p) => new THREE.Vector2(p.x, -p.z)), s = new THREE.Shape(v(outer)); if (hole) s.holes.push(new THREE.Path(v(hole))); return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); };
/** Closes the end of something that was drawn along a line. */
export function cap(e: Edge, profile: readonly (readonly [number, number])[]) {
  const s = new THREE.ShapeGeometry(new THREE.Shape(profile.map(([d, y]) => new THREE.Vector2(d, y)))), p = s.attributes.position!, i = [...s.index!.array]; for (let k = 0; k < p.count; k++) p.setXYZ(k, e.x + e.nx * p.getX(k), p.getY(k), e.z + e.nz * p.getX(k));
  s.setIndex([...i, ...i.slice().reverse()]); const f = s.toNonIndexed(); f.computeVertexNormals(); return f;
}
/** An upright band around a rectangle with round corners. */
export const band = (w: number, d: number, r: number, y0: number, y1: number, n = 2) => along(rectLine(-w / 2, -d / 2, w / 2, d / 2, r, n), [0, y0], [0, y1], true);
/** A frame of width `t` around a picture that looks along `+z`, and `d` deep. */
export const frame = (w: number, h: number, r: number, t: number, d: number) => [area(rectLine(-w / 2 - t, -h / 2 - t, w / 2 + t, h / 2 + t, r + t, 3), rectLine(-w / 2, -h / 2, w / 2, h / 2, r, 3)).rotateX(Math.PI / 2), band(w + t * 2, h + t * 2, r + t, -d, 0, 3).rotateX(Math.PI / 2)];
/** A plate that stands upright, its front towards `+z`. */
export const panel = (w: number, h: number, r: number, d: number, n = 3) => slab(w, h, r, d, n).rotateX(Math.PI / 2);
/** Half an ellipse from the right over the top to the left. */
export const bow = (a: number, b: number, u: number): [number, number] => [Math.cos(u * Math.PI) * a, Math.sin(u * Math.PI) * b];
