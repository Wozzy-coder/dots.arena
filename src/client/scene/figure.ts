import * as THREE from 'three';
import { loadCut, type Cut } from '../ui/cutout';

const N = 46, HEIGHT = 1.95, WIDTH = 1.85;
/** Blows a flat picture up into a soft body: the outline stays exactly the picture's, the middle bulges like a cushion. */
export function inflate(c: Pick<Cut, 'px' | 'w' | 'h'>): THREE.BufferGeometry {
  const long = Math.max(c.w, c.h), nx = Math.max(6, Math.round((N * c.w) / long)) + 2, ny = Math.max(6, Math.round((N * c.h) / long)) + 2, cell = long / N, size = Math.min(HEIGHT / c.h, WIDTH / c.w), W = nx + 1, at = (i: number, j: number) => j * W + i;
  // Alpha at each grid corner, averaged over its neighbourhood so the outline is smooth. The outermost ring lies outside the picture.
  const alpha = (px: number, py: number) => { const x = Math.floor(px), y = Math.floor(py); return x < 0 || y < 0 || x >= c.w || y >= c.h ? 0 : c.px[(y * c.w + x) * 4 + 3]! / 255; }, X = (i: number) => (i - 1) * cell, Y = (j: number) => (j - 1) * cell, a = new Float32Array(W * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { let s = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += alpha(X(i) + u * cell * 0.35, Y(j) + v * cell * 0.35); a[at(i, j)] = i === 0 || j === 0 || i === nx || j === ny ? 0 : s / 25; }
  const inside = (k: number) => a[k]! > 0.5, dist = new Float32Array(a.length).fill(1e6); for (let k = 0; k < a.length; k++) if (!inside(k)) dist[k] = 0;
  const relax = (i: number, j: number, di: number, dj: number, w: number) => { const p = i + di, q = j + dj; if (p >= 0 && q >= 0 && p <= nx && q <= ny) dist[at(i, j)] = Math.min(dist[at(i, j)]!, dist[at(p, q)]! + w); };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) for (const [x, y, w] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]] as const) relax(i, j, x, y, w);
  for (let j = ny; j >= 0; j--) for (let i = nx; i >= 0; i--) for (const [x, y, w] of [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]] as const) relax(i, j, x, y, w);
  const R = Math.min(N * 0.36, Math.max(...dist)); let z = Float32Array.from(dist, (d) => (d <= 0 ? 0 : Math.sqrt(Math.min(d, R) * (2 * R - Math.min(d, R))) * 0.72));
  for (let pass = 0; pass < 3; pass++) { const o = z.slice(); for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = at(i, j); if (inside(k)) o[k] = (z[k]! * 2 + z[k - 1]! + z[k + 1]! + z[k - W]! + z[k + W]!) / 6; } z = o; }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], front = new Int32Array(a.length).fill(-1), back = new Int32Array(a.length).fill(-1);
  const put = (x: number, y: number, d: number) => { pos.push((x - c.w / 2) * size, (c.h - y) * size, d * cell * size); uv.push(x / c.w, y / c.h); return pos.length / 3 - 1; };
  const vertex = (i: number, j: number) => {
    const k = at(i, j); if (front[k]! >= 0) return; if (inside(k)) { front[k] = put(X(i), Y(j), z[k]!); back[k] = put(X(i), Y(j), -z[k]!); return; }
    // A corner outside the outline is pulled onto it and shared by both halves, which closes the body.
    const v = (p: number, q: number) => (p < 0 || q < 0 || p > nx || q > ny ? 0 : a[at(p, q)]!), gx = (2 * (v(i + 1, j) - v(i - 1, j)) + v(i + 1, j - 1) - v(i - 1, j - 1) + v(i + 1, j + 1) - v(i - 1, j + 1)) / 8, gy = (2 * (v(i, j + 1) - v(i, j - 1)) + v(i - 1, j + 1) - v(i - 1, j - 1) + v(i + 1, j + 1) - v(i + 1, j - 1)) / 8, len = Math.hypot(gx, gy) || 1, f = Math.min(1.1, (0.5 - a[k]!) / len);
    front[k] = back[k] = put(X(i) + (gx / len) * f * cell, Y(j) + (gy / len) * f * cell, 0);
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] as const; if (!q.some(inside)) continue; vertex(i, j); vertex(i + 1, j); vertex(i + 1, j + 1); vertex(i, j + 1);
    for (const [s, flip] of [[front, false], [back, true]] as const) { const [p0, p1, p2, p3] = q.map((k) => s[k]!) as [number, number, number, number]; for (const t of [[p0, p3, p2], [p0, p2, p1]]) idx.push(...(flip ? [t[0]!, t[2]!, t[1]!] : t)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
interface Body { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; tex: THREE.DataTexture; users: number }
const bodies = new Map<string, Promise<Body>>();
/** Bodies are shared between every place that shows the same picture and freed with the last one. */
export async function takeBody(url: string): Promise<{ mesh: THREE.Mesh; release: () => void }> {
  let p = bodies.get(url);
  if (!p) { p = loadCut(url).then((c) => { const tex = new THREE.DataTexture(c.px, c.w, c.h, THREE.RGBAFormat); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true; return { geo: inflate(c), tex, mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.22 }), users: 0 }; }); bodies.set(url, p); p.catch(() => bodies.delete(url)); }
  const b = await p; b.users++; const mesh = new THREE.Mesh(b.geo, b.mat); mesh.castShadow = true; let done = false;
  return { mesh, release() { if (done) return; done = true; if (--b.users === 0) { b.geo.dispose(); b.tex.dispose(); b.mat.dispose(); bodies.delete(url); } } };
}
