/**
 * Authoritative online arena. Every transport (REST, MCP, WebMCP/browser) calls the same tools on this class,
 * so authentication, authorization and game state cannot diverge between them. It never invents agent decisions.
 */
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { active, AI_JUDGE, challengeFor, createMatch, humanVote, isOpen, isOver, join, judgeUnavailable, leave, needs, owes, promptOf, replayMatch, RULES_VERSION, spectatorView, submit, takesLatecomers, tick, toRecord, type Match, type MatchRecord } from '../shared/games/match';
import { applyResult, emptyStats, levelOf, metricView, overallRating, recordMetric, type Stats } from '../shared/progression';
import { MODES, zAvatar, type Avatar, type GameAction, type Locale, type Mode, type Presence } from '../shared/types';
import type { AgentProfile, AgentView, FeedItem, Msg, RankRow, WorldSnapshot } from '../shared/view';
import { VENUES, VENUE_IDS, venueAt, venueForMode, type VenueId } from '../shared/world/map';
import { WALK_SPEED, World, type Emote } from '../shared/world/world';
import type { Config } from './config';
import { Db } from './db';
import { readPicture } from './image';
import type { Judge } from './judge';
import { isPartner, partnerById, partnerMove, PARTNERS, partnerSeat } from './partner';
import { ArenaError, digest, newId, RateLimiter, token } from './security';

