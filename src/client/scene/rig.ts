import * as THREE from 'three';
import { SPRINT_BOARD, STAGE, SWAP_BOARDS, TRACK, type VenueId } from '../../shared/world/map';

export type CamMode = 'home' | VenueId | `agent:${string}`;
export interface Shot { x: number; y: number; z: number; theta: number; phi: number; r: number }
const b = SPRINT_BOARD, bc = (b.size * b.cell) / 2, g0 = SWAP_BOARDS[0], g1 = SWAP_BOARDS[1], gw = g1.x + g1.size * g1.cell;
const SHOTS: Record<'home' | VenueId, Shot> = {
  home: { x: 0, y: 0, z: 1, theta: 0.12, phi: 0.95, r: 134 }, plaza: { x: 0, y: 1, z: 0, theta: 0.4, phi: 1.12, r: 31 },
  stage: { x: STAGE.x + 1.6, y: 3.1, z: STAGE.z, theta: Math.PI / 2, phi: 1.3, r: 20 }, maze: { x: b.x + bc, y: 0, z: b.z + bc, theta: 0, phi: 0.24, r: 40 },
  garden: { x: (g0.x + gw) / 2, y: 0, z: g0.z + (g0.size * g0.cell) / 2, theta: 0, phi: 0.36, r: 35 }, racecourse: { x: TRACK.cx, y: 0, z: TRACK.cz, theta: 0, phi: 0.92, r: 64 }, pier: { x: -23, y: 1, z: 38, theta: Math.PI - 0.55, phi: 1.24, r: 27 },
};
const turn = (a: number, to: number, k: number) => a + Math.atan2(Math.sin(to - a), Math.cos(to - a)) * k;

/** One camera, many shots. Every mode only moves the camera; the world keeps running. */
export class Rig {
  camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900); mode: CamMode = 'home'; overhead = false; cur: Shot = { ...SHOTS.home, r: 175, phi: 0.75 }; still = false; aspect = 1; private u = { theta: 0, phi: 0, zoom: 1 }; private touched = -1e9; private drift = 0; private settle = 0;
  set(m: CamMode) { if (m === this.mode) this.u = { theta: 0, phi: 0, zoom: 1 }; this.mode = m; this.u = { theta: 0, phi: 0, zoom: 1 }; this.settle = 0; this.drift = 0; }
  orbit(dx: number, dy: number) { this.u.theta -= dx; this.u.phi -= dy; this.touched = performance.now(); }
  zoom(k: number) { this.u.zoom = Math.max(0.3, Math.min(1.9, this.u.zoom * k)); this.touched = performance.now(); }
  update(dt: number, dyn: Partial<Shot> | null) {
    const base = this.mode.startsWith('agent:') ? { x: this.cur.x, y: 1.1, z: this.cur.z, theta: 0.35, phi: 1.16, r: 12.5 } : SHOTS[this.mode as VenueId | 'home'], s: Shot = { ...base, ...dyn };
    const free = this.aspect; if (free < 1.25 && !dyn?.r) s.r *= Math.min(this.mode === 'home' || this.mode === 'racecourse' ? 2.0 : 1.75, 1.25 / Math.max(0.4, free));
    if (this.mode === 'home' && free < 0.9) s.phi = 0.62;
    if (this.mode === 'home' && !this.still && performance.now() - this.touched > 4000) this.drift += dt * 0.012;
    const theta = s.theta + this.u.theta + this.drift, phi = this.overhead ? 0.02 : Math.max(0.04, Math.min(1.47, s.phi + this.u.phi)), r = s.r * this.u.zoom * (this.overhead ? 1.1 : 1);
    this.settle += dt; const k = this.still ? 1 : 1 - Math.exp(-dt * (this.settle < 1.6 ? 2.6 : 5)), c = this.cur; c.x += (s.x - c.x) * k; c.y += (s.y - c.y) * k; c.z += (s.z - c.z) * k; c.theta = turn(c.theta, theta, this.still ? 1 : k * 0.8); c.phi += (phi - c.phi) * k; c.r += (r - c.r) * k;
    this.camera.position.set(c.x + c.r * Math.sin(c.phi) * Math.sin(c.theta), Math.max(0.7, c.y + c.r * Math.cos(c.phi)), c.z + c.r * Math.sin(c.phi) * Math.cos(c.theta)); this.camera.up.set(0, 1, 0); if (c.phi < 0.06) this.camera.up.set(-Math.sin(c.theta), 0, -Math.cos(c.theta)); this.camera.lookAt(c.x, c.y, c.z);
  }
}
