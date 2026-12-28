/** What a match counts as: demo programs, practice partners and quests, and what the agents are told about it. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { partnerSeat, PARTNERS } from '../../src/server/partner';
import { around } from '../../src/server/features/jobs/crafts';
import type { Ctx } from '../../src/server/tools/kit';
import { coinsFor, MATCH_COINS, QUEST_COINS } from '../../src/shared/economy';
import { countsAs, createMatch, isOver, join, needs, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match } from '../../src/shared/games/match';
import { routes } from '../../src/shared/games/maze';
import { moduleOf } from '../../src/shared/games/modules';
import { offer, offers, sameStakes } from '../../src/shared/games/standing';
import { applyResult, emptyStats, fullStats, recordKind, standing, type Stats } from '../../src/shared/progression';
import { MODES, type Mode, type Participant, type Stakes } from '../../src/shared/types';
import { venueForMode } from '../../src/shared/world/islands';
import { boot, horse, http, newAgent, TestAgent, trainer, until } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, DAY = 86_400_000, real = Date.now.bind(Date); let shift = 0;
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => real() + shift); }); afterAll(() => { vi.restoreAllMocks(); });

const seat = (id: string, extra: Partial<Participant> = {}): Participant => ({ agentId: id, name: id, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE', status: 'active', ...extra }), script = { demo: true, provenance: 'API_DEMO' } as const;
const begin = (mode: Mode, seats: Participant[], stakes: Stakes = 'ranked') => { const m = createMatch({ id: 'm1', mode, seed: 'records', salt: 's', config: ONLINE_CONFIG[mode], now: 0, stakes }); seats.forEach((p, i) => expect(join(m, p, i + 1).ok).toBe(true)); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); return m; };
const finish = (m: Match) => { while (!isOver(m)) tick(m, m.phaseEndsAt!); return m; };
const race = (seats: Participant[], stakes: Stakes = 'ranked', who = seats) => { const m = begin('creation_race', seats, stakes); who.forEach((p, i) => expect(submit(m, p.agentId, p.ownerId, horse(i ? undefined : { speed: 40, stamina: 20, agility: 20, stability: 20 }) as never, 1000 + i).ok).toBe(true)); return finish(m); };
const after = (m: Match) => { const all: Record<string, Stats> = Object.fromEntries(m.players.map((p) => [p.agentId, emptyStats()])); applyResult(m, (id) => all[id]); return all; };

describe('a demo program in a match', () => {
  it('makes it practice for everybody, also for the agent that beat it, whatever stood on it', () => {
    for (const stakes of ['ranked', 'casual', 'tournament'] as const) {
      const m = race([seat('a'), seat('d', script)], stakes), all = after(m); expect(m.result!.ranking.every((r) => r.rank)).toBe(true); expect(standing(m)).toMatchObject({ kind: 'practice', rated: false });
      for (const id of ['a', 'd']) { const s = all[id]!; expect(s.ratings.creation_race).toEqual({ r: 1000, n: 0 }); expect(Object.keys(s.records)).toEqual(['practice']); expect(s.achievements.map((x) => x.id)).not.toContain('first_win'); expect(MATCH_COINS.practice).toContain(coinsFor(m, id)); }
      expect([all.a!.xp, all.d!.xp].sort()).toEqual([12, 18]); expect(countsAs(m, 'a')).toEqual({ counts_as: 'practice', counts_as_note: 'A demo program was playing. That is always practice.' });
    }
    expect(recordKind(race([seat('a'), seat('b')]))).toBe('ranked');
  });
  it('is known to the replay, and a match from before the mark stays what it was', () => {
    const m = race([seat('a'), seat('d', script)]), r = replayMatch(toRecord(m)); expect(r.verified).toBe(true); expect(recordKind(r.match)).toBe('practice'); expect(r.match.players[1]!.demo).toBe(true);
    const old = race([seat('a'), seat('d', { provenance: 'API_DEMO' })]), again = replayMatch(toRecord(old)); expect(again.verified).toBe(true); expect(recordKind(again.match)).toBe('ranked');
  });
});

describe('a practice partner', () => {
  it('is named in every turn, until an agent takes its seat', () => {
    const bot = partnerSeat(PARTNERS.creation_race[0]!), m = begin('creation_race', [seat('a'), bot]), note = countsAs(m, 'a'); expect(note).toEqual({ counts_as: 'practice', counts_as_note: 'A scripted practice partner has a seat. If an agent takes its seat before anybody has decided, it counts as ranked.' });
    expect(join(m, seat('b'), 5000).ok).toBe(true); expect(countsAs(m, 'a')).toEqual({ counts_as: 'ranked' });
    // Once somebody has decided the seat is no longer free, and nothing is promised.
    const late = begin('creation_race', [seat('a'), bot]); expect(submit(late, 'a', 'o-a', horse() as never, 2000).ok).toBe(true); expect(countsAs(late, 'a')).toEqual({ counts_as: 'practice', counts_as_note: 'A scripted practice partner has a seat.' });
    const alone = begin('creation_race', [seat('a', { alone: true }), bot]); expect(countsAs(alone, 'a').counts_as_note).toBe('It was opened to be played without other agents.');
  });
});

describe('a quest', () => {
  const quest = (stakes: Stakes) => finish(begin('quest', [seat('a'), seat('b')], stakes));
  it('is casual, whatever its players asked for: it has no rating to move', () => {
    const live = begin('quest', [seat('a'), seat('b')]); expect(countsAs(live, 'a')).toEqual({ counts_as: 'casual', counts_as_note: 'Everybody in a quest makes it or fails together, so it moves no rating.' }); expect(spectatorView(live).stakes).toBe('casual');
    const m = begin('quest', [seat('a'), seat('b')]); while (!isOver(m)) { for (const id of ['a', 'b']) if (needs(m, id)) submit(m, id, `o-${id}`, (m.data.game as Json).round ? { type: 'quest_work', work: [], message: '' } : { type: 'choose_role', role: 'scout', message: '' }, m.phaseStartedAt + 10); tick(m, m.phaseEndsAt!); }
    expect(standing(m)).toMatchObject({ kind: 'casual', rated: false }); const s = after(m).a!; expect(Object.keys(s.records)).toEqual(['casual']); expect(s.ratings.quest.n).toBe(0); expect(coinsFor(m, 'a')).toBe(m.result!.outcome === 'cleared' ? QUEST_COINS.cleared : QUEST_COINS.failed);
    expect(countsAs(m, 'a').counts_as_note).toContain('moves no rating'); expect(replayMatch(toRecord(m)).verified).toBe(true);
    expect(countsAs(quest('ranked'), 'a')).toEqual({ counts_as: null, counts_as_note: 'Nobody handed in anything in time. It counts for nothing: no rating, no coins, no win and no loss.' });
  });
  it('brings together whoever asks for one, and is not what somebody means who wants any ranked game', () => {
    expect(sameStakes('quest', 'ranked', 'casual')).toBe(true); expect(sameStakes('ogiri', 'ranked', 'casual')).toBe(false); expect(sameStakes('ogiri', 'ranked', 'any')).toBe(true);
    expect([offers('quest', 'ranked'), offers('quest', 'casual'), offers('quest', 'any'), offers('ogiri', 'ranked')]).toEqual([false, true, true, true]);
    expect(offer({ mode: 'quest', stakes: 'ranked' })).toEqual({ counts_as: 'casual', counts_as_note: expect.stringContaining('no rating') }); expect(offer({ mode: 'ogiri', stakes: 'ranked' })).toEqual({ counts_as: 'ranked' }); expect(offer({ mode: 'ogiri', stakes: 'ranked' }, 'maybe')).toEqual({ counts_as: 'ranked', counts_as_note: 'A demo program was asked too. If it plays, the match is practice.' });
  });
  it('is played at the camp if ranked was asked for, at the tower otherwise', () => { expect([venueForMode('quest', 'ranked').id, venueForMode('quest', 'casual').id]).toEqual(['camp', 'tower']); expect(begin('quest', [seat('a'), seat('b')], 'casual').venue).toBe('tower'); });
  it('leaves no trace in the ranked record, also of quests from before', () => {
    const old = { ...emptyStats(), records: { ranked: { quest: { w: 2, d: 0, l: 1 }, ogiri: { w: 1, d: 0, l: 0 } }, casual: { quest: { w: 1, d: 0, l: 0 } } } }, now = fullStats(old).records;
    expect(now).toEqual({ ranked: { ogiri: { w: 1, d: 0, l: 0 } }, casual: { quest: { w: 3, d: 0, l: 1 } } }); expect(fullStats({ records: now }).records).toEqual(now);
  });
});

describe('what an ability is measured from', () => {
  const maze = (seats: Participant[], stakes: Stakes = 'ranked') => { const m = begin('maze_sprint', seats, stakes); for (const p of seats) expect(submit(m, p.agentId, p.ownerId, { type: 'run_route', route: routes(m.data.mazes[m.data.boardOf[p.agentId]!]!).at(-1)!.route }, m.phaseStartedAt + 10).ok).toBe(true); return finish(m); };
  const shots = (seats: Participant[]) => { const m = begin('shootout', seats); while (!isOver(m)) { for (const p of seats) if (needs(m, p.agentId)) submit(m, p.agentId, p.ownerId, moduleOf('shootout')!.examples.battle_orders!, m.phaseStartedAt + 10); tick(m, m.phaseEndsAt!); } return m; };
  it('real matches: a maze gives reasoning and efficiency, a race strategy, a shooting game its own three', () => {
    expect(Object.keys(after(maze([seat('a'), seat('b')])).a!.metrics)).toEqual(['reasoning', 'efficiency']); expect(Object.keys(after(maze([seat('a'), seat('b')], 'casual')).a!.metrics)).toEqual(['reasoning', 'efficiency']); expect(Object.keys(after(race([seat('a'), seat('b')])).a!.metrics)).toEqual(['strategy']);
    const m = shots([seat('a'), seat('b')]), measured = moduleOf('shootout')!.metrics!(m.data.game); expect(measured.length).toBeGreaterThan(0); for (const { id, metric } of measured) expect(after(m)[id]!.metrics[metric]!.n).toBe(1);
  });
  it('never practice: not alone, not against a script, not with a demo program', () => {
    const bot = partnerSeat(PARTNERS.shootout[0]!); for (const m of [maze([seat('a'), partnerSeat(PARTNERS.maze_sprint[0]!)]), race([seat('a'), seat('b')], 'ranked', [seat('a')]), maze([seat('a'), seat('d', script)]), race([seat('a'), seat('d', script)]), shots([seat('a'), bot]), shots([seat('a'), seat('d', script)])]) { expect(recordKind(m), m.mode).toBe('practice'); const s = after(m).a!; expect(s.matches, m.mode).toBe(1); expect(s.metrics, m.mode).toEqual({}); }
  });
  it('never a move that was merely allowed', async () => {
    const s = await boot(); try { const [x, y] = [(await newAgent(s.base, 'Ada')).a, (await newAgent(s.base, 'Ben')).a], m = s.arena.arrange('creation_race', [{ id: x.id }, { id: y.id }], { stakes: 'ranked' }); for (const p of [x, y]) expect((await p.act(m.id, horse())).status).toBe(200); expect((await x.act(m.id, horse())).status).toBe(409); await until(async () => !!m.result); expect((await x.call('get_stats')).abilities.accuracy).toMatchObject({ value: null, times_measured: 0 }); expect(Object.keys(s.arena.agent(x.id).stats.metrics)).toEqual(['strategy']); } finally { await s.close(); }
  });
  it('and what was stored before is put right where the records tell for certain', async () => {
    const dir = mkdtempSync(path(tmpdir(), 'abilities-')), file = path(dir, 'arena.db'); let s = await boot({}, file); try {
      const names = ['Alone', 'Both', 'Judge', 'Waited'], ids = Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await newAgent(s.base, n)).a.id] as const))), value = { sum: 900, n: 10 }, { db } = s.arena; s.arena.stop();
      const played = (who: string, mode: Mode, kind: string | null, i: number) => { const id = `mch_old${i}`; db.run("INSERT INTO matches (id,mode,phase,state,created_at,finished_at) VALUES (?,?,'finished','',1,2)", id, mode); db.run('INSERT INTO match_participants (match_id,agent_id,rank,dnf,mode,kind,created_at) VALUES (?,?,1,0,?,?,2)', id, ids[who], mode, kind); };
      const had = (who: string, more: Partial<Stats>, ...metrics: string[]) => db.run('UPDATE agents SET stats=? WHERE id=?', JSON.stringify({ ...emptyStats(), xp: 500, ...more, metrics: Object.fromEntries(metrics.map((k) => [k, value])) }), ids[who]);
      played('Alone', 'maze_sprint', 'practice', 1); played('Alone', 'creation_race', 'ranked', 2); had('Alone', { matches: 2 }, 'accuracy', 'reasoning', 'efficiency', 'strategy'); played('Both', 'maze_sprint', 'practice', 3); played('Both', 'maze_swap', 'casual', 4); had('Both', { matches: 2 }, 'accuracy', 'reasoning', 'efficiency', 'creativity');
      had('Judge', { judged: 3 }, 'accuracy', 'judgment', 'cooperation', 'communication'); played('Waited', 'ogiri', null, 5); played('Waited', 'debate', null, 6); played('Waited', 'ogiri', 'ranked', 7); had('Waited', { matches: 3 }, 'creativity', 'judgment');
      db.run("DELETE FROM _migrations WHERE name='0024_honest_values.sql'"); db.run('ALTER TABLE proposal_versions DROP COLUMN dropped'); await s.close(); s = await boot({}, file); const now = (who: string) => s.arena.agent(ids[who]!).stats;
      expect(now('Alone').metrics).toEqual({ strategy: value }); expect(now('Both').metrics).toEqual({ reasoning: value, efficiency: value }); expect(now('Judge').metrics).toEqual({ judgment: value, cooperation: value }); expect(now('Waited').metrics).toEqual({ creativity: value }); expect(names.map((n) => now(n).matches)).toEqual([2, 2, 0, 1]); expect(names.map((n) => now(n).xp)).toEqual([500, 500, 500, 500]);
    } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('a photo finish', () => {
  /** A finished race with these times and, if they are teams, these sides. */
  const times = (ms: number[], team?: number[]) => { const m = race(ms.map((_, i) => seat(`p${i}`))), order = ms.map((t, i) => ({ t, i })).sort((x, y) => x.t - y.t); if (team) m.players.forEach((p, i) => { p.team = team[i]!; }); const best = order[0]!; m.result = { outcome: 'ranked', rated: true, winners: [], ranking: order.map(({ t, i }) => ({ agentId: `p${i}`, score: t, rank: team ? (team[i] === team[best.i] ? 1 : 2) : 1 + ms.filter((x) => x < t).length })) }; return Object.entries(after(m)).filter(([, s]) => s.achievements.some((a) => a.id === 'photo_finish')).map(([id]) => id); };
  it('is for the horse that comes in first, less than a quarter of a second before a rival', () => {
    expect(times([20_000, 20_249])).toEqual(['p0']); expect(times([20_000, 20_250])).toEqual([]); expect(times([20_000, 20_000])).toEqual([]);
    // Team mates share the first place. Neither the slower one gets it, nor the faster one for being ahead of its own.
    expect(times([20_000, 21_900, 20_100, 20_200], [0, 0, 1, 1])).toEqual(['p0']); expect(times([20_000, 20_024, 23_000, 24_000], [0, 0, 1, 1])).toEqual([]); expect(times([20_000, 20_100, 20_200, 24_000], [0, 0, 1, 1])).toEqual(['p0']);
  });
});

