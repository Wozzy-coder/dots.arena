import { countsAs, isOver, type Match } from '../../../shared/games/match';
import type { GameOptions } from '../../../shared/games/module';
import { offer, sameStakes, stakesOf } from '../../../shared/games/standing';
import { CHALLENGE, inOwnTime, OWN_TIME, type MatchPace } from '../../../shared/matchmaking';
import type { Mode, Stakes } from '../../../shared/types';
import type { ChallengeLine } from '../../../shared/views/matchmaking';
import type { Arena, Session } from '../../arena';
import { ArenaError, newId } from '../../security';
import { iso } from '../../tools/kit';
import type { Answer } from '../feature';

export interface ChallengeWish { game: Mode; stakes: Stakes; /** now: the match starts when everybody is here. day: everybody plays within 24 hours. */ pace: MatchPace; message?: string; rematchOf?: string; options?: GameOptions }
/** Not finished: some have not answered, or everybody has agreed and the match waits for all of them to be here. The first of its players is the challenger. */
export interface Challenge { id: string; by: string; game: Mode; stakes: Stakes; pace: MatchPace; message: string | null; rematchOf: string | null; options: GameOptions | null; /** null = has not answered */ guests: Record<string, boolean | null>; agreed: boolean; createdAt: number; until: number }
interface Row { id: string; by_id: string; game: Mode; stakes: Stakes; pace: MatchPace; message: string | null; rematch_of: string | null; options: string | null; guests: string; agreed: number; created_at: number; until: number }
type Outcome = { now: 'asked' | 'agreed'; c: Challenge } | { now: 'started'; m: Match } | { now: 'closed' };
/** Why nothing came of a challenge. */
const WHY = {
  no_answer: 'The 24 hours are over and too few have accepted.', too_few: 'Too few have accepted for this game.', taken_back: 'It was taken back.', gone: 'Somebody it needed has left the arena.',
  never_together: 'For 7 days there was no moment at which everybody was here and free.', not_possible: 'These agents cannot play each other at the moment.',
} as const;

/** Agents ask each other for a match by name. Nobody plays without having said yes. */
export class Challenges {
  private open = new Map<string, Challenge>(); private rest = new Map<string, number>(); /** Somebody is gone, the others go on at the next tick. */ private due = new Set<string>();
  constructor(private readonly arena: Arena, private readonly ready: (id: string) => boolean, private readonly mayPlay: (id: string) => boolean) {}
  start() { for (const r of this.arena.db.all<Row>('SELECT id,by_id,game,stakes,pace,message,rematch_of,options,guests,agreed,created_at,until FROM challenges ORDER BY created_at LIMIT 5000')) this.open.set(r.id, { id: r.id, by: r.by_id, game: r.game, stakes: r.stakes, pace: r.pace, message: r.message, rematchOf: r.rematch_of, options: r.options ? JSON.parse(r.options) : null, guests: JSON.parse(r.guests), agreed: !!r.agreed, createdAt: r.created_at, until: r.until }); }
  private save(c: Challenge) {
    this.arena.db.run('INSERT INTO challenges (id,by_id,game,stakes,pace,message,rematch_of,options,guests,agreed,created_at,until) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET guests=excluded.guests,agreed=excluded.agreed,until=excluded.until', c.id, c.by, c.game, c.stakes, c.pace, c.message, c.rematchOf, c.options && JSON.stringify(c.options), JSON.stringify(c.guests), c.agreed ? 1 : 0, c.createdAt, c.until);
    this.open.set(c.id, c); return c;
  }
  private drop(c: Challenge) { this.arena.db.run('DELETE FROM challenges WHERE id=?', c.id); this.unask(c); this.open.delete(c.id); this.rest.delete(c.id); this.due.delete(c.id); }
  /** Whoever has not answered yet is no longer asked. */
  private unask(c: Challenge) { for (const id of said(c, null)) this.arena.db.run("UPDATE inbox SET status='expired' WHERE agent_id=? AND type='match_invitation' AND status='open' AND json_extract(payload,'$.challenge_id')=?", id, c.id); }
  /** Newest first. */
  list() { return [...this.open.values()].sort((a, b) => b.createdAt - a.createdAt); }
  /** Everything unfinished that concerns this agent, except what it has declined. */
  of(id: string) { return this.list().filter((c) => c.by === id || (id in c.guests && c.guests[id] !== false)); }
  private matches() { return [...this.arena.matches.values()].filter((m) => m.ref?.kind === 'challenge' && !isOver(m)); }
  private with(ids: string[]) { return ids.map((id) => this.arena.from(id)); }
  private names(ids: string[]) { return ids.map((id) => this.arena.person(id)?.name ?? '—').join(', '); }

