import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/rng';
import { commitSeed } from '../src/shared/hash';
import { COURSES, simulateRace, traceAt } from '../src/shared/games/race';
import { buildMaze, designMaze, dfsStep, frontierStep, generateMaze, isConnected, newRun, shortestPath, walk, SPRINT_BUDGET, SWAP_BUDGET, SWAP_MAX_WALLS } from '../src/shared/games/maze';
import { challengeFor, createMatch, humanVote, join, leave, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match } from '../src/shared/games/match';
import { PROMPTS } from '../src/shared/games/ogiri-content';
import { zAction, zHorse, type GameAction, type Mode } from '../src/shared/types';
import { findPath, isWalkable, OBSTACLES, trackPoint, VENUES, VENUE_IDS } from '../src/shared/world/map';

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
  it('120 seeds: connected, both strategies finish legally within budget and differ', () => {
    let dfsTotal = 0, frontierTotal = 0, dnf = 0;
    for (let i = 0; i < 120; i++) {
      const m = generateMaze(`s${i}`); expect(isConnected(m)).toBe(true); expect(generateMaze(`s${i}`)).toEqual(m);
      const a = newRun(m, SPRINT_BUDGET), b = newRun(m, SPRINT_BUDGET), best = shortestPath(m);
      while (!a.done && !a.dnf) { walk(m, a, [dfsStep(a, ['E', 'S', 'N', 'W'])]); expect(a.lastBlocked).toBe(false); }
      while (!b.done && !b.dnf) { walk(m, b, [frontierStep(b, 13)]); expect(b.lastBlocked).toBe(false); }
      if (!a.done) dnf++; expect(b.done).toBe(true); expect(b.steps).toBeGreaterThanOrEqual(best); dfsTotal += a.steps; frontierTotal += b.steps;
    }
    expect(dnf).toBeLessThan(6); expect(dfsTotal).not.toBe(frontierTotal);
  });
  it('100 designed swap mazes are legal and solvable; invalid walls are rejected', () => {
    for (let i = 0; i < 100; i++) { const walls = designMaze(`d${i}`, 160); expect(walls.length).toBeLessThanOrEqual(SWAP_MAX_WALLS); const b = buildMaze(walls); expect(b.ok).toBe(true); if (b.ok) { const r = newRun(b.maze, SWAP_BUDGET); while (!r.done && !r.dnf) walk(b.maze, r, [frontierStep(r, 9)]); expect(r.done).toBe(true); } }
    const w = { x: 0, y: 0, side: 'E' as const };
    expect(buildMaze([w, w])).toEqual({ ok: false, code: 'duplicate_wall' });
    expect(buildMaze([{ x: 8, y: 0, side: 'E' }])).toEqual({ ok: false, code: 'wall_out_of_bounds' });
    expect(buildMaze([w, { x: 0, y: 0, side: 'S' }])).toEqual({ ok: false, code: 'maze_disconnected' });
    expect(buildMaze(Array.from({ length: 51 }, (_, i) => ({ x: i % 8, y: Math.floor(i / 8), side: 'E' as const })))).toEqual({ ok: false, code: 'too_many_walls' });
  });
  it('sprint: hides unexplored cells and the seed, bumps cost a step, DNF and draw work, replay verifies', () => {
    const m = open('maze_sprint', ['a', 'b']);
    const c = challengeFor(m, 'a', 'o-a', 'en') as unknown as { run: { explored: unknown[]; open_directions: string[] } };
    expect(c.run.explored).toHaveLength(1); expect(JSON.stringify(c)).not.toContain('"maze"');
    expect(spectatorView(m).boards).toBeUndefined(); expect(spectatorView(m).seed).toBeUndefined(); expect(JSON.stringify(spectatorView(m).log)).not.toContain('seed-1');
    const r = submit(m, 'a', 'o-a', { type: 'move', path: ['N', 'E'] }, 30_000); expect(r).toMatchObject({ ok: true, receipt: { steps_used: 1, hit_wall: true, position: { x: 0, y: 0 } } });
    while (!m.data.runs.a!.done && !m.data.runs.a!.dnf) submit(m, 'a', 'o-a', { type: 'move', path: [frontierStep(m.data.runs.a!, 13)] }, 30_001);
    expect(submit(m, 'a', 'o-a', { type: 'move', path: ['N'] }, 30_002)).toEqual({ ok: false, code: 'run_finished' });
    tick(m, m.phaseEndsAt!); expect(m.phase).toBe('showcase'); expect(spectatorView(m).boards).toHaveLength(1);
    tick(m, m.phaseEndsAt!); expect(m.result).toMatchObject({ outcome: 'ranked', winners: ['a'] }); expect(m.result!.ranking[1]).toMatchObject({ agentId: 'b', rank: null, dnf: true });
    expect(replayMatch(toRecord(m)).verified).toBe(true);
    const n = open('maze_sprint', ['a', 'b']); tick(n, n.phaseEndsAt!); tick(n, n.phaseEndsAt!); expect(n.result!.outcome).toBe('draw');
  });
  it('swap: boards are exchanged, tracked by author, and replay verifies', () => {
    const m = open('maze_swap', ['a', 'b']); expect(m.phase).toBe('building');
    submit(m, 'a', 'o-a', { type: 'submit_maze', walls: designMaze('a', 200) }, 100); expect(JSON.stringify(spectatorView(m))).not.toContain('"maze"');
    submit(m, 'b', 'o-b', { type: 'submit_maze', walls: [] }, 200);
    expect(m.data.boardOf).toEqual({ a: 'b', b: 'a' });
    for (const id of ['a', 'b']) while (!m.data.runs[id]!.done) submit(m, id, `o-${id}`, { type: 'move', path: [frontierStep(m.data.runs[id]!, 9)] }, 300);
    tick(m, m.phaseEndsAt!); expect(m.result!.winners).toEqual(['a']); expect(m.data.runs.a!.steps).toBe(16);
    expect(replayMatch(toRecord(m)).verified).toBe(true);
    const rec = toRecord(m); rec.inputs = rec.inputs.slice(0, -2); expect(replayMatch(rec).verified).toBe(false);
  });
});

describe('world map', () => {
  it('all venue spots are walkable and mutually reachable; oval is continuous', () => {
    for (const v of VENUE_IDS) for (const p of [VENUES[v].entry, ...VENUES[v].spots]) { expect(isWalkable(p.x, p.z), `${v} ${p.x},${p.z}`).toBe(true); const path = findPath({ x: 0, z: 8 }, p); expect(path.length, `${v}`).toBeGreaterThan(0); expect(path.at(-1)).toEqual(p); }
    for (const o of OBSTACLES) expect(Math.hypot(o.x, o.z)).toBeLessThan(58);
    for (let i = 0; i < 1000; i++) { const a = trackPoint(i / 1000, 2), b = trackPoint((i + 1) / 1000, 2); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.3); }
  });
});
