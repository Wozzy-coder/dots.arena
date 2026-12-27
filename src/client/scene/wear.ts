import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { itemDef, type Slot } from '../../shared/items';
import type { Avatar } from '../../shared/types';
import type { Pose } from './avatars';

/** Clothes and accessories: one small model for every wearable of the catalogue, fitted to any body. Looks only. */
export type V3 = [number, number, number];
/** A body, as the things it wears see it. Built characters are measured from the middle of the body, pictures from the ground; front = +z. */
export interface Figure {
  /** Geometry that fits this body only. Built shapes keep theirs, pictures free it with the body. */
  made: Map<string, THREE.BufferGeometry>; picture: boolean;
  /** Size of the head and of the body compared with a built character, and how deep the head is for its width. */
  size: number; bulk: number; deep: number;
  /** Middle and top of the head, how low a hat may come. */
  x: number; top: number; brow: number;
  /** Where a scarf lies in front and at the sides, the middle of the back, the ground. */
  neck: number; shoulder: number; back: number; foot: number;
  /** Between the eyes: place on the skin and distance. Unknown for some pictures. */
  eyes: { x: number; y: number; z: number; gap: number } | null;
  /** Where a picture holds things. Built characters have a hand. */
  grip?: V3;
  half(y: number): number;
  /** A point `m` above the skin at an angle around the body: 0 = front, a quarter turn = +x, half a turn = back. */
  on(angle: number, y: number, m?: number): V3;
  /** The same for something that hangs from the shoulders: below the widest place it falls straight down. */
  hang(angle: number, y: number, m?: number): V3;
}

// ---------- the five built shapes ----------
const oval = (rx: number, ry: number, rz: number, cy = 0) => (y: number): [number, number] => { const k = Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2)); return [rx * k, rz * k]; };
const DROP = [[-0.56, 0], [-0.52, 0.3], [-0.32, 0.5], [-0.05, 0.56], [0.25, 0.47], [0.52, 0.27], [0.72, 0.1], [0.82, 0]] as const, PUFFS = [[0, 0.02, 0.5], [0.34, -0.12, 0.32], [0.2, 0.29, 0.32], [0, -0.22, 0.42]] as const;
/** Distance to the skin of the cloud in one direction: the puffs, with the valleys between them half filled. */
const cloudy = (a: number, y: number, egg: number) => { let far = 0; for (const [x, h, r] of PUFFS) { const q = r * r - (y - h) ** 2; for (const c of q > 0 ? [x, -x] : []) { const d = Math.sin(a) * c, e = q - c * c + d * d; if (e > 0) far = Math.max(far, d + Math.sqrt(e)); } } return (far + egg) / 2; };
const built = (at: (y: number) => [number, number], top: number, ey: number, front: number, skin?: (a: number, y: number, egg: number) => number): Figure => ({
  made: new Map(), picture: false, size: 1, bulk: 1, deep: 1, x: 0, top, brow: ey + 0.17, neck: ey - 0.27, shoulder: 0.14, back: -0.06, foot: -0.95, eyes: { x: 0, y: ey, z: front, gap: 0.34 }, half: (y) => at(y)[0],
  on(a, y, m = 0) { const [x, z] = at(y); if (!skin) return [Math.sin(a) * (x + m), y, Math.cos(a) * (z + m)]; const r = skin(a, y, x && z ? 1 / Math.hypot(Math.sin(a) / x, Math.cos(a) / z) : 0) + m; return [Math.sin(a) * r, y, Math.cos(a) * r]; }, hang(a, y, m) { const p = this.on(a, Math.max(y, -0.03), m); return [p[0], y, p[2]]; },
});
export const BUILT: Record<Avatar['shape'], Figure> = {
  round: built(oval(0.58, 0.56, 0.54), 0.56, 0.1, 0.53), gem: built(oval(0.55, 0.645, 0.53, 0.02), 0.66, 0.1, 0.5),
  bean: built((y) => { const d = y > 0.33 ? y - 0.33 : y < -0.17 ? -0.17 - y : 0, r = Math.sqrt(Math.max(0, 0.47 ** 2 - d * d)); return [r, r]; }, 0.8, 0.26, 0.47),
  drop: built((y) => { const i = Math.max(1, DROP.findIndex(([h]) => h >= y)), [y0, r0] = DROP[i - 1]!, [y1, r1] = DROP[i]!, r = Math.max(0, r0 + (r1 - r0) * Math.max(0, Math.min(1, (y - y0) / (y1 - y0)))); return y > 0.82 ? [0, 0] : [r, r]; }, 0.82, 0.1, 0.54),
  cloud: built((y) => PUFFS.reduce<[number, number]>((s, [x, h, r]) => { const k = Math.sqrt(Math.max(0, r * r - (y - h) ** 2)); return k ? [Math.max(s[0], x + k), Math.max(s[1], k)] : s; }, [0, 0]), 0.6, 0.1, 0.49, cloudy),
};

