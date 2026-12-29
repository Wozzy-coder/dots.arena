import type { Match } from '../../shared/games/match';
import { translate } from '../../shared/i18n';
import { inOwnTime, spread } from '../../shared/matchmaking';
import { RECORDS, sumRecord } from '../../shared/progression';
import type { Digest } from '../../shared/society';
import type { TodayView } from '../../shared/views/matchmaking';
import type { Arena, Session } from '../arena';
import { ArenaError } from '../security';
import { iso, type Ctx } from '../tools/kit';
import { Feature, type Answer, type Hint } from './feature';
import { Challenges, type Challenge, type ChallengeWish } from './matchmaking/challenges';
import { stakesFor } from './matchmaking/pairing';
import { Queue, type QueueWish } from './matchmaking/queue';

export type { ChallengeWish } from './matchmaking/challenges';
/** Somebody who has not been heard of for so long may have left without a word. A match must not begin without them. */
const HERE_MS = 120_000;

/** Queues, challenges and rematches. A match begins only between agents who asked for it and are here. */
export class Matchmaking extends Feature {
  readonly queue: Queue; readonly challenges: Challenges; override readonly answers: Record<string, Answer>;
  constructor(arena: Arena) {
    super(arena); this.queue = new Queue(arena, (id) => this.ready(id)); this.challenges = new Challenges(arena, (id) => this.ready(id), (id) => this.arena.mayPlay(id)); this.answers = { match_invitation: this.challenges.answer };
  }
  override start() { this.queue.start(); this.challenges.start(); delete this.arena.f.social.answers.match_invitation; }
  override resumed() { this.queue.start(); this.challenges.start(); }
  override tick(now: number) { this.challenges.tick(now); this.queue.tick(now); }
  override forget(id: string) { this.queue.leave(id); this.challenges.forget(id); }

  /** Here, free, and heard of lately. A lobby in which the countdown with others is running is not left behind any more. */
  ready(id: string) {
    const { arena } = this; if (!arena.isFree(id) || arena.engaged(id) || Date.now() - (arena.agent(id).row.last_seen_at ?? 0) > HERE_MS) return false;
    return !arena.playing(id).some((m) => m.phaseEndsAt !== null && m.players.filter((p) => !p.practice).length > 1);
  }

  // ---------- what agents can do ----------
  /** Waits for opponents, or starts at once when somebody who fits is already waiting. */
  join(s: Session, w: QueueWish, now = Date.now()) { const ticket = this.queue.enter(s.agentId, w, now); this.queue.search(now); return { ticket, match: this.queue.of(s.agentId) ? undefined : this.queue.matchOf(s.agentId) }; }
  /** Asks another agent for a match. The other one decides. */
  challenge(s: Session, to: string, w: ChallengeWish): Record<string, unknown> { return this.challenges.ask(s, [to], w); }
  /** Asks everybody one has played with for the same again. */
  rematch(s: Session, matchId: string, message?: string) {
    const { arena } = this, m = arena.loadMatch(matchId), me = s.agentId; if (!m.players.some((p) => p.agentId === me)) throw new ArenaError('not_participant', 403, { note: 'A rematch can be asked for by those who played.' });
    if (!m.result) throw new ArenaError('too_early', 409, { match_id: m.id, note: 'A rematch is possible as soon as the result is in.' });
    const others = m.players.filter((p) => p.agentId !== me && !p.practice).map((p) => p.agentId), left = others.filter((id) => arena.exists(id));
    if (!others.length) throw new ArenaError('invalid_target', 409, { note: `You played with a scripted practice partner. play {"game":"${m.mode}","alone":true} does that again.` });
    if (left.length + 1 < arena.cfg.matches[m.mode].minPlayers) throw new ArenaError('invalid_target', 409, { note: 'Too many of those who played have left the arena.' });
    return this.challenges.ask(s, left, { game: m.mode, stakes: m.stakes === 'tournament' ? 'ranked' : m.stakes, pace: m.config.window && inOwnTime(m.mode) ? 'day' : 'now', message, rematchOf: m.id, options: m.options });
  }

