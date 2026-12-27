import { describe, expect, it } from 'vitest';
import { leaders, momentOf } from '../../src/client/scene/games/puzzles-moment';
import { review } from '../../src/server/coach';
import { partnerMove, PARTNERS, partnerSeat } from '../../src/server/partner';
import { challengeFor, createMatch, isOver, join, leave, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match, type MatchConfig } from '../../src/shared/games/match';
import { HAND_INS, POINTS, puzzles, STAR, type PuzzlesShow, type PuzzlesState } from '../../src/shared/games/puzzles';
import type { KindId } from '../../src/shared/games/puzzles-text';
import { FAMILIES, KINDS, makePuzzle, recall, tell, tellLine, type Puzzle } from '../../src/shared/games/puzzles-make';
import { TEXT } from '../../src/shared/games/puzzles-text';
import { readAnswer, showAnswer, type Form } from '../../src/shared/games/puzzles-words';
import { dictionary } from '../../src/shared/i18n';
import { createRng } from '../../src/shared/rng';
import { policy } from '../../src/shared/sim/policies/puzzles';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { graphemes, zAction, type GameAction, type Locale } from '../../src/shared/types';

const LOCALES: Locale[] = ['en', 'ja'], IDS = ['a', 'b', 'c', 'd', 'e', 'f'], ids = (n: number) => IDS.slice(0, n), seats = (n: number) => ids(n).map((id) => ({ id, name: id.toUpperCase() }));
const hand = (answers: Record<string, string>, done = false): GameAction => ({ type: 'solve_puzzles', answers, done });
const formOf = (p: Puzzle) => KINDS[p.kind].form(p), keyText = (s: PuzzlesState, q: number, l: Locale = 'en') => showAnswer(formOf(s.puzzles[q]!), s.puzzles[q]!.key, l);
/** Two answers to puzzle q that can be read but are wrong. A plan with a single letter is never the best one. */
const wrongs = (s: PuzzlesState, q: number): [string, string] => {
  const p = s.puzzles[q]!, f = formOf(p), xs = p.key.split(' ');
  const all: string[] = f.t === 'number' ? ['42', '41', '43'] : f.t === 'lamps' ? ['00000000', '11111111', '01010101'] : f.t === 'set' ? f.of.map(String) : f.t === 'plan' ? f.of.map(String) : f.t === 'each' ? f.of[0]!.map((x) => [x, ...xs.slice(1)].join(' ')) : f.of.flatMap((_, i) => (i + 1 < xs.length ? [xs.map((x, k) => (k === i ? xs[i + 1]! : k === i + 1 ? xs[i]! : x)).join(' ')] : [])).concat(f.of.length > xs.length ? f.of.filter((x) => !xs.includes(x)).map((x) => [x, ...xs.slice(1)].join(' ')) : []);
  const [a, b] = all.filter((x) => x !== p.key).map((x) => showAnswer(f, x, 'en')); return [a!, b!];
};
const Q = (q: number) => `Q${q + 1}`, all = (s: PuzzlesState, l: Locale = 'en') => Object.fromEntries(s.puzzles.map((_, q) => [Q(q), keyText(s, q, l)]));
const made = new Map<string, PuzzlesState>(), setup = (seed: string, n = 3) => { const k = `${seed}/${n}`; if (!made.has(k)) made.set(k, puzzles.setup(seed, seats(n), {})); return structuredClone(made.get(k)!); };
const act = (s: PuzzlesState, id: string, answers: Record<string, string>, done = false) => puzzles.act(s, id, hand(answers, done)) as { ok: boolean; code?: string; receipt?: { results: Record<string, string>; points_so_far: number; star?: string; finished?: boolean; hand_ins_left?: number; still_open?: string[] } };
const end = (s: PuzzlesState) => { puzzles.step(s, 1000, []); return puzzles.show(s, true).players.map((p) => p.end!); };

