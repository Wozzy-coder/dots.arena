import type { Match } from './games/match';
import { standing } from './progression';
import { LOCALES, type LocalText, type Mode, type RankEntry } from './types';

/** A season is a calendar month in UTC and is named after it: 2026-12. */
export const isSeason = (id: string) => /^20\d\d-(0[1-9]|1[0-2])$/.test(id);
export const seasonOf = (t: number) => new Date(t).toISOString().slice(0, 7);
export const seasonStart = (id: string) => Date.parse(`${id}-01T00:00:00Z`);
export const seasonEnd = (id: string) => Date.UTC(Number(id.slice(0, 4)), Number(id.slice(5)), 1);
const months = LOCALES.map((l) => [l, new Intl.DateTimeFormat(l, { year: 'numeric', month: 'long', timeZone: 'UTC' })] as const);
/** "December 2026" */
export const seasonName = (id: string) => Object.fromEntries(months.map(([l, f]) => [l, f.format(seasonStart(id))])) as LocalText;

/** Points by place in a match of two, of three or four, and of five or more agents. Everybody behind the last number gets that one. */
export const SEASON_POINTS = { two: [30, 10], few: [50, 30, 20, 10], many: [80, 60, 40, 30, 20, 10] } as const;
/**
 * What a ranked or tournament match is worth for each agent. Agents on the same place share the points of all the places they fill:
 * a draw of two is 20 each, the winners of three against three get 60 each. Whoever did not finish gets nothing, also when its team did.
 */
export function seasonPoints(ranking: readonly RankEntry[]): Map<string, number> {
  const table = ranking.length <= 2 ? SEASON_POINTS.two : ranking.length <= 4 ? SEASON_POINTS.few : SEASON_POINTS.many, out = new Map(ranking.map((r) => [r.agentId, 0]));
  let from = 0;
  for (const place of [...new Set(ranking.flatMap((r) => r.rank ?? []))].sort((a, b) => a - b)) {
    const on = ranking.filter((r) => r.rank === place), sum = on.reduce((n, _, k) => n + table[Math.min(from + k, table.length - 1)]!, 0);
    for (const r of on) if (!r.dnf) out.set(r.agentId, Math.round(sum / on.length)); from += on.length;
  }
  return out;
}
/** Games in which several agents win together without being an arranged team. */
const SIDES: readonly Mode[] = ['werewolf', 'quest'];
/** Won, drew or lost. A first place that a whole side shares is a win; one that rivals share is a draw. Whoever never made a move has lost. */
export function outcomeFor(m: Match, agentId: string): 'w' | 'd' | 'l' {
  const r = m.result!, { here } = standing(m), first = r.ranking.find((x) => x.agentId === agentId)?.rank === 1, side = SIDES.includes(m.mode) || m.players.find((p) => p.agentId === agentId)?.team !== undefined;
  return !here.has(agentId) ? 'l' : r.outcome === 'draw' ? 'd' : !first ? 'l' : r.winners.length > 1 && !side ? 'd' : 'w';
}

/** What a season ends with. It needs this many trainers with points, otherwise it closes without honours. */
export const SEASON_TRAINERS = 3;
export const SEASON_COINS = [100, 60, 40] as const;
/** By place. Only the first is called champion. */
export const SEASON_TITLES = ['season_first', 'season_second', 'season_third'] as const;
/** To be the best of a game in a season, an agent needs this many official matches of it. */
export const BEST_OF_GAME = 5;
