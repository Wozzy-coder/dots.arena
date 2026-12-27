import * as THREE from 'three';
import type { SpectatorMatch } from '../../../shared/games/match';
import { generateBoard, generateGround, RUN_SIZE, type Maze } from '../../../shared/games/maze';
import type { Board } from '../../../shared/world/terrain';
import { pathAt, runStep, type Display } from '../display';
import type { EngineText } from '../engine';
import { C } from '../kit';
import type { Shot } from '../rig';
import { slim } from '../thin';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { storyCard } from './story';

/** A piece of hedge with soft upper edges. Its underside is never seen: 18 triangles instead of the 108 of a rounded box, and there are 700 of them. */
function hedge(w: number, h: number, d: number, r = 0.08) {
  const pos: number[] = [], nor: number[] = [], ring = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const, at = (i: number, y: number, k = 0) => { const [x, z] = ring[i % 4]!; return [x * (w / 2 - k), y, z * (d / 2 - k)]; }, top = [0, 1, 0];
  const quad = (p: number[][], low: number[], high: number[]) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]!); nor.push(...(i < 2 ? low : high)); } };
  for (let i = 0; i < 4; i++) { const [a, b] = [ring[i]!, ring[(i + 1) % 4]!], x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, y = h / 2 - r; quad([at(i, -h / 2), at(i + 1, -h / 2), at(i + 1, y), at(i, y)], [x, 0, z], [x, 0, z]); quad([at(i, y), at(i + 1, y), at(i + 1, h / 2, r), at(i, h / 2, r)], [x * 0.87, 0.5, z * 0.87], top); }
  quad([0, 1, 2, 3].map((i) => at(i, h / 2, r)), top, top);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