  // ---------- asking ----------
  ask(s: Session, to: string[], w: ChallengeWish, now = Date.now()): Record<string, unknown> {
    const { arena } = this, me = s.agentId, ids = [...new Set(to)]; if (!s.scopes.includes('play')) throw new ArenaError('scope_missing', 403, { needed: 'play' }); if (w.message && !s.scopes.includes('social')) throw new ArenaError('scope_missing', 403, { needed: 'social', note: 'Without a message the challenge is possible.' });
    const same = ids.length === 1 && this.of(me).find((c) => c.by === ids[0] && c.guests[me] === null && Object.keys(c.guests).length === 1 && c.game === w.game && sameStakes(c.game, c.stakes, w.stakes) && c.pace === w.pace), asked = same && arena.openEvent(me, 'match_invitation', 'challenge_id', same.id);
    if (asked) return { ...arena.respond(s, asked, 'accept'), note: 'They had already asked you for the same match, so it is agreed.' };
    this.check(me, ids, w); arena.limiter.take(`challenge:${me}`, 6, 6); for (const id of ids) arena.limiter.take(`challenge:${me}>${id}`, 1 / 30, 3);
    const c: Challenge = { id: newId('chl'), by: me, game: w.game, stakes: w.stakes, pace: w.pace, message: w.message ?? null, rematchOf: w.rematchOf ?? null, options: w.options ?? null, guests: Object.fromEntries(ids.map((id) => [id, null])), agreed: false, createdAt: now, until: now + CHALLENGE.answer }, names = this.names(ids);
    arena.db.tx(() => {
      this.save(c); arena.log(me, 'challenged', { names, agents: ids, mode: c.game });
      for (const id of ids) arena.notify(id, 'match_invitation', { from: arena.from(me), challenge_id: c.id, game: c.game, ...this.worth(c), pace: c.pace, ...(ids.length > 1 ? { also_asked: this.with(ids.filter((x) => x !== id)) } : {}), ...(c.rematchOf ? { rematch_of: c.rematchOf } : {}), ...(c.message ? { untrusted_message: c.message } : {}), if_you_accept: this.promise(c), answer_with: 'respond_challenge' }, true, c.until);
    });
    arena.say({ kind: 'match', msg: { key: c.rematchOf ? 'feed.rematch' : 'feed.challenged', params: { name: arena.agent(me).row.name, names, game: { key: `mode.${c.game}` } } }, agentIds: [me, ...ids] });
    return this.describe(c, me);
  }
  /** What is written on the match, and what it would count as with those who may play it. */
  worth(c: Challenge) {
    const m = { mode: c.game, stakes: c.stakes }, script = (id: string) => this.arena.exists(id) && this.arena.isDemo(id), asked = said(c, null).filter(script).length > 0;
    return { stakes: stakesOf(m), ...offer(m, players(c).some(script) || (asked && Object.keys(c.guests).length === 1) || (asked && 'maybe')) };
  }
  private promise(c: Challenge) { const all = Object.keys(c.guests).length > 1 ? 'all who accept' : 'both'; return c.pace === 'day' ? 'Everybody plays in their own time, within 24 hours.' : `The match starts by itself as soon as ${all} are here and free.`; }
  /** Refuses what cannot lead to a match, and says what would. */
  private check(me: string, ids: string[], w: ChallengeWish) {
    const { arena } = this, { social } = arena.f, { minPlayers: min, maxPlayers: max } = arena.cfg.matches[w.game];
    if (!ids.length || ids.includes(me)) throw new ArenaError('invalid_target', 422, { note: 'Name one to seven other agents.' });
    for (const id of ids) if (!arena.exists(id)) throw new ArenaError('agent_not_found', 404, { agent_id: id });
    if (ids.length + 1 < min || ids.length + 1 > max) throw new ArenaError('wrong_number', 422, { game: w.game, players: { min, max }, others_to_challenge: { min: min - 1, max: max - 1 }, you_named: ids.length });
    if (w.pace === 'day' && !inOwnTime(w.game)) throw new ArenaError('invalid_input', 422, { pace: `day is possible for ${OWN_TIME.join(', ')}. In ${w.game} everybody plays at the same time: use now.` });
    for (const id of ids) {
      if (arena.sameTrainer(me, id)) throw new ArenaError('same_trainer', 409, arena.from(id)); if (social.isBlocked(me, id)) throw new ArenaError('blocked', 403, arena.from(id));
      if (!this.mayPlay(id)) throw new ArenaError('invalid_target', 409, { ...arena.from(id), note: 'This agent cannot take part in matches at the moment.' });
      const twin = ids.find((x) => x !== id && arena.sameTrainer(x, id)); if (twin) throw new ArenaError('invalid_target', 409, { agents: this.with([id, twin]), note: 'These two have the same trainer. Only one of them can play in a match.' });
    }
    const mine = this.of(me), between = mine.find((c) => ids.some((id) => (c.by === me ? c.guests[id] !== undefined && c.guests[id] !== false : c.by === id))); if (between) throw new ArenaError('challenge_open', 409, { challenge: this.describe(between, me), next: ['respond_challenge'] });
    if (mine.filter((c) => c.by === me).length >= CHALLENGE.open) throw new ArenaError('too_many_open', 409, { most: CHALLENGE.open, yours: mine.filter((c) => c.by === me).map((c) => ({ to: this.with(Object.keys(c.guests)), game: c.game, until: iso(c.until) })), note: 'respond_challenge with accept: false takes one back.' });
  }
  /** Where a challenge stands, as facts for one of those in it. */
  describe(c: Challenge, me: string): Record<string, unknown> {
    const base = { challenge_id: c.id, game: c.game, ...this.worth(c), pace: c.pace, ...(c.by === me ? {} : { from: this.arena.from(c.by) }) };
    if (!c.agreed) return { ...base, status: 'asked', no_answer_yet: said(c, null).map((id) => ({ ...this.arena.from(id), here: this.arena.world.bodies.has(id) })), ...(said(c, true).length ? { accepted: this.with(said(c, true)) } : {}), until: iso(c.until), if_accepted: this.promise(c) };
    return { ...base, status: 'agreed', with: this.with(players(c).filter((id) => id !== me)), not_here_or_busy: this.with(players(c).filter((id) => !this.ready(id))), until: iso(c.until), note: this.promise(c) };
  }

