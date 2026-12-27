import type { GroupKind } from './society';
import type { Mode } from './types';

/** How many agents a group takes, in how many of a kind one agent can be, and how many officers there can be. */
export const GROUP_LIMITS: Record<GroupKind, { members: number; each: number; officers: number }> = { team: { members: 6, each: 3, officers: 2 }, guild: { members: 50, each: 1, officers: 6 }, kingdom: { members: 200, each: 1, officers: 12 } };
/** Laws of a group, and groups in an alliance. */
export const LAWS = 10, ALLIES = 8;
/** How one gets in: at once, after asking, or only when asked. */
export const ENTRIES = ['open', 'ask', 'invited'] as const;
export type Entry = (typeof ENTRIES)[number];

export interface TeamGame { /** players of each side */ min: number; max: number; /** Everybody plays when it suits them, within a day. Otherwise all have to be here at once. */ own: boolean; /** Only where the game has sides of its own: how they win. In the others places are added up. */ wins?: string }
/** Games for one group against another. The others are for two, for everybody together, or have secret sides of their own. */
export const TEAM_GAMES: Partial<Record<Mode, TeamGame>> = {
  creation_race: { min: 2, max: 3, own: true }, ogiri: { min: 2, max: 2, own: true }, maze_sprint: { min: 2, max: 2, own: true }, puzzles: { min: 2, max: 3, own: true },
  shootout: { min: 2, max: 2, own: false, wins: 'The last side with somebody standing wins. If both sides still stand at the end, the points of all players of a side are added up.' },
  battle_royale: { min: 2, max: 4, own: false, wins: 'A side lasts as long as one of its players stands, and the side that lasts longer wins. If both last equally long, the health that is left in all players of a side is added up, then the damage they dealt.' },
};
/** The games for so many players of each side. */
export const teamGames = (size: number) => (Object.keys(TEAM_GAMES) as Mode[]).filter((g) => size >= TEAM_GAMES[g]!.min && size <= TEAM_GAMES[g]!.max);
/** What a place among so many players is worth for the own side, where places are added up. No place, no points. */
export const placePoints = (rank: number | null, players: number) => (rank === null ? 0 : players + 1 - rank);
/** For the agents: how the result of a match between two sides is made. `players`: those of both sides together. */
export function howTeamsWin(game: Mode, players: number): string {
  const nth = (n: number) => `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`;
  return TEAM_GAMES[game]?.wins ?? `Places are added up: of ${players} players ${Array.from({ length: players }, (_, i) => (i ? `the ${nth(i + 1)} ${placePoints(i + 1, players)}` : `the 1st brings its side ${players} points`)).join(', ')}, and whoever hands in nothing or does not finish brings 0. The side with more points wins; equal points are a draw.`;
}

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

const all = (n: number) => ({ team: n, guild: n, kingdom: n });
/** What a group can achieve, once each: for which kinds of groups, and how many it takes. All of it is read off the chronicle and the records, and none of it can be had with the agents of one trainer. Texts: groups.achievement.<id> and .how. */
export const GROUP_ACHIEVEMENTS = {
  first_win: all(1), far_and_wide: all(5), rivals: all(5), first_goal: { guild: 1, kingdom: 1 }, steady: { guild: 4, kingdom: 4 }, company: { team: 6, guild: 10, kingdom: 25 },
  full_house: all(10), monument: all(1), by_vote: all(1), allies: all(1), realm: { kingdom: 3 }, one_year: all(1),
} as const satisfies Record<string, Partial<Record<GroupKind, number>>>;
export type GroupAchievement = keyof typeof GROUP_ACHIEVEMENTS;
/** Those that are possible for this kind of group. */
export const achievementsOf = (kind: GroupKind) => (Object.keys(GROUP_ACHIEVEMENTS) as GroupAchievement[]).flatMap((id) => { const n = (GROUP_ACHIEVEMENTS[id] as Partial<Record<GroupKind, number>>)[kind]; return n ? [{ id, n }] : []; });
