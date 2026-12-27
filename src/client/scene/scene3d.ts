import * as THREE from 'three';
import type { Avatar } from '../../shared/types';
import { islandDef, terrainOf } from '../../shared/world/islands';
import type { IslandDef, IslandId, Venue, VenueId } from '../../shared/world/terrain';
import { AvatarModel, type Pose } from './avatars';
import { displaysOf, engagedIn, lingers, toldAt, type Display } from './display';
import type { EngineEvents, EngineOptions, EngineText, FrameInput, Insets, Quality, ViewEngine } from './engine';
import { viewFor } from './games';
import { Hands } from './hands';
import { loadIsland } from './islands';
import { sea, skyDome } from './kit';
import { Particles } from './particles';
import { defaultShots, Rig, type CameraEvents, type CamMode, type Look, type Shot } from './rig';
import { Solids } from './solid';
import { Monuments } from './monuments';
import type { IslandScene, Placement, VenueView, ViewFrame } from './view';

interface Actor { model: AvatarModel; x: number; y: number; z: number; h: number; s: number; pose: Pose; saddle: THREE.Object3D | null; label: HTMLElement; name: HTMLElement; bubble: HTMLElement; text: string; /** half the width of the bubble, and the height of it with the name */ half: number; high: number; /** how far it sinks to keep clear of what lies at the top */ sink: number; seen: number; moved: number; /** the game it is drawn in, and what it says there */ view: VenueView | null; venue: VenueId | null; says?: string }
interface Sign { venue: Venue; at: { x: number; y: number; z: number }; root: HTMLButtonElement; title: HTMLElement; sub: HTMLElement; key: string; half: number; high: number }
interface Box { x: number; y: number; w: number; h: number }
const meet = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
/** Everything that belongs to the island on the screen and goes away with it. */
interface Stage { def: IslandDef; land: IslandScene; root: THREE.Group; water: ReturnType<typeof sea> | null; views: { venue: Venue; mode: Venue['modes'][number]; view: VenueView }[]; signs: Map<VenueId, Sign>; monuments: Monuments; plates: Map<string, HTMLElement>; since: number }
const FALLBACK: Avatar = { shape: 'round', color: '#c9c3d8', accent: '#fff1d6', eyes: 'dot', accessory: 'none', image: null };
const V = new THREE.Vector3(), el = (cls: string, parent: HTMLElement, tag = 'div') => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };
/** Frees what a part of the scene holds on the graphics card. Shapes and materials that characters share stay. */
export function free(root: THREE.Object3D) {
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.geometry) return; if (!m.geometry.userData.shared) m.geometry.dispose(); for (const x of [m.material].flat()) { if (!x || x.userData.shared) continue; for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose(); x.dispose(); } if (o instanceof THREE.InstancedMesh) o.dispose(); }); root.removeFromParent();
}
export function webglAvailable() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2')); } catch { return false; } }

export class Scene3D implements ViewEngine {
  readonly kind = '3d'; private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private rig = new Rig(); private hemi = new THREE.HemisphereLight('#e6f7ff', '#ffe2b8', 1.75); private sun = new THREE.DirectionalLight('#fff3dc', 2.5); private sunFrom: [number, number, number] = [42, 78, 40]; private fx = new Particles();
  private at: Stage | null = null; private want: IslandId | null = null; private retryAt = 0; private gone = false; private veil: HTMLElement;
  private actors = new Map<string, Actor>(); private labels: HTMLElement; private board: HTMLElement; /** size of the card above the venue, and where it stands when it does not follow the venue */ private card = { w: 0, h: 0, top: 104, at: null as { x: number; y: number } | null }; /** what somebody says needs the room of the card */ private crowd = false; /** where the controls of the page lie over the scene */ private hud: Box[] = []; private asked = 0; private w = 1; private h = 1; private inset: Insets = { left: 0, right: 0, top: 0, bottom: 0 }; private opt: EngineOptions = { quality: 'auto', still: false, labels: true }; private q: Quality = 'medium'; private scale = 1; private tx: EngineText = { t: (k) => k, msg: () => '', prompt: () => '' };
  private time = 0; private n = 0; private fps = 60; private slow = 0; private frames = 0; private celebrated = new Set<string>(); private replaying = false; private hands: Hands; private ro: ResizeObserver; /** the place under the spot the visitor moved the camera to */ private over: VenueId | null = null; private occupied: Box[] = [];

