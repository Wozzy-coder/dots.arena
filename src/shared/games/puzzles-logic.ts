import type { Rng } from '../rng';
import { animals, between, clue, count, num, range, without, type Asked, type Kind, type Line } from './puzzles-kind';
import { ANIMALS } from './puzzles-text';
import { LETTERS, type Arg } from './puzzles-words';

// Q1: statements that are true or false.

/** Is this statement of `me` true when exactly these animals lie? */
const LIARS: Record<string, (lying: readonly Arg[], me: Arg, a: Arg, b: Arg) => boolean> = {
  lie: (l, _, a) => l.includes(a), tru: (l, _, a) => !l.includes(a), one: (l, _, a, b) => l.includes(a) !== l.includes(b), same: (l, _, a, b) => l.includes(a) === l.includes(b), some: (l, _, a, b) => l.includes(a) || l.includes(b),
  both: (l, _, a, b) => l.includes(a) && l.includes(b), nor: (l, _, a, b) => !l.includes(a) && !l.includes(b),
  count: (l, _, a) => l.length === a, min: (l, _, a) => l.length >= num(a), max: (l, _, a) => l.length <= num(a), odd: (l) => l.length % 2 === 1, even: (l) => l.length % 2 === 0,
};
const speakers = (lines: readonly Line[]) => lines.slice(1).map((l) => String(l[1]));
/** Everybody who could be lying, and whether such a group fits a statement: it has to be false exactly when the speaker belongs to the group. */
const groups = (who: readonly string[]) => range(0, (1 << who.length) - 1).map((m) => who.filter((_, i) => m >> i & 1)), fits = (l: readonly string[], [op, me, a, b]: Line) => LIARS[op]!(l, me!, a!, b!) !== l.includes(String(me));
export const liars: Kind = {
  make(r, level) {
    const n = [5, 6, 8][level]!, who = animals(r, n), liar = r.shuffle(who).slice(0, between(r, 2, n - 2)), say: Line[] = [], all = groups(who);
    for (const me of who) for (let i = 0; ; i++) {
      if (i > 40) return null;
      const op = r.pick(Object.keys(LIARS)), [a, b] = r.shuffle(without(who, [me])) as [string, string], args: Arg[] = op === 'odd' || op === 'even' ? [] : op === 'count' || op === 'min' || op === 'max' ? [between(r, 2, n - 2)] : op === 'lie' || op === 'tru' ? [a] : [a, b];
      if (say.some((l) => l[0] === op) || !fits(liar, [op, me, ...args])) continue;
      say.push([op, me, ...args]); break;
    }
    const said = say.map((l) => clue(l, all, (g) => fits(g, l))); if (count(said) !== 1 || said.some((x) => count(said.filter((y) => y !== x)) === 1)) return null;
    // Two statements alone never tell whether somebody lies, and hardly ever tie two animals together: an assumption has to be followed for a while.
    const lies = who.map((x) => clue(['lies'], all, (g) => g.includes(x))), honest = who.map((x) => clue(['honest'], all, (g) => !g.includes(x))); let ties = 0;
    if (level) for (const [i, x] of said.entries()) for (const [j, y] of said.slice(0, i).entries()) {
      if (who.some((_, w) => !count([x, y, lies[w]!]) || !count([x, y, honest[w]!]))) return null;
      if ([lies[i]!, honest[i]!].flatMap((a) => [lies[j]!, honest[j]!].map((b) => count([x, y, a, b]))).filter(Boolean).length < 3) ties++;
    }
    return ties < 3 ? { lines: [['story', n], ...say], form: r.shuffle(without(ANIMALS, who)).slice(0, 2) } : null;
  },
  form: (p) => ({ t: 'set', of: speakers(p.lines) }),
  solve: (p) => groups(speakers(p.lines)).filter((g) => p.lines.slice(1).every((l) => fits(g, l))).map((g) => g.join(' ')),
  truth: (p, key) => speakers(p.lines).map((x) => !key.split(' ').includes(x)),
};