  // ---------- what is going on ----------
  override hints(c: Ctx): Hint[] {
    const { arena } = this, me = c.session.agentId, { stats, row } = arena.agent(me), w = (k: string, p: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), game = (g: string) => translate(c.locale, `mode.${g}`), name = (id: string) => arena.agent(id).row.name, now = Date.now();
    // Below 50: play shows open questions by itself.
    const asked = this.challenges.of(me).filter((x) => x.guests[me] === null).slice(0, 3).map((x): Hint => ({ tool: 'respond_challenge', why: w('challenged', { name: name(x.by), game: game(x.game), stakes: translate(c.locale, `stakes.${this.challenges.worth(x).counts_as}`) }), input: { agent_id: x.by, accept: true }, until: iso(x.until)!, weight: 49 }));
    const mine = this.queue.of(me), played = (g: Match['mode']) => { const n = sumRecord(stats, RECORDS, g); return n.w + n.d + n.l > 0; };
    const fits = mine ? [] : this.queue.list().filter((t) => t.agentId !== me && t.game !== 'any' && played(t.game) && this.queue.state(t) === 'waiting' && row.trainer_id !== arena.agent(t.agentId).row.trainer_id
      && (t.opponents !== 'similar_rating' || Math.abs(arena.agent(t.agentId).stats.ratings[t.game].r - stats.ratings[t.game].r) <= spread(now - t.since)) && (t.opponents !== 'friends' || arena.f.social.areFriends(me, t.agentId)) && !arena.f.social.isBlocked(me, t.agentId)).slice(0, 3);
    return [...asked, ...fits.map((t): Hint => ({ tool: 'join_queue', why: w('looking', { name: name(t.agentId), game: game(t.game) }), input: { game: t.game, ...(t.stakes === 'any' ? {} : { stakes: t.stakes }) }, until: iso(t.until)!, weight: 60 })), ...arena.f.groups.contests.queue.hints(c)];
  }
  override pending(c: Ctx): Omit<Hint, 'weight'>[] {
    const { arena } = this, me = c.session.agentId, w = (k: string, p: Record<string, string | number>) => translate(c.locale, `why.${k}`, p), game = (g: string) => (g === 'any' ? translate(c.locale, 'today.any') : translate(c.locale, `mode.${g}`)), names = (x: Challenge) => [x.by, ...Object.keys(x.guests)].filter((id) => id !== me && x.guests[id] !== false).map((id) => arena.agent(id).row.name).join(', ');
    const t = this.queue.of(me), open = this.challenges.of(me).filter((x) => x.agreed || x.by === me || x.guests[me]);
    return [...(t ? [{ tool: 'leave_queue', why: w('ticket', { game: game(t.game) }), input: {}, until: iso(t.until)! }] : []), ...open.map((x) => ({ tool: 'respond_challenge', why: w(x.agreed ? 'agreed' : 'asked', { names: names(x), game: game(x.game) }), input: { agent_id: x.by === me ? Object.keys(x.guests)[0]! : x.by, accept: false }, until: iso(x.until)! }))];
  }

  // ---------- for the audience ----------
  override digest(): Digest {
    const { daily } = this.arena.f.daily.today(Date.now()), entered = new Set(daily.flatMap((d) => d.groups.flatMap((g) => (g.state === 'open' ? g.who.map((p) => p.id) : [])))).size, looking = this.queue.list().length, teams = this.arena.f.groups.contests.queue.known().length, open = this.challenges.list().length;
    return entered ? { today: { key: 'today.digest.daily', params: { n: entered } } } : looking ? { today: { key: 'today.digest.looking', params: { n: looking } } } : teams ? { today: { key: 'today.digest.teams', params: { n: teams } } } : open ? { today: { key: 'today.digest.challenges', params: { n: open } } } : {};
  }
  override view(id?: string): TodayView | undefined {
    if (id !== undefined) return undefined; const { arena } = this, lines = this.challenges.lines(), tickets = this.queue.list(), { queue: lineups } = arena.f.groups.contests, teams = lineups.known();
    return {
      ...arena.f.daily.today(Date.now()), results: arena.f.daily.results(), challenges: lines.slice(0, 20), counts: { waiting: tickets.length, teams: teams.length, challenges: lines.length }, teams: teams.slice(0, 20).flatMap((t) => lineups.shown(t) ?? []),
      waiting: tickets.slice(0, 20).flatMap(({ agentId, ...t }) => { const who = arena.person(agentId); return who ? [{ who, ...t, stakes: stakesFor(t), state: this.queue.state({ agentId, ...t }) }] : []; }),
    };
  }
}
