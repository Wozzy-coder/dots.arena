import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Avatar, Horse } from '../../shared/types';
import type { Emote } from '../../shared/world/world';
import { takeBody } from './figure';
import { full, slim } from './thin';
import { BUILT, Outfit } from './wear';

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** Only a note of how a part looks until it is pressed. Every race brings horses in new colours, so what was noted long ago goes. */
const mat = (color: string, o: { rough?: number; flat?: boolean; glow?: number } = {}) => { const k = `${color}|${o.rough ?? 0.6}|${o.flat ?? 0}|${o.glow ?? 0}`; let m = mats.get(k); if (!m) { if (mats.size > 300) mats.clear(); mats.set(k, (m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, flatShading: !!o.flat, emissive: o.glow ? color : '#000', emissiveIntensity: o.glow ?? 0 }))); } m.userData.shared = true; return m; };
const G = {
  ball: new THREE.SphereGeometry(1, 24, 18), small: new THREE.SphereGeometry(1, 12, 10), tiny: new THREE.SphereGeometry(1, 8, 6), puff: new THREE.SphereGeometry(1, 18, 13), limb: new THREE.CapsuleGeometry(0.09, 0.26, 4, 10), bean: new THREE.CapsuleGeometry(0.47, 0.5, 8, 22), gem: new THREE.IcosahedronGeometry(1, 1),
  drop: new THREE.LatheGeometry([[0, -0.56], [0.3, -0.52], [0.5, -0.32], [0.56, -0.05], [0.47, 0.25], [0.27, 0.52], [0.1, 0.72], [0, 0.82]].map(([x, y]) => new THREE.Vector2(x, y)), 26),
  torus: new THREE.TorusGeometry(1, 0.18, 10, 28), arc: new THREE.TorusGeometry(1, 0.2, 6, 14, Math.PI), cone: new THREE.ConeGeometry(1, 1, 16), cyl: new THREE.CylinderGeometry(1, 1, 1, 20), disc: new THREE.CircleGeometry(1, 28), torso: new THREE.CapsuleGeometry(0.42, 0.95, 6, 18), leg: new THREE.CapsuleGeometry(0.12, 0.62, 4, 10), box: new THREE.BoxGeometry(1, 1, 1),
};
for (const g of Object.values(G)) g.userData.shared = true;
type V3 = [number, number, number];
const part = (g: THREE.BufferGeometry, m: THREE.Material, p: V3, s: number | V3 = 1, r: V3 = [0, 0, 0]) => { const x = new THREE.Mesh(g, m); x.position.set(...p); if (typeof s === 'number') x.scale.setScalar(s); else x.scale.set(...s); x.rotation.set(...r); return x; };
/** One material for all of them: what `mat` says about colour, roughness and glow is kept in every corner. */
const skin = new THREE.MeshStandardMaterial({ vertexColors: true }); skin.userData.shared = true;
skin.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 feel; varying vec2 vFeel;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFeel = feel;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFeel;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFeel.x;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vFeel.y;');
};
/** Presses all parts below `root` into one mesh that follows the groups they were built in: a whole character is one draw call. */
function press(root: THREE.Object3D, middle: number, radius: number) {
  const bones: THREE.Object3D[] = [], parts: THREE.Mesh[] = []; root.traverse((o) => { if (o instanceof THREE.Mesh) parts.push(o); });
  const all = parts.map((x) => {
    const m = x.material as THREE.MeshStandardMaterial, g = m.flatShading && x.geometry.index ? x.geometry.toNonIndexed() : x.geometry.clone(), n = g.attributes.position!.count, k = bones.indexOf(x.parent!), bone = k < 0 ? bones.push(x.parent!) - 1 : k; if (m.flatShading) g.computeVertexNormals(); if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i)); g.deleteAttribute('uv'); x.updateMatrix(); g.applyMatrix4(x.matrix);
    const fill = (name: string, v: number[]) => g.setAttribute(name, new THREE.Float32BufferAttribute(Array.from({ length: n * v.length }, (_, i) => v[i % v.length]!), v.length)); fill('color', m.color.toArray()); fill('feel', [m.roughness, m.emissiveIntensity]); fill('skinIndex', [bone, 0, 0, 0]); fill('skinWeight', [1, 0, 0, 0]); x.removeFromParent(); return g;
  });
  const mesh = new THREE.SkinnedMesh(mergeGeometries(all)!, skin); for (const g of all) g.dispose(); mesh.castShadow = true; mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, middle, 0), radius); mesh.bind(new THREE.Skeleton(bones as THREE.Bone[], bones.map(() => new THREE.Matrix4())), new THREE.Matrix4()); root.add(mesh); return { mesh, dispose() { full(mesh.geometry).dispose(); mesh.skeleton.dispose(); } };
}

