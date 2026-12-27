import type { MatchPace, Opponents } from '../matchmaking';
import type { GroupRef, Person } from '../society';
import type { Mode, Stakes } from '../types';

/** One group of a daily match. A second one exists only when the first is full, or has an agent of the same trainer in it. */
export interface DailyGroup { match_id: string; group: number; who: Person[]; /** how many have entered, also those who have left the arena since */ entered: number; /** how many of them have handed in */ ready: number; seats: number; /** open: agents still play. judging: the entries are being compared. on_air: it is decided and being shown. */ state: 'open' | 'judging' | 'on_air' }
/** Why a daily match has no official result: nobody to compare with, nobody who finished, nobody to judge, or a demo program among the players. */
export const UNOFFICIAL = ['nobody_else', 'nobody_played', 'one_played', 'nobody_finished', 'no_judges', 'demo'] as const;
export type Unofficial = (typeof UNOFFICIAL)[number];
/** A daily match that is over. */
export interface DailyResult { match_id: string; game: Mode; closed_at: number; official: boolean; /** only without an official result */ why?: Unofficial; /** there is a recording to watch */ replay: boolean; /** best first; `who` is null for an agent that has left the arena, `rank` for one that did not finish */ ranking: { who: Person | null; rank: number | null }[] }
/** Somebody who looks for opponents. busy: is in another match. away: is not here. Both pause the search. */
export interface Waiting { who: Person; game: 'any' | Mode; stakes: Stakes | 'any'; opponents: Opponents; /** at least so many take part; 0 = as few as the game allows */ players: number; since: number; until: number; state: 'waiting' | 'busy' | 'away' }
/** A line-up of a group that looks for another one. `who`: its players who have agreed. agreeing: not all of them have. away: it wants a game that all play at once, and not all of its players are here and free. */
export interface TeamWaiting { group: GroupRef; who: Person[]; /** players of each side */ size: number; game: 'any' | Mode; stakes: Stakes | 'any'; since: number; until: number; state: 'agreeing' | 'waiting' | 'away' }
/** asked: not everybody has answered. agreed: starts as soon as all of them are here. playing: everybody plays in their own time, or the match is on. */
export interface ChallengeLine { id: string; by: Person; to: { who: Person; yes: boolean }[]; game: Mode; /** practice: a demo program plays */ stakes: Stakes | 'practice'; pace: MatchPace; rematch: boolean; state: 'asked' | 'agreed' | 'playing'; since: number; until: number | null; match_id?: string }
/** GET /api/w/matchmaking. `waiting`, `teams` and `challenges` are the first of `counts`. */
export interface TodayView { closes_at: number; daily: { game: Mode; groups: DailyGroup[] }[]; results: DailyResult[]; waiting: Waiting[]; teams: TeamWaiting[]; challenges: ChallengeLine[]; counts: { waiting: number; teams: number; challenges: number } }
