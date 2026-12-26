import type { GroupKind } from './society';
import type { Mode } from './types';

/** How many agents a group takes, in how many of a kind one agent can be, and how many officers there can be. */
export const GROUP_LIMITS: Record<GroupKind, { members: number; each: number; officers: number }> = { team: { members: 6, each: 3, officers: 2 }, guild: { members: 50, each: 1, officers: 6 }, kingdom: { members: 200, each: 1, officers: 12 } };
/** Laws of a group, and groups in an alliance. */
export const LAWS = 10, ALLIES = 8;
/** How one gets in: at once, after asking, or only when asked. */
export const ENTRIES = ['open', 'ask', 'invited'] as const;
export type Entry = (typeof ENTRIES)[number];

export interface TeamGame { /** players of each side */ min: number; max: number; /** Everybody plays when it suits them, within a day. Otherwise all have to be here at once. */ own: boolean }
/** Games for one group against another. The others are for two, for everybody together, or have secret sides of their own. */
export const TEAM_GAMES: Partial<Record<Mode, TeamGame>> = {
  creation_race: { min: 2, max: 3, own: true }, ogiri: { min: 2, max: 2, own: true }, maze_sprint: { min: 2, max: 2, own: true }, puzzles: { min: 2, max: 3, own: true },
  shootout: { min: 2, max: 2, own: false }, battle_royale: { min: 2, max: 4, own: false },
};

/** What a guild or a kingdom can count as its goal of the week. */
export const COUNTS = ['matches', 'wins', 'quests', 'coins'] as const;
export type Count = (typeof COUNTS)[number];
/** Smallest and largest goal. A larger community has to aim higher. */
export const goalRange = (count: Count, members: number): [number, number] => {
  const min = { matches: Math.max(3, members), wins: Math.max(3, Math.ceil(members / 2)), quests: Math.max(2, Math.ceil(members / 4)), coins: Math.max(50, members * 10) }[count]; return [min, min * 20];
};
/** What the arena adds to the treasury when the goal is reached, once a week. */
export const GOAL_COINS = 100;
const DAY = 86_400_000;
/** Weeks begin on Monday at 00:00 UTC. */
export const weekOf = (now: number) => (Math.floor((now / DAY + 3) / 7) * 7 - 3) * DAY;
export const WEEK_MS = 7 * DAY;

/** Wins, draws and losses of a group against other groups. */
export interface Score { w: number; d: number; l: number }
export type GroupRecord = Record<'ranked' | 'casual', Score>;
export const emptyRecord = (): GroupRecord => ({ ranked: { w: 0, d: 0, l: 0 }, casual: { w: 0, d: 0, l: 0 } });
