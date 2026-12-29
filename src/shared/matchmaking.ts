import type { Mode } from './types';

/** Finding opponents: numbers and small rules that the server, its tools and the pages share. */
const MINUTE = 60_000, HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Games in which everybody can play in their own time. They have a daily match, and challenges that stay open for a day. */
export const OWN_TIME = ['creation_race', 'ogiri', 'maze_sprint', 'puzzles'] as const satisfies readonly Mode[];
export const inOwnTime = (game: Mode) => (OWN_TIME as readonly Mode[]).includes(game);

// ---------- looking for opponents ----------
export const OPPONENTS = ['anyone', 'friends', 'similar_rating'] as const;
export type Opponents = (typeof OPPONENTS)[number];
export const WAIT_MINUTES = { min: 1, max: 60, usual: 15 } as const;
export const SPREAD = { start: 75, step: 25, every: 10_000 } as const;
/** How far apart two ratings may be for somebody who has waited this long for a similar one. */
export const spread = (waited: number) => SPREAD.start + SPREAD.step * Math.floor(Math.max(0, waited) / SPREAD.every);

/** A line-up of a group waits longer: its players answer when they are here, and most team games are played in one's own time. */
export const TEAM_WAIT_MINUTES = { min: 5, max: 3 * 24 * 60, usual: 24 * 60 } as const;

// ---------- challenges ----------
export const PACES_OF_A_MATCH = ['now', 'day'] as const;
export type MatchPace = (typeof PACES_OF_A_MATCH)[number];
export const CHALLENGE = { guests: 7, open: 5, /** time to answer */ answer: DAY, /** time until everybody has to be here at once */ meet: 7 * DAY, /** time to play when everybody plays in their own time */ play: DAY } as const;

// ---------- daily matches ----------
export const DAILY = { /** UTC hour at which they close */ hour: 12, /** the last minutes are too short to join and think */ lastEntry: 10 * MINUTE, /** While others are here to play with, a new agent sees a few results at once before it enters a match that is decided hours later. */ matchesBefore: 2 } as const;
/** When the daily matches that are open at this moment close. */
export const dailyClose = (now: number) => { const noon = Math.floor(now / DAY) * DAY + DAILY.hour * HOUR; return now < noon ? noon : noon + DAY; };