/** Two unknown things x and y, and statements of which exactly some are true. */
type Claims = Record<string, (x: Arg, y: Arg, me: Arg, a: Arg, b: Arg, c: Arg, d: Arg) => boolean>;
type Cases = readonly (readonly [string, string])[];
const pairs = (xs: readonly string[], ys: readonly string[]): Cases => xs.flatMap((x) => ys.filter((y) => y !== x).map((y) => [x, y] as const));
/** Statements about the statement of somebody else, and whether they call it true. There is at most one of them. */
const REFERS: Record<string, boolean> = { lie: false, no: false, tru: true, yes: true };
/** For every statement one bit per case: is it true then? */
function judged(say: readonly Line[], claims: Claims, cases: Cases): number[] {
  const own = say.map(([op, me, a, b, c, d]) => (op in REFERS ? 0 : cases.reduce((m, [x, y], i) => (claims[op]!(x, y, me!, a!, b!, c!, d!) ? m | 1 << i : m), 0)));
  return say.map(([op, , who], i) => { const other = own[say.findIndex((l) => l[1] === who)]!; return op in REFERS ? (REFERS[op] ? other : ~other) : own[i]!; });
}
/** The cases in which as many statements are true as the first clue says. */
const right = (p: Asked, claims: Claims, cases: Cases) => { const all = judged(p.lines.slice(2), claims, cases), k = num(p.lines[1]![1]); return cases.flatMap(([x, y], i) => { const marks = all.map((m) => (m >> i & 1) === 1); return marks.filter(Boolean).length === k ? [{ key: `${x} ${y}`, marks: [null, ...marks] }] : []; }); };
/** Draws one statement for everybody, then says how many of them are true. Sound when that leaves a single case; good when no two statements say the same or the exact opposite, and when many other cases miss the number only by one. */
function statements(r: Rng, level: number, who: readonly string[], draw: (me: string) => [string, ...Arg[]], claims: Claims, cases: Cases): Line[] | null {
  const say: Line[] = [], heard = new Set<number>(), full = 2 ** cases.length - 1;
  for (const me of who) for (let i = 0; ; i++) {
    if (i > 40) return null; const [op, ...args] = draw(me), l: Line = [op, me, ...args], refers = op in REFERS; if (say.filter((x) => x[0] === op).length > 1 || (refers && say.some((x) => x[0] in REFERS)) || (!level && (op === 'or' || op === 'nor'))) continue;
    if (!refers) { const m = judged([l], claims, cases)[0]!; if (heard.has(m) || heard.has(~m & full)) continue; heard.add(m); } say.push(l); break;
  }
  const all = judged(say, claims, cases), holding = cases.map((_, i) => all.filter((m) => m >> i & 1).length), k = r.shuffle(range(level ? 2 : 1, who.length - 2)).find((n) => holding.filter((x) => x === n).length === 1 && holding.filter((x) => Math.abs(x - n) === 1).length >= holding.length * [0, 0.5, 0.6][level]!);
  return k === undefined || (level && !say.some((l) => l[0] === 'or' || l[0] === 'nor')) ? null : [['k', k], ...say];
}

