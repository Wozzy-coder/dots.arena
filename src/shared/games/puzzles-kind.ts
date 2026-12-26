import type { Rng } from '../rng';
import { ANIMALS, type KindId } from './puzzles-text';
import type { Arg, Form } from './puzzles-words';

/** One sentence: which template of the kind, and what is filled in. */
export type Line = [op: string, ...args: Arg[]];
/** What is asked. The first line is the story, the others are clues. Texts, solutions and scripted players all start from here. */
export interface Asked { kind: KindId; skin: number; lines: Line[]; ask: Arg[] }
/** One attempt. `form` goes into the sentence about the form of the answer; an example in it is never right. */
export interface Draft { lines: Line[]; ask?: Arg[]; form?: Arg[] }
export interface Kind {
  /** Null when the attempt has more than one answer, a clue too many, or is too easy for its level (0 light, 1 normal, 2 hard). */
  make(r: Rng, level: number, skin: number): Draft | null;
  form(p: Asked): Form;
  /** Every right answer, found by trying all possibilities. */
  solve(p: Asked): string[];
  /** Plans only: tells what a plan brings, 0 when it breaks a rule. The right answers are those that bring the most. */
  value?(p: Asked): (plan: readonly string[]) => number;
  /** Statements only: which clue lines are true (null = not a statement). */
  truth?(p: Asked, key: string): (boolean | null)[];
  /** How the answer comes about, as a sentence of the kind. */
  why?(p: Asked, key: string): Line | null;
}

export const num = (a: Arg | undefined) => Number(a), sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0), unique = <T>(xs: readonly T[]) => [...new Set(xs)], between = (r: Rng, lo: number, hi: number) => lo + r.int(hi - lo + 1);
export const animals = (r: Rng, n: number): string[] => r.shuffle(ANIMALS).slice(0, n), without = <T>(xs: readonly T[], gone: readonly Arg[]) => xs.filter((x) => !gone.includes(x as Arg));
export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** The two limits of every level: is `n` between them, and a number between them. */
type Limits = readonly (readonly [number, number])[];
export const inside = (n: number, limits: Limits, level: number) => n >= limits[level]![0] && n <= limits[level]![1], amount = (r: Rng, limits: Limits, level: number) => between(r, limits[level]![0], limits[level]![1]);
const bitCount = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
const made: number[][][] = [[[]]];
/** All orders of 0 … n-1. */
export const orders = (n: number): number[][] => (made[n] ??= orders(n - 1).flatMap((p) => range(0, n - 1).map((i) => [...p.slice(0, i), n - 1, ...p.slice(i)])));

/** One clue, and as bits which possibilities it leaves. That makes it cheap to try many combinations of clues. */
export interface Clue { line: Line; bits: Uint32Array }
export const clue = <T>(line: Line, all: readonly T[], test: (x: T) => boolean): Clue => { const bits = new Uint32Array((all.length + 31) >> 5); all.forEach((x, i) => { if (test(x)) bits[i >> 5]! |= 1 << (i & 31); }); return { line, bits }; };
/** How many possibilities these clues leave together. */
export const count = (some: readonly Clue[]) => { let n = 0; for (let w = 0; w < some[0]!.bits.length; w++) { let m = -1; for (const c of some) m &= c.bits[w]!; n += bitCount(m); } return n; };
/** The fewest possibilities that any two clues alone leave over. The higher, the more has to be thought through at the same time. */
export const openness = (clues: readonly Clue[]) => Math.min(...clues.flatMap((a, i) => clues.slice(i + 1).map((b) => count([a, b]))));
/** Drops every clue without which there is still only one possibility; `first` are the clues that would give the most away. */
export function trim<T>(r: Rng, clues: readonly T[], count: (left: readonly T[]) => number, first: (c: T) => boolean = () => false): T[] {
  let left = [...clues]; const all = r.shuffle(clues);
  for (const c of [...all.filter(first), ...all.filter((x) => !first(x))]) { const rest = left.filter((x) => x !== c); if (rest.length && count(rest) === 1) left = rest; }
  return left;
}
