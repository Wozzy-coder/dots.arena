import * as THREE from 'three';

type P2 = readonly [number, number];
const poly = (n: number, r: number, a0 = 0, k = 1): P2[] => Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2, q = i % 2 ? r * k : r; return [Math.cos(a) * q, Math.sin(a) * q]; });
const half = (r: number, from: number, to: number, n = 9): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = from + (i / n) * (to - from); return [Math.cos(a) * r, Math.sin(a) * r]; });
/** Signs without letters. Every one fits into a square from -1 to 1. */
export const SIGNS: Record<string, readonly (readonly P2[])[]> = {
  sun: [poly(14, 0.5), ...Array.from({ length: 8 }, (_, i): P2[] => { const a = (i / 8) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return [[c * 0.6 - s * 0.17, s * 0.6 + c * 0.17], [c * 0.6 + s * 0.17, s * 0.6 - c * 0.17], [c, s]]; })],
  moon: [[...half(0.95, 0.75, Math.PI * 2 - 0.75, 12), ...half(0.72, Math.PI * 2 - 1.02, 1.02, 9).map(([x, y]): P2 => [x + 0.32, y])]],
  star: [poly(10, 0.98, Math.PI / 2, 0.45)], gem: [[[0, 0.95], [-0.62, 0.1], [0, -0.95], [0.62, 0.1]]], ring: [poly(12, 0.85)],
  peak: [[[-0.98, -0.65], [-0.05, -0.65], [-0.45, 0.45]], [[-0.3, -0.65], [0.98, -0.65], [0.3, 0.8]]], leaf: [[[0, 0.98], [-0.46, 0.4], [-0.5, -0.1], [-0.08, -0.6], [-0.08, -0.98], [0.08, -0.98], [0.08, -0.6], [0.5, -0.1], [0.46, 0.4]]],
  drop: [[[0, 0.98], ...half(0.62, Math.PI * 0.86, Math.PI * 2.14, 10).map(([x, y]): P2 => [x, y - 0.3])]], wave: [-0.5, 0, 0.5].map((y): P2[] => [[-0.95, y - 0.12], [-0.45, y + 0.1], [0, y - 0.12], [0.45, y + 0.1], [0.95, y - 0.12], [0.95, y + 0.08], [0.45, y + 0.3], [0, y + 0.08], [-0.45, y + 0.3], [-0.95, y + 0.08]]),
  key: [poly(10, 0.42).map(([x, y]): P2 => [x, y + 0.52]), [[-0.11, 0.2], [-0.11, -0.95], [0.11, -0.95], [0.11, 0.2]], [[0.1, -0.88], [0.5, -0.88], [0.5, -0.66], [0.1, -0.66]], [[0.1, -0.48], [0.4, -0.48], [0.4, -0.28], [0.1, -0.28]]],
  tree: [[[-0.1, -0.95], [0.1, -0.95], [0.1, -0.5], [-0.1, -0.5]], [[-0.7, -0.5], [0.7, -0.5], [0, 0.3]], [[-0.52, -0.02], [0.52, -0.02], [0, 0.95]]], needle: [poly(8, 0.98, Math.PI / 2, 0.24), poly(8, 0.52, Math.PI / 4, 0.42)],
};
const fill = (pts: readonly P2[]) => { const v = pts.map(([x, y]) => new THREE.Vector2(x, y)); if (THREE.ShapeUtils.isClockWise(v)) v.reverse(); return THREE.ShapeUtils.triangulateShape(v, []).flat().map((i): P2 => [v[i]!.x, v[i]!.y]); };

