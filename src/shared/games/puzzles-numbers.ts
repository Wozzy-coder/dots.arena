import { amount, animals, between, clue, count, inside, num, range, sum, trim, unique, type Asked, type Kind, type Line } from './puzzles-kind';
import { ANIMALS } from './puzzles-text';
import type { Arg } from './puzzles-words';

// Q2: questions with one number as the answer.

const NUMBER = () => ({ t: 'number' }) as const, args = (p: Asked) => p.lines[0]!.slice(1).map(num);
const digits = (n: number) => [...String(n)].map(Number), digit = (n: number, which: Arg) => digits(n)[['d1', 'd2', 'd3'].indexOf(String(which))]!, odd = (n: number) => digits(n).filter((d) => d % 2).length;
export const backwards = (n: number) => Number([...String(n)].reverse().join('')), digitSum = (n: number) => sum(digits(n));

const CODES = range(100, 999);
const CODE: Record<string, (n: number, a: Arg, b: Arg, c: Arg) => boolean> = {
  sum: (n, a) => digitSum(n) === a, mul: (n, a) => digits(n).reduce((x, y) => x * y) === a, div: (n, a) => n % num(a) === 0, rem: (n, a, b) => n % num(a) === b, more: (n, a, b, c) => digit(n, a) - digit(n, b) === c, twice: (n, a, b) => digit(n, b) > 0 && digit(n, a) === 2 * digit(n, b),
  diff: (n) => unique(digits(n)).length === 3, odd1: (n) => odd(n) === 1, even1: (n) => odd(n) === 2, back: (n, a) => backwards(n) - n === a, low: (n, a) => n < num(a), high: (n, a) => n > num(a),
};
export const code: Kind = {
  make(r, level) {
    const n = between(r, 101, 999), [i, j] = r.shuffle(['d1', 'd2', 'd3']) as [string, string], ks = r.shuffle([[3, 4, 7, 9], [7, 11, 13, 17], [7, 9, 11, 13]][level]!).slice(0, level > 1 ? 2 : 1), divides = (l: Line) => l[0] === 'div' || l[0] === 'rem';
    const pool: Line[] = [['sum', digitSum(n)], ['mul', digits(n).reduce((x, y) => x * y)], ...ks.map((k): Line => (n % k ? ['rem', k, n % k] : ['div', k])), ['more', i, j, digit(n, i) - digit(n, j)], ['twice', i, j], ['diff'], ['odd1'], ['even1'], ['back', backwards(n) - n], ['low', between(r, 3, 9) * 100], ['high', between(r, 1, 7) * 100]];
    const clues = pool.filter(([op, a, b, c]) => CODE[op]!(n, a!, b!, c!) && !(op === 'mul' && a === 0) && !(op === 'more' && num(c) < 2) && !(op === 'back' && (num(a) < 1 || n % 10 === 0)));
    const some = trim(r, clues.map((l) => clue(l, CODES, (x) => CODE[l[0]]!(x, l[1]!, l[2]!, l[3]!))), count); if (some.length < 3 || some.length > 4 || count(some) !== 1 || some.filter((c) => divides(c.line)).length !== ks.length) return null;
    // Without the clues about dividing many numbers fit, so there is something to calculate.
    return inside(count(some.filter((c) => !divides(c.line))), [[4, 14], [15, 50], [40, 300]], level) ? { lines: [['story'], ...some.map((c) => c.line)] } : null;
  },
  form: NUMBER,
  solve: (p) => CODES.filter((n) => p.lines.every(([op, a, b, c], i) => !i || CODE[op]!(n, a!, b!, c!))).map(String),
};

