import * as THREE from 'three';
import { Batch, paintMesh } from '../../kit';
import type { Shape } from '../../solid';
import { Graded } from '../grade';
import { Cloth } from './cloth';

/** Colours of the kingdom, chosen for a low, warm sun: it adds the honey, so stone and plaster are kept cooler than they look. */
export const K = {
  stone: '#cbbda5', stoneDark: '#a39480', stoneLight: '#dfd3bc', stoneMid: '#d6c9b0', slab: '#b9ab94', rock: '#a79c93', moss: '#7c9a48',
  plaster: '#f2e4c8', plasterWarm: '#ecd0a2', plasterRose: '#e9c3a6', beam: '#5e3d2a', wood: '#a06f45', woodDark: '#7a5132', woodLight: '#c69560', straw: '#e3b652', rope: '#d9bf8c',
  brick: '#b8452f', green: '#6d8a3c', slate: '#4d6c8c', royal: '#2e62bd', royalDark: '#234a93', gold: '#f2b338', cream: '#fdf0d2', iron: '#3a3438', ink: '#33261c',
  pane: '#ffd27c', paneDeep: '#ffb24d', leaf: '#4f7f36', leafLight: '#86a83f', pine: '#3d6b45', water: '#5f9fc0', earth: '#b98f62',
};
/** A little lighter or darker, so that rows of tiles, stones and planks do not look poured. */
export const tone = (c: string, k: number) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
/** Flat faces instead of round shading: for rocks and for prisms made from few-sided cylinders. */
export const facet = (g: THREE.BufferGeometry) => { const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); return f; };
/** A board on a wall: a box without the side nobody sees. */
export const plank = (w: number, h: number, d: number) => { const g = new THREE.BoxGeometry(w, h, d); g.setIndex([...g.index!.array].slice(0, 30)); return g; };
/** A stone that stands on another one: a box without its underside. */
export const lump = (w: number, h: number, d: number) => { const g = new THREE.BoxGeometry(w, h, d), i = [...g.index!.array]; g.setIndex([...i.slice(0, 18), ...i.slice(24)]); return g; };
/** A round body without the lids nobody sees; `top` keeps the upper one. */
export const tube = (rt: number, rb: number, h: number, n = 12, top = false) => { const g = new THREE.CylinderGeometry(rt, rb, h, n, 1, !top); if (top) g.setIndex([...g.index!.array].slice(0, n * 9)); return g; };
/** Few faces, shaded as if they were round. */
const soften = (g: THREE.BufferGeometry) => { g.setAttribute('normal', g.attributes.position!.clone()); return g; };
/** Small things that are many: petals, studs and knobs; leaves; blades of grass; stones. */
const BEAD = soften(new THREE.OctahedronGeometry(1, 0)), LEAFY = soften(new THREE.IcosahedronGeometry(1, 0)), PEBBLE = new THREE.IcosahedronGeometry(1, 0);
export const bead = () => BEAD, leafy = () => LEAFY, pebble = () => PEBBLE, blade = (r: number, h: number) => new THREE.ConeGeometry(r, h, 3, 1, true);
type Pts = readonly (readonly [number, number])[];
const outline = (pts: Pts) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
/** An outline drawn from points and given a thickness; it starts at z = 0. */
export const slab = (pts: Pts, depth: number, hole?: THREE.Path) => { const s = outline(pts); if (hole) s.holes.push(hole); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }); };
/** The same on a wall, without its back. */
export const relief = (pts: Pts, depth: number) => { const g = slab(pts, depth), k = g.groups[0]!.count / 2; for (const n of ['position', 'normal', 'uv']) { const a = g.attributes[n]!; g.setAttribute(n, new THREE.Float32BufferAttribute([...a.array].slice(k * a.itemSize), a.itemSize)); } g.clearGroups(); return g; };
/** The outline alone, looking towards +z. */
export const sheet = (pts: Pts) => new THREE.ShapeGeometry(outline(pts));
/** Outline of a bent strip: points along its middle, each with half its width there. */
export const strip = (p: readonly (readonly [number, number, number])[]): [number, number][] => { const side = (k: number) => p.map(([x, y, w], i): [number, number] => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [x + (k * (b[1] - a[1]) * w) / L, y - (k * (b[0] - a[0]) * w) / L]; }); return [...side(1), ...side(-1).reverse()]; };
/** Outline of a door or window with a round top, standing on y = 0. */
export const arch = (w: number, h: number, n = 6): [number, number][] => { const r = w / 2; return [[-r, 0], [r, 0], ...Array.from({ length: n + 1 }, (_, i): [number, number] => [Math.cos((i / n) * Math.PI) * r, h - r + Math.sin((i / n) * Math.PI) * r])]; };