// ---------- modelling ----------
const matte = { vertexColors: true, roughness: 0.72 };
/** Shared by everybody. `cloth` looks like `matte`; it is its own because it bends. `light` is glass, glow and flames: unlit, with transparency per corner. */
const mats = { matte: new THREE.MeshStandardMaterial(matte), cloth: new THREE.MeshStandardMaterial(matte), shiny: new THREE.MeshStandardMaterial({ ...matte, roughness: 0.28 }), light: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }), /** for many small pieces at once */ air: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }) };
type Look = keyof typeof mats;
const TAU = Math.PI * 2, { sin, cos, max, min, abs, PI } = Math, C1 = new THREE.Color(), C2 = new THREE.Color(), O: V3 = [0, 0, 0];
const mix = (a: string, b: string, k: number) => `#${C1.set(a).lerp(C2.set(b), k).getHexString()}`, pale = (c: string, k = 0.4) => mix(c, '#ffffff', k), deep = (c: string, k = 0.3) => mix(c, '#241c3c', k);
const clamp = (x: number, a: number, b: number) => max(a, min(b, x)), smooth = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, pow = (v: number, e: number) => Math.sign(v) * abs(v) ** e, vec = (p: V3) => new THREE.Vector3(...p);
/** Turns that stand a flat shape (up = y, front = z) on the skin: by its angle around the body and its lean upwards, or by its two axes. */
const facing = (a: number, up = 0, roll = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-up, a, roll, 'YXZ'));
const aim = (up: THREE.Vector3, front: THREE.Vector3) => { const y = up.clone().normalize(), x = new THREE.Vector3().crossVectors(y, front).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y))); };
type Per<T> = T | ((triangle: number, p: THREE.Vector3) => T);
/** Small coloured shapes pressed into one geometry, with the same soft shading as the islands' props. */
class Clay {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private see: number[] = [];
  add(g: THREE.BufferGeometry, ink: Per<string>, at: V3 = O, turn: V3 | THREE.Quaternion = O, s: number | V3 = 1, { shade = 0.18, alpha = 1 as Per<number> } = {}) {
    const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position!, n = q.attributes.normal!, v = new THREE.Vector3(), from = this.pos.length / 3, c = new THREE.Color(); let last = '';
    for (let i = 0; i < p.count; i++) { const t = Math.floor(i / 3); v.fromBufferAttribute(p, i); const k = typeof ink === 'string' ? ink : ink(t, v); if (k !== last) c.set((last = k)); this.col.push(c.r, c.g, c.b); this.see.push(typeof alpha === 'function' ? alpha(t, v) : alpha); }
    q.applyMatrix4(new THREE.Matrix4().compose(vec(at), Array.isArray(turn) ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)) : turn, typeof s === 'number' ? new THREE.Vector3(s, s, s) : vec(s))); q.computeBoundingBox(); const b = q.boundingBox!, h = b.max.y - b.min.y || 1;
    for (let i = 0; i < p.count; i++) { const l = 1 - shade + shade * 1.3 * ((p.getY(i) - b.min.y) / h); for (let k = 0; k < 3; k++) this.col[(from + i) * 3 + k]! *= l; this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    q.dispose(); g.dispose(); return this;
  }
  bake(look: Look) { const g = new THREE.BufferGeometry(), clear = look === 'light' || look === 'air', col = clear ? this.see.flatMap((a, i) => [this.col[i * 3]!, this.col[i * 3 + 1]!, this.col[i * 3 + 2]!, a]) : this.col; g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, clear ? 4 : 3)); return g; }
}
const solid = (pos: number[], idx: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
const ball = (d = 1) => new THREE.IcosahedronGeometry(1, d), brick = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 1, r), hoop = (r: number, t: number, n = 24, m = 6, arc = TAU) => new THREE.TorusGeometry(r, t, m, n, arc);
/** A turned shape, given as radius and height from the bottom up. `bend` may move every point afterwards. */
function spin(p: readonly (readonly [number, number])[], n = 24, bend?: (v: THREE.Vector3, a: number, row: number) => void) {
  const pos: number[] = [], idx: number[] = [], v = new THREE.Vector3(); p.forEach(([r, y], j) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU; v.set(sin(a) * r, y, cos(a) * r); bend?.(v, a, j); pos.push(v.x, v.y, v.z); } });
  for (let j = 0; j < p.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n); idx.push(a, b, a + n, b, b + n, a + n); } return solid(pos, idx);
}
/** The row (along the way) of a triangle of `spin` or `sweep` with n sides, and its place around. */
const row = (t: number, n: number) => Math.floor(t / 2 / n), side = (t: number, n: number) => Math.floor(t / 2) % n;
/** A soft cushion whose outline depends on the angle (0 = up): stars, petals, leaves, wings. */
function puff(r: (a: number) => number, thick: number, n = 30, rings = 2) {
  const pos: number[] = [0, 0, thick, 0, 0, -thick], idx: number[] = [], at = (k: number, i: number, back: boolean) => (k === rings ? 2 + (rings - 1) * 2 * n + (i % n) : 2 + (k - 1) * 2 * n + (back ? n : 0) + (i % n));
  for (let k = 1; k <= rings; k++) for (const s of k === rings ? [0] : [1, -1]) for (let i = 0; i < n; i++) { const a = (i / n) * TAU, q = sin((k / rings) * PI / 2), d = r(a) * q; pos.push(sin(a) * d, cos(a) * d, s * thick * Math.sqrt(1 - q * q)); }
  for (let i = 0; i < n; i++) { idx.push(0, at(1, i + 1, false), at(1, i, false), 1, at(1, i, true), at(1, i + 1, true)); for (let k = 1; k < rings; k++) for (const back of [false, true]) { const a = at(k, i, back), b = at(k, i + 1, back), c = at(k + 1, i, back), d = at(k + 1, i + 1, back); idx.push(...(back ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); } }
  return solid(pos, idx);
}
const starry = (r: number, inner = 0.52, n = 5) => (a: number) => r * (inner + (1 - inner) * (abs((((a * n) / TAU) % 1 + 1) % 1 - 0.5) * 2) ** 1.35), leafy = (l: number, w: number) => (a: number) => 1 / ((abs(cos(a)) / l) ** 1.35 + (abs(sin(a)) / w) ** 1.35) ** (1 / 1.35), bloom = (r: number, n = 5) => (a: number) => r * (0.5 + 0.5 * abs(cos((a * n) / 2)) ** 0.55);
interface Step { p: THREE.Vector3; /** direction of the thickness */ n: THREE.Vector3; w: number; h: number }
/** A strap, cord or horn along a path, `w` half wide and `h` half thick. */
function sweep(s: Step[], { sides = 8, closed = false, square = 2 } = {}) {
  const pos: number[] = [], idx: number[] = [], n = s.length, t = new THREE.Vector3(), b = new THREE.Vector3(), u = new THREE.Vector3();
  s.forEach((x, i) => { const a = s[closed ? (i + n - 1) % n : max(0, i - 1)]!, c = s[closed ? (i + 1) % n : min(n - 1, i + 1)]!; t.subVectors(c.p, a.p).normalize(); b.crossVectors(x.n, t).normalize(); u.crossVectors(t, b); for (let j = 0; j < sides; j++) { const q = ((j + 0.5) / sides) * TAU, w = pow(cos(q), 2 / square) * x.w, h = pow(sin(q), 2 / square) * x.h; pos.push(x.p.x + b.x * w + u.x * h, x.p.y + b.y * w + u.y * h, x.p.z + b.z * w + u.z * h); } });
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < sides; j++) { const a = i * sides + j, c = i * sides + ((j + 1) % sides), k = ((i + 1) % n) * sides; idx.push(a, c, k + j, c, k + ((j + 1) % sides), k + j); }
  if (!closed) for (const [i, f] of [[0, 1], [n - 1, 0]] as const) { const m = pos.length / 3; pos.push(s[i]!.p.x, s[i]!.p.y, s[i]!.p.z); for (let j = 0; j < sides; j++) { const a = i * sides + j, c = i * sides + ((j + 1) % sides); idx.push(...(f ? [m, c, a] : [m, a, c])); } }
  return solid(pos, idx);
}
/** A path through points, round (or `flat` in one direction), with a radius that may change on the way. */
const rope = (pts: V3[], r: number | ((t: number) => number), n = 16, sides = 7, across: V3 = [0, 0, 1], flat = 1) => { const c = new THREE.CatmullRomCurve3(pts.map(vec)), f = typeof r === 'number' ? () => r : r; return sweep(Array.from({ length: n + 1 }, (_, i) => ({ p: c.getPoint(i / n), n: vec(across), w: f(i / n), h: f(i / n) * flat })), { sides }); };
/** Something flat that lies on the body, along angles and heights. */
const strap = (f: Figure, path: (t: number) => readonly [angle: number, y: number], w: number | ((t: number) => number), h: number, m: number | ((t: number) => number), n = 28, closed = false, sides = 8) => sweep(Array.from({ length: closed ? n : n + 1 }, (_, i) => { const t = i / n, [a, y] = path(t), q = typeof m === 'number' ? m : m(t), p = vec(f.hang(a, y, q)); return { p, n: vec(f.hang(a, y, q + 0.1)).sub(p).normalize(), w: typeof w === 'number' ? w : w(t), h }; }), { closed, sides, square: sides < 8 ? 2 : 3 });
const around = (t: number) => (t - 0.5) * TAU, along = (p: [number, number][]) => { const c = new THREE.CatmullRomCurve3(p.map(([a, y]) => new THREE.Vector3(a, y, 0))); return (t: number) => { const v = c.getPoint(t); return [v.x, v.y] as const; }; };
/** A thin cloth in two layers, given point by point: `u` across, `v` down. The first half of its triangles is the side that looks towards u × v. */
function sheet(nu: number, nv: number, at: (u: number, v: number) => V3, thick = 0.014) {
  const W = nu + 1, grid = Array.from({ length: W * (nv + 1) }, (_, i) => vec(at((i % W) / nu, Math.floor(i / W) / nv))), get = (i: number, j: number) => grid[clamp(j, 0, nv) * W + clamp(i, 0, nu)]!, pos: number[] = [], idx: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const s of [1, -1]) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = get(i, j), edge = i === 0 || j === 0 || i === nu || j === nv ? 0 : 1; a.subVectors(get(i + 1, j), get(i - 1, j)); b.subVectors(get(i, j + 1), get(i, j - 1)); a.cross(b).normalize().multiplyScalar(s * thick * 0.5 * edge); pos.push(p.x + a.x, p.y + a.y, p.z + a.z); }
  for (const [o, f] of [[0, false], [W * (nv + 1), true]] as const) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = o + j * W + i, q = p + 1, r = p + W, s = r + 1; idx.push(...(f ? [p, r, q, q, r, s] : [p, q, r, q, s, r])); }
  return solid(pos, idx);
}