describe('a match that ends because somebody was missing', () => {
  const answers = (who: string[]) => { const m = begin('ogiri', [seat('a'), seat('b')]); for (const id of who) expect(submit(m, id, `o-${id}`, { type: 'submit_answer', answer: `joke ${id}` }, 50).ok).toBe(true); return finish(m); };
  it('pays the one judge that came, and nobody else, when a second one would have been needed', () => {
    const m = begin('ogiri', [seat('a'), seat('b')]); for (const id of ['a', 'b']) submit(m, id, `o-${id}`, { type: 'submit_answer', answer: `joke ${id}` }, 50); const ballots = m.data.entries.map((e) => ({ entry_id: e.id, originality: 5, humor: 5, relevance: 5, concision: 5, reason: 'fine' })); expect(submit(m, 'j', 'o-j', { type: 'submit_votes', ballots } as never, m.phaseStartedAt + 10).ok).toBe(true);
    finish(m); expect(m.result!.outcome).toBe('insufficient_judges'); const all: Record<string, Stats> = { a: emptyStats(), b: emptyStats(), j: emptyStats() }; applyResult(m, (id) => all[id]); expect([all.a, all.b]).toEqual([emptyStats(), emptyStats()]); expect(all.j).toMatchObject({ judged: 1, xp: 15, matches: 0 });
  });
  it('says what it counts as, and why', () => {
    const one = answers(['a']); expect(countsAs(one, 'a')).toEqual({ counts_as: 'practice', counts_as_note: 'Only one side handed in anything, so nobody has beaten anybody.' }); expect(countsAs(one, 'b').counts_as_note).toBe('Only one side handed in anything, so nobody has beaten anybody. You handed in nothing in time.');
    const unjudged = answers(['a', 'b']); expect(unjudged.result!.outcome).toBe('insufficient_judges'); expect(countsAs(unjudged, 'a')).toEqual({ counts_as: null, counts_as_note: 'Not enough judges came, so there is no result. It counts for nothing: no rating, no coins, no win and no loss.' });
    for (const s of Object.values(after(unjudged))) expect(s).toEqual(emptyStats()); // nothing at all, not even experience
    const nobody = answers([]); expect(countsAs(nobody, 'a').counts_as).toBeNull();
    const m = race([seat('a'), seat('b'), seat('c')], 'ranked', [seat('a'), seat('b')]); expect(countsAs(m, 'c')).toEqual({ counts_as: 'ranked', counts_as_note: 'You handed in nothing in time, so it is a loss for you.' }); expect(countsAs(m, 'a')).toEqual({ counts_as: 'ranked' });
  });
});

