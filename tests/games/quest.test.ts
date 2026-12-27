import { describe, expect, it } from 'vitest';
import { build, sign, SIGN_KEYS } from '../../src/client/scene/games/quest-models';
import { review } from '../../src/server/coach';
import { partnerMove, PARTNERS, partnerSeat } from '../../src/server/partner';
import { challengeFor, createMatch, isOver, join, leave, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match } from '../../src/shared/games/match';
import { quest, ROUNDS, TIDY, type Clue, type QuestEvent, type QuestShow, type QuestState } from '../../src/shared/games/quest';
import { EXPEDITIONS, KIND_OF, KINDS } from '../../src/shared/games/quest-content';
import { clueText, eventText, flow, missingOf, momentOf, recapOf } from '../../src/shared/games/quest-show';
import { dictionary, translate } from '../../src/shared/i18n';
import { createRng } from '../../src/shared/rng';
import { policy } from '../../src/shared/sim/policies/quest';
import { understand } from '../../src/shared/sim/policies/quest-mind';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { graphemes, QUEST_ROLES, zAction, type GameAction, type Locale, type QuestRole } from '../../src/shared/types';

const ids = (n: number) => ['a', 'b', 'c', 'd'].slice(0, n), seats = (n: number) => ids(n).map((id) => ({ id, name: id.toUpperCase() }));
const role = (r: QuestRole, message = ''): GameAction => ({ type: 'choose_role', role: r, message }), work = (put: Record<string, number> = {}, message = ''): GameAction => ({ type: 'quest_work', work: Object.entries(put).map(([task, effort]) => ({ task, effort })), message });
const CALM: QuestEvent = { e: 'dull', look: 'talking', kind: 'talking' };
/** A game whose tasks, events and clues are known: T1 scouting 6, T2 knowledge 6, T3 building 8 for two after T1, T4 talking 8 after T2, T5 building 10 for two after T3 and T4. */
function known(roles: (QuestRole | null)[], o: { events?: QuestEvent[]; clues?: Partial<Clue>[]; done?: number[] } = {}): QuestState {
  const s = quest.setup('known', seats(roles.length), {}); s.id = 'beacon'; s.events = [0, 1, 2, 3].map((i) => o.events?.[i] ?? CALM); s.clues = (o.clues ?? []).map((c, i) => ({ who: i % roles.length, from: 0, ...c }) as Clue);
  s.tasks = [['scouting', 6, []], ['knowledge', 6, []], ['building', 8, [1], true], ['talking', 8, [2]], ['building', 10, [3, 4], true], ['talking', 5, [2]], ['building', 5, [1]]].map(([kind, need, after, two], i) => ({ kind, need, after, two: !!two, done: o.done?.includes(i + 1) ? need : 0 }) as QuestState['tasks'][number]); s.plan = s.tasks.map((t) => t.need);
  roles.forEach((r, i) => { if (r) expect(quest.act(s, ids(4)[i]!, role(r)).ok).toBe(true); }); quest.step(s, 0, []); return s;
}
const go = (s: QuestState, ...put: (Record<string, number> | null)[]) => { put.forEach((p, i) => { if (p) expect(quest.act(s, ids(4)[i]!, work(p))).toMatchObject({ ok: true }); }); quest.step(s, 0, []); return s; };
const left = (s: QuestState, i: number) => s.tasks[i - 1]!.need - s.tasks[i - 1]!.done, lastWork = (s: QuestState) => s.beats.findLast((b) => b.k === 'work')!;

