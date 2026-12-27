/**
 * Five puzzles, the same for everybody. All play at the same time and at their own speed: up to three hand-ins, and the receipt says at once
 * what was right. Q4 asks for a plan that can be good without being perfect. One star per game lets a player bet on a first answer: it is worth
 * the most where others stumble, so it takes a look at oneself and at the others.
 */
import type { GameAction, Locale } from '../types';
import { accept, refuse, type Beat, type GameModule, type RankLine, type Show } from './module';
import { KINDS, makePuzzles, tell, type Puzzle } from './puzzles-make';
import { readAnswer, showAnswer } from './puzzles-words';

/** Points for a right answer by its number, and for a plan by the share of what the best one brings. */
export const POINTS = [3, 2, 1] as const, HAND_INS = 3, SHARES = [1, 0.9, 0.75] as const;
/** The star: a right first answer, one that at most half of the others have right at the first try, and a wrong one. */
export const STAR = { right: 1, rare: 3, wrong: -2 } as const;
export const LEVELS = ['easy', 'medium', 'hard'] as const;

/** What a player gave for one puzzle: all answers in one fixed spelling, which of them was right (0 = none), the points, and what the best plan brings. */
export interface Mark { a: string[]; at: number; p: number; v?: number }
interface Solver { id: string; name: string; marks: Mark[]; used: number; /** the puzzle with the star, or -1 */ star: number; done: boolean; left: boolean }
export type PuzzlesBeat = Beat & ({ k: 'open' | 'end' } | { k: 'puzzle'; q: number });
export interface PuzzlesState { puzzles: Puzzle[]; players: Solver[]; ended: boolean; beats: PuzzlesBeat[] }
/** A puzzle without its answer. */
export type Asking = Omit<Puzzle, 'key' | 'best'>;
/** `solved` says how many, not which: that would tell where a star is worth the most. `end` and the keys only come when everything is over. */
export interface PuzzlesShow extends Show {
  beats: PuzzlesBeat[]; puzzles: Asking[]; keys?: { key: string; best?: number }[];
  players: { id: string; used: number; solved: number; done: boolean; left: boolean; end?: { /** null = no answer, or left */ place: number | null; marks: Mark[]; star: { q: number; points: number } | null; points: number; wrong: number } }[];
}

const seat = (x: { id: string; name: string }, puzzles: readonly Puzzle[]): Solver => ({ id: x.id, name: x.name, marks: puzzles.map(() => ({ a: [], at: 0, p: 0 })), used: 0, star: -1, done: false, left: false });
const Q = (q: number) => `Q${q + 1}`, sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0), right = (m: Mark) => m.at === 1, solved = (p: Solver) => p.marks.filter((m) => m.at).length;
const active = (s: PuzzlesState, id: string) => (s.ended ? undefined : s.players.find((p) => p.id === id && !p.done && !p.left));
/** An answer is wrong when it earns nothing. A plan that earns a part is not wrong. */
const misses = (p: Puzzle, m: Mark) => (p.best === undefined ? m.a.length - (m.at ? 1 : 0) : m.a.filter((x) => !planPoints(p, x)).length);
const worth = (p: Puzzle, plan: string) => KINDS[p.kind].value!(p)(plan.split(' ')), planPoints = (p: Puzzle, plan: string) => POINTS[SHARES.findIndex((x) => worth(p, plan) >= p.best! * x)] ?? 0;
const others = (s: PuzzlesState, me: Solver) => s.players.filter((x) => x !== me && x.used);
const starPoints = (s: PuzzlesState, me: Solver): number => { if (me.star < 0) return 0; if (!right(me.marks[me.star]!)) return STAR.wrong; const all = others(s, me); return s.ended && all.length && all.filter((x) => right(x.marks[me.star]!)).length * 2 <= all.length ? STAR.rare : STAR.right; };
const points = (s: PuzzlesState, p: Solver) => sum(p.marks.map((m) => m.p)) + starPoints(s, p), wrong = (s: PuzzlesState, p: Solver) => sum(p.marks.map((m, q) => misses(s.puzzles[q]!, m)));
const text = (p: Puzzle, key: string, l: Locale) => showAnswer(KINDS[p.kind].form(p), key, l);

