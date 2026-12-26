import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SpectatorMatch } from '../../shared/games/match';
import { HorseModel, type Pose } from './avatars';
import { COUNTDOWN_MS, pathAt, raceState, type Display, type Runner } from './display';
import { C } from './island';

export interface Placement { x: number; y: number; z: number; heading: number; scale: number; pose: Pose; saddle?: THREE.Object3D; glide?: boolean }
export type Place = (agentId: string, p: Placement) => void;
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

/** Short-lived instanced particles: dust, confetti, cheers. */
export class Particles {
  mesh: THREE.InstancedMesh; private p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; s: number; g: number; spin: number }[] = []; private i = 0;
  constructor(readonly cap = 260) { this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), cap); this.mesh.frustumCulled = false; for (let i = 0; i < cap; i++) { this.p.push({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s: 0, g: 0, spin: 0 }); this.mesh.setColorAt(i, COL.set('#fff')); } }
  emit(x: number, y: number, z: number, o: { color: string; v: number; up: number; life: number; size: number; g: number }) { const a = Math.random() * 6.28, v = o.v * (0.4 + Math.random() * 0.6), i = (this.i = (this.i + 1) % this.cap); Object.assign(this.p[i]!, { x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: o.up * (0.6 + Math.random() * 0.6), life: o.life, max: o.life, s: o.size * (0.6 + Math.random() * 0.7), g: o.g, spin: Math.random() * 9 }); this.mesh.setColorAt(i, COL.set(o.color)); this.mesh.instanceColor!.needsUpdate = true; }
  burst(x: number, y: number, z: number, n = 70) { for (let i = 0; i < n; i++) this.emit(x, y, z, { color: [C.coral, C.gold, C.turq, C.pink, C.white][i % 5]!, v: 4.2, up: 7, life: 2.4, size: 0.12, g: 7 }); }
  hearts(x: number, y: number, z: number) { for (let i = 0; i < 9; i++) this.emit(x, y, z, { color: i % 2 ? C.coral : C.pink, v: 1.1, up: 2.4, life: 1.3, size: 0.12, g: 0.6 }); }
  update(dt: number) { this.p.forEach((q, i) => { if (q.life <= 0) { M.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, M); return; } q.life -= dt; q.vy -= q.g * dt; q.x += q.vx * dt; q.y = Math.max(0.05, q.y + q.vy * dt); q.z += q.vz * dt; const k = q.s * Math.min(1, (q.life / q.max) * 2.2); M.compose(P.set(q.x, q.y, q.z), Q.setFromAxisAngle(UP, q.life * q.spin), S.set(k, k * 0.7, k)); this.mesh.setMatrixAt(i, M); }); this.mesh.instanceMatrix.needsUpdate = true; }
}

export class RaceView {
  root = new THREE.Group(); private id = ''; private horses: HorseModel[] = []; runners: Runner[] = []; t = 0; private dust = 0;
  constructor(private fx: Particles) {}
  update(d: Display | null, dt: number, still: boolean, place: Place) {
    const m = d?.match.race ? d.match : null, id = m ? `${m.id}${d!.replay}` : '';
    if (id !== this.id) { this.id = id; this.horses.forEach((h) => h.dispose()); this.horses = m ? m.race!.lanes.map((l) => { const h = new HorseModel(l.horse); this.root.add(h.root); return h; }) : []; }
    if (!m) { this.runners = []; return; }
    this.t = d!.t; this.runners = raceState(m, d!.t); this.dust += dt; const puff = this.dust > 0.09 && !still; if (puff) this.dust = 0;
    this.runners.forEach((r, i) => {
      const h = this.horses[i]!; h.root.position.set(r.x, 0.06, r.z); h.root.rotation.y = r.heading; h.root.rotation.x = r.stumbling && !still ? Math.sin(performance.now() * 0.02) * 0.16 : 0; h.update(dt, r.speed, still);
      if (puff && r.speed > 5) this.fx.emit(r.x - Math.sin(r.heading) * 1.1, 0.2, r.z - Math.cos(r.heading) * 1.1, { color: r.stumbling ? '#c98d63' : '#f4dcc2', v: 0.7, up: 0.9, life: 0.6, size: 0.16, g: 1 });
      const won = m.result?.winners.includes(r.agentId) && d!.t > m.race!.run.durationMs + COUNTDOWN_MS;
      place(r.agentId, { x: r.x, y: 0, z: r.z, heading: r.heading, scale: 1, pose: { moving: false, emote: null, seated: true, mood: won ? 'win' : null }, saddle: h.saddle });
    });
  }
  get racing() { return this.runners.length > 0; }
}

