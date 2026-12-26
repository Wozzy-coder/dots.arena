import type { Rng } from '../rng';
import { animals, between, num, range, sum, type Asked, type Kind, type Line } from './puzzles-kind';
import { LETTERS, type Arg, type Form } from './puzzles-words';

// Q4: plans with a best value.

type Plan = readonly string[];
type PlanForm = Extract<Form, { of: readonly string[]; n?: undefined }>;
type Value = (plan: Plan) => number;
const row = (p: Asked, op: string) => p.lines.find((l) => l[0] === op)!.slice(1).map(num), rows = (p: Asked, op: string) => p.lines.filter((l) => l[0] === op), spot = (x: string) => LETTERS.indexOf(x as 'A');
/** Every plan with these letters: all sequences or, where the order does not matter, all selections. */
const sequences = (of: Plan): string[][] => [[], ...of.flatMap((x) => sequences(of.filter((y) => y !== x)).map((s) => [x, ...s]))], selections = (of: Plan) => range(0, (1 << of.length) - 1).map((m) => of.filter((_, i) => m >> i & 1));
const kept: Record<string, string[][]> = {}, plansOf = (f: PlanForm) => (kept[f.t + f.of.length] ??= (f.t === 'set' ? selections(f.of) : sequences(f.of)).filter((x) => x.length));
/** Always takes the next letter that brings the most at once: the plan that comes to mind first. */
const obvious = (of: Plan, value: Value) => { let plan: string[] = [], best = 0; for (;;) { const more = of.filter((x) => !plan.includes(x)).map((x) => [...plan, x]).sort((a, b) => value(b) - value(a))[0]; if (!more || value(more) <= best) return best; plan = more; best = value(more); } };

interface PlanKind {
  /** How many plans may share the first place. */
  ties: number;
  /** What a glance shows to be out of reach. A good puzzle stays below it, so that nobody knows at once that a plan is the best. */
  bound?(p: Asked): number;
  form(p: Asked): PlanForm;
  value(p: Asked): Value;
  draw(r: Rng, level: number, skin: number): { lines: Line[]; form?: Arg[] };
  why(p: Asked, plan: Plan, value: number): Line;
}
/** Good when the best plan is not the one that comes to mind first, when some plans come close to it, but not many. */
const plan = ({ ties, bound, form, value, draw, why }: PlanKind): Kind => {
  const ranked = (p: Asked) => { const f = value(p), v = plansOf(form(p)).map((x) => [x, f(x)] as const), best = v.reduce((a, x) => Math.max(a, x[1]), 0); return { v, best, right: v.filter((x) => x[1] === best) }; };
  return {
    form, value, solve: (p) => ranked(p).right.map((x) => x[0].join(' ')), why: (p, key) => why(p, key.split(' '), value(p)(key.split(' '))),
    make(r, level, skin) {
      const d = draw(r, level, skin), p: Asked = { kind: 'route', skin: 0, ask: [], ...d }, first = obvious(form(p).of, value(p)), { v, best, right } = ranked(p), size = right[0]![0].length, far = v.filter((x) => x[1] < best * 0.75 && x[0].length === size), close = v.filter((x) => x[1] >= best * 0.9 && x[1] < best).length;
      return size > 2 && first > 0 && first < best * [1, 0.97, 0.95][level]! && right.length <= ties && best < (bound?.(p) ?? Infinity) && far.length && close >= [0, 2, 4][level]! && close < Math.max(5, v.length * 0.06) ? { lines: d.lines, form: [r.pick(far)[0].join(' '), ...(d.form ?? [])] } : null;
    },
  };
};
const points = (r: Rng, n: number, lo: number, hi: number) => range(1, n).map(() => between(r, lo, hi));

/** Minutes for a tour: from the start to the first stop, then from stop to stop. */
const minutes = (p: Asked) => { const from = row(p, 'from'), way = rows(p, 'way').map((l) => l.slice(2).map(num)), leg = (a: number, b: number): number => (a > b ? leg(b, a) : way[a]![b - a - 1]!); return (x: Plan) => sum(x.map((s, i) => (i ? leg(spot(x[i - 1]!), spot(s)) : from[spot(s)]!))); };
export const route = plan({
  ties: 2,
  form: (p) => ({ t: 'plan', of: LETTERS.slice(0, row(p, 'pay').length) }),
  value: (p) => { const time = minutes(p), pay = row(p, 'pay'), limit = num(p.lines[0]![1]); return (x) => (time(x) > limit ? 0 : sum(x.map((s) => pay[spot(s)]!))); },
  draw(r, level) {
    const n = level + 4, at = range(0, n).map(() => [between(r, 0, 16), between(r, 0, 12)] as const), far = (a: number, b: number) => Math.max(2, Math.round(Math.hypot(at[a]![0] - at[b]![0], at[a]![1] - at[b]![1])) + r.int(3));
    return { lines: [['story', between(r, 18, 26) + level * 5], ['from', ...range(1, n).map((i) => far(0, i))], ...range(1, n - 1).map((a): Line => ['way', LETTERS[a - 1]!, ...range(a + 1, n).map((b) => far(a, b))]), ['pay', ...points(r, n, 6, 20)]] };
  },
  why: (p, x, v) => ['why', v, minutes(p)(x)],
});

