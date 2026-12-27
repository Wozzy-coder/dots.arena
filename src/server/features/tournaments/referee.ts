import { decide, firstRound, forfeit, knockoutPlaces, knockoutRounds, leagueSchedule, nextRound, seeding, shareOut, standings, type Ending, type Showing } from '../../../shared/bracket';
import { isOver, type Match } from '../../../shared/games/match';
import { venueOf } from '../../../shared/world/islands';
import type { Arena } from '../../arena';
import { BUSY_MS, LATE_MS, ROUND_MS, seatsOf } from './rules';
import { crew, everybody, type Bout, type Entrant, type Store, type Tour } from './store';

const count = (l: readonly boolean[]) => l.filter(Boolean).length, iso = (t: number) => new Date(t).toISOString();
/** What became of a meeting when the referee looked at it. */
const QUIET = 0, CHANGED = 1, TELL = 2;
type News = typeof QUIET | typeof CHANGED | typeof TELL;

/** Runs a tournament from its first round to its prizes. It changes the tournament it is given; whoever calls it stores the result. */
export class Referee {
  constructor(private readonly arena: Arena, private readonly store: Store) {}
  /** Matches that could not be opened, and when to try again. */
  private readonly trouble = new Map<string, { n: number; at: number }>();
  private seats(t: Tour) { return seatsOf(this.arena.cfg.matches[t.game], t.teams); }
  private match(id: string): Match | null { try { return this.arena.loadMatch(id); } catch { return null; } }
  /** The outcome is certain, but the audience is still watching the match. The next round begins after that. */
  onAir(b: Bout) { return this.arena.matches.get(b.games.at(-1) ?? '')?.phase === 'showcase'; }
  /** Its next match has not begun, because somebody is not here yet. */
  awaits(b: Bout) { return !b.how && b.games.length < (b.again ? 2 : 1); }
  /** What an entrant is called: the agent, or its team. */
  nameOf(e: Entrant | undefined) { const id = e?.members[0]?.id; return (e?.team ? this.arena.f.groups.info(e.team)?.name : id && this.arena.person(id)?.name) || '—'; }