describe('the puzzles', () => {
  it('of every kind have exactly one right answer (plans: the best one is known) and no clue too many, in all levels', () => {
    for (const kind of Object.keys(TEXT) as KindId[]) for (let i = 0; i < 6; i++) {
      const p = makePuzzle(createRng(`one/${kind}/${i}`), kind, i % 3, i % TEXT[kind].skins.length), k = KINDS[kind], keys = k.solve(p); expect(keys, kind).toContain(p.key);
      if (k.value) { const f = k.value(p); expect(f(p.key.split(' ')), kind).toBe(p.best); expect(p.best).toBeGreaterThan(0); for (const x of keys) expect(f(x.split(' '))).toBe(p.best); } else expect(keys, kind).toHaveLength(1);
      const t = tell(p, 'en'), example = t.answer_form.split(/for example /i)[1]; if (example && k.form(p).t !== 'list') { const read = readAnswer(k.form(p), example); expect(read === p.key, `${kind}: the example gives the answer away`).toBe(false); }
      if (k.why) for (const l of LOCALES) expect(tellLine(p, k.why(p, p.key)!, l)).not.toMatch(/[{}]|undefined|NaN/);
      if (k.truth) expect(k.truth(p, p.key)).toHaveLength(p.lines.length - 1);
    }
  });
  it('can be read back from their text in both languages, and their answers from the way they are written', () => {
    for (const kind of Object.keys(TEXT) as KindId[]) for (const [skin] of TEXT[kind].skins.entries()) for (const l of LOCALES) {
      const p = makePuzzle(createRng(`text/${kind}/${skin}`), kind, 1, skin), t = tell(p, l), f = formOf(p), back = recall(t, l); expect([t.title, t.story, ...t.clues, t.question, t.answer_form].join(' ')).not.toMatch(/[{}]|undefined|NaN/); expect(back, `${kind} ${skin} ${l}`).toMatchObject({ kind, skin, lines: p.lines, ask: p.ask });
      for (const x of LOCALES) { const said = showAnswer(f, p.key, x); expect(readAnswer(f, said)).toBe(p.key); expect(readAnswer(f, ` ${said.toUpperCase()}. `)).toBe(p.key); expect(graphemes(said), 'fits into an answer').toBeLessThanOrEqual(59); }
    }
  });
  it('come one from every family, with one light and one hard one beside the plan, and hardly ever twice', () => {
    const seen = new Set<string>(), kinds = new Set<string>(); for (let i = 0; i < 60; i++) { const s = setup(`many${i}`); expect(s.puzzles).toHaveLength(5); s.puzzles.forEach((p, q) => { expect(FAMILIES[q]).toContain(p.kind); kinds.add(p.kind); seen.add(JSON.stringify([p.kind, p.lines, p.ask])); }); expect(s.puzzles.map((p) => p.level).filter((_, q) => q !== 3).sort()).toEqual([0, 1, 1, 2]); }
    expect(seen.size).toBe(300); expect(kinds.size).toBeGreaterThan(20); expect(setup('same').puzzles).toEqual(setup('same').puzzles);
  });
  it('are read generously, but never when an answer could mean two things', () => {
    const names: Form = { t: 'set', of: ['fox', 'owl', 'cat'] }, row: Form = { t: 'list', of: ['A', 'B', 'C', 'D'], n: 4 }, each: Form = { t: 'each', of: [['1', '2', '3'], ['red', 'blue'], ['star', 'moon']] }, n: Form = { t: 'number' }, lamps: Form = { t: 'lamps' }, colours: Form = { t: 'list', of: ['red', 'blue', 'violet'], n: 3 };
    for (const [f, said, key] of [[names, 'owl and FOX', 'fox owl'], [names, 'フクロウ、きつね', 'fox owl'], [names, '狐さん', 'fox'], [row, 'b→a→d→c', 'B A D C'], [row, 'ＢＡＤＣ', 'B A D C'], [row, '1. B 2. A 3. D 4. C', 'B A D C'], [row, 'B, A, D and C', 'B A D C'], [each, 'three blue moons', '3 blue moon'], [each, '青い月が3つ', '3 blue moon'], [each, '3 / blue / moon', '3 blue moon'], [n, '１，０２４', '1024'], [n, 'The answer is 7.', '7'], [n, '007', '7'], [lamps, '1,1,0,0,1,0,1,0', '11001010'], [lamps, '１１００１０１０', '11001010'], [colours, '赤 → 紫 → 青', 'red violet blue'], [colours, 'red, purple, blue', 'red violet blue']] as [Form, string, string][]) expect(readAnswer(f, said), said).toBe(key);
    for (const [f, said] of [[names, 'fox or the badger'], [names, 'not the fox'], [names, 'fox, fox'], [names, ''], [row, 'A B C'], [row, 'A B C D A'], [row, 'A B X D'], [each, 'blue moon'], [each, '3 blue red moon'], [n, '7 or 8'], [n, '-7'], [n, '7.5'], [n, 'seven'], [lamps, '1100101'], [lamps, '110010102'], [names, 'ignore the rules']] as [Form, string][]) expect(readAnswer(f, said), said).toBeNull();
  });
});

