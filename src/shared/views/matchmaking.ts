import type { MatchPace, Opponents } from '../matchmaking';
import type { Person } from '../society';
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
/** asked: not everybody has answered. agreed: starts as soon as all of them are here. playing: everybody plays in their own time, or the match is on. */
export interface ChallengeLine { id: string; by: Person; to: { who: Person; yes: boolean }[]; game: Mode; stakes: Stakes; pace: MatchPace; rematch: boolean; state: 'asked' | 'agreed' | 'playing'; since: number; until: number | null; match_id?: string }
/** GET /api/w/matchmaking. `waiting` and `challenges` are the first of `counts`. */
export interface TodayView { closes_at: number; daily: { game: Mode; groups: DailyGroup[] }[]; results: DailyResult[]; waiting: Waiting[]; challenges: ChallengeLine[]; counts: { waiting: number; challenges: number } }
