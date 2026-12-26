import type { Rng } from '../rng';
import { between, inside, num, range, unique, type Asked, type Kind, type Line } from './puzzles-kind';
import { backwards, digitSum } from './puzzles-numbers';
import { COLOURS, SHAPES, SIZES } from './puzzles-text';
import { LETTERS, TRAITS, type Arg } from './puzzles-words';

// Q3: rules that have to be found.

const three = <T>(r: Rng, xs: readonly T[]) => r.shuffle(xs).slice(0, 3), thing = (...parts: Arg[]) => parts.join('+');

// ------------------------------------------------ nine patches, one missing, some too dirty to see

type Lane = readonly [number, number, number];
type Seen = readonly (string | null)[];
const ROWS: Lane[] = [[0, 1, 2], [3, 4, 5], [6, 7, 8]], COLUMNS: Lane[] = [[0, 3, 6], [1, 4, 7], [2, 5, 8]];
/** Rules that every row (or every column) follows on its own. The first one is for everything, the others only make sense for numbers. */
type Rule3 = (a: string, b: string, c: string) => boolean;
const SAME: Rule3 = (a, b, c) => a === b && b === c, SUMS: Rule3[] = [...[-4, -3, -2, -1, 1, 2, 3, 4].map((step): Rule3 => (a, b, c) => num(b) - num(a) === step && num(c) - num(b) === step), ...[(x: number, y: number) => x + y, (x: number, y: number) => x * y].flatMap((f): Rule3[] => [(a, b, c) => f(num(a), num(b)) === num(c), (a, b, c) => f(num(b), num(c)) === num(a), (a, b, c) => f(num(a), num(c)) === num(b)])];
/** What may stand at `gap`, by any rule that fits what can be seen. */
function missing(see: Seen, gap: number, words: readonly string[], rules: readonly Rule3[]): string[] {
  const fits = (lane: Lane, ok: Rule3, v: string | null) => { const [a, b, c] = lane.map((i) => (i === gap && v ? [v] : see[i] ? [see[i]!] : words)) as [string[], string[], string[]]; return a.some((x) => b.some((y) => c.some((z) => ok(x, y, z)))); };
  const byLane = rules.flatMap((ok) => [ROWS, COLUMNS].flatMap((lanes) => (lanes.every((l) => fits(l, ok, null)) ? words.filter((v) => lanes.every((l) => !l.includes(gap) || fits(l, ok, v))) : [])));
  // Three words, each once in every row and every column. Words that are nowhere to be seen are all alike, so two of them are enough to notice that there is more than one answer.
  const some = [...words.filter((w) => see.includes(w)), ...words.filter((w) => !see.includes(w)).slice(0, 2)], dark = see.flatMap((s, i) => (s === null && i !== gap ? [i] : [])), fills = dark.reduce<string[][]>((all) => all.flatMap((x) => some.map((w) => [...x, w])), [[]]);
  const square = some.filter((v) => fills.some((f) => { const g = see.map((s, i) => s ?? (i === gap ? v : f[dark.indexOf(i)]!)); return unique(g).length === 3 && [...ROWS, ...COLUMNS].every(([a, b, c]) => g[a] !== g[b] && g[b] !== g[c] && g[a] !== g[c]); }));
  return unique([...byLane, ...square]);
}
const PATCH = [TRAITS.n, TRAITS.colour, TRAITS.shape];
export const grid: Kind = {
  make(r, level) {
    type Cell = (y: number, x: number) => string;
    const latin = (xs: readonly string[]): Cell => { const m = three(r, xs), turn = r.pick([1, 2]); return (y, x) => m[(x + y * turn) % 3]!; }, still = (xs: readonly string[]): Cell => { const m = three(r, xs); return (y) => m[y]!; }, flip = (f: Cell): Cell => (r.chance(0.5) ? f : (y, x) => f(x, y));
    const step = r.pick([1, 2, -1, -2]), from = [0, 1, 2].map(() => between(r, step < 0 ? 1 - 2 * step : 1, step < 0 ? 9 : 9 - 2 * step)), pair = [0, 1, 2].map(() => [between(r, 1, 4), between(r, 1, 5)] as const), sums = r.shuffle([0, 1, 2]);
    // The hard ones add two numbers up; which one of the three is the sum, has to be found out.
    const steps: Cell = (y, x) => String(from[y]! + step * x), added: Cell = (y, x) => String([pair[y]![0], pair[y]![1], pair[y]![0] + pair[y]![1]][sums[x]!]), count = flip(level > 1 ? added : r.pick([steps, added])), [c, s] = r.shuffle([latin, level > 1 ? latin : r.pick([latin, latin, still])]) as [typeof latin, typeof latin], colour = flip(c(COLOURS)), shape = flip(s(SHAPES));
    const cells = range(0, 8).map((i) => thing(count(Math.floor(i / 3), i % 3), colour(Math.floor(i / 3), i % 3), shape(Math.floor(i / 3), i % 3))), [gap, ...dirty] = r.shuffle(range(0, 8)).slice(0, [2, 4, 4][level]!) as [number, ...number[]], lines: Line[] = [['story'], ...[0, 1, 2].map((y): Line => ['row', y + 1, ...ROWS[y]!.map((i) => (i === gap ? '?' : dirty.includes(i) ? '–' : cells[i]!))])];
    const all = grid.solve({ kind: 'grid', skin: 0, lines, ask: [] }), unused = <T extends string>(xs: readonly T[]) => r.pick(xs.filter((x) => !cells.join().includes(x)));
    return all.length === 1 && all[0] === cells[gap]!.replaceAll('+', ' ') ? { lines, form: [thing(between(r, 2, 6), unused(COLOURS), unused(SHAPES))] } : null;
  },
  form: () => ({ t: 'each', of: PATCH }),
  solve(p) {
    const cells = p.lines.slice(1).flatMap((l) => l.slice(2).map(String)), gap = cells.indexOf('?');
    const [n, c, s] = PATCH.map((all, k) => missing(cells.map((x) => (x.includes('+') ? x.split('+')[k]! : null)), gap, all, k ? [SAME] : [SAME, ...SUMS])) as [string[], string[], string[]];
    return n.flatMap((a) => c.flatMap((b) => s.map((d) => `${a} ${b} ${d}`)));
  },
};

