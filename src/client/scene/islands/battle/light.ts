import * as THREE from 'three';
import { COAST, type Batch } from '../../kit';
import type { Air } from '../../view';

/** Everything that shines on this island follows one clock. Whoever wants less motion gets a clock that stands still. */
export type Clock = { value: number };
const still = (m: THREE.Mesh) => { m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = false; return m; };
const vec = (c: string) => `vec3(${new THREE.Color(c).toArray().map((x) => x.toFixed(3)).join()})`;

/**
 * Lamps, signs and lit windows: bright by themselves, no matter where the sun is. A wave of light runs from the crossing in the middle over
 * every strip on the ground, along the roads and around the boards to the coast; in the middle it climbs up the sculpture.
 */
export const glowMaterial = (t: Clock) => new THREE.ShaderMaterial({
  vertexColors: true, uniforms: { t }, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  vertexShader: `varying vec3 c, p; void main(){ vec4 w = vec4(position, 1.); c = color;
    #ifdef USE_INSTANCING
      w = instanceMatrix * w;
    #endif
    w = modelMatrix * w; p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float t; varying vec3 c, p;
    void main(){ float d = length(p.xz - vec2(0., 8.)), low = step(p.y, .3), at = low > .5 ? (d - t * 8.) / 56. : (p.y - t * 2.2) / 7., k = exp(-pow((fract(at) - .5) * 8., 2.)) * max(low, step(d, 2.7));
    gl_FragColor = vec4(mix(c * (1. - .28 * low), c * 1.15 + .3, k * .8), 1.);
    #include <colorspace_fragment>
    }`,
});
/** Puddles: where the ground is wetter than elsewhere, between 0 and 1. */
const PUDDLE = 'float puddle(vec2 g){ return smoothstep(-.35, .5, sin(g.x * .37 + sin(g.y * .29) * 1.7) * cos(g.y * .33 - sin(g.x * .21) * 1.3)); }';
/**
 * Wet ground: the lights once more, upside down below the ground, drawn after ground and sea and before everything that stands on them.
 * Puddles, the angle of the view and, on the sea, small waves decide how much of them is seen. The dry sand keeps nothing.
 */