/** Layers on the ground are too thin for the depth buffer of a far camera. So none of them writes depth: they are drawn by `order`, after all solid things and before everything else one can see through, and what lies lowest comes first. */
export function painted(b: Batch, order: number) {
  const m = paintMesh(b), s = m.material as THREE.MeshStandardMaterial, p = m.geometry.attributes.position!, low = Array.from({ length: p.count / 3 }, (_, i) => i * 3).sort((i, j) => p.getY(i) - p.getY(j));
  m.geometry.setIndex(low.flatMap((i) => [i, i + 1, i + 2])); s.transparent = true; s.depthWrite = false; s.polygonOffsetUnits = -4; m.renderOrder = order; return m;
}
/** Patches on the ground that fade out towards their edge. Unlit ones are shade under walls and trees and warm light below lanterns: they work without real shadows, too. Lit ones are worn paths and meadows, which take the shadows of the evening. */
class Soft {
  private pos: number[] = []; private col: number[] = [];
  constructor(private lit = false) {}
  private tri(p: readonly (readonly [number, number, number])[], y: number, c: THREE.Color) { for (const [x, z, a] of p) { this.pos.push(x, y, z); this.col.push(c.r, c.g, c.b, a); } }
  spot(x: number, z: number, r: number, o: { color?: string; alpha?: number; y?: number; n?: number; sx?: number; core?: number } = {}) {
    const c = new THREE.Color(o.color ?? '#2c2a45'), n = o.n ?? (r < 2.3 ? 8 : r < 3.5 ? 10 : 14), al = o.alpha ?? 0.34, y = o.y ?? 0.07, k = o.core ?? 0.45, q = (i: number, f: number, a: number) => [x + Math.cos((i / n) * Math.PI * 2) * r * f * (o.sx ?? 1), z + Math.sin((i / n) * Math.PI * 2) * r * f, a] as const;
    for (let i = 0; i < n; i++) if (r < 2.3 && !o.core) this.tri([[x, z, al * 1.15], q(i + 1, 1, 0), q(i, 1, 0)], y, c); else this.tri([[x, z, al], q(i + 1, k, al * 0.72), q(i, k, al * 0.72), q(i, k, al * 0.72), q(i + 1, k, al * 0.72), q(i, 1, 0), q(i + 1, k, al * 0.72), q(i + 1, 1, 0), q(i, 1, 0)], y, c); return this;
  }
  /** Where many feet have gone: a worn strip through the grass. */
  trail(p: readonly { x: number; z: number }[], w: number, o: { color?: string; alpha?: number; y?: number } = {}) {
    const c = new THREE.Color(o.color ?? '#d9bd86'), al = o.alpha ?? 0.6, y = o.y ?? 0.018, row = p.map((q, i) => { const a = p[Math.max(0, i - 1)]!, b = p[Math.min(p.length - 1, i + 1)]!, L = Math.hypot(b.x - a.x, b.z - a.z) || 1, u = -(b.z - a.z) / L, v = (b.x - a.x) / L, e = al * Math.min(1, Math.min(i, p.length - 1 - i) / 1.5), at = (k: number, f: number) => [q.x + u * w * k, q.z + v * w * k, e * f] as const; return [at(-0.5, 0), at(-0.24, 1), at(0.24, 1), at(0.5, 0)] as const; });
    for (let i = 1; i < row.length; i++) for (let j = 0; j < 3; j++) { const [a, b, d, e] = [row[i - 1]![j]!, row[i - 1]![j + 1]!, row[i]![j]!, row[i]![j + 1]!]; this.tri(j === 0 ? [a, b, e, a, e, d] : [a, b, d, b, e, d], y, c); } return this;
  }
  /** Along the foot of a rectangular building; `a` = its heading. */
  skirt(x: number, z: number, w: number, d: number, a = 0, grow = 1.3, alpha = 0.36, y = 0.065) {
    const c = new THREE.Color('#2c2a45'), co = Math.cos(a), si = Math.sin(a), p = (u: number, v: number, al: number) => [x + co * u + si * v, z - si * u + co * v, al] as const, n = 2, ring: [number, number, number, number][] = [];
    for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let i = 0; i <= n; i++) { const t = (a0 + i / n) * (Math.PI / 2); ring.push([sx * w / 2, sz * d / 2, Math.cos(t) * grow, Math.sin(t) * grow]); }
    ring.forEach(([u, v, du, dv], i) => { const [u2, v2, du2, dv2] = ring[(i + 1) % ring.length]!; this.tri([p(u, v, alpha), p(u2 + du2, v2 + dv2, 0), p(u + du, v + dv, 0), p(u, v, alpha), p(u2, v2, alpha), p(u2 + du2, v2 + dv2, 0)], y, c); }); return this;
  }
  mesh() {
    const g = new THREE.BufferGeometry(), look = { vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: this.lit ? -2 : -4, polygonOffsetUnits: -4 }; g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    if (this.lit) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); const m = new THREE.Mesh(g, this.lit ? new THREE.MeshStandardMaterial({ ...look, side: THREE.FrontSide, roughness: 1 }) : new THREE.MeshBasicMaterial(look)); m.receiveShadow = this.lit; m.matrixAutoUpdate = false; m.renderOrder = this.lit ? -4 : -1; return m;
  }
}