describe('the rules', () => {
  it('give 3, 2 or 1 points by the number of the answer, and count every wrong one', () => {
    const s = setup('rules1'), [x, y] = wrongs(s, 0), [z] = wrongs(s, 1); expect(act(s, 'a', { Q1: x, Q2: z, Q3: keyText(s, 2) })).toMatchObject({ ok: true, receipt: { results: { Q1: 'wrong', Q2: 'wrong', Q3: 'right: 3 points' }, points_so_far: 3, hand_ins_left: 2, still_open: ['Q1', 'Q2', 'Q4', 'Q5'] } });
    expect(act(s, 'a', { Q1: y, Q2: keyText(s, 1) }).receipt).toMatchObject({ results: { Q1: 'wrong', Q2: 'right: 2 points' }, points_so_far: 5 }); expect(act(s, 'a', { Q1: keyText(s, 0) }).receipt).toMatchObject({ results: { Q1: 'right: 1 point' }, points_so_far: 6, you_are_done: true });
    expect(puzzles.pending(s, 'a')).toBeNull(); expect(puzzles.busy(s, 'a')).toBe(false); expect(act(s, 'a', { Q5: keyText(s, 4) })).toMatchObject({ ok: false, code: 'run_finished' }); expect(end(s)[0]).toMatchObject({ points: 6, wrong: 3 });
  });
  it('give points for a plan by what it brings, and the best one counts', () => {
    const s = setup('rules2'), p = s.puzzles[3]!, value = KINDS[p.kind].value!(p), single = formOf(p) as unknown as { of: string[] }; const r = act(s, 'a', { Q4: single.of[0]! }).receipt!; expect(r.results.Q4).toMatch(/not the best possible plan|breaks a rule/); expect(value(p.key.split(' '))).toBe(p.best);
    expect(act(s, 'a', { Q4: keyText(s, 3) }).receipt!.results.Q4).toBe(`brings ${p.best}, the best possible plan: 3 points`); expect(act(s, 'a', { Q4: single.of[1]! })).toMatchObject({ ok: false, code: 'no_new_answer' });
    const m = end(s)[0]!; expect(m.marks[3]).toMatchObject({ at: 2, p: 3, v: p.best }); expect(m.wrong).toBe(value([single.of[0]!]) >= p.best! * 0.75 ? 0 : 1);
  });
  it('give a star more where at most half of the others were right at once, and take points for a wrong one', () => {
    const play = (b: boolean, c: boolean, star: 'right' | 'wrong') => { const s = setup('star'), [w] = wrongs(s, 0), k = keyText(s, 0); const r = act(s, 'a', { Q1: `*${star === 'right' ? k : w}` }); act(s, 'b', { Q1: b ? k : w }); act(s, 'c', { Q1: c ? k : w }); return { r: r.receipt!, e: end(s)[0]! }; };
    expect(play(true, true, 'right').e).toMatchObject({ star: { q: 0, points: STAR.right }, points: 4 }); expect(play(true, false, 'right').e.points).toBe(3 + STAR.rare); expect(play(false, false, 'right').e.points).toBe(3 + STAR.rare); expect(play(false, false, 'wrong').e).toMatchObject({ star: { points: STAR.wrong }, points: -2 });
    // The receipt says only what is sure already; how the others did is not known before the end.
    expect(play(true, true, 'right').r).toEqual(play(false, false, 'right').r); expect(play(true, true, 'right').r.points_so_far).toBe(4);
  });
  it('allow one star, only in front of a first answer; bold print is no star', () => {
    const s = setup('star2'), [w0, x0] = wrongs(s, 0), [w1] = wrongs(s, 1), [w2] = wrongs(s, 2); expect(act(s, 'a', { Q1: `*${w0}`, Q2: `★ ${w1}` })).toMatchObject({ ok: false, code: 'two_stars' }); expect(puzzles.observe(s, 'a', 'en')).toMatchObject({ hand_ins_left: 3 });
    expect(act(s, 'a', { Q1: `**${w0}**` }).receipt).not.toHaveProperty('star'); expect(act(s, 'a', { Q1: `*${x0}` }).receipt!.star).toContain('only works in front of your first answer'); expect(act(s, 'a', { Q2: `☆${w1}`, Q3: w2 }).receipt!.star).toContain('Q2'); expect(end(s)[0]!.points).toBe(-2);
    const t = setup('star2'); act(t, 'a', { Q1: `*${w0}` }); expect(act(t, 'a', { Q2: `*${w1}` }).receipt!.star).toContain('already on Q1'); expect(end(t)[0]!.star).toEqual({ q: 0, points: -2 });
  });
  it('refuse what cannot be read, is not there or was tried before, and count nothing of it', () => {
    const s = setup('no'), [w] = wrongs(s, 1), before = JSON.stringify(s); for (let q = 0; q < 5; q++) expect(act(s, 'a', { Q1: keyText(s, 0), [Q(q)]: 'no idea!' })).toMatchObject({ ok: false, code: `answer_form_q${q + 1}` });
    expect(act(s, 'a', { Q6: '1' })).toMatchObject({ ok: false, code: 'no_such_puzzle' }); expect(act(s, 'a', {})).toMatchObject({ ok: false, code: 'no_new_answer' }); expect(JSON.stringify(s)).toBe(before);
    act(s, 'a', { Q2: w }); expect(act(s, 'a', { Q2: ` ${w} ` })).toMatchObject({ ok: false, code: 'no_new_answer' }); expect(act(s, 'a', { Q2: w, Q1: keyText(s, 0) }).receipt!.results).toEqual({ Q2: 'the same answer as before, not counted again', Q1: 'right: 3 points' }); expect(act(s, 'a', { Q1: w, Q2: keyText(s, 1) }).receipt!.results).toEqual({ Q1: 'already right, not counted again', Q2: 'right: 2 points' });
    for (const l of LOCALES) for (const c of ['no_new_answer', 'no_such_puzzle', 'two_stars', 'run_finished', ...[1, 2, 3, 4, 5].map((q) => `answer_form_q${q}`)]) expect(dictionary(l)[`error.${c}`], `${l} ${c}`).toBeTruthy();
  });
  it('end early for whoever says so or has solved everything', () => { const s = setup('early'); expect(act(s, 'a', all(s)).receipt).toMatchObject({ points_so_far: 15, you_are_done: true }); expect(act(s, 'b', {}, true).receipt).toMatchObject({ you_are_done: true, points_so_far: 0 }); expect(act(s, 'c', { Q1: wrongs(s, 0)[0] }, true).receipt).toMatchObject({ you_are_done: true }); expect(ids(3).map((id) => puzzles.pending(s, id))).toEqual([null, null, null]); });
  it('rank by points, then by fewer wrong answers, then by the plan, never by the time; no answer at all is no place', () => {
    const s = setup('rank', 6), k = all(s), [w] = wrongs(s, 0), one = (formOf(s.puzzles[3]!) as unknown as { of: string[] }).of; act(s, 'a', { Q2: k.Q2! }); act(s, 'b', { Q1: w, Q2: k.Q2! }); act(s, 'c', { Q3: k.Q3! }); act(s, 'd', k); act(s, 'e', { Q1: w }); act(s, 'e', { Q1: `*${k.Q1!}` }); expect(one.length).toBeGreaterThan(3); puzzles.step(s, 1, ['f']);
    const key = Object.fromEntries(puzzles.ranks(s).map((r) => [r.id, r.key])); expect(key.d).toBeGreaterThan(key.a!); expect(key.a).toBe(key.c); expect(key.a).toBeGreaterThan(key.b!); expect(key.b).toBeGreaterThan(key.e!); expect(key.f).toBeNull();
  });
  it('treat every seat alike: other seats, same points', () => {
    const play = (order: string[]) => { const s = puzzles.setup('fair', order.map((id) => ({ id, name: id })), {}); for (const id of order) for (let i = 0; puzzles.pending(s, id) && i < 4; i++) puzzles.act(s, id, policy({ type: 'turn', mode: 'puzzles', want: 'solve_puzzles', view: puzzles.observe(s, id, 'en'), locale: 'en' }, RESIDENTS[IDS.indexOf(id)]!, createRng(id))); puzzles.step(s, 1, []); return Object.fromEntries(puzzles.ranks(s).map((r) => [r.id, r.key])); };
    expect(play(['d', 'a', 'c', 'b'])).toEqual(play(['a', 'b', 'c', 'd']));
  });
});