// ------------------------------------------------ a rule with two conditions

/** A condition is a word the thing must have, or, with `not`, must not have. The puzzles are made with plain words; `not` only makes sure that nobody who thinks further finds another answer. */
interface Test { trait: number; word: string; not?: boolean }
interface Rule { a: Test; b: Test; join: 'Both' | 'Any' | 'One' }
const JOINS = ['Both', 'Any', 'One'] as const;
const holds = (t: Test, x: string[]) => (x[t.trait] === t.word) !== !!t.not, passes = (q: Rule, x: string[]) => { const n = Number(holds(q.a, x)) + Number(holds(q.b, x)); return q.join === 'Both' ? n === 2 : q.join === 'One' ? n === 1 : n > 0; };
const parts = (p: Asked, op: string) => p.lines.find((l) => l[0] === op)!.slice(1).map((c) => String(c).split('+'));
function sorted(p: Asked): { rule: Rule; opens: string }[] {
  const open = parts(p, 'open'), shut = parts(p, 'shut'), wait = parts(p, 'wait'), all = [...open, ...shut, ...wait];
  const tests = range(0, 3).flatMap((trait) => unique(all.map((x) => x[trait]!)).flatMap((word): Test[] => [{ trait, word }, ...(trait === 1 ? [] : [{ trait, word, not: true }])]));
  const rules = tests.flatMap((a) => tests.filter((b) => b.trait > a.trait).flatMap((b) => JOINS.map((join): Rule => ({ a, b, join }))));
  return rules.filter((q) => open.every((x) => passes(q, x)) && !shut.some((x) => passes(q, x))).map((rule) => ({ rule, opens: wait.flatMap((x, i) => (passes(rule, x) ? [LETTERS[i]!] : [])).join(' ') }));
}
const NAMED = (t: Test) => (t.trait ? t.word : `x${t.word}`);
export const gate: Kind = {
  make(r, level) {
    const most = ['1', '2', '3', '4'].slice(0, [2, 3, 4][level]!), colours = three(r, COLOURS), shapes = three(r, SHAPES), things = r.shuffle(most.flatMap((n) => SIZES.flatMap((s) => colours.flatMap((c) => shapes.map((h) => [n, s, c, h]))))), [i, j] = r.shuffle(range(0, 3)).slice(0, 2).sort() as [number, number], word = (k: number) => r.pick([most, SIZES, colours, shapes][k]!);
    const rule: Rule = { a: { trait: i, word: word(i) }, b: { trait: j, word: word(j) }, join: r.pick((['Both', 'Any', 'Any', 'One', 'One'] as const).slice(level, level + 3)) }, yes = things.filter((x) => passes(rule, x)), no = things.filter((x) => !passes(rule, x)), show = [3, 4, 5][level]!, all = level + 5, fit = between(r, 2, all - 2); if (yes.length < show + fit || no.length < show + all - fit) return null;
    const coded = (xs: string[][]) => xs.map((x) => thing(...x)), lines: Line[] = [['story'], ['open', ...coded(yes.slice(0, show))], ['shut', ...coded(no.slice(0, show))], ['wait', ...r.shuffle(coded([...yes.slice(show, show + fit), ...no.slice(show, show + all - fit)]))]], found = unique(sorted({ kind: 'gate', skin: 0, lines, ask: [] }).map((x) => x.opens));
    return found.length === 1 ? { lines, form: [r.pick(['A D', 'B E', 'C E', 'A C', 'B D', 'D E'].filter((x) => x !== found[0]))] } : null;
  },
  form: (p) => ({ t: 'set', of: LETTERS.slice(0, parts(p, 'wait').length) }),
  solve: (p) => unique(sorted(p).map((x) => x.opens)).filter(Boolean),
  why: (p) => { const { rule: q } = sorted(p).sort((x, y) => Number(!!x.rule.a.not) + Number(!!x.rule.b.not) - Number(!!y.rule.a.not) - Number(!!y.rule.b.not))[0]!; return [`why${q.join}`, NAMED(q.a), NAMED(q.b)]; },
};