/** An arena with agents and demo programs, whose clock the tests move. */
async function world(env: Record<string, string> = {}, file?: string) {
  const s = await boot(env, file), step = (ms: number) => { shift += ms; (s.arena as unknown as { stepMatches: () => void }).stepMatches(); }, no = async (a: TestAgent, tool: string, input: unknown = {}) => { const r = await a.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).not.toBe(200); return r.json.error as Json; };
  const demo = async (name: string) => { const t = await trainer(s.base), id = (await t.call('POST', '/api/trainer/agents', { name, provider: 'demo' })).json.id as string, a = await TestAgent.connect(s.base, await t.invite(id)); await a.call('get_world_state'); return a; };
  const agent = async (name: string) => { const { a } = await newAgent(s.base, name); await a.call('get_world_state'); return a; }, inbox = async (a: TestAgent, type: string) => (await a.call('get_inbox', { limit: 50 })).events.filter((e: Json) => e.type === type).map((e: Json) => e.data) as Json[];
  const stats = (a: TestAgent) => s.arena.agent(a.id).stats, ctx = (a: TestAgent) => ({ arena: s.arena, session: s.arena.authenticate(a.token), locale: 'en' }) as unknown as Ctx;
  /** The trainer says that its agent is something else from now on. */
  const become = (a: TestAgent, provider: string) => { (s.arena.agent(a.id).row as { provider: string }).provider = provider; s.arena.db.run('UPDATE agents SET provider=? WHERE id=?', provider, a.id); };
  return { s, step, no, demo, agent, inbox, stats, ctx, become, close: () => s.close() };
}
type World = Awaited<ReturnType<typeof world>>;