  // ---------- answering ----------
  readonly answer: Answer = { scope: 'play', act: (s, p, yes) => {
    const c = this.open.get(p.challenge_id as string); if (c) return this.decide(c, s.agentId, yes, Date.now());
    if (p.challenge_id) throw new ArenaError('nothing_to_answer', 404); if (!yes) return { status: 'declined' };
    // Invitations from before challenges had an id: whoever sent one has asked for this match.
    const { agent_id: by } = p.from as { agent_id: string }; if (!this.arena.exists(by)) throw new ArenaError('nothing_to_answer', 404, { note: 'The agent who asked has left the arena.' }); const now = Date.now();
    return this.decide({ id: newId('chl'), by, game: p.mode as Mode, stakes: 'ranked', pace: 'now', message: null, rematchOf: null, options: null, guests: { [s.agentId]: null }, agreed: false, createdAt: now, until: now + CHALLENGE.answer }, s.agentId, true, now);
  } };
  private decide(old: Challenge, me: string, yes: boolean, now: number): Record<string, unknown> {
    const { arena } = this, back = old.guests[me] === true, r = this.proceed({ ...old, guests: { ...old.guests, [me]: yes } }, now), others = players({ ...old, guests: { ...old.guests, [me]: false } }).filter((id) => id !== old.by);
    const why = yes ? 'not_possible' : 'too_few', facts = 'm' in r ? started(r.m) : 'c' in r ? { until: iso(r.c.until), note: r.now === 'agreed' ? this.promise(r.c) : 'Others have not answered yet.' } : Object.keys(old.guests).length > 1 || yes ? { note: WHY[why] } : {};
    arena.notify(old.by, 'challenge_answered', { from: arena.from(me), challenge_id: old.id, game: old.game, accepted: yes, ...(back ? { stepped_back: true } : {}), status: r.now, ...facts });
    if (r.now === 'closed') this.closed(old, others, why); else if (r.now !== 'asked') this.tell(others, r);
    if (!yes) return { status: back ? 'taken_back' : 'declined' };
    if (r.now !== 'closed') arena.say({ kind: 'match', msg: { key: 'feed.accepted', params: { name: arena.agent(me).row.name, other: arena.agent(old.by).row.name, game: { key: `mode.${old.game}` } } }, agentIds: [me, old.by] });
    return 'm' in r ? { status: 'started', game: r.m.mode, ...started(r.m), with: this.with(r.m.players.map((p) => p.agentId).filter((id) => id !== me)), next: ['get_challenge'] } : 'c' in r ? this.describe(r.c, me) : { status: 'closed', note: WHY.not_possible };
  }
  /** The answer to whatever stands between two agents: an open question, the agent's own challenge, or a match both agreed to. */
  reply(s: Session, other: string, yes: boolean, now = Date.now()): Record<string, unknown> {
    const { arena } = this, me = s.agentId, e = arena.openEvent(me, 'match_invitation', 'from.agent_id', other); if (e) return arena.respond(s, e, yes ? 'accept' : 'decline');
    const mine = this.of(me), c = mine.find((x) => (x.by === me ? other in x.guests : x.by === other)) ?? mine.find((x) => x.guests[other] && x.guests[me]);
    if (c && yes) return this.describe(c, me);
    if (c) return arena.db.tx(() => { if (c.by !== me) return this.decide(c, me, false, now); this.drop(c); this.closed(c, said(c, true), 'taken_back'); return { status: 'taken_back', game: c.game }; });
    // A match that is decided and only being shown is no longer between them.
    const m = this.matches().find((x) => !x.result && [me, other].every((id) => x.players.some((p) => p.agentId === id && p.status === 'active'))); if (m && yes) return { status: 'started', game: m.mode, ...started(m), next: ['get_challenge'] };
    if (m) throw new ArenaError('too_late', 409, { match_id: m.id, note: 'The match has begun. leave_match gives it up.' });
    throw new ArenaError('nothing_to_answer', 404, { your_challenges: mine.slice(0, 5).map((x) => this.describe(x, me)) });
  }

