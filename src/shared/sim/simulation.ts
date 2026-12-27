import { createRng, type Rng } from '../rng';
import { active, createMatch, isOver, join, leave, owes, RULES_VERSION, spectatorView, submit, tick as tickMatch, toRecord, type Match, type MatchConfig, type MatchRecord } from '../games/match';
import { moduleOf } from '../games/modules';
import { applyResult, emptyStats, fullStats, levelOf, metricView, overallRating, type Stats } from '../progression';
import { MODES, type Locale, type Mode, type Presence, type TurnGame } from '../types';
import type { AgentProfile, AgentView, Bubble, FeedItem, Msg, RankRow, WorldSnapshot } from '../view';
import { homeOf, isHome, ownerOfHome, setRoomLook, standing, START, terrainOf, venueForMode, venueOf } from '../world/islands';
import type { IslandId, VenueId } from '../world/terrain';
import { World } from '../world/world';
import { LocalController, SIM_JUDGES, simulatedBallots, zIntent, type Controller, type Intent } from './controller';
import { SIM_HOMES } from './homes';
import { OUTFITS } from './outfits';
import { simulatedVerdict } from './policies/debate';
import { RESIDENTS, TRAIT_KEYS, type Persona } from './residents';

export const TICK_MS = 100;
const base: Omit<MatchConfig, 'minPlayers' | 'maxPlayers'> = { lobbyMs: 5000, submitMs: 14_000, turnMs: 12_000, voteMs: 16_000, pendingMs: 30_000, runMs: 60_000, minJudges: 3, maxJudges: 3, judgeGraceMs: 0, liveBoard: true, showcaseStepMs: 170, showcaseMaxMs: 180_000 };
export const LOCAL_CONFIG: Record<Mode, MatchConfig> = {
  creation_race: { ...base, minPlayers: 2, maxPlayers: 4 }, ogiri: { ...base, minPlayers: 2, maxPlayers: 3 },
  maze_sprint: { ...base, minPlayers: 2, maxPlayers: 3 }, maze_swap: { ...base, minPlayers: 2, maxPlayers: 2 },
  puzzles: { ...base, minPlayers: 2, maxPlayers: 4 }, shootout: { ...base, minPlayers: 2, maxPlayers: 2 }, battle_royale: { ...base, minPlayers: 4, maxPlayers: 6, lobbyMs: 7000 },
  werewolf: { ...base, minPlayers: 5, maxPlayers: 6, lobbyMs: 7000 }, debate: { ...base, minPlayers: 2, maxPlayers: 2 }, quest: { ...base, minPlayers: 2, maxPlayers: 4 },
};
/** So many games look for players at the same time. More would leave everybody waiting. */
const OPEN_LOBBIES = 4;
const RESULT_HOLD_MS = 9000;
/** After so many talks two residents call each other friends. */
export const FRIENDS = 2;

type Activity = { kind: 'idle' | 'visiting' | 'watching' | 'heading' | 'waiting' | 'playing' | 'chatting'; mode?: Mode; venue?: VenueId; with?: string; since: number };
interface SimAgent {
  persona: Persona; controller: Controller; mine: boolean; stats: Stats; activity: Activity; nextThink: number; rng: Rng;
  lastMatch: number; lastMode: Record<Mode, number>; lastChat: number; bubble: Bubble | null; goal: Mode; affinity: Map<string, number>; rival: Map<string, number>; used: string[]; history: FeedItem[];
}
interface Chat { a: string; b: string; /** Who was waiting for a game goes on waiting afterwards. */ back: Record<string, Activity>; lines: { who: string; msg: Msg }[]; next: number; at: number }
/** Said aloud on an island by one resident to another. */
export interface Said { id: number; t: number; island: IslandId; venue: VenueId | null; by: string; to: string; msg: Msg }
/** What two residents went through together. `by` is missing when it belongs to both, `places` are those of the two in a match, in the order of their names in the key. */
export interface Shared { t: number; type: 'met' | 'greeted' | 'wrote' | 'visited' | 'friends' | 'match'; by?: string; at?: { island: IslandId; venue?: VenueId }; match?: string; mode?: Mode; places?: [number | null, number | null]; team?: boolean }
const pairKey = (a: string, b: string) => (a < b ? `${a}~${b}` : `${b}~${a}`);
export interface LocalSave { v: 1; stats: Record<string, Stats>; replays: MatchRecord[]; mine: Persona | null; left: boolean }

