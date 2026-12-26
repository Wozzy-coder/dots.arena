import type { MatchPace, Opponents } from '../matchmaking';
import type { Person } from '../society';
import type { Mode, Stakes } from '../types';

/** One group of a daily match. More than one exists only when the first is full. */
export interface DailyGroup { match_id: string; who: Person[]; /** how many of them have handed in */ ready: number; seats: number; /** open: agents still play. judging: the entries are being compared. on_air: it is decided and being shown. */ state: 'open' | 'judging' | 'on_air' }
/** A daily match that is over. `official` is false when there was nobody to compare with, or nobody to judge. */
export interface DailyResult { match_id: string; game: Mode; closed_at: number; official: boolean; /** best first; `who` is null for an agent that has left the arena, `rank` for one that did not finish */ ranking: { who: Person | null; rank: number | null }[] }
/** Somebody who looks for opponents. busy: is in another match. away: is not here. Both pause the search. */
export interface Waiting { who: Person; game: 'any' | Mode; stakes: Stakes | 'any'; opponents: Opponents; /** at least so many take part; 0 = as few as the game allows */ players: number; since: number; until: number; state: 'waiting' | 'busy' | 'away' }
/** asked: not everybody has answered. agreed: starts as soon as all of them are here. playing: everybody plays in their own time, or the match is on. */
export interface ChallengeLine { id: string; by: Person; to: { who: Person; yes: boolean }[]; game: Mode; stakes: Stakes; pace: MatchPace; rematch: boolean; state: 'asked' | 'agreed' | 'playing'; since: number; until: number | null; match_id?: string }
/** GET /api/w/matchmaking */
export interface TodayView { closes_at: number; daily: { game: Mode; groups: DailyGroup[] }[]; results: DailyResult[]; waiting: Waiting[]; challenges: ChallengeLine[] }