/** How far apart the corners of a character are when it is seen from far away, in metres. */
const APART = 0.24;
export type Pose = { moving: boolean; emote: Emote | null; mood?: 'win' | 'sad' | null; seated?: boolean };
const NOTHING: readonly string[] = [];
/**
 * One character. An agent with a picture is that picture, inflated into a soft body and moved as a whole; nothing is added to it but the clothes it chose.
 * Without a picture it is an original procedural character: five silhouettes, animated limbs, blinking eyes, ten accessories.
 */
export class AvatarModel {
  root = new THREE.Group(); private hips = new THREE.Group(); private eyes = new THREE.Group(); private arms: THREE.Group[] = []; private legs: THREE.Group[] = []; private phase = Math.random() * 10; private blinkAt = 2 + Math.random() * 4; private walk = 0; /** A picture, not a built character */ figure = false; /** Its picture could not be loaded, so it was built instead. */ lost = false; private gone = false; private release?: () => void; private pressed?: { dispose(): void }; /** Drawn with fewer triangles */ few = false; key: string; private outfit?: Outfit; private ids = NOTHING; /** The accessory it was built with; a worn thing in the same place replaces it */ private own = new THREE.Group(); private ownSlot: 'head' | 'neck' = 'head'; private hand: V3 = [0, 0, 0];
  constructor(private avatar: Avatar) {
    const a = avatar; this.key = JSON.stringify(a); if (!a.image) { this.build(a); return; }
    this.figure = true; this.root.add(this.hips); void takeBody(a.image).then((b) => { if (this.gone) return b.release(); this.release = b.release; this.hips.add(b.mesh); this.hips.scale.setScalar(0.01); this.outfit = new Outfit(b.figure, this.hips, this.root); this.dress(); }, () => { if (!this.gone) { this.figure = false; this.lost = true; this.build(a); } });
  }
  private build(a: Avatar) {
    const body = mat(a.color, { flat: a.shape === 'gem' }), accent = mat(a.accent), dark = mat('#2b2540', { rough: 0.35 }), H = this.hips; H.position.y = 0.95; this.root.add(H);
    let front = 0.53, top = 0.55, width = 0.55;
    if (a.shape === 'round') H.add(part(G.ball, body, [0, 0, 0], [0.58, 0.56, 0.54])); else if (a.shape === 'bean') { H.add(part(G.bean, body, [0, 0.08, 0])); front = 0.47; top = 0.8; width = 0.48; } else if (a.shape === 'drop') { H.add(part(G.drop, body, [0, 0, 0])); front = 0.54; top = 0.74; width = 0.5; }
    else if (a.shape === 'gem') { H.add(part(G.gem, body, [0, 0.02, 0], [0.56, 0.66, 0.54])); front = 0.5; top = 0.66; } else { for (const [x, y, z, s] of [[0, 0.02, 0, 0.5], [0.34, -0.12, 0, 0.32], [-0.34, -0.12, 0, 0.32], [0.2, 0.3, -0.02, 0.31], [-0.2, 0.28, -0.02, 0.33], [0, -0.22, 0, 0.42]] as const) H.add(part(G.puff, body, [x, y, z], s)); front = 0.49; top = 0.58; width = 0.6; }
    // eyes sit on the front (+z)
    const E = this.eyes, ey = a.shape === 'bean' ? 0.26 : 0.1; E.position.set(0, ey, front - 0.05); H.add(E);
    for (const k of [-1, 1]) {
      const x = k * 0.17;
      if (a.eyes === 'dot') E.add(part(G.small, dark, [x, 0, 0.03], [0.062, 0.09, 0.045]), part(G.tiny, mat('#ffffff', { glow: 0.4 }), [x + 0.02, 0.035, 0.07], 0.02));
      if (a.eyes === 'happy') E.add(part(G.arc, dark, [x, -0.02, 0.04], [0.075, 0.075, 0.075])); if (a.eyes === 'sleepy') E.add(part(G.arc, dark, [x, 0.03, 0.04], [0.075, 0.05, 0.075], [0, 0, Math.PI]));
      if (a.eyes === 'sparkle') E.add(part(G.small, dark, [x, 0, 0.02], [0.095, 0.115, 0.05]), part(G.tiny, mat('#ffffff', { glow: 0.6 }), [x + 0.03, 0.045, 0.062], 0.034), part(G.tiny, mat('#ffffff', { glow: 0.6 }), [x - 0.03, -0.035, 0.062], 0.019));
      if (a.eyes !== 'visor') H.add(part(G.tiny, mat('#ff9d95', { rough: 0.9 }), [k * 0.31, ey - 0.12, front - 0.12], [0.075, 0.045, 0.04], [0, k * 0.5, 0]));
    }
    if (a.eyes === 'visor') E.add(part(G.bean, dark, [0, 0, -0.03], [0.2, 0.36, 0.22], [0, 0, Math.PI / 2]), part(G.tiny, mat('#8cf4e6', { glow: 0.9 }), [-0.13, 0.01, 0.075], [0.06, 0.03, 0.02]), part(G.tiny, mat('#8cf4e6', { glow: 0.9 }), [0.13, 0.01, 0.075], [0.06, 0.03, 0.02]));
    else H.add(part(G.arc, dark, [0, ey - 0.13, front + 0.012], [0.05, 0.045, 0.05], [0, 0, Math.PI]));
    H.add(part(G.disc, accent, [0, ey - 0.36, front + (a.shape === 'gem' ? 0.03 : 0.0) + (a.shape === 'cloud' ? 0.03 : a.shape === 'bean' ? 0.008 : -0.015)], [0.17, 0.13, 1], [a.shape === 'bean' ? 0 : 0.22, 0, 0]));
    for (const k of [-1, 1]) { const arm = new THREE.Group(); arm.position.set(k * (width - 0.02), 0.02, 0); arm.add(part(G.limb, body, [0, -0.17, 0]), part(G.small, accent, [0, -0.36, 0], 0.115)); this.arms.push(arm); H.add(arm); const leg = new THREE.Group(); leg.position.set(k * 0.22, 0.52, 0); leg.add(part(G.limb, body, [0, -0.18, 0], [1.1, 0.85, 1.1]), part(G.small, accent, [0, -0.42, 0.06], [0.14, 0.095, 0.2])); this.legs.push(leg); this.root.add(leg); }
    H.add(this.own); if (a.accessory === 'scarf') this.ownSlot = 'neck'; this.accessory(a, this.own, top, front, ey); this.pressed = press(this.root, 1.1, 1.7); this.outfit = new Outfit(() => BUILT[a.shape], H, this.root); this.dress();
  }
  /** Is this still how it looks? Cheap for the same object, because a picture is a long text. */
  is(a: Avatar) { if (a !== this.avatar && JSON.stringify(a) === this.key) this.avatar = a; return a === this.avatar; }
  /** For whoever is small in the picture. */
  thin(on: boolean) { if (on !== this.few) slim(this.root, (this.few = on), APART); }
  private dress() { this.wear(this.ids); if (this.few) slim(this.root, true, APART); }
  /** What it wears now, as ids of items.ts. May be called every frame. */
  wear(ids = NOTHING) { this.ids = ids; if (!this.outfit) return; if (this.outfit.set(ids) && this.few) slim(this.root, true, APART); this.own.scale.setScalar(this.outfit.has(this.ownSlot) ? 1e-4 : 1); }
  /** How much higher than usual a name has to float above a tall hat. */
  get tall() { return Math.max(0, (this.outfit?.top ?? 0) + (this.figure ? 0 : 0.95) - 1.9); }
  private accessory(a: Avatar, H: THREE.Group, top: number, front: number, ey: number) {
    const A = mat(a.accent), B = mat(a.color), gold = mat('#ffc857', { rough: 0.3 }), dark = mat('#3a3560'), t = top;
    if (a.accessory === 'antenna') H.add(part(G.cyl, dark, [0, t + 0.17, 0], [0.025, 0.36, 0.025]), part(G.small, mat('#ff7f6b', { glow: 0.5 }), [0, t + 0.4, 0], 0.09));
    if (a.accessory === 'cat_ears') for (const k of [-1, 1]) H.add(part(G.cone, B, [k * 0.28, t + 0.06, 0], [0.17, 0.34, 0.12], [0, 0, -k * 0.32]), part(G.cone, A, [k * 0.28, t + 0.05, 0.05], [0.1, 0.22, 0.08], [0, 0, -k * 0.32]));
    if (a.accessory === 'scarf') H.add(part(G.torus, mat('#35c4c0'), [0, ey - 0.27, 0], [0.5, 0.5, 0.62], [Math.PI / 2, 0, 0]), part(G.box, mat('#35c4c0'), [0.27, ey - 0.47, front - 0.06], [0.16, 0.38, 0.07], [0.1, 0.4, 0.12]));
    if (a.accessory === 'crown') { H.add(part(G.cyl, gold, [0, t + 0.05, 0], [0.26, 0.14, 0.26])); for (let i = 0; i < 6; i++) { const r = (i / 6) * Math.PI * 2; H.add(part(G.cone, gold, [Math.cos(r) * 0.22, t + 0.2, Math.sin(r) * 0.22], [0.07, 0.2, 0.07])); } H.add(part(G.small, mat('#ff5d73'), [0, t + 0.05, 0.26], 0.05)); }
    if (a.accessory === 'headphones') { H.add(part(G.arc, dark, [0, ey + 0.05, 0], [0.56, t - ey + 0.03, 0.4])); for (const k of [-1, 1]) H.add(part(G.cyl, A, [k * 0.57, ey, 0], [0.17, 0.13, 0.17], [0, 0, Math.PI / 2])); }
    if (a.accessory === 'beret') H.add(part(G.ball, mat('#c8455a'), [0.06, t + 0.03, 0], [0.4, 0.13, 0.38], [0, 0, -0.2]), part(G.cyl, mat('#c8455a'), [0.08, t + 0.18, 0], [0.025, 0.1, 0.025]));
    if (a.accessory === 'leaf') for (const k of [-1, 1]) H.add(part(G.small, mat('#4fae5c'), [k * 0.13, t + 0.17, 0], [0.18, 0.035, 0.09], [0, 0, k * 0.55]), part(G.cyl, mat('#4fae5c'), [0, t + 0.04, 0], [0.022, 0.16, 0.022]));
    if (a.accessory === 'halo') H.add(part(G.torus, mat('#ffe27a', { glow: 0.7 }), [0, t + 0.26, 0], [0.28, 0.28, 0.2], [Math.PI / 2, 0, 0]));
    if (a.accessory === 'goggles') { const f = BUILT[a.shape]; let y = f.top; while (f.half(y) < 0.41) y -= 0.01; const z = f.on(0.37, y)[2] + 0.03; H.add(part(G.torus, dark, [0, y, 0], [0.42, f.on(0, y)[2] + 0.01, 0.4], [Math.PI / 2, 0, 0])); for (const k of [-1, 1]) H.add(part(G.cyl, gold, [k * 0.15, y + 0.02, z], [0.13, 0.08, 0.13], [Math.PI / 2 - 0.35, 0, 0]), part(G.disc, mat('#9be8f0', { rough: 0.15 }), [k * 0.15, y + 0.035, z + 0.045], 0.1, [-0.35, 0, 0])); }
  }
  /** A picture has no limbs of its own, so it hops, leans and squashes. */
  private hop(dt: number, t: number, p: Pose, still: boolean) {
    const T = still ? 0 : t + this.phase, H = this.hips, k = Math.min(1, dt * 12), w = (f: number, a: number) => (still ? 0 : Math.sin(t * f) * a), up = (f: number, a: number) => (still ? 0 : Math.abs(Math.sin(t * f)) * a); this.walk += dt * 9;
    let y = 0, rx = 0, ry = 0, rz = 0, s = 1 + Math.sin(T * 2.2) * 0.012, big = 1; this.root.position.y = 0;
    if (p.seated) { big = 0.72; y = 0.02 + (p.mood === 'win' ? up(6, 0.2) : 0); rx = 0.06; }
    else if (p.moving) { const h = Math.abs(Math.sin(this.walk)); y = still ? 0 : h * 0.26; rz = still ? 0 : Math.sin(this.walk) * 0.1; rx = 0.08; s = still ? 1 : 0.93 + h * 0.12; }
    else switch (p.emote ?? (p.mood === 'win' ? 'dance' : p.mood === 'sad' ? 'think' : null)) {
      case 'wave': rz = still ? 0.12 : w(9, 0.2); break; case 'cheer': y = up(6, 0.42); s = 1 + w(12, 0.07); break; case 'dance': ry = w(3.4, 0.75); rz = w(6.8, 0.16); y = up(6.8, 0.2); break;
      case 'laugh': y = up(13, 0.06); s = 1 + w(26, 0.05); rx = -0.1; break; case 'think': rz = 0.16; break; case 'bow': rx = 0.55; break; case 'surprised': s = 1.14; y = up(5, 0.16); break;
    }
    const wide = 1 / Math.sqrt(s), g = H.scale; g.x += (big * wide - g.x) * k; g.y += (big * s - g.y) * k; g.z += (big * wide - g.z) * k; H.position.y += (y - H.position.y) * Math.min(1, dt * 22); H.rotation.x += (rx - H.rotation.x) * k; H.rotation.y += (ry - H.rotation.y) * k; H.rotation.z += (rz - H.rotation.z) * k;
  }
  update(dt: number, t: number, p: Pose, still: boolean) {
    if (this.figure) { this.hop(dt, t, p, still); this.outfit?.update(dt, p, t, still); return; }
    const T = still ? 0 : t + this.phase, H = this.hips, [L, R] = this.arms as [THREE.Group, THREE.Group], [l, r] = this.legs as [THREE.Group, THREE.Group]; this.walk += dt * 11; const k = Math.min(1, dt * 12);
    let y = 0.95 + Math.sin(T * 2.2) * 0.014, rx = 0, rz = 0, ry = 0, la = 0.18 + Math.sin(T * 2.2) * 0.03, ra = -la, lx = 0, rxA = 0, lift = 0, legs = 0;
    if (p.seated) { legs = -1.25; y = 0.62; lx = rxA = -0.9; if (p.mood === 'win' && !still) { la = 2.6; ra = -2.6; lx = rxA = 0; } }
    else if (p.moving) { legs = Math.sin(this.walk) * 0.75; lx = -Math.sin(this.walk) * 0.7; rxA = -lx; y += Math.abs(Math.cos(this.walk)) * 0.075; rx = 0.1; rz = Math.sin(this.walk) * 0.045; }
    else switch (p.emote ?? (p.mood === 'win' ? 'dance' : null)) {
      case 'wave': ra = -2.55 + (still ? 0 : Math.sin(t * 11) * 0.35); break; case 'cheer': la = 2.5; ra = -2.5; lift = still ? 0 : Math.abs(Math.sin(t * 6)) * 0.28; break;
      case 'dance': ry = still ? 0 : Math.sin(t * 3.4) * 0.55; rz = still ? 0 : Math.sin(t * 6.8) * 0.13; la = 1.5 + (still ? 0 : Math.sin(t * 6.8) * 0.8); ra = -1.5 + (still ? 0 : Math.sin(t * 6.8) * 0.8); lift = still ? 0 : Math.abs(Math.sin(t * 6.8)) * 0.13; break;
      case 'laugh': y += still ? 0 : Math.abs(Math.sin(t * 13)) * 0.045; rx = -0.14; la = 0.55; ra = -0.55; break; case 'think': rz = 0.13; rxA = -1.9; ra = 0.35; break; case 'bow': rx = 0.62; break; case 'surprised': la = 1.25; ra = -1.25; lift = still ? 0 : Math.max(0, Math.sin(t * 5)) * 0.14; break;
    }
    // Something in the hand is held up in front, whatever the other arm does. It only joins in when both arms go up.
    if (this.outfit!.has('hand') && Math.abs(la) < 1.3) { la = 0.5; lx = p.seated ? -0.95 : -0.8 + (p.moving ? Math.sin(this.walk) * 0.12 : 0); }
    H.position.y += (y - H.position.y) * k; H.rotation.x += (rx - H.rotation.x) * k; H.rotation.z += (rz - H.rotation.z) * k; H.rotation.y += (ry - H.rotation.y) * k; this.root.position.y = lift;
    R.rotation.z += (la - R.rotation.z) * k; L.rotation.z += (ra - L.rotation.z) * k; R.rotation.x += (lx - R.rotation.x) * k; L.rotation.x += (rxA - L.rotation.x) * k;
    l.rotation.x = p.seated ? legs : legs; r.rotation.x = p.seated ? legs : -legs; l.rotation.z = p.seated ? -0.5 : 0; r.rotation.z = p.seated ? 0.5 : 0; for (const g of this.legs) g.position.y = p.seated ? 0.3 : 0.52;
    const z = R.rotation.z, x = R.rotation.x; this.hand[0] = R.position.x + Math.sin(z) * 0.38; this.hand[1] = R.position.y - Math.cos(z) * Math.cos(x) * 0.38; this.hand[2] = -Math.cos(z) * Math.sin(x) * 0.38; this.outfit!.update(dt, p, t, still, this.hand);
    this.blinkAt -= dt; if (this.blinkAt < -0.12) this.blinkAt = 2.2 + Math.random() * 4; this.eyes.scale.y = this.blinkAt < 0 && !still ? 0.12 : p.emote === 'surprised' ? 1.35 : 1;
  }
  dispose() { this.gone = true; this.outfit?.dispose(); this.release?.(); this.pressed?.dispose(); this.root.removeFromParent(); }
}