// ---------- one item on one body ----------
/** What loose things feel. The values are eased, so nothing jumps. */
export interface Motion { t: number; dt: number; still: boolean; /** 0 standing … 1 at full speed */ run: number; /** 1 in a saddle */ sit: number; /** hanging things lag behind the body: forwards and to the side */ sx: number; sz: number; /** 1 while dancing or cheering */ joy: number }
interface Model { /** where it is attached; it grows from here */ at: V3; node: THREE.Object3D; /** highest point of a hat */ top?: number; move?(m: Motion): void }
type Bend = Readonly<Record<string, number>>;
interface Kit { f: Figure; a: string; b: string; /** a mesh whose geometry is made once for this body, or once for `all` */ mesh(name: string, make: () => Clay, look?: Look, all?: boolean): THREE.Mesh; /** a cloth that can be bent in some ways: `make` gets each bend as 0 … 1 */ cloth(bends: string[], make: (k: Bend) => Clay): (influences: Bend) => void; body: THREE.Group }
const COMMON = new Map<string, THREE.BufferGeometry>();
function kit(id: string, f: Figure, [a, b]: [string, string]): Kit {
  const keep = (name: string, all: boolean, make: () => THREE.BufferGeometry) => { const box = all ? COMMON : f.made, k = `${id}|${a}|${b}|${name}`; let g = box.get(k); if (!g) { box.set(k, (g = make())); g.userData.shared = true; } return g; }, body = new THREE.Group();
  return { f, a, b, body,
    mesh(name, make, look = 'matte', all = false) { const m = new THREE.Mesh(keep(name, all, () => make().bake(look)), mats[look]); m.castShadow = look !== 'light' && look !== 'air'; m.renderOrder = look === 'light' ? 1 : 0; return m; },
    cloth(bends, make) {
      const g = keep('cloth', false, () => { const g = make({}).bake('cloth'), d = bends.map((k) => make({ [k]: 1 }).bake('cloth')); g.morphTargetsRelative = true; for (const k of ['position', 'normal'] as const) g.morphAttributes[k] = d.map((x) => { const v = x.attributes[k]!.array as Float32Array, z = g.attributes[k]!.array; return new THREE.Float32BufferAttribute(v.map((q, i) => q - z[i]!), 3); }); return g; });
      const m = new THREE.Mesh(g, mats.cloth); m.castShadow = true; body.add(m); return (v) => bends.forEach((k, i) => { m.morphTargetInfluences![i] = v[k] ?? 0; });
    },
  };
}
/** Where a hat sits: as low as its band fits the head, above the eyes, and never so high that a pointed head sticks out of it. `r` is the band there, `up` how far the head reaches into the hat. */
function seat(f: Figure, band: number, room = 0.4) { let y = f.top; while (y > f.brow && f.half(y) < band * f.size) y -= 0.01; y = max(y, f.top - room * f.size, f.brow); return { y, r: clamp(f.half(y) / f.size + 0.03, band * 0.7, band), up: (f.top - y) / f.size }; }
/** Height of a band around the forehead. */
const forehead = (f: Figure) => max(f.brow, min(f.brow + 0.06 * f.size, f.top - 0.1 * f.size));
const hat = (f: Figure, y: number, top: number, tilt: number, ...m: THREE.Object3D[]): Model => { const g = new THREE.Group(); g.rotation.x = tilt; g.scale.set(f.size, f.size, f.size * f.deep); g.add(...m); return { at: [f.x, y, 0], node: g, top: y + top * f.size }; };
/** Things modelled right on the body. */
const fitted = (at: V3, ...m: THREE.Object3D[]): Pick<Model, 'at' | 'node'> => { const g = new THREE.Group(); g.position.set(-at[0], -at[1], -at[2]); g.add(...m); return { at, node: g }; };
/** The smooth cap over a head, by angle and elevation from the height of the eyes. */
function dome(f: Figure) { const y = f.eyes ? f.eyes.y : f.top - f.size * 0.45, r = min(f.half(y), f.size * 0.62) + 0.035 * f.size, d = f.on(0, y)[2] + 0.04 * f.size, h = f.top - y + 0.09 * f.size; return { y, h, r, at: (a: number, e: number, m = 0): V3 => [f.x + sin(a) * cos(e) * (r + m), y + sin(e) * (h + m), cos(a) * cos(e) * (d + m)] }; }
/** A band around the neck: in front below the mouth, higher at the sides. */
const collar = (f: Figure) => (t: number) => { const a = around(t); return [a, f.neck + (f.shoulder - f.neck) * 0.6 * smooth(abs(a), 0.35, 1.5)] as const; };
/** Cloth that hangs from `top`: wind lifts it backwards, two waves run through it. */
const blow = (p: V3, top: number, len: number, k: Bend, loose = 1): V3 => { const d = max(0, top - p[1]), v = d / len, e = (k.fly ?? 0) * loose * 1.2 * min(1, v * 1.8), w = 0.1 * len * v * loose; return [p[0] * (1 + 0.1 * (k.fly ?? 0) * v), p[1] + d * (1 - cos(e)), p[2] - d * sin(e) + ((k.a ?? 0) * sin(v * 6) + (k.b ?? 0) * cos(v * 6)) * w]; };
/** The two waves, faster in the wind. */
const waves = (m: Motion) => { const k = m.still ? 0 : 0.22 + 0.78 * m.run, q = m.t * (2.2 + 9 * m.run); return { fly: 0.92 * m.run, a: sin(q) * k, b: cos(q) * k }; };
/** Straps over the shoulders for what is carried on the back. A picture gets them only if its face is well above its chest. */
function harness(c: Clay, f: Figure, color: string) {
  const { neck: n, shoulder: h, bulk: z } = f, x = 0.5 * f.half(f.back); if (f.picture && n < f.back) return c;
  let y0 = n + 0.06 * z; while (y0 > f.back && f.half(y0) < x * 1.15) y0 -= 0.02; const at = (y: number, k: number): [number, number] => [Math.asin(clamp((x * k) / f.half(y), -0.95, 0.95)), y];
  for (const k of [-1, 1]) c.add(strap(f.picture ? { ...f, hang: f.on } : f, f.picture ? (t) => at(y0 + (f.back - 0.16 * z - y0) * t, k * (1 + 0.25 * sin(t * PI))) : along([[2.6 * k, h + 0.17], [1.75 * k, h + 0.15], [1.12 * k, h + 0.08], [0.84 * k, h - 0.1], [0.8 * k, h - 0.28], [1.1 * k, h - 0.42], [1.9 * k, h - 0.46]]), 0.045 * z, 0.018 * z, 0.018 * z, 20), color);
  return c;
}
/** Half as wide as the back between two heights. */
const broad = (f: Figure, y0: number, y1: number) => { let w = 0; for (let i = 0; i <= 6; i++) w = max(w, f.half(y0 + ((y1 - y0) * i) / 6)); return w; };
/** Glasses: frames in front of the eyes, arms along the head. If nobody can say where a picture has its eyes, they are held beside it on a little stick. */
function glasses({ f, a, b, mesh }: Kit, r: number, frame: (r: number) => THREE.BufferGeometry, lens: (r: number) => THREE.BufferGeometry, tint: number): Model {
  const e = f.eyes, g = e?.gap ?? 0.3 * f.size, z = e ? 0.055 * f.size : 0, node = new THREE.Group(), at: V3 = e ? [e.x, e.y, e.z] : [2 * f.x - f.grip![0], f.grip![1], f.grip![2]];
  node.add(mesh('frame', () => {
    const c = new Clay().add(rope([[-g / 2 + g * r * 0.85, g * 0.06, z], [0, g * 0.13, z + g * 0.03], [g / 2 - g * r * 0.85, g * 0.06, z]], g * 0.05, 6, 6), a); for (const k of [-1, 1]) c.add(frame(g * r), a, [(k * g) / 2, 0, z], [0, k * 0.08, 0]);
    if (e) { const w = f.half(e.y), from = Math.asin(clamp((g * (0.5 + r) - 0.02) / w, 0, 0.98)); if (from < 1.3) for (const k of [-1, 1]) c.add(strap(f, (t) => [k * (from + (1.5 - from) * t), e.y + g * 0.08], g * 0.04, g * 0.03, (t) => z * (1 - t) * 0.8 + 0.012, 8), a, [-e.x, -e.y, -e.z]); }
    else c.add(rope([[g * 0.5 + g * r, 0, 0], [g * 0.62 + g * r, -g * 0.5, 0], [g + g * r, -g * 1.25, 0]], g * 0.05, 8, 6), b); return c;
  }, 'shiny'), mesh('glass', () => { const c = new Clay(); for (const k of [-1, 1]) { const at = (x: number, y: number, m: number): V3 => [(k * g) / 2 + x * g, y * g, z + m]; c.add(lens(g * r), b, at(0, 0, 0.004), [0, k * 0.08, 0], 1, { shade: 0, alpha: tint }); for (const [x, w] of [[-0.12, 0.05], [-0.01, 0.025]] as const) c.add(new THREE.PlaneGeometry(w * g, 0.3 * g), '#ffffff', at(x, 0.05, 0.012), [0, 0, -0.6], 1, { shade: 0, alpha: 0.6 }); } return c; }, 'light'));
  if (!e) node.position.set(-g - g * r, g * 1.25, 0); return { at, node };
}
const chance = (i: number, c: number, k: number) => { const x = sin(i * 127.1 + c * 311.7 + k * 74.7) * 43758.5453; return x - Math.floor(x); };
/** Small things that float around somebody: many pieces, one draw call. `place` puts a piece where it is at a time; `u` is its age (0 … 1), `c` counts its lives. `r` and `h` are the room around the body. From far away every piece is a speck. */
function aura({ f, a, b, mesh }: Kit, n: number, life: number, [size, alpha]: [number, number], make: () => Clay, place: (o: THREE.Object3D, i: number, u: number, c: number, r: number, h: number) => void): Model {
  const g = mesh('piece', make, 'air', true).geometry, m = new THREE.InstancedMesh(g, mats.air, n), o = new THREE.Object3D(), r = f.picture ? max(0.8, f.half(f.back) + 0.2) : 0.82, h = f.picture ? f.top : f.top - f.foot, col = new THREE.Color(); m.renderOrder = 2; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(f.x, h / 2, 0), r + h / 2 + 0.3); g.userData.make = () => new Clay().add(new THREE.OctahedronGeometry(size), '#ffffff', O, O, 1, { shade: 0, alpha }).bake('air');
  const move = (t: number) => { for (let i = 0; i < n; i++) { const q = t / life + chance(i, 0, 9) + i / n, c = Math.floor(q); place(o, i, q - c, c, r, h); o.position.x += f.x; o.updateMatrix(); m.setMatrixAt(i, o.matrix); } m.instanceMatrix.needsUpdate = true; };
  for (let i = 0; i < n; i++) m.setColorAt(i, col.set(i % 3 ? a : b)); move(0); return { at: O, node: m, move: (x) => { if (!x.still) move(x.t); } };
}
/** Not in front of the face. */
const beside = (x: number) => 0.6 + x * (TAU - 1.2);