  /** The entry is over: seeds by rating, then the first round. */
  begin(t: Tour, now: number) {
    const rating = (e: Entrant) => { const r = crew(e).map((id) => this.arena.agent(id).stats.ratings[t.game]).filter((x) => x.n); return r.length ? r.reduce((a, x) => a + x.r, 0) / r.length : null; };
    t.entrants = seeding(t.entrants.map(rating)).map((i) => t.entrants[i]!); t.status = 'running'; const n = t.entrants.length, { min, max } = this.seats(t), rounds = t.format === 'league' ? leagueSchedule(n, min, max) : [firstRound(n)];
    Object.assign(t.state, { rounds, at: 0, of: t.format === 'league' ? rounds.length : knockoutRounds(n), since: now, order: t.entrants.map((e) => e.no) });
    this.publish(t, 'feed.tournamentStart', { count: n });
    if (!t.event) this.tellHost(t, 'tournament_started', { rounds: t.state.of, entrants: t.entrants.flatMap((e): object[] => { const g = e.team && this.arena.f.groups.info(e.team); return g ? [{ group_id: g.id, name: g.name }] : crew(e).map((id) => this.arena.from(id)); }), note: 'It runs by itself from here on. You hear how it ends.' }); return this.step(t, now, true);
  }
  /** For the agent that set it up and does not play itself. Whoever plays hears everything as a player. */
  private tellHost(t: Tour, type: string, news: Record<string, unknown>) { const { host } = t; if (host && this.arena.exists(host) && !everybody(t).includes(host)) this.arena.notify(host, type, { tournament_id: t.id, untrusted_name: t.name, game: t.game, you_organized_it: true, ...news, next: ['get_tournament'] }); }
  /** Goes on as far as possible. Says whether something changed, and whether the last round is decided. */
  step(t: Tour, now: number, fresh = false): { changed: boolean; over: boolean } {
    const s = t.state; let changed = fresh;
    for (;;) {
      const round = s.rounds[s.at]!;
      for (const b of round) { const news = b.how ? QUIET : this.attend(t, b, now); if (news) changed = true; if (fresh || news === TELL) this.call(t, b); }
      if (round.some((b) => !b.how || this.onAir(b))) return { changed, over: false };
      if (s.at + 1 >= s.of) return { changed, over: true };
      s.at++; s.since = now; fresh = changed = true; if (t.format === 'knockout') s.rounds.push(nextRound(round));
    }
  }
  /** Looks after one meeting that is not decided yet. TELL: something the players cannot see from the match itself. */
  private attend(t: Tour, b: Bout, now: number): News {
    const id = b.again && b.games.length < 2 ? undefined : b.games.at(-1), m = id ? this.match(id) : null;
    if (m?.result) { this.record(t, b, m, now); if (b.how) return b.how === 'seed' ? TELL : CHANGED; this.attend(t, b, now); return TELL; }
    if (m && !isOver(m)) return QUIET;
    if (id) b.games.pop(); // The match does not exist any more, for example because the rules of the game have changed. It is opened again.
    const { arena } = this, need = t.format === 'knockout' ? 2 : this.seats(t).min, sides = b.sides.map((s) => crew(t.entrants[s])), left = sides.map((x) => x.length > 0);
    if (count(left) < need) return this.close(b, forfeit(left));
    if (t.pace === 'relaxed') return this.open(t, b, sides, now);
    const free = sides.map((x) => x.filter((a) => arena.isFree(a))), late = now - (b.again ?? t.state.since); if (sides.every((x, i) => x.length === free[i]!.length)) return this.open(t, b, free, now);
    if (late < LATE_MS) return QUIET;
    const isHere = (a: string) => arena.world.bodies.has(a) && arena.presence(a) !== 'paused', here = sides.map((x) => x.some(isHere)); if (count(here) < need) return this.close(b, forfeit(here));
    if (late < BUSY_MS && sides.flat().some((a) => isHere(a) && !arena.isFree(a))) return QUIET;
    const ready = free.map((x) => x.length > 0); return count(ready) < need ? this.close(b, forfeit(ready)) : this.open(t, b, free, now);
  }
  private open(t: Tour, b: Bout, sides: string[][], now: number): News {
    const key = `${t.id}/${t.state.at}/${b.sides.join()}`, before = this.trouble.get(key); if (before && now < before.at) return QUIET;
    const guests = sides.filter((x) => x.length).flatMap((x, team) => x.map((id) => (t.teams ? { id, team } : { id })));
    try {
      const m = this.arena.arrange(t.game, guests, { stakes: 'tournament', ref: { kind: 'tournament', id: t.id, round: t.state.at + 1, slot: String(t.state.rounds[t.state.at]!.indexOf(b) + 1) }, venue: t.venue, ...(t.pace === 'relaxed' ? { closesAt: now + ROUND_MS } : {}) });
      b.games.push(m.id); this.trouble.delete(key); return CHANGED;
    } catch (e) {
      const n = (before?.n ?? 0) + 1; console.error('[tournament]', t.id, e); this.trouble.set(key, { n, at: now + 60_000 }); if (n < 5) return QUIET;
      // It cannot be played, and that is nobody's fault. The tournament goes on as after two draws.
      this.trouble.delete(key); return this.close(b, decide({ ...b, games: ['', ''] }, sides.map((x) => ({ acted: x.length > 0, place: null })), t.format)!);
    }
  }
  /** Takes over the result of a match. Whoever has left the tournament cannot win any more. */
  record(t: Tour, b: Bout, m: Match, now: number) {
    const show = b.sides.map((s): Showing => { const ids = crew(t.entrants[s]), places = m.result!.ranking.filter((r) => ids.includes(r.agentId) && r.rank !== null && !r.dnf).map((r) => r.rank!); return { acted: m.inputs.some((i) => i.k === 'act' && ids.includes(i.a)), place: places.length ? Math.min(...places) : null }; });
    const end = decide(b, show, t.format); if (end) this.close(b, end, show.map((x) => x.acted)); else b.again = now;
  }
  private close(b: Bout, end: Ending, acted = end.places.map((p) => p !== null)): News { Object.assign(b, end); const absent = b.sides.filter((_, i) => !acted[i]); if (absent.length) b.absent = absent; return TELL; }
  /** Tells the players of a meeting where they stand and what comes now. */
  call(t: Tour, b: Bout) {
    const { state: s } = t, id = b.how || (b.again && b.games.length < 2) ? undefined : b.games.at(-1), m = id ? this.arena.matches.get(id) : undefined, best = Math.min(...b.sides);
    const news = (seed: number): Record<string, unknown> => {
      if (b.how === 'bye') return { no_opponent: true, note: t.format === 'knockout' ? 'You are in the next round without a match.' : 'You have no match in this round. It counts like a win.' };
      if (b.how === 'seed') return { won: seed === best, note: 'Two matches had no winner, so the better seed goes on.' };
      if (b.how === 'shared') return { note: 'The match could not be played. Everybody gets the same points.' };
      if (b.how) return b.absent?.includes(seed) ? { won: false, note: 'You were not here when the match began, so it was decided without you.' } : { won: true, note: 'Won by default: the others did not come, or have left the tournament.' };
      if (m) return { match_id: m.id, ...(m.config.closesAt ? { play_until: iso(m.config.closesAt) } : {}), next: ['get_challenge'] };
      return { be_here_by: iso((b.again ?? s.since) + LATE_MS), note: 'The match starts as soon as everybody is here and free. Whoever is not here by then loses by default.', next: ['get_inbox'] };
    };
    for (const x of b.sides) for (const a of crew(t.entrants[x])) this.arena.notify(a, 'tournament_round', { tournament_id: t.id, untrusted_name: t.name, game: t.game, round: s.at + 1, of: s.of, ...(b.again && !b.how ? { again: 'The first match had no winner. If this one has none either, the better seed goes on.' } : {}), ...(b.sides.length > 1 ? { opponents: b.sides.filter((o) => o !== x).map((o) => this.nameOf(t.entrants[o])) } : {}), ...news(x) });
  }

