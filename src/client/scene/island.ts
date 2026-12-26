import * as THREE from 'three';
import { createRng } from '../../shared/rng';
import { OBSTACLES, SPRINT_BOARD, STAGE, SWAP_BOARDS, TRACK, trackPoint, VENUES } from '../../shared/world/map';
import { Batch, ribbon } from './batch';

export const C = { cream: '#fff1d8', creamDark: '#f3dcb4', coral: '#ff7f6b', coralDark: '#e2614f', mint: '#8adfbd', mintDark: '#4fb893', turq: '#35c4c0', ink: '#2b2d4f', gold: '#ffc857', sand: '#f8e4b8', grass: '#a5d88a', grassDark: '#86c776', wood: '#c08a5a', white: '#fffdf7', pink: '#ffb3c1' };
const shore = (a: number) => 61 + Math.sin(a * 3 + 1) * 1.2 + Math.sin(a * 5) * 0.9 + Math.sin(a * 9 + 2) * 0.4;
const ball = (d = 2) => new THREE.IcosahedronGeometry(1, d), cyl = (rt: number, rb: number, h: number, n = 20) => new THREE.CylinderGeometry(rt, rb, h, n);

function ground() {
  const rings = 26, segs = 128, pos: number[] = [], col: number[] = [], idx: number[] = [], rng = createRng('grass'), c = new THREE.Color(), g1 = new THREE.Color(C.grass), g2 = new THREE.Color(C.grassDark), sand = new THREE.Color(C.sand), wet = new THREE.Color('#e4c88f');
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) {
    const a = (j / segs) * Math.PI * 2, R = shore(a) + 3, r = Math.pow(i / rings, 0.8) * R, over = Math.max(0, r - (R - 6.2));
    pos.push(Math.cos(a) * r, -Math.pow(over, 1.6) * 0.13, Math.sin(a) * r);
    const edge = R - r, n = Math.sin(r * 0.21 + a * 4) * Math.cos(a * 7 - r * 0.13) * 0.5 + 0.5;
    if (edge > 11.5 + Math.sin(a * 11) * 1.4) c.copy(g1).lerp(g2, n * 0.75 + rng.next() * 0.12); else c.copy(sand).lerp(wet, Math.max(0, Math.min(1, (4.4 - edge) / 2)));
    col.push(c.r, c.g, c.b);
  }
  const w = segs + 1; for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * w + j; idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); m.receiveShadow = true; return m;
}