/** Autonomous LOCAL_SIMULATION world: fixed tick, seeded, no network. Rendering only reads snapshot(). */
export class LocalSimulation {
  time = 0; paused = false; world = new World(); agents = new Map<string, SimAgent>(); matches = new Map<Mode, Match>();
  feed: FeedItem[] = []; replays: MatchRecord[] = []; completed = 0;
  private seq = 0; private played = new Map<Mode, number>(); private feedId = 0; private seen = new Map<string, number>(); private chats: Chat[] = []; private due = new Map<string, number>(); private acc = 0;
  onResult?: (m: Match) => void;
  /** For the pages about life beside the games (books.ts). Only the latest is kept. */
  talk: Said[] = []; shared = new Map<string, Shared[]>();
  private remember(a: string, b: string, ...what: Omit<Shared, 't'>[]) { const k = pairKey(a, b), b0 = this.world.bodies.get(a), venue = b0 && terrainOf(b0.island).venueAt(b0), l: Shared[] = this.shared.get(k) ?? [{ t: this.time, type: 'met', ...(b0 ? { at: { island: b0.island, ...(venue ? { venue } : {}) } } : {}) }]; l.push(...what.map((x) => ({ t: this.time, ...x }))); if (l.length > 80) l.splice(1, l.length - 80); this.shared.set(k, l); }

  constructor(readonly seed: string, public locale: Locale = 'en', private translate: (locale: Locale, key: string) => string = (_l, k) => k) {
    // Spawn beside venues so that the first matches are under way within seconds.
    const first: Mode[] = ['creation_race', 'ogiri', 'ogiri', 'debate', 'ogiri', 'puzzles', 'creation_race', 'creation_race', 'debate', 'shootout', 'puzzles', 'shootout'];
    for (const mode of new Set(first)) this.open(mode); for (const [id, look] of Object.entries(SIM_HOMES)) setRoomLook(id, look);
    RESIDENTS.forEach((p, i) => { const mode = first[i]!, v = venueOf(this.matches.get(mode)!.venue)!; this.spawn(p, false, { x: v.entry.x * 0.9 + (i % 3) - 1, z: v.entry.z * 0.9 + (i % 2) * 1.6 }, v.island); this.apply(p.id, { kind: 'queue', mode }); });
  }

  // ---------- population ----------
  private spawn(p: Persona, mine: boolean, at = { x: 0, z: 9 }, island: IslandId = START) {
    const a: SimAgent = {
      persona: p, controller: new LocalController(p), mine, stats: emptyStats(), activity: { kind: 'idle', since: this.time }, nextThink: this.time + 600, rng: createRng(`${this.seed}/agent/${p.id}`),
      lastMatch: this.time - 30_000, lastMode: Object.fromEntries(MODES.map((m) => [m, this.time - 90_000])) as Record<Mode, number>, lastChat: this.time - 10_000, bubble: null, goal: 'ogiri', affinity: new Map(), rival: new Map(), used: [], history: [],
    };
    a.goal = a.rng.pick(MODES); this.agents.set(p.id, a); this.world.add(p.id, at, island); return a;
  }
  addMine(p: Persona, stats?: Stats) { if (this.agents.has(p.id)) return; const a = this.spawn(p, true); if (stats) a.stats = fullStats(stats); this.say({ kind: 'world', msg: { key: 'feed.arrived', params: { name: p.name } }, agentIds: [p.id] }); }
  editMine(p: Persona) { const a = this.agents.get(p.id); if (a?.mine) { a.persona = p; a.controller = new LocalController(p); } }
  removeMine(id: string) {
    const a = this.agents.get(id); if (!a?.mine) return;
    for (const m of this.matches.values()) if (!isOver(m)) leave(m, id, this.time);
    this.chats = this.chats.filter((c) => { if (c.a !== id && c.b !== id) return true; for (const o of [c.a, c.b]) if (o !== id) this.free(o); return false; });
    this.world.remove(id); this.agents.delete(id); this.say({ kind: 'world', msg: { key: 'feed.departed', params: { name: a.persona.name } }, agentIds: [] });
  }

