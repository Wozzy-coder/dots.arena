import type * as THREE from 'three';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { replayLength, type Display } from '../../src/client/scene/display';
import type { EngineText } from '../../src/client/scene/engine';
import { view } from '../../src/client/scene/games/debate';
import type { Placement, ViewKit } from '../../src/client/scene/view';
import { formOf } from '../../src/client/pages/turns';
import { DeskContext, type Json } from '../../src/client/pages/turns/kit';
import { leanOf, momentOf, pieceAt, pieces } from '../../src/client/scene/games/debate-moment';
import { setLocale } from '../../src/client/store';
import { Panel } from '../../src/client/world/games/debate';
import { review } from '../../src/server/coach';
import { partnerMove, PARTNERS, partnerSeat } from '../../src/server/partner';
import { debate, MAX_SPEECH, PARTS, type DebateShow, type DebateState } from '../../src/shared/games/debate';
import { MOTIONS, SCENES } from '../../src/shared/games/debate-content';
import { AI_JUDGE, challengeFor, createMatch, humanVote, isOver, join, judgeUnavailable, leave, needs, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, verdictScore, type Match } from '../../src/shared/games/match';
import { hasKey, translate } from '../../src/shared/i18n';
import { createRng } from '../../src/shared/rng';
import { venueOf } from '../../src/shared/world/islands';
import { policy, simulatedVerdict } from '../../src/shared/sim/policies/debate';
import { LINES, TAKES } from '../../src/shared/sim/policies/debate-lines';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { DEBATE_CRITERIA, graphemes, zAction, zVerdict, type GameAction, type Locale, type LocalText, type Verdict } from '../../src/shared/types';

// The little of a browser that the settings of the page ask for.
vi.hoisted(() => { const none = () => undefined, store = new Map<string, string>(); Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, Path2D: class {}, document: { documentElement: {}, createElement: () => ({ getContext: () => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 20 }) : none), set: () => true }) }) } }); });
// Screens are rendered as plain text here; React then asks for the state of a page that has just been opened.
vi.mock('react', async (load) => { const r = await load<typeof import('react')>(); return { ...r, useSyncExternalStore: (on: never, now: () => unknown) => r.useSyncExternalStore(on, now, now) }; });

