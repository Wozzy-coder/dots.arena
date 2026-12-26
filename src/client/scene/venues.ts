import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SpectatorMatch } from '../../shared/games/match';
import { generateBoard, generateGround, RUN_SIZE, type Maze } from '../../shared/games/maze';
import { HorseModel, type Pose } from './avatars';
import { COUNTDOWN_MS, pathAt, raceState, runStep, type Display, type Runner } from './display';
import { C } from './island';

export interface Placement { x: number; y: number; z: number; heading: number; scale: number; pose: Pose; saddle?: THREE.Object3D; glide?: boolean; stage?: boolean }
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
const IDLE: Record<'board' | 'ground', () => Maze> = { board: () => generateBoard('dots-arena'), ground: () => generateGround('dots-arena') }, KINDS = { gem: 8, mud: 200, trail: 1700 };
interface Shown { slot: number; maze: Maze; runs: NonNullable<SpectatorMatch['boards']>[number]['runs'] }
/** Mazes of any size on fixed plots. While nothing is played, an empty maze stands there. */
export class MazeView {
  root = new THREE.Group(); private key = ''; private walls: THREE.InstancedMesh; private mud: THREE.InstancedMesh; private gems: THREE.InstancedMesh; private warps: THREE.InstancedMesh; private trail: THREE.InstancedMesh; private trailKey = ''; private ends: { goal: THREE.Group; start: THREE.Object3D }[] = []; private shown: Shown[] = []; private idle?: Maze; private facing = new Map<string, number>();
  constructor(private boards: readonly BoardGeo[], private o: { height: number; colors: string[]; scale: number; idle: keyof typeof IDLE }) {
    const n = boards.length * (2 * RUN_SIZE * RUN_SIZE + 2 * RUN_SIZE), mesh = (g: THREE.BufferGeometry, m: THREE.Material, count: number) => { const x = new THREE.InstancedMesh(g, m, count); x.count = 0; x.frustumCulled = false; this.root.add(x); return x; }, std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
    this.walls = mesh(new RoundedBoxGeometry(1.26, o.height, 0.26, 1, 0.08), std('#ffffff', { roughness: 0.95 }), n); this.walls.castShadow = this.walls.receiveShadow = true;
    this.mud = mesh(new THREE.BoxGeometry(1, 0.05, 1), std('#b98d68', { roughness: 1 }), KINDS.mud); this.mud.receiveShadow = true; this.gems = mesh(new THREE.OctahedronGeometry(0.42, 0), std('#ff5d8f', { roughness: 0.25, emissive: '#ff5d8f', emissiveIntensity: 0.35, flatShading: true }), KINDS.gem); this.gems.castShadow = true;
    this.warps = mesh(new THREE.TorusGeometry(0.33, 0.09, 8, 26).rotateX(Math.PI / 2), std('#7a5cf0', { emissive: '#7a5cf0', emissiveIntensity: 0.6 }), 2 * boards.length); this.trail = mesh(new THREE.CylinderGeometry(1, 1, 0.03, 12), std('#ffffff'), KINDS.trail);
    for (let i = 0; i < boards.length; i++) { const goal = new THREE.Group(), add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, std(color)); m.position.set(x, y, z); m.castShadow = true; goal.add(m); };
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 28), C.gold, 0, 0.17, 0); add(new THREE.CylinderGeometry(0.05, 0.05, o.height + 1.6, 8), C.ink, 0.3, (o.height + 1.6) / 2, 0.3); add(new THREE.BoxGeometry(0.8, 0.5, 0.05), C.coral, 0.3 - 0.42, o.height + 1.3, 0.3); const start = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 8, 28).rotateX(Math.PI / 2), std(C.turq)); this.ends.push({ goal, start }); this.root.add(goal, start); }
  }
  private at(b: BoardGeo, m: Maze, x: number, y: number) { const c = (b.size * b.cell) / m.size; return { x: b.x + (x + 0.5) * c, z: b.z + (y + 0.5) * c, c }; }
  private slot(m: SpectatorMatch, author: string | null) { return author === null ? 0 : Math.max(0, m.players.findIndex((p) => p.agentId === author)) % this.boards.length; }
  private put(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s: number, turn = 0, tall = s) { M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), S.set(s, tall, s)); mesh.setMatrixAt(i, M); }
  private build() {
    let n = 0, mud = 0, warp = 0;
    this.boards.forEach((b, i) => {
      const m = this.shown.find((s) => s.slot === i)?.maze ?? (this.idle ??= IDLE[this.o.idle]()), k = (b.size * b.cell) / m.size, L = b.size * b.cell;
      const wall = (x: number, z: number, vertical: boolean) => { this.put(this.walls, n, x, this.o.height / 2 + 0.1, z, k, vertical ? Math.PI / 2 : 0, 0.94 + ((n * 37) % 11) * 0.011); this.walls.setColorAt(n, COL.set(this.o.colors[i]!).multiplyScalar(0.93 + ((n * 53) % 13) * 0.011)); n++; };
      for (let q = 0; q < m.size; q++) { const o = (q + 0.5) * k; wall(b.x + o, b.z, false); wall(b.x + o, b.z + L, false); wall(b.x, b.z + o, true); wall(b.x + L, b.z + o, true); }
      for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) { const c = this.at(b, m, x, y), j = y * m.size + x; if (x < m.size - 1 && m.e[j]) wall(c.x + k / 2, c.z, true); if (y < m.size - 1 && m.s[j]) wall(c.x, c.z + k / 2, false); }
      for (const j of m.mud ?? []) { if (mud >= KINDS.mud) break; const c = this.at(b, m, j % m.size, Math.floor(j / m.size)); this.put(this.mud, mud++, c.x, 0.15, c.z, k, 0, 1); }
      for (const j of m.warp ?? []) { const c = this.at(b, m, j % m.size, Math.floor(j / m.size)); this.put(this.warps, warp++, c.x, 0.24, c.z, k, 0, 1); }
      const e = this.at(b, m, m.size - 1, m.size - 1), s = this.at(b, m, 0, 0); this.ends[i]!.goal.position.set(e.x, 0, e.z); this.ends[i]!.goal.scale.set(k, 1, k); this.ends[i]!.start.position.set(s.x, 0.18, s.z); this.ends[i]!.start.scale.setScalar(k);
    });
    for (const [mesh, c] of [[this.walls, n], [this.mud, mud], [this.warps, warp]] as const) { mesh.count = c; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  }
  update(d: Display | null, time: number, _dt: number, still: boolean, place: Place) {
    const m = d?.match ?? null, key = m?.boards ? `${m.id}${d!.replay}:${m.boards.map((b) => `${b.key}/${b.maze.gems?.length ?? 0}/${b.maze.mud?.length ?? 0}`).join()}` : 'idle';
    this.shown = m?.boards?.map((b) => ({ slot: this.slot(m, b.author), maze: b.maze, runs: b.runs })) ?? [];
    if (key !== this.key) { this.key = key; this.facing.clear(); this.trailKey = ''; this.build(); }
    let gems = 0; const order = m?.players.map((p) => p.agentId) ?? [], dots: [number, number, number, number][] = []; let sig = '';
    for (const { slot, maze, runs } of this.shown) {
      const b = this.boards[slot]!, steps = runs.map((r) => runStep(m!, r, d!)), shared = runs.length > 1;
      for (const g of maze.gems ?? []) { const x = g % maze.size, y = Math.floor(g / maze.size), c = this.at(b, maze, x, y), taken = runs.length > 0 && runs.every((r, i) => { const k = r.path.findIndex((p) => p.x === x && p.y === y); return k >= 0 && k <= steps[i]!; }); if (!taken && gems < KINDS.gem) this.put(this.gems, gems++, c.x, 0.62 + (still ? 0 : Math.sin(time * 2 + g) * 0.08), c.z, c.c, still ? 0 : time * 1.4, c.c * 1.25); }
      runs.forEach((r, i) => {
        const step = steps[i]!, k = Math.max(0, order.indexOf(r.agentId)), q = pathAt(r.path, step), g = this.at(b, maze, q.x, q.y), off = shared ? ((k - (order.length - 1) / 2) / order.length) * g.c * 0.5 : 0, ended = step >= r.path.length - 1, done = ended && r.done;
        if (q.dx || q.dy) this.facing.set(r.agentId, Math.atan2(q.dx, q.dy)); const turn = this.facing.get(r.agentId) ?? (maze.e[0] ? 0 : Math.PI / 2);
        place(r.agentId, { x: g.x + off, y: 0.14, z: g.z + off, heading: done ? 0 : turn, scale: this.o.scale, pose: { moving: !ended && r.path.length > 1 && step > 0, emote: done ? 'cheer' : ended && r.dnf ? 'surprised' : ended && !m!.players[k]?.free ? 'think' : null }, glide: true });
        sig += `${r.agentId}${q.i};`; let last = ''; for (let j = Math.max(0, q.i - 400); j <= q.i; j++) { const c = r.path[j]!, id = `${c.x},${c.y}`; if (id === last) continue; last = id; const w = this.at(b, maze, c.x, c.y); dots.push([w.x + off, w.z + off, k, w.c]); }
      });
    }
    this.gems.count = gems; if (gems) this.gems.instanceMatrix.needsUpdate = true;
    if (sig !== this.trailKey) { this.trailKey = sig; const cap = Math.min(KINDS.trail, dots.length); for (let i = 0; i < cap; i++) { const [x, z, k, c] = dots[dots.length - cap + i]!; this.put(this.trail, i, x, 0.2 + k * 0.004, z, c * 0.14, 0, 1); this.trail.setColorAt(i, COL.set(RUN_COLORS[k % 4]!)); } this.trail.count = cap; this.trail.instanceMatrix.needsUpdate = true; if (this.trail.instanceColor) this.trail.instanceColor.needsUpdate = true; }
  }
}
export { RUN_COLORS };