  // ---------- clock ----------
  /** Advance by real elapsed time; long gaps are dropped, never replayed as a burst. */
  advance(elapsedMs: number) {
    if (this.paused) { this.acc = 0; return; }
    this.acc += Math.min(elapsedMs, 250);
    while (this.acc >= TICK_MS) { this.acc -= TICK_MS; this.step(); }
  }
  get alpha() { return this.acc / TICK_MS; }

  step() {
    this.time += TICK_MS;
    for (const mode of MODES) this.runVenue(mode); this.openNext();
    this.world.step(TICK_MS, (id) => this.agents.get(id)?.activity.kind === 'playing' && !this.world.isMoving(id));
    this.runChats();
    for (const [id, a] of this.agents) {
      if (a.bubble && a.bubble.until < this.time) a.bubble = null;
      if (a.activity.kind === 'heading' && !this.world.isMoving(id)) this.arrive(id, a);
      if (this.time >= a.nextThink && a.activity.kind !== 'playing' && a.activity.kind !== 'chatting' && a.activity.kind !== 'heading') this.think(id, a);
    }
  }

  private think(id: string, a: SimAgent) {
    const me = this.world.bodies.get(id)!;
    const intent = a.controller.decide({
      type: 'world', now: this.time, island: me.island, waitingFor: a.activity.kind === 'waiting' ? a.activity.mode! : null, waitedMs: this.time - a.activity.since,
      sinceMatchMs: this.time - a.lastMatch, sinceModeMs: Object.fromEntries(MODES.map((m) => [m, this.time - a.lastMode[m]])) as Record<Mode, number>, sinceChatMs: this.time - a.lastChat,
      venues: MODES.map((mode) => { const m = this.matches.get(mode), venue = m?.venue ?? venueForMode(mode).id; const coming = [...this.agents.values()].filter((x) => x.activity.kind === 'heading' && x.activity.mode === mode).length; const count = (m?.phase === 'lobby' ? m.players.length : 0) + coming; return { mode, venue, here: venueOf(venue)!.island === me.island, joinable: m?.phase === 'lobby' && count < m.config.maxPlayers, waiting: count, needed: LOCAL_CONFIG[mode].minPlayers, live: !!m && m.phase !== 'lobby' && !isOver(m) }; }),
      others: [...this.agents].filter(([o]) => o !== id && this.world.bodies.get(o)!.island === me.island).map(([o, x]) => { const b = this.world.bodies.get(o)!; return { id: o, distance: Math.hypot(b.x - me.x, b.z - me.z), idle: ['idle', 'visiting', 'watching', 'waiting'].includes(x.activity.kind), affinity: Math.min(1, (a.affinity.get(o) ?? 0) / 5) }; }),
      homes: Object.keys(SIM_HOMES).filter((o) => this.agents.has(o) && homeOf(o) !== me.island && (o === id || ((a.affinity.get(o) ?? 0) >= 2 && this.world.bodies.get(o)!.island === homeOf(o)))),
    }, a.rng);
    this.apply(id, intent);
  }
  /** Every intent is validated against the schema and against current world state before it takes effect. */
  private apply(id: string, raw: Intent) {
    const p = zIntent.safeParse(raw), a = this.agents.get(id)!; a.nextThink = this.time + 3500 + a.rng.int(3500);
    if (!p.success) return;
    const i = p.data;
    if (i.kind === 'queue') { const venue = this.placeOf(i.mode); this.go(id, venue); a.activity = { kind: 'heading', mode: i.mode, venue, since: this.time }; a.goal = i.mode; }
    else if (i.kind === 'watch') { const venue = this.placeOf(i.mode); this.go(id, venue); a.activity = { kind: 'watching', mode: i.mode, venue, since: this.time }; a.nextThink += 7000; }
    else if (i.kind === 'visit') { this.go(id, i.venue); a.activity = { kind: 'visiting', venue: i.venue, since: this.time }; a.nextThink += 5000; }
    else if (i.kind === 'emote') this.world.emote(id, i.emote, 2200);
    else if (i.kind === 'leave_queue') { const m = this.matches.get(a.activity.mode!); if (m?.phase === 'lobby') leave(m, id, this.time); a.activity = { kind: 'idle', since: this.time }; a.lastMode[a.goal] = this.time; }
    else if (i.kind === 'chat') this.startChat(id, i.target);
  }
  private placeOf(mode: Mode): VenueId { return this.matches.get(mode)?.venue ?? venueForMode(mode).id; }
  private go(id: string, venue: VenueId, kind: 'spots' | 'players' = 'spots') {
    const from = this.world.bodies.get(id)!.island, to = venueOf(venue)!.island; this.world.goToVenue(id, venue, kind);
    if (from !== to && isHome(to) && ownerOfHome(to) !== id && this.agents.has(ownerOfHome(to))) this.remember(id, ownerOfHome(to), { type: 'visited', by: id });
    if (from !== to) this.say({ kind: 'world', island: to, msg: isHome(to) ? { key: ownerOfHome(to) === id ? 'feed.wentHome' : 'feed.visits', params: { name: this.name(id), owner: this.name(ownerOfHome(to)) } } : { key: 'feed.travelled', params: { name: this.name(id), island: { key: `island.${to}` } } }, agentIds: [id] });
  }
  private arrive(id: string, a: SimAgent) {
    const m = this.matches.get(a.activity.mode!);
    if (m?.phase === 'lobby' && join(m, { agentId: id, name: a.persona.name, ownerId: id, provenance: 'LOCAL_SIMULATION', status: 'active' }, this.time).ok) { a.activity = { ...a.activity, kind: 'waiting', since: this.time }; a.nextThink = this.time + 4000; }
    else { a.activity = { kind: 'watching', mode: a.activity.mode, venue: a.activity.venue, since: this.time }; a.nextThink = this.time + 6000 + a.rng.int(5000); }
  }
  private free(id: string) { const a = this.agents.get(id); if (a) { a.activity = { kind: 'idle', since: this.time }; a.nextThink = this.time + 800 + a.rng.int(1800); } }