type V3 = [number, number, number];
export interface Put { rx?: number; ry?: number; rz?: number; s?: number | V3; shade?: number; /** a small piece of something big, see Graded */ whole?: boolean; /** which mesh it goes into, see Works */ to?: 'solid' | 'deco' | 'glow' | 'flat' }
type Bend = (p: THREE.Vector3) => void;
/** What a Batch keeps of a shape: its corners, without index and uv. Much quicker than cloning it. */
const corners = (g: THREE.BufferGeometry) => { const f = new THREE.BufferGeometry(), idx = g.index?.array; for (const k of ['position', 'normal']) { const a = g.attributes[k]!.array, n = idx?.length ?? a.length / 3, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = (idx ? idx[i]! : i) * 3; out[i * 3] = a[j]!; out[i * 3 + 1] = a[j + 1]!; out[i * 3 + 2] = a[j + 2]!; } f.setAttribute(k, new THREE.BufferAttribute(out, 3)); } return f; };
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();
/** One building: `x`, `y`, `z` count from its own middle on the ground, `+z` is its front. `bend` makes it crooked. */
export class Site {
  constructor(readonly w: Works, private world: THREE.Matrix4, private local = new THREE.Matrix4(), private bend?: Bend) {}
  add(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) {
    const k = o.s ?? 1, geo = corners(g), m = M.compose(P.set(x, y, z), Q.setFromEuler(E.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), typeof k === 'number' ? S.set(k, k, k) : S.set(...k)).premultiply(this.local);
    if (this.bend) { geo.applyMatrix4(m); const p = geo.attributes.position!; for (let i = 0; i < p.count; i++) { this.bend(P.fromBufferAttribute(p, i)); p.setXYZ(i, P.x, P.y, P.z); } m.copy(this.world); } else m.premultiply(this.world);
    const to = o.to ?? 'solid', b = this.w[to], look = { shade: o.shade ?? (to === 'glow' || to === 'flat' ? 0 : 0.12) }; geo.applyMatrix4(m); if (o.whole && b instanceof Graded) b.whole(geo, color, 0, 0, 0, look); else b.add(geo, color, 0, 0, 0, look); return this;
  }
  /** A part with its own axes, e.g. one wall: there `+z` points out of the wall. */
  sub(x: number, y: number, z: number, ry = 0) { return new Site(this.w, this.world, this.local.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z)), this.bend); }
  /** The same point on the island. */
  out(x: number, y: number, z: number) { const p = new THREE.Vector3(x, y, z).applyMatrix4(this.local); this.bend?.(p); return p.applyMatrix4(this.world); }
  /** Which way `+z` looks on the island. */
  get heading() { const v = new THREE.Vector3(0, 0, 1).transformDirection(this.local).transformDirection(this.world); return Math.atan2(v.x, v.z); }
}
export interface Vent { x: number; y: number; z: number; s: number }
/** Everything that stands still ends up in a few meshes, sorted by light and by importance. */
export class Works {
  /** small pieces, see Graded */ readonly fine = new Batch(); readonly solid: Batch = new Graded(this.fine, 2.2); /** left out on weak devices */ readonly deco = new Batch(); /** warm windows and lanterns, not lit by the sun */ readonly glow = new Batch(); /** painted on the ground */ readonly flat = new Batch(); readonly soft = new Soft(); /** the shade of things in `deco` */ readonly hint = new Soft(); /** worn earth and meadows */ readonly worn = new Soft(true); readonly cloth = new Cloth();
  readonly shapes: Shape[] = []; readonly smoke: Vent[] = []; readonly fires: Vent[] = [];
  site(x: number, z: number, a = 0, y = 0, bend?: Bend) { return new Site(this, new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z), new THREE.Matrix4(), bend); }
  post(x: number, z: number, r: number, y1: number, y0 = 0) { this.shapes.push({ k: 'post', x, z, r, y0, y1 }); }
  block(x0: number, x1: number, z0: number, z1: number, y1: number, y0 = 0) { this.shapes.push({ k: 'box', x0, x1, y0, y1, z0, z1 }); }
}
