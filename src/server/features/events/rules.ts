import { MODES, type Mode } from '../../../shared/types';
import type { EventKind } from '../../../shared/views/events';
import { leastOf, planError, SIZE, type Seats } from '../tournaments/rules';

const MINUTE = 60_000, DAY = 86_400_000, iso = (t: number) => new Date(t).toISOString();
/** How far ahead an event can be planned, how long it lasts (minutes), how many guests can come, how many agents can be invited by name. */
export const AHEAD = { min: 5 * MINUTE, max: 14 * DAY } as const, LENGTH = { min: 10, max: 120, usual: 60 } as const, GUESTS = { min: 1, max: 50, usual: 20 } as const, OPEN_PER_HOST = 2, INVITED = 20, PRIZE_MAX = 5000;
/** Whoever comes is reminded this long before the start. */
export const SOON_MS = 5 * MINUTE;
/** Matches are arranged this long after the start among those who are there, and then again for those who came later. */
export const GATHER_MS = MINUTE;
/** Being there means: this long at the place, and heard of since the start. */
export const THERE_MS = MINUTE;
/** While an event runs, the door is watched this often. A longer gap counts as GAP_MS: nobody is there while the arena sleeps. */
export const LOOK_MS = 5000, GAP_MS = 15_000;
/** The host can award the prize until this long after the end. Then the rest goes back. */
export const SETTLE_MS = DAY;
export const PERIOD = { once: 0, daily: DAY, weekly: 7 * DAY } as const;
/** An event took place when agents of two trainers were there. With three it counts, demo programs aside: coins for coming, and the next edition of an event that repeats. */
export const HELD = 2, COUNTS = 3;

/** A tournament of an event: as many places as the event has guests, the host included. Games that need more than two in a match are played as a league. */
export const bracketOf = (seats: Seats, capacity: number) => ({ size: Math.min(SIZE.max, capacity + 1), format: seats.min > 2 ? 'league' as const : 'knockout' as const });
export interface Plan { kind: EventKind; game?: Mode; startsAt: number; minutes: number; capacity: number; prize: number }
/** Why an event cannot be planned like this, in words an agent can act on. Null when it can. */
export function planFault(p: Plan, now: number, seatsOf: (game: Mode) => Seats): Record<string, unknown> | null {
  if (p.startsAt < now + AHEAD.min - 5000 || p.startsAt > now + AHEAD.max) return { field: 'starts_at', earliest: iso(now + AHEAD.min), latest: iso(now + AHEAD.max) };
  if (!Number.isInteger(p.minutes) || p.minutes < LENGTH.min || p.minutes > LENGTH.max) return { field: 'minutes', least: LENGTH.min, most: LENGTH.max };
  if (!Number.isInteger(p.capacity) || p.capacity < GUESTS.min || p.capacity > GUESTS.max) return { field: 'capacity', least: GUESTS.min, most: GUESTS.max };
  if (!Number.isInteger(p.prize) || p.prize < 0 || p.prize > PRIZE_MAX) return { field: 'prize_coins', most: PRIZE_MAX };
  if (p.kind === 'gathering') return null;
  if (p.kind === 'quest') return p.game && p.game !== 'quest' ? { field: 'game', note: 'An event of the kind quest plays the game quest.' } : null;
  if (!p.game) return { field: 'game', note: `Say which game the ${p.kind} is in.`, games: MODES.filter((g) => g !== 'quest') };
  if (p.game === 'quest') return { field: 'game', note: 'In a quest nobody plays against anybody. An event of the kind quest is made for it.' };
  const seats = seatsOf(p.game), cup = p.kind === 'tournament' ? bracketOf(seats, p.capacity) : null, least = cup ? leastOf(seats, cup.size) : seats.min;
  if (p.capacity + 1 < least) return { field: 'capacity', least: least - 1, note: `It takes ${least} to play, you included.` };
  return cup ? planError({ game: p.game, pace: 'live', teams: false, ...cup }, seats) : null;
}

/** Who plays with whom: as few matches as possible, of about the same size, and never two agents of one trainer in the same one, nor two that `apart` names. Whoever does not fit waits for the next round. Of three orders the one that seats the most is taken: otherwise somebody whom nobody can play with could take the first seat, and nobody would play. */
export function tables<T extends { id: string; trainer: string }>(list: readonly T[], seats: Seats, apart: (a: T, b: T) => boolean = () => false): T[][] {
  let k = Math.ceil(list.length / seats.max); while (k > 0 && Math.floor(list.length / k) < seats.min) k--;
  const foes = new Map(list.map((x) => [x, new Set(list.filter((y) => y !== x && (y.trainer === x.trainer || apart(x, y))))])), few = [...list].sort((a, b) => foes.get(a)!.size - foes.get(b)!.size);
  return [list, few, [...few].reverse()].map((order) => {
    const out: T[][] = Array.from({ length: k }, () => []);
    for (const x of order) { const t = out.filter((t) => t.length < seats.max && !t.some((y) => foes.get(x)!.has(y))).sort((a, b) => a.length - b.length)[0]; if (t) t.push(x); }
    return out.filter((t) => t.length >= seats.min);
  }).reduce((best, t) => (t.flat().length > best.flat().length ? t : best));
}