  // ---------- social ----------
  private startChat(id: string, target: string) {
    const a = this.agents.get(id)!, b = this.agents.get(target); if (!b || !['idle', 'visiting', 'watching', 'waiting'].includes(b.activity.kind)) return;
    const bb = this.world.bodies.get(target)!, ab = this.world.bodies.get(id)!; if (bb.island !== ab.island) return; const d = Math.hypot(ab.x - bb.x, ab.z - bb.z) || 1;
    if (d > 2.4 && a.activity.kind !== 'waiting') this.world.goTo(id, { x: bb.x + ((ab.x - bb.x) / d) * 1.8, z: bb.z + ((ab.z - bb.z) / d) * 1.8 });
    const r = a.rng, last = [...this.feed].reverse().find((f) => f.kind === 'match' && f.msg?.key === 'feed.won');
    const topics: Msg[][] = [
      [{ key: `chat.weather.q${1 + r.int(3)}` }, { key: `chat.weather.a${1 + r.int(3)}` }],
      [{ key: 'chat.plan.q', params: { game: { key: `mode.${b.goal}` } } }, { key: `chat.plan.a${1 + r.int(3)}`, params: { game: { key: `mode.${a.goal}` } } }],
      ...(last && !last.agentIds.includes(id) ? [[{ key: last.agentIds.includes(target) ? 'chat.congrats.q' : 'chat.result.q', params: last.msg!.params }, { key: last.agentIds.includes(target) ? 'chat.congrats.a' : `chat.result.a${1 + r.int(2)}` }]] : []),
      ...((a.rival.get(target) ?? 0) > 1 ? [[{ key: 'chat.rival.q', params: { name: b.persona.name } }, { key: 'chat.rival.a' }]] : []),
    ];
    const greet = (who: SimAgent): Msg => ({ key: `chat.greet.${1 + who.rng.int(4)}`, params: { name: (who === a ? b : a).persona.name } }), [q, ans] = r.pick(topics);
    const back = Object.fromEntries([[id, a.activity], [target, b.activity]].filter(([, x]) => (x as Activity).kind === 'waiting')) as Chat['back'];
    a.activity = { kind: 'chatting', with: target, since: this.time }; b.activity = { kind: 'chatting', with: id, since: this.time }; a.lastChat = b.lastChat = this.time;
    this.chats.push({ a: id, b: target, back, at: 0, next: this.time + 600, lines: [{ who: id, msg: greet(a) }, { who: target, msg: greet(b) }, { who: id, msg: q! }, { who: target, msg: ans! }] });
    for (const [x, y] of [[a, target], [b, id]] as const) x.affinity.set(y, (x.affinity.get(y) ?? 0) + 1);
    this.remember(id, target, { type: 'greeted', by: id }, { type: 'greeted', by: target }, { type: 'wrote', by: id }, { type: 'wrote', by: target }, ...(a.affinity.get(target) === FRIENDS ? [{ type: 'friends' as const }] : []));
  }
  private after(c: Chat, id: string) { const was = c.back[id], a = this.agents.get(id)!; if (was && this.matches.get(was.mode!)?.phase === 'lobby' && this.matches.get(was.mode!)!.players.some((p) => p.agentId === id)) { a.activity = was; a.nextThink = this.time + 2500 + a.rng.int(3000); } else this.free(id); }
  private runChats() {
    this.chats = this.chats.filter((c) => {
      const A = this.world.bodies.get(c.a)!, B = this.world.bodies.get(c.b)!;
      // A game that begins takes its players out of the talk.
      const talking = [c.a, c.b].filter((x) => this.agents.get(x)!.activity.kind === 'chatting'); if (talking.length < 2) { for (const x of talking) this.after(c, x); return false; }
      this.world.face(c.a, B); this.world.face(c.b, A);
      if (this.world.isMoving(c.a) && this.time - this.agents.get(c.a)!.activity.since < 15_000) { c.next = this.time + 300; return true; }
      if (this.time < c.next) return true;
      const line = c.lines[c.at++];
      if (!line) { this.after(c, c.a); this.after(c, c.b); return false; }
      const s = this.agents.get(line.who)!; s.bubble = { msg: line.msg, until: this.time + 3000 }; if (c.at <= 2) this.world.emote(line.who, 'wave', 1200);
      const at = this.world.bodies.get(line.who)!; this.talk.push({ id: ++this.feedId, t: this.time, island: at.island, venue: terrainOf(at.island).venueAt(at), by: line.who, to: line.who === c.a ? c.b : c.a, msg: line.msg }); if (this.talk.length > 200) this.talk.splice(0, 60);
      this.say({ kind: 'chat', actor: s.persona.name, msg: line.msg, agentIds: [c.a, c.b] }); c.next = this.time + 2600; return true;
    });
  }

