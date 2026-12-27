import * as THREE from 'three';
import { Batch } from '../../kit';
import type { Shape } from '../../solid';
import { Graded } from '../grade';
import { Haze, type Bulb, type Flag, type Screen } from './light';

/** Colours of the evening: dark ground, pale houses, and five colours of light. */
export const N = {
  ground: '#434a99', groundDark: '#383e88', road: '#262b66', square: '#2e347a', deep: '#2b2f6b', ink: '#1d2050', slate: '#5a60b4', haze: '#8d90dc', pale: '#e9e7ff', paleDark: '#c5c4f3',
  cyan: '#38f1ec', magenta: '#ff4f9f', yellow: '#ffe45e', white: '#ffffff', amber: '#ffc67d', violet: '#9d80ff', court: '#d5dbff', field: '#5b53b8', gold: '#ffc02e', leaf: '#2fae92', leafLight: '#56cfa2', wood: '#d79a6b',
};
type V3 = [number, number, number];
/** `to` = the mesh a part goes into: `props` and `extra` (left out on weak devices) are lit by the sky, `glow` shines and is seen again in the wet ground, `lamp` only shines, as does `spark` (left out on weak devices), `glass` is seen through, `flat` is painted on the ground. */
export interface Put { rx?: number; ry?: number; rz?: number; s?: number | V3; shade?: number; /** a small piece of something big, see Graded */ whole?: boolean; to?: 'props' | 'extra' | 'glow' | 'lamp' | 'spark' | 'glass' | 'flat' }
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();

/** One building with its own axes: `+z` is its front, `y` = 0 the ground. */
export class Site {
  constructor(readonly c: City, readonly m: THREE.Matrix4) {}
  add(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) {
    const k = o.s ?? 1, to = o.to ?? 'props'; M.compose(P.set(x, y, z), Q.setFromEuler(E.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), typeof k === 'number' ? S.set(k, k, k) : S.set(...k));
    const part = g.clone().applyMatrix4(M).applyMatrix4(this.m), look = { shade: o.shade ?? (to === 'props' || to === 'extra' ? 0.12 : 0) }; if (o.whole) this.c.props.whole(part, color, 0, 0, 0, look); else this.c[to].add(part, color, 0, 0, 0, look); return this;
  }
  /** Shines. */
  lit(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, o: Put = {}) { return this.add(g, color, x, y, z, { to: 'glow', ...o }); }
  halo(x: number, y: number, z: number, r: number, color: string, k = 1, tall = 1) { const p = this.out(x, y, z); this.c.haze.halo(p.x, p.y, p.z, r, color, k, tall); return this; }
  sub(x: number, y: number, z: number, ry = 0, rx = 0) { return new Site(this.c, this.m.clone().multiply(new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationX(rx)).setPosition(x, y, z))); }
  /** The same point on the island. */
  out(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
}
/** Everything that stands still, sorted by the way it is lit. */
export class City {
  readonly flat = new Batch(); /** small pieces of `props` */ readonly fine = new Batch(); readonly props = new Graded(this.fine, 2.2); readonly extra = new Batch(); readonly glow = new Batch(); readonly lamp = new Batch(); readonly spark = new Batch(); readonly glass = new Batch(); readonly haze = new Haze();
  readonly screens: Screen[] = []; readonly flags: Flag[] = []; readonly bulbs: Bulb[] = []; readonly shapes: Shape[] = [];
  site(x = 0, z = 0, a = 0, y = 0) { return new Site(this, new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z)); }
  post(x: number, z: number, r: number, y1: number, y0 = 0) { this.shapes.push({ k: 'post', x, z, r, y0, y1 }); }
  block(x0: number, x1: number, z0: number, z1: number, y1: number, y0 = 0) { this.shapes.push({ k: 'box', x0, x1, y0, y1, z0, z1 }); }
}