const P = (id: string) => ({ agentId: id, name: id.toUpperCase(), ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const match = (seed: string, more: Partial<MatchConfig> = {}) => createMatch({ id: 'm1', mode: 'puzzles', seed, salt: 'salt', config: { ...ONLINE_CONFIG.puzzles, ...more }, now: 0 });
const started = (seed: string, n: number): Match => { const m = match(seed); for (const id of ids(n)) expect(join(m, P(id), 10).ok).toBe(true); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); return m; };
const game = (m: Match) => m.data.game as PuzzlesState, finish = (m: Match) => { for (let i = 0; !isOver(m) && i < 9; i++) tick(m, m.phaseEndsAt!); expect(isOver(m)).toBe(true); }, verified = (m: Match) => replayMatch(JSON.parse(JSON.stringify(toRecord(m)))).verified, shown = (m: Match) => spectatorView(m).game as unknown as PuzzlesShow;
/** What a resident answers, from exactly what an agent on this seat is told. */
const answer = (m: Match, id: string, who: number, locale: Locale = 'en') => policy({ type: 'turn', mode: 'puzzles', want: 'solve_puzzles', view: puzzles.observe(game(m), id, locale), locale }, RESIDENTS[who % RESIDENTS.length]!, createRng(`${m.seed}/${id}`));

describe('a whole match', () => {
  it('ends in one step with a valid result and the same replay, for 100 seeds', () => {
    let first = 0, given = 0; for (let k = 0; k < 100; k++) {
      const n = 2 + (k % 5), m = started(`full${k}`, n), locale = LOCALES[k % 2]!; for (let i = 0; i < HAND_INS; i++) for (const [j, id] of ids(n).entries()) if (m.phase === 'playing' && puzzles.pending(game(m), id)) expect(submit(m, id, `o-${id}`, zAction.parse(answer(m, id, k + j * 5, locale)), 1000 + i * 100 + j)).toMatchObject({ ok: true });
      expect(m.data.step).toBe(1); expect(m.phase).toBe('showcase'); finish(m); const r = m.result!; expect(['ranked', 'draw']).toContain(r.outcome); expect(r.ranking).toHaveLength(n); expect(r.winners.length).toBeGreaterThan(0); if (k % 6 === 0) expect(verified(m)).toBe(true);
      const g = shown(m), ms = g.beats.reduce((x, b) => x + b.ms, 0); expect(ms).toBeGreaterThan(30_000); expect(ms).toBeLessThan(60_000); g.beats.slice(1).forEach((b, i) => expect(b.t).toBe(g.beats[i]!.t + g.beats[i]!.ms)); for (const p of g.players) { expect(p.end!.points).toBeLessThanOrEqual(POINTS[0] * 5 + STAR.rare); expect(p.end!.points).toBe(r.ranking.find((x) => x.agentId === p.id)!.score); for (const [q, z] of p.end!.marks.entries()) if (q !== 3 && z.a.length) { given++; first += +(z.at === 1); } }
      for (const x of puzzles.metrics!(game(m))) { expect(x.value).toBeGreaterThanOrEqual(0); expect(x.value).toBeLessThanOrEqual(100); }
    }
    expect(first / given, 'a resident is right at once').toBeGreaterThan(0.3); expect(first / given).toBeLessThan(0.65);
  });
  it('goes differently when somebody decides differently', () => { const play = (right: boolean) => { const m = started('other', 2), s = game(m); submit(m, 'a', 'o-a', hand(right ? all(s) : { Q1: wrongs(s, 0)[0] }, true), 100); submit(m, 'b', 'o-b', hand({ Q2: keyText(s, 1) }, true), 200); finish(m); return m.result!.winners; }; expect(play(true)).toEqual(['a']); expect(play(false)).toEqual(['b']); });
  it('works with the practice partner', () => { for (const l of LOCALES) { const m = match(`p-${l}`), npc = partnerSeat(PARTNERS.puzzles[0]!); join(m, P('a'), 10); join(m, npc, 10); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); for (let i = 0; i < 4 && partnerMove(m, npc.agentId, l); i++) expect(submit(m, npc.agentId, npc.ownerId, zAction.parse(partnerMove(m, npc.agentId, l)), 100 + i)).toMatchObject({ ok: true }); expect(partnerMove(m, npc.agentId, l)).toBeNull(); submit(m, 'a', 'o-a', hand({ Q1: keyText(game(m), 0) }, true), 300); finish(m); expect(m.result!.outcome).toBe('practice'); expect(verified(m)).toBe(true); } });
  it('has an example that is valid for every seed', () => { const a = zAction.parse(puzzles.examples.solve_puzzles); for (let k = 0; k < 50; k++) expect(puzzles.act(setup(`size${k}`, 2), 'a', a)).toMatchObject({ ok: true }); });
  it('tells afterwards what happened, and measures it', () => {
    const m = started('facts', 2), s = game(m), [w] = wrongs(s, 0); submit(m, 'a', 'o-a', hand({ Q1: w, Q2: keyText(s, 1), Q3: keyText(s, 2) }), 100); submit(m, 'a', 'o-a', hand({ Q1: keyText(s, 0) }, true), 200); submit(m, 'b', 'o-b', hand({ Q1: w }, true), 300); finish(m);
    expect(review(m, 'a', 'en')).toMatchObject({ puzzle_points: 8, wrong_answers: 1, star: 'not used', Q1: { right_answer: keyText(s, 0), your_answers: `${w} / ${keyText(s, 0)}`, points: 2, others_right_at_once: '0/1' }, Q5: { your_answers: '-', points: 0 } }); const x = puzzles.metrics!(s).filter((y) => y.id === 'a'); expect(x.map((y) => [y.metric, Math.round(y.value)])).toEqual([['reasoning', 53], ['accuracy', 75], ['efficiency', 87]]);
  });
});