export function reflection(g: THREE.BufferGeometry, t: Clock) {
  const m = still(new THREE.Mesh(g, new THREE.ShaderMaterial({
    vertexColors: true, uniforms: { t }, side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec3 c, p; void main(){ p = vec3(position.x, -position.y, position.z); c = color * exp(-position.y * .1); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }',
    fragmentShader: `uniform float t; varying vec3 c, p; ${PUDDLE} void main(){ vec3 d = p - cameraPosition; vec2 g = (cameraPosition + d * (cameraPosition.y / (cameraPosition.y - p.y))).xz, e = g - cameraPosition.xz;
      float low = 1. - abs(normalize(d).y), r = length(g), wave = sin(length(e) * 1.5 + sin(dot(g, vec2(.37, .31))) * 1.6 + t * 1.4);
      float land = (.14 + .34 * low) * (.5 + .5 * puddle(g)) * smoothstep(53., 47., r), sea = (.1 + .4 * low) * smoothstep(-.5, .9, wave) * smoothstep(61., 65., r);
      float k = land + sea; gl_FragColor = vec4(c * k, k);
      #include <colorspace_fragment>
      }`,
  }))); m.renderOrder = -2; m.frustumCulled = false; return m;
}
/** After the rain: seen from low, the ground mirrors the sky. Its paving lies in rings around the crossing in the middle. The sand stays dry. */
export function wet(m: THREE.Material, sky: string) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 at;').replace('#include <project_vertex>', '#include <project_vertex>\nat = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 at; ${PUDDLE}`).replace('#include <opaque_fragment>', `{
      vec2 q = at.xz - vec2(0., 8.); float r = length(q) / 3., row = floor(r), n = floor((row + .5) * 5.4) + 1., a = (atan(q.y, q.x) / 6.28319 + .5) * n + mod(row, 2.) * .5, city = smoothstep(53., 47., length(at.xz)), w = length(fwidth(at.xz));
      float gap = min(min(fract(r), 1. - fract(r)) * 3., min(fract(a), 1. - fract(a)) * 18.85 * r / n), stone = fract(sin(row * 12.99 + mod(floor(a), n) * 78.23) * 43758.55) - .5;
      vec3 e = normalize(at - cameraPosition); float low = pow(1. - abs(e.y), 3.);
      outgoingLight *= 1. + city * (stone * .1 - .16 * smoothstep(.05 + w, .05, gap) * min(1., .07 / w));
      outgoingLight = mix(outgoingLight, ${vec(sky)}, city * low * (.12 + .3 * puddle(at.xz)));
    }
    #include <opaque_fragment>`);
  }; return m;
}
/** The sea in the evening: it mirrors the sky and the last light of the sun, and breaks softly on the beach. */
export function water(s: Air['sky'], body: { shallow: string; deep: string; foam: string; shine: string }, t: Clock) {
  const m = still(new THREE.Mesh(new THREE.CircleGeometry(430, 72).rotateX(-Math.PI / 2).translate(0, -0.62, 0), new THREE.ShaderMaterial({
    uniforms: { t },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }',
    fragmentShader: `uniform float t; varying vec3 p;
      float shore(float a){ return ${[COAST.r.toFixed(2), ...COAST.waves.map(([n, h, q]) => `sin(a*${n.toFixed(1)}+${q.toFixed(2)})*${h.toFixed(2)}`)].join('+')}; }
      vec3 sky(vec3 d){ return mix(${vec(s.low)}, ${vec(s.top)}, smoothstep(-.02, .42, d.y)) + ${vec(s.glow)} * pow(max(0., dot(d, normalize(vec3(${s.sun.map((x) => x.toFixed(2)).join()})))), 24.); }
      void main(){ vec3 e = p - cameraPosition; float far = length(e), d = length(p.xz) - shore(atan(p.z, p.x)), w = 0.; e /= far; vec2 g = vec2(0.);
        for (int i = 0; i < 5; i++) { float f = float(i), a = f * 2.4 + .5, k = .16 + f * .13, h = 1. / (1. + f * .5); vec2 v = vec2(cos(a), sin(a)); float q = dot(p.xz, v) * k + t * (.35 + f * .16) + sin(dot(p.xz, v.yx) * k * .37) * 1.4; w += sin(q) * h; g += v * cos(q) * h; }
        vec3 n = normalize(vec3(-g.x, 15. + far * .1, -g.y)), r = reflect(e, n); r.y = abs(r.y) * .8; float f = mix(.1, 1., pow(1. - clamp(dot(-e, n), 0., 1.), 2.4));
        vec3 c = mix(mix(${vec(body.shallow)}, ${vec(body.deep)}, smoothstep(0., 26., d)) * (1. + .07 * w), sky(r), f) + ${vec(body.shine)} * .24 * exp(-max(d, 0.) * .2);
        c = mix(c, ${vec(body.foam)}, smoothstep(.62, .95, sin(d * 1.15 - t * .9 + w * .3)) * smoothstep(9., .5, d) * .7);
        c += (sky(vec3(e.x, .03, e.z)) * .18 + .03) * smoothstep(.85, 1.3, sin(p.x * .7 + 2.6 * sin(p.z * .19) + t * .6) * sin(p.z * 1.1 + 2.2 * sin(p.x * .16 + p.z * .07) - t * .5) + w * .32) * smoothstep(5., 18., d) * smoothstep(170., 50., far);
        gl_FragColor = vec4(mix(c, ${vec(s.low)}, smoothstep(150., 410., length(p.xz)) * .85), 1.);
        #include <colorspace_fragment>
      }`,
  }))); m.renderOrder = -5; return m;
}
/** Polished gold: it seems to mirror a bright sky and a dark ground, whatever stands around it. */
export const gold = () => new THREE.ShaderMaterial({
  vertexShader: 'varying vec3 n, v; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; v = p.xyz; gl_Position = projectionMatrix * p; }',
  fragmentShader: `varying vec3 n, v; void main(){ vec3 m = normalize(n), e = normalize(v), r = reflect(e, m); float h = r.y + r.x * .25;
    vec3 c = mix(${vec('#c06a12')}, ${vec('#ffb81f')}, smoothstep(-.75, -.05, h)); c = mix(c, ${vec('#fff1a8')}, smoothstep(.12, .8, h)); c = mix(c, ${vec('#8f4410')}, smoothstep(.16, 0., abs(h + .08)) * .45); c += ${vec('#ff9ac0')} * pow(1. - abs(dot(e, m)), 3.) * .4;
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`,
});