const RUN_COLORS = ['#e8604c', '#3f6fd1', '#c98a00', '#8d4fc9']; // validated for colour-vision deficiency; always shown next to a name
export interface BoardGeo { x: number; z: number; cell: number; size: number }
export class MazeView {
  root = new THREE.Group(); private key = ''; private walls: THREE.InstancedMesh; private mist: THREE.InstancedMesh; private trail: THREE.InstancedMesh; private trailKey = ''; private flags: THREE.Group[] = []; private heads = new Map<string, { x: number; z: number; h: number }>();
  constructor(private boards: readonly BoardGeo[], private o: { height: number; colors: string[]; scale: number }) {
    const n = boards.reduce((a, b) => a + 2 * b.size * b.size + 4 * b.size, 0), c = boards[0]!.cell, th = c * 0.3;
    this.walls = new THREE.InstancedMesh(new RoundedBoxGeometry(c + th, o.height, th, 2, th * 0.32), new THREE.MeshStandardMaterial({ roughness: 0.95 }), n); this.walls.castShadow = this.walls.receiveShadow = true;
    const cells = boards.reduce((a, b) => a + b.size * b.size, 0); this.mist = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: '#f5fffb', roughness: 1, transparent: true, opacity: 0.94 }), cells);
    this.trail = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.03, 12), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 1700); this.trail.count = 0;
    for (const m of [this.walls, this.mist, this.trail]) m.frustumCulled = false; this.root.add(this.walls, this.mist, this.trail);
    for (const b of boards) { const g = new THREE.Group(), e = this.at(b, b.size - 1, b.size - 1), s = this.at(b, 0, 0), k = b.cell; const add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6 })); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
      add(new THREE.CylinderGeometry(k * 0.4, k * 0.4, 0.05, 28), C.gold, e.x, 0.17, e.z); add(new THREE.CylinderGeometry(0.05, 0.05, o.height + 1.5, 8), C.ink, e.x + k * 0.28, (o.height + 1.5) / 2, e.z + k * 0.28); add(new THREE.BoxGeometry(0.8, 0.5, 0.05), C.coral, e.x + k * 0.28 - 0.42, o.height + 1.2, e.z + k * 0.28); add(new THREE.TorusGeometry(k * 0.3, 0.05, 8, 28), C.turq, s.x, 0.17, s.z).rotation.x = Math.PI / 2; this.flags.push(g); this.root.add(g); }
    this.setWalls([]);
  }
  private at(b: BoardGeo, x: number, y: number) { return { x: b.x + (x + 0.5) * b.cell, z: b.z + (y + 0.5) * b.cell }; }
  private slot(m: SpectatorMatch, author: string | null) { return author === null ? 0 : Math.max(0, m.players.findIndex((p) => p.agentId === author)) % this.boards.length; }
  private setWalls(list: { slot: number; e: boolean[]; s: boolean[] }[]) {
    let n = 0; const put = (x: number, z: number, vertical: boolean, slot: number) => { Q.setFromAxisAngle(UP, vertical ? Math.PI / 2 : 0); M.compose(P.set(x, this.o.height / 2 + 0.1, z), Q, S.set(1, 0.94 + ((n * 37) % 11) * 0.011, 1)); this.walls.setMatrixAt(n, M); this.walls.setColorAt(n, COL.set(this.o.colors[slot]!).multiplyScalar(0.93 + ((n * 53) % 13) * 0.011)); n++; };
    this.boards.forEach((b, i) => { for (let k = 0; k < b.size; k++) { const o = (k + 0.5) * b.cell, L = b.size * b.cell; put(b.x + o, b.z, false, i); put(b.x + o, b.z + L, false, i); put(b.x, b.z + o, true, i); put(b.x + L, b.z + o, true, i); }
      const m = list.find((x) => x.slot === i); if (m) for (let y = 0; y < b.size; y++) for (let x = 0; x < b.size; x++) { const c = this.at(b, x, y); if (x < b.size - 1 && m.e[y * b.size + x]) put(c.x + b.cell / 2, c.z, true, i); if (y < b.size - 1 && m.s[y * b.size + x]) put(c.x, c.z + b.cell / 2, false, i); } });
    this.walls.count = n; this.walls.instanceMatrix.needsUpdate = true; if (this.walls.instanceColor) this.walls.instanceColor.needsUpdate = true;
  }
  /** Boards that may not be shown yet stay under mist, so the audience never sees more than the players may learn. */
  update(d: Display | null, time: number, dt: number, still: boolean, place: Place) {
    const m = d?.match ?? null, shown = m?.boards ?? [], key = m ? `${m.id}${d!.replay}:${shown.map((b) => b.key).join()}` : '';
    if (key !== this.key) { this.key = key; this.heads.clear(); this.trailKey = ''; this.setWalls(shown.map((b) => ({ slot: this.slot(m!, b.author), e: b.maze.e, s: b.maze.s }))); }
    let n = 0; this.boards.forEach((b, i) => { const open = shown.some((x) => this.slot(m!, x.author) === i); this.flags[i]!.visible = open; for (let c = 0; c < b.size * b.size; c++) { if (open) continue; const p = this.at(b, c % b.size, Math.floor(c / b.size)), w = ((c * 7919) % 97) / 97, y = 0.45 + w * 0.35 + (still ? 0 : Math.sin(time * 0.8 + w * 12) * 0.08); M.compose(P.set(p.x, y, p.z), Q.identity(), S.set(b.cell * (0.66 + w * 0.22), b.cell * 0.36, b.cell * (0.66 + w * 0.22))); this.mist.setMatrixAt(n++, M); } }); this.mist.count = n; this.mist.visible = n > 0; this.mist.instanceMatrix.needsUpdate = true;
    if (!m) { this.trail.count = 0; return; }
    const live = m.phase === 'running', step = live ? Infinity : d!.t === Infinity ? Infinity : d!.t / m.showcaseStepMs, order = m.players.map((p) => p.agentId), dots: [number, number, number, string][] = []; let sig = '';
    for (const bd of shown) { const b = this.boards[this.slot(m, bd.author)]!; for (const r of bd.runs) {
      const k = Math.max(0, order.indexOf(r.agentId)), off = shown.length > 1 || order.length < 2 ? 0 : ((k - (order.length - 1) / 2) / order.length) * b.cell * 0.55, q = pathAt(r.path, step), g = this.at(b, q.x, q.y), tx = g.x + off, tz = g.z + off;
      let h = this.heads.get(r.agentId); if (!h) this.heads.set(r.agentId, (h = { x: tx, z: tz, h: 0 }));
      const v = live ? (b.cell / 0.28) * dt : Infinity, dx = tx - h.x, dz = tz - h.z, D = Math.hypot(dx, dz), moving = D > 0.03 && (live || step < r.path.length - 1); if (D > 0.01) h.h = Math.atan2(dx, dz); if (D <= v) { h.x = tx; h.z = tz; } else { h.x += (dx / D) * v; h.z += (dz / D) * v; }
      const ended = step >= r.path.length - 1, done = ended && r.done; place(r.agentId, { x: h.x, y: 0.14, z: h.z, heading: done ? 0 : h.h, scale: this.o.scale, pose: { moving: !done && moving, emote: done ? 'cheer' : ended && r.dnf ? 'surprised' : null }, glide: true });
      const upto = Math.min(q.i, r.path.length - 1); sig += `${r.agentId}${upto};`; const from = Math.max(0, upto - 400); for (let i = from; i <= upto; i++) { const c = r.path[i]!, w = this.at(b, c.x, c.y); dots.push([w.x + off, w.z + off, k, r.agentId]); }
    } }
    if (sig !== this.trailKey) { this.trailKey = sig; const cap = Math.min(1700, dots.length); for (let i = 0; i < cap; i++) { const [x, z, k] = dots[dots.length - cap + i]!; M.compose(P.set(x, 0.17 + k * 0.004, z), Q.identity(), S.set(this.boards[0]!.cell * 0.12, 1, this.boards[0]!.cell * 0.12)); this.trail.setMatrixAt(i, M); this.trail.setColorAt(i, COL.set(RUN_COLORS[k % 4]!)); } this.trail.count = cap; this.trail.instanceMatrix.needsUpdate = true; if (this.trail.instanceColor) this.trail.instanceColor.needsUpdate = true; }
  }
  headOf(id: string) { return this.heads.get(id); }
}
export { RUN_COLORS };