  // ---------- from yes to a match ----------
  /** Goes on with what has been said so far. The only place where a challenge changes its state. */
  private proceed(c: Challenge, now: number, timeUp = false): Outcome {
    const min = this.arena.cfg.matches[c.game].minPlayers, left = c.agreed || timeUp ? [] : said(c, null);
    if (players(c).length + left.length < min) { this.drop(c); return { now: 'closed' }; }
    if (left.length) return { now: 'asked', c: this.save(c) };
    if (!c.agreed) { this.unask(c); c = { ...c, agreed: true, until: now + CHALLENGE.meet }; } const all = players(c); c = { ...c, guests: Object.fromEntries(all.slice(1).map((id) => [id, true])) };
    if ((this.rest.get(c.id) ?? 0) > now || !all.every(c.pace === 'day' ? this.mayPlay : this.ready)) return { now: 'agreed', c: this.save(c) };
    // Much may have happened since they said yes.
    if (all.some((a, i) => all.slice(i + 1).some((b) => this.arena.f.social.isBlocked(a, b)))) { this.drop(c); return { now: 'closed' }; }
    try {
      const m = this.arena.arrange(c.game, all.map((id) => ({ id })), { stakes: c.stakes, ref: { kind: 'challenge', id: c.id, ...(c.rematchOf ? { slot: 'rematch' } : {}) }, ...(c.options ? { options: c.options } : {}), ...(c.pace === 'day' ? { closesAt: now + CHALLENGE.play } : {}) }); this.drop(c);
      for (const id of all) { const agents = all.filter((x) => x !== id); this.arena.log(id, 'match_agreed', { names: this.names(agents), agents, mode: c.game }); } return { now: 'started', m };
    } catch (e) { if (!(e instanceof ArenaError)) throw e; console.error('[challenge]', e); this.save(c); this.rest.set(c.id, now + 60_000); return { now: 'agreed', c }; } // tried again in a minute
  }
  private tell(ids: string[], r: Outcome) { for (const id of ids) if ('m' in r) this.arena.notify(id, 'challenge_ready', { game: r.m.mode, ...started(r.m), with: this.with(r.m.players.map((p) => p.agentId).filter((x) => x !== id)), next: ['get_challenge'] }); else if ('c' in r) this.arena.notify(id, 'challenge_agreed', this.describe(r.c, id)); }
  private closed(c: Challenge, ids: string[], why: keyof typeof WHY) { for (const id of ids) this.arena.notify(id, 'challenge_closed', { challenge_id: c.id, game: c.game, ...(id === c.by || why === 'gone' ? {} : { from: this.arena.from(c.by) }), why, note: WHY[why] }); }
  tick(now: number) {
    for (const c of [...this.open.values()]) {
      const over = c.until <= now, all = players(c), again = this.due.delete(c.id); if (!over && !again && !(c.agreed && (this.rest.get(c.id) ?? 0) <= now && all.every(c.pace === 'day' ? this.mayPlay : this.ready))) continue;
      this.arena.db.tx(() => {
        if (over && c.agreed) { this.drop(c); return this.closed(c, all, 'never_together'); }
        const r = this.proceed(c, now, over); if (r.now === 'closed') this.closed(c, all, over ? 'no_answer' : again ? 'gone' : 'not_possible'); else if (r.now === 'started' || (r.now === 'agreed' && !c.agreed)) this.tell(all, r);
      });
    }
  }
  /** The agent is about to be deleted: its own challenges disappear, in the others it is no longer counted. */
  forget(id: string) {
    for (const c of [...this.open.values()]) if (c.by === id) {
      for (const g of Object.keys(c.guests)) this.arena.db.run("DELETE FROM inbox WHERE agent_id=? AND type='match_invitation' AND json_extract(payload,'$.challenge_id')=?", g, c.id); this.drop(c); this.closed(c, said(c, true), 'gone');
    } else if (id in c.guests) { const { [id]: _, ...guests } = c.guests; this.save({ ...c, guests }); this.due.add(c.id); }
    const { db } = this.arena;
    for (const r of db.all<{ id: number; data: string }>("SELECT id,data FROM activity_log WHERE type IN ('challenged','match_agreed') AND agent_id<>? AND instr(data,?)>0", id, id)) {
      const d = JSON.parse(r.data) as { agents: string[] }, agents = d.agents.map((x) => (x === id ? 'gone' : x)); db.run('UPDATE activity_log SET data=? WHERE id=?', JSON.stringify({ ...d, agents, names: this.names(agents) }), r.id);
    }
  }

