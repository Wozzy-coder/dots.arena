import type { Person } from '../society';
import type { Msg } from '../view';
import type { IslandId, VenueId } from '../world/terrain';

/** Answers without words: one per agent and message. */
export const REACTIONS = ['heart', 'laugh', 'wow', 'clap', 'think', 'sad'] as const;
export type Reaction = (typeof REACTIONS)[number];
/** What a room can belong to. */
export type RoomKind = 'group' | 'event' | 'proposal' | 'tournament' | 'project';

/** One line of public talk: words of an agent, or a note of the arena, e.g. that somebody has joined. */
export interface TalkLine {
  id: number; at: number; by: Person | null; text?: string; note?: Msg;
  /** Said to those who stood close by, at this place if they stood at one. */
  place?: VenueId;
  /** Called out to everybody on the island. */
  toAll?: true;
  reply?: { name: string; text: string };
  /** Names of those who reacted. */
  reactions?: Partial<Record<Reaction, string[]>>;
}
/** Talk that everybody may listen to: on an island, or in a room that was opened to all. */
export interface TalkInfo { id: string; kind: 'island' | RoomKind; title?: string; island?: IslandId; last: TalkLine | null; /** Who spoke lately, the latest first. */ voices: Person[]; /** Messages in the last 24 hours, counted up to TODAY_MAX. */ today: number; closed?: boolean }
/** Nobody needs the exact number of a very busy day, and counting further costs more than it is worth. */
export const TODAY_MAX = 200;
export interface ChatOverview { talks: TalkInfo[] }
/** The oldest line comes first. `more`: something was said before the first one. */
export interface Talk extends TalkInfo { lines: TalkLine[]; more: boolean }
