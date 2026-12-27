import * as THREE from 'three';
import type { IslandDef, VenueId } from '../../shared/world/terrain';
import type { Solids } from './solid';

/** `free` = a spot the visitor has moved the camera to. */
export type CamMode = 'home' | 'free' | VenueId | `agent:${string}`;
/** Told when the visitor moves the camera away from the place or the agent it was at. */
export interface CameraEvents { onFree: () => void }
/** How a followed agent is seen: from outside, from right behind, or through its own eyes. */
export type Look = 'orbit' | 'behind' | 'eyes';
export interface Shot { x: number; y: number; z: number; theta: number; phi: number; r: number }
/** A camera position for every venue the island has no own one for: from the side people come from. */
export function defaultShots(def: IslandDef): Record<string, Shot> {
  const out: Record<string, Shot> = { home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: def.waterR * 2.16 } };
  for (const v of def.venues) { const boards = v.ground?.kind === 'boards', track = v.ground?.kind === 'track', dx = v.entry.x - v.center.x, dz = v.entry.z - v.center.z; out[v.id] = { x: v.center.x, y: boards || track ? 0 : 1, z: v.center.z, theta: boards || track || Math.hypot(dx, dz) < 1 ? 0 : Math.atan2(dx, dz), phi: boards ? 0.5 : track ? 0.92 : 1.08, r: v.kind === 'room' ? 15 : track ? 64 : Math.max(20, v.radius * 2.3) }; }
  return out;
}
const from = (c: Shot, v: THREE.Vector3) => v.set(c.x + c.r * Math.sin(c.phi) * Math.sin(c.theta), c.y + c.r * Math.cos(c.phi), c.z + c.r * Math.sin(c.phi) * Math.cos(c.theta));
const turn = (a: number, to: number, k: number) => a + Math.atan2(Math.sin(to - a), Math.cos(to - a)) * k;

