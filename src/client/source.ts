import { replayMatch, spectatorView, type SpectatorMatch } from '../shared/games/match';
import { localView } from '../shared/sim/books';
import { LocalSimulation } from '../shared/sim/simulation';
import type { Persona } from '../shared/sim/residents';
import type { AgentProfile, AgentView, FeedItem, RankRow, WorldSnapshot } from '../shared/view';
import type { Avatar, Mode } from '../shared/types';
import { say, translate } from '../shared/i18n';
import { setMonuments } from './scene/monuments';
import { learn } from '../shared/views/economy';
import type { RoomView } from '../shared/views/homes';
import { isHome, islandDef, ownerOfHome, registerIsland, setRoomLook, START, venueForMode } from '../shared/world/islands';
import type { IslandId, VenueId } from '../shared/world/terrain';
import { api, clearLocal, loadLocal, localeCell, saveLocal, settingsCell } from './store';
import { renew } from './fresh';

export interface ReplayRef { id: string; mode: Mode; at: number; label?: string; /** missing when the server does not say it and the game has more than one place */ venue?: VenueId }
export interface LogRow { id: number; type: string; data: Record<string, unknown>; at: string }
export interface AgentDetail { profile: AgentProfile; feed?: FeedItem[]; log?: LogRow[] | null }
export type Status = 'ready' | 'connecting' | 'lost' | 'unavailable';
/** Local simulation and online arena look identical to the renderer and the HUD. */
export interface WorldSource { kind: 'local' | 'online'; status: Status; snapshot(): WorldSnapshot; clock(): number; advance(ms: number): void; detail(id: string): Promise<AgentDetail | null>; ranking(): Promise<RankRow[]>; replays(): Promise<ReplayRef[]>; replay(id: string): Promise<{ match: SpectatorMatch; verified: boolean; looks?: Record<string, Avatar> }>; cheer(id: string): void; onCheer?: (id: string) => void; dispose(): void;
  /** Which island the visitor looks at: the steady stream of positions only covers that one. */
  watch(island: IslandId): void;
  /** Public read model of a feature (GET /api/w/<feature>). Null where the feature does not exist, as in the local demo. */
  view<T>(feature: string, id?: string, query?: Record<string, string>): Promise<T | null> }

export class LocalSource implements WorldSource {
  kind = 'local' as const; status: Status = 'ready'; sim: LocalSimulation; mine: Persona | null = null; left = false; damaged = false; saveFailed = false; onCheer?: (id: string) => void; private cache: { key: string; snap: WorldSnapshot } | null = null; private off: () => void;
  constructor(seed: string) {
    this.sim = new LocalSimulation(seed, localeCell.get(), translate);
    if (settingsCell.get().persist) { const { save, damaged } = loadLocal(); this.damaged = damaged; if (save) { this.sim.load(save); this.mine = save.mine; this.left = save.left; } }
    this.sim.onResult = () => this.persist(); this.off = localeCell.sub(() => { this.sim.locale = localeCell.get(); });
  }
  persist() { this.saveFailed = settingsCell.get().persist ? !saveLocal(this.sim.save(this.mine, this.left)) : false; }
  setMine(p: Persona) { const was = this.mine; this.mine = p; if (was && !this.left) this.sim.editMine(p); else { this.left = false; this.sim.addMine(p); } this.cache = null; this.persist(); }
  leave() { if (!this.mine) return; this.stash = this.sim.agents.get(this.mine.id)?.stats; this.sim.removeMine(this.mine.id); this.left = true; this.cache = null; this.persist(); } private stash?: Parameters<LocalSimulation['addMine']>[1];
  comeBack() { if (!this.mine) return; this.left = false; this.sim.addMine(this.mine, this.stash); this.cache = null; this.persist(); }
  remove() { if (!this.mine) return; if (!this.left) this.sim.removeMine(this.mine.id); this.mine = null; this.left = false; this.stash = undefined; this.cache = null; this.persist(); }
  clear() { clearLocal(); }
  snapshot() { const key = `${this.sim.time}|${this.sim.paused}`; if (this.cache?.key !== key) this.cache = { key, snap: this.sim.snapshot() }; return this.cache.snap; }
  clock() { return this.sim.time + this.sim.alpha * 100; } advance(ms: number) { this.sim.advance(ms); }
  async detail(id: string) { const profile = this.sim.profile(id); return profile && { profile, feed: this.sim.history(id) }; } async ranking() { return this.sim.ranking().filter((r) => r.matches > 0); }
  async replays() { return this.sim.replays.map((r) => ({ id: r.id, mode: r.mode, at: r.createdAt, venue: r.venue, label: r.inputs.flatMap((i) => (i.k === 'join' ? [i.p.name] : [])).join(', ') })); }
  async replay(id: string) { const r = this.sim.replays.find((x) => x.id === id)!, { match, verified } = replayMatch(r); return { match: spectatorView(match), verified }; }
  cheer(id: string) { this.onCheer?.(id); } watch() {} async view<T>(feature: string, id?: string, query?: Record<string, string>) { return localView(this.sim, (m) => say(localeCell.get(), m), feature, id, query) as T | null; } dispose() { this.off(); }
}

