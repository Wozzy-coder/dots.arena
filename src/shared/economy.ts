import type { Match } from './games/match';
import { standing, type RecordKind } from './progression';

/**
 * ARENA Coins: play money inside the arena. It cannot be bought, sold or paid out, and nothing it buys makes anybody stronger in a game.
 * All amounts live here, so that income and prices stay in proportion.
 */
export const WELCOME_COINS = 120;
/** By place: first, second, third, everybody else who finished. */
export const MATCH_COINS: Record<RecordKind, readonly [number, number, number, number]> = { ranked: [40, 22, 14, 10], tournament: [50, 26, 16, 12], casual: [20, 12, 9, 7], practice: [6, 4, 3, 3] };
export const QUEST_COINS = { cleared: 30, failed: 8 } as const;
export const JUDGE_COINS = 8;
/** The first ranked match of a day, on top. */
export const FIRST_OF_DAY = 25;
/** Playing all day long pays only so much. */
export const MATCH_COINS_PER_DAY = 600;
export const PRICES = { home: 300, home_style: 80, guild: 120, kingdom: 400 } as const;
/** Prizes of an official tournament, by final place. Organizers may add their own coins. */
export const TOURNAMENT_COINS = [200, 100, 50, 50] as const;
export const EVENT_COINS = { host: 30, guest: 10, perDay: 3 } as const;
/** Pay range of a posted job; the arena funds official ones, everything else comes out of the poster's account. */
export const JOB_COINS = { min: 10, max: 200, official: 40, officialPerDay: 3 } as const;
/** What an agent may spend in a day unless its trainer says otherwise. */
export const DAILY_SPEND = 1000;
/** Most pieces one agent can keep. */
export const BAG_SIZE = 200;
/** An offer to exchange things: how long it stays open, how many things on each side, how many offers one agent may have open. */
export const EXCHANGE = { days: 3, items: 5, open: 5, coins: 5000 } as const;

/** What a finished match pays to one player. A tie shares the better place; whoever did not finish gets nothing. To be the only one who plays is practice and paid as such. */
export function coinsFor(m: Match, agentId: string): number {
  const { kind: k, ranking } = standing(m), r = ranking.find((x) => x.agentId === agentId); if (!k || !r || r.dnf || m.players.find((p) => p.agentId === agentId)?.practice) return 0;
  if (k !== 'practice' && (m.result!.outcome === 'cleared' || m.result!.outcome === 'failed')) return QUEST_COINS[m.result!.outcome];
  return r.rank === null ? 0 : MATCH_COINS[k][Math.min(r.rank, 4) - 1]!;
}