interface Banner {
  x: number; y: number; z: number; /** the way its front looks */ a: number; w: number; h: number; color: string; trim: string; sign?: string; signColor?: string;
  /** Which edge is held: a flag flies from its mast, a banner hangs from its bar. */
  hold: 'side' | 'top'; tail?: 'swallow' | 'point'; amp?: number; phase?: number;
}
/** Everything that moves in the wind: one mesh, moved by its vertex shader. Each corner knows its direction, how far it goes and when. */
export class Cloth {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private sway: number[] = []; readonly time = { value: 0 };
  add(b: Banner) {
    const c = Math.cos(b.a), s = Math.sin(b.a), amp = b.amp ?? (b.hold === 'side' ? 0.34 : 0.12), ph = b.phase ?? b.x * 1.7 + b.z * 0.9, base = new THREE.Color(b.color), trim = new THREE.Color(b.trim), sign = new THREE.Color(b.signColor ?? b.trim);
    // u runs along the wind or the bar, v down; both in metres from the held corner.
    const put = (u: number, v: number, lift: number, col: THREE.Color, side: number) => {
      const k = b.hold === 'side' ? u / b.w : v / b.h, far = Math.pow(Math.max(0, k), 1.3) * amp, sag = b.hold === 'side' ? -0.16 * b.h * k * k : 0;
      this.pos.push(b.x + c * u + s * lift, b.y - v + sag, b.z - s * u + c * lift); this.nor.push(s * side, 0.12, c * side); this.col.push(col.r, col.g, col.b); this.sway.push(s * far, b.hold === 'side' ? far * 0.25 : 0, c * far, ph - (b.hold === 'side' ? u * 1.9 : v * 0.8 + u * 0.5));
    };
    const nu = b.hold === 'side' ? 6 : 2, nv = b.hold === 'side' ? 2 : 4, x0 = b.hold === 'side' ? 0 : -b.w / 2, notch = (i: number, j: number) => { const u = i / nu, v = j / nv; if (!b.tail) return [x0 + u * b.w, v * b.h] as const; return b.hold === 'side' ? [x0 + u * b.w * (b.tail === 'swallow' && j === 1 && i === nu ? 0.72 : 1), b.tail === 'point' ? b.h / 2 + (v - 0.5) * b.h * (1 - u * 0.92) : v * b.h] as const : [x0 + u * b.w, v * b.h * (j === nv ? (b.tail === 'swallow' ? (i === 1 ? 0.84 : 1) : i === 1 ? 1 : 0.84) : 0.84)] as const; };
    for (const side of [1, -1]) {
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = [notch(i, j), notch(i + 1, j), notch(i + 1, j + 1), notch(i, j + 1)] as const, edge = b.hold === 'side' ? j === 0 && b.sign === undefined : false; for (const n of side > 0 ? [0, 3, 1, 1, 3, 2] : [0, 1, 3, 1, 2, 3]) put(q[n]![0], q[n]![1], side * 0.012, edge ? trim : base, side); }
      if (b.hold === 'top') for (const x of [x0, x0 + b.w - 0.1 * b.w]) for (let j = 0; j < nv; j++) { const v0 = (j / nv) * b.h * 0.84, v1 = ((j + 1) / nv) * b.h * 0.84, r = [[x, v0], [x + 0.1 * b.w, v0], [x + 0.1 * b.w, v1], [x, v1]] as const; for (const n of side > 0 ? [0, 3, 1, 1, 3, 2] : [0, 1, 3, 1, 2, 3]) put(r[n]![0], r[n]![1], side * 0.04, trim, side); }
      if (b.sign) { const r = Math.min(b.w, b.h) * (b.hold === 'side' ? 0.36 : 0.34), mu = b.hold === 'side' ? b.w * 0.4 : 0, mv = b.hold === 'top' ? b.h * 0.42 : b.h / 2; for (const part of SIGNS[b.sign]!) { const t = fill(part), o = side > 0 ? t : [...t].reverse(); for (const [x, y] of o) put(mu + x * r, mv - y * r, side * 0.042, sign, side); } }
    }
    return this;
  }
  /** A solid thing that hangs from `hinge` and swings a little: a lantern, an inn sign. `g` stands where it belongs on the island already. */
  swing(g: THREE.BufferGeometry, color: string, hinge: THREE.Vector3, a: number, amp = 0.09) {
    const geo = g.index ? g.toNonIndexed() : g, p = geo.attributes.position!, n = geo.attributes.normal!, c = new THREE.Color(color), ph = hinge.x * 1.7 + hinge.z * 0.9;
    for (let i = 0; i < p.count; i++) { const k = Math.max(0, hinge.y - p.getY(i)) * amp; this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.col.push(c.r, c.g, c.b); this.sway.push(Math.sin(a) * k, 0, Math.cos(a) * k, ph); } return this;
  }
  mesh() {
    const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['sway', this.sway, 4]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.userData.thin = null; // With fewer corners it would neither wave nor show its sign.
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { time } = this;
    m.onBeforeCompile = (s) => { s.uniforms.wind = time; s.vertexShader = `attribute vec4 sway; uniform float wind;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float gust = wind * 2.4 + sway.w; transformed += sway.xyz * sin(gust); vColor.rgb *= 1. - .22 * min(1., length(sway.xyz) * 4.) * cos(gust);')}`; };
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; return mesh;
  }
}