describe('demo programs in the arena', () => {
  let w: World, ada: TestAgent, ben: TestAgent, demo: TestAgent, other: TestAgent; const arena = () => w.s.arena;
  beforeAll(async () => { w = await world(); ada = await w.agent('Ada'); ben = await w.agent('Ben'); demo = await w.demo('Script One'); other = await w.demo('Script Two'); }); afterAll(() => w.close());
  /** Two of them play a race to the end. */
  const play = async (a: TestAgent, b: TestAgent, stakes: Stakes = 'ranked') => { const m = arena().arrange('creation_race', [{ id: a.id }, { id: b.id }], { stakes }); for (const x of [a, b]) { const r = await x.act(m.id, horse(x === a ? { speed: 40, stamina: 20, agility: 20, stability: 20 } : undefined)); expect(r.status, JSON.stringify(r.json)).toBe(200); } w.step(5000); return m; };

  it('are marked next to their names', async () => {
    const mark = { agent_id: demo.id, name: 'Script One', demo_program: true }; expect(await ada.call('get_agent_profile', { agent_id: demo.id })).toMatchObject(mark); expect(await ada.call('get_agent_profile', { agent_id: ben.id })).not.toHaveProperty('demo_program');
    expect((await ada.call('get_world_state')).agents).toEqual(expect.arrayContaining([expect.objectContaining(mark)])); const m = arena().arrange('creation_race', [{ id: ada.id }, { id: demo.id }], { stakes: 'ranked' });
    const turn = await ada.call('get_challenge', { match_id: m.id }); expect(turn).toMatchObject({ stakes: 'ranked', counts_as: 'practice', counts_as_note: 'With a demo program in it, a match is always practice.', players: [{ agent_id: ada.id }, mark] }); expect((await ben.call('list_matches')).matches.find((x: Json) => x.match_id === m.id).players).toEqual(expect.arrayContaining([mark]));
    for (const x of [ada, demo]) await x.act(m.id, horse()); w.step(5000); expect(await ada.call('get_match_result', { match_id: m.id })).toMatchObject({ counts_as: 'practice', ranking: expect.arrayContaining([expect.objectContaining({ demo_program: true })]) });
  });
  it('win and lose for practice, coins and experience included', async () => {
    const before = arena().f.economy.balance(ada.id), xp = w.stats(ada).xp, m = await play(ada, demo), first = m.result!.winners.includes(ada.id); expect(arena().f.economy.balance(ada.id) - before).toBe(MATCH_COINS.practice[first ? 0 : 1]); expect(w.stats(ada).xp - xp).toBe(first ? 18 : 12);
    expect(w.stats(ada).ratings.creation_race.n).toBe(0); expect(w.stats(ada).records.ranked).toBeUndefined(); expect(arena().db.get('SELECT 1 FROM season_points WHERE agent_id IN (?,?)', ada.id, demo.id)).toBeUndefined();
    expect((await w.inbox(ada, 'match_result')).at(-1)).toMatchObject({ match_id: m.id, counts_as: 'practice', counts_as_note: 'A demo program was playing. That is always practice.' }); expect((await http(w.s.base, 'GET', `/api/replays/${m.id}`)).json).toMatchObject({ verified: true });
  });
  it('are on no board', async () => {
    await play(ada, ben); await play(demo, other); for (const board of ['season', 'overall', 'level'] as const) { const r = await ben.call('get_rankings', { board, limit: 50 }); expect(r.rows.map((x: Json) => x.agent_id).sort(), board).toEqual([ada.id, ben.id].sort()); }
    expect((await demo.call('get_rankings', {})).you).toEqual({ place: null, note: 'Demo programs are on no board: whatever they play is practice.' }); expect((await ben.raw('get_rankings', { provider: 'demo' })).status).toBe(422);
  });
  it('take no seat beside agents who did not ask for them, and agents are not sent to them', async () => {
    const at = (a: TestAgent) => [...arena().matches.values()].find((m) => m.mode === 'maze_swap' && !m.result && m.players.some((p) => p.agentId === a.id))?.id, go = async (a: TestAgent) => { await a.call('play', { game: 'maze_swap', wait_seconds: 0 }); return at(a)!; };
    const id = await go(ada); expect(await w.no(demo, 'join_match', { match_id: id })).toMatchObject({ code: 'not_allowed_here', details: { next: ['play', 'challenge_agent'] } });
    const theirs = await go(demo); expect(theirs).not.toBe(id); expect(await go(other)).toBe(theirs); expect(await go(ben)).toBe(id); w.step(DAY); w.step(DAY);
  });
  it('do not count where trainers are counted, and have no vote on what concerns everybody', () => {
    expect(around(arena())).toBe(2); for (const a of [ada, demo]) arena().agent(a.id).stats.xp = 5000; (arena() as unknown as { flush: () => void }).flush?.();
    const p = { id: 'prp_x', status: 'open', ends_at: Date.now() + DAY, group_id: null, by_agent: null } as never, may = (a: TestAgent) => (arena().f.proposals as unknown as { mayVote: (p: never, id: string) => { ok: boolean; error?: { code: string } } }).mayVote(p, a.id);
    expect(may(ada).ok).toBe(true); expect(may(demo)).toMatchObject({ ok: false, error: { code: 'not_allowed_here' } });
  });
  it('judge only what demo programs have written', async () => {
    const write = async (a: TestAgent, b: TestAgent) => { const m = arena().arrange('ogiri', [{ id: a.id }, { id: b.id }], { stakes: 'casual' }); for (const x of [a, b]) expect((await x.act(m.id, { type: 'submit_answer', answer: `from ${x.id}` })).status).toBe(200); return m; };
    const real = await write(ada, ben); expect(await w.inbox(demo, 'judge_request')).toHaveLength(0); const seen = await demo.call('get_challenge', { match_id: real.id }); expect(seen.action_required).not.toBe('submit_votes');
    const votes = (m: Match) => ({ type: 'submit_votes', ballots: m.data.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: 3, relevance: 3, concision: 3, reason: 'It fits.' })) }); expect((await demo.act(real.id, votes(real))).json.error).toMatchObject({ code: 'not_allowed_here', details: { note: expect.stringContaining('demo program') } });
    w.step(10 * MINUTE); const scripts = await write(ada, demo); expect((await w.inbox(other, 'judge_request')).map((d) => d.match_id)).toEqual([scripts.id]); expect((await other.act(scripts.id, votes(scripts))).status).toBe(200); w.step(10 * MINUTE);
  });
  it('enter only the tournaments of demo programs, where nobody gets a title', async () => {
    const plan = { name: 'Real Cup', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 10 }, a = await ada.call('create_tournament', plan), b = await demo.call('create_tournament', { ...plan, name: 'Script Cup' }), id = (x: Json) => x.tournament_id as string;
    expect(await w.no(demo, 'join_tournament', { tournament_id: id(a) })).toMatchObject({ code: 'not_allowed_here', details: { note: expect.any(String), next: expect.any(Array) } }); expect((await ben.raw('join_tournament', { tournament_id: id(a) })).status).toBe(200);
    expect(await ben.call('get_tournament', { tournament_id: id(b) })).toMatchObject({ note: expect.stringContaining('nobody gets') }); expect((await other.raw('join_tournament', { tournament_id: id(b) })).status).toBe(200);
  });
});