// ------------------------------------------------ lamps in a circle

const seen = (row: string, i: number) => row[(i + 7) % 8]! + row[i]! + row[(i + 1) % 8]!;
/** The next row, when every case in it was already seen before; otherwise nobody can know. */
function next(rows: readonly string[]): string | null {
  const rule: Record<string, string> = {}; rows.slice(1).forEach((row, k) => { for (let i = 0; i < 8; i++) rule[seen(rows[k]!, i)] = row[i]!; });
  const out = range(0, 7).map((i) => rule[seen(rows.at(-1)!, i)] ?? '?').join(''); return out.includes('?') ? null : out;
}
/** The row of minute `to`. What is needed on the way must have been seen, too. */
function ahead(rows: readonly string[], to: number): string | null { let all = rows; while (all.length < to) { const n = next(all); if (!n) return null; all = [...all, n]; } return all.at(-1)!; }
export const lamps: Kind = {
  make(r, level) {
    const to = [5, 7, 9][level]!, rule = r.int(256), rows = [range(0, 7).map(() => r.int(2)).join('')]; while (rows.length < to) rows.push(range(0, 7).map((i) => rule >> parseInt(seen(rows.at(-1)!, i), 2) & 1).join(''));
    const last = rows.at(-1)!; return unique(rows).length === to && inside([...last].filter((x) => x === '1').length, [[2, 6], [2, 6], [2, 6]], level) && ahead(rows.slice(0, 4), to) === last ? { lines: [['story'], ...rows.slice(0, 4).map((x, i): Line => ['row', i + 1, x])], ask: [to], form: [r.pick(['11000011', '10010110', '01101100'].filter((x) => x !== last))] } : null;
  },
  form: () => ({ t: 'lamps' }), solve: (p) => { const n = ahead(p.lines.slice(1).map((l) => String(l[2])), num(p.ask[0])); return n ? [n] : []; },
};

// ------------------------------------------------ some steps out of six, and a long belt

