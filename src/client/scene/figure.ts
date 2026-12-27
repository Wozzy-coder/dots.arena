import * as THREE from 'three';
import { loadCut, type Cut } from '../ui/cutout';
import { outline } from '../ui/outline';
import type { Figure } from './wear';

const N = 60, /** seen from far away */ FEW = 24, HEIGHT = 1.95, WIDTH = 1.85, scaleOf = (c: Pick<Cut, 'w' | 'h'>) => Math.min(HEIGHT / c.h, WIDTH / c.w);
/** Turns a flat picture into a solid body: outline and proportions stay exactly the picture's, only the rim is rounded. */
export function inflate(c: Pick<Cut, 'px' | 'w' | 'h'>, n = N): THREE.BufferGeometry {
  const long = Math.max(c.w, c.h), nx = Math.max(6, Math.round((n * c.w) / long)) + 2, ny = Math.max(6, Math.round((n * c.h) / long)) + 2, cell = long / n, size = scaleOf(c), W = nx + 1, at = (i: number, j: number) => j * W + i;
  // Alpha at each grid corner, averaged over its neighbourhood so the outline is smooth. The outermost ring lies outside the picture.
  const alpha = (px: number, py: number) => { const x = Math.floor(px), y = Math.floor(py); return x < 0 || y < 0 || x >= c.w || y >= c.h ? 0 : c.px[(y * c.w + x) * 4 + 3]! / 255; }, X = (i: number) => (i - 1) * cell, Y = (j: number) => (j - 1) * cell, a = new Float32Array(W * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { let s = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += alpha(X(i) + u * cell * 0.35, Y(j) + v * cell * 0.35); a[at(i, j)] = i === 0 || j === 0 || i === nx || j === ny ? 0 : s / 25; }
  const inside = (k: number) => a[k]! > 0.5, dist = new Float32Array(a.length).fill(1e6); for (let k = 0; k < a.length; k++) if (!inside(k)) dist[k] = 0;
  const relax = (i: number, j: number, di: number, dj: number, w: number) => { const p = i + di, q = j + dj; if (p >= 0 && q >= 0 && p <= nx && q <= ny) dist[at(i, j)] = Math.min(dist[at(i, j)]!, dist[at(p, q)]! + w); };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) for (const [x, y, w] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]] as const) relax(i, j, x, y, w);
  for (let j = ny; j >= 0; j--) for (let i = nx; i >= 0; i--) for (const [x, y, w] of [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]] as const) relax(i, j, x, y, w);
  const R = Math.min(n * 0.2, Math.max(...dist)); let z = Float32Array.from(dist, (d) => (d <= 0 ? 0 : Math.sqrt(Math.min(d, R) * (2 * R - Math.min(d, R))) * 0.78));
  for (let pass = 0; pass < 3; pass++) { const o = z.slice(); for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = at(i, j); if (inside(k)) o[k] = (z[k]! * 2 + z[k - 1]! + z[k + 1]! + z[k - W]! + z[k + W]!) / 6; } z = o; }
  const pos: number[] = [], uv: number[] = [], sides: [number[], number[]] = [[], []], front = new Int32Array(a.length).fill(-1), back = new Int32Array(a.length).fill(-1);
  const put = (x: number, y: number, d: number) => { pos.push((x - c.w / 2) * size, (c.h - y) * size, d * cell * size); uv.push(x / c.w, y / c.h); return pos.length / 3 - 1; };
  const vertex = (i: number, j: number) => {
    const k = at(i, j); if (front[k]! >= 0) return; if (inside(k)) { front[k] = put(X(i), Y(j), z[k]!); back[k] = put(X(i), Y(j), -z[k]!); return; }
    // A corner outside the outline is pulled onto it and shared by both halves, which closes the body.
    const v = (p: number, q: number) => (p < 0 || q < 0 || p > nx || q > ny ? 0 : a[at(p, q)]!), gx = (2 * (v(i + 1, j) - v(i - 1, j)) + v(i + 1, j - 1) - v(i - 1, j - 1) + v(i + 1, j + 1) - v(i - 1, j + 1)) / 8, gy = (2 * (v(i, j + 1) - v(i, j - 1)) + v(i - 1, j + 1) - v(i - 1, j - 1) + v(i + 1, j + 1) - v(i + 1, j - 1)) / 8, len = Math.hypot(gx, gy) || 1, f = Math.min(1.1, (0.5 - a[k]!) / len);
    front[k] = back[k] = put(X(i) + (gx / len) * f * cell, Y(j) + (gy / len) * f * cell, 0);
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] as const; if (!q.some(inside)) continue; vertex(i, j); vertex(i + 1, j); vertex(i + 1, j + 1); vertex(i, j + 1);
    for (const [s, flip] of [[front, false], [back, true]] as const) { const [p0, p1, p2, p3] = q.map((k) => s[k]!) as [number, number, number, number]; for (const t of [[p0, p3, p2], [p0, p2, p1]]) sides[flip ? 1 : 0].push(...(flip ? [t[0]!, t[2]!, t[1]!] : t)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex([...sides[0], ...sides[1]]); g.addGroup(0, sides[0].length, 0); g.addGroup(sides[0].length, sides[1].length, 1); g.computeVertexNormals();
  /** How far the body reaches forward (and back) at a place, for the clothes. */
  g.userData.depth = (x: number, y: number) => { const u = Math.max(0, Math.min(nx - 0.001, (x / size + c.w / 2) / cell + 1)), v = Math.max(0, Math.min(ny - 0.001, (c.h - y / size) / cell + 1)), i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j; return ((z[at(i, j)]! * (1 - p) + z[at(i + 1, j)]! * p) * (1 - q) + (z[at(i, j + 1)]! * (1 - p) + z[at(i + 1, j + 1)]! * p) * q) * cell * size; };
  return g;
}
/** A picture as its clothes see it, measured on its outline. */
function figureOf(c: Cut, depth: (x: number, y: number) => number): Figure {
  const o = outline(c), k = scaleOf(c), clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)), X = (x: number) => (x - c.w / 2) * k, Y = (y: number) => (c.h - y) * k, row = (y: number) => c.h - y / k, ends = ([a, b]: [number, number]) => [X((a + b) / 2), ((b - a) / 2) * k] as const;
  const x = X(o.x), top = Y(o.top), neck = Y(o.neck), size = clamp((o.r * k) / 0.56, 0.5, 1.4); let wide = 0, thick = 0; for (let i = 0; i <= 12; i++) { const y = top * (i / 12); wide = Math.max(wide, y <= neck + size * 0.3 ? ends(o.body(row(y)))[1] : 0); thick = Math.max(thick, depth(x, y)); }
  const bulk = clamp(wide / 0.57, 0.6, 1.5), back = neck > top * 0.5 ? neck - 0.3 * bulk : neck + 0.1 * bulk, hold = Math.max(0.35, back - 0.12 * bulk), e = o.eyes && { x: X(o.eyes.x), y: Y(o.eyes.y), gap: o.eyes.gap * k };
  return {
    made: new Map(), picture: true, size, bulk, deep: clamp((thick + 0.08) / (0.56 * size), 0.42, 1), x, top, brow: e ? e.y + e.gap * 0.36 : top - o.r * k * 0.32, neck, shoulder: neck + 0.04 * size, back, foot: 0, eyes: e && { ...e, z: Math.max(depth(e.x - e.gap / 2, e.y), depth(e.x + e.gap / 2, e.y), depth(e.x, e.y)) }, grip: [X(o.span(row(hold))[1]) + 0.03, hold, 0.1], half: (y) => ends(o.body(row(y)))[1],
    on(a, y, m = 0) { const [mid, w] = ends(o.body(row(y))), s = Math.sin(a), q = Math.cos(a); return [mid + s * (w + m), y, Math.sign(q) * depth(mid + s * w * 0.97, y) + q * m]; },
    hang(a, y, m = 0) {
      if (y >= neck) return this.on(a, y, m); let l = Infinity, r = -Infinity; for (let i = 0; i <= 8; i++) { const [p, q] = o.span(row(y + ((neck - y) * i) / 8)); l = Math.min(l, p); r = Math.max(r, q); }
      const [mid, w] = ends([l, r]), s = Math.sin(a), q = Math.cos(a), px = mid + s * w * 0.97; let z = 0; for (let i = 0; i <= 8; i++) z = Math.max(z, depth(px, y + ((neck - y) * i) / 8)); return [mid + s * (w + m), y, Math.sign(q) * z + q * m];
    },
  };
}
/** The picture shows the front only. The back wears the same colours without the face, so a Dot seen from behind has its back to you. */
function backside(c: Pick<Cut, 'px' | 'w' | 'h'>) {
  const { w, h, px } = c, R = Math.round(Math.max(w, h) * 0.13), col = new Float32Array(w * h * 4), out = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { const a = px[i * 4 + 3]! > 100 ? 1 : 0; for (let k = 0; k < 3; k++) col[i * 4 + k] = px[i * 4 + k]! * a; col[i * 4 + 3] = a; }
  const blur = (n: number, m: number, at: (i: number, j: number) => number) => { const o = new Float32Array(col.length); for (let j = 0; j < m; j++) { const s = [0, 0, 0, 0]; for (let i = -R; i < n; i++) { if (i + R < n) for (let k = 0; k < 4; k++) s[k]! += col[at(i + R, j) * 4 + k]!; if (i - R - 1 >= 0) for (let k = 0; k < 4; k++) s[k]! -= col[at(i - R - 1, j) * 4 + k]!; if (i >= 0) for (let k = 0; k < 4; k++) o[at(i, j) * 4 + k] = s[k]!; } } col.set(o); };
  for (let p = 0; p < 2; p++) { blur(w, h, (i, j) => j * w + i); blur(h, w, (i, j) => i * w + j); }
  for (let i = 0; i < w * h; i++) { const a = col[i * 4 + 3]! || 1; for (let k = 0; k < 3; k++) out[i * 4 + k] = col[i * 4 + 3]! > 0.01 ? col[i * 4 + k]! / a : px[i * 4 + k]!; out[i * 4 + 3] = 255; } return out;
}
interface Body { geo: THREE.BufferGeometry; mats: THREE.MeshStandardMaterial[]; tex: THREE.DataTexture[]; users: number; cut: Cut; figure?: Figure }
const bodies = new Map<string, Promise<Body>>();
/** Bodies are shared between every place that shows the same picture and freed with the last one. */
export async function takeBody(url: string): Promise<{ mesh: THREE.Mesh; figure: () => Figure; release: () => void }> {
  let p = bodies.get(url);
  if (!p) { p = loadCut(url).then((c) => {
    const tex = [c.px, backside(c)].map((px) => { const t = new THREE.DataTexture(px, c.w, c.h, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; });
    // Mostly lit by itself: the colours on the island are the colours of the picture, with only a hint of shade for volume.
    const geo = inflate(c); geo.userData.make = () => inflate(c, FEW); return { geo, tex, mats: tex.map((t) => new THREE.MeshStandardMaterial({ map: t, color: '#474747', roughness: 1, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.74 })), users: 0, cut: c };
  }); bodies.set(url, p); p.catch(() => bodies.delete(url)); }
  const b = await p; b.users++; const mesh = new THREE.Mesh(b.geo, b.mats); mesh.castShadow = true; let done = false;
  return { mesh, figure: () => (b.figure ??= figureOf(b.cut, b.geo.userData.depth)), release() { if (done) return; done = true; if (--b.users === 0) { b.geo.dispose(); for (const x of [...b.tex, ...b.mats, ...(b.figure?.made.values() ?? [])]) x.dispose(); bodies.delete(url); } } };
}