/** One star in front of an answer is the bet. Two in a row are only bold print. */
const starred = (raw: string) => { const s = raw.normalize('NFKC').replace(/\*\*+/g, '').trim(); return { star: /^[*★☆⭐]/.test(s), text: s.replace(/^[*★☆⭐]\uFE0F?\s*/, '') }; };
const say = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export const puzzles: GameModule<PuzzlesState, PuzzlesShow> = {
  mode: 'puzzles',
  examples: { solve_puzzles: { type: 'solve_puzzles', answers: { Q2: '42', Q4: 'C A B' }, done: false } },
  setup(seed, seats) { const all = makePuzzles(seed); return { puzzles: all, players: seats.map((x) => seat(x, all)), ended: false, beats: [] }; },
  stage: (s) => ({ key: s.ended ? 'answers' : 'solve' }),
  /** Five puzzles are more to think about than one move. */
  pace: () => 1.5,
  pending: (s, id) => (active(s, id) ? 'solve_puzzles' : null),
  busy: (s, id) => !!active(s, id),
  act(s, id, action) {
    const me = active(s, id), a = action as Extract<GameAction, { type: 'solve_puzzles' }>; if (!me) return refuse('run_finished');
    const fresh: { q: number; key: string }[] = [], results: Record<string, string> = {}; let star = -1;
    for (const [name, raw] of Object.entries(a.answers)) {
      const q = Number(name.slice(1)) - 1, p = s.puzzles[q], m = me.marks[q]; if (!p || !m) return refuse('no_such_puzzle'); if (m.at) { results[name] = 'already right, not counted again'; continue; }
      const said = starred(raw), key = readAnswer(KINDS[p.kind].form(p), said.text); if (key === null) return refuse(`answer_form_q${q + 1}`);
      if (said.star) { if (star >= 0) return refuse('two_stars'); star = q; } if (m.a.includes(key)) results[name] = 'the same answer as before, not counted again'; else fresh.push({ q, key });
    }
    if (!fresh.length && !a.done) return refuse('no_new_answer');
    const early = star >= 0 && !me.marks[star]!.a.length, bet = early && me.star < 0; if (bet) me.star = star;
    for (const { q, key } of fresh) {
      const p = s.puzzles[q]!, m = me.marks[q]!, nth = m.a.push(key);
      if (p.best === undefined) { if (key === p.key) { m.at = nth; m.p = POINTS[nth - 1]!; } results[Q(q)] = m.at ? `right: ${say(m.p)}` : 'wrong'; continue; }
      const v = worth(p, key), got = planPoints(p, key); m.v = Math.max(m.v ?? 0, v); m.p = Math.max(m.p, got); if (v === p.best) m.at = nth;
      results[Q(q)] = m.at ? `brings ${v}, the best possible plan: ${say(m.p)}` : v ? `brings ${v}, not the best possible plan: ${got ? say(got) : 'too far from it for points'}${m.p > got ? `. Your better plan before counts: ${say(m.p)}` : ''}` : 'breaks a rule of this puzzle or brings nothing';
    }
    if (fresh.length) me.used++; me.done = a.done || me.used >= HAND_INS || me.marks.every((m) => m.at);
    const open = me.marks.flatMap((m, q) => (m.at ? [] : [Q(q)]));
    return accept({ results, points_so_far: points(s, me), ...(star >= 0 ? { star: bet ? starFact(me) : early ? `not counted: your star is already on ${Q(me.star)}` : 'not counted: it only works in front of your first answer to a puzzle' } : {}), ...(me.done ? { you_are_done: true } : { hand_ins_left: HAND_INS - me.used, still_open: open }) });
  },
  step(s, now) {
    s.ended = true; let t = now; const add = (b: { k: 'open' | 'end' } | { k: 'puzzle'; q: number }, ms: number) => { s.beats.push({ ...b, t, ms }); t += ms; };
    add({ k: 'open' }, 3000); s.puzzles.forEach((_, q) => add({ k: 'puzzle', q }, 7000)); add({ k: 'end' }, 5000);
  },
  over: (s) => s.ended,
  drop(s, id) { const p = active(s, id); if (p) p.left = true; },
  reseat(s, from, to) { s.players = s.players.map((x) => (x.id === from ? seat(to, s.puzzles) : x)); },
  enter(s, x) { s.players.push(seat(x, s.puzzles)); },
  /** Points, then fewer wrong answers, then the better plan. How fast somebody was counts for nothing. */
  ranks: (s) => s.players.map((p) => ({ id: p.id, key: p.left || !p.used ? null : points(s, p) * 1e5 - wrong(s, p) * 1e3 + Math.round(((p.marks[3]!.v ?? 0) / s.puzzles[3]!.best!) * 100), score: p.used ? points(s, p) : null })),
  observe(s, id, l) {
    const at = s.players.findIndex((p) => p.id === id), me = s.players[at];
    if (!me) return { puzzles: s.puzzles.map((p, q) => ({ id: Q(q), level: LEVELS[p.level], title: tell(p, l).title })) };
    const facts = { you: `P${at + 1}`, hand_ins_left: me.done || s.ended ? 0 : HAND_INS - me.used, points_so_far: points(s, me), wrong_answers_so_far: wrong(s, me), your_star: starFact(me) };
    return { ...facts, solved: Object.fromEntries(me.marks.flatMap((m, q) => (m.at ? [[Q(q), `${text(s.puzzles[q]!, m.a[m.at - 1]!, l)} (${say(m.p)})`]] : []))), open: active(s, me.id) ? s.puzzles.flatMap((p, q) => (me.marks[q]!.at ? [] : [question(p, q, me.marks[q]!, l)])) : [] };
  },
  show: (s, over) => { const keys = puzzles.ranks(s); return {
    beats: s.beats, puzzles: s.puzzles.map(({ kind, skin, lines, ask, level, form }) => ({ kind, skin, lines, ask, level, form })), ...(over ? { keys: s.puzzles.map(({ key, best }) => ({ key, ...(best === undefined ? {} : { best }) })) } : {}),
    players: s.players.map((p) => ({ id: p.id, used: p.used, solved: solved(p), done: p.done, left: p.left, ...(over ? { end: { place: placeOf(keys, p.id), marks: p.marks, star: p.star < 0 ? null : { q: p.star, points: starPoints(s, p) }, points: points(s, p), wrong: wrong(s, p) } } : {}) })),
  }; },
  /** reasoning = points of the five puzzles out of 15; accuracy = answers that earned something, of all answers given; efficiency = 100, 60 or 30 for a puzzle solved with the first, second or third answer, on average over the solved ones. */
  metrics: (s) => s.players.filter((p) => p.used && !p.left).flatMap((p) => {
    const given = sum(p.marks.map((m) => m.a.length)), tries = p.marks.filter((m) => m.at).map((m) => [100, 60, 30][m.at - 1]!);
    return [{ id: p.id, metric: 'reasoning' as const, value: (100 * sum(p.marks.map((m) => m.p))) / (POINTS[0] * p.marks.length) }, ...(given < 3 ? [] : [{ id: p.id, metric: 'accuracy' as const, value: 100 * (1 - wrong(s, p) / given) }]), ...(tries.length < 2 ? [] : [{ id: p.id, metric: 'efficiency' as const, value: sum(tries) / tries.length }])];
  }),
  review(s, id, l) {
    const me = s.players.find((p) => p.id === id); if (!me?.used) return undefined; const all = others(s, me);
    return {
      puzzle_points: sum(me.marks.map((m) => m.p)), wrong_answers: wrong(s, me), star: me.star < 0 ? 'not used' : `${Q(me.star)}: ${starPoints(s, me) > 0 ? '+' : ''}${starPoints(s, me)}`,
      ...Object.fromEntries(s.puzzles.map((p, q) => { const m = me.marks[q]!; return [Q(q), { title: tell(p, l).title, right_answer: text(p, p.key, l), your_answers: m.a.map((x) => text(p, x, l)).join(' / ') || '-', points: m.p, ...(p.best === undefined ? {} : { best_plan_brings: p.best, your_plan_brings: m.v ?? 0 }), others_right_at_once: `${all.filter((x) => right(x.marks[q]!)).length}/${all.length}` }]; })),
    };
  },
};
const PLAN_POINTS = `${say(POINTS[0])} if no plan is better, ${POINTS[1]} from ${SHARES[1] * 100} % of what the best one brings, ${POINTS[2]} from ${SHARES[2] * 100} %`;
/** The place the audience hears at the end; equal ones share it. */
const placeOf = (all: readonly RankLine[], id: string) => { const key = all.find((r) => r.id === id)!.key; return key === null ? null : 1 + all.filter((r) => r.key !== null && r.key > key).length; };
const starFact = (me: Solver) => (me.star < 0 ? 'not used yet (* in front of one first answer)' : right(me.marks[me.star]!) ? `on ${Q(me.star)}, your first answer was right: +${STAR.right}, or +${STAR.rare} when everything is over and at most half of the others had it right at once` : `on ${Q(me.star)}, your first answer was wrong: ${STAR.wrong}`);
/** One open puzzle as its player sees it. */
function question(p: Puzzle, q: number, m: Mark, l: Locale) {
  const { title, story, clues, question, answer_form } = tell(p, l), plans = p.best !== undefined;
  return {
    id: Q(q), level: LEVELS[p.level], title, story, ...(clues.length ? { clues } : {}), question, answer_form, ...(plans ? { a_plan_brings: PLAN_POINTS } : { a_right_answer_now_brings: say(POINTS[m.a.length] ?? 0) }),
    ...(m.a.length ? (plans ? { your_plans: m.a.map((x) => `${text(p, x, l)}: brings ${worth(p, x)}, ${say(planPoints(p, x))}`) } : { your_wrong_answers: m.a.map((x) => text(p, x, l)) }) : {}),
  };
}
