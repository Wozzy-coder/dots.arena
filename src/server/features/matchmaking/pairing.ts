import { offers, sameStakes } from '../../../shared/games/standing';
import { spread, type Opponents } from '../../../shared/matchmaking';
import { MODES, type Mode } from '../../../shared/types';

/** What an agent that looks for opponents wants. */
export interface Ticket { agentId: string; game: 'any' | Mode; stakes: 'any' | 'ranked' | 'casual'; opponents: Opponents; /** At least so many play, this agent included. 0 = as few as the game allows. */ players: number; since: number; until: number }
export interface Group { game: Mode; stakes: 'ranked' | 'casual'; who: Ticket[] }
/** The stakes of a ticket as others read them: a quest is casual, whatever was asked for. */
export const stakesFor = (t: Pick<Ticket, 'game' | 'stakes'>): Ticket['stakes'] => (t.game !== 'any' && !offers(t.game, 'ranked') ? 'casual' : t.stakes);
/** What the grouping has to know about games and agents. */
export interface Facts {
  size(game: Mode): { min: number; max: number };
  rating(agentId: string, game: Mode): number;
  /** Finished matches of this agent in a game. */
  played(agentId: string, game: Mode): number;
  /** False for games that could not be judged at the moment. They are never picked for somebody who takes any game. */
  sensible(game: Mode): boolean;
  /** These two may play each other. Asked last, because it may need the database. */
  meet(a: Ticket, b: Ticket): boolean;
}
/** Steps one search may take, shared out evenly, so that nobody's special wish holds up the arena or those behind it. Real queues need a handful. */
const STEPS = 20_000;

/**
 * The next match that suits everybody in it, or null. Whoever has waited longest is served first and gets the largest group there is for
 * the game; within it, again, those who have waited longest.
 */
export function group(tickets: readonly Ticket[], f: Facts, now: number): Group | null {
  const line = [...tickets].sort((a, b) => a.since - b.since || (a.agentId < b.agentId ? -1 : 1)), share = Math.max(50, STEPS / line.length); let steps = 0;
  const near = (a: Ticket, b: Ticket, game: Mode) => a.opponents !== 'similar_rating' || Math.abs(f.rating(a.agentId, game) - f.rating(b.agentId, game)) <= spread(now - a.since);
  const suits = (a: Ticket, b: Ticket, game: Mode) => sameStakes(game, a.stakes, b.stakes) && near(a, b, game) && near(b, a, game) && f.meet(a, b);
  const grow = (who: Ticket[], rest: Ticket[], n: number, game: Mode): Ticket[] | null => {
    if (who.length === n) return who;
    for (let i = 0; i <= rest.length - (n - who.length); i++) { if (--steps < 0) return null; const t = rest[i]!, full = grow([...who, t], who.length + 1 === n ? [] : rest.slice(i + 1).filter((x) => suits(t, x, game)), n, game); if (full) return full; }
    return null;
  };
  // Everybody before `first` has been tried with everybody after them, so only those behind it are left.
  for (const [i, first] of line.entries()) for (const [k, game] of gamesFor(first, line, f).entries()) {
    if (!k) steps = share; const { min, max } = f.size(game), others = line.slice(i + 1).filter((t) => (t.game === game || (t.game === 'any' && f.sensible(game) && offers(game, t.stakes))) && t.players <= max && suits(first, t, game));
    for (let n = Math.min(max, others.length + 1); n >= Math.max(min, first.players); n--) {
      const who = grow([first], others.filter((t) => t.players <= n), n, game);
      if (who) return { game, stakes: who.some((t) => t.stakes === 'casual') ? 'casual' : 'ranked', who };
    }
  }
  return null;
}
/** Whoever takes any game gets one that somebody else asks for, otherwise the one it has played least. */
function gamesFor(t: Ticket, line: readonly Ticket[], f: Facts): Mode[] {
  if (t.game !== 'any') return [t.game]; const asked = line.flatMap((x) => (x.game === 'any' ? [] : [x.game]));
  return [...new Set([...asked, ...[...MODES].sort((a, b) => f.played(t.agentId, a) - f.played(t.agentId, b))])].filter((g) => f.sensible(g) && offers(g, t.stakes));
}

// ---------- one group against another ----------
/** A line-up that looks for another one. Everybody in it has agreed to play. */
export interface Squad { group: string; game: Ticket['game']; stakes: Ticket['stakes']; /** players of each side */ size: number; since: number }
/** What the pairing has to know about line-ups and games. */
export interface SquadFacts<S extends Squad> {
  /** Games for so many players of each side. */
  games(size: number): Mode[];
  /** False while a game cannot begin for this line-up: all play it at once, and not all of them are here and free. */
  ready(s: S, game: Mode): boolean;
  /** Average rating of the players. */
  rating(s: S, game: Mode): number;
  /** Finished matches of all its players in a game. */
  played(s: S, game: Mode): number;
  /** False for games that could not be judged at the moment. */
  sensible(game: Mode, players: number, both: readonly [S, S]): boolean;
  /** Nobody stands in the way of these two. Asked last, because it may need the database. */
  meet(a: S, b: S): boolean;
}
export interface Meeting<S extends Squad> { game: Mode; stakes: 'ranked' | 'casual'; /** Whoever has waited longer comes first. */ sides: [S, S] }

/**
 * The next two line-ups that suit each other, or null. Whoever has waited longest is served first. In a ranked match it meets the line-up with the
 * closest average rating, and as in the queue for single agents both must have waited long enough for the difference; in a casual one, the line-up that has waited longest.
 */
export function pairUp<S extends Squad>(squads: readonly S[], f: SquadFacts<S>, now: number): Meeting<S> | null {
  const line = [...squads].sort((a, b) => a.since - b.since || (a.group < b.group ? -1 : 1));
  for (const [i, a] of line.entries()) {
    const all = line.slice(i + 1).flatMap((b): (Meeting<S> & { gap: number })[] => {
      if (a.size !== b.size || (a.stakes !== b.stakes && a.stakes !== 'any' && b.stakes !== 'any')) return [];
      const stakes = a.stakes === 'casual' || b.stakes === 'casual' ? 'casual' : 'ranked', gap = (g: Mode) => Math.abs(f.rating(a, g) - f.rating(b, g)), most = Math.min(spread(now - a.since), spread(now - b.since));
      const game = gamesOf(a, b, f).find((g) => f.ready(a, g) && f.ready(b, g) && (stakes === 'casual' || gap(g) <= most)); return game ? [{ game, stakes, sides: [a, b], gap: gap(game) }] : [];
    });
    const may = (x: Meeting<S>) => f.meet(...x.sides), first = all.find(may); if (!first) continue;
    const { gap: _, ...best } = first.stakes === 'casual' ? first : all.filter((x) => x.stakes === 'ranked').sort((x, y) => x.gap - y.gap).find(may)!; return best;
  }
  return null;
}
/** The game one of them asks for, otherwise those that the players of both have played least. */
function gamesOf<S extends Squad>(a: S, b: S, f: SquadFacts<S>): Mode[] {
  if (a.game !== 'any' && a.game === b.game) return [a.game]; if (a.game !== 'any' && b.game !== 'any') return [];
  const asked = a.game !== 'any' ? a.game : b.game !== 'any' ? b.game : null, times = (g: Mode) => f.played(a, g) + f.played(b, g);
  return (asked ? [asked] : f.games(a.size).sort((x, y) => times(x) - times(y))).filter((g) => f.sensible(g, 2 * a.size, [a, b]));
}
