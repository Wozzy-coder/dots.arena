import * as THREE from 'three';
import type { Avatar } from '../../shared/types';
import { SPRINT_BOARD, STAGE, SWAP_BOARDS, VENUES, venueAt, type VenueId } from '../../shared/world/map';
import { AvatarModel, type Pose } from './avatars';
import { COUNTDOWN_MS, courseOf, displaysOf, type Display } from './display';
import type { EngineEvents, EngineOptions, EngineText, FrameInput, Insets, Quality, ViewEngine } from './engine';
import { makeIsland, makeSky, makeWater } from './island';
import { Rig, type CamMode, type Look, type Shot } from './rig';
import { clear } from './solid';
import { MazeView, Particles, RaceView, type Placement } from './venues';

interface Actor { model: AvatarModel; x: number; y: number; z: number; h: number; s: number; pose: Pose; saddle: THREE.Object3D | null; label: HTMLElement; name: HTMLElement; bubble: HTMLElement; text: string; seen: number; stage: boolean }
const FALLBACK: Avatar = { shape: 'round', color: '#c9c3d8', accent: '#fff1d6', eyes: 'dot', accessory: 'none', image: null };
const V = new THREE.Vector3(), el = (cls: string, parent: HTMLElement, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
export function webglAvailable() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2')); } catch { return false; } }

export class Scene3D implements ViewEngine {
  readonly kind = '3d'; private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private rig = new Rig(); private sun = new THREE.DirectionalLight('#fff3dc', 2.5); private island = makeIsland(); private water = makeWater(); private fx = new Particles(); private race = new RaceView(this.fx);
  private maze = new MazeView([SPRINT_BOARD], { height: 0.8, colors: ['#5fc79c'], scale: 0.6, idle: 'board' }); private garden = new MazeView(SWAP_BOARDS, { height: 0.55, colors: ['#ff9c88', '#58cdc8'], scale: 0.42, idle: 'ground' });
  private actors = new Map<string, Actor>(); private labels: HTMLElement; private signs = new Map<VenueId, { root: HTMLButtonElement; title: HTMLElement; sub: HTMLElement; key: string; half: number }>(); private board: HTMLElement; private boardH = 0; private w = 1; private h = 1; private inset: Insets = { left: 0, right: 0, top: 0, bottom: 0 }; private opt: EngineOptions = { quality: 'auto', still: false, labels: true }; private q: Quality = 'medium'; private scale = 1; private tx: EngineText = { t: (k) => k, msg: () => '', prompt: () => '' };
  private time = 0; private n = 0; private fps = 60; private slow = 0; private frames = 0; private celebrated = new Set<string>(); private replaying = false; private ptr = new Map<number, { x: number; y: number }>(); private drag = 0; private pinch = 0; private ro: ResizeObserver; private off: (() => void)[] = []; private occupied: { x: number; y: number; w: number; h: number }[] = [];

  constructor(private host: HTMLElement, private ev: EngineEvents) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.r.shadowMap.type = THREE.PCFShadowMap; this.r.domElement.className = 'scene-canvas'; this.r.domElement.tabIndex = 0; host.append(this.r.domElement); this.labels = el('labels', host); this.board = el('stage-board', this.labels); this.board.hidden = true;
    this.scene.fog = new THREE.Fog('#d9f0ea', 170, 420); const hemi = new THREE.HemisphereLight('#e6f7ff', '#ffe2b8', 1.75); this.sun.castShadow = true; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 4; this.scene.add(makeSky(), this.water.mesh, this.island.root, hemi, this.sun, this.sun.target, this.race.root, this.maze.root, this.garden.root, this.fx.mesh);
    for (const v of Object.values(VENUES)) { const root = el('sign', this.labels, 'button') as HTMLButtonElement; root.type = 'button'; root.dataset.venue = v.id; root.onclick = () => ev.onVenue(v.id); this.signs.set(v.id, { root, title: el('sign-title', root, 'span'), sub: el('sign-sub', root, 'span'), key: '', half: 80 }); }
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.bind(); this.applyQuality('medium'); this.resize();
  }
  get mode() { return this.rig.mode; }
  private bind() {
    const c = this.r.domElement, on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { c.addEventListener(k, f as EventListener, o); this.off.push(() => c.removeEventListener(k, f as EventListener)); };
    on('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (this.ptr.size === 1) this.drag = 0; this.pinch = 0; });
    on('pointermove', (e) => { const p = this.ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; this.drag += Math.abs(dx) + Math.abs(dy); if (this.ptr.size === 1) this.rig.orbit(dx * 0.006, dy * 0.005); else { const [a, b] = [...this.ptr.values()] as [{ x: number; y: number }, { x: number; y: number }], d = Math.hypot(a.x - b.x, a.y - b.y); if (this.pinch) this.rig.zoom(this.pinch / d); this.pinch = d; } });
    const up = (e: PointerEvent) => { const was = this.ptr.delete(e.pointerId); if (was && e.type === 'pointerup' && this.drag < 7 && !this.ptr.size) { const r = c.getBoundingClientRect(); this.pick(e.clientX - r.left, e.clientY - r.top); } this.pinch = 0; }; on('pointerup', up); on('pointercancel', up);
    on('wheel', (e) => { e.preventDefault(); this.rig.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); }, { passive: false });
    on('keydown', (e) => { const k: Record<string, () => void> = { ArrowLeft: () => this.rig.orbit(0.12, 0), ArrowRight: () => this.rig.orbit(-0.12, 0), ArrowUp: () => this.rig.orbit(0, 0.09), ArrowDown: () => this.rig.orbit(0, -0.09), '+': () => this.rig.zoom(0.88), '=': () => this.rig.zoom(0.88), '-': () => this.rig.zoom(1.14) }; if (k[e.key]) { e.preventDefault(); k[e.key]!(); } });
  }
  private pick(x: number, y: number) {
    let best = '', bd = 44; for (const [k, a] of this.actors) { if (k.startsWith('r:')) continue; this.world(a, 0.9); const p = this.project(V); if (!p) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = k; } } if (best) return this.ev.onAgent(best);
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.rig.camera); const o = ray.ray; if (o.direction.y >= 0) return; const t = -o.origin.y / o.direction.y, v = venueAt({ x: o.origin.x + o.direction.x * t, z: o.origin.z + o.direction.z * t }); if (v) this.ev.onVenue(v);
  }
  private world(a: Actor, up: number) { if (a.saddle) { a.saddle.getWorldPosition(V); V.y += up; } else V.set(a.x, a.y + up * a.s, a.z); return V; }
  private project(v: THREE.Vector3) { v.project(this.rig.camera); return v.z > 1 || v.z < -1 ? null : { x: (v.x * 0.5 + 0.5) * this.w, y: (0.5 - v.y * 0.5) * this.h }; }

  setMode(m: CamMode) { this.rig.set(m); } setOverhead(on: boolean) { this.rig.overhead = on; } setLook(l: Look) { this.rig.look = l; } setText(t: EngineText) { this.tx = t; this.signs.forEach((s) => (s.key = '')); this.r.domElement.setAttribute('aria-label', t.t('a11y.scene')); this.r.domElement.setAttribute('role', 'img'); }
  setInsets(i: Insets) { this.inset = i; this.resize(); }
  setOptions(o: EngineOptions) { const q = this.opt.quality !== o.quality; this.opt = o; this.rig.still = o.still; if (q || !this.frames) this.applyQuality(o.quality === 'auto' ? 'medium' : o.quality); }
  private applyQuality(q: Quality) {
    this.q = q; this.scale = 1; this.r.shadowMap.enabled = q !== 'low'; const s = q === 'high' ? 2048 : 1024; if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(s, s); } this.sun.castShadow = q !== 'low'; this.island.clouds.forEach((c) => (c.visible = q !== 'low'));
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); this.resize();
  }
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), { left, right, top, bottom } = this.inset, cap = this.q === 'high' ? 2 : this.q === 'medium' ? 1.5 : 1; this.w = w; this.h = h; this.r.setPixelRatio(Math.min(devicePixelRatio, cap) * this.scale); this.r.setSize(w, h);
    const fw = Math.max(120, w - left - right), fh = Math.max(120, h - top - bottom); this.rig.aspect = fw / fh; const c = this.rig.camera; c.aspect = w / h; c.fov = 2 * Math.atan(Math.tan((this.rig.fov * Math.PI) / 360) * (h / fh)) * (180 / Math.PI); c.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h); c.updateProjectionMatrix();
  }
  /** Automatic mode trades resolution first, shadows second. It never touches the simulation. */
  private adapt(dt: number) { this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05; if (this.opt.quality !== 'auto' || ++this.frames < 40) return; this.slow = this.fps < 34 ? this.slow + dt : Math.max(0, this.slow - dt); if (this.slow > 1.5) { this.slow = 0; this.frames = 1; if (this.scale > 0.75) { this.scale -= 0.25; this.resize(); } else if (this.q !== 'low') this.applyQuality('low'); } }

  private actor(key: string, avatar: Avatar, at: { x: number; y: number; z: number }) {
    let a = this.actors.get(key); const k = JSON.stringify(avatar);
    if (a && a.model.key !== k) { a.model.dispose(); a.model = new AvatarModel(avatar); this.scene.add(a.model.root); a.saddle = null; }
    if (!a) { const label = el('tag', this.labels), name = el('tag-name', label), bubble = el('tag-bubble', label); bubble.hidden = true; a = { model: new AvatarModel(avatar), ...at, h: 0, s: 1, pose: { moving: false, emote: null }, saddle: null, label, name, bubble, text: '', seen: 0, stage: false }; this.scene.add(a.model.root); this.actors.set(key, a); }
    return a;
  }
  cheer(id: string) { const a = this.actors.get(id); if (a) { const p = this.world(a, 1.9); this.fx.hearts(p.x, p.y, p.z); } }

  private cpu = 0;
  frame(f: FrameInput) { const t = performance.now(); this.draw(f); this.cpu += (performance.now() - t - this.cpu) * 0.05; }
  private draw(f: FrameInput) {
    const dt = Math.min(f.dt, 0.1), still = this.opt.still, { snap } = f; this.time += dt; this.n++; this.adapt(f.dt);
    const D = displaysOf(snap.matches, f.clock, f.replay, f.focus), place = new Map<string, Placement>(), views = new Map(snap.agents.map((a) => [a.id, a])), busy = new Map<string, string>(); this.replaying = !!f.replay;
    for (const m of snap.matches) if (!['showcase', 'finished', 'void'].includes(m.phase)) for (const p of m.players) if (p.status === 'active') busy.set(p.agentId, m.id);
    // A decided match holds nobody back: once the winner is known its players walk on, and whoever already plays elsewhere is only a likeness in the broadcast.
    const by = (d: Display | null) => (id: string, p: Placement) => { if (!d) return; const { match: m, replay } = d; if (!replay && m.phase === 'finished' && f.clock - (m.finishedAt ?? 0) > (m.mode === 'ogiri' ? 12_000 : 4000)) return; const like = replay || (['showcase', 'finished'].includes(m.phase) && (busy.get(id) ?? m.id) !== m.id); if (replay || views.has(id)) place.set((like ? 'r:' : '') + id, p); };
    this.race.update(D.creation_race, dt, still, by(D.creation_race)); this.maze.update(D.maze_sprint, this.time, dt, still, by(D.maze_sprint)); this.garden.update(D.maze_swap, this.time, dt, still, by(D.maze_swap));
    const og = D.ogiri, m = og?.match; if (m && m.phase !== 'lobby' && m.phase !== 'void') m.players.forEach((p, i) => { const s = VENUES.stage.players[i % 5]!, over = m.phase === 'finished', won = over && m.result?.winners.includes(p.agentId); by(og)(p.agentId, { x: s.x, y: 0.96, z: s.z, heading: Math.PI / 2, scale: 1.12, stage: true, pose: { moving: false, emote: won ? 'dance' : m.phase === 'answering' ? (p.submitted ? 'cheer' : 'think') : over ? 'laugh' : null } }); });
    // From far away everyone is drawn larger, like pieces on a board; purely visual.
    const big = 1 + Math.max(0, Math.min(1, (this.rig.cur.r - 55) / 70)) * 0.9;
    // everyone present, plus replay actors
    const keys = new Set<string>([...views.keys(), ...place.keys()]);
    const seen = this.followed();
    for (const key of keys) {
      const v = views.get(key.replace(/^r:/, '')), ghost = key.startsWith('r:'), p = place.get(key), a = this.actor(key, v?.avatar ?? f.replay?.looks?.[key.replace(/^r:/, '')] ?? FALLBACK, p ?? { x: v!.x, y: 0, z: v!.z });
      const tx = p?.x ?? v!.x, ty = p?.y ?? 0, tz = p?.z ?? v!.z, th = p?.heading ?? v!.heading, d = Math.hypot(tx - a.x, tz - a.z), k = p?.glide && d < 3 ? 1 : 1 - Math.exp(-dt * (d > 4 && !still ? 5 : 11)); a.seen = this.n; a.stage = !!p?.stage;
      if (d > 45 || (still && d > 3)) { a.x = tx; a.z = tz; a.y = ty; } else { a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; const hop = p && d > 1.2 ? Math.min(2.4, d * 0.4) : 0; a.y += (ty + hop - a.y) * k; } a.h += Math.atan2(Math.sin(th - a.h), Math.cos(th - a.h)) * Math.min(1, dt * 10); a.s += ((p?.scale ?? 1) * (p ? 1 + (big - 1) * 0.45 : big) - a.s) * Math.min(1, dt * 8);
      a.pose = p?.pose ?? { moving: v!.moving, emote: v!.emote }; if (p && !ghost && v!.emote && !p.pose.emote && !p.pose.seated) a.pose = { ...p.pose, emote: v!.emote };
      const root = a.model.root, saddle = p?.saddle ?? null; if (saddle !== a.saddle) { a.saddle = saddle; (saddle ?? this.scene).add(root); }
      a.model.update(dt, this.time, a.pose, still); if (saddle) { root.position.set(0, 0, 0); root.rotation.y = 0; root.scale.setScalar(1); } else { root.position.set(a.x, a.y + root.position.y, a.z); root.scale.setScalar(a.s); }
      root.rotation.set(0, saddle ? 0 : a.h, 0, 'YXZ'); if (a.model.figure && !(key === seen && this.rig.look === 'behind')) this.present(a, saddle ? this.headingOf(key) : null); root.visible = !(key === seen && this.rig.look === 'eyes');
    }
    for (const [k, a] of this.actors) if (a.seen !== this.n) { a.model.dispose(); a.label.remove(); this.actors.delete(k); }
    for (const d of Object.values(D)) if (d?.match.result?.winners.length && d.match.phase === 'finished' && !d.replay && !this.celebrated.has(d.match.id)) { this.celebrated.add(d.match.id); if (f.clock - (d.match.finishedAt ?? 0) < 4000 && !still) for (const w of d.match.result.winners) { const a = this.actors.get(w); if (a) { const p = this.world(a, 2); this.fx.burst(p.x, p.y, p.z); } } }
    this.fx.update(dt); this.island.update(this.time, dt, still); if (!still) this.water.update(this.time);
    const who = seen ? this.actors.get(seen) : undefined, look = who ? this.rig.look : 'orbit', fov = look === 'eyes' ? 62 : look === 'behind' ? 46 : 34, near = look === 'eyes' ? 0.08 : 0.5; if (fov !== this.rig.fov || near !== this.rig.camera.near) { this.rig.fov = fov; this.rig.camera.near = near; this.resize(); }
    if (who && look === 'eyes') { const h = this.headingOf(seen!, true), p = this.world(who, who.saddle ? 1.3 : who.s < 0.9 ? 0.95 : 1.25); this.rig.through(dt, { x: p.x + Math.sin(h) * 0.35 * who.s, y: p.y, z: p.z + Math.cos(h) * 0.35 * who.s, h }); } else this.rig.update(dt, this.shot(D)); this.light(); this.r.render(this.scene, this.rig.camera); this.drawLabels(f, D, views);
  }
  /** The actor the camera follows. During a replay that is the player of the replay; while a race of somebody who is already thinking about the next game is still on air, it is the rider. */
  private followed() { const m = this.rig.mode; if (!m.startsWith('agent:')) return null; const id = m.slice(6), like = `r:${id}`; return this.actors.has(like) && (this.replaying || this.actors.get(like)!.saddle) ? like : this.actors.has(id) ? id : this.actors.has(like) ? like : null; }
  /** Direction of the body, or where a rider looks: a little further along the bend. */
  private headingOf(key: string, look = false) { const a = this.actors.get(key), r = a?.saddle && this.race.runners.find((x) => x.agentId === key.replace(/^r:/, '')); return r ? (look ? r.ahead : r.heading) : a?.h ?? 0; }
  /** A picture is flat by nature: it turns its face to the audience and leans back when it is watched from above, so it can always be recognised. */
  private present(a: Actor, horse: number | null) {
    const cam = this.rig.camera.position, near = this.rig.mode.startsWith('agent:') && this.rig.look !== 'orbit', c = near ? Math.atan2(cam.x - a.x, cam.z - a.z) : this.rig.cur.theta, lean = near ? 0 : Math.max(0, Math.min(1, (1.15 - this.rig.cur.phi) / 1.15)) * 0.95, h = horse ?? a.h, yaw = c + Math.sin(h - c) * (horse === null ? 0.75 : 0.5) * (1 - lean);
    a.model.root.rotation.set(horse === null ? -lean : 0, yaw - (horse ?? 0), 0, 'YXZ');
  }
  private outward(id: string) { const h = this.race.runners.find((r) => r.agentId === id)?.heading ?? Math.PI / 2; return Math.atan2(-Math.cos(h), Math.sin(h)); }
  private shot(D: ReturnType<typeof displaysOf>): Partial<Shot> | null {
    const mode = this.rig.mode;
    if (mode.startsWith('agent:')) { const key = this.followed(), a = key && this.actors.get(key); if (!a) return null; if (this.rig.look === 'behind') { const p = this.world(a, a.saddle ? 1.5 : 1.35); return { x: p.x, y: p.y, z: p.z, r: a.saddle ? 9.5 : 3 + 4.6 * a.s, phi: a.s < 0.9 ? 0.72 : 1.3, theta: this.headingOf(key, true) + Math.PI }; } const p = this.world(a, 1.0); return { x: p.x, y: p.y, z: p.z, r: a.s < 0.9 ? 9 : a.saddle ? 14 : 12.5, phi: a.s < 0.9 ? 0.55 : 1.16, ...(a.saddle ? { theta: this.outward(key.replace(/^r:/, '')) + 0.5 } : {}) }; }
    if (mode === 'racecourse' && D.creation_race && this.race.racing && !this.opt.still) {
      const rs = [...this.race.runners].sort((a, b) => a.rank - b.rank), t = this.race.t - COUNTDOWN_MS, c = courseOf(D.creation_race.match.race!.run.courseId), head = rs.slice(0, 3), x = head.reduce((s, r) => s + r.x, 0) / head.length, z = head.reduce((s, r) => s + r.z, 0) / head.length, lead = rs[0]!, spread = Math.max(...head.map((r) => Math.hypot(r.x - x, r.z - z)));
      const o = Math.atan2(-Math.cos(lead.heading), Math.sin(lead.heading)); const near = Math.max(16, 13 + spread * 2.2); if (t < 0) return { x, y: 1.6, z, theta: o + ([0.75, 0.45, 1.05, 0.2, -0.3, -0.6].find((k) => clear({ x, y: 1.6, z }, o + k, 1.24, 15)) ?? 0.75), phi: 1.24, r: 15 }; const left = c.length - lead.dist; if (left < 45 || D.creation_race.t === Infinity) return { x: -17 + 2, y: 1.8, z: z * 0.2 + (-38 + 8.2) * 0.8, theta: o + 0.55, phi: 1.2, r: 19 }; return { x, y: 1.4, z, theta: o + Math.sin(t / 5200) * 0.45, phi: 1.13, r: near };
    }
    if (mode === 'stage' && D.ogiri && D.ogiri.match.phase === 'finished') { const i = D.ogiri.match.players.findIndex((p) => D.ogiri!.match.result?.winners.includes(p.agentId)); if (i >= 0) return { z: STAGE.z + (VENUES.stage.players[i % 5]!.z - STAGE.z) * 0.45, r: 14.5 }; }
    return null;
  }
  private light() { const fog = this.scene.fog as THREE.Fog; fog.near = this.rig.cur.r + 60; fog.far = this.rig.cur.r + 320; const c = this.rig.cur, half = Math.min(72, Math.max(16, Math.ceil((c.r * 0.62) / 8) * 8)), s = this.sun.shadow.camera, step = (half * 2) / this.sun.shadow.mapSize.x, sx = Math.round(c.x / step) * step, sz = Math.round(c.z / step) * step; this.sun.target.position.set(sx, 0, sz); this.sun.position.set(sx + 42, 78, sz + 40); if (s.right !== half) { s.left = s.bottom = -half; s.right = s.top = half; s.near = 5; s.far = 190; s.updateProjectionMatrix(); } }

  // ---------- HTML labels: always textContent, never markup ----------
  private put(e: HTMLElement, x: number, y: number, show: boolean, w = 0, h = 0, solid = true) {
    if (show && solid) { const b = { x: x - w / 2, y: y - h, w, h }; if (this.occupied.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y)) show = false; else this.occupied.push(b); }
    e.style.visibility = show ? 'visible' : 'hidden'; if (show) e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; return show;
  }
  private drawLabels(f: FrameInput, D: ReturnType<typeof displaysOf>, views: Map<string, FrameInput['snap']['agents'][number]>) {
    this.occupied = []; const { mode } = this.rig, follow = this.followed(), cam = this.rig.camera.position, r = this.rig.cur.r, far = r > 58 && !follow, small = this.w <= 700;
    const list = [...this.actors].map(([k, a]) => {
      const ghost = k.startsWith('r:'), id = ghost ? k.slice(2) : k, v = views.get(id), line = ghost ? null : v?.bubble, og = D.ogiri; let text = line ? line.text ?? (line.msg ? this.tx.msg(line.msg) : '') : '', think = false;
      if (a.stage && og?.match.phase === 'finished' && mode === 'stage') text = og.match.ogiri?.entries.find((x) => x.agentId === id)?.answer ?? text;
      if (!text && !ghost && v?.thinking && !far) { text = '…'; think = true; }
      return { k, a, v, ghost, id, text, think, d: this.world(a, 1.75).distanceTo(cam) };
    }).sort((a, b) => Number(b.k === follow) - Number(a.k === follow) || Number(!!b.text && !b.think) - Number(!!a.text && !a.think) || a.d - b.d);
    const tag = ({ k, a, d, v, ghost, id, text, think }: (typeof list)[number]) => {
      const name = v?.name ?? f.replay?.match.players.find((p) => p.agentId === id)?.name ?? '', p = this.project(this.world(a, a.saddle ? 1.55 : 2.05)); if (a.name.textContent !== name) a.name.textContent = name; a.label.dataset.state = v && !ghost ? v.presence : 'replay'; a.label.dataset.mine = String(!!v?.mine);
      if (a.text !== text) { a.text = text; a.bubble.textContent = text; a.bubble.hidden = !text; a.bubble.dataset.think = String(think); }
      const w = Math.max(48, name.length * 9 + 20), hidden = k === follow && this.rig.look === 'eyes', shown = this.put(a.label, p?.x ?? 0, p?.y ?? 0, !!p && !hidden && (text ? this.opt.labels || !think : this.opt.labels && d < 190 && !(far && small)), text ? Math.min(230, w + text.length * 8) : w, text ? 62 : 22); a.name.hidden = !this.opt.labels; a.label.style.zIndex = shown ? String(text && !think ? 950 : Math.max(1, 900 - Math.round(d))) : '0';
    };
    // What somebody says goes first, then the signs, then everybody else's names.
    for (const x of list) if (x.text && !x.think) tag(x);
    for (const [id, s] of this.signs) { const v = VENUES[id], d = v.mode ? D[v.mode] : null, near = mode === id || (!far && mode !== 'home'); V.set(id === 'stage' ? v.center.x - 3 : v.center.x, id === 'stage' ? 9.8 : id === 'plaza' ? 5.4 : id === 'racecourse' ? 3 : 3.2, v.center.z); const p = this.project(V), sub = d ? this.tx.t(`phase.${d.match.phase}`) : '', key = `${id}${sub}${d?.match.phase}`; if (key !== s.key) { s.key = key; s.title.textContent = this.tx.t(`venue.${id}`); s.sub.textContent = v.mode ? `${this.tx.t(`mode.${v.mode}`)}${this.w > 700 ? ` · ${sub}` : ''}` : ''; s.sub.hidden = !v.mode; s.root.dataset.live = String(!!d && !['lobby', 'void', 'finished'].includes(d.match.phase)); s.half = s.root.offsetWidth / 2 + 6; } this.put(s.root, p && p.x > -s.half && p.x < this.w + s.half ? Math.max(s.half, Math.min(this.w - s.half, p.x)) : p?.x ?? 0, p?.y ?? 0, !!p && !near, this.w > 700 ? 150 : 104, v.mode ? 44 : 28); }
    const og = D.ogiri?.match, showBoard = mode === 'stage' && !!og?.ogiri && this.w > 900; if (this.board.hidden === showBoard) this.board.hidden = !showBoard; if (showBoard) { V.set(STAGE.x - 3, 6.7, STAGE.z); const p = this.project(V), t = this.tx.t('ogiri.prompt') + '\n' + this.tx.prompt(og!.ogiri!.promptId); if (this.board.textContent !== t) { this.board.textContent = t; this.boardH = this.board.offsetHeight; } /* stays below the header when the camera moves in */ this.put(this.board, p?.x ?? 0, Math.max(p?.y ?? 0, this.boardH + 104), !!p, 0, 0, false); }
    for (const x of list) if (!x.text || x.think) tag(x);
  }
  stats() { const i = this.r.info.render; return { fps: Math.round(this.fps), cpuMs: +this.cpu.toFixed(2), calls: i.calls, triangles: i.triangles, quality: `${this.q}×${this.scale}` }; }
  dispose() { this.ro.disconnect(); this.off.forEach((o) => o()); this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); }); this.r.dispose(); this.r.domElement.remove(); this.labels.remove(); }
}