/** Light without a body: halos that always face the viewer and fade when he comes close, pools on the ground, the shine beside a strip. One additive mesh for all of them. */
export class Haze {
  private pos: number[] = []; private col: number[] = []; private off: number[] = []; private at: number[] = [];
  private quad(p: readonly number[][], o: readonly number[][], q: readonly number[][], color: string, k: number) { const c = new THREE.Color(color).multiplyScalar(k); for (const i of [0, 1, 2, 0, 2, 3]) { this.pos.push(...p[i]!); this.off.push(...o[i]!); this.at.push(...q[i]!); this.col.push(c.r, c.g, c.b); } return this; }
  halo(x: number, y: number, z: number, r: number, color: string, k = 1, tall = 1) { const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; return this.quad(q.map(() => [x, y, z]), q.map(([a, b]) => [a! * r, b! * r * tall]), q, color, k); }
  pool(x: number, z: number, r: number, color: string, k = 1, y = 0.1, rz = r) { const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]]; return this.quad(q.map(([a, b]) => [x + a! * r, y, z + b! * rz]), q.map(() => [0, 0]), q, color, k); }
  line(pts: readonly { x: number; z: number }[], width: number, color: string, k = 1, y = 0.09, closed = false) {
    const n = pts.length, side = (i: number) => { const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!, b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(-(b.z - a.z) / l) * width / 2, ((b.x - a.x) / l) * width / 2] as const; };
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n, a = pts[i]!, b = pts[j]!, [ax, az] = side(i), [bx, bz] = side(j); this.quad([[a.x + ax, y, a.z + az], [b.x + bx, y, b.z + bz], [b.x - bx, y, b.z - bz], [a.x - ax, y, a.z - az]], [[0, 0], [0, 0], [0, 0], [0, 0]], [[0, 1], [0, 1], [0, -1], [0, -1]], color, k); }
    return this;
  }
  mesh() {
    const g = new THREE.BufferGeometry(); for (const [k, v, n] of [['position', this.pos, 3], ['color', this.col, 3], ['off', this.off, 2], ['at', this.at, 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    const m = still(new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute vec2 off, at; varying vec3 c; varying vec2 q; void main(){ vec4 v = viewMatrix * vec4(position, 1.); q = at; c = color * (abs(off.x) > 0. ? smoothstep(2., 15., length(v.xyz)) : 1.); v.xyz -= normalize(v.xyz) * abs(off.x) * .6; v.xy += off; gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying vec3 c; varying vec2 q; void main(){ float a = max(0., 1. - length(q)); gl_FragColor = vec4(c * a * a * a, 1.);\n#include <colorspace_fragment>\n}',
    }))); m.frustumCulled = false; return m;
  }
}

export interface Screen { at: THREE.Matrix4; w: number; h: number; kind: number; a: string; b: string }
/** Big screens: moving signs without a letter. `kind`: 0 sound bars, 1 a grid with one bright cell that wanders, 2 a frame that keeps shrinking, 3 a rising star, 4 waves, 5 arrows that run, 6 a smile, 7 a ball that jumps. */
export function screens(list: readonly Screen[], t: Clock) {
  const pos: number[] = [], q: number[] = [], kind: number[] = [], ca: number[] = [], cb: number[] = [], v = new THREE.Vector3();
  for (const s of list) { const a = new THREE.Color(s.a), b = new THREE.Color(s.b); for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) { v.set((x * s.w) / 2, (y * s.h) / 2, 0).applyMatrix4(s.at); pos.push(v.x, v.y, v.z); q.push((x * s.w) / s.h, y); kind.push(s.kind, s.w / s.h); ca.push(a.r, a.g, a.b); cb.push(b.r, b.g, b.b); } }
  const g = new THREE.BufferGeometry(); for (const [k, d, n] of [['position', pos, 3], ['q', q, 2], ['kind', kind, 2], ['ca', ca, 3], ['cb', cb, 3]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(d, n));
  return still(new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { t },
    vertexShader: 'attribute vec2 q, kind; attribute vec3 ca, cb; varying vec2 u; varying vec2 k; varying vec3 a, b; void main(){ u = q; k = kind; a = ca; b = cb; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float t; varying vec2 u, k; varying vec3 a, b;
      float h(float n){ return fract(sin(n * 91.7) * 4375.5); }
      float box(vec2 p, vec2 s, float r){ vec2 d = abs(p) - s + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
      float star(vec2 p, float r){ return length(p) - r * (.72 + .28 * cos(5. * atan(p.x, p.y))); }
      float on(float d){ return smoothstep(.02, -.02, d); }
      void main(){
        float w = k.y; vec3 c = mix(a, b, .5 + .5 * u.x / w) * (.1 + .05 * u.y), hot = mix(a, b, .5 + .5 * u.x / w); int m = int(k.x + .5);
        if (m == 0) { float n = floor((u.x + w) * 4.), x = fract((u.x + w) * 4.) - .5, l = .16 + .62 * abs(sin(t * (1.1 + h(n) * 1.7) + h(n + 3.) * 9.)) * (.45 + .55 * h(n + 7.)); c = mix(c, hot, on(max(abs(x) * .25 - .085, abs(u.y) - l)) * (.75 + .25 * step(abs(u.y), l - .08))); }
        else if (m == 1) { vec2 g = u * 1.9, i = floor(g + .5), f = g - i; float s = floor(t * .8), l = step(max(abs(i.x) - floor(w * 1.5), abs(i.y)), 1.5); vec2 z = vec2(floor(h(s) * 5.) - 2., floor(h(s + 5.) * 3.) - 1.); float e = on(box(f, vec2(.4), .12)) * l; c = mix(c, hot, e * .3); c = mix(c, vec3(1.), e * step(length(i - z), .5)); }
        else if (m == 2) { for (int i = 0; i < 3; i++) { float s = 1. - fract(t * .16 + float(i) / 3.); c = mix(c, hot, on(abs(box(u, vec2(s * 1.02), .22 * s)) - .05) * smoothstep(0., .22, s) * smoothstep(1., .86, s)); } c = mix(c, vec3(1.), on(length(u) - .13)); }
        else if (m == 3) { float r = atan(u.y + .1, u.x), l = length(u + vec2(0., .1)); c = mix(c, hot, on(sin(r * 12. + t * .5) * .1) * smoothstep(.55, 1.5, l) * .55); c = mix(c, vec3(1.), on(star(u, .52 + .03 * sin(t * 2.)))); }
        else if (m == 4) { for (int i = 0; i < 3; i++) { float f = float(i), y = sin(u.x * (1.7 + f * .5) + t * (.8 + f * .3) + f * 2.) * .32 + (f - 1.) * .3; c = mix(c, mix(hot, vec3(1.), f * .3), on(abs(u.y - y) - .055)); } }
        else if (m == 6) { vec2 e = vec2(abs(u.x) - .27, u.y - .22); float blink = step(.06, fract(t * .21)); c = mix(c, hot, on(length(u) - .86)); c = mix(c, vec3(.08, .07, .25), on(length(e * vec2(1., mix(9., 1., blink))) - .13)); c = mix(c, vec3(.08, .07, .25), on(max(abs(length(u + vec2(0., -.06)) - .47) - .07, u.y + .1))); }
        else if (m == 7) { float x = fract(t * .3) * 2. - 1., y = abs(sin(t * 3.77)) * .95 - .5; vec2 p = u - vec2(x * (w + .4), y); c = mix(c, hot * .7, on(abs(u.y + .82) - .05)); c = mix(c, vec3(1.), on(length(p) - .27)); c = mix(c, hot, on(abs(length(p - vec2(.2, .0)) - .2) - .03) * on(length(p) - .27)); }
        else { float x = fract((u.x - t * .55 + abs(u.y) * .62) * .8); c = mix(c, hot, on(abs(x - .5) - .17) * on(abs(u.y) - .72) * (.55 + .45 * step(.5, fract((u.x - t * .55 + abs(u.y) * .62) * .4)))); }
        gl_FragColor = vec4(c * (.94 + .06 * sin(u.y * 90.)), 1.);
        #include <colorspace_fragment>
      }`,
  })));
}

export interface Flag { x: number; y: number; z: number; w: number; h: number; a: number; color: string; mark: string }
/** Flags on their poles, with a ring as their sign. `x`, `y`, `z` = where the upper corner meets the pole, `a` = the way they blow. */
export function flags(list: readonly Flag[], t: Clock) {
  const pos: number[] = [], q: number[] = [], dir: number[] = [], ca: number[] = [], cb: number[] = [], n = 9;
  for (const f of list) { const a = new THREE.Color(f.color), b = new THREE.Color(f.mark); for (let i = 0; i < n; i++) for (const [u, v] of [[i, 0], [i, 1], [i + 1, 1], [i, 0], [i + 1, 1], [i + 1, 0]] as const) { pos.push(f.x + (Math.cos(f.a) * f.w * u) / n, f.y - f.h * v, f.z - (Math.sin(f.a) * f.w * u) / n); q.push(u / n, v, f.w / f.h); dir.push(Math.sin(f.a), Math.cos(f.a), f.x * 0.9 + f.z); ca.push(a.r, a.g, a.b); cb.push(b.r, b.g, b.b); } }
  const g = new THREE.BufferGeometry(); for (const [k, d, s] of [['position', pos, 3], ['q', q, 3], ['dir', dir, 3], ['ca', ca, 3], ['cb', cb, 3]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(d, s));
  g.userData.thin = null; /* with fewer corners it would neither wave nor show its mark */ return still(new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { t }, side: THREE.DoubleSide,
    vertexShader: 'uniform float t; attribute vec3 q, dir, ca, cb; varying vec3 u, a, b; varying float s; void main(){ u = q; a = ca; b = cb; float w = q.x * 5. - t * 3.4 + dir.z + q.y * .8; s = cos(w) * min(1., q.x * 3.); vec3 p = position; p.xz += dir.xy * sin(w) * q.x * .3; p.y -= q.x * q.x * .12 + abs(sin(w)) * .03; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }',
    fragmentShader: `varying vec3 u, a, b; varying float s; void main(){ vec2 p = vec2((u.x - .5) * u.z, u.y - .5); float d = abs(length(p) - .21) - .065; vec3 c = mix(a, b, smoothstep(.012, -.012, d)); c = mix(c, b, step(abs(u.y - .5), .5) * step(.93, abs(u.y - .5) * 2.) * .8); gl_FragColor = vec4(c * (.86 + .2 * s), 1.);
      #include <colorspace_fragment>
      }`,
  })));
}
export interface Bulb { x: number; y: number; z: number; r: number; color: string; /** when its turn comes, in rounds */ turn: number }
/** Small round lamps in a row; a soft light runs along them. Each is a disc that faces the viewer. */
export function bulbs(list: readonly Bulb[], t: Clock) {
  const g = new THREE.PlaneGeometry(2, 2), m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: { t },
    vertexShader: 'uniform float t; attribute float turn; varying vec3 c; varying vec2 q; void main(){ float k = pow(.5 + .5 * cos(6.2832 * (turn - t * .22)), 4.), r = instanceMatrix[0][0]; q = position.xy; c = mix(instanceColor * .6, instanceColor * .7 + .45, k); vec4 v = viewMatrix * vec4(instanceMatrix[3].xyz, 1.); v.xyz += vec3(q * r * (.85 + .3 * k), r); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying vec3 c; varying vec2 q; void main(){ float d = length(q); if (d > 1.) discard; gl_FragColor = vec4(mix(c + .3, c, smoothstep(.1, .8, d)), 1.);\n#include <colorspace_fragment>\n}',
  }), list.length), M = new THREE.Matrix4(), c = new THREE.Color();
  list.forEach((b, i) => { m.setMatrixAt(i, M.makeScale(b.r, b.r, b.r).setPosition(b.x, b.y, b.z)); m.setColorAt(i, c.set(b.color)); }); g.setAttribute('turn', new THREE.InstancedBufferAttribute(new Float32Array(list.map((b) => b.turn)), 1)); m.frustumCulled = false; return m;
}
/** Turns a batch of shapes into something that shines. */
export function shine(b: Batch, m: THREE.Material) { const x = still(b.mesh()); (x.material as THREE.Material).dispose(); x.material = m; return x; }