export const RUN_COLORS = ['#e8604c', '#3f6fd1', '#c98a00', '#8d4fc9']; // validated for colour-vision deficiency; always shown next to a name
const IDLE: Record<'board' | 'ground', () => Maze> = { board: () => generateBoard('dots-arena'), ground: () => generateGround('dots-arena') }, KINDS = { gem: 8, mud: 200, trail: 1700 };
interface Shown { slot: number; maze: Maze; runs: NonNullable<SpectatorMatch['boards']>[number]['runs'] }
/** A long hedge as it is seen from far away. */
const bar = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.setIndex([...g.index!.array].filter((_, i) => Math.floor(i / 6) !== 3)); return g; };
/** Mazes of any size on fixed plots. While nothing is played, an empty maze stands there. */
export class MazeView implements VenueView {
  root = new THREE.Group(); private key = ''; private walls: THREE.InstancedMesh; /** the same hedges, as few and as long as possible */ private rows: THREE.InstancedMesh; private far = false; private mud: THREE.InstancedMesh; private gems: THREE.InstancedMesh; private warps: THREE.InstancedMesh; private trail: THREE.InstancedMesh; private trailKey = ''; private ends: { goal: THREE.Group; start: THREE.Object3D }[] = []; private shown: Shown[] = []; private idle?: Maze; private turns = new Map<string, number>(); /** width of the free part of the screen, as a share of its height */ private wide = 1.6;
  constructor(private boards: readonly Board[], private o: { height: number; colors: readonly string[]; scale: number; idle: keyof typeof IDLE; trim?: string }) {
    const n = boards.length * (2 * RUN_SIZE * RUN_SIZE + 2 * RUN_SIZE), mesh = (g: THREE.BufferGeometry, m: THREE.Material, count: number) => { const x = new THREE.InstancedMesh(g, m, count); x.count = 0; x.frustumCulled = false; this.root.add(x); return x; }, std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
    this.walls = mesh(hedge(1.26, o.height, 0.26), std('#ffffff', { roughness: 0.95 }), n); this.walls.castShadow = this.walls.receiveShadow = true; this.walls.onBeforeRender = (_r, _s, cam) => { const c = cam as THREE.PerspectiveCamera; if (c.isPerspectiveCamera) this.wide = c.aspect * Math.max(1, Math.tan((c.fov * Math.PI) / 360) / Math.tan((17 * Math.PI) / 180)) * (c.view?.enabled ? 1 - (2 * Math.abs(c.view.offsetX)) / c.view.fullWidth : 1); };
    this.rows = mesh(bar(), this.walls.material as THREE.Material, n); this.rows.visible = false; this.rows.onBeforeRender = this.walls.onBeforeRender;
    this.mud = mesh(new THREE.BoxGeometry(1, 0.05, 1), std('#b98d68', { roughness: 1 }), KINDS.mud); this.mud.receiveShadow = true; this.gems = mesh(new THREE.OctahedronGeometry(0.42, 0), std('#ff5d8f', { roughness: 0.25, emissive: '#ff5d8f', emissiveIntensity: 0.35, flatShading: true }), KINDS.gem); this.gems.castShadow = true;
    this.warps = mesh(new THREE.TorusGeometry(0.33, 0.09, 8, 26).rotateX(Math.PI / 2), std('#7a5cf0', { emissive: '#7a5cf0', emissiveIntensity: 0.6 }), 2 * boards.length); this.trail = mesh(new THREE.CylinderGeometry(1, 1, 0.03, 12), std('#ffffff'), KINDS.trail); this.trail.geometry.userData.make = () => new THREE.CircleGeometry(1.1, 5).rotateX(-Math.PI / 2);
    for (let i = 0; i < boards.length; i++) { const goal = new THREE.Group(), add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, std(color)); m.position.set(x, y, z); m.castShadow = true; goal.add(m); };
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 28), C.gold, 0, 0.17, 0); add(new THREE.CylinderGeometry(0.05, 0.05, o.height + 1.6, 8), C.ink, 0.3, (o.height + 1.6) / 2, 0.3); add(new THREE.BoxGeometry(0.8, 0.5, 0.05), o.trim ?? C.coral, 0.3 - 0.42, o.height + 1.3, 0.3); const start = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 8, 28).rotateX(Math.PI / 2), std(C.turq)); this.ends.push({ goal, start }); this.root.add(goal, start); }
  }
  card(d: Display, tx: EngineText) { return storyCard(tx.t, d); }
  /** All boards in the picture, whatever the shape of the screen, and below the card. On an upright one two boards lie one above the other, if that makes them larger, and a little to the left of the controls. */
  shot(): Partial<Shot> {
    const b = this.boards, x0 = Math.min(...b.map((q) => q.x)), x1 = Math.max(...b.map((q) => q.x + q.size * q.cell)), z0 = Math.min(...b.map((q) => q.z)), z1 = Math.max(...b.map((q) => q.z + q.size * q.cell)), phi = 0.44, c = Math.cos(phi), s = Math.sin(phi);
    // How far the ground is seen in front of the middle and behind it, for a camera one metre away.
    const low = 0.96 * 0.306, high = (this.wide < 1 ? 0.62 : 0.48) * 0.306, front = low / (c + low * s), back = high / (c - high * s);
    const fit = (wide: number, deep: number) => { const near = (deep * front) / (front + back); return { near, r: Math.max(deep / (front + back), wide / 2 / (low * this.wide) + near * s) }; };
    const across = fit(x1 - x0, z1 - z0), along = fit(z1 - z0 + 1.4, x1 - x0), shot = { y: 0, phi };
    // One above the other they stand a little to the left: their builders wait at the right, where the buttons are.
    return along.r < across.r * 0.9 ? { ...shot, x: x1 - along.near, z: (z0 + z1) / 2 - 1.9, theta: Math.PI / 2, r: along.r } : { ...shot, x: (x0 + x1) / 2, z: z1 - across.near, theta: 0, r: across.r };
  }
  private at(b: Board, m: Maze, x: number, y: number) { const c = (b.size * b.cell) / m.size; return { x: b.x + (x + 0.5) * c, z: b.z + (y + 0.5) * c, c }; }
  private slot(m: SpectatorMatch, author: string | null) { return author === null ? 0 : Math.max(0, m.players.findIndex((p) => p.agentId === author)) % this.boards.length; }
  private put(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s: number, turn = 0, tall = s) { M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, turn), S.set(s, tall, s)); mesh.setMatrixAt(i, M); }
  private build() {
    let n = 0, long = 0, mud = 0, warp = 0;
    this.boards.forEach((b, i) => {
      const m = this.shown.find((s) => s.slot === i)?.maze ?? (this.idle ??= IDLE[this.o.idle]()), k = (b.size * b.cell) / m.size, L = b.size * b.cell;
      const wall = (x: number, z: number, vertical: boolean) => { this.put(this.walls, n, x, this.o.height / 2 + 0.1, z, k, vertical ? Math.PI / 2 : 0, 0.94 + ((n * 37) % 11) * 0.011); this.walls.setColorAt(n, COL.set(this.o.colors[i % this.o.colors.length]!).multiplyScalar(0.93 + ((n * 53) % 13) * 0.011)); n++; };
      for (let q = 0; q < m.size; q++) { const o = (q + 0.5) * k; wall(b.x + o, b.z, false); wall(b.x + o, b.z + L, false); wall(b.x, b.z + o, true); wall(b.x + L, b.z + o, true); }
      for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) { const c = this.at(b, m, x, y), j = y * m.size + x; if (x < m.size - 1 && m.e[j]) wall(c.x + k / 2, c.z, true); if (y < m.size - 1 && m.s[j]) wall(c.x, c.z + k / 2, false); }
      for (const down of [false, true]) for (let line = 0; line <= m.size; line++) for (let q = 0, from = -1; q <= m.size; q++) {
        const on = q < m.size && (line % m.size === 0 || (down ? m.e[q * m.size + line - 1] : m.s[(line - 1) * m.size + q])); if (on && from < 0) from = q; if (on || from < 0) continue;
        const u = ((from + q) / 2) * k, v = line * k; M.compose(P.set(b.x + (down ? v : u), this.o.height / 2 + 0.1, b.z + (down ? u : v)), Q.setFromAxisAngle(UP, down ? Math.PI / 2 : 0), S.set((q - from + 0.26) * k, this.o.height, 0.26 * k)); this.rows.setMatrixAt(long, M); this.rows.setColorAt(long++, COL.set(this.o.colors[i % this.o.colors.length]!)); from = -1;
      }
      for (const j of m.mud ?? []) { if (mud >= KINDS.mud) break; const c = this.at(b, m, j % m.size, Math.floor(j / m.size)); this.put(this.mud, mud++, c.x, 0.15, c.z, k, 0, 1); }
      for (const j of m.warp ?? []) { const c = this.at(b, m, j % m.size, Math.floor(j / m.size)); this.put(this.warps, warp++, c.x, 0.24, c.z, k, 0, 1); }
      const e = this.at(b, m, m.size - 1, m.size - 1), s = this.at(b, m, 0, 0); this.ends[i]!.goal.position.set(e.x, 0, e.z); this.ends[i]!.goal.scale.set(k, 1, k); this.ends[i]!.start.position.set(s.x, 0.18, s.z); this.ends[i]!.start.scale.setScalar(k);
    });
    for (const [mesh, c] of [[this.walls, n], [this.rows, long], [this.mud, mud], [this.warps, warp]] as const) { mesh.count = c; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  }
  update(d: Display | null, { time, still, place, far = false }: ViewFrame) {
    if (far !== this.far) { this.far = far; this.walls.visible = !this.far; this.rows.visible = this.far; slim(this.root, this.far, 0.35); }
    const m = d?.match ?? null, key = m?.boards ? `${m.id}${d!.replay}:${m.boards.map((b) => `${b.key}/${b.maze.gems?.length ?? 0}/${b.maze.mud?.length ?? 0}`).join()}` : 'idle';
    this.shown = m?.boards?.map((b) => ({ slot: this.slot(m, b.author), maze: b.maze, runs: b.runs })) ?? [];
    if (key !== this.key) { this.key = key; this.turns.clear(); this.trailKey = ''; this.build(); }
    let gems = 0; const order = m?.players.map((p) => p.agentId) ?? [], dots: [number, number, number, number][] = []; let sig = '';
    for (const { slot, maze, runs } of this.shown) {
      const b = this.boards[slot]!, steps = runs.map((r) => runStep(m!, r, d!)), shared = runs.length > 1;
      for (const g of maze.gems ?? []) { const x = g % maze.size, y = Math.floor(g / maze.size), c = this.at(b, maze, x, y), taken = runs.length > 0 && runs.every((r, i) => { const k = r.path.findIndex((p) => p.x === x && p.y === y); return k >= 0 && k <= steps[i]!; }); if (!taken && gems < KINDS.gem) this.put(this.gems, gems++, c.x, 0.62 + (still ? 0 : Math.sin(time * 2 + g) * 0.08), c.z, c.c, still ? 0 : time * 1.4, c.c * 1.25); }
      runs.forEach((r, i) => {
        const step = steps[i]!, k = Math.max(0, order.indexOf(r.agentId)), q = pathAt(r.path, step), g = this.at(b, maze, q.x, q.y), off = shared ? ((k - (order.length - 1) / 2) / order.length) * g.c * 0.5 : 0, ended = step >= r.path.length - 1, done = ended && r.done;
        if (q.dx || q.dy) this.turns.set(r.agentId, Math.atan2(q.dx, q.dy)); const turn = this.turns.get(r.agentId) ?? (maze.e[0] ? 0 : Math.PI / 2);
        place(r.agentId, { x: g.x + off, y: 0.14, z: g.z + off, heading: done ? 0 : turn, scale: this.o.scale, /* just over the hedges */ eyes: 1.7, pose: { moving: !ended && r.path.length > 1 && step > 0, emote: done ? 'cheer' : ended && r.dnf ? 'surprised' : ended && !m!.players[k]?.free ? 'think' : null }, glide: true });
        sig += `${r.agentId}${q.i};`; let last = ''; for (let j = Math.max(0, q.i - 400); j <= q.i; j++) { const c = r.path[j]!, id = `${c.x},${c.y}`; if (id === last) continue; last = id; const w = this.at(b, maze, c.x, c.y); dots.push([w.x + off, w.z + off, k, w.c]); }
      });
    }
    this.gems.count = gems; if (gems) this.gems.instanceMatrix.needsUpdate = true;
    if (sig !== this.trailKey) { this.trailKey = sig; const cap = Math.min(KINDS.trail, dots.length); for (let i = 0; i < cap; i++) { const [x, z, k, c] = dots[dots.length - cap + i]!; this.put(this.trail, i, x, 0.2 + k * 0.004, z, c * 0.14, 0, 1); this.trail.setColorAt(i, COL.set(RUN_COLORS[k % 4]!)); } this.trail.count = cap; this.trail.instanceMatrix.needsUpdate = true; if (this.trail.instanceColor) this.trail.instanceColor.needsUpdate = true; }
  }
}
const boardsOf = (k: ViewKit) => (k.venue.ground?.kind === 'boards' ? k.venue.ground.boards : []);
export const sprintView = (k: ViewKit) => new MazeView(boardsOf(k), { height: 0.8, colors: [k.tint.wall[0]], scale: 0.6, idle: 'board', trim: k.tint.trim });
export const swapView = (k: ViewKit) => new MazeView(boardsOf(k), { height: 0.55, colors: k.venue.island === 'central' ? ['#ff9c88', '#58cdc8'] : k.tint.wall, scale: 0.42, idle: 'ground', trim: k.tint.trim });
