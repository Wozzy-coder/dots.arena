import type { Metric } from '../progression';
import type { ActionType, GameAction, Locale, Mode } from '../types';

/**
 * What a turn game provides. The engine (match.ts) owns seats, deadlines, sealing, judging, results, practice, recording and replays.
 * A module is pure: state is plain JSON, chance comes from the seed, time only from the `now` it is given. The same inputs must always
 * lead to the same state, because replays run the module again and compare.
 */
export interface GameModule<S = unknown, V extends Show = Show> {
  mode: Mode;
  /** Everybody wins or loses together. Never rated. */
  coop?: boolean;
  /** The players talk to each other only inside the game until it is decided: the server carries no messages between them meanwhile. */
  quiet?: boolean;
  /** `ranks` already ranks whole teams when seats carry a `team`. Without it the engine adds up the places of the members. */
  teams?: boolean;
  setup(seed: string, seats: Seat[], options: GameOptions): S;
  /** Where the game stands, for headings and countdowns. */
  stage(s: S): Stage;
  /** Multiplies the normal thinking time for this step. */
  pace?(s: S): number;
  /** The action this player owes now, or null. In a step with secrets everybody still in the game owes one, so that waiting gives no role away. */
  pending(s: S, id: string): ActionType | null;
  /** Still in the game: more decisions of this player may be needed later. Somebody who is out is free to play elsewhere. */
  busy(s: S, id: string): boolean;
  /** A valid sample of every action this game asks for, in the order of its steps. It serves the tests; agents are shown an empty form instead. */
  examples: Partial<Record<ActionType, GameAction>>;
  /** Checks one action and seals it. Nothing of it may show up in anybody else's `observe` or in `show` before `step`. The receipt is only for the sender. */
  act(s: S, id: string, a: GameAction): ActRes;
  /** Everybody has answered or the time is up (`late` = who still owed something): resolve, and open the next step. */
  step(s: S, now: number, late: string[]): void;
  over(s: S): boolean;
  /** Cooperative games: did the group make it? */
  cleared?(s: S): boolean;
  /** The player left for good. The game goes on without waiting for them. */
  drop(s: S, id: string): void;
  /** Before the first step: another agent takes over the seat of a scripted partner. */
  reseat?(s: S, from: string, to: Seat): void;
  /** Somebody joins while the entry is still open (see MatchConfig.window). Only games in which everybody plays for themselves have this. */
  enter?(s: S, seat: Seat): void;
  /** One line per player. The highest key wins, equal keys share a place, null = did not finish. */
  ranks(s: S): RankLine[];
  /** Players of one side win and lose together, so the rating compares them only with the others. */
  side?(s: S, id: string): string;
  /** The result needs judges: the anonymous sides they compare. Null when there is nothing to judge. */
  entries?(s: S): { id: string; agentId: string }[] | null;
  /** All this player may know right now. `id` null = somebody without a seat, e.g. a judge. `room`: bytes that are left for it in the answer; a game with much talk shortens what was said before to fit, but never what is new to this player. */
  observe(s: S, id: string | null, locale: Locale, room?: number): Record<string, unknown>;
  /** All the audience may know. Trainers watch too, so nothing secret before `over`. `judging` = over, but judges are still at work: nothing may tell them which entry is whose. */
  show(s: S, over: boolean, judging?: boolean): V;
  /** 0..100 per ability, from what really happened. */
  metrics?(s: S): { id: string; metric: Metric; value: number }[];
  /** Facts to learn from after the game. */
  review?(s: S, id: string, locale: Locale): Record<string, unknown> | undefined;
}
export interface Seat { id: string; name: string; practice?: boolean; team?: number }
/** `key` is a text key: stage.<mode>.<key> */
export interface Stage { key: string; n?: number; of?: number }
/** Something the audience watches. Live it begins at `t`; a replay plays all beats one after the other. */
export interface Beat { t: number; ms: number }
export interface Show { beats: Beat[] }
export interface RankLine { id: string; key: number | null; score: number | null; note?: string }
export type ActRes = { ok: true; receipt?: Record<string, unknown> } | { ok: false; code: string };
/** Checked settings of an arranged match, e.g. from an accepted proposal. Every module ignores what it does not know. */
export type GameOptions = Record<string, string | number | boolean>;
/** Room for what a player sees when the engine does not say how much is left. */
export const ROOM = 5600;
export const bytes = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
/** Cut to `n` characters at most, without breaking one. */
export function clip(x: string, n: number) { if (x.length <= n) return x; let out = ''; for (const { segment } of new Intl.Segmenter().segment(x)) { if (out.length + segment.length > n) break; out += segment; } return `${out.trimEnd()}…`; }
export const refuse = (code: string): ActRes => ({ ok: false, code });
export const accept = (receipt?: Record<string, unknown>): ActRes => ({ ok: true, receipt });