const CARGO = ['tea', 'books', 'lamps', 'rugs', 'seeds', 'clocks', 'pots', 'cheese', 'ropes', 'tent'], both = (x: Plan, l: Line) => x.includes(String(l[1])) && x.includes(String(l[2]));
const weight = (p: Asked) => { const kg = rows(p, 'item').map((l) => num(l[3])); return (x: Plan) => sum(x.map((s) => kg[spot(s)]!)); };
export const cargo = plan({
  ties: 2,
  form: (p) => ({ t: 'set', of: rows(p, 'item').map((l) => String(l[1])) }),
  value: (p) => { const load = weight(p), pay = rows(p, 'item').map((l) => num(l[4])), clash = rows(p, 'clash'), pair = rows(p, 'pair'), limit = num(p.lines[0]![1]); return (x) => (load(x) > limit || clash.some((l) => both(x, l)) ? 0 : sum(x.map((s) => pay[spot(s)]!)) + sum(pair.filter((l) => both(x, l)).map((l) => num(l[3])))); },
  draw(r, level) {
    const n = 6 + level * 2, names = r.shuffle(CARGO).slice(0, n), kg = points(r, n, 3, 13), [a, b, c, d, e] = r.shuffle(LETTERS.slice(0, n)) as [string, string, string, string, string];
    return { lines: [['story', Math.round(sum(kg) * r.range(0.4, 0.55))], ...names.map((n, i): Line => ['item', LETTERS[i]!, n, kg[i]!, Math.max(4, Math.round(kg[i]! * r.range(1.2, 2)) + r.int(3))]), ['pair', ...[a, b].sort(), between(r, 4, 8)], ['clash', ...[a, d].sort()], ...(level ? [['pair', ...[b, c].sort(), between(r, 3, 7)], ['clash', ...[c, e].sort()]] as Line[] : [])] };
  },
  why: (p, x, v) => ['why', v, weight(p)(x)],
});

const SHOWS = ['puppets', 'drums', 'juggling', 'stories', 'dance', 'magic', 'choir', 'fireworks', 'race', 'kites'];
export const shows = plan({
  ties: 2,
  form: (p) => ({ t: 'set', of: rows(p, 'show').map((l) => String(l[1])) }),
  /** From one place to the other it takes an hour. */
  value: (p) => { const all = rows(p, 'show').map((l) => ({ at: l[3], from: num(l[4]), to: num(l[5]), fun: num(l[6]) })), most = num(p.lines[0]![1]); return (x) => { const seen = x.map((s) => all[spot(s)]!).sort((a, b) => a.from - b.from); return seen.length > most || seen.some((s, i) => i > 0 && s.from < seen[i - 1]!.to + Number(s.at !== seen[i - 1]!.at)) ? 0 : sum(seen.map((s) => s.fun)); }; },
  draw(r, level) {
    const list = r.shuffle(SHOWS).slice(0, 6 + level * 2).map((n) => { const long = between(r, 1, 4), from = between(r, 9, 21 - long); return { n, at: r.pick(['harbour', 'castle']), from, to: from + long, fun: Math.max(3, Math.round(long * r.range(1.6, 3)) + between(r, 0, 3)) }; }).sort((a, b) => a.from - b.from || a.to - b.to);
    return { lines: [['story', 4], ...list.map((s, i): Line => ['show', LETTERS[i]!, s.n, s.at, s.from, s.to, s.fun])] };
  },
  why: (_p, _x, v) => ['why', v],
});

const JOBS = [['light', 'music', 'soup', 'flowers', 'seats', 'sweets'], ['helm', 'pump', 'chart', 'lookout', 'galley', 'radio']] as const, table = (p: Asked) => p.lines.slice(1).map((l) => l.slice(2).map(num));
export const jobs = plan({
  ties: 2,
  bound: (p) => { const t = table(p); return Math.min(sum(t.map((x) => Math.max(...x))), sum(t[0]!.map((_, i) => Math.max(...t.map((x) => x[i]!))))); },
  form: (p) => ({ t: 'plan', of: LETTERS.slice(0, p.lines.length - 1) }),
  value: (p) => { const t = table(p); return (x) => sum(x.map((job, i) => t[i]![spot(job)]!)); },
  /** Most helpers are good at the same jobs, so that not everybody can do what they do best. */
  draw(r, level, skin) { const n = level + 4, all = animals(r, n), liked = points(r, n, 0, 7); return { lines: [['story', n, ...JOBS[skin]!.slice(0, n)], ...all.map((w): Line => ['row', w, ...liked.map((x) => x + between(r, 2, 11))])], form: all }; },
  why: (_p, _x, v) => ['why', v],
});

const BAKERY = ['pie', 'bread', 'cake', 'pizza', 'cookies', 'pudding', 'pretzels'];
export const oven = plan({
  ties: 20,
  form: (p) => ({ t: 'plan', of: rows(p, 'order').map((l) => String(l[1])) }),
  value: (p) => { const all = rows(p, 'order').map((l) => [num(l[3]), num(l[4]), num(l[5])] as const); return (x) => { let t = 0, pay = 0; for (const s of x) { const [long, until, coins] = all[spot(s)]!; t += long; if (t <= until) pay += coins; } return pay; }; },
  draw(r, level) { return { lines: [['story'], ...r.shuffle(BAKERY).slice(0, level + 5).map((n, i): Line => { const long = between(r, 2, 7) * 5; return ['order', LETTERS[i]!, n, long, long + between(r, 1, 13) * 5, Math.max(4, Math.round(long * r.range(0.3, 0.8)))]; })] }; },
  why: (_p, _x, v) => ['why', v],
});