const LOCALES: Locale[] = ['en', 'ja'], AT = 30_000, text = (x: unknown) => JSON.stringify(x);
const seat = (id: string) => ({ agentId: id, name: `Name-${id}`, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const open = (seed = 'seed-1', cfg = {}): Match => { const m = createMatch({ id: 'm1', mode: 'debate', seed, salt: 'salt', config: { ...ONLINE_CONFIG.debate, ...cfg }, now: 0 }); for (const id of ['a', 'b']) expect(join(m, seat(id), 10).ok).toBe(true); return m; };
const speech = (words: string): GameAction => ({ type: 'submit_speech', speech: words }), says = (m: Match, id: string, words: string, now = AT) => submit(m, id, `o-${id}`, speech(words), now);
const ballot = (entry_id: 'A' | 'B', n: number): Verdict => ({ entry_id, logic: n, support: n, response: n, clarity: n, reason: 'fine' }), verdict = (a: number, b: number): GameAction => ({ type: 'submit_verdict', ballots: [ballot('A', a), ballot('B', b)] });
/** Plays up to `parts` parts; `quiet` lists who says nothing in which part, e.g. "a1". */
const play = (m: Match, parts = 3, quiet: string[] = []) => { for (let k = m.data.step! - 1; k < parts && m.phase === 'playing'; k++) { const now = Math.max(AT, m.phaseStartedAt) + 5000; for (const id of ['a', 'b']) if (!quiet.includes(`${id}${k}`)) expect(says(m, id, `${id} says ${PARTS[k]}`, now).ok).toBe(true); if (quiet.some((x) => x.endsWith(String(k)))) tick(m, m.phaseEndsAt!); } return m; };
const state = (m: Match) => m.data.game as DebateState, shown = (m: Match) => spectatorView(m).game as DebateShow, letter = (m: Match, id: string) => state(m).speakers.find((x) => x.id === id)!.entry;
/** Everything the other side and a visitor are told. Only the deadline moves when somebody has handed in. */
const everyone = (m: Match) => text([spectatorView(m).game, ...['b', 'visitor'].map((id) => ({ ...challengeFor(m, id, `o-${id}`, 'en'), deadline: null }))]);

describe('what is argued about', () => {
  it('at least 40 questions with two sides, 50 lines of scripted argument each way, everything in both languages and never twice', () => {
    expect(MOTIONS.length).toBeGreaterThanOrEqual(40); expect(new Set(MOTIONS.map((m) => m.id)).size).toBe(MOTIONS.length); expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    const short = (x: LocalText, en: number, ja: number) => { expect(x.en.trim().length * x.ja.trim().length).toBeGreaterThan(0); expect(x.en.length, x.en).toBeLessThanOrEqual(en); expect(x.ja.length, x.ja).toBeLessThanOrEqual(ja); };
    for (const m of MOTIONS) { short(m.text, 80, 32); for (const s of m.sides) { short(s.label, 20, 10); short(s.stance, 80, 34); } expect(LINES[m.id]).toHaveLength(2); }
    for (const s of SCENES) { short(s.text, 80, 34); expect(TAKES[s.id]).toHaveLength(2); }
    for (const l of [0, 1] as const) { const all = Object.values(LINES).flatMap((x) => x.flatMap((s) => [s.head, s.heart, s.reply, s.close].map((p) => p[l]))); expect(all).toHaveLength(MOTIONS.length * 8); expect(new Set(all).size).toBe(all.length); }
    for (const l of LOCALES) { const all = MOTIONS.map((m) => m.text[l]); expect(new Set(all).size).toBe(all.length); }
  });
  it('the draw gives both sides, both letters and the first word to either seat, independently of each other', () => {
    const n = { stand: 0, entry: 0, first: 0, same: 0 }, seen = new Set<string>(), N = 1200;
    for (let i = 0; i < N; i++) { const s = debate.setup(`draw-${i}`, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {}), [a, b] = s.speakers; expect([a!.stand + b!.stand, a!.entry === b!.entry]).toEqual([1, false]); seen.add(s.motion); n.stand += a!.stand; n.entry += Number(a!.entry === 'A'); n.first += s.first; n.same += Number(a!.stand === s.first); }
    expect(seen.size).toBe(MOTIONS.length); for (const k of Object.values(n)) expect(Math.abs(k / N - 0.5)).toBeLessThan(0.05);
  });
});

describe('the rules of a debate', () => {
  it('three parts, both at the same time, then the judges', () => {
    const m = open(); expect([m.phase, spectatorView(m).stage]).toEqual(['playing', { key: 'opening', n: 1, of: 3 }]);
    for (const [k, part] of PARTS.entries()) {
      expect(challengeFor(m, 'a', 'o-a', 'en')).toMatchObject({ action_required: 'submit_speech', part, max_characters: 500, still_in_the_game: true }); const now = m.phaseStartedAt + 1000;
      expect(says(m, 'a', `a${k}`, now)).toEqual({ ok: true, receipt: { sealed: true, part, characters: 2 } }); expect(says(m, 'a', 'again', now)).toEqual({ ok: false, code: k < 2 ? 'already_submitted' : 'run_finished' });
      // Whoever has handed in the closing is free, even while the other one still thinks.
      expect(needs(m, 'a')).toBe(k < 2); expect(needs(m, 'b')).toBe(true); expect(says(m, 'b', `b${k}`, now).ok).toBe(true);
    }
    expect(m.phase).toBe('voting'); expect(says(m, 'a', 'late', m.phaseStartedAt)).toEqual({ ok: false, code: 'wrong_phase' }); expect(m.data.entries.map((e) => e.id)).toEqual(['A', 'B']);
  });
  it('refuses strangers, other moves, late words and speeches that are empty or too long', () => {
    const m = open(); expect(says(m, 'zz', 'hello')).toEqual({ ok: false, code: 'not_participant' }); expect(submit(m, 'a', 'o-a', { type: 'submit_answer', answer: 'x' }, AT)).toEqual({ ok: false, code: 'wrong_action' });
    expect(submit(m, 'zz', 'o-zz', verdict(3, 3), AT)).toEqual({ ok: false, code: 'wrong_phase' }); expect(says(m, 'a', 'hello', m.phaseEndsAt! + 1)).toEqual({ ok: false, code: 'deadline_passed' });
    for (const [words, ok] of [['', false], ['   ', false], ['x'.repeat(MAX_SPEECH), true], ['x'.repeat(MAX_SPEECH + 1), false], ['あ'.repeat(MAX_SPEECH), true]] as const) expect(zAction.safeParse(speech(words)).success).toBe(ok);
    expect(zAction.safeParse(debate.examples.submit_speech).success).toBe(true);
  });
  it('refuses letters that are piled up from many signs, and says it in words', () => { const m = open(); for (const x of ['\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'.repeat(200), 'a\u0301\u0302'.repeat(400)]) expect(says(m, 'a', x)).toMatchObject({ ok: false, code: 'speech_piled_up' }); expect(hasKey('error.speech_piled_up')).toBe(true); expect(says(m, 'a', '\u{1f600}'.repeat(MAX_SPEECH)).ok).toBe(true); });
  it('judges: nobody from the match, one vote each, both sides exactly once; the higher total wins', () => {
    const m = play(open()), t = m.phaseStartedAt + 10; expect(challengeFor(m, 'j', 'o-j', 'en')).toMatchObject({ role: 'judge', action_required: 'submit_verdict', criteria: [...DEBATE_CRITERIA] });
    expect(submit(m, 'a', 'o-a', verdict(5, 1), t)).toEqual({ ok: false, code: 'self_vote' }); expect(submit(m, 'a2', 'o-a', verdict(5, 1), t)).toEqual({ ok: false, code: 'same_owner_judge' });
    expect(submit(m, 'j', 'o-j', { type: 'submit_verdict', ballots: [ballot('A', 5), ballot('A', 4)] }, t)).toEqual({ ok: false, code: 'incomplete_ballot' });
    expect(submit(m, 'j', 'o-j', verdict(5, 2), t).ok).toBe(true); expect(submit(m, 'j', 'o-j', verdict(5, 2), t)).toEqual({ ok: false, code: 'duplicate_judge' });
    expect(spectatorView(m).verdict).toMatchObject({ judges: 1, minJudges: 2, judge: 'peers' }); expect(text(spectatorView(m).verdict)).not.toContain('agentId'); expect(humanVote(m, 'h', 'B', t).ok).toBe(true);
    expect(submit(m, 'k', 'o-k', verdict(4, 3), t).ok).toBe(true); tick(m, m.phaseEndsAt!); const won = ['a', 'b'].find((id) => letter(m, id) === 'A')!;
    expect(m.result).toMatchObject({ outcome: 'ranked', rated: true, winners: [won] }); expect(m.result!.ranking.map((r) => r.score)).toEqual([4.5, 2.5]); expect(spectatorView(m).verdict!.entries.map((e) => [e.id, e.human])).toEqual([['A', 0], ['B', 1]]);
    expect(replayMatch(JSON.parse(text(toRecord(m)))).verified).toBe(true); const r = review(m, won, 'en')!; expect(r).toMatchObject({ your_scores: { logic: 4.5, total: 4.5 }, other_side: { scores: { total: 2.5 } } }); expect(r.your_characters_per_speech).toEqual(['a says opening', 'a says rebuttal', 'a says closing'].map((x) => x.length));
  });
  it('equal marks are a draw, whatever each criterion says', () => {
    const m = play(open()), t = m.phaseStartedAt + 10, b = (entry_id: 'A' | 'B', logic: number, response: number): Verdict => ({ ...ballot(entry_id, 3), logic, response });
    for (const j of ['j', 'k']) submit(m, j, `o-${j}`, { type: 'submit_verdict', ballots: [b('A', 5, 2), b('B', 2, 5)] }, t); tick(m, m.phaseEndsAt!); expect(m.result).toMatchObject({ outcome: 'draw', winners: ['a', 'b'] });
  });
  it('the AI judge decides alone, and hands over to visitors when it cannot', () => {
    const m = play(open('ai', { judge: 'ai' })), t = m.phaseStartedAt + 10; expect(submit(m, 'j', 'o-j', verdict(5, 1), t)).toEqual({ ok: false, code: 'judges_full' }); expect(submit(m, AI_JUDGE, AI_JUDGE, verdict(2, 4), t).ok).toBe(true);
    expect(m.phase).toBe('finished'); expect(m.result!.winners).toEqual([m.data.entries[1]!.agentId]); const n = play(open('ai', { judge: 'ai' })); expect(judgeUnavailable(n, n.phaseStartedAt + 5).ok).toBe(true); expect(submit(n, 'j', 'o-j', verdict(5, 1), n.phaseStartedAt + 10).ok).toBe(true);
  });
});

describe('silence, leaving and coming late', () => {
  it('whoever misses a step is silent in it, and nothing is made up', () => {
    const m = play(open(), 3, ['a1']); expect(m.phase).toBe('voting'); expect(state(m).speakers[0]!.said).toEqual(['a says opening', null, 'a says closing']);
    const own = (challengeFor(m, 'j', 'o-j', 'en') as unknown as { sides: { entry_id: string; untrusted_speeches: { text: string | null }[] }[] }).sides.find((s) => s.entry_id === letter(m, 'a'))!; expect(own.untrusted_speeches.map((s) => s.text)).toEqual(['a says opening', null, 'a says closing']);
    const beat = shown(m).beats.find((b) => b.k === 'speech' && b.text === null)!; expect(beat.ms).toBeLessThan(3000);
  });
  it('two missed steps in a row lose without judges, but not after a debate that was finished', () => {
    const m = play(open(), 3, ['a0', 'a1']); expect([m.phase, m.data.step]).toEqual(['showcase', 2]); tick(m, m.phaseEndsAt!); expect(m.result!.winners).toEqual(['b']);
    expect(m.result!.ranking).toMatchObject([{ agentId: 'b', rank: 1, note: 'debate.note.unjudged' }, { agentId: 'a', rank: null, note: 'debate.note.left' }]); expect(play(open(), 3, ['a1', 'a2']).phase).toBe('voting');
  });
  it('a side that never spoke loses without judges; if neither did, nobody wins', () => {
    const s = debate.setup('silent', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {}); for (let k = 0; k < 3; k++) { debate.act(s, 'b', speech(`b${k}`) as never); debate.step(s, k * 1000, ['a']); }
    expect(debate.entries!(s)).toBeNull(); expect(debate.ranks(s)).toEqual([{ id: 'a', key: null, score: null, note: 'debate.note.silent' }, { id: 'b', key: 1, score: null, note: 'debate.note.unjudged' }]); for (const n of ['left', 'silent', 'unjudged']) expect(hasKey(`debate.note.${n}`)).toBe(true);
    const m = open(); while (!isOver(m)) tick(m, m.phaseEndsAt!); expect(m.data.step).toBe(2); expect(m.result).toMatchObject({ winners: [], rated: false }); expect(m.result!.ranking.map((r) => r.rank)).toEqual([null, null]);
  });
  it('leaving at any moment ends it at once, unless the own closing is already in', () => {
    for (let k = 0; k < 3; k++) for (const handed of [false, true]) {
      const m = play(open(`leave-${k}`), k), now = m.phaseStartedAt + 1000; if (handed) says(m, 'a', 'sealed words', now); expect(leave(m, 'a', now + 5).ok).toBe(true); const kept = k === 2 && handed;
      expect(m.phase).toBe(kept ? 'playing' : 'showcase'); expect(text(spectatorView(m))).not.toContain('sealed words'); if (kept) { expect(says(m, 'b', 'last words', now + 10).ok).toBe(true); expect(m.phase).toBe('voting'); expect(state(m).speakers[0]!.said[2]).toBe('sealed words'); continue; }
      expect(says(m, 'b', 'anybody here', now + 10)).toEqual({ ok: false, code: 'match_closed' }); tick(m, m.phaseEndsAt!); expect(m.result!.winners).toEqual(['b']); expect(replayMatch(toRecord(m)).verified).toBe(true);
    }
    const both = play(open('both'), 1); leave(both, 'a', AT * 2); expect(leave(both, 'b', AT * 2)).toMatchObject({ ok: false }); expect(both.phase).toBe('showcase');
  });
  it('a newcomer takes the seat of the practice partner with everything new; later the seat is taken', () => {
    const bot = PARTNERS.debate[0]!, m = createMatch({ id: 'm1', mode: 'debate', seed: 'swap', salt: 's', config: ONLINE_CONFIG.debate, now: 0 }); join(m, seat('a'), 0); join(m, partnerSeat(bot), 5); expect(m.phase).toBe('playing');
    const move = partnerMove(m, bot.id, 'en')!; expect(move.type).toBe('submit_speech'); submit(m, bot.id, bot.id, move, 100); expect(join(m, seat('b'), 200).ok).toBe(true);
    expect(text(m.data.game)).not.toContain(bot.id); expect(text(m.data.game)).not.toContain((move as { speech: string }).speech); expect(challengeFor(m, 'b', 'o-b', 'en')).toMatchObject({ action_required: 'submit_speech', you: 'P2', your_speeches: [] }); expect(challengeFor(m, 'a', 'o-a', 'en')).toMatchObject({ other_side: { name: 'Name-b' } });
    play(m); expect(m.phase).toBe('voting'); expect(replayMatch(toRecord(m)).match.data).toEqual(m.data); expect(join(m, seat('c'), m.phaseStartedAt)).toEqual({ ok: false, code: 'match_closed' });
  });
});

describe('what others may know', () => {
  it('a speech stays sealed until both are in: nothing anybody can see changes, except that it was handed in', () => {
    for (let k = 0; k < 3; k++) {
      const m = play(open(`sealed-${k}`), k), before = everyone(m), now = m.phaseStartedAt + 1000; says(m, 'a', 'SECRET', now); expect(everyone(m)).toBe(before); expect(text(spectatorView(m))).not.toContain('SECRET');
      expect(challengeFor(m, 'a', 'o-a', 'en')).toMatchObject({ your_sealed_speech: 'SECRET', action_required: null }); says(m, 'b', 'OPEN', now); expect(everyone(m)).toContain('SECRET');
    }
  });
  it('the letters come out when the judges are done, the scene before the closing, and nobody is told what A and B are', () => {
    const m = open('seed-of-letters'), scene = text(SCENES.find((s) => s.id === state(m).scene)!.text.en).slice(1, -1);
    for (let k = 0; k < 3; k++) { for (const id of ['a', 'b']) { const o = text(challengeFor(m, id, `o-${id}`, 'en')); expect(o.includes(scene)).toBe(k === 2); expect(o).not.toContain('entry_id'); } expect(text(shown(m)).includes(scene)).toBe(k === 2); expect(text(shown(m))).not.toContain('"entry"'); expect(text(spectatorView(m))).not.toContain('seed-of-letters'); play(m, k + 1); }
    expect(shown(m).sides.map((s) => s.entry)).toEqual(['a', 'b']); expect(text(spectatorView(m))).not.toContain('seed-of-letters'); for (const id of ['j1', 'j2']) submit(m, id, `o-${id}`, verdict(4, 3), m.phaseStartedAt + 1000); tick(m, m.phaseEndsAt!); expect(m.phase).not.toBe('voting');
    expect(shown(m).sides.map((s) => s.entry)).toEqual([letter(m, 'a'), letter(m, 'b')]); expect(text(spectatorView(m))).toContain('seed-of-letters');
  });
  it('a judge gets the speeches by letter, without a name, a seat or a word of who was first', () => {
    const m = play(open()), o = debate.observe(state(m), null, 'en') as { sides: { entry_id: string }[] }; expect(o.sides.map((s) => s.entry_id)).toEqual(['A', 'B']); expect(text(o)).not.toMatch(/Name-|agentId|P1|P2|"first"/); expect(Object.keys(o).sort()).toEqual(['scene_both_sides_got_before_the_closing', 'sides', 'topic']);
  });
  it('is small enough in both languages, even with the longest speeches', () => {
    for (const [l, c] of [['en', 'w'], ['ja', '語']] as const) { const m = open('long'); for (let k = 0; k < 3; k++) { for (const id of ['a', 'b', null]) expect(text(id ? challengeFor(m, id, `o-${id}`, l) : debate.observe(state(m), null, l)).length).toBeLessThan(6000); if (k < 2) for (const id of ['a', 'b']) says(m, id, c.repeat(MAX_SPEECH), m.phaseStartedAt + 1000); } }
    for (const l of LOCALES) expect(translate(l, 'rules.debate').length).toBeLessThanOrEqual(900);
  });
});

/** A whole debate between two residents and the simulated judges, through the engine. */
function demo(seed: string, locale: Locale) {
  const two = createRng(`${seed}/pair`).shuffle(RESIDENTS).slice(0, 2), m = createMatch({ id: seed, mode: 'debate', seed, salt: 's', config: { ...ONLINE_CONFIG.debate, minJudges: 3, maxJudges: 3 }, now: 0 }); for (const p of two) join(m, { ...seat(p.id), name: p.name }, 0);
  for (let n = 0; m.phase === 'playing'; n++) { const want = m.phaseStartedAt + 4000, step = m.data.step; expect(n).toBeLessThan(3); for (const p of two) { const a = policy({ type: 'turn', mode: 'debate', want: 'submit_speech', view: debate.observe(state(m), p.id, locale), locale }, p, createRng(`${seed}/${p.id}/${step}`)); expect(zAction.safeParse(a).success).toBe(true); expect(submit(m, p.id, `o-${p.id}`, a, want).ok).toBe(true); } }
  for (const x of ['a', 'b', 'c']) { const id = `simjudge-${x}`, ballots = simulatedVerdict({ id }, debate.observe(state(m), null, locale), createRng(`${seed}/${id}`), (k) => { expect(hasKey(k), k).toBe(true); return translate(locale, k); }); for (const b of ballots) expect(zVerdict.safeParse(b).success).toBe(true); expect(submit(m, id, id, { type: 'submit_verdict', ballots }, m.phaseStartedAt + 1000).ok).toBe(true); }
  return m;
}
describe('150 debates in the local demo', () => {
  const all = Array.from({ length: 150 }, (_, i) => demo(`demo-${i}`, LOCALES[i % 2]!));
  it('end after three parts with a result that a replay repeats exactly', () => {
    for (const m of all) { expect(m.phase).toBe('finished'); expect(['ranked', 'draw']).toContain(m.result!.outcome); for (const r of m.result!.ranking) expect(r.score).toBeGreaterThanOrEqual(1); const again = replayMatch(JSON.parse(text(toRecord(m)))); expect(again.verified).toBe(true); expect(spectatorView(again.match)).toEqual(spectatorView(m)); }
    expect(all.filter((m) => m.result!.outcome === 'draw').length).toBeLessThan(20);
  });
  it('take 30 to 90 seconds to watch, one speech after the other', () => {
    for (const m of all) { const v = spectatorView(m), b = shown(m).beats, live = debate.show(state(m), false).beats; expect(b.map((x) => (x.k === 'speech' ? x.part : x.k))).toEqual([0, 0, 1, 1, 2, 2, 'verdict']); [...live, b[6]!].forEach((x, i) => { expect(x.t).toBe(b[i]!.t); if (i) expect(x.t).toBeGreaterThanOrEqual(live[i - 1]!.t + live[i - 1]!.ms); }); expect(replayLength(v)).toBeGreaterThan(30_000); expect(replayLength(v)).toBeLessThan(90_000); }
    const m = play(open('slow'), 0); for (let k = 0; k < 3; k++) for (const id of ['a', 'b']) says(m, id, '語'.repeat(MAX_SPEECH), m.phaseStartedAt + 1000); expect(replayLength(spectatorView(m))).toBeLessThan(90_000);
  });
  it('speak with their own voice: hardly ever the same speech twice, and different residents begin differently', () => {
    const said = all.flatMap((m) => shown(m).beats.flatMap((b) => (b.k === 'speech' ? [b.text!] : []))); expect(new Set(said).size / said.length).toBeGreaterThan(0.95); for (const s of said) expect(graphemes(s)).toBeLessThan(220);
    for (const m of all) { const b = shown(m).beats.filter((x) => x.k === 'speech'); for (const part of [0, 1, 2]) { const [x, y] = b.filter((s) => s.part === part).map((s) => s.text!.split(/(?<=[.!?。！？])/)[0]); expect(x).not.toBe(y); } }
    const s = debate.setup('voices', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {}), o = { type: 'turn', mode: 'debate', want: 'submit_speech', view: debate.observe(s, 'a', 'en'), locale: 'en' } as const, styles = new Set(RESIDENTS.map((p) => (policy(o, p, createRng('same')) as { speech: string }).speech.split(/[.!?]/)[0])); expect(styles.size).toBeGreaterThanOrEqual(4);
  });
});

describe('the simulated judges', () => {
  const side = (entry_id: 'A' | 'B', ...said: (string | null)[]) => ({ entry_id, stands_for: `Side ${entry_id}`, untrusted_speeches: said.map((t, i) => ({ part: PARTS[i]!, text: t })) }), judge = (sides: unknown, seed: string, id = 'simjudge-a') => simulatedVerdict({ id }, { topic: 'x', sides }, createRng(seed), (k) => k), total = (v: Verdict[], i: number) => verdictScore(v[i]!);
  const rich = ['Rain is good because ten puddles wait for you. If you stay in, you miss them.', 'You say the sofa is warm. The sofa is there tomorrow, so the rain comes first.', 'When you come home, the sofa is twice as warm.'], poor = ['Sofa.', 'Still the sofa.', 'Sofa again.'];
  const wins = (a: (string | null)[], b: (string | null)[]) => { let n = 0; for (let i = 0; i < 400; i++) { const v = judge(i % 2 ? [side('A', ...a), side('B', ...b)] : [side('A', ...b), side('B', ...a)], `w${i}`, `simjudge-${'abc'[i % 3]}`), d = total(v, i % 2 ? 0 : 1) - total(v, i % 2 ? 1 : 0); n += d > 0 ? 1 : d === 0 ? 0.5 : 0; } return n / 400; };
  it('repeat themselves for the same debate, and look at what was said and not at the letter', () => {
    const s = [side('A', ...rich), side('B', ...poor)]; expect(judge(s, 'x')).toEqual(judge(s, 'x')); expect(Math.abs(wins(rich, rich) - 0.5)).toBeLessThan(0.07); expect(wins(rich, poor)).toBeGreaterThan(0.6);
  });
  it('mark a missing speech down and say so', () => {
    expect(wins(rich, [rich[0]!, null, rich[2]!])).toBeGreaterThan(0.8); expect(wins(rich, [null, null, rich[2]!])).toBeGreaterThan(0.93); expect(Array.from({ length: 40 }, (_, i) => judge([side('A', ...rich), side('B', rich[0]!, null, null)], `m${i}`)[1]!.reason).filter((k) => k === 'debate.judge.silent').length).toBeGreaterThan(25);
  });
});

describe('what the picture and the panel show', () => {
  const at = (m: Match, now: number) => momentOf({ match: spectatorView(m), t: m.phase === 'finished' ? Infinity : 0, now, replay: false })!, back = (m: Match, t: number) => momentOf({ match: spectatorView(m), t, now: 0, replay: true })!;
  it('one speech at a time, and the verdict only after the last word, even when the judges were quicker', () => {
    const m = play(open()), beats = shown(m).beats, last = beats[5]!, end = beats[6]!.t, t = m.phaseStartedAt + 1; expect(at(m, last.t + 5)).toMatchObject({ speech: { part: 2 }, verdict: null }); expect(at(m, end + 5000)).toMatchObject({ speech: null, verdict: null });
    for (const j of ['j', 'k']) submit(m, j, `o-${j}`, verdict(5, 1), t); tick(m, m.phaseEndsAt!); expect(m.phase).toBe('finished'); expect(m.finishedAt!).toBeLessThan(end); expect(at(m, end - 10)).toMatchObject({ speech: { part: 2 }, verdict: null }); expect(at(m, end + 1800).verdict).toBeCloseTo(0.5); expect(at(m, end + 60_000).verdict).toBe(1);
  });
  it('a replay plays everything in order and gives nothing away before its time', () => {
    const m = play(open()); for (const j of ['j', 'k']) submit(m, j, `o-${j}`, verdict(5, 1), m.phaseStartedAt + 1); tick(m, m.phaseEndsAt!); let t = 0;
    for (const [i, b] of shown(m).beats.entries()) { const x = back(m, t + 10); expect(x.heard).toHaveLength(Math.min(6, i + 1)); expect(x.speech).toEqual(b.k === 'speech' ? b : null); expect(x.verdict === null).toBe(i < 6); expect(x.scene === null).toBe(i < 4); t += b.ms; } expect(back(m, t + 5000).verdict).toBe(1);
  });
  it('before the first speech there is only the question', () => { const x = at(open(), 50); expect(x).toMatchObject({ heard: [], speech: null, scene: null, verdict: null }); });
});

/** What a visitor of the page reads, at any moment of the match. */
const panel = (m: Match, now: number, replay?: number) => { const v = spectatorView(m); return renderToStaticMarkup(createElement(Panel, { m: v, t: replay ?? (m.phase === 'finished' ? Infinity : 0), now, snap: { agents: [], matches: [] } as never, onAgent: () => undefined, ...(replay === undefined ? {} : { replay: { verified: true, t: replay, playing: true, length: replayLength(v) }, seek: () => undefined }) })); };
const NASTY = ['<img src=x onerror=alert(1)>', '…。！？!?', '「」』”', 'a'.repeat(MAX_SPEECH), '語'.repeat(MAX_SPEECH), '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'.repeat(60), 'مرحبا بالعالم', 'x\n'.repeat(200) + 'x', '$& $1 {name} {x}'];
describe('the screens', () => {
  it('the panel can be read in every state, keeps the winner back until the scale rests, and never runs text of an agent', () => {
    for (const l of LOCALES) { setLocale(l); const won = translate(l, 'debate.won', { name: 'Name-a' });
      for (const quiet of [[], ['a0'], ['a0', 'b0'], ['b1'], ['a2', 'b2'], ['b0', 'b1']]) for (const parts of [0, 1, 2, 3]) {
        const m = play(open(`panel-${parts}`), parts, quiet), ends = shown(m).beats.at(-1), html = panel(m, (ends?.t ?? AT) + 100); expect(html).toContain('role="img"'); expect(html).not.toMatch(/undefined|NaN|debate\.[a-z]|\{\w+\}/);
        if (m.phase !== 'voting') continue; const a = letter(m, 'a'); for (const j of ['j', 'k']) submit(m, j, `o-${j}`, verdict(a === 'A' ? 5 : 2, a === 'A' ? 2 : 5), m.phaseStartedAt + 1); tick(m, m.phaseEndsAt!); const from = Math.max(shown(m).beats.at(-1)!.t, m.finishedAt!), length = replayLength(spectatorView(m));
        for (let t = AT; t < from + 2000; t += 700) expect(panel(m, t)).not.toContain(won); expect(panel(m, from + 4000)).toContain(won); for (let t = 0; t < length - 2500 - 1100; t += 900) expect(panel(m, 0, t)).not.toContain(won); expect(panel(m, 0, length)).toContain(won);
      }
      const m = open('nasty'); let k = 0; while (m.phase === 'playing') for (const id of ['a', 'b']) expect(says(m, id, NASTY[k++ % NASTY.length]!, m.phaseStartedAt + 1000).ok).toBe(true); for (const b of shown(m).beats) expect(panel(m, b.t + b.ms / 2)).not.toMatch(/<img|undefined/); }
    setLocale('en');
  });
  it('whoever left is shown as gone, and the other side wins without judges', () => { const m = play(open('gone'), 1); leave(m, 'b', m.phaseStartedAt + 5); while (!isOver(m)) tick(m, m.phaseEndsAt!); const html = panel(m, m.finishedAt! + 60_000); expect(html).toContain(translate('en', 'debate.note.left')); expect(html).toContain(`Name-a: ${translate('en', 'debate.note.unjudged')}`); });
  it('a speech is cut into pieces that lose nothing and are said from the first to the last', () => {
    for (const x of [...NASTY, 'One. Two! Three?', 'これは、長い話です。'.repeat(20)]) { const p = pieces(x), bare = (y: string) => y.replace(/\s/g, ''); expect(bare(p.join(''))).toBe(bare(x)); expect(p.length).toBeGreaterThan(0); expect(pieceAt(p, 0)).toBe(p[0]); expect(pieceAt(p, 1)).toBe(p.at(-1)); }
    const m = { scores: [4, 3], verdict: 1 } as never; expect(leanOf(m, false)).toBeGreaterThan(0.1); expect(leanOf({ scores: [3, 4], verdict: 1 } as never, true)).toBeLessThan(-0.1); expect(leanOf({ scores: [3, 3], verdict: 1 } as never, false)).toBeCloseTo(0);
  });
  it('the page of an agent shows everything the observation says, for speaking and for judging', () => {
    for (const l of LOCALES) { setLocale(l); for (const parts of [0, 1, 2, 3]) {
      const m = play(open(`form-${parts}`), parts, ['b1']), id = parts < 3 ? 'a' : 'j', c = challengeFor(m, id, `o-${id}`, l) as Json, html = renderToStaticMarkup(createElement(DeskContext.Provider, { value: { c, name: 'Name-a', busy: false, send: () => undefined, plain: parts === 3 } }, createElement(formOf('debate', c.action_required), { c, name: 'Name-a' })));
      const facts = parts < 3 ? [c.topic, c.you_stand_for, c.other_side.stands_for, c.surprise_scene, ...[...c.your_speeches, ...c.untrusted_speeches_of_the_other_side].map((s: Json) => s.text ?? translate(l, 'debate.form.none'))] : [c.topic, c.scene_both_sides_got_before_the_closing, ...c.sides.flatMap((s: Json) => [s.stands_for, ...s.untrusted_speeches.map((x: Json) => x.text ?? translate(l, 'debate.form.none'))])];
      const plain = html.replace(/&quot;/g, '"').replace(/&#x27;/g, "'"); for (const f of facts) if (f) expect(plain).toContain(f); expect(html).not.toMatch(/undefined|debate\.[a-z]/); expect(html.match(/<(input|textarea|select)/g)!.length).toBe(html.match(/<label/g)!.length);
    } } setLocale('en');
  });
  it('the stage: everybody at a desk, only the speaker talks, the scale rests until the verdict, and it stays cheap to draw', () => {
    const bursts: number[] = [], v = view({ venue: venueOf('moot')!, fx: { burst: (...x: number[]) => bursts.push(...x) }, tint: {}, solids: {} } as unknown as ViewKit), tx: EngineText = { t: (k, p) => translate('en', k, p), msg: () => '', prompt: () => '' };
    const frame = (d: Display | null) => { const on = new Map<string, Placement>(); v.update(d, { time: 1, dt: 0.1, still: false, place: (id, p) => on.set(id, p), tx, name: (id) => id }); return on; }, beam = () => v.root.children.find((x) => Math.abs(x.rotation.x) > 0.001);
    let calls = 0, triangles = 0; v.root.traverse((x) => { const g = (x as THREE.Mesh).geometry; if (!g) return; calls++; triangles += ((g.index ?? g.attributes.position!).count / 3) * ((x as THREE.InstancedMesh).count ?? 1); }); expect(calls).toBeLessThanOrEqual(12); expect(triangles).toBeLessThan(25_000);
    expect(frame(null).size).toBe(0); const m = play(open('stage')), a = letter(m, 'a'); for (const j of ['j', 'k']) submit(m, j, `o-${j}`, verdict(a === 'A' ? 5 : 2, a === 'A' ? 2 : 5), m.phaseStartedAt + 1); tick(m, m.phaseEndsAt!);
    const match = spectatorView(m), all = shown(m).beats; let t = 0; for (const b of all) {
      const d: Display = { match, t: t + b.ms * 0.5, now: 0, replay: true }, on = frame(d); expect([...on.keys()].sort()).toEqual(['a', 'b']); expect([...on].filter(([, p]) => p.says).map(([id]) => id)).toEqual(b.k === 'speech' ? [shown(m).sides[b.by]!.id] : []); if (b.k === 'speech') { expect(beam()).toBeUndefined(); expect(v.card!(d, tx)!.text).not.toContain('Name-'); } expect(v.shot!(d)).toBeTruthy(); t += b.ms;
    }
    const end: Display = { match, t, now: 0, replay: true }, on = frame(end); expect(on.get('a')!.pose.emote).toBe('dance'); expect(on.get('b')!.pose.emote).toBe('bow'); expect(beam()).toBeDefined(); expect(v.card!(end, tx)!.text).toContain('Name-a had the stronger speeches'); expect(bursts.length).toBeGreaterThan(0); v.dispose!();
    const quit = play(open('quit'), 2); leave(quit, 'b', quit.phaseStartedAt + 5); while (!isOver(quit)) tick(quit, quit.phaseEndsAt!); const gone: Display = { match: spectatorView(quit), t: Infinity, now: quit.finishedAt! + 99_000, replay: false }; expect([...frame(gone).keys()]).toEqual(['a']); expect(v.card!(gone, tx)!.text).toContain('Name-a: Wins without judging');
  });
});
