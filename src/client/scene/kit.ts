import * as THREE from 'three';
import { createRng, type Rng } from '../../shared/rng';
import { trackPoint, type Board, type IslandDef, type Obstacle, type Track, type Vec } from '../../shared/world/terrain';
import { Batch, ribbon } from './batch';
import type { Air, Coast } from './view';

/** Building blocks every island is made of. Shapes go into a Batch, so that hundreds of props cost one draw call. */
export { Batch, ribbon };
export const C = { cream: '#fff1d8', creamDark: '#f3dcb4', coral: '#ff7f6b', coralDark: '#e2614f', mint: '#8adfbd', mintDark: '#4fb893', turq: '#35c4c0', ink: '#2b2d4f', gold: '#ffc857', sand: '#f8e4b8', grass: '#a5d88a', grassDark: '#86c776', wood: '#c08a5a', white: '#fffdf7', pink: '#ffb3c1' };
export const ball = (d = 2) => new THREE.IcosahedronGeometry(1, d), cyl = (rt: number, rb: number, h: number, n = 20) => new THREE.CylinderGeometry(rt, rb, h, n), box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d), cone = (r: number, h: number, n = 16) => new THREE.ConeGeometry(r, h, n), circle = (r: number, n = 48) => new THREE.CircleGeometry(r, n);
export const COAST: Coast = { r: 61, waves: [[3, 1.2, 1], [5, 0.9, 0], [9, 0.4, 2]] };
export const shore = (c: Coast, a: number) => c.waves.reduce((s, [n, h, p]) => s + Math.sin(a * n + p) * h, c.r);