  // ---------- matches ----------
  /** Games that are played on two islands alternate between them. */
  private open(mode: Mode) {
    const n = ++this.seq, m = createMatch({ id: `local-${n}`, mode, seed: `${this.seed}/match/${n}`, salt: `salt-${n}`, config: LOCAL_CONFIG[mode], now: this.time, stakes: (this.played.get(mode) ?? 0) % 2 ? 'ranked' : 'casual' });
    this.played.set(mode, (this.played.get(mode) ?? 0) + 1); this.matches.set(mode, m); this.seen.set(m.id, m.log.length);
  }
  /** Keeps a few games open for entry, first those that have not been played for the longest time. */
  private openNext() {
    const list = [...this.matches.values()], busy = (mode: Mode) => { const m = this.matches.get(mode); return !!m && !(isOver(m) && this.time - m.finishedAt! > (m.phase === 'void' ? 1500 : RESULT_HOLD_MS)); };
    if (list.filter((m) => m.phase === 'lobby').length >= OPEN_LOBBIES) return;
    const next = MODES.filter((k) => !busy(k)).sort((a, b) => (this.matches.get(a)?.finishedAt ?? -1) - (this.matches.get(b)?.finishedAt ?? -1) || (this.played.get(a) ?? 0) - (this.played.get(b) ?? 0))[0]; if (!next) return;
    for (const p of this.matches.get(next)?.players ?? []) if (this.agents.get(p.agentId)?.activity.mode === next && this.agents.get(p.agentId)!.activity.kind === 'playing') this.free(p.agentId);
    this.open(next);
  }
  private runVenue(mode: Mode) {
    const m = this.matches.get(mode); if (!m) return;
    if (isOver(m) && this.time - m.finishedAt! > (m.phase === 'void' ? 1500 : RESULT_HOLD_MS)) for (const p of m.players) { const a = this.agents.get(p.agentId); if (a?.activity.kind === 'playing' && a.activity.mode === mode) this.free(p.agentId); }
    if (isOver(m)) return;
    tickMatch(m, this.time);
    if (m.phase !== 'lobby') this.play(m);
    const from = this.seen.get(m.id) ?? 0; this.seen.set(m.id, m.log.length);
    for (const l of m.log.slice(from)) this.onLog(m, l.type, l.actor, l.data);
  }
  private wait(key: string, ms: () => number) { const d = this.due.get(key); if (d === undefined) { this.due.set(key, this.time + ms()); return true; } if (this.time < d) return true; this.due.delete(key); return false; }
  private play(m: Match) {
    if (['design', 'answering', 'building'].includes(m.phase)) for (const p of active(m)) {
      const a = this.agents.get(p.agentId); if (!a || !owes(m, p.agentId) || this.wait(`${m.id}/${p.agentId}`, () => 2500 + a.rng.int(6500))) continue;
      const act = m.phase === 'design' ? a.controller.act({ type: 'race', courseId: m.data.courseId! }, a.rng)
        : m.phase === 'answering' ? a.controller.act({ type: 'ogiri', promptId: m.data.promptId!, used: a.used, taken: Object.values(m.data.answers), locale: this.locale }, a.rng)
        : a.controller.act({ type: 'build', ground: m.data.ground!, seed: `${m.seed}/${p.agentId}` }, a.rng);
      submit(m, p.agentId, p.agentId, act, this.time); this.world.emote(p.agentId, 'cheer', 1200);
      if (act.type === 'submit_answer') a.used = [...a.used.slice(-60), act.answer];
    }
    // Whoever is out of the game watches the rest of it, and may leave for something else.
    if (m.phase === 'playing') for (const p of m.players) { const a = this.agents.get(p.agentId); if (a?.activity.kind === 'playing' && a.activity.mode === m.mode && !moduleOf(m.mode)!.busy(m.data.game, p.agentId)) { a.activity = { kind: 'watching', mode: m.mode, venue: m.venue, since: this.time }; a.nextThink = this.time + 6000; } }
    if (m.phase === 'playing') for (const p of active(m)) {
      const a = this.agents.get(p.agentId), g = moduleOf(m.mode)!; if (!a || m.phase !== 'playing' || !owes(m, p.agentId) || this.wait(`${m.id}/${m.data.step}/${p.agentId}`, () => 1800 + a.rng.int(4200))) continue;
      submit(m, p.agentId, p.agentId, a.controller.act({ type: 'turn', mode: m.mode as TurnGame, want: g.pending(m.data.game, p.agentId)!, view: g.observe(m.data.game, p.agentId, this.locale), locale: this.locale }, a.rng), this.time);
    }
    if (m.phase === 'voting' && m.data.verdicts) for (const j of SIM_JUDGES) {
      if (m.phase !== 'voting' || m.data.verdicts.some((v) => v.judgeId === j.id) || this.wait(`${m.id}/${j.id}`, () => 4000 + SIM_JUDGES.indexOf(j) * 2000)) continue;
      submit(m, j.id, j.id, { type: 'submit_verdict', ballots: simulatedVerdict(j, moduleOf(m.mode)!.observe(m.data.game, null, this.locale), createRng(`${m.seed}/${j.id}`), (k) => this.translate(this.locale, k)) }, this.time);
    }
    if (m.phase === 'voting' && !m.data.verdicts) for (const j of SIM_JUDGES) {
      if (m.phase !== 'voting' || m.data.votes.some((v) => v.judgeId === j.id) || this.wait(`${m.id}/${j.id}`, () => 5000 + SIM_JUDGES.indexOf(j) * 2200)) continue;
      const entries = m.data.entries.map((e) => ({ id: e.id, answer: m.data.answers[e.agentId]! }));
      submit(m, j.id, j.id, { type: 'submit_votes', ballots: simulatedBallots(j, m.data.promptId!, entries, createRng(`${m.seed}/${j.id}`), (k) => this.translate(this.locale, k)) }, this.time);
    }
    if (m.phase === 'running') for (const p of active(m)) {
      const a = this.agents.get(p.agentId); if (!a || m.phase !== 'running' || !owes(m, p.agentId) || this.wait(`${m.id}/run/${p.agentId}`, () => 3000 + a.rng.int(4500))) continue;
      submit(m, p.agentId, p.agentId, a.controller.act({ type: 'solve', maze: m.data.mazes[m.data.boardOf[p.agentId]!]! }, a.rng), this.time);
    }
  }
  private name(id: string) { return this.agents.get(id)?.persona.name ?? id; }
  private onLog(m: Match, type: string, actor?: string, data?: Record<string, unknown>) {
    const game = { key: `mode.${m.mode}` }, say = (key: string, params: Msg['params'], agentIds: string[]) => this.say({ kind: 'match', msg: { key, params }, agentIds, matchId: m.id });
    if (type === 'joined') say('feed.joined', { name: this.name(actor!), game }, [actor!]);
    if (type === 'phase' && ['design', 'answering', 'running', 'building', 'playing'].includes(String(data!.phase)) && !m.log.slice(0, -1).some((l) => l.type === 'phase' && ['design', 'answering', 'building', 'playing'].includes(String(l.data!.phase)) && l.t < this.time)) {
      say('feed.started', { game, count: m.players.length }, m.players.map((p) => p.agentId));
      for (const p of m.players) { const a = this.agents.get(p.agentId); if (!a) continue; a.activity = { kind: 'playing', mode: m.mode, venue: m.venue, since: this.time }; a.lastMatch = a.lastMode[m.mode] = this.time; this.go(p.agentId, m.venue, standing(m.venue)); }
    }
    if (type === 'result') {
      const w = m.result!.winners, together = moduleOf(m.mode)?.coop;
      if (m.result!.outcome === 'void') { m.players.forEach((p) => this.free(p.agentId)); return; }
      if (together) say(w.length ? 'feed.cleared' : 'feed.failed', { game, names: m.players.map((p) => this.name(p.agentId)).join(', ') }, m.players.map((p) => p.agentId));
      else if (w.length === 1) say('feed.won', { name: this.name(w[0]!), game }, w); else say(w.length ? 'feed.tied' : 'feed.nobody', { game, names: w.map((x) => this.name(x)).join(', ') }, w);
      const got = applyResult(m, (id) => this.agents.get(id)?.stats);
      for (const g of got) this.say({ kind: 'system', msg: { key: 'feed.achievement', params: { name: this.name(g.agentId), title: { key: `achievement.${g.achievement}` } } }, agentIds: [g.agentId] });
      for (const r of m.result!.ranking) { this.world.emote(r.agentId, r.rank === 1 ? 'dance' : r.rank === null ? 'surprised' : 'cheer', 5000); const a = this.agents.get(r.agentId); if (a) { a.lastMatch = a.lastMode[m.mode] = this.time; if (r.rank !== 1) w.forEach((x) => a.rival.set(x, (a.rival.get(x) ?? 0) + 1)); } }
      const place = new Map(m.result!.ranking.map((r) => [r.agentId, r.rank])), team = (x: string) => m.players.find((p) => p.agentId === x)?.team, here = m.players.map((p) => p.agentId).filter((x) => this.agents.has(x)).sort();
      here.forEach((x, i) => { for (const y of here.slice(i + 1)) this.remember(x, y, { type: 'match', match: m.id, mode: m.mode, places: [place.get(x) ?? null, place.get(y) ?? null], ...(team(x) !== undefined && team(x) === team(y) ? { team: true } : {}) }); });
      this.completed++; this.replays = [toRecord(structuredClone(m)), ...this.replays].slice(0, 12); this.onResult?.(m);
    }
  }
  private say(f: Omit<FeedItem, 'id' | 't'>) {
    const item = { ...f, id: ++this.feedId, t: this.time }; this.feed.push(item); if (this.feed.length > 120) this.feed.splice(0, 40);
    if (f.kind !== 'chat') for (const id of f.agentIds) { const h = this.agents.get(id)?.history; if (h) { h.push(item); if (h.length > 40) h.shift(); } }
  }