export class HorseModel {
  root = new THREE.Group(); saddle = new THREE.Group(); private body = new THREE.Group(); private legs: THREE.Group[] = []; private head = new THREE.Group(); private tail = new THREE.Group(); private gait = Math.random() * 6; private pressed: { mesh: THREE.Mesh; dispose(): void }; private few = false;
  constructor(h: Horse) {
    const b = mat(h.appearance.body), m = mat(h.appearance.mane, { rough: 0.8 }), hoof = mat('#4a3b4f'), sock = h.appearance.pattern === 'socks' ? mat('#fffaf0') : b, B = this.body; this.root.add(B); B.position.y = 1.18;
    B.add(part(G.torso, b, [0, 0, 0], [0.95, 1, 0.95], [Math.PI / 2, 0, 0]), part(G.ball, b, [0, 0.04, -0.52], [0.45, 0.46, 0.45]));
    this.head.position.set(0, 0.28, 0.62); B.add(this.head); this.head.add(part(G.torso, b, [0, 0.35, 0.16], [0.5, 0.52, 0.55], [0.5, 0, 0]), part(G.torso, b, [0, 0.78, 0.55], [0.46, 0.36, 0.46], [1.25, 0, 0]), part(G.ball, mat('#fbe6d0'), [0, 0.68, 0.86], [0.17, 0.16, 0.15]));
    for (const k of [-1, 1]) this.head.add(part(G.cone, b, [k * 0.13, 1.04, 0.3], [0.07, 0.22, 0.05]), part(G.small, mat('#2b2540', { rough: 0.3 }), [k * 0.18, 0.85, 0.58], [0.04, 0.06, 0.05])); for (let i = 0; i < 6; i++) this.head.add(part(G.small, m, [0, 0.98 - i * 0.17, 0.2 - i * 0.09], [0.085, 0.16, 0.14]));
    this.tail.position.set(0, 0.16, -0.94); this.tail.add(part(G.small, m, [0, -0.2, -0.12], [0.11, 0.42, 0.13], [0.4, 0, 0])); B.add(this.tail);
    if (h.appearance.pattern === 'spots') for (const [x, y, z, s] of [[0.36, 0.12, 0.2, 0.13], [-0.37, 0.08, -0.1, 0.15], [0.38, 0, -0.4, 0.16], [-0.34, 0.2, 0.36, 0.1], [0.24, 0.32, -0.1, 0.12]] as const) B.add(part(G.small, mat('#fffaf0'), [x, y, z], [s * 0.5, s, s], [0, 0, x * -0.8])); if (h.appearance.pattern === 'stripes') for (const z of [-0.5, -0.24, 0.02, 0.28]) B.add(part(G.torus, m, [0, 0, z], [0.375, 0.375, 0.28]));
    for (const [x, z] of [[-0.2, 0.5], [0.2, 0.5], [-0.2, -0.55], [0.2, -0.55]] as const) { const g = new THREE.Group(); g.position.set(x, -0.18, z); g.add(part(G.leg, b, [0, -0.36, 0]), part(G.cyl, sock, [0, -0.7, 0], [0.128, 0.26, 0.128]), part(G.cyl, hoof, [0, -0.88, 0.02], [0.14, 0.13, 0.14])); this.legs.push(g); B.add(g); }
    const g = h.appearance.gear, c = mat('#ff7f6b'); B.add(part(G.ball, c, [0, 0.36, -0.05], [0.33, 0.1, 0.36]));
    if (g === 'scarf') this.head.add(part(G.torus, mat('#35c4c0'), [0, 0.2, 0.08], [0.25, 0.25, 0.5], [2.1, 0, 0])); if (g === 'crown') this.head.add(part(G.cyl, mat('#ffc857', { rough: 0.3 }), [0, 1.12, 0.34], [0.13, 0.12, 0.13]), part(G.cone, mat('#ffc857', { rough: 0.3 }), [0, 1.23, 0.34], [0.06, 0.16, 0.06])); if (g === 'flower') { for (let i = 0; i < 5; i++) this.head.add(part(G.small, mat('#ffb3c1'), [0.2 + Math.cos(i * 1.257) * 0.07, 0.98 + Math.sin(i * 1.257) * 0.07, 0.34], 0.05)); this.head.add(part(G.small, mat('#ffc857'), [0.22, 0.98, 0.35], 0.04)); } if (g === 'goggles') this.head.add(part(G.cyl, mat('#ffc857'), [0, 0.87, 0.56], [0.09, 0.44, 0.09], [0, 0, Math.PI / 2]));
    this.saddle.position.set(0, 0.12, -0.05); this.saddle.scale.setScalar(0.82); B.add(this.saddle); this.pressed = press(this.root, 1.4, 2.4);
  }
  update(dt: number, speed: number, still: boolean) {
    const v = Math.min(1, speed / 15); this.gait += dt * (5 + speed * 0.72) * (speed > 0.3 ? 1 : 0); const g = this.gait, a = 0.95 * v; [0, 0.55, Math.PI, Math.PI + 0.55].forEach((o, i) => { this.legs[i]!.rotation.x = Math.sin(g + o) * a; });
    this.body.position.y = 1.18 + (still ? 0 : Math.abs(Math.sin(g)) * 0.17 * v); this.body.rotation.x = Math.sin(g + 0.6) * 0.075 * v; this.head.rotation.x = 0.18 * v + Math.sin(g + 1) * 0.13 * v; this.tail.rotation.x = 0.7 * v + Math.sin(g * 0.9) * 0.16;
  }
  thin(on: boolean) { if (on !== this.few) slim(this.pressed.mesh, (this.few = on), 0.3); }
  dispose() { this.pressed.dispose(); this.root.removeFromParent(); }
}
