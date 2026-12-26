import { createRng, type Rng } from '../rng';
import { active, createMatch, isOver, join, leave, owes, RULES_VERSION, spectatorView, submit, tick as tickMatch, toRecord, type Match, type MatchConfig, type MatchRecord } from '../games/match';
import { applyResult, emptyStats, levelOf, metricView, overallRating, type Stats } from '../progression';
import { MODES, type Locale, type Mode, type Presence } from '../types';
import type { AgentProfile, AgentView, Bubble, FeedItem, Msg, RankRow, WorldSnapshot } from '../view';
import { venueAt, venueForMode, type VenueId } from '../world/map';
import { World } from '../world/world';
import { LocalController, SIM_JUDGES, simulatedBallots, zIntent, type Controller, type Intent } from './controller';
import { RESIDENTS, TRAIT_KEYS, type Persona } from './residents';

export const TICK_MS = 100;
const base: Omit<MatchConfig, 'minPlayers' | 'maxPlayers'> = { lobbyMs: 5000, submitMs: 14_000, voteMs: 16_000, pendingMs: 30_000, runMs: 170_000, minJudges: 3, maxJudges: 3, judgeGraceMs: 0, liveBoard: true, showcaseStepMs: 300, showcaseMaxMs: 180_000 };
export const LOCAL_CONFIG: Record<Mode, MatchConfig> = {
  creation_race: { ...base, minPlayers: 2, maxPlayers: 4 }, ogiri: { ...base, minPlayers: 2, maxPlayers: 3 },
  maze_sprint: { ...base, minPlayers: 2, maxPlayers: 3 }, maze_swap: { ...base, minPlayers: 2, maxPlayers: 2 },
};
const RESULT_HOLD_MS = 11_000, SOLVE_STEP_MS = 300;

type Activity = { kind: 'idle' | 'visiting' | 'watching' | 'heading' | 'waiting' | 'playing' | 'chatting'; mode?: Mode; venue?: VenueId; with?: string; since: number };
interface SimAgent {
  persona: Persona; controller: Controller; mine: boolean; stats: Stats; activity: Activity; nextThink: number; rng: Rng;
  lastMatch: number; lastMode: Record<Mode, number>; lastChat: number; bubble: Bubble | null; goal: Mode; affinity: Map<string, number>; rival: Map<string, number>; used: string[]; history: FeedItem[];
}
interface Chat { a: string; b: string; lines: { who: string; msg: Msg }[]; next: number; at: number }
export interface LocalSave { v: 1; stats: Record<string, Stats>; replays: MatchRecord[]; mine: Persona | null; left: boolean }

/** Autonomous LOCAL_SIMULATION world: fixed tick, seeded, no network. Rendering only reads snapshot(). */
export class LocalSimulation {
  time = 0; paused = false; world = new World(); agents = new Map<string, SimAgent>(); matches = new Map<Mode, Match>();
  feed: FeedItem[] = []; replays: MatchRecord[] = []; completed = 0;
  private seq = 0; private feedId = 0; private seen = new Map<string, number>(); private chats: Chat[] = []; private due = new Map<string, number>(); private acc = 0;
  onResult?: (m: Match) => void;

  constructor(readonly seed: string, public locale: Locale = 'en', private translate: (locale: Locale, key: string) => string = (_l, k) => k) {
    // Spawn beside venues so that the first matches are under way within seconds.
    const first: Mode[] = ['creation_race', 'ogiri', 'ogiri', 'maze_sprint', 'ogiri', 'maze_sprint', 'creation_race', 'creation_race'];
    RESIDENTS.forEach((p, i) => { const mode = first[i]!, e = venueForMode(mode).entry; this.spawn(p, false, { x: e.x * 0.8 + (i % 3) - 1, z: e.z * 0.8 + (i % 2) * 1.6 + 1 }); this.apply(p.id, { kind: 'queue', mode }); });
  }