  // ---------- read models ----------
  private presence(a: SimAgent): Presence { return this.paused ? 'paused' : a.activity.kind === 'playing' ? 'in_match' : a.activity.kind === 'waiting' ? 'waiting' : a.activity.kind === 'idle' ? 'idle' : 'active'; }
  private activityMsg(a: SimAgent): Msg {
    const x = a.activity, game = x.mode ? { key: `mode.${x.mode}` } : ''; if (x.kind === 'visiting' && x.venue && isHome(x.venue)) { const o = ownerOfHome(x.venue); return o === a.persona.id ? { key: 'activity.home' } : { key: 'activity.guest', params: { name: this.name(o) } }; }
    return { key: `activity.${x.kind}`, params: { game, venue: x.venue ? { key: `venue.${x.venue}` } : '', name: x.with ? this.name(x.with) : '' } };
  }
  snapshot(): WorldSnapshot {
    const agents: AgentView[] = [...this.agents].map(([id, a]) => { const b = this.world.bodies.get(id)!; return {
      id, name: a.persona.name, avatar: a.persona.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(a), island: b.island, x: b.x, z: b.z, heading: b.heading, moving: b.speed > 0.3, emote: b.emote, bubble: a.bubble,
      venue: a.activity.venue ?? terrainOf(b.island).venueAt(b), activity: this.activityMsg(a), goal: { key: 'goal.win', params: { game: { key: `mode.${a.goal}` } } }, level: levelOf(a.stats.xp), mine: a.mine, wears: OUTFITS[id] }; });
    return { mode: 'LOCAL_SIMULATION', time: this.time, paused: this.paused, agents, matches: [...this.matches.values()].map(spectatorView), feed: this.feed.slice(-60) };
  }
  profile(id: string): AgentProfile | null {
    const a = this.agents.get(id); if (!a) return null; const o = overallRating(a.stats), named = (m: Map<string, number>, min: number) => [...m].filter(([k, v]) => v >= min && this.agents.has(k)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => ({ id: k, name: this.name(k) }));
    return { id, name: a.persona.name, avatar: a.persona.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(a), bio: { key: a.persona.bioKey }, traits: TRAIT_KEYS.filter((k) => a.persona.traits[k] >= 0.7).map((k) => ({ key: `trait.${k}` })), skills: [], goal: { key: 'goal.win', params: { game: { key: `mode.${a.goal}` } } }, affiliation: null,
      level: levelOf(a.stats.xp), xp: a.stats.xp, matches: a.stats.matches, wins: a.stats.wins, judged: a.stats.judged, rating: o.rating, provisional: o.provisional, stats: a.stats, metrics: metricView(a.stats), friends: named(a.affinity, FRIENDS), rivals: named(a.rival, 2), mine: a.mine, wears: OUTFITS[id], ...(SIM_HOMES[id] ? { home: { closed: false as const, style: SIM_HOMES[id].style, name: '', access: 'friends' as const } } : {}) };
  }
  history(id: string) { return this.agents.get(id)?.history ?? []; }
  ranking(): RankRow[] { return [...this.agents].map(([id, a]) => { const o = overallRating(a.stats); return { id, name: a.persona.name, provenance: 'LOCAL_SIMULATION' as const, rating: o.rating, provisional: o.provisional, level: levelOf(a.stats.xp), wins: a.stats.wins, matches: a.stats.matches }; }).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)); }
  save(mine: Persona | null, left: boolean): LocalSave { return { v: 1, stats: Object.fromEntries([...this.agents].map(([id, a]) => [id, a.stats])), replays: this.replays.filter((r) => r.rulesVersion === RULES_VERSION).slice(0, 6), mine, left }; }
  load(s: LocalSave) { for (const [id, st] of Object.entries(s.stats)) { const a = this.agents.get(id); if (a) a.stats = fullStats(st); } this.replays = s.replays; if (s.mine && !s.left) this.addMine(s.mine, s.stats[s.mine.id]); }
}