const LINES = [['toKingdom', 'toBattle', 'toDiscovery'], ['bellCastle', 'bellTavern', 'bellGuild']] as const;
/** The first minute at which all of them come together. */
const together = (lines: readonly Line[]) => { const l = lines.map((x) => [num(x[2]), num(x[3])] as const).sort((a, b) => b[1] - a[1]), [first, every] = l[0]!, k = range(0, 400).find((i) => l.every(([a, e]) => first + i * every >= a && (first + i * every - a) % e === 0)); return k === undefined ? [] : [String(first + k * every)]; };
export const ferry: Kind = {
  make(r, level, skin) {
    const lines: Line[] = r.shuffle(LINES[skin]!).map((x) => { const every = amount(r, [[3, 9], [5, 17], [11, 29]], level); return ['line', x, between(r, 2, every), every]; }), t = num(together(lines)[0]);
    return inside(t, [[25, 120], [150, 1000], [500, 3000]], level) && unique(lines.map((l) => l[3])).length === 3 && lines.every((l) => together(lines.filter((x) => x !== l))[0] !== String(t)) ? { lines: [['story'], ...lines] } : null;
  },
  form: NUMBER, solve: (p) => together(p.lines.slice(1)),
  why: (p, key) => ['why', `${p.lines.slice(1).map((l) => `${l[2]} + ${(num(key) - num(l[2])) / num(l[3])} × ${l[3]}`).join(' = ')} = ${key}`],
};

const GOODS = ['lantern', 'scarf', 'bun', 'kite', 'cushion', 'teacup', 'drum', 'plant'] as const;
type Basket = Record<string, number>;
const agrees = (k: Basket, [op, , g, h]: Line) => (op === 'more' ? k[g!]! > k[h!]! : k[g!] === k[h!]);
/** All ways to buy exactly that many things of four sorts, at least one of each, for exactly that money. */
function baskets(p: Asked): Basket[] {
  const s = p.lines[0]!, goods = [2, 4, 6, 8].map((i) => String(s[i])), [a, b, c, d] = [3, 5, 7, 9].map((i) => num(s[i])) as [number, number, number, number], n = num(s[10]), pay = num(s[11]), out: Basket[] = [];
  for (const x of range(1, n - 3)) for (const y of range(1, n - 2 - x)) for (const z of range(1, n - 1 - x - y)) { const u = n - x - y - z; if (x * a + y * b + z * c + u * d === pay) out.push(Object.fromEntries([x, y, z, u].map((k, i) => [goods[i]!, k]))); }
  return out.filter((k) => p.lines.slice(1).every((l) => agrees(k, l)));
}
export const shop: Kind = {
  make(r, level) {
    const buyer = r.pick(ANIMALS), goods = r.shuffle(GOODS).slice(0, 4), cost = r.shuffle([[1, 2, 5, 10, 20], [2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13], [4, 5, 6, 7, 8, 9, 11, 12, 13]][level]!).slice(0, 4), k = goods.map(() => between(r, 1, [4, 6, 9][level]!)), asked = r.int(4), story: Line = ['story', buyer, ...goods.flatMap((g, i) => [g, cost[i]!]), sum(k), sum(k.map((n, i) => n * cost[i]!))];
    const clues = range(1, 4).map((): Line => { const [x, y] = r.shuffle([0, 1, 2, 3]).sort((i, j) => k[j]! - k[i]!) as [number, number], z = r.pick([0, 1, 2, 3].filter((i) => k[i]! < k[x]!).concat(y)); return [k[x] === k[z] ? 'same' : 'more', buyer, goods[x]!, goods[z]!]; }), ask = [goods[asked]!, buyer];
    if (sum(k) < [6, 10, 16][level]! || k[asked]! < 2) return null; const open = baskets({ kind: 'shop', skin: 0, lines: [story], ask }), answers = (some: readonly Line[]) => unique(open.filter((b) => some.every((l) => agrees(b, l))).map((b) => b[goods[asked]!]!)).length;
    const lines = trim(r, clues.filter((l, i) => l[2] !== l[3] && clues.findIndex((x) => x.join() === l.join()) === i), answers); return inside(open.length, [[2, 5], [6, 15], [16, 60]], level) && lines.length && answers(lines) === 1 ? { lines: [story, ...lines], ask } : null;
  },
  form: NUMBER, solve: (p) => unique(baskets(p).map((k) => String(k[p.ask[0]!]))),
  why: (p) => { const s = p.lines[0]!, k = baskets(p)[0]!; return ['why', `${[2, 4, 6, 8].map((i) => `${k[s[i]!]} × ${s[i + 1]}`).join(' + ')} = ${s[11]}`]; },
};

