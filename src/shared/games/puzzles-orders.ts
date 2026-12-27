import type { Rng } from '../rng';
import { animals, between, clue, count, inside, openness, orders, range, trim, unique, without, type Asked, type Kind, type Line } from './puzzles-kind';
import { ANIMALS, COLOURS } from './puzzles-text';
import { showAnswer, type Arg } from './puzzles-words';

// Q5, and the photo of Q2: who stands where.

/** `at[i]` is the place of thing i, counted from 0. Arguments are things, except the last one of `gap`. */
type At = readonly number[];
type Rule = (at: At, a: number, b: number, c: number) => boolean;
/** Everything that is possible before the first clue, and the rules its clues follow. */
interface Space { rules: Record<string, Rule>; all: readonly At[] }
const off = (at: At, a: number, b: number) => Math.abs(at[a]! - at[b]!);
const row = (last: number): Record<string, Rule> => ({
  before: (at, a, b) => at[a]! < at[b]!, left: (at, a, b) => at[a]! < at[b]!, next: (at, a, b) => at[b]! - at[a]! === 1, beside: (at, a, b) => off(at, a, b) === 1, apart: (at, a, b) => off(at, a, b) !== 1, gap1: (at, a, b) => off(at, a, b) === 2, gap: (at, a, b, c) => off(at, a, b) === c + 1,
  end: (at, a) => at[a]! % last === 0, noend: (at, a) => at[a]! % last !== 0, mid: (at, a) => at[a]! % last !== 0, tween: (at, a, b, c) => (at[a]! - at[b]!) * (at[a]! - at[c]!) < 0, half: (at, a) => at[a]! < 3,
});
/** Around a table with n seats: how many seats b is after a, clockwise. */
const table = (n: number): Record<string, Rule> => { const turn = (at: At, a: number, b: number) => (at[b]! - at[a]! + n) % n, away = (k: number): Rule => (at, a, b) => { const t = turn(at, a, b); return t === k || t === n - k; }, after = (k: number): Rule => (at, a, b) => turn(at, a, b) === k; return { beside: away(1), apart: (at, a, b) => !away(1)(at, a, b, 0), gap1: away(2), gap2: away(3), cw: after(1), cw2: after(2), cw3: after(3) }; };
/** The first half are animals, the second half their hats. */
const hatted = (n: number): Record<string, Rule> => { const { left, next, beside, end } = row(n - 1) as Record<string, Rule> & { left: Rule; next: Rule; beside: Rule; end: Rule }; return { all: () => true, not: (at, a, b) => at[a] !== at[b], left, cleft: left, xleft: left, next, cnext: next, xnext: next, by: beside, cend: end, xend: end }; };
const kept: Record<string, Space> = {}, once = (key: string, f: () => Space) => (kept[key] ??= f());
const inRow = (n: number) => once(`row${n}`, () => ({ rules: row(n - 1), all: orders(n) }));
/** The one asked about is the last thing and sits on place 0, all others follow clockwise. */
const atTable = (n: number) => once(`table${n}`, () => ({ rules: table(n), all: orders(n - 1).map((o) => [...o.map((x) => x + 1), 0]) })), seats = (p: Asked) => { const start = String(p.ask[0]); return [...people(p).filter((x) => x !== start), start]; };
const inHats = (n: number) => once(`hats${n}`, () => ({ rules: hatted(n), all: orders(n).flatMap((a) => orders(n).map((b) => [...a, ...b])) })), worn = (p: Asked) => [...people(p), ...p.lines[1]!.slice(1)];

const test = (space: Space, things: readonly Arg[], [op, ...args]: Line) => { const [a, b, c] = args.map((x) => (typeof x === 'number' ? x : things.indexOf(x))) as [number, number, number], f = space.rules[op]!; return (at: At) => f(at, a, b, c); };
const solutions = (space: Space, things: readonly Arg[], lines: readonly Line[]) => { const ok = lines.slice(1).map((l) => test(space, things, l)); return space.all.filter((at) => ok.every((f) => f(at))); };
/** What stands where, from the first place to the last. */
const seated = (things: readonly Arg[], at: At) => things.map((_, i) => things[at.indexOf(i)]).join(' '), people = (p: Asked) => p.lines[0]!.slice(1).map(String);
/** Tells true things about a hidden order until it is the only one left, then drops what is not needed, the `strong` clues first, of which there are never more than two. Good when any two clues still leave `open` orders. */
function clues(r: Rng, space: Space, things: readonly Arg[], hint: () => Line | null, o: { most: number; open: number; strong: string[] }): Line[] | null {
  const told: Line[] = [], enough = (l: Line) => told.filter((x) => x[0] === l[0] || (o.strong.includes(l[0]) && o.strong.includes(x[0]))).length > 1; let left = space.all;
  for (let i = 0; left.length > 1; i++) { if (i > 80) return null; const l = hint(); if (!l || enough(l)) continue; const rest = left.filter(test(space, things, l)); if (rest.length < left.length) { told.push(l); left = rest; } }
  const some = trim(r, told.map((l) => clue(l, space.all, test(space, things, l))), count, (c) => o.strong.includes(c.line[0]));
  return some.length > 2 && some.length <= o.most && openness(some) >= o.open ? some.map((c) => c.line) : null;
}