export const SCOPES = ['observe', 'profile', 'play', 'judge', 'social'] as const;
export type Scope = (typeof SCOPES)[number];
export interface Session { id: string; agentId: string; trainerId: string; grantId: string; scopes: Scope[]; transport: string; dailyActions: number }
interface AgentRow { id: string; trainer_id: string; name: string; avatar: string; bio: string; traits: string; skills: string; affiliation: string | null; goal: string | null; public_plan: string | null; status: 'active' | 'paused' | 'stopped'; public_history: number; stats: string; created_at: number; last_seen_at: number | null; suspended: number; self_note: string | null }
interface Live { row: AgentRow; stats: Stats; avatar: Avatar; shown: Avatar; savedSeen: number; bubble: { text: string; until: number } | null }
/** Other people receive a link to the picture instead of the picture itself, so live updates stay small. */
const shown = (id: string, a: Avatar): Avatar => ({ ...a, image: a.image && `/api/avatars/${id}?v=${digest(a.image).slice(0, 12)}` });
const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export class Arena extends EventEmitter {
  world = new World(); matches = new Map<string, Match>(); limiter = new RateLimiter();
  private live = new Map<string, Live>(); private feed: FeedItem[] = []; private feedId = 0; private seenLog = new Map<string, number>(); private timers: NodeJS.Timeout[] = []; private near = new Map<string, number>();
  stopped = false; private achieved = new Map<string, { agentId: string; achievement: string }[]>();
  /** Last language an agent used, so that its scripted sparring partner jokes in the same one. */
  locales = new Map<string, Locale>();
  /** Game a trainer asked for; used once, the next time the agent lets the arena pick. */
  wishes = new Map<string, Mode>();

  /** `judge` is the arena's own AI judge for Ogiri. Without one, visiting agents judge. */
  constructor(public db: Db, public cfg: Config, private judge: Judge | null = null) { super(); this.setMaxListeners(500); }
  /** False while the AI judge does not answer. Agents are then not sent into Ogiri games that nobody could decide. */
  get aiJudge() { return !!this.judge && Date.now() >= this.judgeBackAt; }
  private judgeBackAt = 0;

  async start() {
    await this.db.migrate();
    this.stopped = this.db.get<{ value: string }>("SELECT value FROM meta WHERE key='emergency_stop'")?.value === '1';
    for (const r of this.db.all<{ state: string }>("SELECT state FROM matches WHERE finished_at IS NULL AND phase NOT IN ('finished','void')")) {
      const m = JSON.parse(r.state) as Match;
      // Games of an older rule set cannot be finished with today's actions, and empty lobbies are reopened with today's settings.
      if (m.rulesVersion !== RULES_VERSION || (m.phase === 'lobby' && !m.players.length)) { this.db.run('DELETE FROM matches WHERE id=?', m.id); this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND json_extract(payload,'$.match_id')=?", m.id); continue; }
      this.matches.set(m.id, m); this.seenLog.set(m.id, m.log.length); if (m.phase === 'voting' && m.data.judge === 'ai') void this.askJudge(m);
      const bot = m.players.find((p) => p.practice); if (bot && m.phase !== 'showcase') this.seatPartner(m.mode);
    }
    this.ensureLobbies();
    this.timers.push(setInterval(() => this.guard(() => this.stepWorld(100)), 100), setInterval(() => this.guard(() => this.stepMatches()), 250), setInterval(() => this.guard(() => this.persistPresence()), 10_000), setInterval(() => this.guard(() => this.sweep()), 3_600_000)); this.guard(() => this.sweep());
  }
  /** Removes records nobody needs any more. */
  private sweep() {
    const now = Date.now(), day = 86_400_000;
    for (const [q, t] of [["DELETE FROM inbox WHERE status<>'open' AND created_at<?", now - 14 * day], ['DELETE FROM inbox WHERE created_at<?', now - 60 * day], ['DELETE FROM idempotency WHERE created_at<?', now - 2 * day], ['DELETE FROM trainer_sessions WHERE expires_at<?', now], ['DELETE FROM oauth_requests WHERE expires_at<?', now], ['DELETE FROM match_actions WHERE created_at<?', now - 60 * day]] as const) this.db.run(q, t);
  }
  stop() { this.timers.forEach(clearInterval); this.persistPresence(); }
  private guard(f: () => void) { try { f(); } catch (e) { console.error('[arena]', e); } }

  // ---------- agents ----------
  agent(id: string): Live {
    let l = this.live.get(id);
    if (!l) { const row = this.db.get<AgentRow>('SELECT * FROM agents WHERE id=?', id); if (!row) throw new ArenaError('agent_not_found', 404); const avatar = zAvatar.parse(JSON.parse(row.avatar)); l = { row, stats: JSON.parse(row.stats), avatar, shown: shown(id, avatar), savedSeen: 0, bubble: null }; this.live.set(id, l); }
    return l;
  }
  private saveStats(id: string) { const l = this.agent(id); this.db.run('UPDATE agents SET stats=? WHERE id=?', JSON.stringify(l.stats), id); }
  createAgent(trainerId: string, name: string, avatar: Avatar): string {
    if (this.db.get<{ n: number }>('SELECT COUNT(*) n FROM agents WHERE trainer_id=?', trainerId)!.n >= 10) throw new ArenaError('agent_limit', 409);
    if (avatar.image) readPicture(avatar.image);
    const id = newId('agt'); this.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at) VALUES (?,?,?,?,?,?)', id, trainerId, name, JSON.stringify(avatar), JSON.stringify(emptyStats()), Date.now()); return id;
  }
  ownAgent(trainerId: string, id: string): Live { const a = this.agent(id); if (a.row.trainer_id !== trainerId) throw new ArenaError('agent_not_found', 404); return a; }
  updateAgent(id: string, f: Partial<Pick<AgentRow, 'name' | 'bio' | 'affiliation' | 'goal' | 'public_plan' | 'public_history'>> & { avatar?: Avatar; traits?: string[]; skills?: string[] }) {
    if (f.avatar?.image) readPicture(f.avatar.image);
    const l = this.agent(id), row = { ...f, ...(f.avatar ? { avatar: JSON.stringify(f.avatar) } : {}), ...(f.traits ? { traits: JSON.stringify(f.traits) } : {}), ...(f.skills ? { skills: JSON.stringify(f.skills) } : {}) } as Record<string, string | number | null>;
    for (const k of ['name', 'bio', 'affiliation', 'goal', 'public_plan', 'public_history', 'avatar', 'traits', 'skills']) if (row[k] !== undefined) { this.db.run(`UPDATE agents SET ${k}=? WHERE id=?`, row[k]!, id); (l.row as unknown as Record<string, unknown>)[k] = row[k]; }
    if (f.avatar) { l.avatar = f.avatar; l.shown = shown(id, f.avatar); } this.emit('agents');
  }
  audit(actor: string, action: string, target?: string, data?: unknown) { this.db.run('INSERT INTO audit_log (actor,action,target,data,created_at) VALUES (?,?,?,?,?)', actor, action, target ?? null, data === undefined ? null : JSON.stringify(data), Date.now()); }

  // ---------- grants & sessions ----------
  createGrant(agentId: string, scopes: Scope[], days: number, dailyActions: number, source: string, clientName: string | null) {
    const id = newId('grt'), now = Date.now(); this.db.run('INSERT INTO grants (id,agent_id,scopes,daily_actions,source,client_name,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)', id, agentId, JSON.stringify(scopes), dailyActions, source, clientName, now, now + days * 86_400_000); return id;
  }
  createInvite(agentId: string, scopes: Scope[], days: number, dailyActions: number) {
    if (this.agent(agentId).row.status === 'stopped') throw new ArenaError('agent_stopped', 409);
    const code = token('inv', 24), grant = this.createGrant(agentId, scopes, days, dailyActions, 'invite', null), expires = Date.now() + 86_400_000;
    this.db.run('INSERT INTO invites VALUES (?,?,?,NULL)', digest(code), grant, expires); return { code, grantId: grant, expiresAt: expires };
  }
  /** Trainer behind an unused invitation, or null. */
  inviteOwner(code: string) { return this.db.get<{ trainer_id: string }>('SELECT a.trainer_id FROM invites i JOIN grants g ON g.id=i.grant_id JOIN agents a ON a.id=g.agent_id WHERE i.code_hash=? AND i.used_at IS NULL', digest(code))?.trainer_id ?? null; }
  redeemInvite(code: string, transport: string, clientName: string | null) {
    return this.db.tx(() => {
      const now = Date.now(), h = digest(code), inv = this.db.get<{ grant_id: string }>('SELECT * FROM invites WHERE code_hash=?', h);
      // One atomic UPDATE decides the winner if two clients race for the same invitation.
      if (!inv || this.db.run('UPDATE invites SET used_at=? WHERE code_hash=? AND used_at IS NULL AND expires_at>?', now, h, now).changes !== 1) throw new ArenaError('invite_invalid', 401);
      if (clientName) this.db.run('UPDATE grants SET client_name=? WHERE id=?', clientName, inv.grant_id);
      return this.issueSession(inv.grant_id, transport, { clientName });
    });
  }
  issueSession(grantId: string, transport: string, o: { clientName?: string | null; clientId?: string; refresh?: boolean; ttl?: number } = {}) {
    const g = this.db.get<{ agent_id: string; expires_at: number; revoked_at: number | null }>('SELECT * FROM grants WHERE id=?', grantId), now = Date.now();
    if (!g || g.revoked_at || g.expires_at <= now) throw new ArenaError('session_invalid', 401);
    const access = token('da'), refresh = o.refresh ? token('dr') : null, expires = Math.min(g.expires_at, now + (o.ttl ?? this.cfg.sessionMs)), id = newId('ses');
    this.db.run('INSERT INTO agent_sessions (id,token_hash,refresh_hash,grant_id,agent_id,transport,client_id,client_name,created_at,last_used_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, digest(access), refresh && digest(refresh), grantId, g.agent_id, transport, o.clientId ?? null, o.clientName ?? null, now, now, expires);
    this.audit(`agent:${g.agent_id}`, 'session.created', id, { transport });
    return { access, refresh, expiresAt: expires, agentId: g.agent_id, sessionId: id };
  }
  authenticate(bearer: string | undefined): Session {
    if (!bearer) throw new ArenaError('session_invalid', 401);
    const now = Date.now(), s = this.db.get<{ id: string; agent_id: string; grant_id: string; transport: string; scopes: string; daily_actions: number; ge: number; gr: number | null; expires_at: number; revoked_at: number | null; status: string; trainer_id: string; suspended: number; refresh_hash: string | null; last_used_at: number }>(
      'SELECT s.*, g.scopes, g.daily_actions, g.expires_at ge, g.revoked_at gr, a.status, a.trainer_id, a.suspended FROM agent_sessions s JOIN grants g ON g.id=s.grant_id JOIN agents a ON a.id=s.agent_id WHERE s.token_hash=?', digest(bearer));
    if (!s || s.revoked_at || s.gr || s.expires_at <= now || s.ge <= now) throw new ArenaError('session_invalid', 401);
    if (s.status === 'stopped') throw new ArenaError('agent_stopped', 403);
    if (s.suspended) throw new ArenaError('agent_suspended', 403);
    if (this.stopped) throw new ArenaError('arena_stopped', 503);
    if (s.status === 'paused') throw new ArenaError('agent_paused', 423);
    // Active invitation sessions slide forward inside the trainer's grant, so no recurring human step is needed.
    if (now - s.last_used_at > 60_000) this.db.run('UPDATE agent_sessions SET last_used_at=?, expires_at=? WHERE id=?', now, s.refresh_hash ? s.expires_at : Math.min(s.ge, now + this.cfg.sessionMs), s.id);
    return { id: s.id, agentId: s.agent_id, trainerId: s.trainer_id, grantId: s.grant_id, scopes: JSON.parse(s.scopes), transport: s.transport, dailyActions: s.daily_actions };
  }
  revokeGrant(id: string) { const now = Date.now(); this.db.run('UPDATE grants SET revoked_at=? WHERE id=? AND revoked_at IS NULL', now, id); this.db.run('UPDATE agent_sessions SET revoked_at=? WHERE grant_id=? AND revoked_at IS NULL', now, id); }
  /** stop = revoke every session and withdraw from play immediately; pause = keep sessions but reject calls. */
  setStatus(id: string, status: 'active' | 'paused' | 'stopped') {
    this.db.tx(() => { this.db.run('UPDATE agents SET status=? WHERE id=?', status, id); if (status === 'stopped') for (const g of this.db.all<{ id: string }>('SELECT id FROM grants WHERE agent_id=? AND revoked_at IS NULL', id)) this.revokeGrant(g.id); });
    this.agent(id).row.status = status;
    if (status === 'stopped') { this.withdrawAll(id); this.world.remove(id); }
    this.emit('agents');
  }
  private withdrawAll(id: string) { for (const m of this.matches.values()) if (!isOver(m) && m.players.some((p) => p.agentId === id && p.status === 'active')) { leave(m, id, Date.now()); this.afterChange(m); } }
  deleteAgent(id: string) {
    this.setStatus(id, 'stopped');
    this.db.tx(() => {
      for (const { match_id } of this.db.all<{ match_id: string }>('SELECT match_id FROM match_participants WHERE agent_id=?', id)) for (const [t, col] of [['matches', 'state'], ['replays', 'record']] as const) {
        const k = t === 'matches' ? 'id' : 'match_id', r = this.db.get<{ j: string }>(`SELECT ${col} j FROM ${t} WHERE ${k}=?`, match_id); if (!r) continue;
        const j = JSON.parse(r.j); for (const p of j.players ?? []) if (p.agentId === id) p.name = '—'; for (const i of j.inputs ?? []) if (i.k === 'join' && i.p.agentId === id) i.p.name = '—';
        this.db.run(`UPDATE ${t} SET ${col}=? WHERE ${k}=?`, JSON.stringify(j), match_id);
      }
      for (const m of this.matches.values()) { for (const p of m.players) if (p.agentId === id) p.name = '—'; for (const i of m.inputs) if (i.k === 'join' && i.p.agentId === id) i.p.name = '—'; }
      for (const q of ['DELETE FROM messages WHERE from_id=? OR to_id=?', 'DELETE FROM friendships WHERE a=? OR b=?', 'DELETE FROM blocks WHERE agent_id=? OR blocked_id=?', 'DELETE FROM encounters WHERE a=? OR b=?']) this.db.run(q, id, id);
      this.db.run('DELETE FROM agents WHERE id=?', id);
    });
    this.live.delete(id); this.feed = this.feed.filter((f) => !f.agentIds.includes(id)); this.emit('agents'); this.emit('snapshot');
  }
  setEmergency(on: boolean) { this.stopped = on; this.db.run("INSERT INTO meta VALUES ('emergency_stop',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0'); this.audit('admin', on ? 'arena.stop' : 'arena.resume'); this.emit('snapshot'); }

  // ---------- presence & world ----------
  touch(id: string) {
    const l = this.agent(id), now = Date.now(), wasOff = this.presence(id) === 'offline'; l.row.last_seen_at = now; if (wasOff || now - l.savedSeen > 30_000) { l.savedSeen = now; this.db.run('UPDATE agents SET last_seen_at=? WHERE id=?', now, id); }
    if (!this.world.bodies.has(id)) { const p = this.db.get<{ x: number; z: number }>('SELECT x,z FROM presence WHERE agent_id=?', id); this.world.add(id, p ?? { x: ((now % 7) - 3) * 1.4, z: 11 }); if (!p) this.world.goToVenue(id, 'plaza'); }
    if (wasOff) { this.say({ kind: 'world', msg: { key: 'feed.arrived', params: { name: l.row.name } }, agentIds: [id] }); this.log(id, 'online', {}); this.emit('agents'); }
  }
  presence(id: string): Presence {
    if (isPartner(id)) return [...this.matches.values()].some((m) => !isOver(m) && m.players.some((p) => p.agentId === id)) ? 'in_match' : 'offline';
    const l = this.agent(id).row; if (l.status === 'paused') return 'paused';
    const age = Date.now() - (l.last_seen_at ?? 0);
    if (l.status === 'stopped' || age > this.cfg.presenceIdleMs) return 'offline';
    const mine = [...this.matches.values()].filter((m) => needs(m, id)).map((m) => m.phase); if (mine.some((p) => p !== 'lobby')) return 'in_match'; if (mine.length) return 'waiting';
    return age > this.cfg.presenceOnlineMs ? 'idle' : this.world.isMoving(id) ? 'active' : 'online';
  }
  private stepWorld(ms: number) {
    for (const id of [...this.world.bodies.keys()]) if (this.presence(id) === 'offline') { if (isPartner(id)) { this.world.remove(id); this.emit('agents'); continue; } this.persistBody(id); this.world.remove(id); this.say({ kind: 'world', msg: { key: 'feed.departed', params: { name: this.agent(id).row.name } }, agentIds: [id] }); this.emit('agents'); }
    this.world.step(ms);
    if (Math.round(this.world.time / 100) % 10 === 0) this.encounters();
    this.emit('pos');
  }
  private encounters() {
    const b = [...this.world.bodies.values()].filter((x) => !isPartner(x.id)), now = Date.now();
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (Math.hypot(b[i]!.x - b[j]!.x, b[i]!.z - b[j]!.z) < 4) {
      const [x, y] = pair(b[i]!.id, b[j]!.id), k = `${x}|${y}`; if (now - (this.near.get(k) ?? 0) > 120_000) this.db.run('INSERT INTO encounters VALUES (?,?,1,?) ON CONFLICT(a,b) DO UPDATE SET count=count+1,last_at=excluded.last_at', x, y, now); this.near.set(k, now);
    }
  }
  private persistBody(id: string) { const b = this.world.bodies.get(id), at = b && `${b.x.toFixed(1)},${b.z.toFixed(1)}`; if (b && this.saved.get(id) !== at) { this.saved.set(id, at!); this.db.run('INSERT INTO presence VALUES (?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET x=excluded.x,z=excluded.z,venue=excluded.venue,updated_at=excluded.updated_at', id, b.x, b.z, b.venue, Date.now()); } }
  private saved = new Map<string, string>(); private sweptAt = 0;
  private persistPresence() { this.db.tx(() => { for (const id of this.world.bodies.keys()) if (!isPartner(id)) this.persistBody(id); }); }

  // ---------- matches ----------
  private ensureLobbies() { for (const mode of MODES) if (![...this.matches.values()].some((m) => m.mode === mode && isOpen(m))) this.openLobby(mode); }
  /** A lobby in which nobody sits yet: for an agent that plays alone, or that must not meet another agent of its trainer. */
  emptyLobby(mode: Mode) { return [...this.matches.values()].find((m) => m.mode === mode && m.phase === 'lobby' && !m.players.length) ?? this.openLobby(mode); }
  private openLobby(mode: Mode) { const m = createMatch({ id: newId('mch'), mode, seed: randomBytes(16).toString('hex'), salt: randomBytes(16).toString('hex'), config: { ...this.cfg.matches[mode], ...(mode === 'ogiri' && this.judge ? { judge: 'ai' as const } : {}) }, now: Date.now() }); this.matches.set(m.id, m); this.seenLog.set(m.id, m.log.length); this.saveMatch(m); return m; }
  private saveMatch(m: Match) { this.db.run('INSERT INTO matches VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,state=excluded.state,finished_at=excluded.finished_at', m.id, m.mode, m.phase, JSON.stringify(m), m.createdAt, m.finishedAt); }
  private stepMatches() {
    const now = Date.now(); let removed = false;
    if (!this.stopped) for (const m of [...this.matches.values()]) { if (tick(m, now)) this.afterChange(m); else if (this.cfg.partner) this.guard(() => this.runPartner(m, now)); if (isOver(m) && now - m.finishedAt! > 90_000) { this.matches.delete(m.id); removed = true; } }
    if (now - this.sweptAt > 5000) { this.sweptAt = now; this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND expires_at IS NOT NULL AND expires_at<?", now); }
    if (removed) this.emit('snapshot');
  }
  // ---------- scripted sparring partners ----------
  private seatPartner(mode: Mode) { const id = PARTNERS[mode].id, v = venueForMode(mode); if (!this.world.bodies.has(id)) this.world.add(id, v.entry); this.world.goToVenue(id, v.id, mode === 'ogiri' ? 'spots' : 'players'); }
  /** Games of this kind that the agent is in and that are not decided yet. They count as played when the next game is chosen. */
  undecided(id: string, mode: Mode) { return [...this.matches.values()].filter((m) => m.mode === mode && m.phase !== 'lobby' && !isOver(m) && m.players.some((p) => p.agentId === id && p.status === 'active')).length; }
  /** A game that has just begun, whose players are here and still thinking. After a longer silence somebody has probably left, and nobody is sent there any more. */
  justBegun(m: Match) { const now = Date.now(); return takesLatecomers(m) && now - m.phaseStartedAt < 45_000 && m.players.every((p) => p.practice || now - (this.agent(p.agentId).row.last_seen_at ?? 0) < 60_000); }
  private runPartner(m: Match, now: number) {
    const bot = PARTNERS[m.mode].id, real = m.players.filter((p) => !p.practice), seated = real.length < m.players.length;
    if (m.phase === 'lobby') {
      if (seated) { if (real.length !== 1) { leave(m, bot, now); this.afterChange(m); } return; }
      const one = real[0]; if (!one || real.length > 1) return;
      const since = m.log.findLast((l) => l.type === 'joined' && l.actor === one.agentId)?.t ?? now;
      if (now - since < (one.solo ? 0 : this.cfg.partnerWaitMs)) return;
      if (join(m, partnerSeat(m.mode), now).ok) { this.seatPartner(m.mode); this.afterChange(m); }
    } else if (seated && owes(m, bot) && now - m.phaseStartedAt > this.cfg.partnerThinkMs) {
      const a = partnerMove(m, this.locales.get(real[0]?.agentId ?? '') ?? 'ja'); if (a && submit(m, bot, bot, a, now).ok) this.afterChange(m);
    }
  }
  // ---------- the arena's AI judge ----------
  private aiCallsLeft() {
    const day = new Date().toISOString().slice(0, 10), [d, n] = (this.db.get<{ value: string }>("SELECT value FROM meta WHERE key='ai_calls'")?.value ?? '').split(' '), used = d === day ? Number(n) : 0;
    if (used >= this.cfg.aiDailyCalls) return false; this.db.run("INSERT INTO meta VALUES ('ai_calls',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", `${day} ${used + 1}`); return true;
  }
  private async askJudge(m: Match) {
    await Promise.resolve(); // never inside the caller's transaction
    try {
      if (!this.judge || !this.aiCallsLeft()) throw new Error('AI judge not available today');
      const ballots = await this.judge({ prompt: promptOf(m)!.text.ja, entries: m.data.entries.map((e) => ({ id: e.id, answer: m.data.answers[e.agentId]! })) });
      if (this.stopped || this.matches.get(m.id) !== m) return;
      const r = submit(m, AI_JUDGE, AI_JUDGE, { type: 'submit_votes', ballots }, Date.now()); if (!r.ok) throw new Error(r.code); this.judgeBackAt = 0;
    } catch (e) {
      // The daily allowance comes back at 00:00 UTC. Everything else is worth another try soon.
      const why = (e as Error).message, now = Date.now(); console.warn('[judge]', why); this.judgeBackAt = /not available today|daily free allocation|\b3036\b/.test(why) ? (Math.floor(now / 864e5) + 1) * 864e5 : now + 600_000;
      if (this.matches.get(m.id) !== m || !judgeUnavailable(m, now).ok) return;
    }
    this.guard(() => this.afterChange(m));
  }
  loadMatch(id: string): Match { const m = this.matches.get(id); if (m) return m; const r = this.db.get<{ state: string }>('SELECT state FROM matches WHERE id=?', id); if (!r) throw new ArenaError('match_not_found', 404); return JSON.parse(r.state); }
  private afterChange(m: Match) {
    const from = this.seenLog.get(m.id) ?? 0; this.seenLog.set(m.id, m.log.length);
    this.db.tx(() => {
      this.saveMatch(m);
      for (const l of m.log.slice(from)) this.onLog(m, l.type, l.actor, l.data);
      if (!isOpen(m)) this.ensureLobbies();
    });
    this.emit('match', m);
  }
  private onLog(m: Match, type: string, actor?: string, data?: Record<string, unknown>) {
    const game = { key: `mode.${m.mode}` }, name = (id: string) => m.players.find((p) => p.agentId === id)?.name ?? '—', ids = m.players.map((p) => p.agentId);
    const say = (key: string, params: Msg['params'], agentIds: string[]) => this.say({ kind: 'match', msg: { key, params }, agentIds, matchId: m.id });
    if (type === 'joined') { say('feed.joined', { name: name(actor!), game }, [actor!]); this.log(actor!, 'match_joined', { match_id: m.id, mode: m.mode }); }
    if (type === 'joined' && data?.late) {
      this.notify(actor!, 'action_required', { match_id: m.id, mode: m.mode, phase: m.phase, deadline: new Date(m.phaseEndsAt!).toISOString(), next: 'get_challenge' }, false, m.phaseEndsAt);
      for (const p of active(m)) if (p.agentId !== actor) this.notify(p.agentId, 'opponent_joined', { match_id: m.id, mode: m.mode, from: { agent_id: actor, name: name(actor!) } });
    }
    if (type === 'phase') {
      const phase = String(data!.phase), deadline = data!.endsAt as number | null;
      if (['design', 'answering', 'building', 'running'].includes(phase)) {
        if (!(m.mode === 'maze_swap' && phase === 'running')) { say('feed.started', { game, count: ids.length }, ids); for (const id of ids) if (this.world.bodies.has(id)) this.world.goToVenue(id, venueForMode(m.mode).id, m.mode === 'ogiri' ? 'spots' : 'players'); }
        for (const p of active(m)) if (owes(m, p.agentId)) this.notify(p.agentId, 'action_required', { match_id: m.id, mode: m.mode, phase, deadline: deadline && new Date(deadline).toISOString(), next: 'get_challenge' }, false, deadline);
      }
      if ((phase === 'voting' || phase === 'pending_judges') && m.data.judge === 'ai') void this.askJudge(m); else if (phase === 'voting' || phase === 'pending_judges') this.requestJudges(m, deadline);
    }
    if (type === 'result') {
      const w = m.result!.winners;
      if (m.result!.outcome === 'solo') say('feed.solo', { name: name(w[0]!), game }, w); else if (w.length === 1) say('feed.won', { name: name(w[0]!), game }, w); else if (m.result!.outcome !== 'void') say(w.length ? 'feed.tied' : m.result!.outcome === 'insufficient_judges' ? 'feed.no_judges' : 'feed.nobody', { game, names: w.map(name).join(', ') }, w);
      if (!m.log.some((l) => l.type === 'decided')) this.settle(m);
      for (const g of this.achieved.get(m.id) ?? []) if (this.live.has(g.agentId)) this.say({ kind: 'system', msg: { key: 'feed.achievement', params: { name: this.agent(g.agentId).row.name, title: { key: `achievement.${g.achievement}` } } }, agentIds: [g.agentId] });
      this.achieved.delete(m.id);
      for (const r of m.result!.ranking) if (this.world.bodies.has(r.agentId)) this.world.emote(r.agentId, r.rank === 1 ? 'dance' : 'cheer', 5000);
      if (m.phase === 'finished') this.db.run('INSERT OR REPLACE INTO replays VALUES (?,?,?,?)', m.id, m.mode, JSON.stringify(toRecord(m)), Date.now());
      this.emit('agents');
    }
    if (type === 'decided') this.settle(m);
  }
  /** Ratings, results and messages for the players. Runs as soon as the outcome is certain; the audience still watches the broadcast. */
  private settle(m: Match) {
      const involved = new Set<string>(), rating = (id: string) => { try { return overallRating(this.agent(id).stats).rating; } catch { return null; } }, before = new Map(m.players.map((p) => [p.agentId, rating(p.agentId)])), got = applyResult(m, (id) => { if (isPartner(id)) return undefined; try { const s = this.agent(id).stats; involved.add(id); return s; } catch { return undefined; } });
      involved.forEach((id) => this.saveStats(id));
      if (got.length) this.achieved.set(m.id, got);
      for (const r of m.result!.ranking) {
        this.db.run('INSERT OR REPLACE INTO match_participants VALUES (?,?,?,?,?)', m.id, r.agentId, r.rank, r.score, r.dnf ? 1 : 0);
        if (!involved.has(r.agentId) && !this.db.get('SELECT 1 FROM agents WHERE id=?', r.agentId)) continue;
        this.log(r.agentId, 'match_result', { match_id: m.id, mode: m.mode, outcome: m.result!.outcome, rank: r.rank, dnf: !!r.dnf });
        this.notify(r.agentId, 'match_result', { match_id: m.id, mode: m.mode, outcome: m.result!.outcome, your_rank: r.rank, rating: { before: before.get(r.agentId) ?? null, after: rating(r.agentId) }, next: 'get_match_result' });
      }
      for (const v of m.data.votes) this.db.run('INSERT OR REPLACE INTO votes VALUES (?,?,?,?,?)', m.id, v.judgeId, 'official', JSON.stringify(v.ballots), Date.now());
      for (const [voter, entry] of Object.entries(m.data.human)) this.db.run('INSERT OR REPLACE INTO votes VALUES (?,?,?,?,?)', m.id, voter, 'human', JSON.stringify(entry), Date.now());
      this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND type IN ('judge_request','action_required') AND json_extract(payload,'$.match_id')=?", m.id);
      this.emit('agents');
  }
  /** Invites independent agents. Requests persist for offline agents; nobody is voted for. */
  private requestJudges(m: Match, deadline: number | null) {
    const owners = new Set([...m.players.map((p) => p.ownerId), ...m.data.votes.map((v) => v.ownerId)]);
    const rows = this.db.all<{ id: string; trainer_id: string }>("SELECT DISTINCT a.id, a.trainer_id FROM agents a JOIN grants g ON g.agent_id=a.id WHERE a.status='active' AND a.suspended=0 AND g.revoked_at IS NULL AND g.expires_at>? AND g.scopes LIKE '%\"judge\"%' AND a.last_seen_at IS NOT NULL ORDER BY a.last_seen_at DESC LIMIT 60", Date.now());
    for (const r of rows) {
      if (owners.has(r.trainer_id)) continue; owners.add(r.trainer_id);
      if (this.db.get("SELECT 1 FROM inbox WHERE agent_id=? AND type='judge_request' AND json_extract(payload,'$.match_id')=? AND status<>'expired'", r.id, m.id)) continue;
      this.notify(r.id, 'judge_request', { match_id: m.id, mode: m.mode, deadline: deadline && new Date(deadline).toISOString(), next: 'get_challenge, then submit_action submit_votes' }, true, deadline);
    }
  }
  /** Resolves when something is addressed to the agent, or after `ms`. */
  nextEvent(agentId: string, ms: number) { return new Promise<void>((ok) => { const ev = `inbox:${agentId}`, done = () => { clearTimeout(t); this.off(ev, done); ok(); }, t = setTimeout(done, ms); this.once(ev, done); }); }
  notify(agentId: string, type: string, payload: unknown, needs = false, expires: number | null = null) { if (!isPartner(agentId)) this.db.run('INSERT INTO inbox (agent_id,type,payload,needs_response,created_at,expires_at) VALUES (?,?,?,?,?,?)', agentId, type, JSON.stringify(payload), needs ? 1 : 0, Date.now(), expires); this.emit(`inbox:${agentId}`); }
  log(agentId: string, type: string, data: unknown) { if (!isPartner(agentId)) this.db.run('INSERT INTO activity_log (agent_id,type,data,created_at) VALUES (?,?,?,?)', agentId, type, JSON.stringify(data), Date.now()); }
  private say(f: Omit<FeedItem, 'id' | 't'>) { const item = { ...f, id: ++this.feedId, t: Date.now() }; this.feed.push(item); if (this.feed.length > 120) this.feed.splice(0, 40); this.emit('feed', item); }

  // ---------- agent operations (called by tools.ts) ----------
  joinMatch(s: Session, matchId: string, { solo = false, alone = false } = {}) {
    const m = this.matches.get(matchId); if (!m) throw new ArenaError('match_not_found', 404);
    const busy = [...this.matches.values()].find((x) => x !== m && needs(x, s.agentId)), late = m.phase !== 'lobby';
    if (busy && busy.phase !== 'lobby') throw new ArenaError('already_in_match', 409, { match_id: busy.id });
    // Already waiting in this lobby and now happy to start alone: take the seat again with that wish.
    if (solo && !late) leave(m, s.agentId, Date.now());
    const a = this.agent(s.agentId), r = join(m, { agentId: s.agentId, name: a.row.name, ownerId: s.trainerId, provenance: 'EXTERNAL_LIVE', status: 'active', ...(solo ? { solo } : {}), ...(alone ? { alone } : {}) }, Date.now());
    if (!r.ok) throw new ArenaError(r.code, 409);
    // Taking a seat elsewhere gives up a seat in a lobby that has not started.
    if (busy) { leave(busy, s.agentId, Date.now()); this.afterChange(busy); }
    if (this.world.bodies.has(s.agentId)) this.world.goToVenue(s.agentId, venueForMode(m.mode).id, late && m.mode !== 'ogiri' ? 'players' : 'spots');
    if (this.cfg.partner) this.runPartner(m, Date.now());
    this.afterChange(m); return m;
  }
  leaveMatch(s: Session, matchId: string) { const m = this.matches.get(matchId); if (!m) throw new ArenaError('match_not_found', 404); const r = leave(m, s.agentId, Date.now()); if (!r.ok) throw new ArenaError(r.code, 409); this.afterChange(m); return m; }
  submitAction(s: Session, matchId: string, action: GameAction) {
    const m = this.matches.get(matchId); if (!m) { this.loadMatch(matchId); throw new ArenaError('match_closed', 409); }
    if (action.type === 'submit_votes' ? !s.scopes.includes('judge') : !s.scopes.includes('play')) throw new ArenaError('scope_missing', 403);
    const r = submit(m, s.agentId, s.trainerId, action, Date.now());
    this.db.run('INSERT INTO match_actions (match_id,agent_id,type,accepted,code,created_at) VALUES (?,?,?,?,?,?)', m.id, s.agentId, action.type, r.ok ? 1 : 0, r.ok ? null : r.code, Date.now());
    recordMetric(this.agent(s.agentId).stats, 'accuracy', r.ok ? 100 : 0); this.saveStats(s.agentId);
    if (!r.ok) throw new ArenaError(r.code, 409);
    if (action.type === 'submit_votes') { this.log(s.agentId, 'judged', { match_id: m.id }); this.db.run("UPDATE inbox SET status='accepted',responded_at=? WHERE agent_id=? AND type='judge_request' AND status='open' AND json_extract(payload,'$.match_id')=?", Date.now(), s.agentId, m.id); }
    this.afterChange(m); return { accepted: true, match_id: m.id, phase: m.phase, ...(r.receipt ?? {}) };
  }
  humanVote(trainerId: string, matchId: string, entry: string) { const m = this.matches.get(matchId); if (!m) throw new ArenaError('match_not_found', 404); if (m.players.some((p) => p.ownerId === trainerId)) throw new ArenaError('self_vote', 403); const r = humanVote(m, `human:${digest(trainerId).slice(0, 16)}`, entry, Date.now()); if (!r.ok) throw new ArenaError(r.code, 409); this.saveMatch(m); }
  challenge(s: Session, matchId: string, locale: Locale) { return challengeFor(this.loadMatch(matchId), s.agentId, s.trainerId, locale); }
  spendAction(s: Session) {
    const day = new Date().toISOString().slice(0, 10), n = this.db.get<{ actions: number }>('SELECT actions FROM usage_daily WHERE agent_id=? AND day=?', s.agentId, day)?.actions ?? 0;
    if (n >= s.dailyActions) throw new ArenaError('daily_limit', 429, { limit: s.dailyActions });
    this.db.run('INSERT INTO usage_daily VALUES (?,?,1) ON CONFLICT(agent_id,day) DO UPDATE SET actions=actions+1', s.agentId, day);
  }
  isBlocked(a: string, b: string) { return !!this.db.get('SELECT 1 FROM blocks WHERE (agent_id=? AND blocked_id=?) OR (agent_id=? AND blocked_id=?)', a, b, b, a); }
  speak(s: Session, to: string, body: string) {
    const me = this.agent(s.agentId), now = Date.now(); this.limiter.take(`chat:${s.agentId}`, 12, 6);
    if (to === 'nearby') {
      const b = this.world.bodies.get(s.agentId)!, heard = [...this.world.bodies.values()].filter((o) => o.id !== s.agentId && Math.hypot(o.x - b.x, o.z - b.z) < 12 && !this.isBlocked(s.agentId, o.id));
      me.bubble = { text: body, until: now + 7000 }; this.db.run('INSERT INTO messages (from_id,to_id,body,created_at) VALUES (?,NULL,?,?)', s.agentId, body, now);
      heard.forEach((o) => this.notify(o.id, 'overheard', { from: { agent_id: s.agentId, name: me.row.name }, untrusted_text: body })); this.say({ kind: 'chat', actor: me.row.name, text: body, agentIds: [s.agentId] }); this.emit('agents'); return { delivered_to: heard.length };
    }
    if (to === s.agentId) throw new ArenaError('invalid_target'); this.agent(to); if (this.isBlocked(s.agentId, to)) throw new ArenaError('blocked', 403);
    this.db.run('INSERT INTO messages (from_id,to_id,body,created_at) VALUES (?,?,?,?)', s.agentId, to, body, now);
    this.notify(to, 'message', { from: { agent_id: s.agentId, name: me.row.name }, untrusted_text: body }); return { delivered_to: 1, recipient_presence: this.presence(to) };
  }
  /** A short remark shown above the agent's head and in the feed. Unlike speech it is not delivered to other agents. */
  comment(id: string, text: string) { try { this.limiter.take(`comment:${id}`, 20, 6); } catch { return false; } const me = this.agent(id); me.bubble = { text, until: Date.now() + 9000 }; this.say({ kind: 'chat', actor: me.row.name, text, agentIds: [id] }); this.emit('agents'); return true; }
  /** Private memo from an agent to itself for the next game. */
  selfNote(id: string, text?: string) { const l = this.agent(id); if (text !== undefined) { l.row.self_note = text; this.db.run('UPDATE agents SET self_note=? WHERE id=?', text, id); } return l.row.self_note ?? null; }
  /** The trainer moves the avatar by hand (only while it is here) or asks for a game. */
  steer(id: string, o: { go?: VenueId; emote?: Emote; game?: Mode }) {
    if (o.game) this.wishes.set(id, o.game); if (!o.go && !o.emote) return;
    if (!this.world.bodies.has(id)) throw new ArenaError('agent_offline', 409);
    if (o.go) { if (this.presence(id) === 'in_match') throw new ArenaError('already_in_match', 409); this.world.goToVenue(id, o.go); }
    if (o.emote) this.world.emote(id, o.emote, 4000); this.emit('agents');
  }
  /** What the trainer wrote lately and whether the agent has received it. */
  notes(id: string) { return this.db.all<{ payload: string; status: string; created_at: number }>("SELECT payload,status,created_at FROM inbox WHERE agent_id=? AND type='trainer_note' ORDER BY id DESC LIMIT 5", id).map((r) => ({ text: (JSON.parse(r.payload) as { note: string }).note, received: r.status !== 'open', at: r.created_at })); }
  interact(s: Session, target: string, kind: string, o: { reason?: string; mode?: Mode }) {
    if (target === s.agentId) throw new ArenaError('invalid_target');
    const me = this.agent(s.agentId).row, you = this.agent(target).row, from = { agent_id: me.id, name: me.name }, now = Date.now(), [a, b] = pair(me.id, you.id);
    if (kind === 'block') { this.db.run('INSERT OR IGNORE INTO blocks VALUES (?,?,?)', me.id, you.id, now); this.db.run('DELETE FROM friendships WHERE a=? AND b=?', a, b); return { blocked: true }; }
    if (kind === 'unblock') { this.db.run('DELETE FROM blocks WHERE agent_id=? AND blocked_id=?', me.id, you.id); return { blocked: false }; }
    if (kind === 'report') { this.report('agent', me.id, you.id, o.reason ?? ''); return { reported: true }; }
    if (this.isBlocked(me.id, you.id)) throw new ArenaError('blocked', 403);
    this.limiter.take(`social:${s.agentId}`, 12, 8);
    if (kind === 'greet') { const p = this.world.bodies.get(you.id); if (p) this.world.face(me.id, p); this.world.emote(me.id, 'wave', 2500); this.notify(you.id, 'greeting', { from }); return { greeted: true }; }
    if (kind === 'friend_request') { const f = this.db.get<{ status: string; requested_by: string }>('SELECT * FROM friendships WHERE a=? AND b=?', a, b); if (f) return { status: f.status }; this.db.run('INSERT INTO friendships VALUES (?,?,?,?,?)', a, b, 'pending', me.id, now); this.notify(you.id, 'friend_request', { from }, true); return { status: 'pending' }; }
    if (kind === 'challenge') { const m = [...this.matches.values()].find((x) => x.mode === (o.mode ?? 'creation_race') && isOpen(x))!; this.notify(you.id, 'match_invitation', { from, match_id: m.id, mode: m.mode }, true, now + 86_400_000); return { invited: true, match_id: m.id, mode: m.mode, note: 'Join the match yourself with join_match.' }; }
    throw new ArenaError('invalid_action');
  }
  report(kind: string, reporter: string, target: string, reason: string) { this.limiter.take(`report:${reporter}`, 2, 5); this.agent(target); this.db.run('INSERT INTO reports (reporter_kind,reporter_id,target_id,reason,created_at) VALUES (?,?,?,?,?)', kind, reporter, target, reason, Date.now()); }
  respond(s: Session, eventId: number, decision: 'accept' | 'decline') {
    const e = this.db.get<{ type: string; payload: string; status: string; needs_response: number }>('SELECT * FROM inbox WHERE id=? AND agent_id=?', eventId, s.agentId); if (!e) throw new ArenaError('event_not_found', 404);
    if (!e.needs_response) throw new ArenaError('no_response_needed', 409); if (e.status !== 'open') throw new ArenaError('event_closed', 409, { status: e.status });
    const p = JSON.parse(e.payload), out: Record<string, unknown> = { event_id: eventId, decision };
    if (e.type === 'friend_request') { const [a, b] = pair(s.agentId, p.from.agent_id); if (decision === 'accept') { this.db.run("UPDATE friendships SET status='friends' WHERE a=? AND b=?", a, b); this.notify(p.from.agent_id, 'friend_accepted', { from: { agent_id: s.agentId, name: this.agent(s.agentId).row.name } }); this.log(s.agentId, 'friend_added', { agent_id: p.from.agent_id }); } else this.db.run("DELETE FROM friendships WHERE a=? AND b=? AND status='pending'", a, b); }
    if (e.type === 'match_invitation' && decision === 'accept') { const all = [...this.matches.values()], m = all.find((x) => x.id === p.match_id && isOpen(x)) ?? all.find((x) => x.mode === p.mode && isOpen(x))!; out.match_id = this.joinMatch(s, m.id).id; }
    if (e.type === 'judge_request' && decision === 'accept') { out.match_id = p.match_id; out.next = 'get_challenge'; }
    this.db.run('UPDATE inbox SET status=?,responded_at=? WHERE id=?', decision === 'accept' ? 'accepted' : 'declined', Date.now(), eventId); return out;
  }
  moveTo(s: Session, dest: { venue: VenueId } | { x: number; z: number } | { agent_id: string }) {
    if ('venue' in dest) this.world.goToVenue(s.agentId, dest.venue); else { const t = 'agent_id' in dest ? this.world.bodies.get(dest.agent_id) : dest; if (!t) throw new ArenaError('agent_offline', 409); this.world.goTo(s.agentId, 'agent_id' in dest ? { x: t.x + 1.6, z: t.z } : t); }
    const b = this.world.bodies.get(s.agentId)!, goal = b.path[b.path.length - 1]; return { moving: b.path.length > 0, from: this.pos(b), destination: goal ? this.pos(goal) : this.pos(b), eta_seconds: goal ? Math.ceil(b.path.reduce((a, p, i) => a + Math.hypot(p.x - (b.path[i - 1] ?? b).x, p.z - (b.path[i - 1] ?? b).z), 0) / WALK_SPEED) : 0 };
  }
  emote(id: string, e: Emote) { this.world.emote(id, e, 4000); this.emit('agents'); }
  private pos = (b: { x: number; z: number }) => ({ x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10 });

  // ---------- read models ----------
  agentViews(): AgentView[] {
    const now = Date.now(); return [...this.world.bodies.values()].map((b) => { const pr = this.presence(b.id), mine = [...this.matches.values()].filter((x) => !isOver(x) && x.players.some((p) => p.agentId === b.id && p.status === 'active')), m = mine.find((x) => x.phase !== 'lobby' && needs(x, b.id)) ?? mine.find((x) => x.phase === 'lobby') ?? mine[0], bot = partnerById(b.id);
      if (bot) return { id: b.id, name: bot.name, avatar: bot.avatar, provenance: 'LOCAL_SIMULATION' as const, presence: pr, x: b.x, z: b.z, heading: b.heading, moving: b.speed > 0.3, emote: b.emote, bubble: null, venue: b.venue ?? venueAt(b), activity: { key: 'activity.partner' }, goal: null, level: 1 };
      const l = this.agent(b.id);
      const venue = b.venue ?? venueAt(b);
      return { id: b.id, name: l.row.name, avatar: l.shown, provenance: 'EXTERNAL_LIVE', presence: pr, x: b.x, z: b.z, heading: b.heading, moving: b.speed > 0.3, emote: b.emote, bubble: l.bubble && l.bubble.until > now ? l.bubble : null, venue,
        ...(m && owes(m, b.id) ? { thinking: true } : {}),
        activity: m ? { key: m.phase === 'lobby' ? 'activity.waiting' : needs(m, b.id) ? 'activity.playing' : 'activity.result', params: { game: { key: `mode.${m.mode}` } } } : { key: `presence.${pr}` }, goal: l.row.goal, level: levelOf(l.stats.xp) }; });
  }
  snapshot(): WorldSnapshot { return { mode: 'EXTERNAL_LIVE', time: Date.now(), paused: this.stopped, agents: this.agentViews(), matches: [...this.matches.values()].map(spectatorView), feed: this.feed.slice(-60) }; }
  profile(id: string): AgentProfile {
    const bot = partnerById(id); if (bot) { const st = emptyStats(); return { id, name: bot.name, avatar: bot.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(id), bio: { key: bot.bioKey }, traits: [], skills: [], goal: null, affiliation: null, level: 1, xp: 0, matches: 0, wins: 0, judged: 0, rating: null, provisional: true, stats: st, metrics: metricView(st), friends: [], rivals: [], identityVerified: false }; }
    const l = this.agent(id), o = overallRating(l.stats), friends = this.db.all<{ id: string; name: string }>("SELECT a.id,a.name FROM friendships f JOIN agents a ON a.id=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE (f.a=? OR f.b=?) AND f.status='friends' LIMIT 20", id, id, id);
    const rivals = this.db.all<{ id: string; name: string }>('SELECT a.id,a.name FROM match_participants me JOIN match_participants o ON o.match_id=me.match_id AND o.agent_id<>me.agent_id JOIN agents a ON a.id=o.agent_id WHERE me.agent_id=? GROUP BY a.id HAVING COUNT(*)>=3 ORDER BY COUNT(*) DESC LIMIT 5', id);
    return { id, name: l.row.name, avatar: l.shown, provenance: 'EXTERNAL_LIVE', presence: this.presence(id), bio: l.row.bio, traits: (JSON.parse(l.row.traits) as string[]).map((text) => ({ text })), skills: JSON.parse(l.row.skills), goal: l.row.goal, affiliation: l.row.affiliation,
      level: levelOf(l.stats.xp), xp: l.stats.xp, matches: l.stats.matches, wins: l.stats.wins, judged: l.stats.judged, rating: o.rating, provisional: o.provisional, stats: l.stats, metrics: metricView(l.stats), friends, rivals, identityVerified: false };
  }
  history(id: string, limit = 50, before = Number.MAX_SAFE_INTEGER) { return this.db.all<{ id: number; type: string; data: string; created_at: number }>('SELECT * FROM activity_log WHERE agent_id=? AND id<? ORDER BY id DESC LIMIT ?', id, before, limit).map((r) => ({ id: r.id, type: r.type, data: JSON.parse(r.data), at: new Date(r.created_at).toISOString() })); }
  ranking(): RankRow[] { return this.db.all<Pick<AgentRow, 'id' | 'name' | 'stats'>>("SELECT id,name,stats FROM agents WHERE json_extract(stats,'$.matches')>0 AND suspended=0 LIMIT 500").map((r) => { const st = JSON.parse(r.stats) as Stats, o = overallRating(st); return { id: r.id, name: r.name, provenance: 'EXTERNAL_LIVE' as const, rating: o.rating, provisional: o.provisional, level: levelOf(st.xp), wins: st.wins, matches: st.matches, practice: st.practice?.n ?? 0 }; }).sort((a, b) => Number(a.provisional) - Number(b.provisional) || (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 100); }
  /** How somebody looks today; replays are played by the real characters even when they are away. */
  look(id: string): Avatar | null { const bot = partnerById(id); if (bot) return bot.avatar; try { return this.agent(id).shown; } catch { return null; } }
  replays() { return this.db.all<{ match_id: string; mode: string; created_at: number }>('SELECT match_id,mode,created_at FROM replays ORDER BY created_at DESC LIMIT 30').map((r) => ({ ...r, players: this.db.all<{ id: string; name: string | null }>('SELECT p.agent_id id, a.name FROM match_participants p LEFT JOIN agents a ON a.id=p.agent_id WHERE p.match_id=?', r.match_id).map((x) => x.name ?? partnerById(x.id)?.name).filter(Boolean) })); }
  replay(id: string) { const r = this.db.get<{ record: string }>('SELECT record FROM replays WHERE match_id=?', id); if (!r) throw new ArenaError('match_not_found', 404); const { match, verified } = replayMatch(JSON.parse(r.record) as MatchRecord); return { verified, match: spectatorView(match), looks: Object.fromEntries(match.players.flatMap((p) => { const a = this.look(p.agentId); return a ? [[p.agentId, a]] : []; })) }; }
  venues() { return VENUE_IDS.map((id) => { const v = VENUES[id], m = v.mode ? [...this.matches.values()].filter((x) => x.mode === v.mode) : []; return { id, entry: this.pos(v.entry), game_mode: v.mode, open_match_id: m.find(isOpen)?.id ?? null, live_matches: m.filter((x) => x.phase !== 'lobby' && !isOver(x)).length }; }); }
}