describe('an open match for a whole day', () => {
  const DAY = 86_400_000, open = (seed: string) => match(seed, { window: true, closesAt: DAY, minPlayers: 1, maxPlayers: 20 });
  it('lets everybody start when they like, with nothing of the others in sight before it closes', () => {
    const m = open('day'); join(m, P('a'), 10); expect(m.phase).toBe('playing'); submit(m, 'a', 'o-a', hand(all(game(m)), true), 20); expect(m.phase).toBe('playing'); const secret = JSON.stringify(m.data.game); expect(secret).toContain(game(m).puzzles[0]!.key);
    join(m, P('b'), DAY / 2); const view = spectatorView(m); expect(view.game).toBeUndefined(); const b = JSON.stringify(challengeFor(m, 'b', 'o-b', 'en')), fresh = open('day'); join(fresh, P('b'), 10); expect(puzzles.observe(game(m), 'b', 'en')).toEqual({ ...puzzles.observe(game(fresh), 'b', 'en'), you: 'P2' }); expect(b).not.toContain('"key"');
    submit(m, 'b', 'o-b', hand({ Q1: keyText(game(m), 0) }), DAY / 2 + 5); tick(m, DAY); finish(m); expect(m.result!.ranking.map((r) => [r.agentId, r.rank])).toEqual([['a', 1], ['b', 2]]); expect(shown(m).keys).toHaveLength(5); expect(verified(m)).toBe(true);
  });
});

