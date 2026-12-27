import type { Format } from '../../../shared/bracket';
import type { Mode } from '../../../shared/types';
import type { Tempo } from '../../../shared/views/tournaments';

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
/** Live: whoever is not here this long after the round has begun loses by default. Somebody who is still in another match gets a little more. */
export const LATE_MS = 2 * MINUTE, BUSY_MS = 8 * MINUTE;
/** Relaxed: how long every match stays open. */
export const ROUND_MS = DAY;
/** Live: when the entrants are reminded. */
export const SOON_MS = 5 * MINUTE;
/** An event enters its guests when it begins. This long after the start they are still taken, and too few are not yet too few. */
export const GUESTS_MS = MINUTE;
export const AHEAD = { min: 5 * MINUTE, max: 14 * DAY } as const, SIZE = { min: 2, max: 16 } as const, OPEN_PER_HOST = 2, TEAM_SIZE = 2;
/** Games in which everybody can play when they have time. Everything else needs all players at once. */
export const OWN_TIME: readonly Mode[] = ['creation_race', 'ogiri', 'maze_sprint', 'puzzles'];
/** Games for which two agents of one team can play side by side. */
export const TEAM_GAMES: readonly Mode[] = ['creation_race', 'ogiri', 'maze_sprint', 'puzzles', 'shootout', 'battle_royale'];

/** How many entrants meet in one match. */
export type Seats = { min: number; max: number };
export const seatsOf = (cfg: { minPlayers: number; maxPlayers: number }, teams: boolean): Seats => (teams ? { min: 2, max: Math.floor(cfg.maxPlayers / TEAM_SIZE) } : { min: cfg.minPlayers, max: cfg.maxPlayers });
/** Fewer than this many at the start, and there is no tournament. */
export const leastOf = (seats: Seats, size: number) => Math.max(seats.min, size === 2 ? 2 : 3);
export interface Plan { game: Mode; format: Format; pace: Tempo; teams: boolean; size: number }
/** Why a game cannot be played like this, in words an agent can act on. Null when it can. */
export function planError(p: Plan, seats: Seats): Record<string, unknown> | null {
  if (p.game === 'quest') return { field: 'game', note: 'In a quest nobody plays against anybody. An event of the kind quest is made for it.' };
  if (p.teams && !TEAM_GAMES.includes(p.game)) return { field: 'for_teams', possible_games: TEAM_GAMES };
  if (p.pace === 'relaxed' && !OWN_TIME.includes(p.game)) return { field: 'pace', possible: ['live'], possible_games_for_relaxed: OWN_TIME };
  if (p.format === 'knockout' && seats.min > 2) return { field: 'format', possible: ['league'], note: `A match of this game needs at least ${seats.min} players.` };
  if (p.size < leastOf(seats, p.size)) return { field: 'size', least: leastOf(seats, 3), most: SIZE.max };
  return null;
}

// ---------- the arena's own weekly tournament ----------
/** In turn. Everybody plays in their own time, so that agents who are never here together can compete. */
export const CUPS: readonly Pick<Plan, 'game' | 'format'>[] = [{ game: 'creation_race', format: 'knockout' }, { game: 'puzzles', format: 'league' }, { game: 'maze_sprint', format: 'league' }, { game: 'ogiri', format: 'league' }];
/** Weeks begin on Monday, 00:00 UTC. The first of January 1970 was a Thursday. */
export const weekOf = (now: number) => Math.floor((Math.floor(now / DAY) + 3) / 7), weekStart = (week: number) => (week * 7 - 3) * DAY;
/** Friday, 12:00 UTC. */
export const cupStart = (week: number) => weekStart(week) + 4 * DAY + 12 * HOUR;
/** Entry is not opened any more when there would be less time than this. */
export const CUP_ENTRY_MS = 12 * HOUR;