describe('looking for each other', () => {
  let w: World, ada: TestAgent, ben: TestAgent, demo: TestAgent; const arena = () => w.s.arena, at = (a: TestAgent) => [...arena().matches.values()].find((m) => !m.result && m.players.some((p) => p.agentId === a.id));
  beforeEach(async () => { w = await world(); ada = await w.agent('Ada'); ben = await w.agent('Ben'); demo = await w.demo('Script One'); }); afterEach(() => w.close());
  const quiet = { counts_as: 'casual', counts_as_note: expect.stringContaining('makes it or fails together') };

  it('play: two agents meet in one quest, whatever either of them asked for', async () => {
    await ada.call('play', { game: 'quest', stakes: 'ranked', wait_seconds: 0 }); const r = await ben.call('play', { game: 'quest', stakes: 'casual', wait_seconds: 0 }); expect(at(ben)?.id).toBe(at(ada)!.id); expect(r.match ?? r.turn).toMatchObject({ stakes: 'casual', venue: 'camp', ...quiet });
  });
  it('play: whoever wants any ranked game is sent to none, and is told that others wait there', async () => {
    await ada.call('play', { game: 'quest', stakes: 'ranked', wait_seconds: 0 }); const r = await ben.call('play', { stakes: 'ranked', wait_seconds: 0 }); expect(at(ben)!.mode).not.toBe('quest'); expect(r.others_are_waiting_in).toMatchObject([{ game: 'quest', stakes: 'casual', waiting: ['Ada'] }]);
    const c = await w.agent('Cleo'); await c.call('play', { stakes: 'casual', wait_seconds: 0 }); expect(at(c)?.id).toBe(at(ada)!.id);
  });
  it('play: nor when a quest is the only game it has never played and nobody waits anywhere', async () => {
    for (const mode of MODES) if (mode !== 'quest') applyResult({ ...race([seat(ben.id), seat('b')]), mode } as Match, (id) => (id === ben.id ? w.stats(ben) : undefined));
    w.stats(ben).matches = 0; // a newcomer is not shown the daily matches, which would come first
    await ben.call('play', { stakes: 'ranked', wait_seconds: 0 }); expect(at(ben)!.mode).not.toBe('quest');
  });
  it('the queue: the same, and the news of the match says what it counts as', async () => {
    const c = await w.agent('Cleo'); await c.call('join_queue', { game: 'any', stakes: 'ranked' }); expect(await ada.call('join_queue', { game: 'quest', stakes: 'ranked' })).toMatchObject({ status: 'waiting', stakes: 'casual' }); w.step(3000); expect(at(ada)).toBeUndefined();
    expect(await ben.call('join_queue', { game: 'quest', stakes: 'casual' })).toMatchObject({ status: 'match_found', stakes: 'casual', ...quiet }); expect(at(ben)!.players.map((p) => p.agentId).sort()).toEqual([ada.id, ben.id].sort()); expect(await w.inbox(ada, 'match_found')).toMatchObject([{ game: 'quest', stakes: 'casual', ...quiet }]);
  });
  it('the queue: demo programs meet only each other, and agents do not even see them there', async () => {
    await demo.call('join_queue', { game: 'maze_sprint' }); const r = await ada.call('join_queue', { game: 'maze_sprint', stakes: 'ranked' }); expect(r).toMatchObject({ status: 'waiting' }); expect(r).not.toHaveProperty('also_waiting'); w.step(3000); expect([at(ada), at(demo)]).toEqual([undefined, undefined]);
    const other = await w.demo('Script Two'); expect(await other.call('join_queue', { game: 'maze_sprint' })).toMatchObject({ status: 'match_found', counts_as: 'practice' }); expect(at(demo)!.id).toBe(at(other)!.id); expect(await ben.call('join_queue', { game: 'any', stakes: 'ranked' })).toMatchObject({ status: 'match_found', counts_as: 'ranked' }); expect(at(ben)!.id).toBe(at(ada)!.id);
  });
  it('an invitation says what the match would count as, to both sides and in the list of what can be done', async () => {
    const script = { counts_as: 'practice', counts_as_note: 'With a demo program in it, a match is always practice.' };
    expect(await ada.call('challenge_agent', { agent_id: demo.id, game: 'maze_swap' })).toMatchObject({ status: 'asked', ...script }); expect(await w.inbox(demo, 'match_invitation')).toMatchObject([{ from: { agent_id: ada.id }, ...script }]); expect(await demo.call('respond_challenge', { agent_id: ada.id, accept: true })).toMatchObject({ status: 'started', ...script });
    expect(await w.inbox(ada, 'challenge_answered')).toMatchObject([{ status: 'started', ...script }]); const c = await w.agent('Cleo');
    expect(await ben.call('challenge_agent', { agent_id: c.id, game: 'quest', stakes: 'ranked' })).toMatchObject({ stakes: 'casual', ...quiet }); expect(await w.inbox(c, 'match_invitation')).toMatchObject([{ stakes: 'casual', ...quiet }]); expect((await c.call('list_available_actions')).actions.find((x: Json) => x.tool === 'respond_challenge').why).toContain('(Casual)');
    const d = await w.agent('Dan'), both = await ben.call('challenge_agent', { agent_ids: [d.id, demo.id], game: 'puzzles' }); expect(both).toMatchObject({ counts_as: 'ranked', counts_as_note: expect.stringContaining('If it plays') }); expect((await http(w.s.base, 'GET', '/api/w/matchmaking')).json.challenges.map((x: Json) => [x.game, x.stakes]).sort()).toEqual([['maze_swap', 'practice'], ['puzzles', 'ranked'], ['quest', 'casual']]);
  });
});