export function makeWater() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 p; void main(){ vec4 w = modelMatrix*vec4(position,1.); p=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 p; uniform float t;
      float shore(float a){ return 61.+sin(a*3.+1.)*1.2+sin(a*5.)*.9+sin(a*9.+2.)*.4; }
      float n(vec2 q){ return sin(q.x*.35+t*.6)*cos(q.y*.31-t*.45)+.5*sin(q.x*.9-q.y*.7+t*1.1); }
      void main(){ float a=atan(p.z,p.x), d=length(p.xz)-shore(a); float w=n(p.xz);
        vec3 c=mix(vec3(.45,.90,.84),vec3(.13,.66,.76),smoothstep(0.,26.,d)); c=mix(c,vec3(.55,.86,.90),smoothstep(70.,230.,d));
        c+=.018*w; float f=smoothstep(.62,.95,sin(d*1.15-t*.9+w*.55))*smoothstep(9.,.5,d); c=mix(c,vec3(1.),f*.75);
        float s=smoothstep(1.36,1.49,n(p.xz*1.3+3.)+.12*sin(p.x*.11+p.z*.07)); c+=s*.2*smoothstep(4.,16.,d)*smoothstep(120.,40.,d);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.CircleGeometry(420, 64), mat); m.rotation.x = -Math.PI / 2; m.position.y = -0.62; return { mesh: m, update: (t: number) => { mat.uniforms.t!.value = t; } };
}
export function makeSky() {
  return new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 p; void main(){ p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec3 p; void main(){ float h=normalize(p).y; vec3 c=mix(vec3(.99,.95,.86),vec3(.50,.82,.94),smoothstep(-.02,.42,h)); float s=max(0.,dot(normalize(p),normalize(vec3(-.5,.42,.35)))); c+=vec3(.30,.22,.10)*pow(s,24.); gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n }' }));
}

const curve = (a: { x: number; z: number }, b: { x: number; z: number }, bend: number) => { const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, dx = b.x - a.x, dz = b.z - a.z; return new THREE.QuadraticBezierCurve(new THREE.Vector2(a.x, a.z), new THREE.Vector2(mx - dz * bend, mz + dx * bend), new THREE.Vector2(b.x, b.z)).getPoints(26).map((p) => ({ x: p.x, z: p.y })); };

export function makeIsland() {
  const root = new THREE.Group(), flat = new Batch(), props = new Batch(), rng = createRng('props');
  root.add(ground());
  // --- paths
  const V = VENUES;
  for (const [a, b, k] of [[{ x: -11, z: 1 }, V.stage.entry, 0.12], [{ x: 11, z: 1 }, V.maze.entry, -0.14], [{ x: 5, z: 11 }, V.garden.entry, 0.18], [{ x: 0, z: -11 }, V.racecourse.entry, 0.12], [{ x: -6, z: 10 }, V.pier.entry, -0.16], [V.pier.entry, { x: -22, z: 45 }, 0.1], [V.stage.entry, { x: -20, z: 24 }, -0.18]] as const) { const p = curve(a, b, k); flat.add(ribbon(p, 3.9, 0.02), C.creamDark, 0, 0, 0, { shade: 0 }).add(ribbon(p, 3.2, 0.035), C.cream, 0, 0, 0, { shade: 0 }); for (const e of [p[0]!, p.at(-1)!]) flat.add(new THREE.CircleGeometry(1.95, 24), C.creamDark, e.x, 0.02, e.z, { rx: -Math.PI / 2, shade: 0 }).add(new THREE.CircleGeometry(1.6, 24), C.cream, e.x, 0.036, e.z, { rx: -Math.PI / 2, shade: 0 }); }
  // --- plaza
  const disc = (r: number, y: number, c: string, x = 0, z = 0) => flat.add(new THREE.CircleGeometry(r, 64), c, x, y, z, { rx: -Math.PI / 2, shade: 0 });
  disc(14.2, 0.04, C.creamDark); disc(13.6, 0.05, C.cream); disc(9.3, 0.06, C.coral); disc(8.9, 0.07, C.cream); disc(5.6, 0.08, C.mint); disc(5.2, 0.09, C.cream);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; flat.add(new THREE.CircleGeometry(0.32, 16), i % 2 ? C.turq : C.gold, Math.cos(a) * 11.4, 0.075, Math.sin(a) * 11.4, { rx: -Math.PI / 2, shade: 0 }); }
  props.add(cyl(3.3, 3.5, 0.7, 40), C.white, 0, 0.35).add(new THREE.TorusGeometry(3.25, 0.22, 10, 48), C.coral, 0, 0.72, 0, { rx: Math.PI / 2 }).add(cyl(0.45, 0.7, 1.9), C.white, 0, 1.2).add(new THREE.SphereGeometry(1.5, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, 0, 2.6, 0, { s: [1, 0.45, 1] }).add(ball(3), C.gold, 0, 3.05, 0, { s: 0.42 });
  // --- comedy stage: a scallop shell
  const { x: sx, z: sz, r: sr } = STAGE;
  props.add(cyl(sr, sr + 0.5, 0.9, 56), C.coral, sx, 0.45, sz).add(cyl(sr - 0.5, sr - 0.5, 0.06, 56), C.cream, sx, 0.93, sz, { shade: 0 });
  for (let i = 0; i < 9; i++) { const a = ((i - 4) / 4) * 1.18, h = 8.4 - Math.abs(i - 4) * 0.55; props.add(new THREE.CapsuleGeometry(0.98, h - 2, 6, 14), i % 2 ? C.pink : C.coral, sx - 5.4 + Math.abs(i - 4) * 0.16, 0.9 + Math.cos(a) * h * 0.46, sz + Math.sin(a) * h * 0.56, { rx: a, s: [0.42, 1, 1] }); }
  props.add(ball(2), C.gold, sx - 4.6, 1.5, sz, { s: 0.75 });
  for (const k of [-1, 1]) props.add(cyl(0.1, 0.14, 3.6, 10), C.ink, sx + 5.6, 2.6, sz + k * 6.0).add(cyl(0.5, 0.28, 0.7, 16), C.gold, sx + 5.4, 4.4, sz + k * 5.9, { rx: k * 0.7, rz: 0.7 });
  props.add(cyl(0.05, 0.05, 1.25, 8), C.ink, sx + 3.4, 1.55, sz).add(ball(1), C.ink, sx + 3.4, 2.2, sz, { s: 0.16 });
  for (let i = 0; i < 3; i++) props.add(new THREE.BoxGeometry(1.1, 0.3, 0.7), i % 2 ? C.cream : C.pink, sx + sr + 0.45, 0.15, sz + (i - 1) * 0.72);
  // --- hedge maze plinth, garden plinths
  const B = SPRINT_BOARD, bs = B.size * B.cell; props.add(new THREE.BoxGeometry(bs + 1.4, 0.12, bs + 1.4), C.mintDark, B.x + bs / 2, 0.02, B.z + bs / 2, { shade: 0 }).add(new THREE.BoxGeometry(bs, 0.14, bs), '#d9f3d0', B.x + bs / 2, 0.03, B.z + bs / 2, { shade: 0 });
  props.add(new THREE.TorusGeometry(1.5, 0.28, 10, 24, Math.PI), C.mintDark, B.x - 1.4, 0.4, 3).add(ball(1), C.coral, B.x - 1.4, 2.1, 3, { s: 0.3 });
  SWAP_BOARDS.forEach((g, i) => { const s = g.size * g.cell; props.add(new THREE.BoxGeometry(s + 1.1, 0.24, s + 1.1), i ? C.turq : C.coral, g.x + s / 2, 0.02, g.z + s / 2, { shade: 0 }).add(new THREE.BoxGeometry(s, 0.26, s), C.cream, g.x + s / 2, 0.03, g.z + s / 2, { shade: 0 }); });
  // --- racecourse
  const oval = (lane: number) => Array.from({ length: 140 }, (_, i) => trackPoint(i / 140, lane));
  flat.add(ribbon(oval(2.5), TRACK.width + 1.3, 0.04, true), C.white, 0, 0, 0, { shade: 0 }).add(ribbon(oval(2.5), TRACK.width + 0.5, 0.055, true), '#eab38c', 0, 0, 0, { shade: 0 });
  for (const l of [0.6, 1.9, 3.1, 4.4]) flat.add(ribbon(oval(l), 0.05, 0.062, true), '#f7cfae', 0, 0, 0, { shade: 0 });
  for (const lane of [-1.1, 6.1]) { const pts = oval(lane); props.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.filter((_, i) => i % 2 === 0).map((p) => new THREE.Vector3(p.x, 0.86, p.z)), true), 140, 0.075, 6, true), C.white); pts.forEach((p, i) => { if (i % 4 === 0) props.add(cyl(0.07, 0.07, 0.86, 6), C.white, p.x, 0.43, p.z); }); }
  disc(3, 0.05, C.turq, TRACK.cx - 7, TRACK.cz); disc(2.1, 0.05, C.turq, TRACK.cx - 10.4, TRACK.cz + 0.8);
  for (let k = 0; k < 6; k++) for (let j = 0; j < 2; j++) flat.add(new THREE.PlaneGeometry(0.42, 1), (k + j) % 2 ? C.ink : C.white, -TRACK.straight / 2 + j * 0.42, 0.075, TRACK.cz + TRACK.r - 2.6 + k * 1.03, { rx: -Math.PI / 2, shade: 0 });
  for (const lane of [-1.7, 6.7]) { const p = trackPoint(0, lane); props.add(cyl(0.2, 0.26, 5.2, 12), C.coral, p.x, 2.6, p.z).add(ball(1), C.gold, p.x, 5.4, p.z, { s: 0.36 }); }
  { const a = trackPoint(0, -1.7), b = trackPoint(0, 6.7); props.add(new THREE.BoxGeometry(0.35, 1.0, Math.abs(b.z - a.z)), C.coral, a.x, 4.6, (a.z + b.z) / 2).add(new THREE.BoxGeometry(0.4, 0.3, Math.abs(b.z - a.z) - 0.6), C.cream, a.x, 4.6, (a.z + b.z) / 2); }
  // --- pier, boat
  for (let i = 0; i < 15; i++) props.add(new THREE.BoxGeometry(3.4, 0.16, 1.1), i % 2 ? '#d9a675' : '#cf9a68', -23 - i * 0.34, 0.12, 50 + i * 1.18, { ry: 0.28 }); for (const i of [0, 5, 10, 14]) for (const k of [-1, 1]) props.add(cyl(0.14, 0.14, 2.2, 8), C.wood, -23 - i * 0.34 + k * 1.6, 0.1, 50 + i * 1.18 - k * 0.45);
  props.add(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), C.white, -33, 0.25, 63, { s: [1.7, 0.7, 0.8], ry: 0.5 }).add(new THREE.TorusGeometry(1.45, 0.12, 6, 28), C.coral, -33, 0.25, 63, { rx: Math.PI / 2, ry: 0, s: [1.7, 0.82, 1], rz: 0 }).add(cyl(0.06, 0.06, 3.6, 6), C.wood, -33, 1.7, 63).add(new THREE.ConeGeometry(1.1, 2.6, 3), C.gold, -32.6, 2.2, 63, { s: [1, 1, 0.08] });
  // --- scenery
  for (const o of OBSTACLES) {
    const s = 0.85 + rng.next() * 0.45, r = rng.next() * 6.28;
    if (o.kind === 'tree') { const g = rng.pick(['#6fbf73', '#82cc7c', '#5fb58a', '#97d27a']), h = 2.0 * s; props.add(cyl(0.2 * s, 0.32 * s, h, 8), '#a8745a', o.x, h / 2, o.z).add(ball(2), g, o.x, h + 1.1 * s, o.z, { s: [1.65 * s, 1.5 * s, 1.65 * s], shade: 0.3 }).add(ball(2), g, o.x + Math.cos(r) * 0.95 * s, h + 0.55 * s, o.z + Math.sin(r) * 0.95 * s, { s: 1.0 * s, shade: 0.3 }).add(ball(2), g, o.x - Math.cos(r) * 0.8 * s, h + 0.8 * s, o.z - Math.sin(r) * 0.9 * s, { s: 0.95 * s, shade: 0.3 }); if (rng.chance(0.35)) for (let i = 0; i < 6; i++) { const a = rng.next() * 6.28; props.add(ball(1), rng.pick([C.coral, C.gold, C.pink]), o.x + Math.cos(a) * 1.5 * s, h + 0.8 * s + rng.next() * 1.0, o.z + Math.sin(a) * 1.5 * s, { s: 0.16 }); } }
    if (o.kind === 'palm') { const lean = (rng.next() - 0.5) * 0.5, n = 6; let x = o.x, z = o.z, y = 0; for (let i = 0; i < n; i++) { props.add(cyl(0.2 - i * 0.012, 0.25 - i * 0.012, 0.85, 8), i % 2 ? '#c99a6b' : '#bd8c5e', x, y + 0.42, z, { rz: -lean * i * 0.12 }); y += 0.8; x += lean * i * 0.12; } for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + r; props.add(ball(1), i % 2 ? '#5fc08a' : '#79cf8f', x + Math.cos(a) * 1.15, y + 0.05, z + Math.sin(a) * 1.15, { ry: -a, rz: -0.42, s: [1.45, 0.1, 0.42] }); } props.add(ball(1), '#a8745a', x, y - 0.1, z, { s: 0.3 }); }
    if (o.kind === 'rock') { props.add(new THREE.DodecahedronGeometry(1, 1), '#cfc6d8', o.x, 0.35, o.z, { s: [1.3 * s, 0.9 * s, 1.1 * s], ry: r }).add(new THREE.DodecahedronGeometry(1, 1), '#bdb4cb', o.x + 0.9, 0.2, o.z + 0.4, { s: 0.5 * s, ry: r }); }
    if (o.kind === 'lamp') props.add(cyl(0.08, 0.12, 2.9, 8), C.ink, o.x, 1.45, o.z).add(ball(2), '#fff0b8', o.x, 3.05, o.z, { s: 0.36, shade: 0 }).add(new THREE.ConeGeometry(0.42, 0.3, 12), C.coral, o.x, 3.45, o.z);
    if (o.kind === 'cottage') { const roof = rng.pick([C.coral, C.turq, C.gold]), a = Math.atan2(-o.x, -o.z), fx = Math.sin(a), fz = Math.cos(a); props.add(cyl(2.2, 2.4, 2.3, 28), C.white, o.x, 1.15, o.z).add(new THREE.SphereGeometry(2.65, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), roof, o.x, 2.2, o.z, { s: [1, 0.8, 1], shade: 0.2 }).add(ball(1), C.cream, o.x, 4.35, o.z, { s: 0.24 }).add(new THREE.CapsuleGeometry(0.55, 0.8, 4, 12), C.wood, o.x + fx * 2.1, 0.75, o.z + fz * 2.1, { ry: a, s: [1, 1, 0.4] }); for (const k of [-0.75, 0.75]) props.add(ball(2), '#aee6ee', o.x + Math.sin(a + k) * 2.18, 1.45, o.z + Math.cos(a + k) * 2.18, { ry: a + k, s: [0.42, 0.42, 0.12] }); }
  }
  // bunting around the plaza
  const poles = OBSTACLES.filter((o) => o.kind === 'lamp').slice(0, 4); for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3]] as const) { const p = poles[a]!, q = poles[b]!; for (let i = 1; i < 14; i++) { const k = i / 14, y = 2.8 - Math.sin(k * Math.PI) * 0.9; props.add(new THREE.ConeGeometry(0.24, 0.42, 3), [C.coral, C.gold, C.turq, C.pink][i % 4]!, p.x + (q.x - p.x) * k, y, p.z + (q.z - p.z) * k, { rx: Math.PI, s: [1, 1, 0.2], ry: Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2 }); } const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector3(p.x + (q.x - p.x) * (i / 14), 3.02 - Math.sin((i / 14) * Math.PI) * 0.9, p.z + (q.z - p.z) * (i / 14))); props.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.025, 4), C.white, 0, 0, 0, { shade: 0 }); }
  // flowers and tufts
  for (let i = 0; i < 260; i++) { const a = rng.next() * 6.28, r = 16 + rng.next() * 34, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Object.values(VENUES).some((v) => v.id !== 'pier' && Math.hypot(x - v.center.x, z - v.center.z) < (v.id === 'racecourse' ? 30 : v.radius + 1))) continue; if (i % 3) props.add(ball(0), rng.pick([C.coral, C.gold, C.white, C.pink, '#b79cf0']), x, 0.14, z, { s: 0.13 + rng.next() * 0.07, shade: 0 }); else props.add(new THREE.ConeGeometry(0.12, 0.42, 4), '#79bf6c', x, 0.18, z, { rz: (rng.next() - 0.5) * 0.5 }); }
  const fm = flat.mesh({ cast: false }); (fm.material as THREE.MeshStandardMaterial).polygonOffset = true; (fm.material as THREE.MeshStandardMaterial).polygonOffsetFactor = -2; root.add(fm, props.mesh());
  // --- moving bits
  const jet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: '#d8fbff', roughness: 0.2, transparent: true, opacity: 0.85 }), 90), pool = new THREE.Mesh(new THREE.CircleGeometry(3.1, 40), new THREE.MeshStandardMaterial({ color: '#6fdcd8', roughness: 0.15 })); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.62; pool.receiveShadow = true;
  const cloudGeo = new Batch(); for (const [x, y, z, s] of [[0, 0, 0, 2.6], [2.6, -0.3, 0.3, 1.9], [-2.5, -0.4, -0.2, 1.8], [1, 0.9, -0.4, 1.7]] as const) cloudGeo.add(ball(2), '#ffffff', x, y, z, { s: [s, s * 0.7, s], shade: 0.08 });
  const proto = cloudGeo.mesh({ cast: false, receive: false }), clouds = Array.from({ length: 9 }, (_, i) => { const m = new THREE.Mesh(proto.geometry, proto.material), s = 1 + rng.next() * 1.4; m.scale.setScalar(s); m.position.set(-90 + rng.next() * 180, 26 + rng.next() * 16, -110 + (i % 5) * 34); if (Math.abs(m.position.z) < 45) m.position.x += m.position.x > 0 ? 70 : -70; return m; });
  root.add(jet, pool, ...clouds); const M = new THREE.Matrix4();
  return { root, clouds, update(t: number, dt: number, still: boolean) {
    for (let i = 0; i < 90; i++) { const a = (i % 15) * (Math.PI * 2 / 15), k = ((still ? 0 : t * 0.75) + i / 90 * 6) % 1, r = 0.5 + k * 2.0; M.makeTranslation(Math.cos(a) * r, 3.2 + k * 1.9 - k * k * 4.6, Math.sin(a) * r); jet.setMatrixAt(i, M); } jet.instanceMatrix.needsUpdate = true;
    if (!still) for (const c of clouds) { c.position.x += dt * 0.6; if (c.position.x > 150) c.position.x = -150; }
  } };
}