/** The numbers a machine shows: the first one, then one after every press. */
function shown(p: Asked, n: number): number[] { const [start, a, b, c] = args(p) as [number, number, number, number], out = [start]; while (out.length <= n) { const x = out.at(-1)!; out.push(p.skin ? (x < a ? 2 * x + b : x - c) : x % 2 ? 3 * x + a : x / 2); } return out; }
/** Up to the first number that comes again. From there on they run in a circle. */
const circle = (p: Asked) => { const all = shown(p, 45), again = all.findIndex((n, i) => all.indexOf(n) < i); return { all: all.slice(0, again + 1), again, from: all.indexOf(all[again]!) }; };
export const press: Kind = {
  /** Far more presses are asked for than anybody wants to calculate one by one. */
  make(r, level, skin) {
    const story: Line = skin ? ['story', between(r, 5, 30), between(r, 25, 50), between(r, 1, 9), between(r, 17, 41)] : ['story', between(r, 6, 40), r.pick([1, 3, 5, 7])], { all, again, from } = circle({ kind: 'press', skin, lines: [story], ask: [] });
    return Math.max(...all) < 1000 && Math.min(...all) > 0 && inside(again, [[5, 9], [10, 19], [20, 34]], level) && again - from > 2 && from > 0 ? { lines: [story], ask: [r.pick([50, 60, 80, 100, 150, 200])] } : null;
  },
  form: NUMBER, solve: (p) => [String(shown(p, num(p.ask[0])).at(-1))], why: (p) => ['why', `${circle(p).all.join(' → ')} → …`],
};

const lit = (p: Asked) => { const by = p.lines.slice(1).map((l) => num(l[2])); return range(1, num(p.lines[0]![1])).filter((i) => by.filter((k) => i % k === 0).length % 2); };
export const switches: Kind = {
  /** Numbers that share divisors, so that some lanterns are switched several times. */
  make(r, level) { const by = r.shuffle([[3, 4, 6, 8, 9, 10], [4, 6, 8, 9, 10, 12, 15], [6, 8, 9, 10, 12, 14, 15, 21]][level]!).slice(0, level + 2); return { lines: [['story', amount(r, [[4, 8], [9, 15], [16, 30]], level) * 10], ...animals(r, by.length).map((x, i): Line => ['with', x, by[i]!])] }; },
  form: NUMBER, solve: (p) => [String(lit(p).length)], why: (p) => ['why', lit(p).join(', ')],
};

/** How many ways lead to every step, when the long hop is never made twice in a row. */
const ways = (p: Asked) => { const [, n, a, b, wet] = args(p) as [number, number, number, number, number], short = [1], long = [0]; for (const i of range(1, n)) { const dry = i !== wet; short.push(dry ? (short[i - a] ?? 0) + (long[i - a] ?? 0) : 0); long.push(dry ? short[i - b] ?? 0 : 0); } return short.map((x, i) => x + long[i]!); };
export const stairs: Kind = {
  make(r, level) {
    const [a, b] = r.pick([[1, 2], [1, 2], [1, 3], [1, 4], [2, 3]]) as [number, number], n = amount(r, [[8, 10], [12, 15], [17, 20]], level) + (a === 2 ? 6 : 0), x = r.pick(ANIMALS), lines: Line[] = [['story', x, n, a, b, between(r, 4, n - 3)]];
    return inside(ways({ kind: 'stairs', skin: 0, lines, ask: [] }).at(-1)!, [[5, 20], [20, 150], [100, 900]], level) ? { lines, ask: [x] } : null;
  },
  form: NUMBER, solve: (p) => [String(ways(p).at(-1))], why: (p) => ['why', ways(p).slice(1).join(', ')],
};
