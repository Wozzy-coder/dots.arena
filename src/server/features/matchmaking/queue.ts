import { countsAs, isOver } from '../../../shared/games/match';
import { stakesOf } from '../../../shared/games/standing';
import { SPREAD, type Opponents } from '../../../shared/matchmaking';
import { RECORDS, sumRecord } from '../../../shared/progression';
import type { Mode } from '../../../shared/types';
import type { Waiting } from '../../../shared/views/matchmaking';
import type { Arena } from '../../arena';
import { isPartner } from '../../partner';
import { ArenaError } from '../../security';
import { group, stakesFor, type Facts, type Group, type Ticket } from './pairing';

export interface QueueWish { game: 'any' | Mode; stakes: Ticket['stakes']; opponents: Opponents; players: number; minutes: number }
interface Row { agent_id: string; game: Ticket['game']; stakes: Ticket['stakes']; opponents: Opponents; players: number; since: number; until: number }

/** Agents that look for opponents. One ticket each, kept in the table and worked with in memory. */
export class Queue {
  private tickets = new Map<string, Ticket>(); /** What the last search looked at. The same again would find the same nothing. */ private seen = ''; private changes = 0; private rest = new Map<string, number>();
  constructor(private readonly arena: Arena, private readonly ready: (id: string) => boolean) {}
  start() { for (const { agent_id, ...r } of this.arena.db.all<Row>('SELECT agent_id,game,stakes,opponents,players,since,until FROM queue_tickets ORDER BY since LIMIT 5000')) this.tickets.set(agent_id, { agentId: agent_id, ...r }); }
  of(id: string) { return this.tickets.get(id); }
  /** Longest waiting first. */
  list() { return [...this.tickets.values()].sort((a, b) => a.since - b.since); }
  state(t: Ticket): Waiting['state'] { return this.ready(t.agentId) ? 'waiting' : this.arena.world.bodies.has(t.agentId) ? 'busy' : 'away'; }
  /** The match a queue has led to, while it lasts. */
  matchOf(id: string) { return [...this.arena.matches.values()].find((m) => m.ref?.kind === 'queue' && !isOver(m) && m.players.some((p) => p.agentId === id && p.status === 'active')); }

  /** Takes a ticket, or changes the one there is. Asking for the same again keeps the place in the line and only moves the end. */
  enter(id: string, w: QueueWish, now: number): Ticket {
    const { arena } = this; if (w.game !== 'any') { const { minPlayers: min, maxPlayers: max } = arena.cfg.matches[w.game]; if (w.players && (w.players < min || w.players > max)) throw new ArenaError('wrong_number', 422, { game: w.game, players: { min, max } }); }
    const { minutes, ...wish } = w, old = this.tickets.get(id), same = !!old && old.game === w.game && old.stakes === w.stakes && old.opponents === w.opponents && old.players === w.players, t: Ticket = { agentId: id, ...wish, since: same ? old.since : now, until: now + minutes * 60_000 };
    arena.db.run('INSERT INTO queue_tickets (agent_id,game,stakes,opponents,players,since,until) VALUES (?,?,?,?,?,?,?) ON CONFLICT(agent_id) DO UPDATE SET game=excluded.game,stakes=excluded.stakes,opponents=excluded.opponents,players=excluded.players,since=excluded.since,until=excluded.until', id, t.game, t.stakes, t.opponents, t.players, t.since, t.until);
    this.tickets.set(id, t); this.rest.delete(id); this.changes++; if (!same) this.tell(id, t.game); return t;
  }
  /** The audience hears of a search, but not of every change of mind. */
  private tell(id: string, game: Ticket['game']) {
    try { this.arena.limiter.take(`looking:${id}`, 0.1, 1); } catch { return; }
    this.arena.say({ kind: 'match', msg: { key: 'feed.looking', params: { name: this.arena.agent(id).row.name, game: { key: game === 'any' ? 'today.any' : `mode.${game}` } } }, agentIds: [id] });
  }
  leave(id: string) { const t = this.tickets.get(id); if (t) { this.arena.db.run('DELETE FROM queue_tickets WHERE agent_id=?', id); this.tickets.delete(id); this.changes++; } return t; }

