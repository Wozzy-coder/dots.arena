import * as THREE from 'three';
import type { Avatar } from '../../shared/types';
import { islandDef, terrainOf } from '../../shared/world/islands';
import type { IslandDef, IslandId, Venue, VenueId } from '../../shared/world/terrain';
import { AvatarModel, type Pose } from './avatars';
import { displaysOf, engagedIn, lingers, onAir, toldAt, type Display } from './display';
import type { EngineEvents, EngineOptions, EngineText, FrameInput, Insets, Quality, ViewEngine } from './engine';
import { viewFor } from './games';
import { Hands } from './hands';
import { loadIsland } from './islands';
import { sea, skyDome } from './kit';
import { Particles } from './particles';
import { defaultShots, Rig, type CameraEvents, type CamMode, type Look, type Shot } from './rig';
import { Solids } from './solid';
import { Monuments } from './monuments';
import { meet, placeNames, threadOf, type Box, type Form, type Spot, type Wish } from './names';
import { full, prepare, slim } from './thin';
import type { IslandScene, Placement, VenueView, ViewFrame } from './view';

interface Actor { model: AvatarModel; x: number; y: number; z: number; h: number; s: number; pose: Pose; saddle: THREE.Object3D | null; label: HTMLElement; name: HTMLElement; bubble: HTMLElement; /** from a name that had to move to its head */ thread: HTMLElement; text: string; /** half the width of the bubble, and its height */ half: number; high: number; /** size of the name, whole and shortened */ wide: number; short: number; line: number; /** where the name is seen now, on its way to its place, and how far the bubble is moved aside */ dx: number; dy: number; lean: number; shown: boolean; /** how far it has sunk to keep clear of what lies at the top */ sink: number; seen: number; moved: number; /** the game it is drawn in, and what it says there */ view: VenueView | null; venue: VenueId | null; says?: string; eyes?: number; desk?: boolean }
/** `lean` = how far the bubble is moved aside, `drop` = how much lower than the name the whole label ends, `foot` = how much further down the bubble is. */
interface Tag extends Form { lean: number; drop: number; foot?: number }
interface Sign { venue: Venue; at: { x: number; y: number; z: number }; root: HTMLButtonElement; title: HTMLElement; sub: HTMLElement; key: string; half: number; high: number }
/** Everything that belongs to the island on the screen and goes away with it. */
interface Stage { def: IslandDef; land: IslandScene; root: THREE.Group; water: ReturnType<typeof sea> | null; views: { venue: Venue; mode: Venue['modes'][number]; view: VenueView; /** it is drawn with the simplest shapes */ far: boolean }[]; /** the land is drawn with fewer triangles */ thin: boolean; /** its simple shapes are ready, or being made */ simple: boolean | 'soon'; signs: Map<VenueId, Sign>; monuments: Monuments; plates: Map<string, HTMLElement>; since: number }
const FALLBACK: Avatar = { shape: 'round', color: '#c9c3d8', accent: '#fff1d6', eyes: 'dot', accessory: 'none', image: null };
const V = new THREE.Vector3(), el = (cls: string, parent: HTMLElement, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
/** Frees what a part of the scene holds on the graphics card. Shapes and materials that characters share stay. */
export function free(root: THREE.Object3D) {
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.geometry) return; if (!m.geometry.userData.shared) full(m.geometry).dispose(); for (const x of [m.material].flat()) { if (!x || x.userData.shared) continue; for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose(); x.dispose(); } if (o instanceof THREE.InstancedMesh) o.dispose(); }); root.removeFromParent();
}
export function webglAvailable() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2')); } catch { return false; } }

export class Scene3D implements ViewEngine {
  readonly kind = '3d'; private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private rig = new Rig(); private hemi = new THREE.HemisphereLight('#e6f7ff', '#ffe2b8', 1.75); private sun = new THREE.DirectionalLight('#fff3dc', 2.5); private sunFrom: [number, number, number] = [42, 78, 40]; private fx = new Particles();
  private at: Stage | null = null; private want: IslandId | null = null; private retryAt = 0; private gone = false; private veil: HTMLElement;
  private actors = new Map<string, Actor>(); private away: AvatarModel[] = []; private labels: HTMLElement; private board: HTMLElement; /** size of the card above the venue, and where it stands when it does not follow the venue */ private card = { w: 0, h: 0, top: 104, at: null as { x: number; y: number } | null }; /** what somebody says needs the room of the card */ private crowd = false; /** where the controls of the page lie over the scene */ private hud: Box[] = []; private asked = 0; private w = 1; private h = 1; private inset: Insets = { left: 0, right: 0, top: 0, bottom: 0 }; private opt: EngineOptions = { quality: 'auto', still: false, labels: true }; private q: Quality = 'medium'; private scale = 1; private tx: EngineText = { t: (k) => k, msg: () => '', prompt: () => '' };
  private time = 0; private n = 0; private fps = 60; private slow = 0; private frames = 0; private celebrated = new Set<string>(); private replaying = false; private hands: Hands; private ro: ResizeObserver; /** the place under the spot the visitor moved the camera to */ private over: VenueId | null = null; /** where the camera was a picture ago */ private was = new THREE.Vector3(); private occupied: Box[] = []; private spots = new Map<string, Spot>();