/** The land: a gentle disc that falls into the sea. `paint` may recolour a point, e.g. for fields or squares. */
export function land(o: { coast?: Coast; seed: string; a: string; b: string; sand: string; wet: string; beach?: number; paint?: (x: number, z: number, c: THREE.Color) => void }) {
  const coast = o.coast ?? COAST, rings = 26, segs = 128, pos: number[] = [], col: number[] = [], idx: number[] = [], rng = createRng(o.seed), c = new THREE.Color(), g1 = new THREE.Color(o.a), g2 = new THREE.Color(o.b), sand = new THREE.Color(o.sand), wet = new THREE.Color(o.wet), beach = o.beach ?? 11.5;
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) {
    const a = (j / segs) * Math.PI * 2, R = shore(coast, a) + 3, r = Math.pow(i / rings, 0.8) * R, over = Math.max(0, r - (R - 6.2));
    pos.push(Math.cos(a) * r, -Math.pow(over, 1.6) * 0.13, Math.sin(a) * r);
    const edge = R - r, n = Math.sin(r * 0.21 + a * 4) * Math.cos(a * 7 - r * 0.13) * 0.5 + 0.5;
    if (edge > beach + Math.sin(a * 11) * 1.4) { c.copy(g1).lerp(g2, n * 0.75 + rng.next() * 0.12); o.paint?.(Math.cos(a) * r, Math.sin(a) * r, c); } else c.copy(sand).lerp(wet, Math.max(0, Math.min(1, (4.4 - edge) / 2)));
    col.push(c.r, c.g, c.b);
  }
  const w = segs + 1; for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); g.userData.thin = null; // Its colours are painted corner by corner, so it keeps them all.
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); m.receiveShadow = true; return m;
}
const vec = (c: string) => { const x = new THREE.Color(c); return `vec3(${x.r.toFixed(3)},${x.g.toFixed(3)},${x.b.toFixed(3)})`; };
export function sea(a: NonNullable<Air['sea']>, coast: Coast = COAST) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 p; void main(){ vec4 w = modelMatrix*vec4(position,1.); p=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 p; uniform float t;
      float shore(float a){ return ${[coast.r.toFixed(2), ...coast.waves.map(([n, h, q]) => `sin(a*${n.toFixed(1)}+${q.toFixed(2)})*${h.toFixed(2)}`)].join('+')}; }
      float n(vec2 q){ return sin(q.x*.35+t*.6)*cos(q.y*.31-t*.45)+.5*sin(q.x*.9-q.y*.7+t*1.1); }
      void main(){ float a=atan(p.z,p.x), d=length(p.xz)-shore(a); float w=n(p.xz);
        vec3 c=mix(${vec(a.near)},${vec(a.deep)},smoothstep(0.,26.,d)); c=mix(c,${vec(a.far)},smoothstep(70.,230.,d));
        c+=.018*w; float f=smoothstep(.62,.95,sin(d*1.15-t*.9+w*.55))*smoothstep(9.,.5,d); c=mix(c,${vec(a.foam)},f*.75);
        float s=smoothstep(1.36,1.49,n(p.xz*1.3+3.)+.12*sin(p.x*.11+p.z*.07)); c+=s*.2*smoothstep(4.,16.,d)*smoothstep(120.,40.,d);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(420, 64), mat); m.rotation.x = -Math.PI / 2; m.position.y = -0.62; return { mesh: m, update: (t: number) => { mat.uniforms.t!.value = t; } };
}
export function skyDome(a: Air['sky']) {
  const [x, y, z] = a.sun; return new THREE.Mesh(new THREE.SphereGeometry(400, 16, 8), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 p; void main(){ p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 p; ${a.stars ? 'float h2(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }' : ''} void main(){ vec3 d=normalize(p); float h=d.y; vec3 c=mix(${vec(a.low)},${vec(a.top)},smoothstep(-.02,.42,h)); float s=max(0.,dot(d,normalize(vec3(${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})))); c+=${vec(a.glow)}*pow(s,24.);
      ${a.stars ? 'vec2 g=vec2(atan(d.z,d.x)*42.,h*70.); vec2 i=floor(g); float r=h2(i); vec2 f=fract(g)-.5; c+=smoothstep(.985,1.,r)*smoothstep(.22,.0,length(f))*smoothstep(.12,.5,h)*.8;' : ''}
      gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n }` }));
}

/** A road between two points that bends by `k`, as in IslandDef.paths. */
export const curve = (a: Vec, b: Vec, bend: number, n = 26) => { const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, dx = b.x - a.x, dz = b.z - a.z; return new THREE.QuadraticBezierCurve(new THREE.Vector2(a.x, a.z), new THREE.Vector2(mx - dz * bend, mz + dx * bend), new THREE.Vector2(b.x, b.z)).getPoints(n).map((p) => ({ x: p.x, z: p.y })); };
export const disc = (flat: Batch, r: number, y: number, color: string, x = 0, z = 0) => flat.add(circle(r, r < 1 ? 16 : r < 4 ? 28 : 64), color, x, y, z, { rx: -Math.PI / 2, shade: 0 });
export function roads(flat: Batch, def: IslandDef, edge: string, fill: string, width = 3.2) {
  for (const [a, b, k] of def.paths) { const p = curve(a, b, k); flat.add(ribbon(p, width + 0.7, 0.02), edge, 0, 0, 0, { shade: 0 }).add(ribbon(p, width, 0.035), fill, 0, 0, 0, { shade: 0 }); for (const e of [p[0]!, p.at(-1)!]) { disc(flat, width / 2 + 0.35, 0.02, edge, e.x, e.z); disc(flat, width / 2, 0.036, fill, e.x, e.z); } }
}
/** Things painted on the ground: lifted towards the camera a little, so that they never flicker. */
export function paintMesh(flat: Batch) { const m = flat.mesh({ cast: false }), s = m.material as THREE.MeshStandardMaterial; s.polygonOffset = true; s.polygonOffsetFactor = -2; return m; }

export interface TrackLook { edge: string; ground: string; line: string; rail: string; gate: string; gateTrim: string; dark: string; light: string }
/** A race oval with rails, lanes, the finish line and its gate. */
export function raceTrack(flat: Batch, props: Batch, t: Track, c: TrackLook) {
  const oval = (lane: number) => Array.from({ length: 140 }, (_, i) => trackPoint(t, i / 140, lane));
  flat.add(ribbon(oval(2.5), t.width + 1.3, 0.04, true), c.edge, 0, 0, 0, { shade: 0 }).add(ribbon(oval(2.5), t.width + 0.5, 0.055, true), c.ground, 0, 0, 0, { shade: 0 });
  for (const l of [0.6, 1.9, 3.1, 4.4]) flat.add(ribbon(oval(l), 0.05, 0.062, true), c.line, 0, 0, 0, { shade: 0 });
  for (const lane of [-1.1, 6.1]) { const pts = oval(lane); props.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.filter((_, i) => i % 2 === 0).map((p) => new THREE.Vector3(p.x, 0.86, p.z)), true), 120, 0.075, 4, true), c.rail); pts.forEach((p, i) => { if (i % 4 === 0) props.add(new THREE.CylinderGeometry(0.07, 0.07, 0.86, 6, 1, true), c.rail, p.x, 0.43, p.z); }); }
  for (let k = 0; k < 6; k++) for (let j = 0; j < 2; j++) flat.add(new THREE.PlaneGeometry(0.42, 1), (k + j) % 2 ? c.dark : c.light, t.cx - t.straight / 2 + j * 0.42, 0.075, t.cz + t.r - 2.6 + k * 1.03, { rx: -Math.PI / 2, shade: 0 });
  const a = trackPoint(t, 0, -1.7), b = trackPoint(t, 0, 6.7), mid = (a.z + b.z) / 2, w = Math.abs(b.z - a.z);
  for (const p of [a, b]) props.add(cyl(0.2, 0.26, 5.2, 12), c.gate, p.x, 2.6, p.z).add(ball(1), c.gateTrim, p.x, 5.4, p.z, { s: 0.36 });
  props.add(box(0.35, 1, w), c.gate, a.x, 4.6, mid).add(box(0.4, 0.3, w - 0.6), c.light, a.x, 4.6, mid);
  return { k: 'box', x0: a.x - 0.8, x1: a.x + 0.8, y0: 3.8, y1: 5.4, z0: Math.min(a.z, b.z) - 0.6, z1: Math.max(a.z, b.z) + 0.6 } as const;
}
/** The low plinth a board game stands on. */
export const plinth = (props: Batch, b: Board, rim: string, floor: string, margin = 0.7) => { const s = b.size * b.cell; return props.add(box(s + margin * 2, 0.12, s + margin * 2), rim, b.x + s / 2, 0.02, b.z + s / 2, { shade: 0 }).add(box(s, 0.14, s), floor, b.x + s / 2, 0.03, b.z + s / 2, { shade: 0 }); };

/** Trees, rocks, lamps and huts, by the `kind` of an obstacle. Each island may replace or add kinds. */
export type PropMaker = (b: Batch, o: Obstacle, s: number, turn: number, rng: Rng) => void;
export const PROPS: Record<string, PropMaker> = {
  tree: (b, o, s, r, rng) => { const g = rng.pick(['#6fbf73', '#82cc7c', '#5fb58a', '#97d27a']), h = 2 * s; b.add(cyl(0.2 * s, 0.32 * s, h, 8), '#a8745a', o.x, h / 2, o.z).add(ball(2), g, o.x, h + 1.1 * s, o.z, { s: [1.65 * s, 1.5 * s, 1.65 * s], shade: 0.3 }).add(ball(2), g, o.x + Math.cos(r) * 0.95 * s, h + 0.55 * s, o.z + Math.sin(r) * 0.95 * s, { s: 1.0 * s, shade: 0.3 }).add(ball(2), g, o.x - Math.cos(r) * 0.8 * s, h + 0.8 * s, o.z - Math.sin(r) * 0.9 * s, { s: 0.95 * s, shade: 0.3 }); if (rng.chance(0.35)) for (let i = 0; i < 6; i++) { const a = rng.next() * 6.28; b.add(ball(1), rng.pick([C.coral, C.gold, C.pink]), o.x + Math.cos(a) * 1.5 * s, h + 0.8 * s + rng.next(), o.z + Math.sin(a) * 1.5 * s, { s: 0.16 }); } },
  palm: (b, o, _s, r, rng) => { const lean = (rng.next() - 0.5) * 0.5, n = 6; let x = o.x, y = 0; for (let i = 0; i < n; i++) { b.add(cyl(0.2 - i * 0.012, 0.25 - i * 0.012, 0.85, 8), i % 2 ? '#c99a6b' : '#bd8c5e', x, y + 0.42, o.z, { rz: -lean * i * 0.12 }); y += 0.8; x += lean * i * 0.12; } for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + r; b.add(ball(1), i % 2 ? '#5fc08a' : '#79cf8f', x + Math.cos(a) * 1.15, y + 0.05, o.z + Math.sin(a) * 1.15, { ry: -a, rz: -0.42, s: [1.45, 0.1, 0.42] }); } b.add(ball(1), '#a8745a', x, y - 0.1, o.z, { s: 0.3 }); },
  rock: (b, o, s, r) => { b.add(new THREE.DodecahedronGeometry(1, 1), '#cfc6d8', o.x, 0.35, o.z, { s: [1.3 * s, 0.9 * s, 1.1 * s], ry: r }).add(new THREE.DodecahedronGeometry(1, 1), '#bdb4cb', o.x + 0.9, 0.2, o.z + 0.4, { s: 0.5 * s, ry: r }); },
  lamp: (b, o) => { b.add(cyl(0.08, 0.12, 2.9, 8), C.ink, o.x, 1.45, o.z).add(ball(2), '#fff0b8', o.x, 3.05, o.z, { s: 0.36, shade: 0 }).add(cone(0.42, 0.3, 12), C.coral, o.x, 3.45, o.z); },
  cottage: (b, o, _s, _r, rng) => { const roof = rng.pick([C.coral, C.turq, C.gold]), a = Math.atan2(-o.x, -o.z), fx = Math.sin(a), fz = Math.cos(a); b.add(cyl(2.2, 2.4, 2.3, 28), C.white, o.x, 1.15, o.z).add(new THREE.SphereGeometry(2.65, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), roof, o.x, 2.2, o.z, { s: [1, 0.8, 1], shade: 0.2 }).add(ball(1), C.cream, o.x, 4.35, o.z, { s: 0.24 }).add(new THREE.CapsuleGeometry(0.55, 0.8, 4, 12), C.wood, o.x + fx * 2.1, 0.75, o.z + fz * 2.1, { ry: a, s: [1, 1, 0.4] }); for (const k of [-0.75, 0.75]) b.add(ball(2), '#aee6ee', o.x + Math.sin(a + k) * 2.18, 1.45, o.z + Math.cos(a + k) * 2.18, { ry: a + k, s: [0.42, 0.42, 0.12] }); },
  stall: (b, o) => { const a = o.a ?? 0, fx = Math.sin(a), fz = Math.cos(a), sx = Math.cos(a), sz = -Math.sin(a), at = (u: number, v: number) => [o.x + sx * u + fx * v, o.z + sz * u + fz * v] as const; for (const [u, v] of [[-1.3, -0.8], [1.3, -0.8], [-1.3, 0.8], [1.3, 0.8]] as const) { const [x, z] = at(u, v); b.add(cyl(0.07, 0.07, 2.4, 6), C.wood, x, 1.2, z); } b.add(box(2.9, 0.9, 0.9), C.cream, ...((p) => [p[0], 0.45, p[1]] as const)(at(0, 0.35)), { ry: a }); for (let i = 0; i < 6; i++) { const [x, z] = at(-1.375 + i * 0.55, 0.1); b.add(box(0.55, 0.08, 2.3), i % 2 ? C.white : C.coral, x, 2.5, z, { ry: a, rx: 0.16 }); } },
};
/** Every obstacle of an island. An unknown kind still gets a body, so that nobody walks around thin air. */
export function scenery(props: Batch, def: IslandDef, rng: Rng, own: Record<string, PropMaker> = {}) {
  for (const o of def.obstacles) { const s = o.s ?? 0.85 + rng.next() * 0.45, r = o.a ?? rng.next() * 6.28, make = own[o.kind] ?? PROPS[o.kind]; if (make) make(props, o, s, r, rng); else props.add(cyl(o.r * 0.8, o.r, 1.4, 14), '#cfc6d8', o.x, 0.7, o.z); }
}
/** Flowers and tufts on free ground. */
export function meadow(props: Batch, def: IslandDef, rng: Rng, n: number, colors: string[], tuft: string, r0 = 16, r1 = 50) {
  for (let i = 0; i < n; i++) { const a = rng.next() * 6.28, r = r0 + rng.next() * (r1 - r0), x = Math.cos(a) * r, z = Math.sin(a) * r; if (def.venues.some((v) => v.kind !== 'port' && Math.hypot(x - v.center.x, z - v.center.z) < (v.ground?.kind === 'track' ? 30 : v.radius + 1))) continue; if (i % 3) props.add(ball(0), rng.pick(colors), x, 0.14, z, { s: 0.13 + rng.next() * 0.07, shade: 0 }); else props.add(cone(0.12, 0.42, 4), tuft, x, 0.18, z, { rz: (rng.next() - 0.5) * 0.5 }); }
}
export function clouds(rng: Rng, color = '#ffffff', n = 9) {
  const b = new Batch(); for (const [x, y, z, s] of [[0, 0, 0, 2.6], [2.6, -0.3, 0.3, 1.9], [-2.5, -0.4, -0.2, 1.8], [1, 0.9, -0.4, 1.7]] as const) b.add(ball(2), color, x, y, z, { s: [s, s * 0.7, s], shade: 0.08 });
  const proto = b.mesh({ cast: false, receive: false }), root = new THREE.Group(), list = Array.from({ length: n }, (_, i) => { const m = new THREE.Mesh(proto.geometry, proto.material), s = 1 + rng.next() * 1.4; m.scale.setScalar(s); m.position.set(-90 + rng.next() * 180, 26 + rng.next() * 16, -110 + (i % 5) * 34); if (Math.abs(m.position.z) < 45) m.position.x += m.position.x > 0 ? 70 : -70; root.add(m); return m; });
  return { root, update: (dt: number) => { for (const c of list) { c.position.x += dt * 0.6; if (c.position.x > 150) c.position.x = -150; } } };
}
/** A wooden pier with a small boat at its end: the way to the other islands. `from` on the beach, `to` over the water. */
export function pier(props: Batch, from: Vec, to: Vec, wood = ['#d9a675', '#cf9a68', C.wood], sail = C.gold) {
  const dx = to.x - from.x, dz = to.z - from.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, a = Math.atan2(ux, uz), n = Math.round(L / 1.2);
  for (let i = 0; i < n; i++) props.add(box(3.4, 0.16, 1.1), wood[i % 2]!, from.x + ux * i * 1.2, 0.12, from.z + uz * i * 1.2, { ry: a });
  for (let i = 0; i < n; i += 4) for (const k of [-1.6, 1.6]) props.add(cyl(0.14, 0.14, 2.2, 8), wood[2]!, from.x + ux * i * 1.2 + uz * k, 0.1, from.z + uz * i * 1.2 - ux * k);
  const bx = to.x + uz * 4.4, bz = to.z - ux * 4.4; props.add(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, bx, 0.25, bz, { s: [0.8, 0.7, 1.7], ry: a }).add(cyl(0.06, 0.06, 3.6, 6), wood[2]!, bx, 1.7, bz).add(cone(1.1, 2.6, 3), sail, bx + ux * 0.4, 2.2, bz + uz * 0.4, { s: [0.08, 1, 1], ry: a });
}
export const DAY: Air = {
  sky: { top: '#bceaf8', low: '#fefaef', glow: '#958159', sun: [-0.5, 0.42, 0.35] }, fog: '#d9f0ea',
  sea: { near: '#b3f4ec', deep: '#65d4e2', far: '#c4eff4', foam: '#ffffff' },
  hemi: { up: '#e6f7ff', down: '#ffe2b8', power: 1.75 }, sun: { color: '#fff3dc', power: 2.5, from: [42, 78, 40] },
};