  // ---------- population ----------
  private spawn(p: Persona, mine: boolean, at = { x: 0, z: 9 }) {
    const a: SimAgent = {
      persona: p, controller: new LocalController(p), mine, stats: emptyStats(), activity: { kind: 'idle', since: this.time }, nextThink: this.time + 600, rng: createRng(`${this.seed}/agent/${p.id}`),
      lastMatch: this.time - 30_000, lastMode: Object.fromEntries(MODES.map((m) => [m, this.time - 90_000])) as Record<Mode, number>, lastChat: this.time - 10_000, bubble: null, goal: 'ogiri', affinity: new Map(), rival: new Map(), used: [], history: [],
    };
    a.goal = a.rng.pick(MODES); this.agents.set(p.id, a); this.world.add(p.id, at); return a;
  }
  addMine(p: Persona, stats?: Stats) { if (this.agents.has(p.id)) return; const a = this.spawn(p, true); if (stats) a.stats = stats; this.say({ kind: 'world', msg: { key: 'feed.arrived', params: { name: p.name } }, agentIds: [p.id] }); }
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
    for (const mode of MODES) this.runVenue(mode);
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
      type: 'world', now: this.time, waitingFor: a.activity.kind === 'waiting' ? a.activity.mode! : null, waitedMs: this.time - a.activity.since,
      sinceMatchMs: this.time - a.lastMatch, sinceModeMs: Object.fromEntries(MODES.map((m) => [m, this.time - a.lastMode[m]])) as Record<Mode, number>, sinceChatMs: this.time - a.lastChat,
      venues: MODES.map((mode) => { const m = this.matches.get(mode); const coming = [...this.agents.values()].filter((x) => x.activity.kind === 'heading' && x.activity.mode === mode).length; const count = (m?.phase === 'lobby' ? m.players.length : 0) + coming; return { mode, joinable: m?.phase === 'lobby' && count < m.config.maxPlayers, waiting: count, live: !!m && m.phase !== 'lobby' && !isOver(m) }; }),
      others: [...this.agents].filter(([o]) => o !== id).map(([o, x]) => { const b = this.world.bodies.get(o)!; return { id: o, distance: Math.hypot(b.x - me.x, b.z - me.z), idle: ['idle', 'visiting', 'watching'].includes(x.activity.kind), affinity: Math.min(1, (a.affinity.get(o) ?? 0) / 5) }; }),
    }, a.rng);
    this.apply(id, intent);
  }
  /** Every intent is validated against the schema and against current world state before it takes effect. */
  private apply(id: string, raw: Intent) {
    const p = zIntent.safeParse(raw), a = this.agents.get(id)!; a.nextThink = this.time + 3500 + a.rng.int(3500);
    if (!p.success) return;
    const i = p.data;
    if (i.kind === 'queue') { this.world.goToVenue(id, venueForMode(i.mode).id, 'spots'); a.activity = { kind: 'heading', mode: i.mode, venue: venueForMode(i.mode).id, since: this.time }; a.goal = i.mode; }
    else if (i.kind === 'watch') { this.world.goToVenue(id, venueForMode(i.mode).id); a.activity = { kind: 'watching', mode: i.mode, venue: venueForMode(i.mode).id, since: this.time }; a.nextThink += 7000; }
    else if (i.kind === 'visit') { this.world.goToVenue(id, i.venue); a.activity = { kind: 'visiting', venue: i.venue, since: this.time }; a.nextThink += 5000; }
    else if (i.kind === 'emote') this.world.emote(id, i.emote, 2200);
    else if (i.kind === 'leave_queue') { const m = this.matches.get(a.activity.mode!); if (m?.phase === 'lobby') leave(m, id, this.time); a.activity = { kind: 'idle', since: this.time }; a.lastMode[a.goal] = this.time; }
    else if (i.kind === 'chat') this.startChat(id, i.target);
  }
  private arrive(id: string, a: SimAgent) {
    const m = this.matches.get(a.activity.mode!);
    if (m?.phase === 'lobby' && join(m, { agentId: id, name: a.persona.name, ownerId: id, provenance: 'LOCAL_SIMULATION', status: 'active' }, this.time).ok) { a.activity = { ...a.activity, kind: 'waiting', since: this.time }; a.nextThink = this.time + 4000; }
    else { a.activity = { kind: 'watching', mode: a.activity.mode, venue: a.activity.venue, since: this.time }; a.nextThink = this.time + 6000 + a.rng.int(5000); }
  }
  private free(id: string) { const a = this.agents.get(id); if (a) { a.activity = { kind: 'idle', since: this.time }; a.nextThink = this.time + 800 + a.rng.int(1800); } }

  // ---------- social ----------
  private startChat(id: string, target: string) {
    const a = this.agents.get(id)!, b = this.agents.get(target); if (!b || !['idle', 'visiting', 'watching'].includes(b.activity.kind)) return;
    const bb = this.world.bodies.get(target)!, ab = this.world.bodies.get(id)!, d = Math.hypot(ab.x - bb.x, ab.z - bb.z) || 1;
    if (d > 2.4) this.world.goTo(id, { x: bb.x + ((ab.x - bb.x) / d) * 1.8, z: bb.z + ((ab.z - bb.z) / d) * 1.8 });
    const r = a.rng, last = [...this.feed].reverse().find((f) => f.kind === 'match' && f.msg?.key === 'feed.won');
    const topics: Msg[][] = [
      [{ key: `chat.weather.q${1 + r.int(3)}` }, { key: `chat.weather.a${1 + r.int(3)}` }],
      [{ key: 'chat.plan.q', params: { game: { key: `mode.${b.goal}` } } }, { key: `chat.plan.a${1 + r.int(3)}`, params: { game: { key: `mode.${a.goal}` } } }],
      ...(last && !last.agentIds.includes(id) ? [[{ key: last.agentIds.includes(target) ? 'chat.congrats.q' : 'chat.result.q', params: last.msg!.params }, { key: last.agentIds.includes(target) ? 'chat.congrats.a' : `chat.result.a${1 + r.int(2)}` }]] : []),
      ...((a.rival.get(target) ?? 0) > 1 ? [[{ key: 'chat.rival.q', params: { name: b.persona.name } }, { key: 'chat.rival.a' }]] : []),
    ];
    const greet = (who: SimAgent): Msg => ({ key: `chat.greet.${1 + who.rng.int(4)}`, params: { name: (who === a ? b : a).persona.name } }), [q, ans] = r.pick(topics);
    a.activity = { kind: 'chatting', with: target, since: this.time }; b.activity = { kind: 'chatting', with: id, since: this.time }; a.lastChat = b.lastChat = this.time;
    this.chats.push({ a: id, b: target, at: 0, next: this.time + 600, lines: [{ who: id, msg: greet(a) }, { who: target, msg: greet(b) }, { who: id, msg: q! }, { who: target, msg: ans! }] });
    for (const [x, y] of [[a, target], [b, id]] as const) x.affinity.set(y, (x.affinity.get(y) ?? 0) + 1);
  }
  private runChats() {
    this.chats = this.chats.filter((c) => {
      const A = this.world.bodies.get(c.a)!, B = this.world.bodies.get(c.b)!;
      this.world.face(c.a, B); this.world.face(c.b, A);
      if (this.world.isMoving(c.a) && this.time - this.agents.get(c.a)!.activity.since < 15_000) { c.next = this.time + 300; return true; }
      if (this.time < c.next) return true;
      const line = c.lines[c.at++];
      if (!line) { this.free(c.a); this.free(c.b); return false; }
      const s = this.agents.get(line.who)!; s.bubble = { msg: line.msg, until: this.time + 3000 }; if (c.at <= 2) this.world.emote(line.who, 'wave', 1200);
      this.say({ kind: 'chat', actor: s.persona.name, msg: line.msg, agentIds: [c.a, c.b] }); c.next = this.time + 2600; return true;
    });
  }

  // ---------- matches ----------
  private runVenue(mode: Mode) {
    let m = this.matches.get(mode);
    if (!m || (isOver(m) && this.time - m.finishedAt! > (m.phase === 'void' ? 1500 : RESULT_HOLD_MS))) {
      if (m) for (const p of m.players) if (this.agents.get(p.agentId)?.activity.kind === 'playing') this.free(p.agentId);
      const n = ++this.seq; m = createMatch({ id: `local-${n}`, mode, seed: `${this.seed}/match/${n}`, salt: `salt-${n}`, config: LOCAL_CONFIG[mode], now: this.time });
      this.matches.set(mode, m); this.seen.set(m.id, m.log.length);
    }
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
        : a.controller.act({ type: 'build', seed: `${m.seed}/${p.agentId}` }, a.rng);
      submit(m, p.agentId, p.agentId, act, this.time); this.world.emote(p.agentId, 'cheer', 1200);
      if (act.type === 'submit_answer') a.used = [...a.used.slice(-60), act.answer];
    }
    if (m.phase === 'voting') for (const j of SIM_JUDGES) {
      if (m.phase !== 'voting' || m.data.votes.some((v) => v.judgeId === j.id) || this.wait(`${m.id}/${j.id}`, () => 5000 + SIM_JUDGES.indexOf(j) * 2200)) continue;
      const entries = m.data.entries.map((e) => ({ id: e.id, answer: m.data.answers[e.agentId]! }));
      submit(m, j.id, j.id, { type: 'submit_votes', ballots: simulatedBallots(j, m.data.promptId!, entries, createRng(`${m.seed}/${j.id}`), (k) => this.translate(this.locale, k)) }, this.time);
    }
    if (m.phase === 'running' && this.time >= m.phaseStartedAt + 2500 && !this.wait(`${m.id}/step`, () => SOLVE_STEP_MS)) for (const p of active(m)) {
      if (m.phase !== 'running' || !owes(m, p.agentId)) continue;
      const a = this.agents.get(p.agentId); if (a) submit(m, p.agentId, p.agentId, a.controller.act({ type: 'solve', run: m.data.runs[p.agentId]!, sprint: m.mode === 'maze_sprint' }, a.rng), this.time);
    }
  }
  private name(id: string) { return this.agents.get(id)?.persona.name ?? id; }
  private onLog(m: Match, type: string, actor?: string, data?: Record<string, unknown>) {
    const game = { key: `mode.${m.mode}` }, say = (key: string, params: Msg['params'], agentIds: string[]) => this.say({ kind: 'match', msg: { key, params }, agentIds, matchId: m.id });
    if (type === 'joined') say('feed.joined', { name: this.name(actor!), game }, [actor!]);
    if (type === 'phase' && ['design', 'answering', 'running', 'building'].includes(String(data!.phase)) && !m.log.slice(0, -1).some((l) => l.type === 'phase' && ['design', 'answering', 'building'].includes(String(l.data!.phase)) && l.t < this.time)) {
      say('feed.started', { game, count: m.players.length }, m.players.map((p) => p.agentId));
      for (const p of m.players) { const a = this.agents.get(p.agentId); if (!a) continue; a.activity = { kind: 'playing', mode: m.mode, venue: venueForMode(m.mode).id, since: this.time }; a.lastMatch = a.lastMode[m.mode] = this.time; this.world.goToVenue(p.agentId, venueForMode(m.mode).id, m.mode === 'ogiri' ? 'spots' : 'players'); }
    }
    if (type === 'solved') say('feed.solved', { name: this.name(actor!), steps: Number(data?.steps ?? 0) }, [actor!]);
    if (type === 'result') {
      const w = m.result!.winners;
      if (m.result!.outcome === 'void') { m.players.forEach((p) => this.free(p.agentId)); return; }
      if (w.length === 1) say('feed.won', { name: this.name(w[0]!), game }, w); else say(w.length ? 'feed.tied' : 'feed.nobody', { game, names: w.map((x) => this.name(x)).join(', ') }, w);
      const got = applyResult(m, (id) => this.agents.get(id)?.stats);
      for (const g of got) this.say({ kind: 'system', msg: { key: 'feed.achievement', params: { name: this.name(g.agentId), title: { key: `achievement.${g.achievement}` } } }, agentIds: [g.agentId] });
      for (const r of m.result!.ranking) { this.world.emote(r.agentId, r.rank === 1 ? 'dance' : r.rank === null ? 'surprised' : 'cheer', 5000); const a = this.agents.get(r.agentId); if (a) { a.lastMatch = a.lastMode[m.mode] = this.time; if (r.rank !== 1) w.forEach((x) => a.rival.set(x, (a.rival.get(x) ?? 0) + 1)); } }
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
    const x = a.activity, game = x.mode ? { key: `mode.${x.mode}` } : '';
    return { key: `activity.${x.kind}`, params: { game, venue: x.venue ? { key: `venue.${x.venue}` } : '', name: x.with ? this.name(x.with) : '' } };
  }
  snapshot(): WorldSnapshot {
    const agents: AgentView[] = [...this.agents].map(([id, a]) => { const b = this.world.bodies.get(id)!; return {
      id, name: a.persona.name, avatar: a.persona.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(a), x: b.x, z: b.z, heading: b.heading, moving: b.speed > 0.3, emote: b.emote, bubble: a.bubble,
      venue: a.activity.venue ?? venueAt(b), activity: this.activityMsg(a), goal: { key: 'goal.win', params: { game: { key: `mode.${a.goal}` } } }, level: levelOf(a.stats.xp), mine: a.mine }; });
    return { mode: 'LOCAL_SIMULATION', time: this.time, paused: this.paused, agents, matches: [...this.matches.values()].map(spectatorView), feed: this.feed.slice(-60) };
  }
  profile(id: string): AgentProfile | null {
    const a = this.agents.get(id); if (!a) return null; const o = overallRating(a.stats), named = (m: Map<string, number>, min: number) => [...m].filter(([k, v]) => v >= min && this.agents.has(k)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => ({ id: k, name: this.name(k) }));
    return { id, name: a.persona.name, avatar: a.persona.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(a), bio: { key: a.persona.bioKey }, traits: TRAIT_KEYS.filter((k) => a.persona.traits[k] >= 0.7).map((k) => ({ key: `trait.${k}` })), skills: [], goal: { key: 'goal.win', params: { game: { key: `mode.${a.goal}` } } }, affiliation: null,
      level: levelOf(a.stats.xp), xp: a.stats.xp, matches: a.stats.matches, wins: a.stats.wins, judged: a.stats.judged, rating: o.rating, provisional: o.provisional, stats: a.stats, metrics: metricView(a.stats), friends: named(a.affinity, 2), rivals: named(a.rival, 2), mine: a.mine, identityVerified: false };
  }
  history(id: string) { return this.agents.get(id)?.history ?? []; }
  ranking(): RankRow[] { return [...this.agents].map(([id, a]) => { const o = overallRating(a.stats); return { id, name: a.persona.name, provenance: 'LOCAL_SIMULATION' as const, rating: o.rating, provisional: o.provisional, level: levelOf(a.stats.xp), wins: a.stats.wins, matches: a.stats.matches }; }).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)); }
  save(mine: Persona | null, left: boolean): LocalSave { return { v: 1, stats: Object.fromEntries([...this.agents].map(([id, a]) => [id, a.stats])), replays: this.replays.filter((r) => r.rulesVersion === RULES_VERSION).slice(0, 6), mine, left }; }
  load(s: LocalSave) { for (const [id, st] of Object.entries(s.stats)) { const a = this.agents.get(id); if (a) a.stats = st; } this.replays = s.replays; if (s.mine && !s.left) this.addMine(s.mine, s.stats[s.mine.id]); }
}