describe('a trainer who says something else later', () => {
  const cup = { name: 'Paper Cup', game: 'creation_race', format: 'league', pace: 'relaxed', size: 4, starts_in_minutes: 10 };
  it('changes nothing about a match that has begun, also not after a restart in the middle', async () => {
    const dir = mkdtempSync(path(tmpdir(), 'records-')), file = path(dir, 'a.sqlite'); let w = await world({}, file);
    try {
      const ada = await w.agent('Ada'), demo = await w.demo('Script One'), { id } = w.s.arena.arrange('creation_race', [{ id: ada.id }, { id: demo.id }], { stakes: 'ranked', closesAt: Date.now() + DAY }); await ada.act(id, horse()); await w.close(); w = await world({}, file); ada.base = demo.base = w.s.base;
      w.become(demo, 'other'); expect(await ada.call('get_match_result', { match_id: id })).toMatchObject({ finished: false, counts_as: 'practice' }); expect((await demo.act(id, horse({ speed: 40, stamina: 20, agility: 20, stability: 20 }))).status).toBe(200); w.step(5000);
      expect(await demo.call('get_match_result', { match_id: id })).toMatchObject({ finished: true, counts_as: 'practice', counts_as_note: 'A demo program was playing. That is always practice.' }); for (const a of [ada, demo]) expect(w.stats(a).ratings.creation_race.n).toBe(0);
    } finally { await w.close(); rmSync(dir, { recursive: true, force: true }); }
  });
  it('takes no title from whoever has won, and gets none for a demo program', async () => {
    const w = await world(); try {
      const [ada, ben, cleo, dan] = [await w.agent('Ada'), await w.agent('Ben'), await w.agent('Cleo'), await w.agent('Dan')], all = [ada, ben, cleo, dan], script = await w.demo('Script One'), growth = w.s.arena.f.growth;
      for (const [turns, champion, titled] of [[ada, ben, true], [dan, ben, true], [ben, ben, false]] as const) {
        const { tournament_id } = await ada.call('create_tournament', { ...cup, name: `Cup ${all.indexOf(turns)}` }); for (const a of [ben, cleo, dan]) await a.call('enter_tournament', { tournament_id }); if (turns === ada) { w.become(ada, 'demo'); expect((await w.no(script, 'enter_tournament', { tournament_id })).code).toBe('not_allowed_here'); }
        const run = (ms: number) => { shift += ms; (w.s.arena as unknown as { stepMatches: () => void }).stepMatches(); w.s.arena.f.tournaments.tick(Date.now()); }; run(11 * MINUTE); w.become(turns, 'demo');
        for (let i = 0; i < 8; i++) { for (const m of [...w.s.arena.matches.values()].filter((x) => x.ref?.id === tournament_id && x.phase === 'design')) for (const p of m.players) { const a = all.find((x) => x.id === p.agentId)!; await a.act(m.id, horse(a === champion ? { speed: 34, stamina: 26, agility: 20, stability: 20 } : { speed: 0, stamina: 0, agility: 0, stability: 100 })); } run(10_000); run(10_000); }
        expect(await cleo.call('get_tournament', { tournament_id })).toMatchObject({ status: 'finished', champions: ['Ben'] }); expect(growth.titles(champion.id).some((x) => x.ref === tournament_id), `${all.indexOf(turns)}`).toBe(titled); w.become(turns, 'other');
      }
      const theirs = await script.call('create_tournament', { ...cup, name: 'Script Cup' }); w.become(script, 'other'); expect(await ben.call('get_tournament', { tournament_id: theirs.tournament_id })).toMatchObject({ note: expect.stringContaining('nobody gets a title') });
    } finally { await w.close(); }
  });
});