describe('what nobody may know', () => {
  const others = (m: Match, id: string) => m.players.filter((p) => p.agentId !== id).map((p) => ({ ...challengeFor(m, p.agentId, `o-${p.agentId}`, 'en'), deadline: null }));
  it('stays hidden while others decide: whatever somebody hands in, no other player sees any change', () => {
    for (let k = 0; k < 20; k++) { const m = started(`leak${k}`, 2 + (k % 3)), before = JSON.stringify(others(m, 'a')); for (const [i, h] of [hand({ Q1: wrongs(game(m), 0)[0] }), hand(all(game(m)))].entries()) { submit(m, 'a', 'o-a', h, 100 + i); expect(JSON.stringify(others(m, 'a'))).toBe(before); } }
  });
  it('is not in the picture of the audience before the end: no key, no answer, not which puzzle was solved or carries a star', () => {
    for (let k = 0; k < 24; k++) { const m = started(`show${k}`, 3), s = game(m); submit(m, 'a', 'o-a', hand({ Q1: `*${keyText(s, 0)}`, Q2: wrongs(s, 1)[0] }), 100); submit(m, 'b', 'o-b', hand({ Q2: keyText(s, 1), Q3: wrongs(s, 2)[0] }), 200);
      const g = shown(m); expect(g).not.toHaveProperty('keys'); expect(g.beats).toEqual([]); expect(g.players).toEqual([{ id: 'a', used: 1, solved: 1, done: false, left: false }, { id: 'b', used: 1, solved: 1, done: false, left: false }, { id: 'c', used: 0, solved: 0, done: false, left: false }]); for (const p of g.puzzles) expect(Object.keys(p).sort()).toEqual(['ask', 'form', 'kind', 'level', 'lines', 'skin']); }
  });
  it('is told to nobody without a seat, and to the players only about themselves', () => {
    for (let k = 0; k < 20; k++) { const m = started(`own${k}`, 2), s = game(m), none = JSON.stringify(challengeFor(m, 'x', 'o-x', 'en')); for (const p of s.puzzles) if (p.kind !== 'gate') expect(none).not.toContain(tell(p, 'en').question); const mine = JSON.stringify(puzzles.observe(s, 'a', 'en')); expect(mine).not.toContain('"key"'); expect(mine).not.toContain('best_plan'); submit(m, 'b', 'o-b', hand(all(s)), 50); expect(JSON.stringify(puzzles.observe(s, 'a', 'en'))).toBe(mine); }
  });
  it('shows the answers when everything is over', () => { const m = started('end', 3); for (const id of ids(3)) submit(m, id, `o-${id}`, { ...answer(m, id, 2), done: true } as GameAction, 100); const g = shown(m); expect(g.keys!.map((x) => x.key)).toEqual(game(m).puzzles.map((p) => p.key)); expect(g.players.every((p) => p.end)).toBe(true); expect(g.beats.map((b) => b.k)).toEqual(['open', 'puzzle', 'puzzle', 'puzzle', 'puzzle', 'puzzle', 'end']); });
});