// ---------- models ----------
const MODELS: Record<string, (k: Kit) => Model> = {
  straw_hat({ f, a, b, mesh }) {
    const { y, r, up } = seat(f, 0.41, 0.36), h = max(0.27, up + 0.05), dark = mix(a, '#a8702c', 0.3), brim = (v: THREE.Vector3, q: number) => { const k = clamp((Math.hypot(v.x, v.z) - r) / 0.3, 0, 1); v.y += cos(2 * q) * 0.035 * k * k; };
    return hat(f, y, h, -0.1, mesh('hat', () => new Clay()
      .add(spin([[r - 0.03, -0.025], [r + 0.1, -0.04], [r + 0.22, -0.045], [r + 0.31, -0.03], [r + 0.325, -0.008], [r + 0.3, 0.01], [r + 0.23, 0.002], [r + 0.16, 0], [r + 0.09, 0.004], [r + 0.035, 0.014], [r, 0.05], [r - 0.012, h * 0.55], [r - 0.045, h * 0.8], [r - 0.12, h * 0.94], [r - 0.23, h * 0.99], [0, h]], 26, brim), (t) => (row(t, 26) % 2 ? a : dark))
      .add(spin([[r + 0.004, 0.035], [r + 0.022, 0.05], [r + 0.014, 0.12], [r - 0.012, 0.135]], 26), b)
      .add(puff(leafy(0.13, 0.06), 0.03, 10), b, [(r + 0.04) * sin(2), 0.12, (r + 0.04) * cos(2)], facing(2, 0.2, 1.1)).add(puff(leafy(0.13, 0.06), 0.03, 10), b, [(r + 0.04) * sin(1.75), 0.06, (r + 0.04) * cos(1.75)], facing(1.75, 0, 1.9)).add(ball(), deep(b, 0.15), [(r + 0.05) * sin(1.95), 0.08, (r + 0.05) * cos(1.95)], O, 0.035)));
  },
  party_cone({ f, a, b, mesh }) {
    const { y, r, up } = seat(f, 0.29, 0.44), h = max(0.6, up + 0.3), n = 24; const m = hat(f, y, h + 0.1, -0.1, mesh('hat', () => { const c = new Clay().add(spin(Array.from({ length: 10 }, (_, i) => [r * (1 - i / 9) ** 0.92 + 0.012, (i / 9) * h] as const), n), (t) => ((side(t, n) + row(t, n) + 24) % 8 < 3 ? b : a)).add(hoop(r + 0.01, 0.035, 24), pale(b, 0.5), [0, 0.012, 0], [PI / 2, 0, 0]).add(ball(), b, [0, h + 0.02, 0], O, 0.07); for (let i = 0; i < 7; i++) c.add(ball(0), pale(b, 0.35), [sin(i * 2.4) * 0.05, h + 0.02 + cos(i * 1.7) * 0.05, cos(i * 2.4) * 0.05], [i, i, 0], 0.045); return c; }));
    m.node.rotation.z = -0.13; return m;
  },
  flower_crown({ f, a, b, mesh }) {
    const y = forehead(f), s = f.size, at = (q: number, m = 0) => f.on(q, y + cos(q) * 0.02 * s, m * s), tones = [a, '#fff6ea', deep(a, 0.12), pale(a, 0.45)];
    return { ...fitted([f.x, y, 0], mesh('crown', () => {
      const c = new Clay().add(strap(f, (t) => [around(t), y + 0.02 * s * cos(around(t)) + sin(t * TAU * 5) * 0.014 * s], 0.026 * s, 0.026 * s, 0.012 * s, 28, true, 5), deep(b, 0.15));
      for (let i = 0; i < 8; i++) { const q = (i / 8) * TAU, big = i % 2 ? 0.1 : 0.135; c.add(puff(bloom(big * s), 0.034 * s, 20), (_, p) => mix('#ffffff', tones[i % 4]!, smooth(Math.hypot(p.x, p.y) / (big * s), 0.1, 0.55)), at(q, 0.05), facing(q, 0.32, i * 1.3)).add(ball(0), '#ffd35c', at(q, 0.078), facing(q, 0.32), big * 0.3 * s); for (const k of [-1, 1]) c.add(puff(leafy(0.095 * s, 0.04 * s), 0.012 * s, 8, 1), k > 0 ? b : pale(b, 0.22), at(q + TAU / 16 + k * 0.07, 0.035), facing(q + TAU / 16, 0.4, k * 0.9)); }
      return c;
    })), top: y + 0.12 * s };
  },
  wizard_hat({ f, a, b, mesh }) {
    const { y, r, up } = seat(f, 0.4, 0.42), h = up + 0.52, path: V3[] = [[0, 0.03, 0], [0, h * 0.35, 0], [-0.03, h * 0.7, -0.03], [0.05, h, -0.06], [0.23, h * 1.07, -0.08], [0.33, h * 0.93, -0.07]], line = new THREE.CatmullRomCurve3(path.map(vec)), wide = (t: number) => r * (1 - t) ** 0.8 * (1 - 0.12 * sin(t * PI)) + 0.014;
    return hat(f, y, h * 1.12, -0.12, mesh('hat', () => {
      const c = new Clay().add(spin([[r - 0.03, -0.02], [r + 0.15, -0.04], [r + 0.28, -0.03], [r + 0.3, -0.008], [r + 0.27, 0.012], [r + 0.14, 0.004], [r + 0.03, 0.022], [r - 0.01, 0.06]], 28, (v, q) => { const k = clamp((Math.hypot(v.x, v.z) - r) / 0.3, 0, 1); v.y += sin(3 * q + 0.6) * 0.035 * k * k; }), a).add(rope(path, wide, 13, 18), a, O, O, 1, { shade: 0.3 }).add(spin([[r + 0.002, 0.03], [r + 0.024, 0.05], [r + 0.012, 0.115], [r - 0.02, 0.13]], 26), b).add(hoop(0.052, 0.017, 12, 5, 4.4), pale(b, 0.5), [0, 0.085, r + 0.03], [0, 0, 1]);
      for (const [q, t, k] of [[0.5, 0.3, 1], [-0.6, 0.4, 0.75], [0.05, 0.55, 0.8], [1.9, 0.32, 1], [-1.8, 0.28, 0.8], [2.9, 0.42, 1.1], [-2.5, 0.55, 0.7], [1.1, 0.62, 0.6]] as const) { const p = line.getPoint(t), w = wide(t) + 0.004; c.add(puff(starry(0.05 * k, 0.45), 0.012, 10, 1), b, [p.x + sin(q) * w, p.y, p.z + cos(q) * w], facing(q, 0.45, t * 9)); }
      const e = line.getPoint(1); return c.add(rope([[e.x, e.y, e.z], [e.x + 0.015, e.y - 0.06, e.z]], 0.008, 2, 5), b).add(puff(starry(0.075), 0.024, 20), b, [e.x + 0.02, e.y - 0.11, e.z], [0, 0.3, 0.2]);
    }));
  },
  headphones({ f, a, b, mesh }) {
    const d = dome(f), y = d.y + 0.05 * f.size, x = f.half(y), s = f.size, arch = (m: number, w: number, h: number, q: number, n: number) => sweep(Array.from({ length: n + 1 }, (_, i) => { const e = (i / n - 0.5) * 2 * q, p = new THREE.Vector3(f.x + sin(e) * (x + (0.045 + m) * s), y + cos(e) * (f.top - y + (0.035 + m) * s), 0); return { p, n: new THREE.Vector3(sin(e), cos(e), 0), w: w * s, h: h * s }; }), { square: 2.6 });
    return { ...fitted([f.x, y, 0], mesh('phones', () => {
      const c = new Clay().add(arch(0.02, 0.05, 0.02, 1.42, 22), a, O, [0, 0, 0], [1, 1, f.deep]).add(arch(-0.008, 0.06, 0.022, 0.62, 10), b, O, O, [1, 1, f.deep]);
      for (const k of [-1, 1]) { const at = (m: number): V3 => [f.x + k * (x + m * s), y, 0], turn: V3 = [0, 0, -k * PI / 2], z: V3 = [s, s, s * (f.deep + 1) / 2]; c.add(spin([[0, -0.05], [0.15, -0.05], [0.18, -0.01], [0.17, 0.035], [0.13, 0.05]], 18), deep(b, 0.35), at(0), turn, z).add(spin([[0.15, 0.03], [0.165, 0.05], [0.155, 0.1], [0.115, 0.125], [0, 0.125]], 18), a, at(0), turn, z).add(hoop(0.105, 0.016, 18, 5), b, at(0.128), [0, PI / 2, 0], [s * (f.deep + 1) / 2, s, s]).add(ball(), pale(b, 0.3), at(0.125), O, [0.025 * s, 0.045 * s, 0.045 * s]); }
      return c;
    }, 'shiny')), top: f.top + 0.09 * s };
  },
  knight_helm({ f, a, b, mesh }) {
    const d = dome(f), s = f.size, gap = f.eyes ? f.eyes.gap : 0.3 * s, open = Math.asin(clamp((gap * 0.5 + 0.17 * s) / d.r, 0.4, 0.95)), front = (f.brow + 0.03 * s - d.y) / d.h, low = f.picture ? front - 0.05 : -0.14, rim = (q: number) => { const x = abs(q); return Math.asin(clamp(front + (low - front) * smooth(x, open - 0.12, open + 0.28) + 0.2 * smooth(x, open + 0.3, 1.75) - 0.42 * smooth(x, 1.8, 2.7), -0.7, 0.9)); }, dark = deep(a, 0.45);
    const t = d.y + d.h, plume = mesh('plume', () => { const c = new Clay(); for (const [k, l, w] of [[0, 1, 1], [-1, 0.78, 0.7], [1, 0.78, 0.7]] as const) c.add(rope([[0, -0.03, 0.02], [k * 0.05, 0.2 * l, 0.03], [k * 0.1, 0.33 * l, -0.16 * l], [k * 0.13, 0.27 * l, -0.42 * l], [k * 0.13, 0.03, -0.62 * l], [k * 0.12, -0.06, -0.6 * l]], (u) => w * (0.022 + 0.125 * sin(min(1, u * 1.1 + 0.05) * PI) ** 0.75 * (1 + 0.13 * sin(u * 44))), 26, 7, [1, 0, 0.0], 0.42), (i) => mix(b, k ? '#4a1c2c' : '#ffffff', k ? 0.12 : 0.3 * smooth(row(i, 7) / 26, 0.35, 1)), O, O, s, { shade: 0.34 }); return c; }); plume.position.set(f.x, t, 0.06 * s);
    return { ...fitted([f.x, d.y + d.h, 0], mesh('helm', () => {
      const c = new Clay().add(spin(Array.from({ length: 8 }, () => [1, 0] as const), 32, (v, q0, j) => { const q = q0 > PI ? q0 - TAU : q0, e = rim(q); v.set(...d.at(q, e + (PI / 2 - e) * (j / 7))); }), a, O, O, 1, { shade: 0.26 })
        .add(sweep(Array.from({ length: 36 }, (_, i) => { const q = around(i / 36), p = vec(d.at(q, rim(q), 0.004)); return { p, n: vec(d.at(q, rim(q), 0.1)).sub(p).normalize(), w: 0.032 * s, h: 0.024 * s }; }), { closed: true, sides: 6 }), pale(a, 0.35))
        .add(sweep(Array.from({ length: 13 }, (_, i) => { const e = 0.62 + (i / 12) * 2.1, p = vec(d.at(0, e, 0.008)); return { p, n: vec(d.at(0, e, 0.1)).sub(p).normalize(), w: 0.035 * s, h: 0.03 * s }; }), { sides: 6 }), dark);
      const w = open + 0.22; c.add(sheet(16, 5, (u, v) => d.at((0.5 - u) * 2 * w * -1, 0.98 - v * (0.52 - 0.1 * cos((u - 0.5) * PI)), (0.045 + 0.035 * sin(v * PI)) * s), 0.03 * s), (t) => { const q = Math.floor(t / 2) % 80, i = q % 16, j = Math.floor(q / 16); return j === 3 && i % 3 && i > 2 && i < 13 ? dark : pale(a, 0.2); });
      for (const k of [-1, 1]) c.add(ball(), b, d.at(k * w, 0.72, 0.05 * s), O, 0.055 * s); return c;
    }, 'shiny'), plume), top: d.y + d.h + 0.34 * s, move: (m) => { plume.rotation.set(m.sx * 0.35 - 0.16 * m.run, 0, m.sz * 0.5); } };
  },
  neon_visor({ f, a, b, mesh }) {
    const s = f.size, yb = forehead(f) + 0.055 * s, out = (q: number) => 0.21 * max(0, cos(q * 1.32)) ** 0.6 * s;
    return { ...fitted([f.x, yb, 0], mesh('band', () => { const c = new Clay().add(strap(f, (t) => [around(t), yb], 0.06 * s, 0.016 * s, 0.016 * s, 32, true), a); for (const k of [-1, 1]) c.add(spin([[0, 0], [0.075, 0], [0.085, 0.02], [0.07, 0.05], [0, 0.055]], 14), pale(a, 0.18), f.on(k * 1.28, yb, 0.02 * s), aim(vec(f.on(k * 1.28, yb, 1)).sub(vec(f.on(k * 1.28, yb))), new THREE.Vector3(0, 1, 0)), s); return c; }, 'shiny'),
      mesh('glow', () => { const c = new Clay().add(strap(f, (t) => [(t - 0.5) * 2.5, yb], 0.013 * s, 0.01 * s, 0.045 * s, 22), pale(b, 0.35), O, O, 1, { shade: 0 }).add(sheet(20, 4, (u, v) => { const q = (u - 0.5) * 2.3, p = f.on(q, yb - 0.035 * s, 0.035 * s + v * out(q)); return [p[0], yb - (0.035 + 0.03 * v * v) * s, p[2]]; }, 0.012), (t) => (Math.floor(t / 40) % 4 === 3 ? pale(b, 0.5) : b), O, O, 1, { shade: 0, alpha: (t) => [0.2, 0.28, 0.36, 0.9][Math.floor(t / 40) % 4]! }); for (const k of [-1, 1]) c.add(ball(), pale(b, 0.35), f.on(k * 1.28, yb, 0.075 * s), O, 0.03 * s, { shade: 0 }); return c; }, 'light')), top: yb + 0.06 * s };
  },
  mortarboard({ f, a, b, mesh }) {
    const { y, r, up } = seat(f, 0.41, 0.36), h = max(0.2, up + 0.03), tassel = mesh('tassel', () => new Clay().add(rope([[0, 0.012, 0], [0.012, 0, 0.012], [0.016, -0.1, 0.016], [0.016, -0.16, 0.016]], 0.012, 6, 5), b).add(spin([[0.035, -0.32], [0.045, -0.3], [0.035, -0.2], [0.02, -0.17], [0.026, -0.15], [0.012, -0.13]], 10), (t) => (side(t, 10) % 2 ? b : deep(b, 0.12)), [0.016, 0, 0.016]), 'matte', true); tassel.position.set(0.3, h + 0.05, 0.3);
    return { ...hat(f, y, h + 0.1, -0.13, mesh('cap', () => new Clay().add(spin([[r - 0.03, -0.03], [r + 0.012, -0.012], [r + 0.012, 0.04], [r - 0.005, h * 0.7], [r - 0.08, h + 0.01]], 24), (t) => (row(t, 24) === 1 ? b : a)).add(brick(0.82, 0.045, 0.82, 0.02), a, [0, h + 0.025, 0], [0, PI / 4, 0], 1, { shade: 0.35 }).add(spin([[0.05, 0], [0.045, 0.022], [0, 0.034]], 12), b, [0, h + 0.045, 0]).add(rope([[0, h + 0.062, 0], [0.14, h + 0.06, 0.16], [0.3, h + 0.058, 0.3]], 0.011, 5, 5), b)), tassel), move: (m) => { tassel.rotation.set(m.sx * 0.9 + 0.12, 0, m.sz * 0.9); } };
  },
  laurel({ f, a, b, mesh }) {
    const s = f.size, y = forehead(f), lift = (q: number) => y + (0.03 + 0.05 * cos(q)) * s, up = new THREE.Vector3(0, 1, 0);
    return { ...fitted([f.x, y, 0], mesh('wreath', () => {
      const c = new Clay();
      for (const k of [-1, 1]) {
        c.add(strap(f, (t) => [k * (3.05 - t * 2.75), lift(3.05 - t * 2.75)], (t) => (0.02 - 0.012 * t) * s, 0.016 * s, 0.02 * s, 18), deep(a, 0.12));
        for (let i = 0; i < 11; i++) { const q = 2.95 - i * 0.255, p = vec(f.on(k * q, lift(q), 0.03 * s)), n = vec(f.on(k * q, lift(q), 0.3 * s)).sub(p).normalize(), ahead = vec(f.on(k * (q - 0.2), lift(q - 0.2), 0.03 * s)).sub(p).normalize(), l = (0.1 + 0.02 * sin(i * 2)) * s; for (const [e, tone] of [[1, a], [-1, i % 2 ? b : pale(b, 0.15)]] as const) { const dir = ahead.clone().addScaledVector(up, e * 0.62).addScaledVector(n, 0.42).normalize(), at = p.clone().addScaledVector(dir, l * 0.8); c.add(puff(leafy(l, 0.042 * s), 0.016 * s, 10, 1), tone, [at.x, at.y, at.z], aim(dir, n)); } if (i % 3 === 1) c.add(ball(0), pale(a, 0.45), f.on(k * (q - 0.1), lift(q), 0.05 * s), O, 0.026 * s); }
      }
      return c;
    }, 'shiny')), top: y + 0.12 * s };
  },
  round_glasses: (k) => glasses(k, 0.39, (r) => hoop(r, r * 0.13, 26), (r) => new THREE.CircleGeometry(r, 22), 0.26),
  star_glasses: (k) => glasses(k, 0.56, (r) => sweep(Array.from({ length: 40 }, (_, i) => { const q = (i / 40) * TAU, d = starry(r * 0.92, 0.6)(q); return { p: new THREE.Vector3(sin(q) * d, cos(q) * d, 0), n: new THREE.Vector3(0, 0, 1), w: r * 0.1, h: r * 0.12 }; }), { closed: true, sides: 6 }), (r) => puff(starry(r * 0.9, 0.6), 0.004, 30, 1), 0.36),
  moustache({ f, a, b, mesh }) {
    const e = f.eyes, g = e?.gap ?? 0.3 * f.size, y = -g * 0.27, m = mesh('hair', () => {
      const c = new Clay(), z = (x: number) => (e ? f.on(Math.asin(clamp((x * g) / f.half(e.y + y), -0.95, 0.95)), e.y + y, 0.02 * f.size)[2] - e.z : 0);
      for (const k of [-1, 1]) c.add(rope(([[0.02, 0.01], [0.18, -0.04], [0.4, -0.09], [0.6, 0], [0.64, 0.15], [0.55, 0.19]] as const).map(([x, h]) => [k * x * g, h * g, z(x)]), (t) => g * (0.075 + 0.06 * sin(min(1, t * 1.5) * PI)) * (1 - t ** 3 * 0.75), 14, 7, [0, 0, 1], 0.7), (t) => (side(t, 7) % 3 === 0 ? b : a)); if (!e) c.add(rope([[0.5 * g, -0.05 * g, 0], [0.7 * g, -0.7 * g, 0], [1.1 * g, -1.3 * g, 0]], g * 0.05, 8, 6), b); return c;
    });
    m.position.y = e ? y : g * 1.3; if (!e) m.position.x = -g * 1.1; const node = new THREE.Group(); node.add(m); return { at: e ? [e.x, e.y, e.z] : [2 * f.x - f.grip![0], f.grip![1], f.grip![2]], node };
  },
  red_scarf({ f, a, b, cloth, body }) {
    const s = f.picture ? f.size * 0.9 : 1, len = min(0.62 * s, f.neck - f.foot - 0.12), bend = cloth(['fly', 'a', 'b'], (k) => {
      const tail = (q: number, y0: number, l: number, m: number, loose: number) => sweep(Array.from({ length: 13 }, (_, i) => { const t = i / 12, y = y0 - l * t, w = (d: number) => vec(blow(f.hang(q, y, m + d), y0, len, k, loose)), p = w(0); return { p, n: w(0.1).sub(p).normalize(), w: (0.075 + 0.03 * smooth(t, 0, 0.35)) * s, h: 0.02 * s }; }), { square: 3 }), ink = (t: number) => { const i = row(t, 8); return i === 8 || i === 9 || i >= 11 ? b : a; };
      const wrap = (y0: number, tip: number, turn: number, w: number, m: number) => strap(f, (t) => { const [q, y] = collar(f)(t); return [q, y + (y0 + tip * sin(q + turn)) * s]; }, w * s, 0.04 * s, m * s, 32, true);
      return new Clay().add(wrap(-0.085, 0.02, 0.6, 0.082, 0.022), deep(a, 0.06), O, O, 1, { shade: 0.3 }).add(wrap(-0.01, 0.035, 2.6, 0.07, 0.034), (t) => (side(t, 8) === 3 ? b : a)).add(tail(0.44, f.neck - 0.07 * s, len * 0.74, 0.075 * s, 0.22), ink).add(tail(0.66, f.neck - 0.04 * s, len * 0.52, 0.06 * s, 0.22), ink).add(ball(), pale(a, 0.08), f.hang(0.52, f.neck - 0.05 * s, 0.07 * s), facing(0.52), [0.1 * s, 0.1 * s, 0.055 * s]).add(tail(2.72, f.shoulder, len, 0.1 * s, 1), ink);
    });
    return { ...fitted([f.x, f.neck, 0], body), move: (m) => bend(waves(m)) };
  },
  bow_tie({ f, a, b, mesh }) {
    const s = f.size, y = f.neck + 0.045 * s, at = f.on(0, y, 0.075 * s), lobe = (q: number) => { const h = 0.105 + 0.055 * sin(q); return 1 / ((abs(cos(q)) / h) ** 4 + (abs(sin(q)) / 0.145) ** 4) ** 0.25; };
    return fitted([f.x, f.neck, 0], mesh('bow', () => { const c = new Clay().add(strap(f, (t) => { const [q, h] = collar(f)(t); return [q, h + 0.045 * s]; }, 0.032 * s, 0.014 * s, 0.016 * s, 30, true), b); for (const k of [-1, 1]) { c.add(puff(lobe, 0.06, 26), a, [at[0] + k * 0.155 * s, y, at[2]], [0, k * 0.2, 0], [k * s, s, s]); for (const [x, h] of [[0.1, 0.055], [0.19, -0.005], [0.11, -0.06], [0.24, 0.085], [0.24, -0.09]] as const) c.add(ball(0), b, [at[0] + k * x * s, y + h * s, at[2] + (0.058 - x * 0.1) * s], O, [0.021 * s, 0.021 * s, 0.013 * s]); } return c.add(ball(), deep(a, 0.18), [at[0], y, at[2] + 0.015 * s], O, [0.052 * s, 0.07 * s, 0.055 * s]); }));
  },
  bell_collar({ f, a, b, mesh }) {
    const s = f.size, at = f.on(0, f.neck - 0.035 * s, 0.06 * s), bell = mesh('bell', () => new Clay().add(hoop(0.026, 0.009, 10, 5), b, [0, -0.005, 0], [0, PI / 2, 0]).add(spin([[0, -0.19], [0.05, -0.18], [0.082, -0.14], [0.088, -0.1], [0.07, -0.05], [0.035, -0.028], [0, -0.024]], 16), b).add(hoop(0.09, 0.008, 18, 5), pale(b, 0.35), [0, -0.108, 0], [PI / 2, 0, 0]).add(brick(0.1, 0.014, 0.03, 0.005), deep(b, 0.65), [0, -0.152, 0.07]).add(ball(0), deep(b, 0.65), [0, -0.135, 0.078], O, 0.016), 'shiny', true); bell.position.set(...at); bell.scale.setScalar(s);
    return { ...fitted([f.x, f.neck, 0], mesh('band', () => { const c = new Clay().add(strap(f, collar(f), 0.046 * s, 0.02 * s, 0.02 * s, 30, true), a); for (let i = 1; i < 12; i++) { const [q, y] = collar(f)(i / 12 + 0.5); if (i !== 12) c.add(ball(0), b, f.on(q, y, 0.042 * s), facing(q), [0.022 * s, 0.022 * s, 0.012 * s]); } return c; }), bell), move: (m) => { bell.rotation.set(m.sx * 1.1, 0, m.sz * 1.2 + (m.still ? 0 : sin(m.t * 13) * 0.22 * m.run)); } };
  },
  medal({ f, a, b, mesh }) {
    const s = f.size, { neck: n, shoulder: h } = f, end = n - 0.13 * s, at = f.hang(0, end, 0.035 * s), disc = mesh('medal', () => new Clay().add(hoop(0.03, 0.01, 10, 5), deep(a, 0.1), [0, -0.01, 0]).add(spin([[0, -0.018], [0.112, -0.018], [0.125, 0], [0.112, 0.018], [0.095, 0.02], [0.09, 0.01], [0, 0.01]], 24), a, [0, -0.14, 0], [PI / 2, 0, 0]).add(puff(starry(0.066, 0.5), 0.018, 20), pale(a, 0.45), [0, -0.14, 0.012]), 'shiny', true); disc.position.set(...at); disc.scale.setScalar(s);
    return { ...fitted([f.x, n, 0], mesh('ribbon', () => { const c = new Clay(); for (const k of [-1, 1]) c.add(strap(f, along([[3.2 * k, h + 0.05], [2.2 * k, h + 0.04], [1.5 * k, h + 0.02], [0.95 * k, (h + n) / 2], [0.45 * k, n - 0.04 * s], [0.03 * k, end]]), 0.045 * s, 0.013 * s, (t) => (0.016 + 0.012 * smooth(t, 0.8, 1) * (k + 1)) * s, 24), (t) => (side(t, 8) === 1 ? '#fffaf0' : b)); return c; }), disc), move: (m) => { disc.rotation.set(max(-0.05, m.sx * 0.8), 0, m.sz); } };
  },
  cape({ f, a, b, cloth, body }) {
    const s = f.picture ? f.size * 0.9 : 1, top = f.shoulder + 0.03, hem = f.foot + 0.17, len = top - hem, from = f.picture ? 1.42 : 1.78, bend = cloth(['fly', 'sit', 'a', 'b'], (k) => {
      const at = (u: number, v: number): V3 => {
        const q = from + (TAU - 2 * from) * u, y0 = top + 0.1 * s * sin(u * PI) * (1 - v), y = y0 - (y0 - hem) * v, [x, , z] = f.hang(q, y, (0.05 + 0.2 * v ** 1.2 + 0.055 * smooth(v, 0.1, 1) * cos(u * PI * 8)) * s), sit = k.sit ?? 0, d = max(0, top - 0.26 - y); const p = blow([x, y, z], top, len, k);
        return [p[0], p[1] + sit * (d * 0.86 - 0.3 * max(0, d - 0.35) ** 2), p[2] - sit * d * 0.9];
      };
      const c = new Clay().add(sheet(24, 8, at, 0.02 * s), (t) => { const inside = t < 384, j = Math.floor((t % 384) / 48); return j === 7 ? b : inside ? deep(a, 0.28) : a; }, O, O, 1, { shade: 0.3 }).add(strap(f, (t) => { const [q, y] = collar(f)(t); return [q, y + 0.05 * s]; }, 0.05 * s, 0.026 * s, 0.028 * s, 30, true), pale(a, 0.16)), z = f.on(0, f.neck + 0.045 * s, 0.065 * s);
      return c.add(spin([[0, 0], [0.07, 0], [0.075, 0.015], [0.055, 0.032], [0, 0.036]], 16), b, z, [PI / 2, 0, 0], s).add(puff(starry(0.04, 0.5), 0.014, 10, 1), pale(b, 0.55), [z[0], z[1], z[2] + 0.034 * s], O, s);
    });
    return { ...fitted([f.x, f.shoulder, 0], body), move: (m) => bend({ ...waves(m), fly: m.run * (0.8 + 0.2 * m.sit), sit: m.sit * (1 - m.run * 0.75) }) };
  },
  backpack({ f, a, b, mesh }) {
    const z = f.bulk, y = f.back, d = f.on(PI, y)[2] - (f.picture ? 0.13 : 0.09) * z, wide = f.picture ? broad(f, y, y + 0.4 * z) * 2 + 0.3 * z : 1.04;
    return fitted([f.x, y, f.on(PI, y)[2]], mesh('pack', () => {
      const c = harness(new Clay(), f, deep(a, 0.32)).add(brick(0.56 * z, 0.54 * z, 0.27 * z, 0.09 * z), a, [f.x, y, d]).add(brick(0.58 * z, 0.27 * z, 0.3 * z, 0.09 * z), deep(a, 0.16), [f.x, y + 0.17 * z, d - 0.012 * z]).add(brick(0.34 * z, 0.23 * z, 0.13 * z, 0.05 * z), b, [f.x, y - 0.12 * z, d - 0.15 * z]);
      for (const k of [-1, 1]) c.add(brick(0.045 * z, 0.26 * z, 0.03 * z, 0.01), b, [f.x + k * 0.17 * z, y + 0.09 * z, d - 0.16 * z]).add(ball(0), '#ffd76a', [f.x + k * 0.17 * z, y - 0.005 * z, d - 0.172 * z], O, 0.026 * z).add(brick(0.12 * z, 0.26 * z, 0.18 * z, 0.05 * z), deep(a, 0.1), [f.x + k * 0.31 * z, y - 0.1 * z, d]);
      c.add(spin([[0, -wide / 2], [0.07, -wide / 2], [0.105, -wide / 2 + 0.025], [0.105, wide / 2 - 0.025], [0.07, wide / 2], [0, wide / 2]].map(([r, h]) => [r! * z, h!] as const), 14), (t) => (row(t, 14) === 2 ? b : pale(b, 0.35)), [f.x, y + 0.4 * z, d], [0, 0, PI / 2]); for (const k of [-1, 1]) c.add(hoop(0.108 * z, 0.016 * z, 16, 5), deep(a, 0.32), [f.x + k * 0.17 * z, y + 0.4 * z, d], [0, PI / 2, 0]).add(hoop(0.05, 0.012, 12, 4), a, [f.x + (k * wide) / 2, y + 0.4 * z, d], [0, PI / 2, 0], z); return c;
    }));
  },
  butterfly_wings({ f, a, b, mesh }) {
    const z = f.bulk, y = f.back + 0.14 * z, x = f.picture ? max(0.05, broad(f, y - 0.1 * z, y + 0.2 * z) - 0.32 * z) : 0.05, g = new THREE.Group(), node = new THREE.Group(); g.position.z = f.on(PI, y)[2] + 0.02 * z; g.scale.setScalar(z); node.add(g);
    // One wing: a large upper and a smaller lower half that meet in a notch, seen from its root.
    const lobe = (q: number, at: number, wide: number, long: number) => long * max(0, cos(clamp((q - at) / wide, -1, 1) * PI / 2)) ** 0.62, edge = (q: number) => max(0.05, lobe(q, 0.86, 0.86, 1.02), lobe(q, 2.12, 0.62, 0.7)), rim = deep(a, 0.45);
    const w = [1, -1].map((k) => { const m = mesh('wing', () => {
      const c = new Clay().add(puff(edge, 0.03, 52, 4), (_, p) => { const q = (Math.atan2(p.x, p.y) + TAU) % TAU, d = Math.hypot(p.x, p.y) / edge(q); return d > 0.93 ? rim : mix(b, a, smooth(d, 0.25, 0.8)); });
      for (const [q, d, r] of [[0.62, 0.76, 0.07], [0.95, 0.78, 0.085], [1.24, 0.72, 0.055], [2.05, 0.5, 0.06], [2.35, 0.48, 0.04]] as const) for (const e of [1, -1]) c.add(ball(), pale(b, 0.62), [sin(q) * d, cos(q) * d, e * 0.016], [0, 0, -q], [r * 0.8, r * 1.15, 0.014]); return c;
    }, 'shiny', true); m.scale.x = k; m.position.x = (k * x) / z; g.add(m); return m; });
    return { at: [f.x, y, 0], node, move: (m) => { const q = m.still ? 0.35 : 0.35 + sin(m.t * (2.4 + 12 * max(m.run, m.joy * 0.6))) * (0.2 + 0.25 * max(m.run, m.joy)); w[0]!.rotation.y = q; w[1]!.rotation.y = -q; } };
  },
  jet_pack({ f, a, b, mesh }) {
    const z = f.bulk, y = f.back - 0.08 * z, x = f.picture ? broad(f, y - 0.1 * z, y + 0.3 * z) - 0.02 * z : 0.46, d = f.on(PI, y)[2] - 0.02 * z, flame = mesh('flame', () => { const c = new Clay(); for (const k of [-1, 1]) c.add(spin([[0, -0.52], [0.045, -0.36], [0.085, -0.16], [0.075, -0.03], [0.05, 0]], 12), b, [k * x, 0, 0], O, [z, z, z], { shade: 0, alpha: (_, p) => 0.15 + 0.6 * smooth(p.y, -0.5, -0.1) }).add(spin([[0, -0.3], [0.035, -0.18], [0.045, -0.05], [0.03, 0]], 10), '#fff6c8', [k * x, 0, 0], O, [z, z, z], { shade: 0, alpha: 0.95 }); return c; }, 'light'); flame.position.set(f.x, y - 0.38 * z, d); flame.visible = false;
    return { ...fitted([f.x, y, f.on(PI, y)[2]], mesh('pack', () => {
      const c = harness(new Clay(), f, deep(a, 0.62)).add(brick(max(0.3, x * 2 - 0.1) * 1, 0.3 * z, 0.14 * z, 0.05 * z), deep(a, 0.4), [f.x, y - 0.02 * z, d]).add(spin([[0, 0], [0.06, 0], [0.07, 0.02], [0.05, 0.035], [0, 0.038]], 14), b, [f.x, y, d - 0.07 * z], [-PI / 2, 0, 0], z);
      for (const k of [-1, 1]) c.add(spin([[0.06, -0.38], [0.1, -0.4], [0.085, -0.3], [0.13, -0.28], [0.15, -0.22], [0.15, 0.3], [0.142, 0.36], [0.125, 0.42], [0.08, 0.52], [0.03, 0.585], [0, 0.6]].map(([r, h]) => [r!, h!] as const), 18), (t) => (row(t, 18) < 2 ? deep(a, 0.55) : row(t, 18) > 5 ? b : a), [f.x + k * x, y, d], O, z).add(hoop(0.151, 0.014, 18, 5), b, [f.x + k * x, y - 0.14 * z, d], [PI / 2, 0, 0], z).add(puff((q) => 1 / ((abs(cos(q)) / 0.17) ** 3 + (abs(sin(q)) / 0.12) ** 3) ** (1 / 3), 0.022, 16), b, [f.x + k * (x + 0.2 * z), y - 0.2 * z, d], [0, 0, k * 0.35], z); return c;
    }, 'shiny'), flame), move: (m) => { const p = max(m.run * 1.4, m.joy * 0.8); flame.visible = p > 0.06; flame.scale.y = min(1.15, p) * (0.85 + 0.15 * sin(m.t * 47)) + 0.001; } };
  },
  balloon({ a, b, mesh }) {
    const node = new THREE.Group(), line = mesh('line', () => new Clay().add(rope([[0, 0, 0], [0.05, 0.3, 0], [-0.03, 0.7, 0], [0, 1, 0]], 0.008, 10, 5), '#fffaf0'), 'matte', true), top = mesh('balloon', () => new Clay().add(spin([[0.045, 0.0], [0.05, 0.012], [0.02, 0.035], [0.06, 0.06], [0.16, 0.14], [0.235, 0.26], [0.262, 0.38], [0.245, 0.5], [0.19, 0.59], [0.1, 0.645], [0, 0.66]], 22), a, O, O, 1, { shade: 0.26 }).add(ball(), pale(b, 0.2), [-0.115, 0.485, 0.17], [-0.5, -0.6, 0.5], [0.04, 0.068, 0.012]).add(ball(), pale(b, 0.2), [-0.165, 0.375, 0.17], [-0.2, -0.75, 0.2], [0.018, 0.024, 0.01]), 'shiny', true), d = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); line.castShadow = false; node.add(line, top);
    return { at: O, node, move: (m) => { d.set(0.2 + 0.05 * sin(m.t * 1.1) + m.sz * 0.7, 0.98 - 0.22 * m.run, -0.06 - 0.5 * m.run + 0.04 * cos(m.t * 0.9) + m.sx * 0.5); const l = d.length(); top.position.copy(d); line.scale.y = l; line.quaternion.setFromUnitVectors(up, d.multiplyScalar(1 / l)); top.quaternion.copy(line.quaternion); } };
  },
  lantern({ a, b, mesh }) {
    const node = new THREE.Group(), dark = deep(a, 0.25), hang = new THREE.Group(); node.add(hang); hang.add(mesh('frame', () => {
      const q: V3 = [0, PI / 4, 0], c = new Clay().add(hoop(0.075, 0.012, 12, 5, PI), dark, [0, -0.085, 0]).add(spin([[0.02, -0.105], [0.175, -0.175], [0.185, -0.16], [0.075, -0.085], [0.05, -0.06], [0, -0.05]], 4), a, O, q).add(brick(0.25, 0.04, 0.25, 0.012), a, [0, -0.455, 0]).add(brick(0.19, 0.03, 0.19, 0.01), dark, [0, -0.485, 0]);
      for (const x of [-0.095, 0.095]) for (const z of [-0.095, 0.095]) c.add(brick(0.026, 0.27, 0.026, 0.006), a, [x, -0.31, z]); return c;
    }, 'matte', true), mesh('glow', () => new Clay().add(brick(0.165, 0.255, 0.165, 0.02), pale(b, 0.25), [0, -0.31, 0], O, 1, { shade: 0, alpha: 0.92 }).add(ball(), '#ffffff', [0, -0.33, 0], O, [0.05, 0.075, 0.05], { shade: 0 }).add(ball(2), b, [0, -0.31, 0], O, 0.27, { shade: 0, alpha: 0.13 }).add(ball(2), b, [0, -0.31, 0], O, 0.2, { shade: 0, alpha: 0.13 }), 'light', true));
    return { at: O, node, move: (m) => { hang.rotation.set(m.sx * 0.9 + 0.35 * m.run, 0.3, m.sz * 1.1 + 0.04 * sin(m.t * 1.7)); } };
  },
  star_wand({ a, b, mesh }) {
    const node = new THREE.Group(), glow = mesh('glow', () => new Clay().add(puff(starry(0.27, 0.62), 0.05, 20), a, [0, 0, 0], O, 1, { shade: 0, alpha: 0.2 }), 'light', true); glow.position.y = 0.55; node.rotation.set(0.12, 0, -0.24); node.add(mesh('wand', () => {
      const c = new Clay().add(rope([[0, -0.24, 0], [0, 0.1, 0], [0, 0.45, 0]], 0.022, 16, 8), (t) => ((row(t, 8) + side(t, 8) / 4) % 4 < 1.6 ? '#fffaf0' : b)).add(ball(), a, [0, -0.25, 0], O, 0.035).add(puff(starry(0.175, 0.54), 0.055, 30, 3), (_, p) => mix(a, '#ffffff', 0.42 * smooth(Math.hypot(p.x, p.y), 0.1, 0)), [0, 0.55, 0]);
      for (const k of [-1, 1]) c.add(puff(leafy(0.085, 0.036), 0.016, 10), b, [k * 0.062, 0.39, 0.02], [0, 0, -k * 1.15]).add(rope([[0, 0.385, 0.02], [k * 0.045, 0.31, 0.03], [k * 0.03, 0.23, 0.025]], 0.013, 5, 5, [0, 0, 1], 0.5), pale(b, 0.2)); return c.add(ball(0), deep(b, 0.12), [0, 0.39, 0.03], O, 0.025);
    }, 'shiny', true), glow);
    return { at: O, node, move: (m) => { node.rotation.z = -0.24 + m.sz * 0.5; glow.scale.setScalar(1 + 0.12 * sin(m.t * 3)); glow.rotation.z = 0.2 * sin(m.t * 1.3); } };
  },
  // Over the shoulder with the canopy behind the head, so it hides nobody's face. It is closed in the saddle and at a run.
  umbrella({ a, b, mesh }) {
    const node = new THREE.Group(), n = 24, long = 1.36, rest = aim(new THREE.Vector3(-0.15, 0.66, -0.74), new THREE.Vector3(0, 0, 1)), sway = new THREE.Euler(), scallop = (v: THREE.Vector3, q: number) => { const k = clamp(Math.hypot(v.x, v.z) / 0.58, 0, 1) ** 3, e = (1 - cos(q * 8)) / 2; v.y += 0.05 * e * k; v.x *= 1 - 0.07 * e * k; v.z *= 1 - 0.07 * e * k; }, tone = (x: string, y: string) => (t: number) => (Math.floor(side(t, n) / 3) % 2 ? y : x);
    const canopy = mesh('canopy', () => new Clay().add(spin([[0.58, -0.28], [0.56, -0.215], [0.485, -0.145], [0.355, -0.072], [0.185, -0.02], [0, 0]], n, scallop), tone(a, b), O, O, 1, { shade: 0.2 }).add(spin([[0, -0.025], [0.185, -0.045], [0.355, -0.097], [0.485, -0.17], [0.555, -0.235], [0.58, -0.28]], n, scallop), tone(deep(a, 0.12), deep(b, 0.08))).add(spin([[0.03, -0.02], [0.022, 0.02], [0.01, 0.08], [0, 0.09]], 8), deep(a, 0.3)), 'matte', true); canopy.position.y = long;
    node.add(mesh('pole', () => new Clay().add(rope([[0, -0.02, 0], [0, long / 2, 0], [0, long, 0]], 0.017, 3, 7), '#f3dcb4').add(rope([[0, 0.08, 0], [0, -0.12, 0], [0, -0.2, 0.015], [0, -0.235, 0.06], [0, -0.2, 0.105], [0, -0.16, 0.11]], 0.026, 12, 7, [1, 0, 0]), deep(a, 0.25)), 'matte', true), canopy);
    return { at: O, node, move: (m) => { const shut = max(m.sit, smooth(m.run, 0.55, 0.85)); if (!m.still) canopy.rotation.y += m.dt * (0.3 + 5 * m.joy); canopy.scale.set(1 - 0.82 * shut, 1 + 1.3 * shut, 1 - 0.82 * shut); node.quaternion.setFromEuler(sway.set(m.sx * 0.25, 0, m.sz * 0.4 + 0.015 * sin(m.t * 1.4))).multiply(rest); } };
  },
  sparkles: (k) => aura(k, 14, 2.4, [0.7, 1], () => { const c = new Clay(), s = starry(1, 0.2, 4); for (const q of [0, PI / 2]) c.add(puff(s, 0.13, 16, 1), '#ffffff', O, [0, q, 0], 1, { shade: 0 }); return c; }, (o, i, u, c, r, h) => { const q = beside(chance(i, c, 1)), d = r * (0.86 + 0.3 * chance(i, c, 2)); o.position.set(sin(q) * d, 0.2 + (h + 0.05) * chance(i, c, 3) + 0.12 * u, cos(q) * d); o.rotation.set(0, u * 1.6 + i, 0); o.scale.setScalar(max(0.001, sin(u * PI) * (0.075 + 0.075 * chance(i, c, 4)))); }),
  petals: (k) => aura(k, 14, 5, [0.75, 1], () => new Clay().add(puff((q) => leafy(1, 0.72)(q) * (1 - 0.22 * Math.exp(-((min(q, TAU - q) / 0.22) ** 2))), 0.09, 12, 2), '#ffffff', O, O, 1, { shade: 0.16 }), (o, i, u, c, r, h) => { const q = beside(chance(i, c, 1)) + u * 1.4, d = r * (0.84 + 0.3 * chance(i, c, 2)); o.position.set(sin(q) * d + 0.07 * sin(u * 11 + i), (h + 0.3) * (1 - u) + 0.03, cos(q) * d); o.rotation.set(u * 8 + i, u * 5 + i * 2, sin(u * 9 + i) * 0.8); o.scale.setScalar(max(0.001, 0.1 * (0.8 + 0.45 * chance(i, 0, 5)) * smooth(u, 0, 0.08) * (1 - smooth(u, 0.93, 1)))); }),
  bubbles: (k) => aura(k, 10, 4.4, [1, 0.35], () => { const c = new Clay().add(spin([[0, -1], [0.5, -0.866], [0.866, -0.5], [1, 0], [0.866, 0.5], [0.5, 0.866], [0, 1]], 14), '#ffffff', O, O, 1, { shade: 0, alpha: 0.26 }); for (let i = 0; i < 3; i++) c.add(ball(0), '#ffffff', [sin(i * 2.1 + 0.3) * 0.62, 0.6, cos(i * 2.1 + 0.3) * 0.62], facing(i * 2.1 + 0.3, 0.7), [0.24, 0.13, 0.05], { shade: 0, alpha: 0.95 }); return c.add(hoop(0.96, 0.035, 16, 4), '#ffffff', O, [PI / 2, 0, 0], 1, { shade: 0, alpha: 0.3 }); }, (o, i, u, c, r, h) => { const q = beside(chance(i, c, 1)) + 0.25 * sin(u * 6 + i), d = r * (0.9 + 0.25 * chance(i, c, 2)); o.position.set(sin(q) * d, 0.12 + (h + 0.2) * u, cos(q) * d); o.rotation.set(0, i, 0); o.scale.setScalar(max(0.001, (0.065 + 0.075 * chance(i, c, 3)) * smooth(u, 0, 0.16) * (1 + 0.4 * smooth(u, 0.95, 1)) * (u > 0.985 ? 0 : 1))); }),
  fireflies: (k) => aura(k, 10, 7, [1.6, 0.5], () => new Clay().add(ball(0), '#ffffff', O, O, 1, { shade: 0 }).add(ball(), '#ffffff', O, O, 2.1, { shade: 0, alpha: 0.24 }).add(ball(), '#ffffff', O, O, 3.4, { shade: 0, alpha: 0.12 }), (o, i, u, _, r, h) => { const w = u * TAU, x = chance(i, 0, 1), q = beside(x) + 0.4 * sin(w + i), d = r * (0.95 + 0.18 * sin(w * 2 + i)); o.position.set(sin(q) * d, 0.25 + (h - 0.1) * chance(i, 0, 3) + 0.22 * sin(w * 2 + i * 2), cos(q) * d); o.scale.setScalar(0.045 * (0.5 + 0.5 * (0.5 + 0.5 * sin(w * 3 + i * 1.7)))); }),
};

