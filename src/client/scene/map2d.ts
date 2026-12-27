import { footprint, itemDef, ROOM_GRID, type HomeStyle } from '../../shared/items';
import { islandDef, isHome, ownerOfHome, roomLook, terrainOf } from '../../shared/world/islands';
import { trackPoint, type IslandDef, type IslandId, type Venue } from '../../shared/world/terrain';
import { peekCut } from '../ui/cutout';
import { displaysOf, engagedIn, lingers, pathAt, raceState, runStep, type Display } from './display';
import type { EngineEvents, EngineOptions, EngineText, FrameInput, Insets, ViewEngine } from './engine';
import { Hands } from './hands';
import { storyOf } from './games/story';
import { placeNames, threadOf, type Box, type Spot, type Wish } from './names';
import type { CameraEvents, CamMode, Look } from './rig';

const INK = '#2b2d4f';
interface Look2D { water: string; shoal: string; beach: string; land: string; road: string; plaza: string; accent: string; wall: string; ink: string }
const LOOKS: Record<string, Look2D> = {
  central: { water: '#6fd3d3', shoal: '#bdeee4', beach: '#f8e4b8', land: '#a5d88a', road: '#fdf3dc', plaza: '#fff1d8', accent: '#ff7f6b', wall: '#4fb893', ink: INK },
  kingdom: { water: '#5e8fae', shoal: '#a9cbd0', beach: '#d9c49a', land: '#8fae6a', road: '#d9cdb4', plaza: '#e6dcc6', accent: '#a8402f', wall: '#7a5a3c', ink: '#33261c' },
  battle: { water: '#23284f', shoal: '#3c4a86', beach: '#5b6191', land: '#3a3f66', road: '#5d6496', plaza: '#6d74a8', accent: '#ff4f8b', wall: '#38e1d6', ink: '#1b1d3a' },
  discovery: { water: '#6fc3e6', shoal: '#c5ecf6', beach: '#efe9da', land: '#b7dcb0', road: '#f6f7fb', plaza: '#ffffff', accent: '#3f7fe0', wall: '#4c9a72', ink: '#20344f' },
  home: { water: '#e9d9bd', shoal: '#e9d9bd', beach: '#e9d9bd', land: '#f4e7cf', road: '#f4e7cf', plaza: '#f4e7cf', accent: '#ff7f6b', wall: '#c08a5a', ink: INK },
};
const KIND: Record<string, string> = { tree: '#6fbf73', oak: '#5f8f4a', pine: '#4a7a52', palm: '#5fc08a', planter: '#4fd0a0', cone: '#5fae72', ball: '#74bf7e', rock: '#c4bccd', barrel: '#a8745a', lamp: '#ffc857', light: '#38e1d6', crystal: '#8fd0ff', cottage: '#4fcac5', house: '#b5654a', stall: '#ff9c88', tower: '#6c74b8', block: '#5a61a0', dome: '#dfeaf6' };
/** Colours of a home from above: around it, floor, joints of the floor, walls. */
const ROOMS: Record<HomeStyle, readonly [string, string, string, string]> = { seaside: ['#a9e6e4', '#f3dfb8', '#e2c793', '#4fb0bd'], timber: ['#a9b98a', '#dcb98f', '#c9a274', '#6b442c'], loft: ['#a893b5', '#d5cac6', '#bfb2b0', '#8a4a3c'], observatory: ['#33407f', '#a59ccb', '#8f86ba', '#d9b23a'] };
/** Flat map used when WebGL is unavailable or when the visitor prefers it. Same data, no 3D. */
export class Map2D implements ViewEngine {
  readonly kind = '2d'; mode: CamMode = 'home'; private c = document.createElement('canvas'); private g = this.c.getContext('2d')!; private w = 1; private h = 1; private inset: Insets = { left: 0, right: 0, top: 0, bottom: 0 }; private o: EngineOptions = { quality: 'auto', still: false, labels: true }; private tx: EngineText = { t: (k) => k, msg: () => '', prompt: () => '' }; private view = { x: 0, z: 0, s: 5 }; private island: IslandId = ''; private spots: { id: string; x: number; z: number }[] = []; private ro: ResizeObserver; private fps = 60; private hearts: { id: string; t: number }[] = []; /** closer than usual, and the spot the visitor has moved to */ private near = 1; private own: { x: number; z: number; s: number } | null = null; private hands: Hands; private names = new Map<string, Spot>(); private last: FrameInput | null = null;
  constructor(private host: HTMLElement, private ev: EngineEvents & CameraEvents) {
    this.c.className = 'scene-canvas'; this.c.tabIndex = 0; this.c.setAttribute('role', 'img'); host.append(this.c); this.ro = new ResizeObserver(() => { this.resize(); if (this.last) this.frame({ ...this.last, dt: 1 / 60 }); }); this.ro.observe(host); this.resize();
    this.hands = new Hands(host, this.c, {
      loose: () => !!this.own, turn: () => {}, slide: (dx, dy, held) => this.slide(dx, dy, held),
      zoom: (k, at) => { if (!this.own) { this.near = Math.max(0.6, Math.min(4, this.near / k)); return; } const v = this.view, s = Math.max(2, Math.min(60, this.own.s / k)), q = this.own.s / s; this.own.s = s; if (at) { this.slide((this.cx() - at.x) * (1 - q), (this.cy() - at.y) * (1 - q), true); v.s = s; } },
      pick: ({ x, y }, twice) => {
        const p = { x: (x - this.cx()) / this.view.s + this.view.x, z: (y - this.cy()) / this.view.s + this.view.z }, a = this.spots.map((s) => ({ s, d: Math.hypot(s.x - p.x, s.z - p.z) * this.view.s })).sort((m, n) => m.d - n.d)[0]; if (a && a.d < 26) return ev.onAgent(a.s.id);
        const v = this.island && terrainOf(this.island).venueAt(p); if (v) return ev.onVenue(v); if (twice) { this.slide((this.view.x - p.x) * this.view.s, (this.view.z - p.z) * this.view.s, false); this.own!.s = Math.min(60, this.own!.s * 1.6); }
      },
    }, true);
  }
  /** Moves the map by pixels of the screen, but never off the island. The first move lets go of the place or the agent. */
  private slide(dx: number, dy: number, held: boolean) {
    const { view: v } = this, first = !this.own, o = (this.own ??= { ...v }), reach = Math.max(islandDef(this.island)?.walkR ?? 57, Math.hypot(o.x, o.z)), x = o.x - dx / v.s, z = o.z - dy / v.s, far = Math.min(1, reach / (Math.hypot(x, z) || 1)); if (held) { v.x += x * far - o.x; v.z += z * far - o.z; } o.x = x * far; o.z = z * far;
    if (first) { this.mode = 'free'; this.ev.onFree(); }
  }
  private cx() { return (this.w + this.inset.left - this.inset.right) / 2; } private cy() { return (this.h + this.inset.top - this.inset.bottom) / 2; }
  private resize() { this.w = Math.max(1, this.host.clientWidth); this.h = Math.max(1, this.host.clientHeight); const d = Math.min(2, devicePixelRatio); this.c.width = this.w * d; this.c.height = this.h * d; this.c.style.width = `${this.w}px`; this.c.style.height = `${this.h}px`; this.g.setTransform(d, 0, 0, d, 0, 0); }
  setMode(m: CamMode) { if (m === 'free') { this.own ??= { ...this.view }; } else this.own = null; this.mode = m; this.near = 1; } setOverhead() {} setLook(_l: Look) {} setInsets(i: Insets) { this.inset = i; } setOptions(o: EngineOptions) { this.o = o; } setText(t: EngineText) { this.tx = t; } cheer(id: string) { this.hearts.push({ id, t: performance.now() }); } stats() { return { view: { ...this.view }, fps: Math.round(this.fps), calls: 0, triangles: 0, quality: '2D', island: this.island }; } dispose() { this.ro.disconnect(); this.hands.dispose(); this.c.remove(); }
  private span(def: IslandDef) { const v = def.venues.find((x) => x.id === this.mode); return isHome(def.id) ? 13 : !v ? def.waterR * 2.06 : v.ground?.kind === 'track' ? 66 : Math.max(20, v.radius * 2.5); }
  /** A room without its roof: rugs, furniture and what hangs on the back wall, everything in its own colours and on the cells it covers. */
  private room(owner: string, S: number, X: (x: number) => number, Z: (z: number) => number) {
    const { g } = this, look = roomLook(owner), [around, floor, joint, wall] = ROOMS[look.style], { x0, z0 } = ROOM_GRID, plate = (x: number, z: number, w: number, d: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.roundRect(X(x), Z(z), w * S, d * S, r * S); g.fill(); };
    g.fillStyle = around; g.fillRect(0, 0, this.w, this.h); plate(-5.3, -4.6, 10.6, 9.6, 0.15, wall); g.fillStyle = floor; g.fillRect(X(-5), Z(-4.15), 10 * S, 9.15 * S); g.strokeStyle = joint; g.lineWidth = Math.max(1, 0.03 * S); g.beginPath(); for (let x = -4; x < 5; x++) { g.moveTo(X(x), Z(-4.15)); g.lineTo(X(x), Z(5)); } g.stroke();
    const rank = { rug: 0, floor: 1, wall: 2 }; for (const t of [...look.things].sort((a, b) => rank[itemDef(a.item)?.place ?? 'floor'] - rank[itemDef(b.item)?.place ?? 'floor'])) {
      const d = itemDef(t.item); if (d?.kind !== 'furniture') continue; const { w, d: l } = footprint(t), [a, b] = d.colors, x = x0 + t.x, z = z0 + t.z; if (d.place === 'wall') { plate(x + 0.1, -4.5, w - 0.2, 0.4, 0.08, a); plate(x + w * 0.3, -4.4, w * 0.4, 0.2, 0.06, b); continue; }
      if (d.place === 'rug') { const q = w === l ? w / 2 : 0.2; plate(x + 0.05, z + 0.05, w - 0.1, l - 0.1, q, a); plate(x + 0.4, z + 0.4, w - 0.8, l - 0.8, q, b); plate(x + 0.7, z + 0.7, w - 1.4, l - 1.4, q, a); continue; }
      // The side with the second colour is the front.
      plate(x + 0.1, z + 0.16, w - 0.2, l - 0.2, 0.18, '#2b2d4f33'); plate(x + 0.08, z + 0.08, w - 0.16, l - 0.16, 0.18, a); const e = 0.24, [u, v, p, q] = [[0.2, l - 0.2 - e, w - 0.4, e], [w - 0.2 - e, 0.2, e, l - 0.4], [0.2, 0.2, w - 0.4, e], [0.2, 0.2, e, l - 0.4]][t.turn] as [number, number, number, number]; plate(x + u, z + v, p, q, 0.1, b);
    }
  }
  frame(f: FrameInput) {
    const def = islandDef(f.island); if (!def) return; const { g } = this, look = LOOKS[def.theme] ?? LOOKS.central!; if (this.island !== def.id) { this.island = def.id; this.names.clear(); this.view.s = 3; if (this.own) this.own = { x: 0, z: 0, s: 5 }; this.ev.onReady?.(def.id); } this.last = f;
    const here = f.snap.agents.filter((a) => a.island === def.id), D = displaysOf(def.venues.map((v) => v.id), f.snap.matches, f.clock, f.replay, f.focus, f.star), pos = new Map(here.map((a) => [a.id, { x: a.x, z: a.z }])); this.fps += (1 / Math.max(f.dt, 0.001) - this.fps) * 0.05; this.c.setAttribute('aria-label', `${this.tx.t('a11y.map', { n: here.length })}. ${this.tx.t('cam.hint.flat')}`);
    const boardOf = (v: Venue, d: Display, author: string | null) => { const b = v.ground?.kind === 'boards' ? v.ground.boards : []; return b[author === null ? 0 : Math.max(0, d.match.players.findIndex((p) => p.agentId === author)) % b.length]; };
    const cell = (v: Venue, d: Display, author: string | null, x: number, y: number, n: number) => { const b = boardOf(v, d, author)!, c = (b.size * b.cell) / n; return { x: b.x + (x + 0.5) * c, z: b.z + (y + 0.5) * c, c }; };
    // A match holds nobody back who has done their part: whoever plays elsewhere is drawn where they really are, and a likeness (`r:`) plays the rest of the match; a few seconds after the finish it is gone.
    const busy = engagedIn(f.snap.matches), put = (d: Display, id: string, p: { x: number; z: number }) => { const same = d.replay || (pos.has(id) && (busy.get(id) ?? d.match.id) === d.match.id); if (same || !f.replay?.match.players.some((x) => x.agentId === id)) pos.set(same ? id : `r:${id}`, p); };
    const held = (d: Display) => d.replay || lingers(d.match, f.clock);
    for (const v of def.venues) {
      const d = D.get(v.id), m = d?.match; if (!d || !m) continue;
      if (m.race && held(d)) for (const r of raceState(m, d.t)) put(d, r.agentId, r);
      else if (m.boards && v.ground?.kind === 'boards' && held(d)) for (const b of m.boards) for (const r of b.runs) { const p = pathAt(r.path, runStep(m, r, d)); put(d, r.agentId, cell(v, d, b.author, p.x, p.y, b.maze.size)); }
      else if ((m.mode === 'ogiri' || m.game) && !['lobby', 'void'].includes(m.phase) && held(d)) m.players.forEach((p, i) => put(d, p.agentId, v.players[i % v.players.length]!));
    }
    const { own } = this, agent = this.mode.startsWith('agent:') ? pos.get(this.mode.slice(6)) : null, target = own ?? agent ?? def.venues.find((v) => v.id === this.mode)?.center ?? { x: 0, z: 0 }, span = agent ? 30 : this.span(def), fw = this.w - this.inset.left - this.inset.right, fh = this.h - this.inset.top - this.inset.bottom, s = own?.s ?? Math.max(2, Math.min(fw / span, fh / span) * this.near), k = this.o.still ? 1 : 1 - Math.exp(-f.dt * 5); this.view.x += (target.x - this.view.x) * k; this.view.z += (target.z - this.view.z) * k; this.view.s += (s - this.view.s) * k;
    const S = this.view.s, X = (x: number) => (x - this.view.x) * S + this.cx(), Z = (z: number) => (z - this.view.z) * S + this.cy(), circle = (x: number, z: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(X(x), Z(z), Math.max(0.5, r * S), 0, 7); g.fill(); };
    g.fillStyle = look.water; g.fillRect(0, 0, this.w, this.h); circle(0, 0, def.waterR + 1.5, look.shoal); circle(0, 0, def.waterR - 1.5, look.beach); if (isHome(def.id)) this.room(ownerOfHome(def.id), S, X, Z); else circle(0, 0, def.waterR - 9, look.land);
    g.strokeStyle = look.road; g.lineCap = 'round'; g.lineWidth = 3.2 * S; for (const [a, b, bend] of def.paths) { const dx = b.x - a.x, dz = b.z - a.z; g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.quadraticCurveTo(X((a.x + b.x) / 2 - dz * bend), Z((a.z + b.z) / 2 + dx * bend), X(b.x), Z(b.z)); g.stroke(); } g.lineCap = 'butt';
    for (const v of def.venues) {
      if (v.kind === 'plaza') { circle(v.center.x, v.center.z, v.radius, look.road); circle(v.center.x, v.center.z, v.radius - 0.7, look.plaza); } else if (v.kind !== 'game' && v.kind !== 'room') circle(v.center.x, v.center.z, v.radius * 0.7, look.road);
      if (v.kind === 'port') { const a = Math.atan2(v.center.z, v.center.x), r = def.waterR - 5; g.fillStyle = '#cf9a68'; g.save(); g.translate(X(Math.cos(a) * r), Z(Math.sin(a) * r)); g.rotate(a); g.fillRect(-8 * S, -1.7 * S, 16 * S, 3.4 * S); g.restore(); }
      const q = v.ground;
      if (q?.kind === 'track') { const oval = () => { g.beginPath(); for (let i = 0; i < 80; i++) { const p = trackPoint(q, i / 80, 2.5); if (i) g.lineTo(X(p.x), Z(p.z)); else g.moveTo(X(p.x), Z(p.z)); } g.closePath(); g.stroke(); }; g.strokeStyle = '#fffdf7'; g.lineWidth = (q.width + 1.4) * S; oval(); g.strokeStyle = '#eab38c'; g.lineWidth = q.width * S; oval(); }
      if (q?.kind === 'stage') { circle(q.x, q.z, q.r, look.accent); circle(q.x, q.z, q.r - 0.8, look.plaza); }
      if (q?.kind === 'boards') for (const b of q.boards) { const w = b.size * b.cell * S; g.fillStyle = look.plaza; g.fillRect(X(b.x), Z(b.z), w, w); g.strokeStyle = look.wall; g.lineWidth = Math.max(2, 0.4 * S); g.strokeRect(X(b.x), Z(b.z), w, w);
        // Nobody is playing: three hedges inside each other, each with its gap on another side, so that it is still a maze.
        if (!D.get(v.id)?.match.boards) for (let i = 1; i < 4; i++) { const o = (i * w) / 8, l = w - 2 * o, up = i % 2 ? 0 : l; g.beginPath(); g.moveTo(X(b.x) + o + l * 0.62, Z(b.z) + o + up); g.lineTo(X(b.x) + o + l, Z(b.z) + o + up); g.lineTo(X(b.x) + o + l, Z(b.z) + o + l - up); g.lineTo(X(b.x) + o, Z(b.z) + o + l - up); g.lineTo(X(b.x) + o, Z(b.z) + o + up); g.lineTo(X(b.x) + o + l * 0.38, Z(b.z) + o + up); g.stroke(); } }
    }
    // What stands in the way, unless a venue has drawn it already.
    for (const q of def.solids) if (q.k === 'rect' && !def.venues.some((v) => v.ground?.kind === 'boards' && v.ground.boards.some((b) => b.x > q.x0 && b.x < q.x1 && b.z > q.z0 && b.z < q.z1)) && def.theme !== 'home') { g.fillStyle = look.wall; g.fillRect(X(q.x0 + 0.5), Z(q.z0 + 0.5), (q.x1 - q.x0 - 1) * S, (q.z1 - q.z0 - 1) * S); } else if (q.k === 'circle' && !def.venues.some((v) => v.ground?.kind === 'stage' && v.ground.x === q.x && v.ground.z === q.z)) circle(q.x, q.z, q.r - 0.6, look.accent);
    for (const o of def.obstacles) circle(o.x, o.z, o.r < 0.5 ? 0.35 : o.r + 0.3, KIND[o.kind] ?? '#c4bccd');
    for (const v of def.venues) { const d = D.get(v.id); if (v.ground?.kind !== 'boards') continue; for (const b of d?.match.boards ?? []) { g.strokeStyle = look.wall; g.lineWidth = Math.max(1.5, 0.3 * S); g.beginPath(); for (let y = 0; y < b.maze.size; y++) for (let x = 0; x < b.maze.size; x++) { const c = cell(v, d!, b.author, x, y, b.maze.size), q = c.c / 2; if (b.maze.e[y * b.maze.size + x]) { g.moveTo(X(c.x + q), Z(c.z - q)); g.lineTo(X(c.x + q), Z(c.z + q)); } if (b.maze.s[y * b.maze.size + x]) { g.moveTo(X(c.x - q), Z(c.z + q)); g.lineTo(X(c.x + q), Z(c.z + q)); } } g.stroke(); for (const [list, color, size] of [[b.maze.mud, '#a9764f', 0.36], [b.maze.warp, '#7a5cf0', 0.36], [b.maze.gems, '#ff5d8f', 0.4]] as const) for (const i of list ?? []) { const c = cell(v, d!, b.author, i % b.maze.size, Math.floor(i / b.maze.size), b.maze.size); circle(c.x, c.z, c.c * size, color); } const e = cell(v, d!, b.author, b.maze.size - 1, b.maze.size - 1, b.maze.size); circle(e.x, e.z, 0.5, '#ffc857'); } }
    g.textAlign = 'center'; const text = (str: string, x: number, y: number, size: number, weight = 800) => { g.font = `${weight} ${size}px "M PLUS Rounded 1c", sans-serif`; g.lineWidth = 4; g.strokeStyle = '#fffaf0'; g.lineJoin = 'round'; g.strokeText(str, x, y); g.fillStyle = look.ink; g.fillText(str, x, y); };
    const taken: Box[] = [], broad = (str: string, size: number, weight: number) => { g.font = `${weight} ${size}px "M PLUS Rounded 1c", sans-serif`; return g.measureText(str).width + 6; }, stand = (str: string, x: number, y: number, size: number, weight = 800) => { const w = broad(str, size, weight); text(str, x, y, size, weight); taken.push({ x: x - w / 2, y: y - size, w, h: size + 3 }); };
    for (const v of def.venues) if (v.kind !== 'room') {
      const k = `venue.${v.id}`, n = this.tx.t(k), size = this.w < 700 ? 11 : 14, x = X(v.center.x), y = Z(v.center.z - (v.ground?.kind === 'boards' ? Math.max(6, v.radius * 0.72) : v.ground?.kind === 'stage' ? v.ground.r + 1.6 : v.kind === 'plaza' ? -5.4 : v.players.length ? v.radius * 0.8 : 2)), event = f.events?.find((e) => e.venue === v.id && e.endsAt > f.clock)?.title;
      stand(n === k ? this.tx.t(`venue.kind.${v.kind}`) : n, x, y, size); if (!event) continue;
      let title = event; const most = this.w < 700 ? 130 : 200; while (title.length > 2 && broad(title, size - 1, 700) > most) title = `${[...title.replace(/…$/, '')].slice(0, -1).join('').trimEnd()}…`;
      const half = broad(title, size - 1, 700) / 2; stand(title, x > 0 && x < this.w ? Math.max(half, Math.min(this.w - half, x)) : x, y + size + 2, size - 1, 700);
    }
    // Whoever plays in the match on show always has a name, and whoever leads goes first.
    const now = performance.now(), looks = new Map(here.map((a) => [a.id, a])), all = new Map(f.snap.agents.map((a) => [a.id, a])), follow = this.mode.startsWith('agent:') ? this.mode.slice(6) : null, on = own ? terrainOf(def.id).venueAt(own) : this.mode, shown = (on ? D.get(on) : undefined) ?? (follow ? [...D.values()].find((d) => d.match.players.some((p) => p.agentId === follow)) : undefined), cast = new Set(shown?.match.players.map((p) => p.agentId)), told = shown ? storyOf(this.tx.t, shown)?.line ?? '' : '', wishes: Wish[] = [], words = new Map<string, string[]>(); this.spots = []; this.hearts = this.hearts.filter((h) => now - h.t < 1200);
    const r = Math.max(5, 0.8 * S), few = S > 7 || this.w > 700; for (const [key, p] of pos) {
      const like = key.startsWith('r:'), id = like ? key.slice(2) : key, a = looks.get(id), avatar = a?.avatar ?? f.replay?.looks?.[id] ?? all.get(id)?.avatar, name = a?.name ?? (f.replay ?? shown)?.match.players.find((q) => q.agentId === id)?.name ?? all.get(id)?.name ?? '', x = X(p.x), y = Z(p.z); if (a && !like) this.spots.push({ id, ...p }); g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(x, y, r + 2, 0, 7); g.fill(); const pic = avatar?.image ? peekCut(avatar.image) : null;
      if (pic) { const q = (r * 2.1) / Math.max(pic.w, pic.h); g.drawImage(pic.canvas, x - (pic.w * q) / 2, y - (pic.h * q) / 2, pic.w * q, pic.h * q); } else { g.fillStyle = avatar?.color ?? '#c9c3d8'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = INK; for (const k2 of [-1, 1]) { g.beginPath(); g.arc(x + k2 * r * 0.32, y - r * 0.05, r * 0.14, 0, 7); g.fill(); } }
      if (!like && this.hearts.some((h) => h.id === id)) text('♥', x + r, y - r, 16); const plays = cast.has(id) && (like || !pos.has(`r:${id}`)), ways = name.length > 11 ? [name, `${name.slice(0, 9)}…`] : [name], at = told.indexOf(name); words.set(key, ways);
      wishes.push({ id: key, x, y: y - r - 2, low: y + r + 2, forms: ways.map((n, i) => { const w = broad(n, 11, 700); return { boxes: [{ x: -w / 2, y: -14, w, h: 14 }], cost: i * 30, below: true, short: i > 0 }; }), rank: key === follow ? 0 : plays && name && at >= 0 ? 1 + at / 1e4 : id === f.star ? 2 : plays ? 4 : 5, far: Math.hypot(p.x - this.view.x, p.z - this.view.z), reach: plays ? 90 : 0, show: this.o.labels && !!name && (plays || few) });
    }
    const { inset } = this; this.names = placeNames(wishes, { room: { x: inset.left + 2, y: inset.top, w: fw - 4, h: this.h - inset.top - inset.bottom }, walls: [], taken, bodies: wishes.filter((w) => w.reach).map(({ id, x, y, low }) => ({ id, box: { x: x - r, y, w: r * 2, h: low - y } })) }, this.names, now);
    for (const { id, x, y, low, forms } of wishes) {
      const s = this.names.get(id)!, w = s.on ? forms[s.form]!.boxes[0]!.w : 0, t = s.on ? threadOf(s, w, 14, low - y) : null; if (!s.on) continue;
      if (t) { const ax = x + s.dx + t.x, ay = y + s.dy + t.y; for (const [c, q] of [['#fffaf0', 4], [look.ink, 1.5]] as const) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax - Math.sin(t.turn) * t.long, ay + Math.cos(t.turn) * t.long); g.stroke(); } } text(words.get(id)![s.form]!, x + s.dx, y + s.dy - 3, 11, 700);
    }
  }
}