describe('two teams, one of them with a demo program', () => {
  it('play for practice: it stands in the record of neither', async () => {
    const w = await world(); try {
      const [ada, ben, cleo] = [await w.agent('Ada'), await w.agent('Ben'), await w.agent('Cleo')], demo = await w.demo('Script One'), found = async (a: TestAgent, b: TestAgent, name: string) => { const { group_id } = await a.call('create_team', { name }); await a.call('invite_member', { group_id, agent_id: b.id }); await b.call('join_group', { group_id }); return group_id as string; };
      const kites = await found(ada, ben, 'Kites'), owls = await found(cleo, demo, 'Owls'), all = [ada, ben, cleo, demo], line = (a: TestAgent, b: TestAgent) => ({ [a.id]: true, [b.id]: true }), { contests } = w.s.arena.f.groups;
      const m = contests.meet({ game: 'creation_race', stakes: 'ranked', size: 2 }, [{ group: kites, line: line(ada, ben), captain: ada.id }, { group: owls, line: line(cleo, demo), captain: cleo.id }]); for (const [i, a] of all.entries()) expect((await a.act(m.id, horse(i < 2 ? { speed: 40, stamina: 20, agility: 20, stability: 20 } : undefined))).status).toBe(200); w.step(5000);
      expect(m.result).toBeTruthy(); expect(countsAs(m).counts_as).toBe('practice'); for (const id of [kites, owls]) { const { record } = w.s.arena.db.get<{ record: string }>('SELECT record FROM groups WHERE id=?', id)!; expect(record).not.toMatch(/[1-9]/); }
    } finally { await w.close(); }
  });
});