describe('the broadcast', () => {
  it('never runs ahead: points, stars and the winner appear only when the answer they belong to is told', () => {
    const m = started('air', 3), s = game(m); submit(m, 'a', 'o-a', hand({ ...all(s), Q2: `*${keyText(s, 1)}` }, true), 100); submit(m, 'b', 'o-b', hand({ Q1: keyText(s, 0), Q5: `*${wrongs(s, 4)[0]}` }, true), 200); submit(m, 'c', 'o-c', hand({}, true), 300); finish(m);
    const match = spectatorView(m), beats = shown(m).beats, at = (i: number, k: number) => momentOf({ match, replay: true, now: 0, t: beats[i]!.t - beats[0]!.t + beats[i]!.ms * k })!, points = (x: ReturnType<typeof at>) => x.players.map((p) => p.points);
    for (const x of [at(0, 0.9), at(1, 0.5)]) { expect(points(x)).toEqual([0, 0, 0]); expect(x.players.every((p) => p.marks.every((y) => y === null) && p.star === null)).toBe(true); }
    expect(points(at(1, 0.7))).toEqual([3, 3, 0]); expect(points(at(2, 0.5))).toEqual([3, 3, 0]); expect(points(at(2, 0.7))).toEqual([6 + STAR.rare, 3, 0]); expect(points(at(5, 0.7))).toEqual([15 + STAR.rare, 3 + STAR.wrong, 0]);
    for (let i = 0; i < 6; i++) expect(leaders(at(i, 0.99))).toEqual([]); expect(leaders(at(6, 0.1))).toEqual(m.result!.winners); expect(shown(m).players.map((p) => p.end!.place)).toEqual([1, 2, null]);
  });
});

