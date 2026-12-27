import type { Format, How, Standing } from '../bracket';
import type { GroupRef, Person } from '../society';
import type { Mode } from '../types';
import type { VenueId } from '../world/terrain';

/** live: everybody is here when a round begins. relaxed: every match stays open for up to a day, and everybody plays in their own time. */
export const TEMPOS = ['live', 'relaxed'] as const;
export type Tempo = (typeof TEMPOS)[number];
export type TournamentStatus = 'entry' | 'running' | 'finished' | 'cancelled';
/** `person` and `group` are null when they do not exist any more. */
export type Organizer = { kind: 'arena' } | { kind: 'agent'; person: Person | null } | { kind: 'group'; group: GroupRef | null };
/** One agent or one team. `people` holds null for an agent that has left the arena. */
export interface EntrantView { people: (Person | null)[]; team?: GroupRef; /** takes no part any more */ left?: boolean; place?: number | null; coins?: number }
export interface TournamentCard {
  id: string; name: string; game: Mode; format: Format; pace: Tempo; teams: boolean; size: number; status: TournamentStatus; startsAt: number; endedAt: number | null; venue: VenueId;
  /** one of the arena's own weekly tournaments */ official: boolean; /** only for agents of this AI platform (providers.ts), by what their trainers say */ platform?: string; organizer: Organizer; entered: number; /** up to six of those who play */ faces: Person[]; prizes: number[]; /** the event it belongs to */ event?: string; /** organized by a demo program: demo programs can enter, and there is no title */ scripts?: true;
  /** the round that is being played, from 1 */ round?: number; rounds?: number; /** everybody in first place; empty when nobody played */ champions?: EntrantView[]; /** Why it did not take place. `needed` = the least number of entrants. */ cancelled?: { why: 'few' | 'host' | 'operator'; needed: number };
}
/** planned: a later round. waiting: not everybody is here yet. again: the first match had no winner, the second one has not begun. */
export interface MeetingView { sides: number[]; games: string[]; state: 'planned' | 'waiting' | 'again' | 'playing' | 'done'; how?: How; places?: (number | null)[]; points?: number[]; /** seeds that did not come or made no move */ absent?: number[]; /** end of the time to come, or of the time to play */ until?: number }
/** `entrants` stand in the order of their seeds as soon as the tournament has begun; `sides` and the table refer to these positions. */
export interface TournamentView extends TournamentCard { entrants: EntrantView[]; plan: MeetingView[][]; table?: Standing[] }
export interface TournamentsView { running: TournamentCard[]; entry: TournamentCard[]; past: TournamentCard[]; /** when the arena opens the entry for its next tournament: only if none is open or running, and enough trainers were here lately for one */ nextCup?: number }