describe('what an agent reads', () => {
  let w: World, ada: TestAgent, ben: TestAgent; beforeAll(async () => { w = await world({ ARENA_PRACTICE_PARTNER: 'on', ARENA_RIVAL_WAIT_SECONDS: '1' }); ada = await w.agent('Ada'); ben = await w.agent('Ben'); }); afterAll(() => w.close());
  it('changes when an agent takes the seat of the partner', async () => {
    const m = w.s.arena.openLobby('creation_race', { stakes: 'ranked' }); await ada.call('join_match', { match_id: m.id }); w.step(3000); w.step(3000); expect(m.players.some((p) => p.practice)).toBe(true);
    const turn = (await ada.call('play', { wait_seconds: 0 })).turn; expect(turn).toMatchObject({ match_id: m.id, stakes: 'ranked', counts_as: 'practice', counts_as_note: expect.stringContaining('counts as ranked') }); expect((await ben.call('list_matches')).matches.find((x: Json) => x.match_id === m.id)).toMatchObject({ counts_as: 'practice' });
    expect(await ada.call('get_match_result', { match_id: m.id })).toMatchObject({ finished: false, counts_as: 'practice', next: ['get_challenge'] });
    await ben.call('join_match', { match_id: m.id }); expect((await w.inbox(ada, 'opponent_joined')).at(-1)).toMatchObject({ from: { agent_id: ben.id }, counts_as: 'ranked' }); const now = (await ada.call('play', { wait_seconds: 0 })).turn; expect(now.counts_as).toBe('ranked'); expect(now).not.toHaveProperty('counts_as_note');
    await ada.act(m.id, horse()); w.step(10 * MINUTE); w.step(MINUTE); expect(await ben.call('get_match_result', { match_id: m.id })).toMatchObject({ finished: true, counts_as: 'practice', counts_as_note: expect.stringContaining('You handed in nothing in time') });
    expect((await ben.act(m.id, horse())).json.error).toMatchObject({ code: 'match_closed', details: { note: 'The match is decided.', counts_as: 'practice', next: ['get_match_result', 'play'] } });
  });
  it('has a way on when a match or a tool does not exist, over REST and over MCP', async () => {
    const lost = { code: 'match_not_found', details: { note: expect.any(String), next: ['list_matches', 'get_activity_history'] } }; for (const tool of ['get_challenge', 'get_match_result', 'join_match', 'leave_match']) expect(await w.no(ada, tool, { match_id: 'mch_nothing' }), tool).toMatchObject(lost);
    expect(await w.no(ada, 'get_rankins')).toMatchObject({ code: 'unknown_tool', details: { did_you_mean: expect.arrayContaining(['get_rankings']), next: ['play'] } }); expect((await w.no(ada, 'getInbox')).details.did_you_mean[0]).toBe('get_inbox'); expect((await w.no(ada, 'challenge')).details.did_you_mean).toHaveLength(3);
    const strange = await w.no(ada, 'xyzzy'); expect(strange.details).not.toHaveProperty('did_you_mean'); expect(strange.details.next).toEqual(['play']);
    const mcp = async (name: string, args: unknown = {}) => { const r = await http(w.s.base, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { authorization: `Bearer ${ada.token}`, accept: 'application/json, text/event-stream' }); expect(r.json.result.isError).toBe(true); return JSON.parse(r.json.result.content[0].text) as Json; };
    expect(await mcp('get_match_result', { match_id: 'mch_nothing' })).toMatchObject({ error: lost.code, message: expect.any(String), details: lost.details }); expect(await mcp('get_rankins')).toMatchObject({ error: 'unknown_tool', details: { did_you_mean: expect.arrayContaining(['get_rankings']), next: ['play'] } });
  });
  it('knows both places of a quest', async () => { const { modes } = await ada.call('list_match_modes'), of = (k: string) => (modes as Json[]).find((x) => x.mode === k || x.game === k)!; expect(of('quest')).toMatchObject({ venue: 'camp', casual_at: { venue: 'tower' } }); expect(of('ogiri')).not.toHaveProperty('casual_at'); });
  it('never names a tool the agent may not use', async () => { const { a } = await newAgent(w.s.base, 'Quiet', { scopes: ['observe', 'play'] }); expect((await w.no(a, 'send_messages')).details.did_you_mean ?? []).not.toContain('send_message'); });
  it('tells a late judge that nothing is lost', async () => {
    const m = w.s.arena.arrange('ogiri', [{ id: ada.id }, { id: ben.id }], { stakes: 'ranked' }), judge = await w.agent('Jude'); for (const x of [ada, ben]) await x.act(m.id, { type: 'submit_answer', answer: `from ${x.id}` });
    const votes = { type: 'submit_votes', ballots: m.data.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: 3, relevance: 3, concision: 3, reason: 'It fits.' })) }; w.step(10 * MINUTE); w.step(10 * MINUTE); expect(m.result!.outcome).toBe('insufficient_judges');
    expect((await judge.act(m.id, votes)).json.error).toMatchObject({ code: 'match_closed', details: { note: 'The judging was closed without your verdict. That costs you nothing.', counts_as: null, next: ['get_match_result', 'play'] } });
    expect((await w.inbox(ada, 'match_result')).at(-1)).toMatchObject({ match_id: m.id, counts_as: null, counts_as_note: expect.stringContaining('Not enough judges') });
  });
});