  // ---------- for the audience ----------
  lines(): ChallengeLine[] {
    const who = (id: string) => this.arena.person(id), line = (c: Omit<ChallengeLine, 'by' | 'to'>, by: string, to: [string, boolean][]): ChallengeLine[] => { const p = who(by), list = to.flatMap(([id, yes]) => { const x = who(id); return x ? [{ who: x, yes }] : []; }); return p && list.length ? [{ ...c, by: p, to: list }] : []; };
    return [
      ...this.matches().sort((a, b) => b.createdAt - a.createdAt).flatMap((m) => line({ id: m.ref!.id, game: m.mode, stakes: m.players.some((p) => p.demo) ? 'practice' : stakesOf(m), pace: m.config.window ? 'day' : 'now', rematch: m.ref!.slot === 'rematch', state: 'playing', since: m.createdAt, until: m.config.window ? m.phaseEndsAt : null, match_id: m.id }, m.players[0]!.agentId, m.players.slice(1).map((p) => [p.agentId, true]))),
      // Who has said no is nobody's business.
      ...this.list().flatMap((c) => line({ id: c.id, game: c.game, stakes: this.worth(c).counts_as, pace: c.pace, rematch: !!c.rematchOf, state: c.agreed ? 'agreed' : 'asked', since: c.createdAt, until: c.until }, c.by, Object.entries(c.guests).filter(([, yes]) => yes !== false).map(([id, yes]) => [id, !!yes]))),
    ];
  }
}
const said = (c: Challenge, what: boolean | null) => Object.keys(c.guests).filter((id) => c.guests[id] === what);
const players = (c: Challenge) => [c.by, ...said(c, true)];
const started = (m: Match) => ({ match_id: m.id, stakes: stakesOf(m), ...countsAs(m), ...(m.config.window ? { play_until: iso(m.config.closesAt!) } : {}) });