const STEPS: Record<string, (n: number, add: number, less: number) => number> = { A: (n, add) => n + add, B: (n, _, less) => n - less, C: (n) => n * 2, D: (n) => n * 3, E: (n) => n + digitSum(n), F: (n) => backwards(n) }, IDS = Object.keys(STEPS);
const programs = (n: number): string[] => (n ? programs(n - 1).flatMap((p) => IDS.filter((s) => !p.includes(s)).map((s) => p + s)) : ['']);
/** Every sequence of steps that explains all examples, and what it makes of the last number. */
function runs(p: Asked): { steps: string; out: number }[] {
  const [, add, less] = p.lines.find((l) => l[0] === 'list')!.map(num) as [number, number, number], known = p.lines.filter((l) => l[0] === 'became').map((l) => [num(l[1]), num(l[2])] as const), run = (steps: string, n: number) => [...steps].reduce((x, s) => STEPS[s]!(x, add, less), n);
  return programs(num(p.lines[0]![1])).filter((s) => known.every(([x, y]) => run(s, x) === y)).map((steps) => ({ steps, out: run(steps, num(p.ask[0])) }));
}
export const mill: Kind = {
  make(r, level) {
    const n = level + 2, add = between(r, 5, 19), less = between(r, 3, 9), ids = r.shuffle(IDS).slice(0, n), run = (x: number) => ids.reduce((y, s) => STEPS[s]!(y, add, less), x), [a, b, ask] = three(r, range(11, 49)) as [number, number, number];
    const lines: Line[] = [['story', n], ['list', add, less], ['became', a, run(a)], ['became', b, run(b)]], all = [run(a), run(b), run(ask)]; return Math.min(...all) > 9 && Math.max(...all) < 700 && unique(runs({ kind: 'mill', skin: 0, lines, ask: [ask] }).map((x) => x.out)).length === 1 ? { lines, ask: [ask] } : null;
  },
  form: () => ({ t: 'number' }), solve: (p) => unique(runs(p).map((x) => String(x.out))), why: (p) => ['why', ...runs(p)[0]!.steps],
};
/** For size, colour and shape the shortest cycle that fits what is seen. */
const cycles = (p: Asked) => { const list = p.lines[1]!.slice(2).map((c) => String(c).split('+')), most = num(p.lines[0]![1]); return [0, 1, 2].map((k) => { const xs = list.map((x) => x[k]!); return xs.slice(0, range(1, most).find((n) => xs.every((x, i) => x === xs[i % n]))!); }); };
const TURNS = [[['big', 'small']], [['big', 'small', 'small'], ['big', 'big', 'small', 'small'], ['big', 'small', 'small', 'small']], [['big', 'big', 'small', 'big', 'small'], ['big', 'big', 'small', 'small', 'small'], ['big', 'small', 'small', 'small'], ['big', 'small', 'big', 'small', 'big', 'small', 'small']]];
export const belt: Kind = {
  make(r, level) {
    const [lo, hi] = ([[2, 4], [4, 6], [4, 7]] as const)[level]!, parts: (readonly string[])[] = [r.pick(TURNS[level]!), r.shuffle(COLOURS).slice(0, between(r, lo, Math.min(6, hi))), r.shuffle(SHAPES).slice(0, between(r, lo, hi))], item = (n: number) => thing(...parts.map((q) => q[(n - 1) % q.length]!));
    const [from, to] = ([[11, 24], [25, 80], [81, 230]] as const)[level]!, far = item(between(r, from, to)), first = range(1, to).find((n) => item(n) === far)!, seen = 2 * hi; return unique(parts.map((q) => q.length)).length === 3 && first >= Math.max(from, seen + 1) ? { lines: [['story', hi], ['list', seen, ...range(1, seen).map(item)]], ask: [far] } : null;
  },
  form: () => ({ t: 'number' }),
  solve(p) { const all = cycles(p), want = String(p.ask[0]).split('+'), n = range(1, 420).find((i) => all.every((q, k) => q[(i - 1) % q.length] === want[k])); return n ? [String(n)] : []; },
  why: (p) => ['why', ...cycles(p).map((q) => q.length)],
};