  constructor(private host: HTMLElement, private ev: EngineEvents & CameraEvents) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.r.shadowMap.type = THREE.PCFShadowMap; this.r.domElement.className = 'scene-canvas'; this.r.domElement.tabIndex = 0; host.append(this.r.domElement); this.labels = el('labels', host); this.board = el('stage-board', this.labels); this.board.hidden = true; this.veil = el('veil', host);
    this.scene.fog = new THREE.Fog('#d9f0ea', 170, 420); this.sun.castShadow = true; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.sun.shadow.radius = 4; this.scene.add(this.hemi, this.sun, this.sun.target, this.fx.mesh);
    this.hands = this.grip(); this.ro = new ResizeObserver(() => { this.resize(); if (this.at) this.r.render(this.scene, this.rig.camera); }); this.ro.observe(host); this.applyQuality('medium'); this.resize();
  }

  // ---------- islands ----------
  /** Only the island somebody looks at is loaded. The old one stays on the screen until the new one is ready, and is then freed. */
  private async goTo(id: IslandId) {
    const def = islandDef(id); if (!def || this.want === id || performance.now() < this.retryAt) return; this.want = id; const veil = !!this.at && !this.opt.still; if (veil) this.veil.dataset.on = 'true';
    try {
      const [land] = await Promise.all([loadIsland(def), veil && new Promise((r) => setTimeout(r, 200))]);
      if (this.gone || this.want !== id) return free(land.root); this.leave(); this.enter(def, land); this.ev.onReady?.(id);
    } catch (e) { console.error(e); if (this.want === id) { this.want = null; this.retryAt = performance.now() + 4000; } } finally { if (this.want === id || !this.want) this.veil.dataset.on = 'false'; }
  }
  private leave() {
    const { at } = this; for (const a of this.actors.values()) { a.model.dispose(); a.label.remove(); } this.actors.clear(); this.fx.clear(); this.over = null; if (!at) return;
    for (const v of at.views) v.view.dispose?.(); for (const s of at.signs.values()) s.root.remove(); for (const e of at.plates.values()) e.remove(); free(at.root); this.at = null;
  }
  private enter(def: IslandDef, land: IslandScene) {
    const { air } = land, solids = new Solids(def, land.shapes), water = air.sea ? sea(air.sea, land.coast) : null, root = new THREE.Group(), signs = new Map<VenueId, Sign>(), monuments = new Monuments(def.id, free);
    const views = def.venues.flatMap((venue) => venue.modes.map((mode) => ({ venue, mode, view: viewFor(mode, { venue, tint: land.tint, fx: this.fx, solids }) })));
    root.add(skyDome(air.sky), land.root, ...(water ? [water.mesh] : []), ...views.map((v) => v.view.root), monuments.root); this.scene.add(root);
    (this.scene.fog as THREE.Fog).color.set(air.fog); this.hemi.color.set(air.hemi.up); this.hemi.groundColor.set(air.hemi.down); this.hemi.intensity = air.hemi.power; this.sun.color.set(air.sun.color); this.sun.intensity = air.sun.power; this.sunFrom = air.sun.from;
    for (const v of def.venues) {
      if (v.kind === 'room') continue; const e = el('sign', this.labels, 'button') as HTMLButtonElement, o = land.signs?.[v.id]; e.type = 'button'; e.dataset.venue = v.id; e.onclick = () => this.ev.onVenue(v.id);
      signs.set(v.id, { venue: v, at: { x: o?.x ?? v.center.x, y: o?.y ?? 3.2, z: o?.z ?? v.center.z }, root: e, title: el('sign-title', e, 'span'), sub: el('sign-sub', e, 'span'), key: '', half: 80, high: 44 });
    }
    this.rig.solids = solids; this.rig.reach = def.walkR; this.rig.shots = { ...defaultShots(def), ...land.shots } as Record<string, Shot>; if (this.frames) this.rig.arrive(); this.at = { def, land, root, water, views, signs, monuments, plates: new Map(), since: this.time }; land.quality?.(this.q);
  }
  get mode() { return this.rig.mode; }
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
    this.q = q; this.scale = 1; this.r.shadowMap.enabled = q !== 'low'; const s = q === 'high' ? 2048 : 1024; if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(s, s); } this.sun.castShadow = q !== 'low'; this.at?.land.quality?.(q);
    this.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); this.resize();
  }
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), { left, right, top, bottom } = this.inset, cap = this.q === 'high' ? 2 : this.q === 'medium' ? 1.5 : 1, ratio = Math.min(devicePixelRatio, cap) * this.scale;
    // Setting the size empties the picture, so only when it is another one.
    if (w !== this.w || h !== this.h || ratio !== this.r.getPixelRatio()) { this.w = w; this.h = h; this.r.setPixelRatio(ratio); this.r.setSize(w, h); this.measure(); }
    const fw = Math.max(120, w - left - right), fh = Math.max(120, h - top - bottom); this.rig.aspect = fw / fh; const c = this.rig.camera; c.aspect = w / h; c.fov = 2 * Math.atan(Math.tan((this.rig.fov * Math.PI) / 360) * (h / fh)) * (180 / Math.PI); c.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h); c.updateProjectionMatrix();
  }
  /** After a change of the layout words break differently, and the controls lie somewhere else. */
  private measure() { this.survey(); this.board.dataset.text = ''; for (const a of this.actors.values()) a.text = '\0'; this.at?.signs.forEach((s) => (s.key = '')); }
  private survey() { this.asked = this.time; const o = this.host.getBoundingClientRect(); this.hud = [...(this.host.parentElement?.querySelectorAll('.top > *, .tools, .dock, .panel, .deck > *, .player, .toast, .news > *') ?? [])].map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height).map((b) => ({ x: b.x - o.x, y: b.y - o.y, w: b.width, h: b.height })); }
  /** Automatic mode trades resolution first, shadows second. It never touches the simulation. */
  private adapt(dt: number) { this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05; if (this.opt.quality !== 'auto' || ++this.frames < 40) return; this.slow = this.fps < 34 ? this.slow + dt : Math.max(0, this.slow - dt); if (this.slow > 1.5) { this.slow = 0; this.frames = 1; if (this.scale > 0.75) { this.scale -= 0.25; this.resize(); } else if (this.q !== 'low') this.applyQuality('low'); } }

  private actor(key: string, avatar: Avatar, at: { x: number; y: number; z: number }) {
    let a = this.actors.get(key);
    if (a && !a.model.is(avatar)) { a.model.dispose(); a.model = new AvatarModel(avatar); this.scene.add(a.model.root); a.saddle = null; }
    if (!a) { const label = el('tag', this.labels), name = el('tag-name', label), bubble = el('tag-bubble', label); bubble.hidden = true; a = { model: new AvatarModel(avatar), ...at, h: 0, s: 1, pose: { moving: false, emote: null }, saddle: null, label, name, bubble, text: '', half: 0, high: 0, sink: 0, seen: 0, moved: -9, view: null, venue: null }; this.scene.add(a.model.root); this.actors.set(key, a); this.puff(key, at); }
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
    for (const { venue, mode, view } of at.views) {
      const d = D.get(venue.id), mine = d?.match.mode === mode ? d : null, frame: ViewFrame = { time: this.time, dt, still, tx: this.tx, name: (id) => all.get(id)?.name ?? names.get(id) ?? '', place: (id, p) => {
        // A match holds nobody back who has done their part: whoever already plays elsewhere, or is on another island, is only a likeness here.
        if (!mine) return; const { match: m, replay } = mine; if (!replay && !lingers(m, f.clock)) return;
        const like = replay || (busy.get(id) ?? m.id) !== m.id || !views.has(id); if (like && !replay && f.replay?.match.players.some((x) => x.agentId === id)) return; if (replay || all.has(id) || p.stage) place.set((like ? 'r:' : '') + id, { ...p, view, venue: venue.id });
      } };
      view.update(mine, frame);
    }
    // From far away everyone is drawn larger, like pieces on a board; purely visual.
    const big = 1 + Math.max(0, Math.min(1, (this.rig.cur.r - 55) / 70)) * 0.9;
    // everyone present, plus replay actors
    // Whoever happens to stand where a replay is shown would stand in the way of it.
    const keys = new Set<string>([...[...views].filter(([id, a]) => !f.replay || place.has(id) || a.venue !== f.replay.match.venue).map(([id]) => id), ...place.keys()]);
    const seen = this.followed();
    for (const key of keys) {
      const v = views.get(key.replace(/^r:/, '')), ghost = key.startsWith('r:'), p = place.get(key), id = key.replace(/^r:/, ''), a = this.actor(key, (v ?? all.get(id))?.avatar ?? f.replay?.looks?.[id] ?? FALLBACK, p ?? { x: v!.x, y: 0, z: v!.z });
      const tx = p?.x ?? v!.x, ty = p?.y ?? 0, tz = p?.z ?? v!.z, th = p?.heading ?? v!.heading, d = Math.hypot(tx - a.x, tz - a.z), k = p?.glide && d < 3 ? 1 : 1 - Math.exp(-dt * (d > 4 && !still ? 5 : 11)); a.seen = this.n; a.view = p?.view ?? null; a.venue = p?.venue ?? null; a.says = p?.says;
      if (d > 45 || (still && d > 3)) { a.x = tx; a.z = tz; a.y = ty; } else { a.x += (tx - a.x) * k; a.z += (tz - a.z) * k; const hop = p && d > 1.2 ? Math.min(2.4, d * 0.4) : 0; a.y += (ty + hop - a.y) * k; } a.h += Math.atan2(Math.sin(th - a.h), Math.cos(th - a.h)) * Math.min(1, dt * 10); a.s += ((p?.scale ?? 1) * (p ? 1 + (big - 1) * 0.45 : big) - a.s) * Math.min(1, dt * 8);
      a.pose = p?.pose ?? { moving: v!.moving, emote: v!.emote }; if (a.pose.moving) a.moved = this.time; if (p && !ghost && v!.emote && !p.pose.emote && !p.pose.seated) a.pose = { ...p.pose, emote: v!.emote };
      const root = a.model.root, saddle = p?.saddle ?? null; if (saddle !== a.saddle) { a.saddle = saddle; (saddle ?? this.scene).add(root); }
      a.model.wear((v ?? all.get(id))?.wears); a.model.update(dt, this.time, a.pose, still); if (saddle) { root.position.set(0, 0, 0); root.rotation.y = 0; root.scale.setScalar(1); } else { root.position.set(a.x, a.y + root.position.y, a.z); root.scale.setScalar(a.s); }
      root.rotation.set(0, saddle ? 0 : a.h, 0, 'YXZ'); if (a.model.figure && !(key === seen && this.rig.look === 'behind')) this.present(a, saddle ? this.headingOf(key) : null); root.visible = !(key === seen && this.rig.look === 'eyes');
    }
    for (const [k, a] of this.actors) if (a.seen !== this.n) { this.puff(k, a); a.model.dispose(); a.label.remove(); this.actors.delete(k); }
    for (const d of D.values()) if (d.match.result?.winners.length && d.match.phase === 'finished' && !d.replay && !this.celebrated.has(d.match.id) && f.clock >= toldAt(d.match)) { this.celebrated.add(d.match.id); if (f.clock - toldAt(d.match) < 4000 && !still && d.match.mode !== 'debate') for (const w of d.match.result.winners) { const a = this.actors.get(w); if (a) { const p = this.world(a, 2); this.fx.burst(p.x, p.y, p.z); } } }
    this.fx.update(dt); at.land.update?.(this.time, dt, still, f); at.monuments.update(this.time, still); if (!still) at.water?.update(this.time);
    const who = seen ? this.actors.get(seen) : undefined, look = who ? this.rig.look : 'orbit', fov = look === 'eyes' ? 62 : look === 'behind' ? 46 : 34, near = look === 'eyes' ? 0.08 : 0.5; if (fov !== this.rig.fov || near !== this.rig.camera.near) { this.rig.fov = fov; this.rig.camera.near = near; this.resize(); }
    if (who && look === 'eyes') { const h = this.headingOf(seen!, true), p = this.world(who, who.saddle ? 1.3 : who.s < 0.9 ? 0.95 : 1.25); this.rig.through(dt, { x: p.x + Math.sin(h) * 0.35 * who.s, y: p.y, z: p.z + Math.cos(h) * 0.35 * who.s, h }); } else this.rig.update(dt, this.shot(D)); this.light(); this.r.render(this.scene, this.rig.camera); this.drawLabels(f, at, D, views);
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
    const d = D.get(mode); return (d && at?.views.find((v) => v.venue.id === mode && v.mode === d.match.mode)?.view.shot?.(d)) || null;
  }
  private light() { const fog = this.scene.fog as THREE.Fog; fog.near = this.rig.cur.r + 60; fog.far = this.rig.cur.r + 320; const c = this.rig.cur, half = Math.min(72, Math.max(16, Math.ceil((c.r * 0.62) / 8) * 8)), s = this.sun.shadow.camera, step = (half * 2) / this.sun.shadow.mapSize.x, sx = Math.round(c.x / step) * step, sz = Math.round(c.z / step) * step; this.sun.target.position.set(sx, 0, sz); const [ux, uy, uz] = this.sunFrom; this.sun.position.set(sx + ux, uy, sz + uz); if (s.right !== half) { s.left = s.bottom = -half; s.right = s.top = half; s.near = 5; s.far = 190; s.updateProjectionMatrix(); } }

  // ---------- HTML labels: always textContent, never markup ----------
  private put(e: HTMLElement, x: number, y: number, show: boolean, w = 0, h = 0, solid = true, clear = false) {
    if (show && solid) { const b = { x: x - w / 2, y: y - h, w, h }, hit = (o: Box) => meet(o, b); if (this.occupied.some(hit) || (clear && this.hud.some(hit))) show = false; else this.occupied.push(b); }
    e.style.visibility = show ? 'visible' : 'hidden'; if (show) e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; return show;
  }
  private drawLabels(f: FrameInput, at: Stage, D: Map<VenueId, Display>, views: Map<string, FrameInput['snap']['agents'][number]>) {
    this.occupied = []; const { mode } = this.rig, moved = mode === 'free', on = moved ? this.over : mode, follow = this.followed(), cam = this.rig.camera.position, r = this.rig.cur.r, far = r > 58 && !follow, small = this.w <= 700, L = this.inset.left, R = this.w - this.inset.right;
    const d = on ? D.get(on) : undefined, card = d && !(moved && far) ? at.views.find((v) => v.venue.id === on && v.mode === d.match.mode)?.view.card?.(d, this.tx) : null;
    const list = [...this.actors].map(([k, a]) => {
      const ghost = k.startsWith('r:'), id = ghost ? k.slice(2) : k, v = views.get(id), line = ghost ? null : v?.bubble; let text = line ? line.text ?? (line.msg ? this.tx.msg(line.msg) : '') : '', think = false;
      if (a.says && (on === a.venue || k === follow)) text = a.says;
      if (!text && !ghost && v?.thinking && !far) { text = '…'; think = true; }
      return { k, a, v, ghost, id, text, think, d: this.world(a, 1.75).distanceTo(cam) };
    }).sort((a, b) => Number(b.k === follow) - Number(a.k === follow) || Number(!!b.text && !b.think) - Number(!!a.text && !a.think) || a.d - b.d);
    if (this.board.hidden === !!card) this.board.hidden = !card;
    const said = card ? `${card.text}\n\n${card.note ?? ''}` : '';
    if (card && this.board.dataset.text !== said) { this.board.dataset.text = said; const [head, ...rest] = card.text.split('\n'), part = (tag: string, text: string) => { const e = document.createElement(tag); e.textContent = text; return e; }; this.board.replaceChildren(part('small', head!), part('span', rest.join('\n')), ...(card.note ? [part('p', card.note)] : [])); this.seat(L, R); }
    const c = this.card, spot = card && (card.at ? this.project(V.set(card.at.x, card.at.y, card.at.z)) : { x: (L + R) / 2, y: 0 }), wide = c.w / 2 + 8, cx = c.at?.x ?? Math.max(L + wide, Math.min(R - wide, spot?.x ?? 0)), cy = c.at?.y ?? Math.max(spot?.y ?? 0, c.h + c.top);
    const board = spot && { x: cx - c.w / 2, y: cy - c.h, w: c.w, h: c.h + 6 }, head = this.hud.filter((b) => b.y + b.h < 130), give = this.crowd ? 24 : 30; this.crowd = false;
    const tag = ({ k, a, d, v, ghost, id, text, think }: (typeof list)[number]) => {
      const name = v?.name ?? (a.venue && D.get(a.venue)?.match.players.find((p) => p.agentId === id)?.name) ?? '', p = this.project(this.world(a, (a.saddle ? 1.55 : 2.05) + a.model.tall)); if (a.name.textContent !== name) a.name.textContent = name; a.label.dataset.state = v && !ghost ? v.presence : 'replay'; a.label.dataset.mine = String(!!v?.mine);
      if (a.text !== text) { a.text = text; a.bubble.textContent = text; a.bubble.hidden = !text; a.bubble.dataset.think = String(think); a.half = a.bubble.offsetWidth / 2; a.high = a.label.offsetHeight; }
      // Near the edge of the screen the bubble moves inward, and its tip stays above the head.
      if (text && p) {
        const half = a.half + 8, most = Math.max(0, half - 26), dx = Math.max(-most, Math.min(most, Math.max(L + half, Math.min(R - half, p.x)) - p.x)); a.bubble.style.setProperty('--dx', `${dx.toFixed(1)}px`);
        // It sinks a little to keep clear of the header and of the card; where that is not enough, the card makes room as long as somebody speaks.
        if (!think) { const b = { x: p.x + dx - a.half, y: p.y - a.high, w: a.half * 2, h: a.high }, need = (o: Box) => (meet(o, b) ? o.y + o.h + 4 - b.y : 0), low = board ? need(board) : 0; let to = Math.max(0, 4 - b.y, ...head.map(need)); if (low > give) this.crowd = true; else to = Math.max(to, low); a.sink += (Math.min(30, to) - a.sink) * (this.opt.still ? 1 : 0.2); p.y += a.sink; }
      }
      const w = Math.max(48, name.length * 9 + 20), hidden = k === follow && this.rig.look === 'eyes', shown = this.put(a.label, p?.x ?? 0, p?.y ?? 0, !!p && !hidden && (text ? this.opt.labels || !think : this.opt.labels && d < 190 && !(far && small)), text ? Math.min(230, w + text.length * 8) : w, text ? 62 : 22); a.name.hidden = !this.opt.labels; a.label.style.zIndex = shown ? String(text && !think ? 950 : Math.max(1, 900 - Math.round(d))) : '0';
    };
    // What somebody says goes first, then the signs, then everybody else's names.
    for (const x of list) if (x.text && !x.think) tag(x);
    for (const [id, s] of at.signs) {
      const v = s.venue, d = D.get(id), near = mode === id || (moved ? !!card && on === id : !far && mode !== 'home'), game = d?.match.mode ?? v.modes[0]; V.set(s.at.x, s.at.y, s.at.z); const p = this.project(V), sub = d ? this.tx.t(`phase.${d.match.phase}`) : '', key = `${id}${sub}${game}`;
      if (key !== s.key) { s.key = key; s.title.textContent = this.name(at.def, v); s.sub.textContent = game ? `${this.tx.t(`mode.${game}`)}${sub && this.w > 700 ? ` · ${sub}` : ''}` : ''; s.sub.hidden = !game; s.root.dataset.live = String(!!d && !['lobby', 'void', 'finished'].includes(d.match.phase)); s.half = s.root.offsetWidth / 2 + 4; s.high = s.root.offsetHeight + 8; }
      const seen = !!p && p.x > L - s.half && p.x < R + s.half && p.y > s.high - 4 && p.y < this.h + s.high;
      this.put(s.root, seen ? Math.max(L + s.half, Math.min(R - s.half, p.x)) : 0, seen ? p.y : 0, seen && !near, s.half * 2, s.high, true, true);
    }
    // Names that would lie behind the card are left out.
    if (card && this.put(this.board, cx, cy, !!board && !this.crowd, 0, 0, false)) this.occupied.push(board!);
    for (const x of list) if (!x.text || x.think) tag(x);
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
  dispose() { this.gone = true; this.ro.disconnect(); this.hands.dispose(); this.leave(); free(this.fx.mesh); this.r.dispose(); this.r.domElement.remove(); this.labels.remove(); this.veil.remove(); }
}