// ---------- everything somebody wears ----------
interface Worn { id: string; pop: THREE.Group; model: Model; /** 0 … 1 while it appears or goes */ grow: number }
interface Spring { q: number; v: number }
/** How far a loose thing on a spring is behind the point it hangs from. */
const lag = (s: Spring, x: number, dt: number) => { s.v += ((x - s.q) * 90 - s.v * 7) * dt; s.q += s.v * dt; return clamp(s.q - x, -0.8, 0.8); };
/** Follows the list of items from outside. Something new grows out of the place where it is worn, something put away shrinks into it. */
export class Outfit {
  private on = new Map<Slot, Worn>(); private off: Worn[] = []; private ids: readonly string[] = []; /** how many of them the catalogue did not know yet: designs of agents may arrive later */ private strange = 0; private fresh = true; private m: Motion = { t: 0, dt: 0, still: false, run: 0, sit: 0, sx: 0, sz: 0, joy: 0 }; private front: Spring = { q: 0, v: 0 }; private aside: Spring = { q: 0, v: 0 }; private x = NaN; private z = 0; private f?: Figure;
  /** The body is measured when the first item is put on. */
  constructor(private figure: () => Figure, private hips: THREE.Object3D, private root: THREE.Object3D) {}
  has(slot: Slot) { return this.on.has(slot); }
  /** Height of the highest hat, measured like the figure. */
  get top() { return this.on.get('head')?.model.top ?? -Infinity; }
  /** Answers whether something is new. */
  set(ids: readonly string[]) {
    if (ids.length === this.ids.length && ids.every((x, i) => x === this.ids[i]) && (!this.strange || this.ids.filter((x) => !itemDef(x)).length === this.strange)) return false; this.ids = [...ids]; this.strange = ids.filter((x) => !itemDef(x)).length; const next = new Map<Slot, string>();
    for (const id of ids) { const d = itemDef(id); if (d?.slot && MODELS[d.base ?? id]) next.set(d.slot, id); }
    for (const [slot, w] of this.on) if (next.get(slot) !== w.id) { this.on.delete(slot); this.off.push(w); }
    for (const [slot, id] of next) { if (this.on.has(slot)) continue; const d = itemDef(id)!, model = MODELS[d.base ?? id]!(kit(d.base ?? id, (this.f ??= this.figure()), d.colors)), pop = new THREE.Group(); pop.position.set(...model.at); pop.add(model.node); if (slot === 'hand' && this.f.picture) model.node.scale.setScalar(clamp(this.f.bulk, 0.8, 1.3)); (slot === 'aura' ? this.root : this.hips).add(pop); this.on.set(slot, { id, pop, model, grow: this.fresh ? 1 : 0 }); }
    this.fresh = false; return true;
  }
  update(dt: number, p: Pose, t: number, still: boolean, grip = this.f?.grip) {
    if (!this.on.size && !this.off.length) return; const m = this.m, H = this.hips, w = this.root.matrixWorld.elements, k = min(1, dt * 6), first = Number.isNaN(this.x), v = first || !dt ? 0 : Math.hypot(w[12]! - this.x, w[14]! - this.z) / dt, fx = H.rotation.x + H.position.y * 1.4, fz = H.rotation.z + H.rotation.y * 0.5; this.x = w[12]!; this.z = w[14]!;
    if (first) { this.front.q = fx; this.aside.q = fz; } m.t = still ? 0 : t; m.dt = dt; m.still = still; m.run += ((still ? 0 : max(p.moving ? 0.5 : 0, min(1, v / 12))) - m.run) * k; m.sit += ((p.seated ? 1 : 0) - m.sit) * (still ? 1 : k); m.joy += ((!still && (p.emote === 'dance' || p.emote === 'cheer' || p.mood === 'win') ? 1 : 0) - m.joy) * k; m.sx = still ? 0 : lag(this.front, fx, dt); m.sz = still ? 0 : lag(this.aside, fz, dt);
    for (const [slot, o] of this.on) { o.grow = still ? 1 : min(1, o.grow + dt * 3); this.size(o); if (slot === 'hand' && grip) o.pop.position.set(...grip); o.model.move?.(m); }
    this.off = this.off.filter((o) => { o.grow = still ? 0 : o.grow - dt * 5; if (o.grow > 0) { this.size(o); return true; } this.drop(o); return false; });
  }
  private size(o: Worn) { const x = o.grow - 1; o.pop.scale.setScalar(max(0.001, 1 + 2.7 * x ** 3 + 1.7 * x ** 2)); }
  private drop(o: Worn) { o.pop.removeFromParent(); o.pop.traverse((x) => { if (x instanceof THREE.InstancedMesh) x.dispose(); }); }
  dispose() { for (const o of [...this.on.values(), ...this.off]) this.drop(o); this.on.clear(); this.off = []; }
}
