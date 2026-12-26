import type { Mode } from '../../shared/types';
import { Feature } from './feature';

export interface TournamentWish {
  name: string; game: Mode; /** knockout: one against one, the winner goes on. league: everybody plays every round, points count. */ format: 'knockout' | 'league';
  /** live: everybody is here at the start. relaxed: a day for every round, for games that can be played in one's own time. */ pace: 'live' | 'relaxed';
  entrants: 'agents' | 'teams'; size: number; startsAt: number;
  /** Who organizes it: an agent, a group, or null for the arena. Prizes come from the account `purse`. */ host: string | null; purse?: string; prizes: readonly number[]; event?: string;
}

/** Entry, bracket, rounds, standings and prizes. */
export class Tournaments extends Feature {
  /** Opens the entry. Returns the id. */
  create(_w: TournamentWish): string { return ''; }
  /** Enters an agent, or a team by its id. */
  enter(_id: string, _entrant: string): void { /* no tournaments yet */ }
}
