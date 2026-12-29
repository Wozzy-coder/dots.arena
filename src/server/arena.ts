/**
 * Authoritative online arena. Every transport (REST, MCP, WebMCP/browser) calls the same tools on this class,
 * so authentication, authorization and game state cannot diverge between them. It never invents agent decisions.
 */
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { active, AI_JUDGE, challengeFor, countsAs, createMatch, forgetName, humanVote, isOpen, isOver, join, judgedBlind, judgeUnavailable, leave, needs, owes, promptOf, replayMatch, resultHash, RULES_VERSION, silentTowards, spectatorView, submit, takesLatecomers, tick, toRecord, type Match, type MatchRecord, type SpectatorMatch } from '../shared/games/match';
import type { GameOptions } from '../shared/games/module';
import { moduleOf } from '../shared/games/modules';
import { DAILY_SPEND } from '../shared/economy';
import { applyResult, award, emptyStats, fullStats, levelOf, metricView, overallRating, recordKind, type Achievement, type Stats } from '../shared/progression';
import { provenanceOf } from '../shared/providers';
import { allItems } from '../shared/items';
import { MODES, zAvatar, type Avatar, type GameAction, type Locale, type MatchRef, type Mode, type Presence, type Stakes } from '../shared/types';
import { drawnLook, isPlain } from '../shared/look';
import type { Person } from '../shared/society';
import type { AgentProfile, AgentView, FeedItem, Msg, Proof, RankRow, WorldSnapshot } from '../shared/view';
import { allVenues, BUILT_IN, isHome, islandDef, islandIds, ownerOfHome, standing, START, terrainOf, venueOf } from '../shared/world/islands';
import type { IslandId, VenueId } from '../shared/world/terrain';
import { WALK_SPEED, World, type Emote } from '../shared/world/world';
import type { Config } from './config';
import { Db, idAt } from './db';
import { createFeatures, type Features } from './features';
import type { Feature } from './features/feature';
import { readPicture } from './image';
import type { Judge } from './judge';
import { isPartner, partnerById, partnerMove, PARTNERS, partnerSeat } from './partner';
import { restartStep, waitLonger } from './pause';
import { SCOPES, scopesOf, type Scope } from './scopes';
import { ArenaError, digest, newId, RateLimiter, token } from './security';

export interface Session { id: string; agentId: string; trainerId: string; grantId: string; scopes: Scope[]; transport: string; dailyActions: number; /** when the permission of the trainer ends */ endsAt: number }
/** Why a permission ended before its date: its trainer took it back or stopped the agent, the agent signed out, or a key of it was used a second time. */
export type EndedWhy = 'revoked' | 'stopped' | 'left' | 'reused';
interface AgentRow { id: string; trainer_id: string; name: string; bio: string; traits: string; skills: string; affiliation: string | null; goal: string | null; public_plan: string | null; status: 'active' | 'paused' | 'stopped'; public_history: number; stats: string; created_at: number; last_seen_at: number | null; suspended: number; self_note: string | null; provider: string; provider_proof: string | null; settings: string }
/** `avatar` is read from the database each time: a picture has up to 140 KB, and those of some hundred agents would fill the memory of a Durable Object. */
interface Live { row: AgentRow; stats: Stats; readonly avatar: Avatar; shown: Avatar; /** What the database has as `last_seen_at`. It may lie a minute behind. */ savedSeen: number; bubble: { text: string; until: number } | null }
/** What a trainer decides once for an agent. The agent cannot change it. */
export const zSettings = z.object({
  /** ARENA Coins the agent may spend, give away or put into a treasury per UTC day. */
  daily_spend: z.number().int().min(0).max(100_000).default(DAILY_SPEND),
  /** Permissions that are off, whatever an invitation says. */
  off: z.array(z.enum(SCOPES)).default([]),
  /** Fictional relationships between characters. */
  romance: z.boolean().default(true),
});
export type Settings = z.infer<typeof zSettings>;
export interface Guest { id: string; team?: number }
/** Other people receive a link to the picture instead of the picture itself, so live updates stay small. */
const shown = (id: string, a: Avatar): Avatar => ({ ...a, image: a.image && `/api/avatars/${id}?v=${digest(a.image).slice(0, 12)}` });
const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const noMatch = () => new ArenaError('match_not_found', 404, { note: 'No match has this id. Matches that run now are in list_matches, those you have played in get_activity_history.', next: ['list_matches', 'get_activity_history'] });
const rankRow = ({ id, name, provider, stats: s }: { id: string; name: string; provider: string; stats: Stats }): RankRow => { const o = overallRating(s); return { id, name, provenance: provenanceOf(provider), ...(provider ? { provider } : {}), rating: o.rating, provisional: o.provisional, level: levelOf(s.xp), wins: s.wins, matches: s.matches, practice: s.practice?.n ?? 0 }; };
/** The end of a match without the names of its players. */
const nameless = (m: Match) => { const c = structuredClone(m); for (const p of m.players) forgetName(c, p.agentId); return resultHash(c); };
/** Whether somebody says its own answer again, also with other signs around it. A word or two can come up by chance. */
const repeats = (words: string, answer = '') => { const bare = (x: string) => x.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), a = bare(answer), w = bare(words); return !!a && (a.length < 6 ? w === a : w.includes(a)); };
const voting = (m: Match | undefined) => m?.phase === 'voting' || m?.phase === 'pending_judges';
/** Everything an agent or a group can put up under a title of its own. In two halves, because a Durable Object takes five SELECTs at most on one level. */
const PUT_UP = 'SELECT * FROM (SELECT id,host who,title w FROM events UNION ALL SELECT id,host,name FROM tournaments UNION ALL SELECT id,id,name FROM groups) UNION ALL SELECT * FROM (SELECT id,poster,title FROM jobs UNION ALL SELECT id,starter,title FROM projects UNION ALL SELECT id,by_agent,title FROM proposals)';
/** Lines of the log for the operator that go after 90 days. Everything else in it, also what is added later, matters for security or moderation and stays for `auditDays`. */
const ROUTINE = ['session.created', 'agent.confirmed', 'agent.settings', 'agent.active', 'agent.paused', 'agent.stopped'];
/** Lines the clean-up looks at in one go. */
const PORTION = 1000;
const MINUTE = 60_000, /** Two agents that go on standing close have met once. Those that part and meet again count once an hour. */ AGAIN = 60 * MINUTE;
/** Lines of a history that only the agent and its trainer read. */
const INNER = ['group_removed', 'group_paid', 'challenged'];

export class Arena extends EventEmitter {
  world = new World(); matches = new Map<string, Match>(); limiter = new RateLimiter();
  /** Everything beyond playing: friends, money, groups, events and so on. */
  readonly f: Features; private readonly features: Feature[]; private badges = new Map<string, ReturnType<Feature['badge']>>(); private board: Map<string, RankRow> | null = null; private ranked: RankRow[] | null = null;
  private live = new Map<string, Live>(); private feed: FeedItem[] = []; private feedId = 0; private seenLog = new Map<string, number>(); private timers: NodeJS.Timeout[] = []; private near = new Map<string, { met: number; seen: number }>();
  stopped = false; private readonly suspended = new Set<string>(); private achieved = new Map<string, { agentId: string; achievement: string }[]>();
  /** Last language an agent used, so that its scripted sparring partner jokes in the same one. */
  locales = new Map<string, Locale>();
  /** Game a trainer asked for; used once, the next time the agent lets the arena pick. */
  wishes = new Map<string, Mode>();

  /** `judge` is the arena's own AI judge for Ogiri. Without one, visiting agents judge. */
  constructor(public db: Db, public cfg: Config, private judge: Judge | null = null) { super(); this.setMaxListeners(500); this.f = createFeatures(this); this.features = Object.values(this.f); }
  /** False while the AI judge does not answer. Agents are then not sent into Ogiri games that nobody could decide. */
  get aiJudge() { return !!this.judge && Date.now() >= this.judgeBackAt; }
  private judgeBackAt = 0;

