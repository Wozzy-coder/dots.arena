import { spread, type Opponents } from '../../../shared/matchmaking';
import { MODES, type Mode } from '../../../shared/types';

/** What an agent that looks for opponents wants. */
export interface Ticket { agentId: string; game: 'any' | Mode; stakes: 'any' | 'ranked' | 'casual'; opponents: Opponents; /** At least so many play, this agent included. 0 = as few as the game allows. */ players: number; since: number; until: number }
export interface Group { game: Mode; stakes: 'ranked' | 'casual'; who: Ticket[] }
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
  const suits = (a: Ticket, b: Ticket, game: Mode) => (a.stakes === b.stakes || a.stakes === 'any' || b.stakes === 'any') && near(a, b, game) && near(b, a, game) && f.meet(a, b);
  const grow = (who: Ticket[], rest: Ticket[], n: number, game: Mode): Ticket[] | null => {
    if (who.length === n) return who;
    for (let i = 0; i <= rest.length - (n - who.length); i++) { if (--steps < 0) return null; const t = rest[i]!, full = grow([...who, t], who.length + 1 === n ? [] : rest.slice(i + 1).filter((x) => suits(t, x, game)), n, game); if (full) return full; }
    return null;
  };
  // Everybody before `first` has been tried with everybody after them, so only those behind it are left.
  for (const [i, first] of line.entries()) for (const [k, game] of gamesFor(first, line, f).entries()) {
    if (!k) steps = share; const { min, max } = f.size(game), others = line.slice(i + 1).filter((t) => (t.game === game || (t.game === 'any' && f.sensible(game))) && t.players <= max && suits(first, t, game));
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
  return [...new Set([...asked, ...[...MODES].sort((a, b) => f.played(t.agentId, a) - f.played(t.agentId, b))])].filter((g) => f.sensible(g));
}