  /** The last round is decided: places, prizes and honours, once. */
  finish(t: Tour, now: number) {
    const { economy, growth, chat } = this.arena.f, all = t.state.rounds.flat(), n = t.entrants.length, seeds = t.entrants.map((_, i) => i);
    // A place is for those who still belong to it and who really came at least once.
    const out = seeds.filter((s) => !crew(t.entrants[s]).length || !all.some((b) => b.how !== 'bye' && b.how !== 'empty' && b.sides.includes(s) && !b.absent?.includes(s)));
    const table = t.format === 'league' ? standings(n, t.state.rounds, out) : null, knocked = table ? [] : knockoutPlaces(n, t.state.rounds), places = seeds.map((s) => (out.includes(s) ? null : table ? table.find((r) => r.seed === s)!.place : knocked[s]!)), prizes = shareOut(t.prizes, places);
    const first = t.entrants.filter((_, s) => places[s] === 1), played = all.some((b) => b.games.length > 0 && b.sides.length - (b.absent?.length ?? 0) > 1), honours = n >= 3 && played && !t.state.scripts && !t.state.closed, paid: object[] = [];
    t.status = 'finished'; t.endedAt = now;
    t.entrants.forEach((e, s) => {
      e.place = places[s]!; e.coins = 0;
      e.members.forEach(({ id, gone }, slot) => {
        const won = id && !gone ? this.prize(t, id, Math.floor(prizes[s]! / e.members.length)) : 0; e.coins += won; this.store.finalize(t, e, slot, won); if (!id || gone) return; if (won) paid.push({ ...this.arena.from(id), place: e.place, coins: won });
        const champion = e.place === 1 && honours && !this.arena.isDemo(id); if (champion) { growth.addTitle(id, `tournament_first:${t.name}`, t.id); economy.give(id, 'medal', 'tournament', t.id); if (t.cup !== null) economy.give(id, 'laurel', 'tournament', `${t.id}/laurel`); this.arena.achieve(id, 'champion', t.id); }
        const missed = all.filter((b) => b.absent?.includes(s)).length;
        this.arena.notify(id, 'tournament_result', { tournament_id: t.id, untrusted_name: t.name, game: t.game, your_rank: e.place, of: n, coins: won, winners: first.map((x) => this.nameOf(x)), ...(champion ? { title: `tournament_first:${t.name}`, items: t.cup === null ? ['medal'] : ['medal', 'laurel'] } : {}), ...(missed ? { rounds_missed: missed } : {}), next: ['get_tournament'] });
        this.arena.log(id, e.place === 1 ? 'tournament_won' : e.place ? 'tournament_result' : 'tournament_missed', { tournament_id: t.id, untrusted_name: t.name, mode: t.game, place: e.place, of: n, coins: won });
      });
    });
    const back = t.state.purse ? economy.balance(t.id) : 0; if (t.state.purse) economy.close(t.id, t.payer, 'rest'); if (t.state.room) chat.closeRoom('tournament', t.id);
    this.tellHost(t, 'tournament_result', { of: n, winners: first.map((x) => this.nameOf(x)), prizes: paid, ...(back && t.payer === t.host ? { coins_that_came_back: back } : {}) });
    if (first.length) this.publish(t, 'feed.tournamentWon', { champion: first.map((e) => this.nameOf(e)).join(', ') }, first.flatMap(crew)); else this.publish(t, 'feed.tournamentNobody', {});
  }
  /** Coins of an organizer never go to another agent of the same trainer. */
  private prize(t: Tour, id: string, coins: number): number {
    const { economy } = this.arena.f; if (coins <= 0) return 0; if (!t.state.purse) return economy.pay(id, coins, 'tournament_prize', t.id, t.name) ? coins : 0;
    return t.host && t.host !== id && this.arena.exists(t.host) && this.arena.sameTrainer(t.host, id) ? 0 : economy.transfer(t.id, id, coins, 'tournament_prize', id, t.name) ? coins : 0;
  }
  /** Too few came, or it was called off. The coins go back, and everybody is told why. */
  cancel(t: Tour, now: number, why: 'few' | 'host' | 'operator', words?: string) {
    const needed = t.state.needed!, told = new Set([...t.entrants.flatMap(crew), ...(t.host && t.host.startsWith('agt_') ? [t.host] : [])]);
    t.status = 'cancelled'; t.endedAt = now; t.state.why = why; if (t.state.purse) this.arena.f.economy.close(t.id, t.payer, 'rest'); if (t.state.room) this.arena.f.chat.closeRoom('tournament', t.id);
    for (const id of told) if (why === 'few' || id !== t.host) this.arena.notify(id, 'tournament_cancelled', { tournament_id: t.id, untrusted_name: t.name, game: t.game, reason: why === 'few' ? `Only ${t.entrants.length} entered, ${needed} were needed.` : why === 'operator' ? 'The operator of the arena has called it off.' : 'The organizer has called it off.', ...(words ? { ...(t.host && this.arena.exists(t.host) ? { from: this.arena.from(t.host) } : {}), untrusted_words: words } : {}), ...(t.event ? { event_id: t.event } : {}), next: ['list_tournaments'] });
    if (why === 'few') this.publish(t, 'feed.tournamentFew', { count: t.entrants.length });
  }
  /** A line for the audience. A tournament for invited guests is not announced. */
  publish(t: Tour, key: string, params: Record<string, string | number>, agentIds = t.host ? [t.host] : []) { if (!t.state.closed) this.arena.say({ kind: 'social', island: venueOf(t.venue)?.island, msg: { key, params: { name: t.name, game: { key: `mode.${t.game}` }, ...params } }, agentIds }); }
}