const onlyPlace = (mode: Mode) => { const [a, b] = [venueForMode(mode).id, venueForMode(mode, 'casual').id]; return a === b ? a : undefined; };
type Wire = { t: 'snapshot'; world: WorldSnapshot } | { t: 'agents'; agents: AgentView[] } | { t: 'pos'; island?: IslandId; a: [string, number, number, number, 0 | 1, AgentView['emote'], AgentView['presence']][] } | { t: 'match'; match: SpectatorMatch; time: number } | { t: 'feed'; item: FeedItem } | { t: 'cheer'; agentId: string };
const EMPTY: WorldSnapshot = { mode: 'EXTERNAL_LIVE', time: 0, paused: false, agents: [], matches: [], feed: [] };
export class OnlineSource implements WorldSource {
  kind = 'online' as const; status: Status = 'connecting'; onCheer?: (id: string) => void; private snap = EMPTY; private offset = 0; private ws?: WebSocket; private tries = 0; private closed = false; private timer = 0; private own = new Set<string>(); private island: IslandId = START;
  constructor(private changed: () => void) { this.open(); }
  private open() {
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
    ws.onopen = () => { if (this.island !== START) this.tell(); }; ws.onmessage = (e) => { this.on(JSON.parse(String(e.data)) as Wire); };
    ws.onclose = () => { if (this.closed) return; const had = this.status === 'ready' || this.status === 'lost'; this.status = had ? 'lost' : ++this.tries >= 3 ? 'unavailable' : 'connecting'; this.changed(); this.timer = window.setTimeout(() => this.open(), Math.min(15_000, 800 * 1.7 ** Math.min(8, this.tries++))); };
  }
  private tell() { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'watch', island: this.island })); }
  private room = 0;
  /** A home is drawn from what stands in it; the server is asked again while somebody looks, because the owner may be moving things. */
  watch(island: IslandId) {
    if (island === this.island) return; this.island = island; this.tell(); clearInterval(this.room); if (!isHome(island)) return;
    const owner = ownerOfHome(island), read = () => { this.view<RoomView>('homes', owner, { look: '1' }).then((v) => { if (v?.look && this.island === island) { learn(v.designs); setRoomLook(owner, v.look); this.changed(); } }, () => undefined); };
    read(); this.room = window.setInterval(read, 10_000);
  }
  private on(m: Wire) {
    const s = this.snap;
    if (m.t === 'snapshot') { if (this.status === 'lost') void renew(); setMonuments(m.world.monuments); learn(m.world.designs); for (const d of m.world.islands ?? []) if (!islandDef(d.id)) try { registerIsland(d); } catch (e) { console.warn('island skipped', d.id, e); } this.snap = { ...m.world, agents: this.mine(m.world.agents) }; this.offset = m.world.time - Date.now(); this.status = 'ready'; this.tries = 0; this.changed(); }
    else if (m.t === 'agents') this.snap = { ...s, agents: this.mine(m.agents) };
    // Positions of the watched island. Everybody else keeps what the list of agents said last.
    else if (m.t === 'pos') { const p = new Map(m.a.map((x) => [x[0], x])), island = m.island; this.snap = { ...s, agents: s.agents.map((a) => { const q = p.get(a.id); if (!q) return a; const [, x, z, heading, mv, emote, presence] = q; return { ...a, ...(island ? { island } : {}), x, z, heading, moving: !!mv, emote, presence }; }) }; }
    else if (m.t === 'match') { this.offset = m.time - Date.now(); this.snap = { ...s, matches: [...s.matches.filter((x) => x.id !== m.match.id && !(x.finishedAt && m.time - x.finishedAt > 300_000)), m.match] }; }
    else if (m.t === 'feed') this.snap = { ...s, feed: [...s.feed.slice(-59), m.item] }; else if (m.t === 'cheer') this.onCheer?.(m.agentId);
  }
  /** Marks the visitor's own agents. The server never says publicly who owns whom. */
  mark(ids: string[]) { if (ids.length === this.own.size && ids.every((i) => this.own.has(i))) return; this.own = new Set(ids); this.snap = { ...this.snap, agents: this.mine(this.snap.agents) }; }
  private mine(list: AgentView[]) { return this.own.size ? list.map((a) => (this.own.has(a.id) ? { ...a, mine: true } : a)) : list; }
  snapshot() { return this.snap; } clock() { return Date.now() + this.offset; } advance() {}
  async detail(id: string) { const r = await api<{ profile: AgentProfile; history: LogRow[] | null }>('GET', `/api/agents/${encodeURIComponent(id)}`); return { profile: r.profile, log: r.history }; }
  async ranking() { return (await api<{ rows: RankRow[] }>('GET', '/api/ranking')).rows; } async replays() { return (await api<{ replays: { match_id: string; mode: Mode; created_at: number; players: string[]; venue: VenueId | null }[] }>('GET', '/api/replays')).replays.map((r) => ({ id: r.match_id, mode: r.mode, at: r.created_at, venue: r.venue ?? onlyPlace(r.mode), label: r.players.join(', ') })); }
  replay(id: string) { return api<{ match: SpectatorMatch; verified: boolean; looks: Record<string, Avatar> }>('GET', `/api/replays/${encodeURIComponent(id)}`); }
  cheer(id: string) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'cheer', agentId: id })); } async view<T>(feature: string, id?: string, query?: Record<string, string>) { return api<T>('GET', `/api/w/${feature}${id ? `/${encodeURIComponent(id)}` : ''}${query ? `?${new URLSearchParams(query)}` : ''}`); }
  dispose() { this.closed = true; clearTimeout(this.timer); clearInterval(this.room); this.ws?.close(); }
}