/** One camera, many shots. Every mode only moves the camera; the world keeps running. */
export class Rig {
  camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900); mode: CamMode = 'home'; look: Look = 'orbit'; overhead = false; fov = 34; private eye = { x: 0, y: 2, z: 0, h: 0, on: false }; /** Camera positions of the island on show, and what stands in the way there. */
  shots: Record<string, Shot> = { home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: 134 } }; solids: Solids | null = null; cur: Shot = { ...this.shots.home!, r: 175, phi: 0.75 }; /** Where the camera will come to rest, and how far that is from what it looks at. An island finds it at the camera, see `nearby`. */ goal = { at: (this.camera.userData.goal = new THREE.Vector3()) as THREE.Vector3, r: 175 }; still = false; aspect = 1; private u = { theta: 0, phi: 0, zoom: 1 }; private touched = -1e9; private drift = 0; private settle = 0; /** exactly this position, for checking an island from any side */ fixed: Partial<Shot> | null = null; private own: Shot | null = null; /** how far from the middle of the island the visitor can move it */ reach = 57;
  set(m: CamMode) { if (m === 'free') { if (!this.own) this.loosen(); return; } this.fixed = null; this.own = null; this.mode = m; this.u = { theta: 0, phi: 0, zoom: 1 }; this.settle = 0; this.drift = 0; }
  /** Another island: arrive from above instead of flying across the sea. */
  arrive() { if (this.own) this.own = { ...this.shots.home! }; const s = this.own ?? this.shots[this.mode] ?? this.shots.home!; Object.assign(this.cur, s, { r: s.r * 1.35, phi: Math.max(0.12, s.phi * 0.72) }); this.eye.on = false; this.settle = 0; this.drift = 0; }
  /** Remembers where the camera is going. */
  head(c = this.own ?? this.shots[this.mode] ?? this.shots.home!) { from(c, this.goal.at); this.goal.r = c.r; }
  orbit(dx: number, dy: number) { const o = this.own; if (o) { o.theta -= dx; o.phi = Math.max(0.04, Math.min(1.47, o.phi - dy)); } else { this.u.theta -= dx; this.u.phi -= dy; } this.touched = performance.now(); }
  zoom(k: number) { const o = this.own; if (o) o.r = Math.max(6, Math.min(Math.max(o.r, this.shots.home!.r * 2), o.r * k)); else this.u.zoom = Math.max(0.3, Math.min(1.9, this.u.zoom * k)); this.touched = performance.now(); }
  /** Where on the ground the visitor has put it. */
  get spot() { return this.own ?? this.cur; }
  /** Lets go of the place or the agent: from here on the camera stays where the visitor puts it. */
  private loosen() { const c = this.cur; this.own = { x: c.x, y: Math.max(0, Math.min(1, c.y)), z: c.z, theta: c.theta, phi: Math.max(0.3, Math.min(1.35, this.overhead ? 0.95 : c.phi)), r: Math.max(9, c.r / (this.overhead ? 1.1 : 1)) }; this.fixed = null; this.mode = 'free'; this.u = { theta: 0, phi: 0, zoom: 1 }; this.drift = 0; this.settle = 1; return this.own; }
  /** The length of one pixel on the ground, near the point the camera looks at. */
  private pixel(h: number) { return (2 * this.cur.r * Math.tan((this.camera.fov * Math.PI) / 360)) / h; }
  /** Moves the point the camera looks at along the ground, as if the picture (`h` pixels high) were pulled. It stays on the island. */
  slide(dx: number, dy: number, h: number, held: boolean) {
    const o = this.own ?? this.loosen(), c = this.cur, m = this.pixel(h), f = (dy * m) / Math.max(0.35, Math.cos(c.phi)), s = Math.sin(c.theta), k = Math.cos(c.theta); this.put(o.x - dx * m * k - f * s, o.z + dx * m * s - f * k, held);
  }
  private put(x: number, z: number, held: boolean) { const o = this.own!, d = Math.hypot(x, z), far = Math.min(1, Math.max(this.reach, Math.hypot(o.x, o.z)) / (d || 1)), nx = x * far, nz = z * far; if (held) { this.cur.x += nx - o.x; this.cur.z += nz - o.z; } o.x = nx; o.z = nz; }
  /** Glides to a spot on the ground and comes closer. */
  visit(x: number, z: number) { if (!this.own) this.loosen(); this.put(x, z, false); this.zoom(0.6); }
  /** Zooms while the ground under a point of the screen (pixels from the middle) stays under it. */
  zoomAt(k: number, dx: number, dy: number, h: number) { const o = this.own!, was = o.r; this.zoom(k); const q = o.r / was; this.slide(-dx * (1 - q), -dy * (1 - q), h, true); this.cur.r *= q; }
  /** Head position and heading of the followed agent, for the view through its eyes. */
  through(dt: number, p: { x: number; y: number; z: number; h: number }) {
    const e = this.eye, k = this.still || !e.on ? 1 : 1 - Math.exp(-dt * 16), t = this.still || !e.on ? 1 : 1 - Math.exp(-dt * 7); e.on = true; e.x += (p.x - e.x) * k; e.y += (p.y - e.y) * k; e.z += (p.z - e.z) * k; e.h = turn(e.h, p.h, t);
    const h = e.h + this.u.theta, up = Math.max(-0.9, Math.min(0.9, this.u.phi)) - 0.06, c = this.camera; c.position.set(e.x, e.y, e.z); c.up.set(0, 1, 0); c.lookAt(e.x + Math.sin(h) * Math.cos(up), e.y + Math.sin(up), e.z + Math.cos(h) * Math.cos(up));
    Object.assign(this.cur, { x: e.x, y: e.y, z: e.z, theta: h + Math.PI, r: 6 }); this.goal.at.copy(c.position); this.goal.r = 6;
  }
  /** Comes closer instead of ending up inside a tree or a house. Right behind somebody, nothing may stand in between either. */
  private avoid(c: Shot) {
    const { solids } = this; if (!solids) return; const at = (d: number) => solids.at(c.x + d * Math.sin(c.phi) * Math.sin(c.theta), Math.max(0.45, c.y + d * Math.cos(c.phi)), c.z + d * Math.sin(c.phi) * Math.cos(c.theta));
    if (this.look === 'behind' && this.mode.startsWith('agent:')) { for (let d = 0.8; d <= c.r; d += 0.3) if (at(d)) { c.r = Math.max(1.3, d - 0.4); return; } return; }
    let d = c.r; while (d > 4 && (at(d) || at(d - 0.8))) d -= 0.4; c.r = d;
  }
  update(dt: number, dyn: Partial<Shot> | null) {
    this.eye.on = false; if (this.fixed) { const c = Object.assign(this.cur, this.fixed); from(c, this.camera.position); this.camera.up.set(0, 1, 0); this.camera.lookAt(c.x, c.y, c.z); this.head(c); return; }
    const own = this.own, base = own ?? (this.mode.startsWith('agent:') ? { x: this.cur.x, y: 1.1, z: this.cur.z, theta: 0.35, phi: 1.16, r: 12.5 } : this.shots[this.mode] ?? this.shots.home!), s: Shot = own ? { ...own } : { ...base, ...dyn };
    const free = this.aspect; if (!own && free < 1.25 && this.look !== 'behind' && !dyn?.r) s.r *= Math.min(this.mode === 'home' || base.r > 55 ? 2.0 : 1.75, 1.25 / Math.max(0.4, free));
    if (this.mode === 'home' && free < 0.9) s.phi = 0.62;
    if (this.mode === 'home' && !this.still && performance.now() - this.touched > 4000) this.drift += dt * 0.012;
    const theta = s.theta + this.u.theta + this.drift, phi = this.overhead ? 0.02 : Math.max(0.04, Math.min(1.47, s.phi + this.u.phi)), r = s.r * this.u.zoom * (this.overhead ? 1.1 : 1);
    this.head({ ...s, theta, phi, r }); this.settle += dt; const k = this.still ? 1 : 1 - Math.exp(-dt * (this.settle < 0.9 ? 4.2 : 6.5)), c = this.cur; c.x += (s.x - c.x) * k; c.y += (s.y - c.y) * k; c.z += (s.z - c.z) * k; c.theta = turn(c.theta, theta, this.still ? 1 : k * 0.8); c.phi += (phi - c.phi) * k; c.r += (r - c.r) * k;
    if (this.mode !== 'home' && !this.overhead) this.avoid(c);
    this.camera.position.set(c.x + c.r * Math.sin(c.phi) * Math.sin(c.theta), Math.max(0.45, c.y + c.r * Math.cos(c.phi)), c.z + c.r * Math.sin(c.phi) * Math.cos(c.theta)); this.camera.up.set(0, 1, 0); if (c.phi < 0.06) this.camera.up.set(-Math.sin(c.theta), 0, -Math.cos(c.theta)); this.camera.lookAt(c.x, c.y, c.z);
  }
}