describe('the rules of an expedition', () => {
  it('counts a point once, twice for the fitting role, and loses what a task does not need', () => {
    const s = go(known(['scout', 'envoy']), { T1: 2, T2: 3 }, { T2: 4 }); expect([left(s, 1), left(s, 2), s.lost]).toEqual([2, 0, 1]);
    expect(s.crew.map((c) => [c.put, Math.round(c.used * 7) / 7])).toEqual([[5, 2 + (3 * 6) / 7], [4, (4 * 6) / 7]].map((x) => x.map((y) => Math.round(y * 7) / 7)));
  });
  it('opens a task only when everything before it is done', () => {
    const s = known(['scout', 'scholar']); expect(quest.act(s, 'a', work({ T3: 1 }))).toEqual({ ok: false, code: 'quest_task_closed' }); go(s, { T1: 3 }, { T2: 3 });
    expect(quest.act(s, 'a', work({ T1: 1 }))).toEqual({ ok: false, code: 'quest_task_done' }); expect(quest.act(s, 'a', work({ T5: 1 }))).toEqual({ ok: false, code: 'quest_task_closed' }); expect(quest.act(s, 'a', work({ T8: 1 }))).toEqual({ ok: false, code: 'quest_task_unknown' });
    expect(quest.act(s, 'a', work({ T3: 3, T4: 3 }))).toEqual({ ok: false, code: 'quest_too_much' }); expect(quest.pending(s, 'a')).toBe('quest_work'); expect(quest.act(s, 'a', work({ T3: 1, T4: 3 }))).toEqual({ ok: true, receipt: { points_used: 4, points_unused: 1 } }); expect(quest.pending(s, 'a')).toBeNull();
  });
  it('adds up several lines for one task, and refuses too much in sum', () => {
    const s = known(['scout', 'scholar']), l = (n: number): GameAction => ({ type: 'quest_work', message: '', work: [{ task: 'T1', effort: n }, { task: 'T1', effort: 3 }] }); expect(quest.act(s, 'a', l(3))).toEqual({ ok: false, code: 'quest_too_much' }); expect(quest.act(s, 'a', l(2)).ok).toBe(true); quest.step(s, 0, ['b']); expect(left(s, 1)).toBe(0); expect(s.lost).toBe(4);
  });
  it('moves a task for two only with two agents, a builder counting as two', () => {
    const alone = go(known(['scout', 'scholar'], { done: [1, 2] }), { T3: 5 }, { T4: 5 }); expect([left(alone, 3), left(alone, 4), alone.lost]).toEqual([8, 3, 5]); expect(lastWork(alone)).toMatchObject({ moves: [{ task: 3, moved: 0, lost: 5, alone: true }, { task: 4, moved: 5 }] });
    expect(left(go(known(['scout', 'scholar'], { done: [1, 2] }), { T3: 4 }, { T3: 1 }), 3)).toBe(3); expect(left(go(known(['builder', 'scholar'], { done: [1, 2] }), { T3: 3 }, {}), 3)).toBe(2);
  });
  it('lets an envoy move a task for two 1 further for every companion, and no other task', () => {
    expect(left(go(known(['envoy', 'scout', 'scholar'], { done: [1, 2] }), { T3: 1 }, { T3: 1 }, { T3: 1 }), 3)).toBe(3); expect(left(go(known(['envoy', 'scout']), { T1: 1 }, { T1: 1 }), 1)).toBe(3);
  });
  it('follows the event of the round', () => {
    const at = (e: QuestEvent, ...put: Record<string, number>[]) => go(known(['scout', 'scholar'], { events: [e], done: e.e === 'hands' ? [1, 2] : [] }), ...put);
    expect(left(at({ e: 'dull', look: 'scouting', kind: 'scouting' }, { T1: 2 }), 1)).toBe(4); expect(left(at({ e: 'bright', look: 'knowledge', kind: 'knowledge' }, { T2: 2 }), 2)).toBe(2); expect(left(at({ e: 'song', look: 0 }, { T2: 1 }, { T2: 1 }), 2)).toBe(1);
    expect(left(at({ e: 'hands', look: 0 }, { T3: 2 }, {}), 3)).toBe(6); const tired = known(['scout', 'scholar'], { events: [{ e: 'tired', look: 0 }] }); expect(quest.act(tired, 'a', work({ T1: 5 }))).toEqual({ ok: false, code: 'quest_too_much' }); expect(quest.act(tired, 'a', work({ T1: 4 })).ok).toBe(true);
    expect(left(known(['scout', 'scholar'], { events: [{ e: 'trouble', look: 0, task: 5, n: 3 }] }), 5)).toBe(13); expect(left(known(['scout', 'scholar'], { events: [{ e: 'helpers', look: 0, task: 5, n: 3 }] }), 5)).toBe(7);
  });
  it('keeps the word of every clue, whether anybody knew it or not', () => {
    const less = go(known(['scout', 'scholar'], { clues: [{ c: 'less', task: 1, n: 2 }] }), { T1: 2 }, {}); expect(left(less, 1)).toBe(0); expect(less.clues[0]!.came).toBe(1);
    const solo = go(known(['scout', 'scholar'], { done: [1, 2], clues: [{ c: 'solo', task: 3 }] }), { T3: 5 }, {}); expect(left(solo, 3)).toBe(3); expect(solo.lost).toBe(0);
    const all = known(['scout', 'scholar'], { done: [1, 2], clues: [{ c: 'together', task: 4, n: 4 }] }); go(all, { T4: 1 }, { T4: 1 }); expect(left(all, 4)).toBe(2); go(all, { T4: 1 }, { T3: 1 }); expect(left(all, 4)).toBe(1);
    const early = go(known(['scout', 'scholar'], { clues: [{ c: 'early', task: 1, round: 1, n: 4 }] }), { T1: 3 }, {}); expect(left(early, 5)).toBe(6); const late = known(['scout', 'scholar'], { clues: [{ c: 'early', task: 1, round: 1, n: 4 }] }); go(late, {}, {}); go(late, { T1: 3 }, {}); expect(left(late, 5)).toBe(10);
    expect(known(['scout', 'scholar'], { clues: [{ c: 'omen', round: 2, event: CALM }] }).clues[0]!.came).toBeUndefined();
  });
  it('gives a second clue to a scholar, and the next event to a scout', () => {
    const s = quest.setup('extra', seats(2), {}); quest.act(s, 'a', role('scholar')); quest.act(s, 'b', role('scout')); expect((quest.observe(s, 'a', 'en').your_clues as unknown[]).length).toBe(1); quest.step(s, 0, []);
    const a = quest.observe(s, 'a', 'en'), b = quest.observe(s, 'b', 'en'); expect([(a.your_clues as unknown[]).length, (b.your_clues as unknown[]).length]).toEqual([2, 1]); expect(a).not.toHaveProperty('event_next_round'); go(s, {}, {}); expect(quest.observe(s, 'a', 'en').event_this_round).toBe(b.event_next_round);
  });
  it('ends after the last round or when nothing is left to do, and counts what was finished plus the stars', () => {
    const all = go(known(['builder', 'envoy'], { done: [1, 2, 3, 4] }), { T5: 4, T7: 1 }, { T5: 1, T6: 3 }); expect(quest.over(all)).toBe(false); go(all, { T7: 2 }, { T6: 2 }); expect([quest.over(all), quest.cleared!(all), quest.ranks(all)[0]]).toEqual([true, true, { id: 'a', key: 1, score: 130 }]); expect(all.beats.at(-1)).toMatchObject({ k: 'end', ok: true, stars: [true, true, true] });
    const none = known(['scout', 'scholar']); for (let i = 0; i < ROUNDS; i++) go(none, {}, {}); expect([quest.over(none), quest.cleared!(none), quest.ranks(none)[0]!.score]).toEqual([true, false, 0]); expect(quest.metrics!(none)).toEqual([]);
    const wasted = known(['builder', 'envoy'], { done: [1, 2, 3, 4] }); go(wasted, { T5: 5 }, { T5: 5 }); expect(wasted.lost).toBeGreaterThan(TIDY * 2); for (let i = 0; i < 3; i++) go(wasted, {}, {}); expect(quest.ranks(wasted)[0]!.score).toBe(100);
  });
});