/** An answer may have 60 characters, and a star in front of it. */
const LONGEST = 58;
export const line: Kind = {
  make(r, level) {
    const n = [5, 6, 7][level]!, all = animals(r, n), at = r.shuffle(range(0, n - 1)), space = inRow(n);
    const lines = clues(r, space, all, () => {
      const op = r.pick(['before', 'before', 'beside', 'apart', 'gap1', 'gap', 'end', 'mid', 'tween', 'tween', 'half']), [a, b, c] = r.shuffle(range(0, n - 1)) as [number, number, number], g = op === 'gap' ? between(r, 2, 3) : c; if (!space.rules[op]!(at, a, b, g)) return null;
      return ['end', 'mid', 'half'].includes(op) ? [op, all[a]!] : op === 'gap' ? [op, all[a]!, all[b]!, g] : op === 'tween' ? [op, all[a]!, all[b]!, all[c]!] : [op, all[a]!, all[b]!];
    }, { most: [6, 6, 8][level]!, open: [6, 40, 300][level]!, strong: ['gap', 'gap1', 'beside', 'end'] });
    return lines && { lines: [['story', ...all], ...lines], form: r.shuffle(without(ANIMALS, all)).slice(0, 3) };
  },
  form: (p) => ({ t: 'list', of: people(p), n: people(p).length }), solve: (p) => solutions(inRow(people(p).length), people(p), p.lines).map((at) => seated(people(p), at)),
};
export const ring: Kind = {
  make(r, level) {
    const n = [6, 7, 8][level]!, all = animals(r, n); if (showAnswer({ t: 'list', of: all, n }, all.join(' '), 'en').length > LONGEST) return null; const start = all[n - 1]!, at = [...r.shuffle(range(1, n - 1)), 0], turned = ['cw', 'cw2', 'cw3'], space = atTable(n);
    // Clues with a direction never name the one the answer starts with, so the first step is an assumption.
    const lines = clues(r, space, all, () => { const op = r.pick(['beside', 'apart', 'apart', 'gap1', 'gap2', ...turned]), [a, b] = r.shuffle(range(0, n - 1)) as [number, number]; return space.rules[op]!(at, a, b, 0) && !(level && turned.includes(op) && (a === n - 1 || b === n - 1)) ? [op, all[a]!, all[b]!] : null; }, { most: [6, 7, 8][level]!, open: [4, 36, 110][level]!, strong: [...turned, 'beside'] });
    return lines && { lines: [['story', ...r.shuffle(all)], ...lines], ask: [start], form: [start, ...r.shuffle(without(ANIMALS, all)).slice(0, 2)] };
  },
  form: (p) => ({ t: 'list', of: people(p), n: people(p).length }), solve: (p) => solutions(atTable(people(p).length), seats(p), p.lines).map((at) => seated(seats(p), at)),
};
export const hats: Kind = {
  make(r, level) {
    const n = [4, 5, 5][level]!, who = animals(r, n), colours = r.shuffle(COLOURS).slice(0, n), hat = r.shuffle(range(0, n - 1)), at = [...r.shuffle(range(0, n - 1)), ...hat], things: string[] = [...who, ...colours], x = () => r.int(n), c = () => n + r.int(n), space = inHats(n);
    const lines = clues(r, space, things, () => { const op = r.pick(['not', 'not', 'left', 'cleft', 'xleft', 'next', 'cnext', 'xnext', 'by', 'by', 'cend', 'xend']), a = op[0] === 'c' ? c() : x(), b = ['left', 'next'].includes(op) ? x() : c(); return a === b || !space.rules[op]!(at, a, b, 0) ? null : op.endsWith('end') ? [op, things[a]!] : [op, things[a]!, things[b]!]; }, { most: [7, 8, 9][level]!, open: [20, 570, 700][level]!, strong: ['next', 'cnext', 'xnext', 'xend', 'cend'] });
    return lines && { lines: [['story', ...who], ['all', ...colours], ...lines], form: r.shuffle(without(COLOURS, [colours[hat.indexOf(0)]!])).slice(0, 3) };
  },
  form: (p) => ({ t: 'list', of: p.lines[1]!.slice(1).map(String), n: people(p).length }), solve: (p) => { const n = people(p).length; return solutions(inHats(n), worn(p), p.lines).map((at) => seated(worn(p).slice(n), at.slice(n))); },
};
/** A question of the numbers family, but built from the same rules: in how many orders can they stand? */
export const photo: Kind = {
  make(r, level) {
    const n = [5, 6, 7][level]!, all = animals(r, n), draw = (): Line => { const op = r.pick(['beside', 'apart', 'noend', 'end', 'left']), [a, b] = r.shuffle(all) as [string, string]; return op === 'noend' || op === 'end' ? [op, a] : [op, a, b]; }, lines = range(1, [2, 4, 5][level]!).map(draw), names = lines.flatMap((l) => l.slice(1));
    if (unique(lines.map((l) => l[0])).length < lines.length || names.length - unique(names).length < [0, 2, 2][level]!) return null;
    const some = lines.map((l) => clue(l, inRow(n).all, test(inRow(n), all, l))), ways = count(some); return inside(ways, [[8, 60], [16, 200], [60, 900]], level) && some.every((c) => count(some.filter((x) => x !== c)) !== ways) ? { lines: [['story', ...all], ...lines] } : null;
  },
  form: () => ({ t: 'number' }), solve: (p) => [String(solutions(inRow(people(p).length), people(p), p.lines).length)],
};