  constructor(private host: HTMLElement, private ev: EngineEvents & CameraEvents) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.r.shadowMap.type = THREE.PCFShadowMap; this.r.domElement.className = 'scene-canvas'; this.r.domElement.tabIndex = 0; host.append(this.r.domElement); this.labels = el('labels', host); this.board = el('stage-board', this.labels); this.board.hidden = true; this.veil = el('veil', host);
    this.scene.fog = new THREE.Fog('#d9f0ea', 170, 420); this.sun.castShadow = true; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 4; this.scene.add(this.hemi, this.sun, this.sun.target, this.fx.mesh);
    this.hands = this.grip(); this.ro = new ResizeObserver(() => { this.resize(); if (this.at) this.r.render(this.scene, this.rig.camera); }); this.ro.observe(host); this.applyQuality('medium'); this.resize(); document.fonts.addEventListener('loadingdone', this.measure);
  }

  // ---------- islands ----------
  /** Only the island somebody looks at is loaded. The old one stays on the screen until the new one is ready, and is then freed. */
  private async goTo(id: IslandId) {
    const def = islandDef(id); if (!def || this.want === id || performance.now() < this.retryAt) return; this.want = id; const veil = !!this.at && !this.opt.still; if (veil) this.veil.dataset.on = 'true';
    try {
      const [land] = await Promise.all([loadIsland(def), veil && new Promise((r) => setTimeout(r, 200))]), q = this.q; land.quality?.(q); if (q === 'low') await prepare(land.root);
      if (this.gone || this.want !== id) return free(land.root); if (q !== this.q) land.quality?.(this.q); this.leave(); this.enter(def, land, q === 'low'); this.ev.onReady?.(id);
    } catch (e) { console.error(e); if (this.want === id) { this.want = null; this.retryAt = performance.now() + 4000; } } finally { if (this.want === id || !this.want) this.veil.dataset.on = 'false'; }
  }
  private leave() {
    const { at } = this; for (const a of this.actors.values()) { this.rest(a.model); a.label.remove(); } this.actors.clear(); this.fx.clear(); this.over = null; if (!at) return;
    for (const v of at.views) v.view.dispose?.(); for (const s of at.signs.values()) s.root.remove(); for (const e of at.plates.values()) e.remove(); free(at.root); this.at = null;
  }
  private enter(def: IslandDef, land: IslandScene, simple: boolean) {
    const { air } = land, solids = new Solids(def, land.shapes), water = air.sea ? sea(air.sea, land.coast) : null, root = new THREE.Group(), signs = new Map<VenueId, Sign>(), monuments = new Monuments(def.id, free);
    const views = def.venues.flatMap((venue) => venue.modes.map((mode) => ({ venue, mode, view: viewFor(mode, { venue, tint: land.tint, fx: this.fx, solids }), far: false })));
    root.add(skyDome(air.sky), land.root, ...(water ? [water.mesh] : []), ...views.map((v) => v.view.root), monuments.root); this.scene.add(root);
    (this.scene.fog as THREE.Fog).color.set(air.fog); this.hemi.color.set(air.hemi.up); this.hemi.groundColor.set(air.hemi.down); this.hemi.intensity = air.hemi.power; this.sun.color.set(air.sun.color); this.sun.intensity = air.sun.power; this.sunFrom = air.sun.from;
    for (const v of def.venues) {
      if (v.kind === 'room') continue; const e = el('sign', this.labels, 'button') as HTMLButtonElement, o = land.signs?.[v.id]; e.type = 'button'; e.dataset.venue = v.id; e.onclick = () => this.ev.onVenue(v.id);
      signs.set(v.id, { venue: v, at: { x: o?.x ?? v.center.x, y: o?.y ?? 3.2, z: o?.z ?? v.center.z }, root: e, title: el('sign-title', e, 'span'), sub: el('sign-sub', e, 'span'), key: '', half: 80, high: 44 });
    }
    this.rig.solids = solids; this.rig.reach = def.walkR; this.rig.shots = { ...defaultShots(def), ...land.shots } as Record<string, Shot>; if (this.frames) this.rig.arrive(); this.rig.head(); this.at = { def, land, root, water, views, signs, monuments, plates: new Map(), since: this.time, thin: false, simple };
  }
  get mode() { return this.rig.mode; }
  /** How many pixels a metre is high at that distance from the camera. A big window does not count as more than one of 800 pixels: low quality has to stay light there too. */
  private sharp(d: number) { return (Math.min(this.h, 800) * this.r.getPixelRatio()) / (2 * Math.max(1, d) * Math.tan((this.rig.camera.fov * Math.PI) / 360)); }
  /** In low quality, what is small in the picture is drawn with fewer triangles. It counts where the camera goes: whatever will be near has its full shape as soon as somebody sets out, while it is still small, and becomes simple again only when the camera has come to rest, and at a place only when it is so small that nobody sees it. The margin keeps what lies on the border from changing all the time. */
  private grade(at: Stage, dt: number) {
    const low = this.q === 'low', { cur, goal, camera: { position: cam }, mode } = this.rig, fresh = this.time - at.since < 2, rest = fresh || cam.distanceTo(this.was) <= cur.r * dt * 0.3, back = fresh || mode === 'home' ? 1 : 0.6, simple = (was: boolean, d: number, size: number, limit: number) => { const px = size * this.sharp(d); return low && (was ? px < limit * 1.12 : rest && px < limit * back); };
    const thin = simple(at.thin, Math.min(cur.r, goal.r), 1, 12); if (thin && !at.simple) { at.simple = 'soon'; void prepare(at.land.root).then(() => { at.simple = true; }); } if (thin !== at.thin && (!thin || at.simple === true)) { slim(at.land.root, (at.thin = thin), 0.8, false); if (!thin) at.simple = false; /* other things of it may be in view next time */ } at.monuments.simple(at.thin);
    const near = (p: THREE.Vector3) => Math.min(p.distanceTo(cam), p.distanceTo(goal.at)); for (const v of at.views) v.far = v.venue.id !== mode && simple(v.far, near(V.set(v.venue.center.x, 0, v.venue.center.z)) - v.venue.radius, 1, 20);
    for (const a of this.actors.values()) a.model.thin(simple(a.model.few, near(this.world(a, 1)), 1.95 * a.s, 56)); this.was.copy(cam);
  }
  /** The camera follows the hand. Moving it lets go of the place or the agent it was at, and says so. */
  private grip() {
    const { rig } = this, moved = (was: CamMode) => { this.over = (this.at && terrainOf(this.at.def.id).venueAt(rig.spot)) ?? null; if (was !== 'free') this.ev.onFree(); };
    return new Hands(this.host, this.r.domElement, {
      loose: () => rig.mode === 'free', turn: (dx, dy) => rig.orbit(dx * 0.006, dy * 0.005), slide: (dx, dy, held) => { const was = rig.mode; rig.slide(dx, dy, this.h, held); moved(was); },
      zoom: (k, at) => { if (at && rig.mode === 'free') rig.zoomAt(k, at.x - (this.w + this.inset.left - this.inset.right) / 2, at.y - (this.h + this.inset.top - this.inset.bottom) / 2, this.h); else rig.zoom(k); },
      pick: ({ x, y }, twice) => { const p = this.pick(x, y), was = rig.mode; if (p && twice) { rig.visit(p.x, p.z); moved(was); } },
    }, false);
  }
  /** Chooses the agent or the place there; else answers with the spot on the ground. */
  private pick(x: number, y: number): { x: number; z: number } | null {
    let best = '', bd = 44; for (const [k, a] of this.actors) { if (k.startsWith('r:')) continue; this.world(a, 0.9); const p = this.project(V); if (!p) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = k; } } if (best) { this.ev.onAgent(best); return null; }
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.rig.camera); const o = ray.ray; if (o.direction.y >= 0) return null; const t = -o.origin.y / o.direction.y, p = { x: o.origin.x + o.direction.x * t, z: o.origin.z + o.direction.z * t }, v = this.at && terrainOf(this.at.def.id).venueAt(p); if (!v) return p; this.ev.onVenue(v); return null;
  }
  private world(a: Actor, up: number) { if (a.saddle) { a.saddle.getWorldPosition(V); V.y += up; } else V.set(a.x, a.y + up * a.s, a.z); return V; }
  private project(v: THREE.Vector3) { v.project(this.rig.camera); return v.z > 1 || v.z < -1 ? null : { x: (v.x * 0.5 + 0.5) * this.w, y: (0.5 - v.y * 0.5) * this.h }; }

  aim(x: Partial<Shot>) { this.rig.fixed = x; } setMode(m: CamMode) { this.rig.set(m); this.survey(); } setOverhead(on: boolean) { this.rig.overhead = on; } setLook(l: Look) { this.rig.look = l; } setText(t: EngineText) { this.tx = t; this.at?.signs.forEach((s) => (s.key = '')); this.r.domElement.setAttribute('aria-label', `${t.t('a11y.scene')} ${t.t('cam.hint.keys')}`); this.r.domElement.setAttribute('role', 'img'); }
  setInsets(i: Insets) { this.inset = i; this.resize(); this.measure(); }
  setOptions(o: EngineOptions) { const q = this.opt.quality !== o.quality; this.opt = o; this.rig.still = o.still; if (q || !this.frames) this.applyQuality(o.quality === 'auto' ? 'medium' : o.quality); }
  private applyQuality(q: Quality) {
    this.q = q; this.scale = 1; this.r.shadowMap.enabled = q !== 'low'; const s = q === 'high' ? 2048 : 1024; if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(s, s); } this.sun.castShadow = q !== 'low'; slim(this.fx.mesh, q === 'low');
    // An island may build itself anew for another quality, so it gets its full shapes back first.
    if (this.at) { if (this.at.thin) slim(this.at.land.root, (this.at.thin = false)); this.at.simple = false; this.at.land.quality?.(q); }
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); this.resize();
  }
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), { left, right, top, bottom } = this.inset, cap = this.q === 'high' ? 2 : this.q === 'medium' ? 1.5 : 1, ratio = Math.min(devicePixelRatio, cap) * this.scale;
    // Setting the size empties the picture, so only when it is another one.
    if (w !== this.w || h !== this.h || ratio !== this.r.getPixelRatio()) { this.w = w; this.h = h; this.r.setPixelRatio(ratio); this.r.setSize(w, h); this.measure(); }
    const fw = Math.max(120, w - left - right), fh = Math.max(120, h - top - bottom); this.rig.aspect = fw / fh; const c = this.rig.camera; c.aspect = w / h; c.fov = 2 * Math.atan(Math.tan((this.rig.fov * Math.PI) / 360) * (h / fh)) * (180 / Math.PI); c.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h); c.updateProjectionMatrix();
  }
  /** After a change of the layout words break differently, and the controls lie somewhere else. */
  private measure = () => { this.survey(); this.board.dataset.text = ''; for (const a of this.actors.values()) { a.text = '\0'; a.wide = 0; } this.at?.signs.forEach((s) => (s.key = '')); };
  private survey() { this.asked = this.time; const o = this.host.getBoundingClientRect(); this.hud = [...(this.host.parentElement?.querySelectorAll('.top > *, .tools, .dock, .panel, .deck > *, .player, .toast, .news > *') ?? [])].map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height).map((b) => ({ x: b.x - o.x, y: b.y - o.y, w: b.width, h: b.height })); }
  /** Automatic mode trades resolution first, shadows second. It never touches the simulation. */
  private adapt(dt: number) { this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05; if (this.opt.quality !== 'auto' || ++this.frames < 40) return; this.slow = this.fps < 34 ? this.slow + dt : Math.max(0, this.slow - dt); if (this.slow > 1.5) { this.slow = 0; this.frames = 1; if (this.scale > 0.75) { this.scale -= 0.25; this.resize(); } else if (this.q !== 'low') this.applyQuality('low'); } }

  /** Characters come and go all the time, between the islands too, so the last ones that left are kept for their return. */
  private model(avatar: Avatar) { const key = JSON.stringify(avatar), i = this.away.findIndex((m) => m.key === key), m = i < 0 ? new AvatarModel(avatar) : this.away.splice(i, 1)[0]!; m.thin(!!this.at?.thin); this.scene.add(m.root); return m; }
  private rest(m: AvatarModel) { if (m.lost) return m.dispose(); m.root.removeFromParent(); this.away.push(m); if (this.away.length > 12) this.away.shift()!.dispose(); }
  private actor(key: string, avatar: Avatar, at: { x: number; y: number; z: number }) {
    let a = this.actors.get(key);
    if (a && !a.model.is(avatar)) { this.rest(a.model); a.model = this.model(avatar); a.saddle = null; }
    if (!a) { const label = el('tag', this.labels), name = el('tag-name', label), bubble = el('tag-bubble', label), thread = el('tag-thread', label); bubble.hidden = thread.hidden = true; a = { model: this.model(avatar), ...at, h: 0, s: 1, pose: { moving: false, emote: null }, saddle: null, label, name, bubble, thread, text: '', half: 0, high: 0, wide: 0, short: 0, line: 0, dx: 0, dy: 0, lean: 0, shown: false, sink: 0, seen: 0, moved: -9, view: null, venue: null }; this.actors.set(key, a); this.puff(key, at); }
    return a;
  }
  /** Somebody comes to or leaves this island. Nothing is shown while the island itself has just been opened. */
  private puff(key: string, p: { x: number; y: number; z: number }) { if (this.at && this.time - this.at.since > 1.5 && !key.startsWith('r:') && !this.opt.still) this.fx.puff(p.x, p.y, p.z); }
  cheer(id: string) { const a = this.actors.get(id); if (a) { const p = this.world(a, 1.9); this.fx.hearts(p.x, p.y, p.z); } }

  private cpu = 0;
  frame(f: FrameInput) { const t = performance.now(); this.draw(f); this.cpu += (performance.now() - t - this.cpu) * 0.05; }
  private draw(f: FrameInput) {
    if (this.want !== f.island) void this.goTo(f.island); const { at } = this;
    const dt = Math.min(f.dt, 0.1), still = this.opt.still, { snap } = f; this.time += dt; this.n++; if (this.time - this.asked > 0.5) this.survey(); this.adapt(f.dt); if (!at) { this.r.render(this.scene, this.rig.camera); return; }
    const D = displaysOf(at.def.venues.map((v) => v.id), snap.matches, f.clock, f.replay, f.focus, f.star), place = new Map<string, Placement & { view: VenueView; venue: VenueId }>(), views = new Map(snap.agents.filter((a) => a.island === at.def.id).map((a) => [a.id, a])), all = new Map(snap.agents.map((a) => [a.id, a])), busy = engagedIn(snap.matches); this.replaying = !!f.replay;
    const names = new Map([...(f.replay?.match.players ?? []), ...[...D.values()].flatMap((d) => d.match.players)].map((p) => [p.agentId, p.name]));
    this.grade(at, dt); const seen = this.followed(), eyes = seen && this.rig.look === 'eyes' ? seen.replace(/^r:/, '') : null;
    for (const { venue, mode, view, far } of at.views) {
      const d = D.get(venue.id), mine = d?.match.mode === mode ? d : null, frame: ViewFrame = { time: this.time, dt, still, far, eyes, tx: this.tx, name: (id) => all.get(id)?.name ?? names.get(id) ?? '', place: (id, p) => {
        // A match holds nobody back who has done their part: whoever already plays elsewhere, or is on another island, is only a likeness here.
        if (!mine) return; const { match: m, replay } = mine; if (!replay && !lingers(m, f.clock)) return;
        const like = replay || (busy.get(id) ?? m.id) !== m.id || !views.has(id); if (like && !replay && f.replay?.match.players.some((x) => x.agentId === id)) return; if (replay || all.has(id) || p.stage) place.set((like ? 'r:' : '') + id, { ...p, view, venue: venue.id });
      } };
      view.update(mine, frame);
    }
    // From far away everyone is drawn larger, like pieces on a board; purely visual.
    const cam = this.rig.camera.position, big = 1 + Math.max(0, Math.min(1, (this.rig.cur.r - 55) / 70)) * 0.9;
    // everyone present, plus replay actors
    // Whoever happens to stand where a replay is shown would stand in the way of it.
    const keys = new Set<string>([...[...views].filter(([id, a]) => !f.replay || place.has(id) || a.venue !== f.replay.match.venue).map(([id]) => id), ...place.keys()]);
    for (const key of keys) {
      const v = views.get(key.replace(/^r:/, '')), ghost = key.startsWith('r:'), p = place.get(key), id = key.replace(/^r:/, ''), a = this.actor(key, (v ?? all.get(id))?.avatar ?? f.replay?.looks?.[id] ?? FALLBACK, p ?? { x: v!.x, y: 0, z: v!.z });
      const tx = p?.x ?? v!.x, ty = p?.y ?? 0, tz = p?.z ?? v!.z, th = p?.heading ?? v!.heading, d = Math.hypot(tx - a.x, tz - a.z), k = p?.glide && d < 3 ? 1 : 1 - Math.exp(-dt * (d > 4 && !still ? 5 : 11)); a.seen = this.n; a.view = p?.view ?? null; a.venue = p?.venue ?? null; a.says = p?.says; a.eyes = p?.eyes; a.desk = p?.desk;
      if (d > 45 || (still && d > 3)) { a.x = tx; a.z = tz; a.y = ty; } else { a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; const hop = p && d > 1.2 ? Math.min(2.4, d * 0.4) : 0; a.y += (ty + hop - a.y) * k; } a.h += Math.atan2(Math.sin(th - a.h), Math.cos(th - a.h)) * Math.min(1, dt * 10); a.s += ((p?.scale ?? 1) * (p ? 1 + (big - 1) * 0.45 : big) - a.s) * Math.min(1, dt * 8);
      a.pose = p?.pose ?? { moving: v!.moving, emote: v!.emote }; if (a.pose.moving) a.moved = this.time; if (p && !ghost && v!.emote && !p.pose.emote && !p.pose.seated) a.pose = { ...p.pose, emote: v!.emote };
      const root = a.model.root, saddle = p?.saddle ?? null; if (saddle !== a.saddle) { a.saddle = saddle; (saddle ?? this.scene).add(root); }
      a.model.wear((v ?? all.get(id))?.wears); a.model.update(dt, this.time, a.pose, still); if (saddle) { root.position.set(0, 0, 0); root.rotation.y = 0; root.scale.setScalar(1); } else { root.position.set(a.x, a.y + root.position.y, a.z); root.scale.setScalar(a.s); }
      root.rotation.set(0, saddle ? 0 : a.h, 0, 'YXZ'); if (a.model.figure && !(key === seen && this.rig.look === 'behind')) this.present(a, saddle ? this.headingOf(key) : null); root.visible = !eyes || (key !== seen && (!!saddle || Math.hypot(a.x - cam.x, a.z - cam.z) > 0.7)); // Somebody in the same square would fill the picture.
    }
    for (const [k, a] of this.actors) if (a.seen !== this.n) { this.puff(k, a); this.rest(a.model); a.label.remove(); this.actors.delete(k); }
    for (const d of D.values()) if (d.match.result?.winners.length && d.match.phase === 'finished' && !d.replay && !this.celebrated.has(d.match.id) && f.clock >= toldAt(d.match)) { this.celebrated.add(d.match.id); if (f.clock - toldAt(d.match) < 4000 && !still && d.match.mode !== 'debate') for (const w of d.match.result.winners) { const a = this.actors.get(w); if (a) { const p = this.world(a, 2); this.fx.burst(p.x, p.y, p.z); } } }
    this.fx.update(dt); at.land.update?.(this.time, dt, still, f); at.monuments.update(this.time, still); if (!still) at.water?.update(this.time);
    const who = seen ? this.actors.get(seen) : undefined, look = who ? this.rig.look : 'orbit', fov = look === 'eyes' ? 62 : look === 'behind' ? 46 : 34, near = look === 'eyes' ? 0.08 : 0.5; if (fov !== this.rig.fov || near !== this.rig.camera.near) { this.rig.fov = fov; this.rig.camera.near = near; this.resize(); }
    if (who && look === 'eyes') { const h = this.headingOf(seen!, true), p = this.world(who, who.eyes ?? 1.25); this.rig.through(dt, { x: p.x + Math.sin(h) * 0.35 * who.s, y: p.y, z: p.z + Math.cos(h) * 0.35 * who.s, h }); } else this.rig.update(dt, this.shot(D)); if (still) this.grade(at, dt); /* the camera has jumped */ this.light(); this.r.render(this.scene, this.rig.camera); this.drawLabels(f, at, D, views);
  }
  /** The actor the camera follows. During a replay that is the player of the replay; while somebody who already thinks about the next game is still seen riding or walking through a maze, it is that likeness. */
  private followed() { const m = this.rig.mode; if (!m.startsWith('agent:')) return null; const id = m.slice(6), like = `r:${id}`, g = this.actors.get(like); return g && (this.replaying || g.saddle || this.time - g.moved < 1.5) ? like : this.actors.has(id) ? id : g ? like : null; }
  /** Direction of the body, or where a rider looks: a little further along the bend. */
  private headingOf(key: string, look = false) { const a = this.actors.get(key), r = a?.view?.facing?.(key.replace(/^r:/, '')); return r ? (look ? r.ahead : r.body) : a?.h ?? 0; }
  /** A picture is flat by nature: it turns its face to the audience and leans back when it is watched from above, so it can always be recognised. */
  private present(a: Actor, horse: number | null) {
    const cam = this.rig.camera.position, near = this.rig.mode.startsWith('agent:') && this.rig.look !== 'orbit', c = near ? Math.atan2(cam.x - a.x, cam.z - a.z) : this.rig.cur.theta, lean = near ? 0 : Math.max(0, Math.min(1, (1.15 - this.rig.cur.phi) / 1.15)) * 0.95, h = horse ?? a.h, yaw = c + Math.sin(h - c) * (horse === null ? 0.75 : 0.5) * (1 - lean);
    a.model.root.rotation.set(horse === null ? -lean : 0, yaw - (horse ?? 0), 0, 'YXZ');
  }
  private outward(key: string) { const h = this.headingOf(key); return Math.atan2(-Math.cos(h), Math.sin(h)); }
  private shot(D: Map<VenueId, Display>): Partial<Shot> | null {
    const { mode } = this.rig, { at } = this;
    if (mode.startsWith('agent:')) { const key = this.followed(), a = key && this.actors.get(key); if (!a) return null; if (this.rig.look === 'behind') { const p = this.world(a, a.saddle ? 1.5 : 1.35); return { x: p.x, y: p.y, z: p.z, r: a.saddle ? 9.5 : 3 + 4.6 * a.s, phi: a.s < 0.9 ? 0.72 : 1.3, theta: this.headingOf(key, true) + Math.PI }; } const p = this.world(a, 1.0); return { x: p.x, y: p.y, z: p.z, r: a.s < 0.9 ? 9 : a.saddle ? 14 : 12.5, phi: a.s < 0.9 ? 0.55 : 1.16, ...(a.saddle ? { theta: this.outward(key) + 0.5 } : {}) }; }
    const d = D.get(mode); return (d && at?.views.find((v) => v.venue.id === mode && v.mode === d.match.mode)?.view.shot?.(d, this.rig.aspect)) || null;
  }
  private light() { const fog = this.scene.fog as THREE.Fog; fog.near = this.rig.cur.r + 60; fog.far = this.rig.cur.r + 320; const c = this.rig.cur, half = Math.min(72, Math.max(16, Math.ceil((c.r * 0.62) / 8) * 8)), s = this.sun.shadow.camera, step = (half * 2) / this.sun.shadow.mapSize.x, sx = Math.round(c.x / step) * step, sz = Math.round(c.z / step) * step; this.sun.target.position.set(sx, 0, sz); const [ux, uy, uz] = this.sunFrom; this.sun.position.set(sx + ux, uy, sz + uz); if (s.right !== half) { s.left = s.bottom = -half; s.right = s.top = half; s.near = 5; s.far = 190; s.updateProjectionMatrix(); } }

  // ---------- HTML labels: always textContent, never markup ----------
  private put(e: HTMLElement, x: number, y: number, show: boolean, w = 0, h = 0, solid = true, clear = false) {
    if (show && solid) { const b = { x: x - w / 2, y: y - h, w, h }, hit = (o: Box) => meet(o, b); if (this.occupied.some(hit) || (clear && this.hud.some(hit))) show = false; else this.occupied.push(b); }
    e.style.visibility = show ? 'visible' : 'hidden'; if (show) e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; return show;
  }
  private drawLabels(f: FrameInput, at: Stage, D: Map<VenueId, Display>, views: Map<string, FrameInput['snap']['agents'][number]>) {
    this.occupied = []; const { mode } = this.rig, moved = mode === 'free', on = moved ? this.over : mode, follow = this.followed(), cam = this.rig.camera.position, r = this.rig.cur.r, far = r > 58 && !follow, small = this.w <= 700, L = this.inset.left, R = this.w - this.inset.right, { labels, still } = this.opt;
    // On an upright phone a maze is seen from far away. After a move by hand it counts how large the place still is.
    const venue = at.def.venues.find((v) => v.id === on), lost = moved && far && !(venue && (venue.radius * this.h) / (2 * r * Math.tan((this.rig.camera.fov * Math.PI) / 360)) > Math.min(this.w, this.h) * 0.35);
    const d = on ? D.get(on) : undefined, card = d && !lost ? at.views.find((v) => v.venue.id === on && v.mode === d.match.mode)?.view.card?.(d, this.tx) : null;
    // Whoever plays in the match on show always has a name.
    const mine = follow && this.actors.get(follow)?.venue, match = (lost ? undefined : d ?? (mine ? D.get(mine) : undefined))?.match, cast = new Set(match?.players.map((p) => p.agentId)), told = card ? `${card.text}\n${card.note ?? ''}` : '';
    const list = [...this.actors].map(([k, a]) => {
      const ghost = k.startsWith('r:'), id = ghost ? k.slice(2) : k, v = views.get(id), line = ghost ? null : v?.bubble, plays = cast.has(id) && (a.venue === match!.venue || (!ghost && !this.actors.has(`r:${id}`))); let text = line ? line.text ?? (line.msg ? this.tx.msg(line.msg) : '') : '', think = false;
      if (a.says && (on === a.venue || k === follow)) text = a.says;
      if (!text && !ghost && v?.thinking && !far) { text = '…'; think = true; }
      return { k, a, v, ghost, id, text, think, plays, d: this.world(a, 1.75).distanceTo(cam) };
    });
    if (this.board.hidden === !!card) this.board.hidden = !card;
    const said = card ? `${card.text}\n\n${card.note ?? ''}` : '';
    if (card && this.board.dataset.text !== said) { this.board.dataset.text = said; const [head, ...rest] = card.text.split('\n'), part = (tag: string, text: string) => { const e = document.createElement(tag); e.textContent = text; return e; }; this.board.replaceChildren(part('small', head!), part('span', rest.join('\n')), ...(card.note ? [part('p', card.note)] : [])); this.seat(L, R); }
    const c = this.card, spot = card && (card.at ? this.project(V.set(card.at.x, card.at.y, card.at.z)) : { x: (L + R) / 2, y: 0 }), wide = c.w / 2 + 8, cx = c.at?.x ?? Math.max(L + wide, Math.min(R - wide, spot?.x ?? 0)), cy = c.at?.y ?? Math.max(spot?.y ?? 0, c.h + c.top);
    const board = spot && { x: cx - c.w / 2, y: cy - c.h, w: c.w, h: c.h + 6 }, head = this.hud.filter((b) => b.y + b.h < 130), give = this.crowd ? 24 : 30; this.crowd = false; const bodies: { id: string; box: Box }[] = [];
    const tags = list.map(({ k, a, d, v, ghost, id, text, think, plays }) => {
      const name = v?.name ?? (a.venue && D.get(a.venue)?.match.players.find((p) => p.agentId === id)?.name) ?? '', p = this.project(this.world(a, (a.saddle ? 1.55 : 2.05) + a.model.tall)), low = Math.max(p?.y ?? 0, this.project(this.world(a, a.saddle ? -1 : 0))?.y ?? 0); a.label.dataset.state = v && !ghost ? v.presence : 'replay'; a.label.dataset.mine = String(!!v?.mine); a.name.hidden = !labels;
      if (a.name.textContent !== name) { a.name.textContent = name; a.wide = 0; }
      if (labels && !a.wide) { a.label.dataset.short = 'true'; a.short = a.name.offsetWidth; a.label.dataset.short = 'false'; a.wide = a.name.offsetWidth; a.line = a.name.offsetHeight; }
      const fresh = a.text !== text; if (fresh) { a.text = text; a.bubble.textContent = text; a.bubble.hidden = !text; a.bubble.dataset.think = String(think); a.half = a.bubble.offsetWidth / 2; a.high = a.bubble.offsetHeight; }
      if (plays && p) { const h = low - p.y, w = h * (a.saddle ? 0.9 : 0.56); bodies.push({ id: k, box: { x: p.x - w / 2, y: p.y, w, h } }); }
      // Near the edge of the screen the bubble moves inward, and its tip stays above the head.
      let dx = 0, sinks = (_lean: number) => 0; const line = labels ? a.line + 4 : 0; if (text && p) {
        const half = a.half + 8, most = Math.max(0, half - 26); dx = Math.max(-most, Math.min(most, Math.max(L + half, Math.min(R - half, p.x)) - p.x));
        // It sinks a little to keep clear of the header and of the card; where that is not enough, the card makes room as long as somebody speaks.
        if (!think) { const top = p.y - a.high - line, need = (o: Box, lean: number) => (meet(o, { x: p.x + lean - a.half, y: top, w: a.half * 2, h: a.high + line }) ? o.y + o.h + 4 - top : 0), over = board && need(board, dx) <= give ? [...head, board] : head; if (board && over === head) this.crowd = true; sinks = (lean) => Math.min(30, Math.max(0, 4 - top, ...over.map((o) => need(o, lean)))); }
      }
      // What is said is worth a long way, the dots of somebody who thinks are not. A long name is cut only when that saves a way.
      const box = (w: number, y = 0) => ({ x: -w / 2, y: y - a.line, w, h: a.line }), talk = (lean: number, y: number) => ({ x: lean - a.half, y, w: a.half * 2, h: a.high }), bare = !text ? 0 : think ? 22 : 400, forms: Tag[] = [], most = Math.max(0, a.half - 22), ways = a.wide - a.short > 4 && labels ? [false, true] : [false];
      // What is said may be moved aside, or stand below the feet, with the name or without it: better than a name far from its head.
      if (text) for (const short of ways) { const w = short ? a.short : a.wide, cost = short ? 30 : 0; for (const lean of think || short ? [dx] : [dx, ...[-1, -0.5, 0.5, 1].map((q) => q * most)]) { const c = cost + Math.abs(lean - dx) * 0.15, sink = sinks(lean); forms.push({ boxes: [...(labels ? [box(w, sink)] : []), talk(lean, sink - a.high - line)], cost: c + sink * 0.5, short, lean, drop: sink }); if (think || a.desk || !p) continue; const foot = low - p.y + 7; forms.push({ boxes: [...(labels ? [box(w)] : []), talk(lean, foot)], cost: c + 20, short, lean, fixed: true, foot: foot - 4, drop: a.high + 4 }); if (labels) forms.push({ boxes: [box(w), talk(lean, 4)], cost: c, short, lean, under: true, foot: 0, drop: a.high + 4 }); } }
      if (labels) for (const short of ways) forms.push({ boxes: [box(short ? a.short : a.wide)], cost: (short ? 30 : 0) + bare, below: !a.desk, short, mute: true, lean: 0, drop: 0 });
      const loud = !!text && !think, at = told.indexOf(name), rank = k === follow ? 0 : plays && name && at >= 0 ? 1 + at / 1e4 : k === f.star ? 2 : loud ? 3 : plays ? 4 : 5;
      return { a, first: plays || loud, z: loud ? 950 : Math.max(1, 900 - Math.round(d)), wish: { id: k, x: p?.x ?? 0, y: p?.y ?? 0, low, rank, far: d, reach: plays ? Math.min(150, this.h * 0.3) : loud ? 90 : 0, forms, show: !!p && !(k === follow && this.rig.look === 'eyes') && (loud || (labels && (plays || !!text || (d < 190 && !(far && small))))) } satisfies Wish };
    });
    const free = card && this.put(this.board, cx, cy, !!board && !this.crowd, 0, 0, false), walls = free ? [...this.hud, board!] : this.hud, room = { x: L + 4, y: 4, w: R - L - 8, h: this.h - 8 }, spots = new Map<string, Spot>(), k = still ? 1 : 1 - Math.exp(-Math.min(f.dt, 0.1) * 12);
    const seat = (some: typeof tags) => {
      const got = placeNames(some.map((x) => x.wish), { room, walls, taken: this.occupied, bodies }, this.spots, this.time * 1000); for (const { a, z, wish: { id, x, y, low, forms } } of some) {
        const s = got.get(id)!, form = s.on ? forms[s.form]! : null; spots.set(id, s); a.label.style.visibility = form ? 'visible' : 'hidden'; a.label.style.zIndex = form ? String(z) : '0'; if (!form) { a.shown = false; continue; }
        const e = a.shown ? k : 1, up = form.foot === undefined ? 0 : form.drop; a.shown = true; a.dx += (s.dx - a.dx) * e; a.dy += (s.dy - a.dy) * e; a.sink += ((form.foot === undefined ? form.drop : 0) - a.sink) * e; a.label.dataset.short = String(!!form.short); a.label.dataset.under = String(form.foot !== undefined); if (!form.mute) { a.bubble.style.setProperty('--dy', `${(form.foot ?? 0).toFixed(1)}px`); a.lean = a.bubble.hidden ? form.lean : a.lean + (form.lean - a.lean) * e; a.bubble.style.setProperty('--dx', `${a.lean.toFixed(1)}px`); } a.bubble.hidden = !a.text || !!form.mute; a.label.style.transform = `translate(${(x + a.dx).toFixed(1)}px,${(y + a.dy + a.sink + up).toFixed(1)}px) translate(-50%,-100%)`;
        const t = threadOf({ dx: a.dx, dy: a.dy + a.sink }, form.short ? a.short : a.wide, a.line, low - y); a.thread.hidden = !t; if (t) { a.thread.style.height = `${t.long.toFixed(1)}px`; a.thread.style.transform = `translate(${t.x.toFixed(1)}px,${(t.y - up).toFixed(1)}px) rotate(${t.turn.toFixed(3)}rad)`; }
      }
    };
    // Those who play and what somebody says go first, then the signs, then everybody else's names.
    seat(tags.filter((x) => x.first));
    for (const [id, s] of at.signs) {
      const v = s.venue, d = D.get(id), event = f.events?.find((e) => e.venue === id && e.endsAt > f.clock)?.title, near = (mode === id && (!event || !!card)) || (moved ? !!card && on === id : !far && mode !== 'home' && mode !== id), game = d?.match.mode ?? v.modes[0]; V.set(s.at.x, s.at.y, s.at.z); const p = this.project(V), sub = d ? this.tx.t(`phase.${d.match.phase}`) : '', live = !!d && onAir(d.match), key = `${id}${sub}${game}${live}${event ?? ''}`;
      if (key !== s.key) { s.key = key; s.title.textContent = this.name(at.def, v); s.sub.textContent = event ?? (game ? `${this.tx.t(`mode.${game}`)}${sub && this.w > 700 ? ` · ${sub}` : ''}` : ''); s.sub.hidden = !game && !event; s.root.dataset.live = String(live); s.root.dataset.event = String(!!event); s.half = s.root.offsetWidth / 2 + 4; s.high = s.root.offsetHeight + 8; }
      const seen = !!p && p.x > L - s.half && p.x < R + s.half && p.y > s.high - 4 && p.y < this.h + s.high;
      this.put(s.root, seen ? Math.max(L + s.half, Math.min(R - s.half, p.x)) : 0, seen ? p.y : 0, seen && !near, s.half * 2, s.high, true, true);
    }
    if (free) this.occupied.push(board!);
    seat(tags.filter((x) => !x.first)); this.spots = spots;
    // Names of monuments, for whoever stands near enough to read them.
    const left = new Set(at.plates.keys()); for (const m of at.monuments.names) { left.delete(m.id); let e = at.plates.get(m.id); if (!e) at.plates.set(m.id, (e = el('plate', this.labels))); if (e.textContent !== m.name) e.textContent = m.name; V.set(m.x, m.y, m.z); const p = this.project(V); this.put(e, p?.x ?? 0, p?.y ?? 0, !!p && V.set(m.x, m.y, m.z).distanceTo(cam) < 46, m.name.length * 8 + 24, 24); }
    for (const k of left) { at.plates.get(k)!.remove(); at.plates.delete(k); }
  }
  /** The card floats above its venue and stays below the header when the camera moves in. On a phone it stands still: under the header, or beside it when the phone lies on its side. */
  private seat(L: number, R: number) {
    const o = this.host.getBoundingClientRect(), box = (q: string) => this.host.parentElement?.querySelector(q)?.getBoundingClientRect(), head = box('.chipline'), tools = box('.tools'), low = this.h <= 500, from = Math.max(head?.right ?? 0, box('.worlds')?.right ?? 0) - o.x, side = (tools && tools.left - o.x > from ? Math.min(R, tools.left - o.x) : R) - from - 16, beside = low && side > 150;
    this.board.style.maxWidth = beside ? `${side}px` : ''; const w = this.board.offsetWidth, h = this.board.offsetHeight, top = (head?.bottom ?? 90) - o.y + 10; this.card = { w, h, top, at: beside ? { x: from + 8 + side / 2, y: h + 8 } : low || this.w <= 900 ? { x: (L + R) / 2, y: h + top } : null };
  }
  /** Places of the built-in islands are translated; an island that agents added brings its own names. */
  private name(def: IslandDef, v: Venue) { const k = `venue.${v.id}`, t = this.tx.t(k); return t !== k ? t : this.tx.t(`venue.kind.${v.kind}`); }
  stats() { const { render: i, memory } = this.r.info, { x, y, z, theta, phi, r } = this.rig.cur; return { view: { x, y, z, theta, phi, r }, fps: Math.round(this.fps), cpuMs: +this.cpu.toFixed(2), calls: i.calls, triangles: i.triangles, quality: `${this.q}×${this.scale}`, island: this.at?.def.id ?? '', geometries: memory.geometries, textures: memory.textures }; }
  dispose() { this.gone = true; document.fonts.removeEventListener('loadingdone', this.measure); this.ro.disconnect(); this.hands.dispose(); this.leave(); for (const m of this.away) m.dispose(); free(this.fx.mesh); this.r.dispose(); this.r.domElement.remove(); this.labels.remove(); this.veil.remove(); }
}