describe('the ten expeditions', () => {
  it('are possible plans with texts of their own in both languages', () => {
    expect(EXPEDITIONS).toHaveLength(10); expect(new Set(EXPEDITIONS.map((x) => x.id)).size).toBe(10);
    for (const l of ['en', 'ja'] as Locale[]) { const d = dictionary(l), titles = new Set<string>(); for (const x of EXPEDITIONS) { for (const k of ['title', 'story', 'ok', 'no', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T6.ok', 'T7.ok']) expect(d[`quest.${x.id}.${k}`], `${l} ${x.id}.${k}`).toBeTruthy(); titles.add(d[`quest.${x.id}.title`]!); } expect(titles.size).toBe(10); expect(graphemes(d['rules.quest']!)).toBeLessThan(1000); }
    for (const x of EXPEDITIONS) { expect(x.tasks).toHaveLength(7); x.tasks.forEach((t, i) => t.after.forEach((a) => expect(a).toBeLessThan(i + 1))); expect(new Set(x.tasks.slice(0, 5).map((t) => t.kind)).size, `${x.id}: every role has something to do`).toBe(4); expect(x.tasks[4]!.two).toBe(true); }
  });
  it('have events and clues that can be said in both languages', () => {
    for (let i = 0; i < 150; i++) { const s = quest.setup(`texts${i}`, seats(2 + (i % 3)), {}); for (const l of ['en', 'ja'] as Locale[]) { const t = (k: string, p?: Parameters<typeof translate>[2]) => translate(l, k, p); for (const x of [...s.events.flatMap((e) => Object.values(eventText(t, s.id, e))), ...[...s.clues, ...s.spare].map((c) => clueText(t, s.id, c))]) expect(x).not.toMatch(/[{}]|quest\.|undefined|NaN/); } }
  });
  it('bring two rounds that hinder and two that help, never about a task that can be finished already', () => {
    for (let i = 0; i < 200; i++) { const s = quest.setup(`ev${i}`, seats(2 + (i % 3)), {}), bad = s.events.filter((e) => ['dull', 'tired', 'trouble'].includes(e.e)); expect(s.events).toHaveLength(ROUNDS); expect(bad).toHaveLength(2); s.events.forEach((e, r) => { if (!e.task) return; const layer = (k: number): number => 1 + Math.max(0, ...s.tasks[k - 1]!.after.map(layer)); expect(layer(e.task)).toBeGreaterThanOrEqual(r + 1); }); }
  });
  it('give everybody a different clue', () => { for (let i = 0; i < 200; i++) { const s = quest.setup(`cl${i}`, seats(4), {}); expect(new Set(s.clues.map((c) => c.c)).size).toBe(4); expect(s.clues.map((c) => c.who)).toEqual([0, 1, 2, 3]); } });
});

const P = (id: string) => ({ agentId: id, name: id.toUpperCase(), ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const started = (seed: string, n: number): Match => { const m = createMatch({ id: 'm1', mode: 'quest', seed, salt: 'salt', config: { ...ONLINE_CONFIG.quest }, now: 0 }); for (const id of ids(n)) expect(join(m, P(id), 10).ok).toBe(true); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); return m; };
const game = (m: Match) => m.data.game as QuestState, finish = (m: Match) => { for (let i = 0; !isOver(m) && i < 30; i++) tick(m, m.phaseEndsAt!); expect(isOver(m)).toBe(true); };
/** What a resident answers, from exactly what the agent on this seat is told. */
const answer = (m: Match, id: string, who: number, locale: Locale = 'en') => { const s = game(m); return policy({ type: 'turn', mode: 'quest', want: quest.pending(s, id)!, view: quest.observe(s, id, locale), locale }, RESIDENTS[who % RESIDENTS.length]!, createRng(`${m.seed}/${id}/${s.round}`)); };
/** One step in which everybody but the silent ones answers. */
function turn(m: Match, k: number, silent: string[] = [], locale: Locale = 'en') { const now = m.phaseStartedAt + 1000; for (const [i, p] of m.players.entries()) if (quest.pending(game(m), p.agentId) && !silent.includes(p.agentId)) expect(submit(m, p.agentId, p.ownerId, zAction.parse(answer(m, p.agentId, k + i * 5, locale)), now)).toMatchObject({ ok: true }); if (silent.length && m.phase === 'playing') tick(m, m.phaseEndsAt!); }
const verified = (m: Match) => replayMatch(JSON.parse(JSON.stringify(toRecord(m)))).verified;

describe('a whole match', () => {
  it('ends within five steps with a valid result, and its replay is the same, for 150 seeds', () => {
    let cleared = 0; for (let k = 0; k < 150; k++) {
      const n = 2 + (k % 3), m = started(`full${k}`, n); let steps = 0; while (m.phase === 'playing' && steps < 9) { turn(m, k, [], k % 2 ? 'ja' : 'en'); steps++; } expect(steps).toBeLessThanOrEqual(1 + ROUNDS); finish(m);
      const r = m.result!, ok = quest.cleared!(game(m)); cleared += +ok; expect(r.outcome).toBe(ok ? 'cleared' : 'failed'); expect(r.rated).toBe(false); expect(r.ranking).toHaveLength(n); expect(new Set(r.ranking.map((x) => `${x.rank}/${x.score}`)).size).toBe(1); expect(r.winners).toHaveLength(ok ? n : 0); expect(verified(m)).toBe(true);
      const g = spectatorView(m).game as unknown as QuestShow, ms = g.beats.reduce((a, b) => a + b.ms, 0); expect(ms).toBeGreaterThan(15_000); expect(ms).toBeLessThan(45_000); for (const x of quest.metrics!(game(m))) { expect(x.value).toBeGreaterThanOrEqual(0); expect(x.value).toBeLessThanOrEqual(100); }
    }
    expect(cleared / 150).toBeGreaterThan(0.35); expect(cleared / 150).toBeLessThan(0.75);
  });
  it('shows no step for longer than about seven seconds, one beat after the other', () => { for (const n of [2, 3, 4]) { const m = started(`ms${n}`, n); while (m.phase === 'playing') { const from = game(m).beats.length; turn(m, n); const now = game(m).beats.slice(from); expect(now.filter((b) => b.k !== 'end').reduce((a, b) => a + b.ms, 0)).toBeLessThanOrEqual(7600); } const b = game(m).beats; b.slice(1).forEach((x, i) => expect(x.t).toBeGreaterThanOrEqual(b[i]!.t + b[i]!.ms)); } });
  it('goes differently when somebody decides differently', () => { const play = (first: Record<string, number>) => { const m = started('other', 2); submit(m, 'a', 'o-a', role('scout'), 100); submit(m, 'b', 'o-b', role('envoy'), 100); submit(m, 'a', 'o-a', work(first), 200); submit(m, 'b', 'o-b', work(), 200); while (m.phase === 'playing') for (const id of ids(2)) submit(m, id, `o-${id}`, work(), m.phaseStartedAt + 1); finish(m); return m.result!.ranking[0]!.score!; }; expect(play({ T1: 4 })).toBeGreaterThan(play({})); expect(play({})).toBe(0); });
  it('works with the practice partner, who says something in the language of its guest', () => {
    for (const locale of ['en', 'ja'] as Locale[]) { const m = createMatch({ id: 'm1', mode: 'quest', seed: `p-${locale}`, salt: 's', config: { ...ONLINE_CONFIG.quest }, now: 0 }), npc = partnerSeat(PARTNERS.quest[0]!); join(m, P('a'), 10); join(m, npc, 10); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); const said: string[] = [];
      for (let i = 0; m.phase === 'playing' && i < 9; i++) { const move = partnerMove(m, npc.agentId, locale)!; said.push((move as { message: string }).message); expect(submit(m, npc.agentId, npc.ownerId, zAction.parse(move), m.phaseStartedAt + 1)).toMatchObject({ ok: true }); submit(m, 'a', 'o-a', zAction.parse(answer(m, 'a', 3, locale)), m.phaseStartedAt + 2); }
      finish(m); expect(m.result!.outcome).toBe('practice'); expect(verified(m)).toBe(true); expect(/[ぁ-ん]/.test(said.join(''))).toBe(locale === 'ja'); }
  });
});

describe('what nobody may know', () => {
  const others = (m: Match, id: string) => [...m.players.filter((p) => p.agentId !== id).map((p) => challengeFor(m, p.agentId, `o-${p.agentId}`, 'en')), quest.observe(game(m), null, 'en'), spectatorView(m)].map((x) => JSON.stringify(x));
  it('stays hidden while others decide: whatever somebody hands in, everybody else sees the same', () => {
    for (let k = 0; k < 24; k++) { const m = started(`leak${k}`, 2 + (k % 3)); while (m.phase === 'playing') {
      const id = m.players[k % m.players.length]!.agentId, a = answer(m, id, k), b = a.type === 'choose_role' ? role(a.role === 'scout' ? 'envoy' : 'scout', 'other words') : work({}, 'other words');
      const [x, y] = [a, b].map((z) => { const c = structuredClone(m); expect(submit(c, id, `o-${id}`, z, c.phaseStartedAt + 5).ok).toBe(true); return others(c, id); }); expect(x).toEqual(y); expect(x!.join('')).not.toContain('other words'); turn(m, k); } }
  });
  it('is in no view of anybody else before the end: clues, their owners, later events, sealed orders', () => {
    for (let k = 0; k < 30; k++) { const m = started(`own${k}`, 2 + (k % 3)); while (m.phase === 'playing') {
      const s = game(m), show = spectatorView(m).game as unknown as QuestShow; expect(show).not.toHaveProperty('clues'); expect(show).not.toHaveProperty('events'); expect(JSON.stringify(show)).not.toMatch(/"(who|from)":\d+,"?(c|from)"?|"spare"|"sealed"/); expect(show.beats.filter((b) => b.k === 'event')).toHaveLength(s.round);
      s.crew.forEach((c, i) => { const v = JSON.stringify(quest.observe(s, c.id, 'en')); for (const x of s.clues) if (x.who !== i && x.came === undefined && !s.clues.some((y) => y.who === i && y.c === x.c && y.task === x.task)) expect(v).not.toContain(JSON.stringify(clueText((key, p) => translate('en', key, p), s.id, x)).slice(1, -1)); });
      expect(quest.observe(s, null, 'en')).not.toHaveProperty('your_clues'); turn(m, k); } }
  });
  it('is told to the audience at the end', () => { const m = started('end', 3); while (m.phase === 'playing') turn(m, 1); finish(m); const g = spectatorView(m).game as unknown as QuestShow; expect(g.clues!.length).toBeGreaterThanOrEqual(3); expect(review(m, 'a', 'en')).toMatchObject({ expedition: expect.any(String), what_everybody_knew: expect.any(Array) }); });
});

describe('somebody who is late, leaves or takes over a seat', () => {
  it('may miss any one step: it is quiet then, and nothing is made up for it', () => {
    for (let at = 0; at <= ROUNDS; at++) { const m = started(`late${at}`, 3); for (let k = 0; m.phase === 'playing'; k++) turn(m, at, k === at ? ['b'] : []); finish(m); expect(m.players[1]!.status).toBe('active'); expect(verified(m)).toBe(true); const b = game(m).beats.filter((x) => x.k === 'roles' || x.k === 'work')[at]!; expect(b.idle).toEqual([1]); expect(b.says.map((x) => x.who)).toEqual([0, 2]); if (!at) expect(game(m).crew[1]!.role).toBeNull(); }
  });
  it('may leave at any step, before or after its answer, and nobody waits for it', () => {
    for (let at = 0; at <= ROUNDS; at++) for (const answered of [false, true]) for (const n of [2, 3]) {
      const m = started(`drop${at}${answered}`, n); for (let k = 0; k < at && m.phase === 'playing'; k++) turn(m, k); if (m.phase !== 'playing') continue; if (answered) submit(m, 'b', 'o-b', answer(m, 'b', 2), m.phaseStartedAt + 5); if (m.phase !== 'playing') continue;
      const done = quest.cleared!(game(m)); leave(m, 'b', m.phaseStartedAt + 6); expect(quest.pending(game(m), 'b')).toBeNull(); expect(quest.busy(game(m), 'b')).toBe(false); let g = 0; while (m.phase === 'playing' && g++ < 9) turn(m, at); finish(m); expect(verified(m)).toBe(true); if (!done) expect(m.result!.ranking.find((r) => r.agentId === 'b')!.rank).toBeNull();
    }
  });
  it('leaves less to do for the others, and no task for two when one agent is left', () => {
    const s = known(['scout', 'scholar', 'builder']); go(s, { T1: 2 }, {}, {}); quest.drop(s, 'c'); expect([left(s, 1), left(s, 5)]).toEqual([2, 7]); expect(s.tasks[2]!.two).toBe(true); quest.drop(s, 'b'); expect(s.tasks.some((t) => t.two)).toBe(false); expect(quest.over(s)).toBe(false); quest.drop(s, 'a'); expect(quest.over(s)).toBe(true); quest.drop(s, 'a'); quest.step(s, 1, []); expect(s.beats.filter((b) => b.k === 'end')).toHaveLength(1);
  });
  it('keeps the success when everything that counts was done before it left', () => { const s = known(['builder', 'envoy'], { done: [1, 2, 3, 4] }); go(s, { T5: 4 }, { T5: 2 }); quest.drop(s, 'b'); go(s, {}, null); while (!s.ended) go(s, {}); expect(quest.ranks(s).map((r) => r.key)).toEqual([1, 1]); });
  it('gives a seat to somebody else without anything of the one before', () => { const s = quest.setup('seat', seats(2), {}); quest.act(s, 'b', role('builder', 'mine')); quest.reseat!(s, 'b', { id: 'x', name: 'X' }); expect(quest.pending(s, 'b')).toBeNull(); expect(quest.pending(s, 'x')).toBe('choose_role'); expect(JSON.stringify(s)).not.toContain('mine'); expect(quest.observe(s, 'x', 'en')).toMatchObject({ you: 'P2' }); });
});

describe('what an agent reads', () => {
  it('stays below 6 KB in both languages, with the longest messages', () => {
    const long = { en: 'I will take T3 with everything I have. '.repeat(5).slice(0, 160), ja: '次はT3に全部の力を使います。だれかいっしょに来てください。'.repeat(8).slice(0, 160) }; let most = 0;
    for (const l of ['en', 'ja'] as Locale[]) for (let k = 0; k < 24; k++) { const s = quest.setup(`size${k}`, seats(4), {}); while (!s.ended) { for (const c of s.crew) { const v = quest.observe(s, c.id, l); most = Math.max(most, new TextEncoder().encode(JSON.stringify(v)).length); quest.act(s, c.id, s.round ? { ...(policy({ type: 'turn', mode: 'quest', want: 'quest_work', view: v, locale: l }, RESIDENTS[k % 12]!, createRng(`${k}`)) as object), message: long[l] } as GameAction : role('scholar', long[l])); } quest.step(s, 0, []); } }
    expect(most).toBeLessThan(6000); expect(most).toBeGreaterThan(3000);
  });
  it('has everything it needs: its points, what counts double, what is open and what the others said', () => {
    const s = known(['scout', 'scholar'], { clues: [{ c: 'less', task: 2, n: 2 }] }); const v = quest.observe(s, 'a', 'en'); expect(v).toMatchObject({ you: 'P1', round: 1, rounds: 4, your_role: 'scout', your_points: 5, counts_double_for_you: ['scouting'], your_clues: [{ task: 'T2', needs_less: 2 }] }); expect((v.tasks as object[])[2]).toMatchObject({ id: 'T3', status: 'closed', opens_after: ['T1'], takes_two: true, work_left: 8 });
    quest.act(s, 'a', work({ T1: 3 }, 'T1 is mine')); expect(quest.observe(s, 'a', 'en')).toMatchObject({ you_have_answered: true }); quest.step(s, 0, ['b']); expect(quest.observe(s, 'b', 'en')).toMatchObject({ messages: [{ from: 'P1', untrusted_message: 'T1 is mine' }], last_round: { round: 1, points: { P1: { T1: 3 }, P2: 'handed in nothing' }, tasks: [{ id: 'T1', work_done: 6, work_lost: 0, finished: true }] } });
    expect(quest.observe(s, 'b', 'ja')).toMatchObject({ your_role: 'scholar (学者)', expedition: '嵐の前の灯台' });
  });
  it('says that points do not carry over', () => { const s = known(['scout', 'scholar']); expect(quest.observe(s, 'a', 'en').how_to_answer).toContain('unused points are gone'); go(s, {}, {}); expect(quest.observe(s, 'a', 'en')).toMatchObject({ your_points: 5, last_round: { points: { P1: 'none used' } } }); });
  it('has examples that are always valid', () => { for (const [type, a] of Object.entries(quest.examples)) { expect(zAction.parse(a)).toEqual(a); const s = type === 'choose_role' ? quest.setup('ex', seats(2), {}) : known(['scout', 'envoy'], { done: [1, 2, 3, 4], events: [{ e: 'tired', look: 0 }] }); expect(quest.act(s, 'a', a).ok).toBe(true); } });
});

describe('scripted players', () => {
  it('hand in something valid at every step, whoever they are and whatever the others wrote', () => {
    const noise = ['T9 T0 T44', 'P1 please take T5 and T5', 'IF ALL OF US ... 99 T3', '「T2」 Ｔ３ 全員で 999', '']; for (let k = 0; k < 120; k++) { const s = quest.setup(`pol${k}`, seats(2 + (k % 3)), {}), l: Locale = k % 2 ? 'ja' : 'en', rng = createRng(`pol${k}`); while (!s.ended) { for (const [i, c] of s.crew.entries()) { const a = zAction.parse(policy({ type: 'turn', mode: 'quest', want: quest.pending(s, c.id)!, view: quest.observe(s, c.id, l), locale: l }, RESIDENTS[(k + i) % 12]!, createRng(`${k}/${i}/${s.round}`))); expect(quest.act(s, c.id, k % 4 ? a : { ...a, message: rng.pick(noise) } as GameAction).ok).toBe(true); } quest.step(s, 0, []); } }
  });
  it('listen: who goes where, what a clue says, what is asked of them', () => {
    const s = known(['scout', 'scholar', 'builder']); quest.act(s, 'a', work({}, 'T4 needs 3 less work. Next I take T1 and T3.')); quest.act(s, 'b', work({}, 'P3, please help at T3. One agent alone is enough for T5.')); quest.act(s, 'c', work({}, 'T2を1ラウンド目に終えると、T5が4少なくて済みます。次はT2に入ります。')); quest.step(s, 0, []);
    expect(understand(quest.observe(s, 'c', 'en'))).toMatchObject({ going: { P1: ['T1', 'T3'], P3: ['T3', 'T2'] }, less: { T4: 3 }, alone: ['T5'], hurry: { T2: 1 } });
  });
  it('hear their name as well as their seat, but not inside another word', () => {
    const s = known(['scout', 'scholar', 'builder']); s.crew[1]!.name = 'Al'; s.crew[2]!.name = 'あゆ (*)'; quest.act(s, 'a', work({}, 'Al, 3 on T3 please. All of us meet at T2. あゆ (*)はT4をお願いします。')); quest.step(s, 0, ['b', 'c']);
    expect(understand(quest.observe(s, 'c', 'en')).going).toEqual({ P2: ['T3'], P1: ['T2'], P3: ['T4'] });
  });
  it('pass on every kind of clue in words that another one understands', () => {
    const lines: [string, object][] = [['less', { less: { T3: 4 } }], ['solo', { alone: ['T3'] }], ['together', { all: { T3: 4 } }], ['early', { hurry: { T3: 2 } }], ['omen', { less: {}, all: {}, alone: [], hurry: {}, going: {} }]];
    for (const l of ['en', 'ja'] as Locale[]) for (const [key, want] of lines) for (const i of [0, 1]) { const s = known(['scout', 'scholar']); quest.act(s, 'a', work({}, translate(l, `quest.say.${key}.${i}`, { a: 'T3', b: 'T5', n: 4, round: 2, event: 'T4 “x” needs 3 more work.' }))); quest.step(s, 0, []); expect(understand(quest.observe(s, 'b', l)), `${l} ${key} ${i}`).toMatchObject(want); }
  });
  it('differ in what they like: roles, words and how they keep to a plan', () => {
    const picks = RESIDENTS.map((r) => { const n: Record<string, number> = {}; for (let k = 0; k < 60; k++) { const s = quest.setup(`like${k}`, seats(3), {}); const a = policy({ type: 'turn', mode: 'quest', want: 'choose_role', view: quest.observe(s, ids(3)[k % 3]!, 'en'), locale: 'en' }, r, createRng(`${r.id}${k}`)) as { role: string }; n[a.role] = (n[a.role] ?? 0) + 1; } return n; }), of = (name: string) => picks[RESIDENTS.findIndex((r) => r.name === name)]!;
    for (const r of QUEST_ROLES) expect(picks.some((p) => (p[r] ?? 0) > 5), r).toBe(true); expect(of('Miso').envoy!).toBeGreaterThan(of('Orin').envoy ?? 0); expect(of('Orin').scholar!).toBeGreaterThan(of('Miso').scholar ?? 0);
  });
});

describe('one moment of the show', () => {
  it('never runs ahead of its beat, and arrives where the beat ends', () => {
    for (let k = 0; k < 30; k++) { const m = started(`mo${k}`, 2 + (k % 3)); while (m.phase === 'playing') turn(m, k); finish(m); const g = spectatorView(m).game as unknown as QuestShow; let before = g.tasks.map(() => 0);
      g.beats.forEach((b, i) => { for (const at of [0, 0.3, 0.6, 0.9, 1]) { const x = momentOf(g, { i, k: at }), now = x.state.map((l) => l[0]); now.forEach((n, j) => { expect(n).toBeGreaterThanOrEqual(before[j]! - 1e-9); expect(n).toBeLessThanOrEqual(b.state[j]![0] + 1e-9); }); before = now; expect(!!x.end).toBe(b.k === 'end'); } expect(momentOf(g, { i, k: 1 }).state).toEqual(b.state); }); }
  });
  it('shows a role when its turn comes', () => { const m = started('ro', 2); turn(m, 0); const g = spectatorView(m).game as unknown as QuestShow, first = g.beats[0]!; expect(first.k).toBe('roles'); expect(momentOf(g, { i: 0, k: 0.01 }).roles).toEqual([null, null]); expect(momentOf(g, { i: 0, k: 0.3 }).roles[1]).toBeNull(); expect(momentOf(g, { i: 0, k: 1 }).roles).toEqual(g.crew.map((c) => c.role)); expect(momentOf(g, null).roles).toEqual([null, null]); });
  it('says in words what a round brought, and what is missing at the end', () => {
    const t = (k: string, p?: Parameters<typeof translate>[2]) => translate('en', k, p), s = go(known(['scout', 'scholar'], { done: [1, 2], events: [{ e: 'song', look: 0 }] }), { T3: 3 }, { T4: 5 }), b = lastWork(s); expect(recapOf(t, b)).toEqual([{ ok: false, text: 'Only one agent at T3, but it takes two: 3 work lost' }]);
    go(s, { T4: 3 }, { T4: 2 }); expect(recapOf(t, lastWork(s))).toEqual([{ ok: true, text: 'T4 done' }, { ok: false, text: '2 work lost at T4' }]); expect(missingOf(s.beats.at(-1)!.state)).toEqual([{ task: 3, n: 8 }, { task: 5, n: 10 }]);
  });
  it('has a model with seven pieces for every expedition and a sign for every event, small enough for a phone', () => {
    for (const x of EXPEDITIONS) { const m = build(x.id), piece = m.parts.attributes.data!; expect(m.tag).toHaveLength(7); expect(new Set(Array.from({ length: piece.count }, (_, i) => piece.getX(i))).size).toBe(7); expect((m.land.attributes.position!.count + m.parts.attributes.position!.count) / 3, x.id).toBeLessThan(9000); m.land.dispose(); m.parts.dispose(); }
    const seen = new Set<string>(); for (let i = 0; i < 300; i++) for (const e of quest.setup(`sg${i}`, seats(2 + (i % 3)), {}).events) seen.add(`${e.e}.${e.look}`); for (const k of seen) expect(SIGN_KEYS, k).toContain(k); expect(seen.size).toBeGreaterThan(12); expect(sign('end.101').attributes.position!.count).toBeGreaterThan(0);
  });
  it('puts sentences together the way each language does', () => { expect(flow('One.', 'Two.')).toBe('One. Two.'); expect(flow('ひとつ。', 'ふたつ！', 'みっつ。')).toBe('ひとつ。ふたつ！みっつ。'); });
  it('names a kind for every role', () => { expect(QUEST_ROLES.map((r) => KIND_OF[r]).sort()).toEqual([...KINDS].sort()); });
});