const PLACES = LETTERS.slice(0, 4), HOARDS = [['crown', 'nest'], ['honey', 'pepper'], ['map', 'toad']] as const;
const THEFT: Claims = {
  was: (x, _y, _, a) => x === a, not: (x, _y, _, a) => x !== a, me: (x, _y, me) => x !== me, two: (x, _y, _, a, b) => x === a || x === b, at: (_x, y, _, a) => y === a, off: (_x, y, _, a) => y !== a, ab: (_x, y, _, a, b) => y === a || y === b,
  or: (x, y, _, a, b) => x === a || y === b, nor: (x, y, _, a, b) => x !== a && y !== b,
};
const named = (p: Asked) => p.lines.slice(2).map((l) => String(l[1])), stolen = (p: Asked) => right(p, THEFT, pairs(named(p), PLACES));
export const who: Kind = {
  make(r, level) {
    const all = animals(r, [5, 6, 7][level]!);
    const lines = statements(r, level, all, (me) => {
      const op = r.pick(['was', 'not', 'me', 'two', 'two', 'at', 'off', 'ab', 'ab', 'or', 'or', 'nor', 'nor', 'lie', 'tru']), [a, b] = r.shuffle(without(all, [me])) as [string, string], [q, s] = r.shuffle(PLACES).slice(0, 2).sort() as [string, string];
      return op === 'me' ? [op] : op === 'two' ? [op, a, b] : op === 'ab' ? [op, q, s] : op === 'or' || op === 'nor' ? [op, a, q] : [op, op === 'at' || op === 'off' ? q : a];
    }, THEFT, pairs(all, PLACES));
    return lines && { lines: [['story'], ...lines], form: [r.pick(without(ANIMALS, all)), r.pick(PLACES)] };
  },
  form: (p) => ({ t: 'each', of: [named(p), PLACES] }),
  solve: (p) => stolen(p).map((c) => c.key), truth: (p) => stolen(p)[0]!.marks,
};
const spot = (x: Arg) => LETTERS.indexOf(x as 'A');
/** The signs name the two things in any order; `first` is the one whose place is x. */
const signs = (first: Arg): Claims => {
  const of = (x: Arg, y: Arg, thing: Arg) => (thing === first ? x : y), apart = (x: Arg, y: Arg) => Math.abs(spot(x) - spot(y));
  return {
    in: (x, y, _, a, b) => of(x, y, a) === b, out: (x, y, _, a, b) => of(x, y, a) !== b, any: (x, y, _, a, b, c) => of(x, y, a) === b || of(x, y, a) === c, empty: (x, y, _, a) => x !== a && y !== a, near: (x, y) => apart(x, y) === 1, far: (x, y) => apart(x, y) > 1,
    left: (x, y, _, a, b) => spot(of(x, y, a)) < spot(of(x, y, b)), right: (x, y, _, a, b) => spot(of(x, y, a)) > spot(of(x, y, b)), or: (x, y, _, a, b, c, d) => of(x, y, a) === b || of(x, y, c) === d, nor: (x, y, _, a, b, c, d) => of(x, y, a) !== b && of(x, y, c) !== d,
  };
};
const opened = (p: Asked) => right(p, signs(p.lines[0]![3]!), pairs(named(p), named(p)));
export const chests: Kind = {
  make(r, level) {
    const all = LETTERS.slice(0, [4, 5, 6][level]!), things = r.shuffle(r.pick(HOARDS)) as [string, string];
    const lines = statements(r, level, all, (me) => {
      const op = r.pick(['in', 'out', 'any', 'any', 'empty', 'near', 'far', 'left', 'right', 'or', 'or', 'nor', 'yes', 'no']), [a, b] = r.shuffle(all).slice(0, 2).sort() as [string, string], [t, u] = r.shuffle(things) as [string, string];
      return op === 'any' ? [op, t, a, b] : op === 'or' || op === 'nor' ? [op, t, a, u, b] : op === 'in' || op === 'out' ? [op, t, a] : op === 'empty' ? [op, a] : op === 'yes' || op === 'no' ? [op, r.pick(without(all, [me]))] : [op, ...things];
    }, signs(things[0]), pairs(all, all));
    if (!lines) return null; const p: Asked = { kind: 'chests', skin: 0, lines: [['story', all.length, all.at(-1)!, ...things], ...lines], ask: things }, [x, y] = opened(p)[0]!.key.split(' ') as [string, string]; return { ...p, form: [...things, y, x] };
  },
  form: (p) => ({ t: 'list', of: named(p), n: 2 }),
  solve: (p) => opened(p).map((c) => c.key), truth: (p) => opened(p)[0]!.marks,
};