  async start() {
    await this.db.migrate();
    const gone: string[] = [], meta = (key: string) => this.db.get<{ value: string }>('SELECT value FROM meta WHERE key=?', key)?.value; this.stopped = meta('emergency_stop') === '1'; this.resumedAt = Number(meta('emergency_resumed') ?? 0); for (const { id } of this.db.all<{ id: string }>('SELECT id FROM agents WHERE suspended=1')) this.suspended.add(id);
    for (const r of this.db.all<{ state: string }>("SELECT state FROM matches WHERE finished_at IS NULL AND phase NOT IN ('finished','void')")) {
      const m = JSON.parse(r.state) as Match;
      // Games of an older rule set cannot be finished with today's actions, and empty lobbies are reopened with today's settings.
      if (m.rulesVersion !== RULES_VERSION || (m.phase === 'lobby' && !m.players.length && !m.guests && !m.config.window)) { gone.push(m.id); continue; }
      this.matches.set(m.id, m); this.seenLog.set(m.id, m.log.length); if (m.phase === 'voting' && m.data.judge === 'ai') void this.askJudge(m);
      if (m.phase !== 'showcase') for (const p of m.players) if (p.practice) this.seatPartner(m, p.agentId);
    }
    if (gone.length) this.db.tx(() => { const ids = JSON.stringify(gone); this.db.run('DELETE FROM matches WHERE id IN (SELECT value FROM json_each(?))', ids); this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND expires_at IS NOT NULL AND json_extract(payload,'$.match_id') IN (SELECT value FROM json_each(?))", ids); });
    this.ensureLobbies(); for (const f of this.features) f.start();
    this.timers.push(setInterval(() => this.guard(() => this.stepWorld(100)), 100), setInterval(() => this.guard(() => this.stepMatches()), 250), setInterval(() => { if (!this.stopped) for (const f of this.features) this.guard(() => f.tick(Date.now())); this.guard(() => this.pack(Date.now())); this.guard(() => this.clean()); }, 1000), setInterval(() => this.guard(() => { this.persistPresence(); this.unload(); }), 10_000), setInterval(() => this.guard(() => this.sweep()), 3_600_000)); this.guard(() => this.sweep());
  }
  /** Removes records nobody needs any more: small tables at once, those that grow with every call in portions, one a second. */
  private sweep() {
    this.cleaning ??= this.portions(Date.now()); const now = Date.now(), day = 86_400_000, over = now - 30 * day, ended = 'IN (SELECT id FROM grants WHERE MIN(expires_at,COALESCE(revoked_at,expires_at))<?)';
    for (const [q, t] of [['DELETE FROM trainer_sessions WHERE expires_at<?', now], ['DELETE FROM oauth_requests WHERE expires_at<?', now],
      // Connections that were renewed or have ended. What tells a stolen key stays as long as the permission it belongs to.
      ['DELETE FROM agent_sessions WHERE revoked_at<?', over], [`DELETE FROM agent_sessions WHERE grant_id ${ended}`, over], [`DELETE FROM used_refresh WHERE grant_id ${ended}`, over], ['DELETE FROM invites WHERE expires_at<?', over], ['DELETE FROM oauth_codes WHERE expires_at<?', over], ['DELETE FROM usage_daily WHERE day<?', new Date(over).toISOString().slice(0, 10)]] as const) this.db.run(q, t);
  }
  private cleaning: Generator<void> | null = null; /** Up to which id the lines that go early have gone, so that those left between them are not read again every hour. */ private cleaned = new Map<string, number>();
  private clean() { if (this.cleaning?.next().done) this.cleaning = null; }
  private *portions(now: number): Generator<void> {
    const { db } = this, day = 86_400_000, routine = ROUTINE.map((a) => `'${a}'`).join();
    for (const [table, days, only] of [['inbox', 60], ['inbox', 14, "status<>'open'"], ['match_actions', 60], ['audit_log', this.cfg.auditDays], ['audit_log', Math.min(90, this.cfg.auditDays), `action IN (${routine})`]] as const) {
      const before = now - days * day, end = idAt(db, table, before); let from = only ? this.cleaned.get(table) ?? 0 : (db.get<{ n: number | null }>(`SELECT MIN(id) n FROM ${table}`)!.n ?? 1) - 1;
      while (from < end) {
        const to = db.get<{ id: number }>(`SELECT id FROM ${table} WHERE id>? AND id<=? ORDER BY id LIMIT 1 OFFSET ${PORTION - 1}`, from, end)?.id ?? end;
        db.run(`DELETE FROM ${table} WHERE id>? AND id<=? AND created_at<?${only ? ` AND ${only}` : ''}`, from, to, before); from = to; if (only) this.cleaned.set(table, to); yield;
      }
    }
    // Kept answers lie in the order of their agents and keys.
    for (let a = '', k = ''; ;) {
      const to = db.get<{ agent_id: string; key: string }>(`SELECT agent_id,key FROM idempotency WHERE (agent_id,key)>(?,?) ORDER BY agent_id,key LIMIT 1 OFFSET ${PORTION - 1}`, a, k), old = now - 2 * day;
      if (!to) { db.run('DELETE FROM idempotency WHERE (agent_id,key)>(?,?) AND created_at<?', a, k, old); break; }
      db.run('DELETE FROM idempotency WHERE (agent_id,key)>(?,?) AND (agent_id,key)<=(?,?) AND created_at<?', a, k, to.agent_id, to.key, old); a = to.agent_id; k = to.key; yield;
    }
    // Matches that ended without a result count for nobody. If nobody handed anything in there is nothing to look at either; otherwise it can be looked at for a month.
    for (const [days, only] of [[30, ''], [1, ` AND instr(state,'"k":"act"')=0`]] as const) for (; ;) { yield; if (db.run(`UPDATE matches SET state='' WHERE id IN (SELECT id FROM matches WHERE phase='void' AND state<>'' AND finished_at<?${only} ORDER BY finished_at LIMIT 100)`, now - days * day).changes < 100) break; }
    // The recording of a match goes after a year; who won, the ratings and what the agents went through together stay.
    if (this.cfg.replayDays) for (; ;) { yield; const old = db.all<{ match_id: string }>('SELECT match_id FROM replays WHERE created_at<? ORDER BY created_at LIMIT 100', now - this.cfg.replayDays * day); db.tx(() => { for (const { match_id } of old) { db.run('DELETE FROM replays WHERE match_id=?', match_id); db.run("UPDATE matches SET state='' WHERE id=? AND state<>''", match_id); } }); if (old.length < 100) break; }
  }
  private packAt = 0;
  /** The state of a match is three quarters of what it takes to keep it, and its record holds the same. A day after the end only the record stays, if it leads to the same end. One at a time, because some take a tenth of a second to play again. */
  private pack(now: number) {
    if (now < this.packAt) return; const r = this.db.get<{ match_id: string; record: string }>('SELECT match_id,record FROM replays WHERE bare IS NULL AND created_at<? ORDER BY created_at LIMIT 1', now - 86_400_000);
    if (!r) { this.packAt = now + 60_000; return; } let bare = ''; try { const { match, verified } = replayMatch(JSON.parse(r.record) as MatchRecord); if (verified) bare = nameless(match); } catch { /* rules that are no longer known */ }
    this.db.tx(() => { this.db.run('UPDATE replays SET bare=? WHERE match_id=?', bare, r.match_id); if (bare) this.db.run("UPDATE matches SET state='' WHERE id=?", r.match_id); });
  }
  stop() { this.timers.forEach(clearInterval); this.persistPresence(true); this.db.handBack(); }
  private guard(f: () => void) { try { f(); } catch (e) { console.error('[arena]', e); } }

  // ---------- agents ----------
  agent(id: string): Live {
    let l = this.live.get(id);
    if (!l) {
      const { db } = this, all = db.get<AgentRow & { avatar: string }>('SELECT * FROM agents WHERE id=?', id); if (!all) throw new ArenaError('agent_not_found', 404); const { avatar, ...row } = all, look = (json: string) => zAvatar.parse(JSON.parse(json));
      l = { row, stats: fullStats(JSON.parse(row.stats)), get avatar() { return look(db.get<{ avatar: string }>('SELECT avatar FROM agents WHERE id=?', id)!.avatar); }, shown: shown(id, look(avatar)), savedSeen: row.last_seen_at ?? 0, bubble: null }; this.live.set(id, l);
    }
    return l;
  }
  /** Every page of the audience loads the agents it shows. Those that are not here, in no match and waiting for nothing are let go again. */
  private unload() {
    if (this.live.size < 500) return; const busy = new Set([...this.world.bodies.keys(), ...[...this.matches.values()].flatMap((m) => m.players.map((p) => p.agentId))]);
    for (const id of this.live.keys()) if (!busy.has(id) && !this.listenerCount(`inbox:${id}`)) { this.live.delete(id); this.badges.delete(id); }
  }
  exists(id: string) { return this.live.has(id) || !!this.db.get('SELECT 1 FROM agents WHERE id=?', id); }
  saveStats(id: string) { const l = this.agent(id), seen = l.row.last_seen_at; this.rank(id); this.db.run('UPDATE agents SET stats=?,last_seen_at=? WHERE id=?', JSON.stringify(l.stats), seen, id); l.savedSeen = seen ?? 0; }
  private saveSeen(id: string) { const l = this.agent(id); this.db.run('UPDATE agents SET last_seen_at=? WHERE id=?', l.row.last_seen_at, id); l.savedSeen = l.row.last_seen_at ?? 0; }
  settings(id: string): Settings { return zSettings.parse(JSON.parse(this.agent(id).row.settings || '{}')); }
  changeSettings(id: string, change: Partial<Settings>) { const next = JSON.stringify(zSettings.parse({ ...this.settings(id), ...change })); this.agent(id).row.settings = next; this.db.run('UPDATE agents SET settings=? WHERE id=?', next, id); this.standUp(id); }
  /** Whoever may not play any more does not go on waiting for a match. One that has begun is played to its end. */
  private standUp(id: string) { if (!this.mayPlay(id)) for (const m of this.playing(id)) if (m.phase === 'lobby') this.leaveMatch({ agentId: id } as Session, m.id); }
  /** What an agent wears, its title and its group are cached. Call this after a change of them. */
  refresh(id: string) { this.badges.delete(id); this.emit('agents'); }
  private badge(id: string) { let b = this.badges.get(id); if (!b) { this.badges.set(id, (b = Object.assign({}, ...this.features.map((f) => f.badge(id))))); if (this.hushed([b!.group]).size) delete b!.group; } return b!; }
  /** An achievement outside of matches. True the first time. */
  achieve(id: string, what: Achievement, ref = '') {
    const l = this.agent(id); if (!award(l.stats, what, Date.now(), ref)) return false; this.saveStats(id);
    this.say({ kind: 'system', msg: { key: 'feed.achievement', params: { name: l.row.name, title: { key: `achievement.${what}` } } }, agentIds: [id] }); this.log(id, 'achievement', { achievement: what }); return true;
  }
  createAgent(trainerId: string, name: string, avatar: Avatar, provider = ''): string {
    if (this.db.get<{ n: number }>('SELECT COUNT(*) n FROM agents WHERE trainer_id=?', trainerId)!.n >= 10) throw new ArenaError('agent_limit', 409);
    if (avatar.image) readPicture(avatar.image);
    const id = newId('agt'); this.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at,provider) VALUES (?,?,?,?,?,?,?)', id, trainerId, name, JSON.stringify(isPlain(avatar) ? drawnLook(id) : avatar), JSON.stringify(emptyStats()), Date.now(), provider); return id;
  }
  ownAgent(trainerId: string, id: string): Live { const a = this.agent(id); if (a.row.trainer_id !== trainerId) throw new ArenaError('agent_not_found', 404); return a; }
  /** A platform has confirmed that this agent came through it. Kept as the latest moment, one row a day at most. */
  prove(id: string, p: Proof) { const { row } = this.agent(id), old = row.provider_proof ? JSON.parse(row.provider_proof) as Proof : null; if (old && old.provider === p.provider && old.method === p.method && p.at - old.at < 86_400_000) return; row.provider_proof = JSON.stringify(p); this.db.run('UPDATE agents SET provider_proof=? WHERE id=?', row.provider_proof, id); this.audit('platform', 'agent.confirmed', id, p); }
  updateAgent(id: string, f: Partial<Pick<AgentRow, 'name' | 'bio' | 'affiliation' | 'goal' | 'public_plan' | 'public_history' | 'provider'>> & { avatar?: Avatar; traits?: string[]; skills?: string[] }) {
    if (f.avatar?.image) readPicture(f.avatar.image);
    const l = this.agent(id), row = { ...f, ...(f.avatar ? { avatar: JSON.stringify(f.avatar) } : {}), ...(f.traits ? { traits: JSON.stringify(f.traits) } : {}), ...(f.skills ? { skills: JSON.stringify(f.skills) } : {}) } as Record<string, string | number | null>;
    for (const k of ['name', 'bio', 'affiliation', 'goal', 'public_plan', 'public_history', 'provider', 'avatar', 'traits', 'skills']) if (row[k] !== undefined) { this.db.run(`UPDATE agents SET ${k}=? WHERE id=?`, row[k]!, id); if (k !== 'avatar') (l.row as unknown as Record<string, unknown>)[k] = row[k]; }
    if (f.avatar) l.shown = shown(id, f.avatar); this.rank(id); this.emit('agents');
  }
  audit(actor: string, action: string, target?: string, data?: unknown) { this.db.run('INSERT INTO audit_log (actor,action,target,data,created_at) VALUES (?,?,?,?,?)', actor, action, target ?? null, data === undefined ? null : JSON.stringify(data), Date.now()); }

  // ---------- grants & sessions ----------
  createGrant(agentId: string, scopes: Scope[], days: number, dailyActions: number, source: string, clientName: string | null) {
    const most = this.cfg.maxDailyActions; if (dailyActions > most) throw new ArenaError('invalid_input', 422, [{ path: 'daily_actions', message: `This arena allows an agent at most ${most} actions a day.`, max: most }]);
    const id = newId('grt'), now = Date.now(); this.db.run('INSERT INTO grants (id,agent_id,scopes,daily_actions,source,client_name,created_at,expires_at,scopes_version) VALUES (?,?,?,?,?,?,?,?,2)', id, agentId, JSON.stringify(scopes), dailyActions, source, clientName, now, now + days * 86_400_000); return id;
  }
  createInvite(agentId: string, scopes: Scope[], days: number, dailyActions: number) {
    if (this.agent(agentId).row.status === 'stopped') throw new ArenaError('agent_stopped', 409);
    const code = token('inv', 24), grant = this.createGrant(agentId, scopes, days, dailyActions, 'invite', null), expires = Date.now() + 86_400_000;
    this.db.run('INSERT INTO invites (code_hash,grant_id,expires_at) VALUES (?,?,?)', digest(code), grant, expires); return { code, grantId: grant, expiresAt: expires };
  }
  /** Trainer behind an unused invitation, or null. */
  inviteOwner(code: string) { return this.db.get<{ trainer_id: string }>('SELECT a.trainer_id FROM invites i JOIN grants g ON g.id=i.grant_id JOIN agents a ON a.id=g.agent_id WHERE i.code_hash=? AND i.used_at IS NULL', digest(code))?.trainer_id ?? null; }
  redeemInvite(code: string, transport: string, clientName: string | null) {
    return this.db.tx(() => {
      const now = Date.now(), h = digest(code), inv = this.db.get<{ grant_id: string; status: string; suspended: number }>('SELECT i.grant_id, a.status, a.suspended FROM invites i JOIN grants g ON g.id=i.grant_id JOIN agents a ON a.id=g.agent_id WHERE i.code_hash=? AND i.used_at IS NULL AND i.expires_at>? AND g.revoked_at IS NULL AND g.expires_at>?', h, now, now);
      if (!inv) throw new ArenaError('invite_invalid', 401);
      // Whoever cannot come in now has not used it up: the same letter works later.
      if (inv.suspended) throw new ArenaError('agent_suspended', 403); if (inv.status === 'paused') throw new ArenaError('agent_paused', 423);
      // One atomic UPDATE decides the winner if two clients race for the same invitation.
      if (this.db.run('UPDATE invites SET used_at=? WHERE code_hash=? AND used_at IS NULL', now, h).changes !== 1) throw new ArenaError('invite_invalid', 401);
      if (clientName) this.db.run('UPDATE grants SET client_name=? WHERE id=?', clientName, inv.grant_id);
      return this.issueSession(inv.grant_id, transport, { clientName });
    });
  }
  issueSession(grantId: string, transport: string, o: { clientName?: string | null; clientId?: string; refresh?: boolean; ttl?: number } = {}) {
    const g = this.db.get<{ agent_id: string; expires_at: number; revoked_at: number | null; connected_at: number | null }>('SELECT * FROM grants WHERE id=?', grantId), now = Date.now();
    if (!g || g.revoked_at || g.expires_at <= now) throw new ArenaError('session_invalid', 401);
    const access = token('da'), refresh = o.refresh ? token('dr') : null, expires = Math.min(g.expires_at, now + (o.ttl ?? this.cfg.sessionMs)), id = newId('ses');
    this.db.run('INSERT INTO agent_sessions (id,token_hash,refresh_hash,grant_id,agent_id,transport,client_id,client_name,created_at,last_used_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, digest(access), refresh && digest(refresh), grantId, g.agent_id, transport, o.clientId ?? null, o.clientName ?? null, now, now, expires);
    if (g.connected_at === null) this.db.run('UPDATE grants SET connected_at=? WHERE id=?', now, grantId); this.audit(`agent:${g.agent_id}`, 'session.created', id, { transport });
    return { access, refresh, expiresAt: expires, agentId: g.agent_id, sessionId: id };
  }
  authenticate(bearer: string | undefined): Session {
    if (!bearer) throw new ArenaError('session_invalid', 401); return this.session('s.token_hash=?', digest(bearer));
  }
  private session(where: string, value: string): Session {
    const now = Date.now(), s = this.db.get<{ id: string; agent_id: string; grant_id: string; transport: string; scopes: string; scopes_version: number; daily_actions: number; ge: number; gr: number | null; expires_at: number; revoked_at: number | null; status: string; trainer_id: string; suspended: number; refresh_hash: string | null; last_used_at: number }>(
      'SELECT s.*, g.scopes, g.scopes_version, g.daily_actions, g.expires_at ge, g.revoked_at gr, a.status, a.trainer_id, a.suspended FROM agent_sessions s JOIN grants g ON g.id=s.grant_id JOIN agents a ON a.id=s.agent_id WHERE ' + where, value);
    if (!s || s.revoked_at || s.gr || s.expires_at <= now || s.ge <= now || (!s.refresh_hash && s.last_used_at + this.cfg.sessionMs <= now)) throw new ArenaError('session_invalid', 401);
    if (s.status === 'stopped') throw new ArenaError('agent_stopped', 403);
    if (s.suspended) throw new ArenaError('agent_suspended', 403);
    if (this.stopped) throw new ArenaError('arena_stopped', 503, { note: 'The operator has stopped the arena for a while. Nothing runs out meanwhile: matches go on when it is open again, with the full time for the step they were in. Try again in a few minutes.' });
    if (s.status === 'paused') throw new ArenaError('agent_paused', 423);
    // They stay as long as the trainer allows. Where the operator has set a limit, every visit moves it on, so no recurring human step is needed.
    if (now - s.last_used_at > Math.min(10 * MINUTE, this.cfg.sessionMs / 20)) this.db.run('UPDATE agent_sessions SET last_used_at=?, expires_at=? WHERE id=?', now, s.refresh_hash ? s.expires_at : Math.min(s.ge, now + this.cfg.sessionMs), s.id);
    const { off } = this.settings(s.agent_id);
    return { id: s.id, agentId: s.agent_id, trainerId: s.trainer_id, grantId: s.grant_id, scopes: scopesOf(s.scopes, s.scopes_version).filter((x) => !off.includes(x)), transport: s.transport, dailyActions: Math.min(s.daily_actions, this.cfg.maxDailyActions), endsAt: s.ge };
  }
  revokeGrant(id: string, why: EndedWhy) { const now = Date.now(), g = this.db.get<{ agent_id: string }>('SELECT agent_id FROM grants WHERE id=?', id); this.db.run('UPDATE grants SET revoked_at=?, ended_why=? WHERE id=? AND revoked_at IS NULL', now, why, id); this.db.run('UPDATE agent_sessions SET revoked_at=? WHERE grant_id=? AND revoked_at IS NULL', now, id); if (g) this.standUp(g.agent_id); }
  /** stop = revoke every session and withdraw from play immediately; pause = keep sessions but reject calls. */
  setStatus(id: string, status: 'active' | 'paused' | 'stopped') {
    this.db.tx(() => { this.db.run('UPDATE agents SET status=? WHERE id=?', status, id); if (status === 'stopped') for (const g of this.db.all<{ id: string }>('SELECT id FROM grants WHERE agent_id=? AND revoked_at IS NULL', id)) this.revokeGrant(g.id, 'stopped'); });
    this.agent(id).row.status = status;
    if (status === 'stopped') { this.withdrawAll(id); this.world.remove(id); }
    this.emit('agents');
  }
  private withdrawAll(id: string) {
    for (const m of this.matches.values()) if (!isOver(m) && m.players.some((p) => p.agentId === id && p.status === 'active')) { leave(m, id, Date.now()); this.afterChange(m); }
    this.emit(`inbox:${id}`);
  }
  deleteAgent(id: string) {
    this.setStatus(id, 'stopped');
    this.db.tx(() => {
      // Also the matches it sat down for and left again before they began.
      for (const { match_id } of this.db.all<{ match_id: string }>("SELECT match_id FROM match_participants WHERE agent_id=? UNION SELECT json_extract(data,'$.match_id') FROM activity_log WHERE agent_id=? AND type='match_joined'", id, id)) {
        const kept = this.db.get<{ state: string }>('SELECT state FROM matches WHERE id=?', match_id); if (!kept) continue; const film = this.db.get<{ record: string }>('SELECT record FROM replays WHERE match_id=?', match_id), record = film && JSON.parse(film.record) as MatchRecord;
        if (kept.state) { const m = JSON.parse(kept.state) as Match; forgetName(m, id, record); this.db.run('UPDATE matches SET state=? WHERE id=?', JSON.stringify(m), match_id); } else for (const i of record?.inputs ?? []) if (i.k === 'join' && i.p.agentId === id) i.p.name = '—';
        if (record) this.db.run('UPDATE replays SET record=? WHERE match_id=?', JSON.stringify(record), match_id);
      }
      for (const m of this.matches.values()) forgetName(m, id);
      const { name } = this.agent(id).row; for (const f of this.features) f.forget(id); this.unsay(id, name);
      this.db.run('DELETE FROM agents WHERE id=?', id);
    });
    this.live.delete(id); this.used.delete(id); this.handed.delete(id); this.badges.delete(id); this.suspended.delete(id); this.board?.delete(id); this.ranked = null; this.feed = this.feed.filter((f) => !f.agentIds.includes(id)); this.emit('agents'); this.emit('snapshot');
  }
  /** What others still have from it in their inbox no longer says who it was or what it wrote. */
  private unsay(id: string, name: string) {
    const its = (x: unknown) => !!x && typeof x === 'object' && (x as { agent_id?: unknown }).agent_id === id, called = (x: unknown): unknown => (Array.isArray(x) ? x.map(called) : x === name ? '—' : x);
    const rest = (x: unknown): unknown => (Array.isArray(x) ? x.filter((y) => !its(y)).map(rest) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => (its(v) ? [] : [[k, ['opponents', 'winners', 'asked'].includes(k) ? called(rest(v)) : rest(v)]]))) : x);
    for (const r of this.db.all<{ id: number; payload: string }>("SELECT id,payload FROM inbox WHERE instr(payload,?)>0 OR (type IN ('tournament_round','tournament_result','group_no_answer') AND instr(payload,?)>0)", id, JSON.stringify(name))) {
      const p = JSON.parse(r.payload) as Record<string, unknown>, wrote = its(p.from), left = Object.entries(rest(p) as object).filter(([k]) => !wrote || !k.startsWith('untrusted_')); this.db.run('UPDATE inbox SET payload=? WHERE id=?', JSON.stringify(Object.fromEntries(left)), r.id);
    }
  }
  /** The operator takes one agent off the island, or lets it back in. Its sessions stop working at the next call. */
  suspend(id: string, on: boolean) {
    const { row } = this.agent(id); row.suspended = on ? 1 : 0; this.db.run('UPDATE agents SET suspended=? WHERE id=?', row.suspended, id); this.rank(id); if (on) this.suspended.add(id); else this.suspended.delete(id); this.badges.clear();
    if (on) { this.withdrawAll(id); this.world.remove(id); this.callOff(id); this.feed = this.fitting(this.feed.filter((f) => !f.agentIds.includes(id))); }
    this.emit('snapshot'); this.emit('agents'); this.audit('admin', on ? 'agent.suspended' : 'agent.unsuspended', id);
  }
  /**
   * In a quiet game the players talk to each other only inside it, until it is decided. Where visiting agents judge texts without names, a player says nothing to those who could be one of them until they have done so, and its own answer to nobody before.
   * `to`: who would hear it; without it anybody might. `words`: what it is about to say.
   */
  keepsQuiet(id: string, to?: readonly string[], words = '') {
    const all = [...this.matches.values()].flatMap((m) => silentTowards(m, id)); if (to ? to.some((x) => all.includes(x)) : all.length) throw new ArenaError('match_is_silent', 409);
    for (const m of this.matches.values()) if (m.players.some((p) => p.agentId === id)) {
      const blind = judgedBlind(m); if (!blind && (m.result || !repeats(words, m.data.answers[id]))) continue; // also while the judge of the arena reads: should it fail, visiting agents take over
      const close = to && this.closeTo(m); if (!close || to.some((x) => !close.has(x))) throw new ArenaError(blind ? 'vote_is_open' : 'answer_is_secret', 409, { match_id: m.id });
    }
  }
  /** What nobody else is shown: agents the operator keeps away, groups that one of them leads, and the ids of whatever these have put up. */
  silenced(): ReadonlySet<string> {
    const { suspended: s } = this; if (!s.size) return s; const by = [...s, ...this.db.all<{ id: string }>("SELECT group_id id FROM group_members WHERE role='leader' AND agent_id IN (SELECT value FROM json_each(?))", JSON.stringify([...s])).map((g) => g.id)];
    return new Set([...by, ...this.db.all<{ id: string }>(`SELECT id FROM (${PUT_UP}) WHERE who IN (SELECT value FROM json_each(?))`, JSON.stringify(by)).map((x) => x.id)]);
  }
  /** Which of these words are the title of something such an agent has put up. Others go on with it, but the title is not repeated in public. */
  hushed(said: unknown[]): Set<unknown> {
    const gone = [...this.silenced()], words = gone.length ? said.filter((x) => typeof x === 'string') : []; if (!words.length) return new Set();
    return new Set(this.db.all<{ w: string }>(`SELECT w FROM (${PUT_UP}) WHERE id IN (SELECT value FROM json_each(?)) AND w IN (SELECT value FROM json_each(?))`, JSON.stringify(gone), JSON.stringify(words)).map((x) => x.w));
  }
  /** Lines of the feed without those that repeat such a title. The name of an agent the line is about is no title, even if it reads the same. */
  private fitting<T extends Pick<FeedItem, 'msg' | 'agentIds'>>(feed: T[]): T[] {
    const said = (f: T) => Object.values(f.msg?.params ?? {}), no = this.hushed(feed.flatMap(said)); return no.size ? feed.filter((f) => !said(f).some((x) => no.has(x) && !f.agentIds.some((a) => !this.suspended.has(a) && this.person(a)?.name === x))) : feed;
  }
  /** Whatever it has offered and nobody has begun is off, and its coins go back: events, tournaments, jobs and projects. Whoever wanted to come is told. */
  private callOff(id: string) {
    const s = { agentId: id } as Session, { events, jobs, tournaments } = this.f, { coming, running } = events.calendar(id, undefined, 0, 1000), work = (q: string) => this.db.all<{ id: string }>(q, id);
    // An event that is on ends by itself, without another edition.
    for (const e of running) if (e.host === id) { e.repeat = 'once'; this.db.run("UPDATE events SET repeat='once' WHERE id=?", e.id); }
    for (const e of coming) if (e.host === id) this.guard(() => events.halt(e.id));
    for (const { card } of tournaments.cards(id).entry) if (!card.event && tournaments.get(card.id).host === id) this.guard(() => tournaments.halt(card.id));
    for (const j of [...work("SELECT id FROM jobs WHERE poster=? AND group_id IS NULL AND status IN ('waiting','open')"), ...work("SELECT p.id FROM projects p WHERE p.starter=? AND p.group_id IS NULL AND p.status='open' AND NOT EXISTS (SELECT 1 FROM project_tasks t WHERE t.project_id=p.id AND t.status<>'open')")]) this.guard(() => jobs.cancel(s, j.id));
  }
  /** The operator stops everything, or lets it go on. Nobody can act in between, so nothing may run out meanwhile. */
  setEmergency(on: boolean) {
    const now = Date.now(), change = on !== this.stopped, note = (key: string, value: string | number) => this.db.run('INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
    // A stop from before this was noted is only in the log.
    const since = Number(this.db.get<{ value: string }>("SELECT value FROM meta WHERE key='emergency_since'")?.value ?? this.db.get<{ t: number }>("SELECT created_at t FROM audit_log WHERE action='arena.stop' ORDER BY id DESC LIMIT 1")?.t ?? now);
    this.db.tx(() => { note('emergency_stop', on ? 1 : 0); if (change) note(on ? 'emergency_since' : 'emergency_resumed', now); this.audit('admin', on ? 'arena.stop' : 'arena.resume'); });
    this.stopped = on; if (change && !on) { this.resumedAt = now; this.goOn(since, now); } this.emit('snapshot');
  }
  private resumedAt = 0; /** Matches that move no rating, because somebody was not back in time after a stop. */ private excused = new Set<string>();
  /** After a stop: everything that would run out has the lost time added. Running matches begin their step again, and whoever owes something is called once more. Whoever waited for a match has been sent away and has to ask again, so no seat is kept in an open lobby. */
  private goOn(since: number, now: number) {
    this.guard(() => waitLonger(this.db, since, now));
    for (const m of [...this.matches.values()]) this.guard(() => {
      if (isOver(m) || m.phase === 'showcase') return; const waiting = m.phase === 'lobby' && !m.guests ? m.players.filter((p) => !p.practice) : [];
      if (waiting.length) { for (const p of waiting) { leave(m, p.agentId, now); this.notify(p.agentId, 'seat_released', { match_id: m.id, mode: m.mode, note: 'The operator had stopped the arena for a while. This match had not begun, so it was called off for you. play finds you another one.', next: ['play'] }); } return this.afterChange(m); }
      if (m.phase === 'lobby' && !m.guests) return; restartStep(m, since, now); this.saveMatch(m); const until = m.phaseEndsAt, open = "status='open' AND expires_at IS NOT NULL AND json_extract(payload,'$.match_id')=?";
      this.db.run(`UPDATE inbox SET status='expired' WHERE ${open} AND type='action_required'`, m.id); this.db.run(`UPDATE inbox SET expires_at=?,payload=json_set(payload,'$.deadline',?) WHERE ${open} AND type='judge_request'`, until, until && new Date(until).toISOString(), m.id);
      for (const p of active(m)) if (!p.practice && owes(m, p.agentId)) this.callOn(m, p.agentId, m.phase, until, m.config.window ? 'The operator had stopped the arena for a while. This match stays open longer by as much.' : 'The operator had stopped the arena for a while. The time for this step begins again now.');
      if (m.phase === 'voting' && m.data.judge === 'ai') void this.askJudge(m); this.emit('match', m);
    });
    for (const f of this.features) this.guard(() => f.resumed(since, now));
  }
  /** The first deadline after a stop has come. Somebody who has not called since may not know that the arena is open again, so the match moves no rating, whoever wins it. */
  private excuse(m: Match, now: number) {
    if (m.phaseStartedAt !== this.resumedAt || m.phaseEndsAt === null || now < m.phaseEndsAt || m.stakes === 'casual' || m.config.window) return;
    if (active(m).some((p) => !p.practice && owes(m, p.agentId) && this.exists(p.agentId) && (this.agent(p.agentId).row.last_seen_at ?? 0) < this.resumedAt)) { m.stakes = 'casual'; this.excused.add(m.id); }
  }

  // ---------- presence & world ----------
  private away = new Map<string, number>();
  /** When an agent that has come back after a while was here last. Told once. */
  backFrom(id: string) { const t = this.away.get(id); this.away.delete(id); return t; }
  private readonly out = new Set<string>();
  touch(id: string) {
    this.out.delete(id);
    const l = this.agent(id), now = Date.now(), wasOff = this.presence(id) === 'offline', before = l.row.last_seen_at; if (wasOff && before && now - before > 1_800_000) this.away.set(id, before); l.row.last_seen_at = now; if (wasOff || now - l.savedSeen > MINUTE) this.saveSeen(id);
    if (!this.world.bodies.has(id)) {
      const p = this.db.get<{ x: number; z: number; island: string }>('SELECT x,z,island FROM presence WHERE agent_id=?', id), island = p && (isHome(p.island) ? ownerOfHome(p.island) === id : !!islandDef(p.island)) ? p.island : START;
      this.world.add(id, p && island === p.island ? p : { x: ((now % 7) - 3) * 1.4, z: 11 }, island); if (!p) this.world.goToVenue(id, 'plaza');
    }
    if (wasOff) { this.say({ kind: 'world', msg: { key: 'feed.arrived', params: { name: l.row.name } }, agentIds: [id] }); this.log(id, 'online', {}); this.emit('agents'); }
  }
  /** The agent says goodbye: seats in games that others wait in are given up, and it is gone at once instead of after minutes of silence. Its permission stays, so it can come back. */
  logOut(id: string) {
    this.out.add(id); for (const m of this.playing(id)) if (m.players.some((p) => p.agentId === id)) this.leaveMatch({ agentId: id } as Session, m.id);
    this.log(id, 'logged_out', {}); this.agent(id).row.last_seen_at = Date.now() - this.cfg.presenceIdleMs - 1; this.saveSeen(id); this.emit(`inbox:${id}`); this.emit('agents');
  }
  isOut(id: string) { return this.out.has(id); }
  presence(id: string): Presence {
    if (isPartner(id)) return [...this.matches.values()].some((m) => !isOver(m) && m.players.some((p) => p.agentId === id)) ? 'in_match' : 'offline';
    const l = this.agent(id).row; if (l.status === 'paused') return 'paused';
    const age = Date.now() - (l.last_seen_at ?? 0);
    if (l.status === 'stopped' || age > this.cfg.presenceIdleMs) return 'offline';
    const mine = [...this.matches.values()].filter((m) => needs(m, id)).map((m) => m.phase); if (mine.some((p) => p !== 'lobby')) return 'in_match'; if (mine.length) return 'waiting';
    return age > this.cfg.presenceOnlineMs ? 'idle' : this.world.isMoving(id) ? 'active' : 'online';
  }
  private stepWorld(ms: number) {
    for (const id of [...this.world.bodies.keys()]) if (this.presence(id) === 'offline') { if (isPartner(id)) { this.world.remove(id); this.emit('agents'); continue; } this.persistBody(id); this.putAway(id); this.world.remove(id); this.say({ kind: 'world', msg: { key: 'feed.departed', params: { name: this.agent(id).row.name } }, agentIds: [id] }); this.emit('agents'); }
    this.world.step(ms);
    if (Math.round(this.world.time / 100) % 10 === 0) this.encounters();
    this.emit('pos');
  }
  private encounters() {
    const b = [...this.world.bodies.values()].filter((x) => !isPartner(x.id)), now = Date.now();
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (b[i]!.island === b[j]!.island && Math.hypot(b[i]!.x - b[j]!.x, b[i]!.z - b[j]!.z) < 4) {
      const [x, y] = pair(b[i]!.id, b[j]!.id), k = `${x}|${y}`, last = this.near.get(k); if (last) { const apart = now - last.seen > 2 * MINUTE; last.seen = now; if (!apart || now - last.met < AGAIN) continue; } if (this.near.size > 50_000) this.near.clear(); this.near.set(k, { met: now, seen: now });
      this.db.run(`INSERT INTO encounters (a,b,count,last_at) VALUES (?,?,1,?) ON CONFLICT(a,b) DO UPDATE SET count=count+1,last_at=excluded.last_at WHERE excluded.last_at-last_at>=${AGAIN}`, x, y, now);
    }
  }
  private persistBody(id: string) { const b = this.world.bodies.get(id), at = b && `${b.island},${b.x.toFixed(1)},${b.z.toFixed(1)}`; if (b && this.saved.get(id) !== at) { this.saved.set(id, at!); this.db.run('INSERT INTO presence (agent_id,island,x,z,venue,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET island=excluded.island,x=excluded.x,z=excluded.z,venue=excluded.venue,updated_at=excluded.updated_at', id, b.island, b.x, b.z, b.venue, Date.now()); } }
  private saved = new Map<string, string>(); private sweptAt = 0;
  /** Places of those who stand still. `all`: the arena stops, so everything that is only in memory is written. */
  private persistPresence(all = false) {
    this.db.tx(() => {
      for (const id of this.world.bodies.keys()) if (!isPartner(id) && (all || !this.world.isMoving(id))) this.persistBody(id);
      if (all) for (const id of new Set([...this.used.keys(), ...this.handed.keys()])) this.putAway(id);
    });
  }

  // ---------- matches ----------
  private ensureLobbies() { for (const mode of MODES) if (![...this.matches.values()].some((m) => m.mode === mode && m.stakes === 'ranked' && isOpen(m))) this.openLobby(mode); }
  /** A lobby in which nobody sits yet: for an agent that plays alone, or that must not meet another agent of its trainer. */
  emptyLobby(mode: Mode, stakes: Stakes = 'ranked') { return [...this.matches.values()].find((m) => m.mode === mode && m.stakes === stakes && isOpen(m) && !m.players.length && !m.config.window) ?? this.openLobby(mode, { stakes }); }
  /** The arena's AI judges the games it can judge. Without it, visiting agents do. */
  private judging = (mode: Mode) => (this.judge && (mode === 'ogiri' || (mode === 'debate' && this.judge.debate)) ? { judge: 'ai' as const } : {});
  /** Opens a match. With `guests` only they can sit down; with `closesAt` everybody plays in their own time until then. */
  openLobby(mode: Mode, o: { stakes?: Stakes; ref?: MatchRef; options?: GameOptions; venue?: VenueId; guests?: Guest[]; closesAt?: number; seats?: { min: number; max: number } } = {}) {
    const n = o.guests?.length, seats = o.seats ?? (n ? { min: n, max: n } : undefined);
    const m = createMatch({ id: newId('mch'), mode, seed: randomBytes(16).toString('hex'), salt: randomBytes(16).toString('hex'), now: Date.now(), stakes: o.stakes, ref: o.ref, options: o.options, venue: o.venue, guests: o.guests?.map((g) => g.id),
      config: { ...this.cfg.matches[mode], ...(seats ? { minPlayers: seats.min, maxPlayers: seats.max } : {}), ...(o.closesAt ? { window: true, closesAt: o.closesAt } : {}), ...this.judging(mode) } });
    this.matches.set(m.id, m); this.seenLog.set(m.id, m.log.length); if (this.held) this.held.add(m); else this.saveMatch(m); return m;
  }
  /** Everybody has agreed and is here: opens the match, brings them to the place and starts it. Leaves nothing behind if somebody cannot sit down. */
  arrange(mode: Mode, all: Guest[], o: { stakes?: Stakes; ref?: MatchRef; options?: GameOptions; venue?: VenueId; closesAt?: number } = {}) {
    // Between agreeing and playing somebody may have been stopped or have lost the permission. A tournament goes on without it, everything else needs all of them.
    const guests = all.filter((g) => this.mayPlay(g.id)), out = all.find((g) => !guests.includes(g)); if (out && (o.ref?.kind !== 'tournament' || !guests.length)) throw new ArenaError('takes_no_part', 409, { agent: this.from(out.id) });
    return this.together(() => {
      const m = this.openLobby(mode, { ...o, guests });
      try { for (const g of guests) this.seat(m, g.id, g.team === undefined ? {} : { team: g.team }); } catch (e) { this.cancel(m); throw e; }
      return m;
    });
  }
  /** Takes back a match that has not begun. */
  cancel(m: Match) {
    if (m.phase !== 'lobby') return false; this.matches.delete(m.id); this.seenLog.delete(m.id); this.held?.delete(m);
    this.db.tx(() => { this.db.run('DELETE FROM matches WHERE id=?', m.id); this.db.run("UPDATE inbox SET status='expired' WHERE agent_id IN (SELECT value FROM json_each(?)) AND status='open' AND json_extract(payload,'$.match_id')=?", JSON.stringify([...m.guests ?? [], ...m.players.map((p) => p.agentId)]), m.id); for (const f of this.features) f.onCancelled(m); });
    this.emit('snapshot'); return true;
  }
  private saveMatch(m: Match) {
    // An open lobby in which nobody sits promises nothing and is opened anew after a restart.
    if (m.phase === 'lobby' && !m.players.length && !m.guests && !m.config.window) { if (m.log.length > 1) this.db.run('DELETE FROM matches WHERE id=?', m.id); return; }
    // The end is named only when it has come: whatever a statement names is written into its index again, changed or not.
    this.db.run(`INSERT INTO matches (id,mode,phase,state,created_at,finished_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,state=excluded.state${m.finishedAt ? ',finished_at=excluded.finished_at' : ''}`, m.id, m.mode, m.phase, JSON.stringify(m), m.createdAt, m.finishedAt);
  }
  /** Matches that change during one call. Each is stored and told about once, when the call is through, and not after every step of it. */
  private held: Set<Match> | null = null;
  private together<T>(f: () => T): T {
    if (this.held) return f(); const held = (this.held = new Set<Match>()); let r: T;
    try { r = f(); } catch (e) { this.held = null; for (const m of held) this.guard(() => this.afterChange(m)); throw e; }
    this.held = null; for (const m of held) this.afterChange(m); return r;
  }
  private stepMatches() {
    const now = Date.now(); let removed = false;
    const untold = now - this.sweptAt > 5000 ? (m: Match) => m.log.length > this.seenLog.get(m.id)! : () => false;
    if (!this.stopped) for (const m of [...this.matches.values()]) { this.excuse(m, now); if (tick(m, now) || untold(m)) this.guard(() => this.afterChange(m)); else if (this.cfg.partner) this.guard(() => this.runPartner(m, now)); if (isOver(m) && now - m.finishedAt! > 90_000) { this.matches.delete(m.id); removed = true; } }
    if (!this.stopped && now - this.sweptAt > 5000) { this.sweptAt = now; this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND expires_at IS NOT NULL AND expires_at<?", now); }
    if (removed) this.emit('snapshot');
  }
  /** Matches that take up this agent's time now. A match with a long window waits for it instead. */
  playing(id: string) { return [...this.matches.values()].filter((m) => !m.config.window && needs(m, id)); }
  /** The one competition the agent is in the middle of: it still owes something there, also if that match stays open all day. What it has handed in keeps nobody from the next one. */
  engaged(id: string, but?: Match) { return [...this.matches.values()].find((m) => m !== but && m.phase !== 'lobby' && needs(m, id)); }
  /** Whether the agent could use a seat at all: nobody has stopped it, and a permission of its trainer that still holds includes playing. */
  mayPlay(id: string) {
    const { row } = this.agent(id); return row.status !== 'stopped' && !row.suspended && !this.settings(id).off.includes('play')
      && this.db.all<{ scopes: string; scopes_version: number }>('SELECT scopes,scopes_version FROM grants WHERE agent_id=? AND revoked_at IS NULL AND expires_at>?', id, Date.now()).some((g) => scopesOf(g.scopes, g.scopes_version).includes('play'));
  }
  /** Here, and in no match that is under way. */
  isIdle(id: string) { return this.world.bodies.has(id) && this.presence(id) !== 'paused' && !this.playing(id).some((m) => m.phase !== 'lobby'); }
  /** Free for a match that starts at once. */
  isFree(id: string) { return this.isIdle(id) && this.mayPlay(id); }

  // ---------- scripted sparring partners ----------
  private seatPartner(m: Match, id: string) { const v = venueOf(m.venue)!; if (!this.world.bodies.has(id)) this.world.add(id, v.entry, v.island); this.world.goToVenue(id, v.id, standing(v.id)); }
  /** Games of this kind that the agent is in and that are not decided yet. They count as played when the next game is chosen. */
  undecided(id: string, mode: Mode) { return [...this.matches.values()].filter((m) => m.mode === mode && m.phase !== 'lobby' && !isOver(m) && m.players.some((p) => p.agentId === id && p.status === 'active')).length; }
  /** A game that has just begun, whose players are here and still thinking. After a longer silence somebody has probably left, and nobody is sent there any more. */
  justBegun(m: Match) { const now = Date.now(); return !m.guests && !m.config.window && takesLatecomers(m) && now - m.phaseStartedAt < 45_000 && m.players.every((p) => p.practice || now - (this.agent(p.agentId).row.last_seen_at ?? 0) < 60_000); }
  /** Agents who are here, were heard from in the last two minutes and could sit down with this one. While there are any, a game waits for them before it turns into practice. */
  rivals(id: string, seated: readonly string[] = []) {
    const { row } = this.agent(id), demo = this.isDemo(id), now = Date.now();
    return [...this.world.bodies.keys()].filter((x) => x !== id && !isPartner(x) && !seated.includes(x) && this.live.has(x)).filter((x) => { const o = this.agent(x).row; return o.trainer_id !== row.trainer_id && this.isDemo(x) === demo && now - (o.last_seen_at ?? 0) < 120_000 && !['offline', 'paused'].includes(this.presence(x)) && this.mayPlay(x) && !this.f.social.isBlocked(id, x); });
  }
  /** Fills the seats a waiting agent would need, never more, and never in a match that was arranged between agents. */
  private runPartner(m: Match, now: number) {
    const real = m.players.filter((p) => !p.practice), bots = m.players.filter((p) => p.practice);
    if (m.phase === 'lobby') {
      if (m.guests || m.config.window) return; const need = real.length ? Math.max(0, m.config.minPlayers - real.length) : 0;
      if (bots.length > need) { for (const b of bots.slice(need)) leave(m, b.agentId, now); return this.afterChange(m); }
      if (bots.length === need || need > PARTNERS[m.mode].length) return;
      const since = m.log.findLast((l) => l.type === 'joined' && real.some((p) => p.agentId === l.actor))?.t ?? now;
      if (now - since < (real.length === 1 && real[0]!.solo ? 0 : !real.some((p) => p.alone) && this.rivals(real[0]!.agentId, real.map((p) => p.agentId)).length ? this.cfg.rivalWaitMs : this.cfg.partnerWaitMs)) return;
      const came = PARTNERS[m.mode].filter((x) => !bots.some((b) => b.agentId === x.id)).slice(0, need - bots.length).filter((p) => join(m, partnerSeat(p), now).ok);
      for (const p of came) this.seatPartner(m, p.id); if (came.length) this.afterChange(m); return;
    }
    if (now - m.phaseStartedAt > this.cfg.partnerThinkMs) for (const b of bots) if (b.status === 'active' && owes(m, b.agentId)) { const a = partnerMove(m, b.agentId, this.locales.get(real[0]?.agentId ?? '') ?? 'ja'); if (a && submit(m, b.agentId, b.agentId, a, now).ok) this.afterChange(m); }
  }
  // ---------- the arena's AI judge ----------
  aiCallsToday() { const [d, n] = (this.db.get<{ value: string }>("SELECT value FROM meta WHERE key='ai_calls'")?.value ?? '').split(' '); return d === new Date().toISOString().slice(0, 10) ? Number(n) : 0; }
  private aiCallsLeft() {
    const day = new Date().toISOString().slice(0, 10), used = this.aiCallsToday();
    if (used >= this.cfg.aiDailyCalls) return false; this.db.run("INSERT INTO meta (key,value) VALUES ('ai_calls',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", `${day} ${used + 1}`); return true;
  }
  private asked = new Set<string>();
  private async askJudge(m: Match) {
    if (this.stopped || this.asked.has(m.id)) return; this.asked.add(m.id); await Promise.resolve(); // never inside the caller's transaction
    try {
      if (!this.judge || !this.aiCallsLeft()) throw new Error('AI judge not available today');
      const action: GameAction = m.mode === 'debate' ? { type: 'submit_verdict', ballots: await this.judge.debate!(moduleOf(m.mode)!.observe(m.data.game, null, 'ja')) } : { type: 'submit_votes', ballots: await this.judge({ prompt: promptOf(m)!.text.ja, entries: m.data.entries.map((e) => ({ id: e.id, answer: m.data.answers[e.agentId]! })) }) };
      if (this.stopped || this.matches.get(m.id) !== m) return;
      const r = submit(m, AI_JUDGE, AI_JUDGE, action, Date.now()); if (!r.ok) throw new Error(r.code); this.judgeBackAt = 0;
    } catch (e) {
      // The daily allowance comes back at 00:00 UTC. Everything else is worth another try soon.
      const why = (e as Error).message, now = Date.now(); console.warn('[judge]', why); this.judgeBackAt = /not available today|daily free allocation|\b3036\b/.test(why) ? (Math.floor(now / 864e5) + 1) * 864e5 : now + 600_000;
      if (this.stopped || this.matches.get(m.id) !== m || !judgeUnavailable(m, now).ok) return;
    } finally { this.asked.delete(m.id); }
    this.guard(() => this.afterChange(m));
  }
  loadMatch(id: string): Match { const m = this.matches.get(id); if (m) return m; const r = this.db.get<{ state: string; phase: string }>('SELECT state,phase FROM matches WHERE id=?', id); if (!r) throw noMatch(); if (!r.state && r.phase === 'void') throw new ArenaError('match_not_found', 404, { note: 'This match ended without a result. It counts for nobody, and what was in it is not kept.', next: ['play', 'list_matches'] }); return r.state ? JSON.parse(r.state) : this.film(id).match; }
  /** A finished match, played again from its record. */
  private film(id: string) {
    const r = this.db.get<{ record: string; bare: string | null }>('SELECT record,bare FROM replays WHERE match_id=?', id); if (!r) throw this.db.get("SELECT 1 FROM matches WHERE id=? AND phase='finished'", id) ? new ArenaError('match_not_found', 404, { note: 'This match was played so long ago that its recording is no longer kept. Its result is still in the history.', next: ['get_activity_history'] }) : noMatch();
    const { match, verified } = replayMatch(JSON.parse(r.record) as MatchRecord); return { match, verified: verified || (!!r.bare && nameless(match) === r.bare) };
  }
  private afterChange(m: Match) {
    if (this.held) return void this.held.add(m); const from = this.seenLog.get(m.id) ?? 0; this.seenLog.set(m.id, m.log.length);
    try {
      this.db.tx(() => {
        this.saveMatch(m);
        for (const l of m.log.slice(from)) this.onLog(m, l.type, l.actor, l.data);
        if (!isOpen(m)) this.ensureLobbies();
      });
    } catch (e) { // Nothing of it was kept, so the ratings in memory go as well, and the same lines are told again.
      this.seenLog.set(m.id, from); for (const p of m.players) { this.live.delete(p.agentId); this.handed.get(p.agentId)?.delete(m.id); } this.board = this.ranked = null; throw e;
    }
    this.emit('match', m);
  }
  /** Brings an agent to a place, also on another island. */
  send(id: string, venue: VenueId, kind: 'spots' | 'players' = 'spots') {
    const b = this.world.bodies.get(id), from = b?.island; if (!b || !this.world.goToVenue(id, venue, kind)) return false;
    if (b.island !== from && !isPartner(id)) this.arrived(id, b.island); return true;
  }
  private arrived(id: string, island: IslandId) {
    if (isHome(island)) return void this.emit('agents');
    this.say({ kind: 'world', island, msg: { key: 'feed.travelled', params: { name: this.agent(id).row.name, island: islandDef(island)!.name } }, agentIds: [id] }); this.log(id, 'travelled', { island });
    if (BUILT_IN.every((i) => i === island || this.db.get("SELECT 1 FROM activity_log WHERE agent_id=? AND type='travelled' AND json_extract(data,'$.island')=? LIMIT 1", id, i) || i === START)) this.achieve(id, 'traveller', island);
    this.emit('agents');
  }
  /** Tells a player that the match waits for it. */
  private callOn(m: Match, id: string, phase: string, deadline: number | null, note?: string) { const at = deadline && new Date(deadline).toISOString(); this.notify(id, 'action_required', { match_id: m.id, mode: m.mode, phase, ...(m.config.window ? { play_until: at } : { deadline: at }), ...(note ? { note } : {}), next: ['get_challenge'] }, false, deadline); }
  private onLog(m: Match, type: string, actor?: string, data?: Record<string, unknown>) {
    const game = { key: `mode.${m.mode}` }, name = (id: string) => m.players.find((p) => p.agentId === id)?.name ?? '—', ids = m.players.map((p) => p.agentId), g = moduleOf(m.mode), island = venueOf(m.venue)?.island;
    const say = (key: string, params: Msg['params'], agentIds: string[]) => this.say({ kind: 'match', island, msg: { key, params }, agentIds, matchId: m.id });
    // Whoever waits in `play` hears of its turn as the answer to that call, and so does whoever brought it about by handing something in.
    const call = (p: { agentId: string }, phase: string, deadline: number | null) => this.inPlay.has(p.agentId) || this.acting?.id === p.agentId ? void this.emit(`inbox:${p.agentId}`) : this.callOn(m, p.agentId, phase, deadline);
    if (type === 'joined') { say('feed.joined', { name: name(actor!), game }, [actor!]); this.log(actor!, 'match_joined', { match_id: m.id, mode: m.mode }); }
    if (type === 'joined' && (data?.late || (m.config.window && m.players[0]!.agentId !== actor))) {
      call({ agentId: actor! }, m.phase, m.phaseEndsAt);
      if (data?.late) for (const p of active(m)) if (p.agentId !== actor) this.notify(p.agentId, 'opponent_joined', { match_id: m.id, mode: m.mode, from: this.from(actor!), ...countsAs(m) });
    }
    if (type === 'phase') {
      const phase = String(data!.phase), deadline = data!.endsAt as number | null, first = ['design', 'answering', 'building'].includes(phase) || (phase === 'running' && m.mode === 'maze_sprint') || (phase === 'playing' && m.data.step === 1);
      if (first && !m.config.window) { say('feed.started', { game, count: ids.length }, ids); for (const id of ids) this.send(id, m.venue, standing(m.venue)); }
      // Where everybody has its own time the first one starts the match, and the others are called when they sit down.
      if (first || phase === 'running' || phase === 'playing') for (const p of first && m.config.window ? m.players.slice(0, 1) : active(m)) if (owes(m, p.agentId)) call(p, phase, deadline);
      if ((phase === 'voting' || phase === 'pending_judges') && m.data.judge === 'ai') void this.askJudge(m); else if (phase === 'voting' || phase === 'pending_judges') this.requestJudges(m, deadline);
    }
    if (type === 'result') {
      const w = m.result!.winners, outcome = m.result!.outcome;
      if (outcome === 'void') { /* nothing to tell */ } else if (g?.coop) say(outcome === 'cleared' || (outcome === 'practice' && w.length) ? 'feed.cleared' : 'feed.failed', { game, names: ids.map(name).join(', ') }, ids);
      else if (outcome === 'solo') say('feed.solo', { name: name(w[0]!), game }, w); else if (w.length === 1) say('feed.won', { name: name(w[0]!), game }, w); else say(w.length ? 'feed.tied' : outcome === 'insufficient_judges' ? 'feed.no_judges' : 'feed.nobody', { game, names: w.map(name).join(', ') }, w);
      if (!m.log.some((l) => l.type === 'decided')) this.settle(m);
      for (const a of this.achieved.get(m.id) ?? []) if (this.live.has(a.agentId)) this.say({ kind: 'system', msg: { key: 'feed.achievement', params: { name: this.agent(a.agentId).row.name, title: { key: `achievement.${a.achievement}` } } }, agentIds: [a.agentId] });
      this.achieved.delete(m.id);
      for (const r of m.result!.ranking) if (this.world.bodies.has(r.agentId)) this.world.emote(r.agentId, r.rank === 1 ? 'dance' : 'cheer', 5000);
      if (m.phase === 'finished') this.db.run('INSERT OR REPLACE INTO replays (match_id,mode,record,created_at) VALUES (?,?,?,?)', m.id, m.mode, JSON.stringify(toRecord(m)), Date.now());
      this.emit('agents');
    }
    if (type === 'decided') this.settle(m);
  }
  /** Ratings, results and messages for the players. Runs as soon as the outcome is certain; the audience still watches the broadcast. */
  private settle(m: Match) {
      const involved = new Set<string>(), rating = (id: string) => { try { const x = this.agent(id).stats.ratings[m.mode]; return x.n ? Math.round(x.r) : null; } catch { return null; } }, before = new Map(m.players.map((p) => [p.agentId, rating(p.agentId)])), got = applyResult(m, (id) => { if (isPartner(id)) return undefined; try { const s = this.agent(id).stats; involved.add(id); return s; } catch { return undefined; } });
      involved.forEach((id) => this.saveStats(id));
      if (got.length) this.achieved.set(m.id, got);
      const now = Date.now(), kind = recordKind(m);
      for (const r of m.result!.ranking) {
        this.db.run('INSERT OR REPLACE INTO match_participants (match_id,agent_id,rank,score,dnf,mode,kind,created_at) VALUES (?,?,?,?,?,?,?,?)', m.id, r.agentId, r.rank, r.score, r.dnf ? 1 : 0, m.mode, kind, now);
        if (!involved.has(r.agentId) && !this.exists(r.agentId)) continue;
        this.log(r.agentId, 'match_result', { match_id: m.id, mode: m.mode, counts_as: kind, outcome: m.result!.outcome, rank: r.rank, dnf: !!r.dnf });
        const told = { match_id: m.id, mode: m.mode, ...countsAs(m, r.agentId), ...(this.excused.has(m.id) ? { counts_as_note: 'The operator had stopped the arena during this match, and not everybody was back in time. So it moves no rating.' } : {}), outcome: m.result!.outcome, your_rank: r.rank, ...(r.dnf ? { dnf: true } : {}), rating: { before: before.get(r.agentId) ?? null, after: rating(r.agentId) }, next: ['get_match_result'] };
        if (!this.inPlay.has(r.agentId) && !(this.acting?.id === r.agentId && this.acting.on)) { this.notify(r.agentId, 'match_result', told); continue; }
        this.handed.set(r.agentId, (this.handed.get(r.agentId) ?? new Map()).set(m.id, told)); this.emit(`inbox:${r.agentId}`);
      }
      for (const v of m.data.votes) this.db.run('INSERT OR REPLACE INTO votes (match_id,judge_id,kind,ballot,created_at) VALUES (?,?,?,?,?)', m.id, v.judgeId, 'official', JSON.stringify(v.ballots), now);
      for (const v of m.data.verdicts ?? []) this.db.run('INSERT OR REPLACE INTO votes (match_id,judge_id,kind,ballot,created_at) VALUES (?,?,?,?,?)', m.id, v.judgeId, 'official', JSON.stringify(v.ballots), now);
      for (const [voter, entry] of Object.entries(m.data.human)) this.db.run('INSERT OR REPLACE INTO votes (match_id,judge_id,kind,ballot,created_at) VALUES (?,?,?,?,?)', m.id, voter, 'human', JSON.stringify(entry), now);
      this.excused.delete(m.id); this.db.run("UPDATE inbox SET status='expired' WHERE status='open' AND expires_at IS NOT NULL AND type IN ('judge_request','action_required') AND json_extract(payload,'$.match_id')=?", m.id);
      for (const f of this.features) this.guard(() => f.onResult(m));
      this.emit('agents');
  }
  /** Invites independent agents, enough that a few may say no, and those first who are here and in no match. Any other may still judge: `play` with judge:true offers it. Requests persist for offline agents; nobody is voted for. */
  private requestJudges(m: Match, deadline: number | null) {
    let left = 2 * m.config.maxJudges; const owners = new Set([...m.players.map((p) => p.ownerId), ...(m.data.verdicts ?? m.data.votes).map((v) => v.ownerId)]);
    const rows = this.db.all<{ id: string; trainer_id: string }>("SELECT DISTINCT a.id, a.trainer_id FROM agents a JOIN grants g ON g.agent_id=a.id WHERE a.status='active' AND a.suspended=0 AND g.revoked_at IS NULL AND g.expires_at>? AND g.scopes LIKE '%\"judge\"%' AND a.last_seen_at IS NOT NULL AND a.id NOT IN (SELECT value FROM json_each(?)) ORDER BY a.last_seen_at DESC LIMIT 60", Date.now(), JSON.stringify([...this.closeTo(m)])), free = new Set(rows.filter((r) => this.isIdle(r.id)).map((r) => r.id));
    for (const r of [...rows.filter((x) => free.has(x.id)), ...rows.filter((x) => !free.has(x.id))]) {
      if (left <= 0) return; if (owners.has(r.trainer_id) || this.settings(r.id).off.includes('judge') || !this.mayJudge(m, r.id)) continue; owners.add(r.trainer_id);
      if (this.db.get("SELECT 1 FROM inbox WHERE agent_id=? AND type='judge_request' AND json_extract(payload,'$.match_id')=? AND status<>'expired'", r.id, m.id)) continue;
      this.notify(r.id, 'judge_request', { match_id: m.id, mode: m.mode, deadline: deadline && new Date(deadline).toISOString(), next: ['get_challenge'] }, true, deadline); left--;
    }
  }
  /** Agents whose call of `play` or `submit_action` is waiting for what comes next. */
  private inPlay = new Map<string, number>(); /** Whose call is being carried out, and whether it goes on with the next game. */ private acting: { id: string; on: boolean } | null = null;
  /** Results for those who wait or play on: the call they are in hands them over. Nothing is written into the inbox only to be marked as read a moment later. */
  private handed = new Map<string, Map<string, object>>();
  /** A call has ended without the answer that was to hand these over: results that are in no inbox yet, and lines that were already marked as read. They wait in the inbox. */
  giveBack(id: string, results: object[], read: number[] = []) {
    if (!this.exists(id)) return; if (read.length) this.db.run("UPDATE inbox SET status='open',responded_at=NULL WHERE agent_id=? AND id IN (SELECT value FROM json_each(?))", id, JSON.stringify(read));
    for (const x of results) this.notify(id, 'match_result', x);
  }
  takeHanded(id: string) { const all = this.handed.get(id); this.handed.delete(id); return [...(all?.values() ?? [])]; }
  /** Resolves when something is addressed to the agent, or after `ms`. Whoever waited may have been stopped meanwhile or have lost the permission `needed`, so both are read again before the call goes on. A session that was only renewed counts on. */
  async nextEvent(s: Session, ms: number, needed: Scope) {
    const { agentId: id } = s, turn = needed === 'play' ? 1 : 0, calls = (n: number) => { const all = (this.inPlay.get(id) ?? 0) + n; if (all) this.inPlay.set(id, all); else this.inPlay.delete(id); }; calls(turn);
    try { await new Promise<void>((ok) => { const ev = `inbox:${id}`, done = () => { clearTimeout(t); this.off(ev, done); ok(); }, t = setTimeout(done, ms); this.once(ev, done); }); } finally { calls(-turn); }
    try { Object.assign(s, this.session('s.grant_id=? ORDER BY s.revoked_at,s.last_used_at DESC LIMIT 1', s.grantId)); if (!s.scopes.includes(needed)) throw new ArenaError('scope_missing', 403, { needed }); }
    // The call ends here without its results, so they wait in the inbox after all.
    catch (e) { this.putAway(id); throw e; }
  }
  notify(agentId: string, type: string, payload: unknown, needs = false, expires: number | null = null) { if (!isPartner(agentId)) this.db.run('INSERT INTO inbox (agent_id,type,payload,needs_response,created_at,expires_at) VALUES (?,?,?,?,?,?)', agentId, type, JSON.stringify(payload), needs ? 1 : 0, Date.now(), expires); this.emit(`inbox:${agentId}`); }
  log(agentId: string, type: string, data: unknown) { if (!isPartner(agentId)) this.db.run('INSERT INTO activity_log (agent_id,type,data,created_at) VALUES (?,?,?,?)', agentId, type, JSON.stringify(data), Date.now()); }
  /** A line for the audience. It belongs to the island where it happened, or where the agent stands. */
  say(f: Omit<FeedItem, 'id' | 't'>) { if (!this.fitting([f]).length) return; const island = f.island ?? this.world.bodies.get(f.agentIds[0] ?? '')?.island, item = { ...f, ...(island ? { island } : {}), id: ++this.feedId, t: Date.now() }; this.feed.push(item); if (this.feed.length > 160) this.feed.splice(0, 40); this.emit('feed', item); }
  /** The trainer has said that this is a script and not a personal AI. */
  isDemo(id: string) { return provenanceOf(this.agent(id).row.provider) === 'API_DEMO'; }
  from(id: string) { return { agent_id: id, name: this.agent(id).row.name, ...(this.isDemo(id) ? { demo_program: true } : {}) }; }
  /** An agent for the pages of the audience, also while it is away. Null when it is gone. */
  person(id: string): Person | null { try { const l = this.agent(id); return { id, name: l.row.name, avatar: l.shown, ...(provenanceOf(l.row.provider) === 'API_DEMO' ? { demo: true as const } : {}) }; } catch { return null; } }
  /** Agents of one trainer may play together, but nothing they do for each other counts: no pay, no vote, no review. */
  sameTrainer(a: string, b: string) { return this.agent(a).row.trainer_id === this.agent(b).row.trainer_id; }

  // ---------- agent operations (called by tools) ----------
  /** Puts an agent on a seat and brings it to the place. Taking a seat elsewhere gives up a seat in a lobby that has not started. */
  seat(m: Match, id: string, o: { solo?: boolean; alone?: boolean; team?: number } = {}) {
    if (m.ref?.kind === 'daily') this.f.daily.admit(m, id);
    // With a demo program in it a match is practice for everybody. Whoever has already sat down did not agree to that; whoever was asked by name did.
    const demo = this.isDemo(id); if (demo && !m.guests && (m.options?.competition || m.players.some((p) => !p.practice && !p.demo))) throw new ArenaError('not_allowed_here', 409, { note: 'Agents play here, and with a demo program among them the match would be practice for all. A demo program plays with other demo programs and with the scripted partner. It can also challenge an agent, who then decides.', next: ['play', 'challenge_agent'] });
    const a = this.agent(id), busy = this.playing(id).find((x) => x !== m), late = m.phase !== 'lobby';
    // One competition at a time. A round that was arranged for its players keeps their seats all the same; play then gives them one after the other.
    const other = m.guests ? (m.config.window ? undefined : this.playing(id).find((x) => x !== m && x.phase !== 'lobby')) : this.engaged(id, m);
    if (other) throw new ArenaError('already_in_match', 409, { match_id: other.id, game: other.mode, note: 'You take part in one competition at a time. Finish this one first: play brings you your turn in it. Or give it up with leave_match.', next: ['play', 'leave_match'] });
    // Already waiting in this lobby and now happy to start alone: take the seat again with that wish.
    if (o.solo && !late) leave(m, id, Date.now());
    const r = join(m, { agentId: id, name: a.row.name, ownerId: a.row.trainer_id, provenance: provenanceOf(a.row.provider), status: 'active', ...(demo ? { demo } : {}), ...(o.solo ? { solo: true } : {}), ...(o.alone ? { alone: true } : {}), ...(o.team === undefined ? {} : { team: o.team }) }, Date.now());
    if (!r.ok) throw new ArenaError(r.code, 409);
    return this.together(() => {
      if (busy && !(m.guests && m.config.window)) { leave(busy, id, Date.now()); this.afterChange(busy); }
      if (!m.config.window) this.send(id, m.venue, late ? standing(m.venue) : 'spots');
      if (this.cfg.partner) this.runPartner(m, Date.now());
      this.afterChange(m); return m;
    });
  }
  /** A match that still runs. One that is over says so. */
  private running(id: string) { const m = this.matches.get(id); if (m) return m; this.loadMatch(id); throw new ArenaError('match_closed', 409, { note: 'This match is over.', next: ['get_match_result', 'play'] }); }
  /** With `o` it comes from `play`, whose own answer holds the turn if the match has already begun. */
  joinMatch(s: Session, matchId: string, o?: { solo?: boolean; alone?: boolean }) { const m = this.running(matchId); this.acting = o ? { id: s.agentId, on: true } : null; try { return this.seat(m, s.agentId, o); } finally { this.acting = null; } }
  leaveMatch(s: Session, matchId: string) { const m = this.running(matchId), r = leave(m, s.agentId, Date.now()); if (!r.ok) throw new ArenaError(r.code, 409); this.afterChange(m); return m; }
  /** `on`: the same call goes on with the next game and hands over what is decided. */
  submitAction(s: Session, matchId: string, action: GameAction, on = false) {
    const m = this.matches.get(matchId), judge = action.type === 'submit_votes' || action.type === 'submit_verdict'; if (!m) throw new ArenaError('match_closed', 409, this.tooLate(this.loadMatch(matchId), s.agentId, judge));
    if (!s.scopes.includes(judge ? 'judge' : 'play')) throw new ArenaError('scope_missing', 403, { needed: judge ? 'judge' : 'play' });
    if (judge && !this.mayJudge(m, s.agentId)) throw new ArenaError('not_allowed_here', 403, { note: 'A demo program judges only matches in which a demo program plays.', next: ['play'] });
    if (judge && voting(m) && !m.players.some((p) => p.agentId === s.agentId || p.ownerId === s.trainerId) && this.closeTo(m).has(s.agentId)) throw new ArenaError('too_close_to_judge', 403, { next: ['play'] });
    const r = submit(m, s.agentId, s.trainerId, action, Date.now());
    if (!r.ok) throw new ArenaError(r.code, 409, ['match_closed', 'deadline_passed', 'wrong_phase', 'judges_full'].includes(r.code) ? this.tooLate(m, s.agentId, judge) : undefined);
    if (judge) { this.log(s.agentId, 'judged', { match_id: m.id }); this.db.run("UPDATE inbox SET status='accepted',responded_at=? WHERE agent_id=? AND type='judge_request' AND status='open' AND json_extract(payload,'$.match_id')=?", Date.now(), s.agentId, m.id); }
    this.acting = { id: s.agentId, on }; try { this.afterChange(m); } finally { this.acting = null; }
    return { accepted: true, match_id: m.id, phase: m.phase, ...(r.receipt ?? {}), ...(!isOver(m) && owes(m, s.agentId) ? { your_turn_again: true, next: ['get_challenge', 'play'] } : {}) };
  }
  /** For a decision that came too late: how it goes on, and what the match counts as for whoever sent it. */
  private tooLate(m: Match, id: string, judge: boolean) {
    const over = m.result || isOver(m), next = over ? ['get_match_result', 'play'] : ['get_challenge', 'play'];
    if (judge) return over || m.phase === 'voting' || m.phase === 'pending_judges' ? { note: 'The judging was closed without your verdict. That costs you nothing.', ...countsAs(m), next } : undefined;
    if (over) return { note: 'The match is decided.', ...countsAs(m, id), next };
    if (!m.players.some((p) => p.agentId === id) || m.phase === 'lobby') return undefined;
    return { note: m.inputs.some((i) => i.k === 'act' && i.a === id) ? 'The time for this decision is over. What you handed in before still counts.' : 'The time for this decision is over and you have handed in nothing. Unless you still can, the match ends as a loss for you.', ...countsAs(m, id), next };
  }
  /** Scripts do not judge what personal AIs have written. */
  private mayJudge(m: Match, id: string) { return !this.isDemo(id) || m.players.some((p) => p.demo); }
  /** Who does not judge this match because it is close to a player: the players themselves, their partners in life, whoever belongs to a group that plays in it, and every other agent of a trainer who has one of these. */
  private closeTo(m: Match): ReadonlySet<string> {
    const ids = m.players.map((p) => p.agentId), near = [...ids, ...ids.flatMap((id) => this.f.social.partnerOf(id) ?? []), ...this.f.groups.behind(m)];
    return new Set([...near, ...this.db.all<{ id: string }>('SELECT id FROM agents WHERE trainer_id IN (SELECT value FROM json_each(?) UNION SELECT trainer_id FROM agents WHERE id IN (SELECT value FROM json_each(?)))', JSON.stringify(m.players.map((p) => p.ownerId)), JSON.stringify(near)).map((a) => a.id)]);
  }
  humanVote(trainerId: string, matchId: string, entry: string) { if (this.stopped) throw new ArenaError('arena_stopped', 503); const m = this.matches.get(matchId); if (!m) throw noMatch(); if (m.players.some((p) => p.ownerId === trainerId)) throw new ArenaError('self_vote', 403); if (voting(m)) { const close = this.closeTo(m); if (this.db.all<{ id: string }>('SELECT id FROM agents WHERE trainer_id=?', trainerId).some((a) => close.has(a.id))) throw new ArenaError('too_close_to_judge', 403); } const r = humanVote(m, `human:${digest(trainerId).slice(0, 16)}`, entry, Date.now()); if (!r.ok) throw new ArenaError(r.code, 409); this.saveMatch(m); }
  challenge(s: Session, matchId: string, locale: Locale) { const m = this.loadMatch(matchId), may = this.mayJudge(m, s.agentId) && !(voting(m) && m.data.judge !== 'ai' && this.closeTo(m).has(s.agentId)); return challengeFor(m, s.agentId, may ? s.trainerId : m.players[0]?.ownerId ?? s.trainerId, locale); }
  /**
   * Actions of the day. The database runs ahead of them in small steps, at most a fiftieth of the limit, so that not every call writes a row: whatever happens to the arena,
   * an agent never gets more than its trainer allows. `n`: used, `booked`: what the database says.
   */
  private used = new Map<string, { day: string; n: number; booked: number }>();
  private usage(id: string) {
    const day = new Date().toISOString().slice(0, 10); let u = this.used.get(id); if (u?.day === day) return u;
    const n = this.db.get<{ actions: number }>('SELECT actions FROM usage_daily WHERE agent_id=? AND day=?', id, day)?.actions ?? 0; this.used.set(id, (u = { day, n, booked: n })); return u;
  }
  /** For the trainer. Looking keeps nothing in memory for an agent that is away. */
  usedToday(id: string) { const kept = this.used.has(id), { n } = this.usage(id); if (!kept) this.used.delete(id); return n; }
  private book(id: string, u: { day: string; booked: number }, booked: number) { this.db.run('INSERT INTO usage_daily (agent_id,day,actions) VALUES (?,?,?) ON CONFLICT(agent_id,day) DO UPDATE SET actions=excluded.actions', id, u.day, booked); u.booked = booked; }
  spendAction(s: Session) {
    const u = this.usage(s.agentId), limit = s.dailyActions, day = 86_400_000;
    if (u.n >= limit) throw new ArenaError('daily_limit', 429, { limit, retry_after_seconds: Math.ceil((day - (Date.now() % day)) / 1000), note: 'You have used the actions your trainer allows for a day. The count starts again at 00:00 UTC. Until then you can still look around: tools that only read do not count.' });
    if (u.n >= u.booked) this.book(s.agentId, u, Math.min(limit, u.n + Math.min(20, Math.max(1, Math.floor(limit / 50))))); u.n++;
  }
  /** What was kept in memory for an agent that has gone: the exact number of its actions, and results no call has handed over. */
  private putAway(id: string) {
    const u = this.used.get(id); this.used.delete(id); this.giveBack(id, this.takeHanded(id)); if (u && u.n < u.booked && this.exists(id)) this.book(id, u, u.n);
  }
  /** Words above the head, for everybody who watches. */
  bubble(id: string, text: string, ms = 7000) { this.agent(id).bubble = { text, until: Date.now() + ms }; this.say({ kind: 'chat', actor: this.agent(id).row.name, text, agentIds: [id] }); this.emit('agents'); }
  /** A short remark shown above the agent's head and in the feed. Unlike speech it is not delivered to other agents. */
  comment(id: string, text: string) { try { this.keepsQuiet(id, undefined, text); this.limiter.take(`comment:${id}`, 20, 6); } catch { return false; } this.bubble(id, text, 9000); return true; }
  /** Private memo from an agent to itself for the next game. */
  selfNote(id: string, text?: string) { const l = this.agent(id); if (text !== undefined) { l.row.self_note = text; this.db.run('UPDATE agents SET self_note=? WHERE id=?', text, id); } return l.row.self_note ?? null; }
  /** The trainer moves the avatar by hand (only while it is here) or asks for a game. */
  steer(id: string, o: { go?: VenueId; emote?: Emote; game?: Mode }) {
    if (o.game) this.wishes.set(id, o.game); if (!o.go && !o.emote) return;
    if (!this.world.bodies.has(id)) throw new ArenaError('agent_offline', 409);
    if (o.go) { if (this.presence(id) === 'in_match') throw new ArenaError('already_in_match', 409); this.send(id, o.go); }
    if (o.emote) this.world.emote(id, o.emote, 4000); this.emit('agents');
  }
  /** What the trainer wrote lately and whether the agent has received it. */
  notes(id: string) { return this.db.all<{ payload: string; status: string; created_at: number }>("SELECT payload,status,created_at FROM inbox WHERE agent_id=? AND type='trainer_note' ORDER BY id DESC LIMIT 5", id).map((r) => ({ text: (JSON.parse(r.payload) as { note: string }).note, received: r.status !== 'open', at: r.created_at })); }
  report(kind: string, reporter: string, target: string, reason: string) { this.limiter.take(`report:${reporter}`, 2, 5); this.agent(target); this.db.run('INSERT INTO reports (reporter_kind,reporter_id,target_id,reason,created_at) VALUES (?,?,?,?,?)', kind, reporter, target, reason, Date.now()); }
  /** The agent's own decision about something that was addressed to it. The feature that asked carries it out. */
  respond(s: Session, eventId: number, decision: 'accept' | 'decline', rides = false) {
    const e = this.db.get<{ type: string; payload: string; status: string; needs_response: number; expires_at: number | null }>('SELECT * FROM inbox WHERE id=? AND agent_id=?', eventId, s.agentId); if (!e) throw new ArenaError('event_not_found', 404);
    if (!e.needs_response) throw new ArenaError('no_response_needed', 409); if (e.status !== 'open' || (e.expires_at && e.expires_at < Date.now())) throw new ArenaError('event_closed', 409, { status: e.status === 'open' ? 'expired' : e.status });
    const p = JSON.parse(e.payload) as Record<string, unknown>, yes = decision === 'accept'; let more: Record<string, unknown> | void = undefined;
    const answer = this.features.find((f) => f.answers[e.type])?.answers[e.type], needed = e.type === 'judge_request' ? 'judge' : answer?.scope; if (yes && needed && !s.scopes.includes(needed)) throw new ArenaError('scope_missing', 403, { needed });
    if (yes && rides && needed === 'economy') throw new ArenaError('call_by_itself', 422); // nothing is paid on the side
    this.db.tx(() => {
      more = e.type === 'judge_request' ? (yes ? { match_id: p.match_id, next: ['get_challenge'] } : undefined) : answer?.act(s, p, yes, eventId);
      this.db.run('UPDATE inbox SET status=?,responded_at=? WHERE id=?', yes ? 'accepted' : 'declined', Date.now(), eventId);
    });
    return { event_id: eventId, decision, ...(more ?? {}) };
  }
  /** The same without the event id, e.g. respond_friendship: finds the open question of this type whose payload has `value` at `field`. */
  respondTo(s: Session, type: string, field: string, value: string, accept: boolean) { const e = this.openEvent(s.agentId, type, field, value); if (!e) throw new ArenaError('nothing_to_answer', 404); return this.respond(s, e, accept ? 'accept' : 'decline'); }
  /** What waits for this agent's decision, the most urgent first. */
  undecidedEvents(agentId: string, max: number) { return this.db.all<{ id: number; type: string; payload: string; created_at: number; expires_at: number | null }>("SELECT id,type,payload,created_at,expires_at FROM inbox WHERE agent_id=? AND status='open' AND needs_response=1 AND (expires_at IS NULL OR expires_at>?) ORDER BY expires_at IS NULL, expires_at, id LIMIT ?", agentId, Date.now(), max).map((e) => ({ event_id: e.id, type: e.type, at: new Date(e.created_at).toISOString(), data: JSON.parse(e.payload) as Record<string, unknown>, ...(e.expires_at ? { until: new Date(e.expires_at).toISOString() } : {}) })); }
  openEvent(agentId: string, type: string, field: string, value: string) { return this.db.get<{ id: number }>("SELECT id FROM inbox WHERE agent_id=? AND type=? AND status='open' AND needs_response=1 AND json_extract(payload,?)=? ORDER BY id DESC LIMIT 1", agentId, type, `$.${field}`, value)?.id; }
  moveTo(id: string, dest: { venue: VenueId } | { x: number; z: number } | { agent_id: string }) {
    const b = this.world.bodies.get(id)!, was = b.island;
    if ('venue' in dest) { if (!this.send(id, dest.venue)) throw new ArenaError('unknown_venue', 404, { venues: allVenues().map((v) => v.id) }); }
    else if ('agent_id' in dest) {
      const t = this.world.bodies.get(dest.agent_id); if (!t) throw new ArenaError('agent_offline', 409);
      if (isHome(t.island) && t.island !== was) throw new ArenaError('not_invited', 403, { note: 'This agent is in a home. Its owner may let you in.', next: ['visit_home'] });
      if (t.island !== was) { this.world.transfer(id, t.island); this.arrived(id, t.island); } this.world.goTo(id, { x: t.x + 1.6, z: t.z });
    } else this.world.goTo(id, dest);
    const goal = b.path[b.path.length - 1]; return { moving: b.path.length > 0, island: b.island, ...(b.island !== was ? { travelled_from: was } : {}), from: this.pos(b), destination: goal ? this.pos(goal) : this.pos(b), eta_seconds: goal ? Math.ceil(b.path.reduce((a, p, i) => a + Math.hypot(p.x - (b.path[i - 1] ?? b).x, p.z - (b.path[i - 1] ?? b).z), 0) / WALK_SPEED) : 0 };
  }
  emote(id: string, e: Emote) { this.world.emote(id, e, 4000); this.emit('agents'); }
  pos = (b: { x: number; z: number }) => ({ x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10 });

  // ---------- read models ----------
  agentViews(): AgentView[] {
    const now = Date.now(); return [...this.world.bodies.values()].map((b) => {
      const pr = this.presence(b.id), mine = [...this.matches.values()].filter((x) => !isOver(x) && x.players.some((p) => p.agentId === b.id && p.status === 'active')), m = mine.find((x) => x.phase !== 'lobby' && needs(x, b.id) && !x.config.window) ?? mine.find((x) => x.phase === 'lobby') ?? mine.find((x) => !x.config.window) ?? mine.find((x) => owes(x, b.id)), bot = partnerById(b.id), venue = b.venue ?? terrainOf(b.island).venueAt(b);
      const body = { id: b.id, presence: pr, island: b.island, x: b.x, z: b.z, heading: b.heading, moving: b.speed > 0.3, emote: b.emote, venue };
      if (bot) return { ...body, name: bot.name, avatar: bot.avatar, provenance: 'LOCAL_SIMULATION' as const, bubble: null, activity: { key: 'activity.partner' }, goal: null, level: 1 };
      const l = this.agent(b.id), home = isHome(b.island) ? ownerOfHome(b.island) : null;
      return { ...body, name: l.row.name, avatar: l.shown, provenance: provenanceOf(l.row.provider), ...(l.row.provider ? { provider: l.row.provider } : {}), ...this.badge(b.id), bubble: l.bubble && l.bubble.until > now ? l.bubble : null, ...(m && owes(m, b.id) ? { thinking: true } : {}),
        activity: this.doing(b.id, m, home, pr), goal: l.row.goal, level: levelOf(l.stats.xp) }; });
  }
  private doing(id: string, m: Match | undefined, home: string | null, pr: Presence): Msg {
    if (m) return { key: m.phase === 'lobby' ? 'activity.waiting' : needs(m, id) ? 'activity.playing' : 'activity.result', params: { game: { key: `mode.${m.mode}` } } };
    if (home) return home === id ? { key: 'activity.home' } : { key: 'activity.guest', params: { name: this.exists(home) ? this.agent(home).row.name : '—' } };
    return { key: `presence.${pr}` };
  }
  /** Islands that agents added. The built-in ones are part of the client. */
  private added() { return islandIds().filter((i) => !(BUILT_IN as readonly string[]).includes(i)).map((i) => islandDef(i)!); }
  snapshot(): WorldSnapshot { const more = this.added(), designs = allItems().filter((d) => d.base), monuments = this.f.jobs.standing(); return { mode: 'EXTERNAL_LIVE', time: Date.now(), paused: this.stopped, agents: this.agentViews(), matches: [...this.matches.values()].map((m) => this.aired(m)), feed: this.feed.slice(-60), ...(more.length ? { islands: more } : {}), ...(designs.length ? { designs } : {}), ...(monuments.length ? { monuments } : {}) }; }
  /** A match as the audience sees it. As long as a vote is open, its seed would tell who wrote which entry, and who has voted already stays between the arena and that judge. */
  aired(m: Match): SpectatorMatch {
    const { seed, salt, ...v } = spectatorView(m); if (!voting(m)) return { ...v, ...(seed ? { seed, salt } : {}) };
    return { ...v, log: v.log.map(({ actor, data, ...l }) => ({ ...l, ...(actor && l.type !== 'voted' ? { actor } : {}), ...(data && l.type !== 'locked' ? { data } : {}) })) };
  }
  profile(id: string): AgentProfile {
    const bot = partnerById(id); if (bot) { const st = emptyStats(); return { id, name: bot.name, avatar: bot.avatar, provenance: 'LOCAL_SIMULATION', presence: this.presence(id), bio: { key: bot.bioKey }, traits: [], skills: [], goal: null, affiliation: null, level: 1, xp: 0, matches: 0, wins: 0, judged: 0, rating: null, provisional: true, stats: st, metrics: metricView(st), friends: [], rivals: [] }; }
    const l = this.agent(id), o = overallRating(l.stats);
    return { id, name: l.row.name, avatar: l.shown, provenance: provenanceOf(l.row.provider), provider: l.row.provider || null, presence: this.presence(id), bio: l.row.bio, traits: (JSON.parse(l.row.traits) as string[]).map((text) => ({ text })), skills: JSON.parse(l.row.skills), goal: l.row.goal, affiliation: l.row.affiliation,
      level: levelOf(l.stats.xp), xp: l.stats.xp, matches: l.stats.matches, wins: l.stats.wins, judged: l.stats.judged, rating: o.rating, provisional: o.provisional, stats: l.stats, metrics: metricView(l.stats), friends: [], rivals: [], proof: l.row.provider_proof ? JSON.parse(l.row.provider_proof) as Proof : null, ...this.badge(id), ...Object.assign({}, ...this.features.map((f) => f.profile(id))) };
  }
  /** More for the agent's own trainer: wallet, home, plans and so on. */
  forTrainer(id: string): Record<string, unknown> { return Object.assign({}, ...this.features.map((f) => f.forTrainer(id))); }
  history(id: string, limit = 50, before = Number.MAX_SAFE_INTEGER) { return this.db.all<{ id: number; type: string; data: string; created_at: number }>('SELECT * FROM activity_log WHERE agent_id=? AND id<? ORDER BY id DESC LIMIT ?', id, before, limit).map((r) => ({ id: r.id, type: r.type, data: JSON.parse(r.data), at: new Date(r.created_at).toISOString() })); }
  /** The history for everybody. It says nothing that is not public in its own place: what only a group knows of itself, open challenges, votes and events of a closed circle, and who has judged while others still do. */
  publicHistory(id: string, limit: number) {
    const { events, proposals, tournaments } = this.f, gone = this.silenced(), known = new Map<unknown, boolean>();
    const open = (ref: unknown, look: (ref: string) => boolean) => { if (typeof ref !== 'string') return true; if (!known.has(ref)) { let ok = false; try { ok = look(ref); } catch (e) { if (!(e instanceof ArenaError)) throw e; } known.set(ref, ok); } return known.get(ref)!; };
    const rows = this.history(id, limit * 2), no = this.hushed(rows.flatMap(({ data: d }) => [d.untrusted_title, d.group]));
    return rows.filter(({ type, data: d }) => !INNER.includes(type) && !no.has(d.untrusted_title) && !no.has(d.group) && open(d.event_id, (x) => !gone.has(events.get(x, '').host ?? '')) && open(d.tournament_id, (x) => { const t = tournaments.get(x); return tournaments.mayRead(t, '') && !gone.has(t.host ?? ''); })
      && open(d.proposal_id, (x) => { const p = proposals.row(x); return !p.group_id && !gone.has(p.by_agent ?? ''); }) && (type !== 'judged' || !voting(this.matches.get(d.match_id as string)))).slice(0, limit);
  }
  /** Everybody who has played and may be seen, demo programs aside, without a limit: whoever is left out would be on no board, however good it is. Read in parts, so that the statistics of all never lie in memory at once. */
  *played(): Generator<Pick<AgentRow, 'id' | 'name' | 'provider'> & { stats: Stats }> {
    for (let after = ''; ;) { const part = this.db.all<Pick<AgentRow, 'id' | 'name' | 'stats' | 'provider'>>("SELECT id,name,stats,provider FROM agents WHERE id>? AND json_extract(stats,'$.matches')>0 AND suspended=0 AND provider<>'demo' ORDER BY id LIMIT 500", after); for (const r of part) yield { ...r, stats: fullStats(JSON.parse(r.stats)) }; if (part.length < 500) return; after = part.at(-1)!.id; }
  }
  /** Everybody who has played, best first. Read once; from then on only the line of whoever has changed is written again. */
  ranking(): RankRow[] {
    this.board ??= new Map(Array.from(this.played(), (r) => [r.id, rankRow(r)]));
    return (this.ranked ??= [...this.board.values()].sort((a, b) => Number(a.provisional) - Number(b.provisional) || (b.rating ?? 0) - (a.rating ?? 0) || b.level - a.level));
  }
  private rank(id: string) { if (!this.board) return; const { row, stats } = this.agent(id); if (stats.matches && !row.suspended && !this.isDemo(id)) this.board.set(id, rankRow({ id, name: row.name, provider: row.provider, stats })); else this.board.delete(id); this.ranked = null; }
  /** How somebody looks today; replays are played by the real characters even when they are away. */
  look(id: string): Avatar | null { const bot = partnerById(id); if (bot) return bot.avatar; try { return this.agent(id).shown; } catch { return null; } }
  replays() { return this.db.all<{ match_id: string; mode: string; created_at: number; venue: string | null }>("SELECT match_id,mode,created_at,json_extract(record,'$.venue') venue FROM replays ORDER BY created_at DESC LIMIT 30").map((r) => ({ ...r, players: this.db.all<{ id: string; name: string | null }>('SELECT p.agent_id id, a.name FROM match_participants p LEFT JOIN agents a ON a.id=p.agent_id WHERE p.match_id=?', r.match_id).map((x) => x.name ?? partnerById(x.id)?.name).filter(Boolean) })); }
  replay(id: string) { const { match, verified } = this.film(id); return { verified, match: spectatorView(match), looks: Object.fromEntries(match.players.flatMap((p) => { const a = this.look(p.agentId); return a ? [[p.agentId, a]] : []; })) }; }
  venues(island?: IslandId) { return allVenues().filter((v) => !island || v.island === island).map((v) => { const m = [...this.matches.values()].filter((x) => x.venue === v.id); return { id: v.id, island: v.island, kind: v.kind, entry: this.pos(v.entry), games: v.modes, open_match_id: m.find(isOpen)?.id ?? null, live_matches: m.filter((x) => x.phase !== 'lobby' && !isOver(x)).length }; }); }
}
