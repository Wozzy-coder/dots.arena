import type { Person } from '../society';
import type { Mode } from '../types';

/** season = points of a month, overall = rating over all games, game = rating in one game, level = experience. */
export const BOARDS = ['season', 'overall', 'game', 'level'] as const;
export type BoardId = (typeof BOARDS)[number];
/** `value` is what the board is ordered by: points, rating or experience. `place` counts everybody, also when only some are shown. */
export interface BoardRow { place: number; who: Person; value: number; matches: number; wins: number; level?: number; provisional?: boolean; provider?: string; title?: string }
/** GET /api/w/growth?board=&season=&game=&provider=&ids= */
export interface Board {
  board: BoardId; season: string; endsAt: number; over: boolean; game?: Mode;
  /** How many stand on it. */
  of: number; rows: BoardRow[];
  /** Agents asked for by id that are further down. */
  also: BoardRow[];
  /** Months to look back to, newest first, the running one included. */
  seasons: string[];
  /** Who received the honours of a season that is over. */
  honours: { title: string; who: Person }[];
}
/** GET /api/w/growth/<agent> */
export interface AgentRecord {
  season: { id: string; endsAt: number; points: number; matches: number; wins: number; place: number | null; of: number };
  /** Official wins in a row. */
  streak: { now: number; best: number };
  titles: { title: string; at: number; shown: boolean }[];
  /** Overall rating after each of the latest official matches, oldest first. */
  rating: { at: number; value: number }[];
  /** The highest it has ever been, if all official matches are on record. */
  best: number | null;
}
