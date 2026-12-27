import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/rng';
import { commitSeed } from '../src/shared/hash';
import { COURSES, simulateRace, traceAt } from '../src/shared/games/race';
import { readFileSync } from 'node:fs';
import { bestCost, distances, gemLabels, generateBoard, generateGround, layTraps, mapOf, newRoute, planRoute, planTraps, routes, runRoute, ROUTE_BUDGET } from '../src/shared/games/maze';
import { AI_JUDGE, challengeFor, createMatch, humanVote, isOver, join, judgeUnavailable, leave, needs, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match, type MatchRecord } from '../src/shared/games/match';
import { applyResult, emptyStats } from '../src/shared/progression';
import { PROMPTS } from '../src/shared/games/ogiri-content';
import { CLASSICS, MODES, zAction, zHorse, type GameAction, type Mode } from '../src/shared/types';
import { partnerMove, PARTNERS, partnerSeat } from '../src/server/partner';
import { allVenues, BUILT_IN, standing, terrainOf, venueForMode } from '../src/shared/world/islands';
import { trackPoint } from '../src/shared/world/terrain';

const P = (id: string, ownerId = `o-${id}`) => ({ agentId: id, name: id, ownerId, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const horse = (stats = { speed: 30, stamina: 30, agility: 20, stability: 20 }): GameAction => ({ type: 'submit_horse', horse: { name: 'Comet', appearance: { body: '#aa5533', mane: '#ffffff', pattern: 'solid', gear: 'none' }, stats, strategy: { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, description: '' } });
const open = (mode: Mode, ids: string[], cfg = {}, seed = 'seed-1'): Match => {
  const m = createMatch({ id: 'm1', mode, seed, salt: 'salt', config: { ...ONLINE_CONFIG[mode], ...cfg }, now: 0 });
  for (const id of ids) expect(join(m, P(id), 10).ok).toBe(true);
  if (m.phase === 'lobby') tick(m, m.phaseEndsAt!);
  return m;
};
const ballot = (id: string, s: number) => ({ entry_id: id, originality: s, humor: s, relevance: s, concision: s, reason: 'ok' });

describe('creation race', () => {
  it('is deterministic and independent of the sampling rate used to render it', () => {
    const hs = [0, 1, 2].map((i) => (horse({ speed: 30 + i, stamina: 30, agility: 20, stability: 20 - i }) as Extract<GameAction, { type: 'submit_horse' }>).horse);
    const a = simulateRace('x', COURSES[0]!, hs), b = simulateRace('x', COURSES[0]!, hs);
    expect(a).toEqual(b);
    for (const fps of [24, 60, 144]) { let last = 0; for (let t = 0; t <= a.durationMs + 500; t += 1000 / fps) last = traceAt(a.traces[0]!, a.traceStepMs, t); expect(last).toBe(COURSES[0]!.length); }
    expect(simulateRace('y', COURSES[0]!, hs).finishMs).not.toEqual(a.finishMs);
  });
  it('has no universally dominant allocation and punishes one-stat builds', () => {
    const r = createRng('balance'); const strat = { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' } as const;
    const builds = Array.from({ length: 90 }, () => { const c = [r.next(), r.next(), r.next()].sort((a, b) => a - b).map((x) => Math.round(x * 100)); return { speed: c[0]!, stamina: c[1]! - c[0]!, agility: c[2]! - c[1]!, stability: 100 - c[2]! }; });
    builds.push({ speed: 100, stamina: 0, agility: 0, stability: 0 });
    const best = COURSES.map((c) => {
      const t = builds.map((stats) => { let s = 0; for (let k = 0; k < 4; k++) s += simulateRace(`k${k}`, c, [{ name: 'a', appearance: { body: '#000000', mane: '#000000', pattern: 'solid', gear: 'none' }, stats, strategy: strat, description: '' }]).finishMs[0] ?? 999999; return s; });
      const order = t.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      expect(order.indexOf(builds.length - 1)).toBeGreaterThan(builds.length * 0.6);
      return order[0];
    });
    expect(new Set(best).size).toBeGreaterThan(1);
  }, 30_000);
  it('rejects invalid budgets, duplicates, strangers and wrong actions; accepts exactly 100', () => {
    const m = open('creation_race', ['a', 'b']);
    expect(submit(m, 'a', 'o-a', horse({ speed: 50, stamina: 50, agility: 1, stability: 0 }), 30_000)).toEqual({ ok: false, code: 'budget_exceeded' });
    expect(zHorse.safeParse({ ...(horse() as { horse: object }).horse, stats: { speed: -1, stamina: 1, agility: 1, stability: 1 } }).success).toBe(false);
    expect(zHorse.safeParse({ ...(horse() as { horse: object }).horse, stats: { speed: 1.5, stamina: 1, agility: 1, stability: 1 } }).success).toBe(false);
    expect(submit(m, 'zz', 'o-z', horse(), 30_000)).toEqual({ ok: false, code: 'not_participant' });
    expect(submit(m, 'a', 'o-a', { type: 'submit_answer', answer: 'x' }, 30_000)).toEqual({ ok: false, code: 'wrong_action' });
    expect(submit(m, 'a', 'o-a', horse(), 30_000).ok).toBe(true);
    expect(submit(m, 'a', 'o-a', horse(), 30_001)).toEqual({ ok: false, code: 'already_submitted' });
    expect(JSON.stringify(spectatorView(m))).not.toContain('Comet'); // sealed until locked
    expect(spectatorView(m).seed).toBeUndefined();
    expect(submit(m, 'b', 'o-b', horse(), 9e9)).toEqual({ ok: false, code: 'deadline_passed' });
    expect(submit(m, 'b', 'o-b', horse(), 40_000).ok).toBe(true);
    expect(m.phase).toBe('showcase');
    const v = spectatorView(m); expect(commitSeed(v.seed!, v.salt!)).toBe(v.commit);
    tick(m, m.phaseEndsAt!); expect(m.phase).toBe('finished'); expect(m.result!.ranking).toHaveLength(2);
    const r = replayMatch(JSON.parse(JSON.stringify(toRecord(m)))); expect(r.verified).toBe(true); expect(r.match.result).toEqual(m.result);
  });
  it('handles missing submissions: walkover and void', () => {
    const m = open('creation_race', ['a', 'b']); submit(m, 'a', 'o-a', horse(), 30_000); tick(m, m.phaseEndsAt!); tick(m, m.phaseEndsAt!);
    expect(m.result).toMatchObject({ outcome: 'walkover', winners: ['a'], rated: false }); expect(m.result!.ranking.find((x) => x.agentId === 'b')!.dnf).toBe(true);
    const n = open('creation_race', ['a', 'b']); tick(n, n.phaseEndsAt!); expect(n.phase).toBe('void');
  });
  it('one seat per trainer; lobby leaves reopen the seat', () => {
    const m = createMatch({ id: 'x', mode: 'creation_race', seed: 's', salt: 't', config: ONLINE_CONFIG.creation_race, now: 0 });
    join(m, P('a', 'same'), 0); expect(join(m, P('b', 'same'), 0)).toEqual({ ok: false, code: 'same_owner_player' });
    expect(join(m, P('a'), 0)).toEqual({ ok: false, code: 'already_joined' });
    leave(m, 'a', 5); expect(m.players).toHaveLength(0);
  });
});

describe('ogiri', () => {
  const play = () => { const m = open('ogiri', ['a', 'b', 'c']); ['a', 'b', 'c'].forEach((id, i) => submit(m, id, `o-${id}`, { type: 'submit_answer', answer: `joke ${i}` }, 30_000 + i)); return m; };
  it('ships at least 16 prompts with 4+ answers in both languages', () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(16);
    for (const p of PROMPTS) { expect(p.answers.length).toBeGreaterThanOrEqual(4); for (const a of p.answers) { expect(zAction.safeParse({ type: 'submit_answer', answer: a.text.ja }).success).toBe(true); expect(zAction.safeParse({ type: 'submit_answer', answer: a.text.en }).success).toBe(true); } }
  });
  it('keeps answers sealed, then anonymous and shuffled per judge', () => {
    const m = open('ogiri', ['a', 'b']); submit(m, 'a', 'o-a', { type: 'submit_answer', answer: 'SECRET' }, 30_000);
    expect(JSON.stringify([spectatorView(m), challengeFor(m, 'b', 'o-b', 'en'), challengeFor(m, 'j', 'o-j', 'en')])).not.toContain('SECRET');
    const n = play(); expect(n.phase).toBe('voting');
    expect(JSON.stringify(spectatorView(n).ogiri)).not.toContain('agentId');
    const orders = new Set(Array.from({ length: 20 }, (_, i) => (challengeFor(n, `j${i}`, `oj${i}`, 'en') as { entries: { entry_id: string }[] }).entries.map((e) => e.entry_id).join()));
    expect(orders.size).toBeGreaterThan(2);
  });
  it('prevents self-votes, same-owner judges, duplicates and partial or forged ballots', () => {
    const m = play(), ids = m.data.entries.map((e) => e.id), all = ids.map((id) => ballot(id, 3)), v = (b = all): GameAction => ({ type: 'submit_votes', ballots: b }), t = 40_000;
    expect(submit(m, 'a', 'o-a', v(), t)).toEqual({ ok: false, code: 'self_vote' });
    expect(submit(m, 'a2', 'o-a', v(), t)).toEqual({ ok: false, code: 'same_owner_judge' });
    expect(submit(m, 'j', 'o-j', v(all.slice(1)), t)).toEqual({ ok: false, code: 'incomplete_ballot' });
    expect(submit(m, 'j', 'o-j', v([all[0]!, all[0]!, all[1]!]), t)).toEqual({ ok: false, code: 'incomplete_ballot' });
    expect(submit(m, 'j', 'o-j', v([ballot('E9', 5), ...all.slice(1)]), t)).toEqual({ ok: false, code: 'invalid_entry' });
    expect(submit(m, 'j', 'o-j', v(), t).ok).toBe(true);
    expect(submit(m, 'j', 'o-j', v(), t)).toEqual({ ok: false, code: 'duplicate_judge' });
    expect(submit(m, 'j-alt', 'o-j', v(), t)).toEqual({ ok: false, code: 'duplicate_judge' });
  });
  it('stays pending without enough judges, then resolves; ties share a rank; human votes stay separate', () => {
    const m = play(), ids = m.data.entries.map((e) => e.id), t = 40_000;
    submit(m, 'j1', 'o1', { type: 'submit_votes', ballots: [ballot(ids[0]!, 5), ballot(ids[1]!, 5), ballot(ids[2]!, 1)] }, t);
    expect(humanVote(m, 'h1', ids[2]!, t).ok).toBe(true); expect(humanVote(m, 'h1', ids[2]!, t).ok).toBe(false);
    tick(m, m.phaseEndsAt!); expect(m.phase).toBe('pending_judges'); expect(m.result).toBeNull();
    submit(m, 'j2', 'o2', { type: 'submit_votes', ballots: [ballot(ids[0]!, 4), ballot(ids[1]!, 4), ballot(ids[2]!, 2)] }, m.phaseStartedAt + 5);
    expect(m.phase).toBe('finished'); expect(m.result!.ranking.map((r) => r.rank)).toEqual([1, 1, 3]); expect(m.result!.winners).toHaveLength(2);
    expect(spectatorView(m).ogiri!.entries.find((e) => e.id === ids[2])!.human).toBe(1);
    expect(replayMatch(toRecord(m)).verified).toBe(true);
    const n = play(); tick(n, n.phaseEndsAt!); tick(n, n.phaseEndsAt!); expect(n.result!.outcome).toBe('insufficient_judges');
  });
});

describe('mazes', () => {
  it('150 boards: every cell reachable, several real choices, solvable within budget, all named points on the map', () => {
    for (let i = 0; i < 150; i++) {
      const m = generateBoard(`s${i}`), map = mapOf(m); expect(generateBoard(`s${i}`)).toEqual(m); expect(distances(m, { x: 0, y: 0 }).every((d) => d >= 0)).toBe(true);
      const all = routes(m); expect(gemLabels(m)).toHaveLength(3); expect(all.length).toBeGreaterThan(1); expect(all.at(-1)!.cost).toBeGreaterThan(all[0]!.cost); expect(all[0]!.cost).toBeLessThanOrEqual(ROUTE_BUDGET);
      expect(Object.keys(map).length).toBeGreaterThanOrEqual(18); for (const [k, hops] of Object.entries(map)) for (const h of hops) expect(map[h.to]!.some((x) => x.to === k && x.cost === h.cost)).toBe(true);
      const r = newRoute(); expect(runRoute(m, r, all[0]!.route, 0, 100).stopped).toBeNull(); expect(r).toMatchObject({ done: true, steps: bestCost(m) });
    }
  }, 30_000);
  it('trap mazes are always solvable, and every kind of invalid trap is refused', () => {
    for (let i = 0; i < 120; i++) { const g = generateGround(`g${i}`), t = layTraps(g, planTraps(g, `p${i}`, 40)); expect(t.ok).toBe(true); if (t.ok) { const r = newRoute(); runRoute(t.maze, r, planRoute(t.maze, 'dfs', 0.5), 0, 100); expect(r.done).toBe(true); } }
    const g = generateGround('x'), map = mapOf(g, true), pts = Object.keys(map).filter((k) => k !== 'S' && k !== 'G'), far = pts.find((p) => !map[pts[0]!]!.some((h) => h.to === p) && p !== pts[0])!, gems = pts.slice(0, 3), end = pts.find((p) => map[p]!.length === 1)!;
    expect(layTraps(g, { gems: [pts[0]!, pts[0]!, pts[1]!], mud: [], block: [] })).toEqual({ ok: false, code: 'duplicate_point' });
    expect(layTraps(g, { gems: ['Q9', pts[0]!, pts[1]!], mud: [], block: [] })).toEqual({ ok: false, code: 'unknown_point' });
    expect(layTraps(g, { gems, mud: [`${pts[0]}-${far}`], block: [] })).toEqual({ ok: false, code: 'unknown_corridor' });
    expect(layTraps(g, { gems: [end, ...pts.filter((p) => p !== end).slice(0, 2)], mud: [], block: [`${end}-${map[end]![0]!.to}`] }).ok).toBe(false);
  }, 30_000);
  it('sprint: the map is open to everyone, a bad step stops the route without losing it, DNF and draw work, replay verifies', () => {
    const m = open('maze_sprint', ['a', 'b']), c = challengeFor(m, 'a', 'o-a', 'en') as unknown as { action_required: string; map: Record<string, Record<string, number>>; gems: string[] }, board = m.data.mazes.shared!, best = routes(board)[0]!;
    expect(c.action_required).toBe('run_route'); expect(Object.keys(c.map)).toContain('G'); expect(c.gems).toHaveLength(3); expect(JSON.stringify(c)).not.toContain('seed-1');
    expect(spectatorView(m).boards).toHaveLength(1); expect(spectatorView(m).seed).toBeUndefined(); // visible from the first second
    const far = Object.keys(c.map).find((k) => k !== 'S' && !c.map.S![k])!, first = best.route[0]!;
    expect(submit(m, 'a', 'o-a', { type: 'run_route', route: [first, 'S', far] }, 30_000)).toMatchObject({ ok: true, receipt: { stopped_because_not_connected: `S-${far}`, at: 'S', reached_goal: false } });
    expect(submit(m, 'a', 'o-a', { type: 'run_route', route: best.route }, 30_001)).toMatchObject({ ok: true, receipt: { reached_goal: true, cost: best.cost + 2 * c.map.S![first]! } });
    expect(submit(m, 'a', 'o-a', { type: 'run_route', route: [first] }, 30_002)).toEqual({ ok: false, code: 'run_finished' });
    expect(m.phaseEndsAt! - 30_001).toBeLessThanOrEqual(ONLINE_CONFIG.maze_sprint.hurryMs!); // the other player is not waited for forever
    // A route is an answer: spectators see that it was handed in, but not the way, the cost or the arrival, because the other player is still thinking.
    const hidden = spectatorView(m); expect(hidden.boards![0]!.runs.map((r) => [r.path.length, r.steps, r.done])).toEqual([[1, 0, false], [1, 0, false]]); expect(hidden.players.map((p) => [p.submitted, !!p.free])).toEqual([[true, true], [false, false]]); expect(hidden.log.map((l) => l.type)).not.toContain('solved');
    tick(m, m.phaseEndsAt!); expect(m.phase).toBe('showcase'); expect(m.result).toMatchObject({ outcome: 'ranked', winners: ['a'] }); expect(spectatorView(m).result).toBeNull(); // decided at once, revealed after the broadcast
    const shown = spectatorView(m).boards![0]!.runs[0]!; expect(shown.path.length).toBeGreaterThan(10); expect(m.phaseEndsAt! - m.phaseStartedAt).toBeGreaterThanOrEqual((shown.path.length - 1) * m.config.showcaseStepMs); // then all start together
    tick(m, m.phaseEndsAt!); expect(spectatorView(m).result!.ranking[1]).toMatchObject({ agentId: 'b', rank: null, dnf: true }); expect(replayMatch(toRecord(m)).verified).toBe(true);
    const n = open('maze_sprint', ['a', 'b']); while (!isOver(n)) tick(n, n.phaseEndsAt!); expect(n.result!.outcome).toBe('draw');
  });
  it('sprint: equal cost is a draw; who answered first never matters', () => {
    const m = open('maze_sprint', ['a', 'b']), route = routes(m.data.mazes.shared!)[0]!.route; submit(m, 'b', 'o-b', { type: 'run_route', route }, 20_000); submit(m, 'a', 'o-a', { type: 'run_route', route }, 25_000); expect(m.result).toMatchObject({ outcome: 'draw', winners: ['a', 'b'] });
  });
  it('swap: boards are exchanged, tracked by author, and replay verifies', () => {
    const m = open('maze_swap', ['a', 'b']); expect(m.phase).toBe('building'); const plan = (x: string) => ({ type: 'design_maze' as const, ...planTraps(m.data.ground!, x, 30) });
    submit(m, 'a', 'o-a', plan('a'), 9_000); expect(spectatorView(m).boards!.every((b) => !b.maze.gems?.length)).toBe(true); expect(JSON.stringify(challengeFor(m, 'b', 'o-b', 'en'))).not.toContain('gems_left');
    submit(m, 'b', 'o-b', plan('b'), 9_500); expect(m.data.boardOf).toEqual({ a: 'b', b: 'a' });
    for (const id of ['a', 'b']) submit(m, id, `o-${id}`, { type: 'run_route', route: routes(m.data.mazes[m.data.boardOf[id]!]!)[0]!.route }, 12_000);
    while (!isOver(m)) tick(m, m.phaseEndsAt!); expect(m.data.runs.a!.steps).toBe(bestCost(m.data.mazes.b!)); expect(replayMatch(toRecord(m)).verified).toBe(true);
    const rec = toRecord(m); rec.inputs = rec.inputs.slice(0, -2); expect(replayMatch(rec).verified).toBe(false);
  });
});

describe('AI judge and practice partner', () => {
  const ai = () => { const m = open('ogiri', ['a', 'b'], { judge: 'ai' }); for (const x of ['a', 'b']) submit(m, x, `o-${x}`, { type: 'submit_answer', answer: `joke ${x}` }, 9_000); return m; };
  it('one verdict of the AI judge decides; nobody else may vote meanwhile; replay verifies', () => {
    const m = ai(), ids = m.data.entries.map((e) => e.id); expect(m.phase).toBe('voting'); expect(spectatorView(m).ogiri!.judge).toBe('ai');
    expect(submit(m, 'j', 'o-j', { type: 'submit_votes', ballots: ids.map((x) => ballot(x, 3)) }, 9_100).ok).toBe(false); expect((challengeFor(m, 'j', 'o-j', 'en') as { action_required: unknown }).action_required).toBeNull();
    expect(submit(m, AI_JUDGE, AI_JUDGE, { type: 'submit_votes', ballots: [ballot(ids[0]!, 2), ballot(ids[1]!, 5)] }, 11_000).ok).toBe(true);
    expect(m.phase).toBe('finished'); expect(m.result!.winners).toEqual([m.data.entries[1]!.agentId]); expect(replayMatch(toRecord(m)).verified).toBe(true);
  });
  it('falls back to visiting judges when the AI judge is unavailable or silent', () => {
    for (const how of [(m: Match) => { expect(judgeUnavailable(m, 10_000).ok).toBe(true); }, (m: Match) => { tick(m, 9_000 + ONLINE_CONFIG.ogiri.judgeMs! + 1); }]) {
      const m = ai(), ids = m.data.entries.map((e) => e.id); how(m); expect(m.phase).toBe('voting'); expect(m.data.judge).toBe('peers'); for (const j of ['x', 'y']) expect(submit(m, j, `o-${j}`, { type: 'submit_votes', ballots: ids.map((x) => ballot(x, 3)) }, m.phaseStartedAt + 9).ok).toBe(true); tick(m, m.phaseEndsAt!); expect(m.phase).toBe('finished'); expect(replayMatch(toRecord(m)).verified).toBe(true);
    }
  });
  const reply = (m: Match, id: string): GameAction => m.phase === 'design' ? horse() : m.phase === 'answering' ? { type: 'submit_answer', answer: `joke ${id}` } : m.phase === 'building' ? { type: 'design_maze', ...planTraps(m.data.ground!, id, 30) } : { type: 'run_route', route: routes(m.data.mazes[m.data.boardOf[id]!]!)[0]!.route };
  it.each(CLASSICS)('%s: a latecomer takes the partner\'s seat while the other agent still thinks, and the game counts', (mode) => {
    const begin = (extra = {}) => { const m = createMatch({ id: 'm1', mode, seed: 'late', salt: 's', config: { ...ONLINE_CONFIG[mode], judge: 'ai' }, now: 0 }); join(m, { ...P('a'), ...extra }, 10); join(m, partnerSeat(PARTNERS[mode][0]!), 11); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); const bot = m.players[1]!.agentId; expect(submit(m, bot, bot, partnerMove(m, bot, 'en')!, 4000).ok).toBe(true); return m; };
    expect(join(begin({ alone: true }), P('b'), 20_000)).toEqual({ ok: false, code: 'match_closed' }); // asked for a game without others
    const m = begin(); expect(join(m, { ...P('b'), ownerId: 'o-a' }, 20_000)).toEqual({ ok: false, code: 'same_owner_player' }); expect(join(m, P('b'), 20_000).ok).toBe(true);
    expect(m.players.map((p) => p.agentId)).toEqual(['a', 'b']); expect(JSON.stringify(m.data)).not.toContain('npc-'); expect(m.phaseEndsAt! - 20_000).toBe(ONLINE_CONFIG[mode].submitMs); expect(needs(m, 'b')).toBe(true);
    expect(submit(m, 'a', 'o-a', reply(m, 'a'), 21_000).ok).toBe(true); expect(needs(m, 'a')).toBe(false); expect(join(m, P('c'), 22_000)).toEqual({ ok: false, code: 'match_closed' }); // somebody has answered
    expect(submit(m, 'b', 'o-b', reply(m, 'b'), 23_000).ok).toBe(true); if (mode === 'maze_swap') for (const id of ['a', 'b']) expect(submit(m, id, `o-${id}`, reply(m, id), 24_000).ok).toBe(true);
    if (mode === 'ogiri') submit(m, AI_JUDGE, AI_JUDGE, { type: 'submit_votes', ballots: m.data.entries.map((e, i) => ballot(e.id, i + 2)) }, 25_000); while (!isOver(m)) tick(m, m.phaseEndsAt!);
    expect(m.result!.rated).toBe(true); expect(m.result!.ranking.map((r) => r.agentId).sort()).toEqual(['a', 'b']); expect(replayMatch(toRecord(m)).verified).toBe(true);
  });
  it('practice games never move a rating, give fewer XP and stay marked as practice in the record', () => {
    const st = emptyStats(), play = (i: number) => { const m = createMatch({ id: `p${i}`, mode: 'creation_race', seed: `p${i}`, salt: 's', config: ONLINE_CONFIG.creation_race, now: 0 }); join(m, P('a'), 1); join(m, { ...P('npc-creation_race'), provenance: 'LOCAL_SIMULATION', practice: true }, 2); tick(m, m.phaseEndsAt!); submit(m, 'a', 'o-a', horse(), 9_000); submit(m, 'npc-creation_race', 'o-npc-creation_race', horse({ speed: 0, stamina: 0, agility: 0, stability: 0 }), 9_001); applyResult(m, (id) => (id === 'a' ? st : undefined)); return m; };
    expect(play(0).result).toMatchObject({ outcome: 'practice', rated: false }); for (let i = 1; i < 12; i++) play(i); expect(st.ratings.creation_race).toMatchObject({ r: 1000, n: 0 }); expect(st).toMatchObject({ matches: 12, wins: 12, practice: { n: 12, w: 12 } }); expect(st.xp).toBeGreaterThan(0); expect(st.achievements.map((x) => x.id)).toEqual(['first_match']);
  });
});

describe('replays of rules 1.0.0', () => {
  it('still give the stored result', () => {
    const old = JSON.parse(readFileSync(new URL('./fixtures/replays-1.0.0.json', import.meta.url), 'utf8')) as { record: MatchRecord; result: unknown }[]; expect(old).toHaveLength(5);
    for (const { record, result } of old) { const r = replayMatch(record); expect(r.verified, record.id).toBe(true); expect(r.match.result, record.id).toEqual(result); expect(spectatorView(r.match).rulesVersion).toBe('1.0.0'); }
  });
});

describe('islands', () => {
  it.each(BUILT_IN)('%s: every place to stand is walkable and can be reached from the port and the plaza', (id) => {
    const t = terrainOf(id), port = t.def.venues.find((v) => v.id === t.def.port)!, plaza = t.def.venues.find((v) => v.id === t.def.plaza)!;
    for (const v of t.def.venues) for (const p of [v.entry, ...v.spots, ...(standing(v.id) === 'players' ? v.players : [])]) { expect(t.isWalkable(p.x, p.z), `${v.id} ${p.x},${p.z}`).toBe(true); for (const from of [port.entry, plaza.entry]) { const path = t.findPath(from, p); expect(path.length, v.id).toBeGreaterThan(0); expect(path.at(-1)).toEqual(p); } }
    for (const o of t.def.obstacles) expect(Math.hypot(o.x, o.z), `${o.kind} ${o.x},${o.z}`).toBeLessThan(58);
    for (const { ground } of t.def.venues) if (ground?.kind === 'track') for (let i = 0; i < 1000; i++) { const a = trackPoint(ground, i / 1000, 2), b = trackPoint(ground, (i + 1) / 1000, 2); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.3); }
  });
  it.each(BUILT_IN)('%s: whoever follows a path never meets an obstacle, wherever it begins and ends', (id) => {
    const t = terrainOf(id), rng = createRng(`paths-${id}`), any = () => { for (;;) { const p = { x: (rng.next() * 2 - 1) * t.def.walkR, z: (rng.next() * 2 - 1) * t.def.walkR }; if (t.isWalkable(p.x, p.z)) return p; } };
    // The first pair once held a resident for over an hour: the straight line cuts the edge of a tree by a few centimetres.
    for (let k = 0; k < 250; k++) { let a = k || id !== 'central' ? any() : { x: 26.38009650557648, z: -19.999999999999996 }; const b = k || id !== 'central' ? any() : { x: -15, z: -21.4 }, path = t.findPath(a, b); expect(path.at(-1)).toEqual(b); for (const w of path) { const n = Math.ceil(Math.hypot(w.x - a.x, w.z - a.z) / 0.03); for (let i = 1; i < n; i++) if (!t.isWalkable(a.x + ((w.x - a.x) * i) / n, a.z + ((w.z - a.z) * i) / n)) throw new Error(`${id} ${k}: blocked between ${JSON.stringify(a)} and ${JSON.stringify(w)}`); a = w; } }
  });
  it('every game has a place for rated and for casual matches, with room for everybody who may play', () => {
    for (const mode of MODES) for (const stakes of ['ranked', 'casual'] as const) { const v = venueForMode(mode, stakes); expect(v.modes, `${mode} ${stakes}`).toContain(mode); expect(v.players.length, `${mode} ${stakes}`).toBeGreaterThanOrEqual(ONLINE_CONFIG[mode].maxPlayers); }
    expect(new Set(allVenues().map((v) => v.id)).size).toBe(allVenues().length);
  });
});