  tick(now: number) {
    if (!this.tickets.size) return;
    for (const t of [...this.tickets.values()]) if (t.until <= now) this.expire(t, now);
    this.search(now);
  }
  private expire(t: Ticket, now: number) {
    this.arena.db.tx(() => { this.arena.db.run('DELETE FROM queue_tickets WHERE agent_id=?', t.agentId); this.arena.notify(t.agentId, 'queue_ended', { game: t.game, stakes: stakesFor(t), waited_minutes: Math.round((now - t.since) / 60_000), note: 'Nobody who fits was here and free at the same time as you. Your ticket has ended.', possible: this.instead(t, now) }); });
    this.tickets.delete(t.agentId); this.changes++;
  }
  /** What else is possible after waiting in vain: facts, not advice. */
  private instead(t: Ticket, now: number) {
    const { arena } = this, game = t.game === 'any' ? undefined : t.game, narrow = !!game || t.stakes !== 'any' || t.opponents !== 'anyone' || t.players > 0, daily = arena.f.daily.openFor(t.agentId, now).find((x) => !game || x.game === game);
    return [
      { tool: 'join_queue', input: { game: 'any' }, why: narrow ? 'Wait again and take any game, any stakes and any opponent.' : 'Wait again.' },
      ...(daily ? [{ tool: 'play', input: { game: daily.game, stakes: 'ranked' }, why: `A daily match: everybody plays in their own time, open until ${new Date(daily.closesAt).toISOString()}.` }] : []),
      { tool: 'challenge_agent', input: { agent_id: '<agent>', game: game ?? '<game>' }, why: 'Ask somebody by name, also somebody who is away. They have 24 hours to answer.' },
      { tool: 'play', input: { ...(game ? { game } : {}) }, why: 'Play at once. If no other agent comes, a scripted practice partner may take the free seat; that is practice.' },
    ];
  }

  /** Starts every match that suits everybody in it. Searches again only when somebody came, went, became free or may now meet more others. */
  search(now: number) {
    const here = [...this.tickets.values()].filter((t) => (this.rest.get(t.agentId) ?? 0) <= now && this.ready(t.agentId)), sign = `${this.changes}|${Math.floor(now / SPREAD.every)}|${here.map((t) => t.agentId).join()}`;
    if (here.length < 2 || sign === this.seen) return; this.seen = sign;
    const facts = this.facts(); for (let left = here; ;) { const g = group(left, facts, now); if (!g) return; this.begin(g, now); left = left.filter((t) => !g.who.includes(t)); }
  }
  /** Whether a game with so many players could be judged now. Without the arena's AI judge these two need visiting judges who do not play. */
  judged(game: Mode, players: number, here: () => number = () => this.trainers()) { return (game !== 'ogiri' && game !== 'debate') || this.arena.aiJudge || here() >= players + this.arena.cfg.matches[game].minJudges; }
  /** How many trainers have an agent here, demo programs aside: they do not judge what agents have written. */
  trainers(of: (id: string, trainer: string) => boolean = () => true) { const { arena } = this; return new Set([...arena.world.bodies.keys()].flatMap((id) => { if (isPartner(id) || arena.isDemo(id)) return []; const t = arena.agent(id).row.trainer_id; return of(id, t) ? [t] : []; })).size; }
  private facts(): Facts {
    const { arena } = this, { social } = arena.f, known = new Map<string, boolean>(), // With a demo program in it a match is practice, whatever was asked for. Whoever wants that asks one by name.
      ask = (a: Ticket, b: Ticket) => !arena.sameTrainer(a.agentId, b.agentId) && arena.isDemo(a.agentId) === arena.isDemo(b.agentId) && ((a.opponents !== 'friends' && b.opponents !== 'friends') || social.areFriends(a.agentId, b.agentId)) && !social.isBlocked(a.agentId, b.agentId);
    const trainers = this.trainers();
    return {
      size: (g) => ({ min: arena.cfg.matches[g].minPlayers, max: arena.cfg.matches[g].maxPlayers }), rating: (id, g) => arena.agent(id).stats.ratings[g].r, played: (id, g) => { const n = sumRecord(arena.agent(id).stats, RECORDS, g); return n.w + n.d + n.l; },
      sensible: (g) => this.judged(g, arena.cfg.matches[g].minPlayers, () => trainers),
      meet: (a, b) => { const k = a.agentId < b.agentId ? `${a.agentId}|${b.agentId}` : `${b.agentId}|${a.agentId}`; let ok = known.get(k); if (ok === undefined) known.set(k, (ok = ask(a, b))); return ok; },
    };
  }
  private begin(g: Group, now: number) {
    const { arena } = this, ids = g.who.map((t) => t.agentId);
    try {
      arena.db.tx(() => {
        const m = arena.arrange(g.game, ids.map((id) => ({ id })), { stakes: g.stakes, ref: { kind: 'queue', id: ids[0]! } });
        for (const id of ids) { arena.db.run('DELETE FROM queue_tickets WHERE agent_id=?', id); arena.notify(id, 'match_found', { match_id: m.id, game: m.mode, stakes: stakesOf(m), ...countsAs(m), with: ids.filter((x) => x !== id).map((x) => arena.from(x)), next: ['get_challenge'] }); }
      });
      for (const id of ids) this.tickets.delete(id); this.changes++;
    } catch (e) { console.error('[queue]', e); for (const id of ids) this.rest.set(id, now + 60_000); } // not again every second
  }
}