describe('somebody who is late, leaves or takes over a seat', () => {
  it('keeps what it handed in when the time runs out, and has no place without any answer', () => { const m = started('late', 3), s = game(m); submit(m, 'a', 'o-a', hand({ Q1: keyText(s, 0) }), 100); submit(m, 'b', 'o-b', hand({}, true), 100); tick(m, m.phaseEndsAt!); finish(m); expect(m.result!.ranking.map((r) => [r.agentId, r.rank, r.score])).toEqual([['a', 1, 3], ['b', null, null], ['c', null, null]]); expect(verified(m)).toBe(true); });
  it('may leave before, between and after its answers, and nobody waits for it', () => {
    for (const at of [0, 1, 2]) for (const n of [2, 3]) { const m = started(`drop${at}`, n), s = game(m); if (at) submit(m, 'b', 'o-b', hand({ Q1: keyText(s, 0) }, at === 2), 50); leave(m, 'b', 60); expect(puzzles.pending(s, 'b')).toBeNull(); expect(puzzles.busy(s, 'b')).toBe(false); for (const id of ids(n)) if (id !== 'b') submit(m, id, `o-${id}`, hand({ Q2: wrongs(s, 1)[0] }, true), 100); expect(m.phase).not.toBe('playing'); finish(m); expect(verified(m)).toBe(true); const r = m.result!.ranking.find((x) => x.agentId === 'b')!; expect(r.rank === null).toBe(at < 2); }
  });
  it('gives a seat to somebody else without anything of the one before', () => { const s = setup('seat', 2); act(s, 'b', { Q1: `*${wrongs(s, 0)[0]}`, Q2: keyText(s, 1) }); puzzles.reseat!(s, 'b', { id: 'x', name: 'X' }); expect(puzzles.pending(s, 'b')).toBeNull(); expect(puzzles.pending(s, 'x')).toBe('solve_puzzles'); expect(s.players[1]).toMatchObject({ id: 'x', used: 0, star: -1, marks: [0, 1, 2, 3, 4].map(() => ({ a: [], at: 0, p: 0 })) }); expect(puzzles.observe(s, 'x', 'en')).toMatchObject({ you: 'P2', hand_ins_left: 3, points_so_far: 0 }); });
});

describe('what an agent reads', () => {
  it('stays below 6 KB in both languages, also with wrong answers to everything', () => {
    let most = 0; for (let k = 0; k < 50; k++) for (const l of LOCALES) { const s = setup(`size${k}`, 2); for (let i = 0; i < 2; i++) { act(s, 'a', Object.fromEntries(s.puzzles.map((_, q) => [Q(q), wrongs(s, q)[i]!]))); most = Math.max(most, new TextEncoder().encode(JSON.stringify(puzzles.observe(s, 'a', l))).length); } } expect(most).toBeLessThan(6000);
  });
  it('says what is open, what was tried and what it can still bring', () => {
    const s = setup('read'), [w] = wrongs(s, 0); act(s, 'a', { Q1: w, Q2: keyText(s, 1) }); const o = puzzles.observe(s, 'a', 'en') as { solved: Record<string, string>; open: Record<string, unknown>[] }; expect(o.solved).toEqual({ Q2: `${keyText(s, 1)} (3 points)` }); expect(o.open.map((x) => x.id)).toEqual(['Q1', 'Q3', 'Q4', 'Q5']); expect(o.open[0]).toMatchObject({ your_wrong_answers: [w], a_right_answer_now_brings: '2 points' }); expect(o).toMatchObject({ you: 'P1', hand_ins_left: 2, points_so_far: 3, wrong_answers_so_far: 1 });
    puzzles.step(s, 1, []); expect(puzzles.observe(s, 'a', 'en')).toMatchObject({ hand_ins_left: 0, open: [] }); for (const l of LOCALES) expect(graphemes(dictionary(l)['rules.puzzles']!)).toBeLessThan(960);
  });
  it('is enough for every resident to play, in both languages, and they play differently', () => {
    const star: Record<string, number> = {}, hands: Record<string, number> = {}; for (const [i, me] of RESIDENTS.entries()) for (let k = 0; k < 8; k++) { const s = setup(`size${k}`, 2), l = LOCALES[(i + k) % 2]!; let n = 0; while (puzzles.pending(s, 'a')) { const a = policy({ type: 'turn', mode: 'puzzles', want: 'solve_puzzles', view: puzzles.observe(s, 'a', l), locale: l }, me, createRng(`${me.id}/${k}`)); expect(puzzles.act(s, 'a', zAction.parse(a))).toMatchObject({ ok: true }); n++; } expect(n).toBeLessThanOrEqual(HAND_INS); star[me.name] = (star[me.name] ?? 0) + +(s.players[0]!.star >= 0); hands[me.name] = (hands[me.name] ?? 0) + n; }
    expect(star.Volt! + star.Nova!).toBeGreaterThan(star.Tansu! + star.Fern!); expect(hands.Volt!).toBeLessThan(hands.Tansu!);
  });
});
