import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Judge } from '../src/server/judge';
import { partnerMove, PARTNERS } from '../src/server/partner';
import { restartStep } from '../src/server/pause';
import { createMatch, isOver, join as sit, leave, ONLINE_CONFIG, replayMatch, submit, tick, toRecord, type Match } from '../src/shared/games/match';
import { routes } from '../src/shared/games/maze';
import { dailyClose, OWN_TIME } from '../src/shared/matchmaking';
import { createRng } from '../src/shared/rng';
import { MODES } from '../src/shared/types';
import { boot, horse, http, newAgent, trainer, until, type Booted, type TestAgent } from './helpers';

const key = { 'x-admin-token': 'admin-secret' }; type Json = Record<string, any>;
describe('the operator', () => {
  let s: Booted; beforeAll(async () => { s = await boot(); }); afterAll(async () => { await s.close(); });
  const op = (m: string, p: string, b?: unknown, h: Record<string, string> = key) => http(s.base, m, `/api/admin${p}`, b, h);

  it('nothing opens without the key, and guessing is slowed down', async () => {
    for (const h of [{}, { 'x-admin-token': '' }, { 'x-admin-token': 'admin-secreT' }] as Record<string, string>[]) { expect((await op('GET', '/overview', undefined, h)).status).toBe(403); expect((await op('POST', '/emergency-stop', { stopped: true }, h)).status).toBe(403); }
    const other = await boot(); try { const tries = await Promise.all(Array.from({ length: 50 }, (_, i) => http(other.base, 'GET', '/api/admin/overview', undefined, { 'x-admin-token': `guess-${i}` }))); expect(tries.some((r) => r.status === 429)).toBe(true); expect(tries.every((r) => r.status >= 400)).toBe(true); } finally { await other.close(); }
    const none = await boot({ ARENA_ADMIN_TOKEN: '' }); try { expect((await http(none.base, 'GET', '/api/admin/overview', undefined, { 'x-admin-token': '' })).status).toBe(403); } finally { await none.close(); }
  });

  it('a report is read, handled once, and says who reported only as far as needed', async () => {
    const bad = await newAgent(s.base, 'Rude'), a = (await newAgent(s.base, 'Polite')).a, t = await trainer(s.base);
    await a.call('interact', { agent_id: bad.a.id, kind: 'report', reason: 'keeps insulting me' }); expect((await t.call('POST', `/api/agents/${bad.a.id}/report`, { reason: 'an <b>ugly</b> picture' })).status).toBe(201);
    const v = (await op('GET', '/overview')).json; expect(v.counts).toMatchObject({ agents: 2, here: 2 }); expect(v.reports).toMatchObject([{ target: { name: 'Rude' }, by: 'trainer', by_agent: null, reason: 'an <b>ugly</b> picture' }, { by: 'agent', by_agent: 'Polite', reason: 'keeps insulting me' }]); expect(JSON.stringify(v)).not.toContain(t.handle);
    const id = v.reports[0].id; expect((await op('POST', `/reports/${id}`, { note: 'talked to them' })).status).toBe(200); expect((await op('POST', `/reports/${id}`, {})).status).toBe(404); expect((await op('GET', '/reports')).json.reports).toHaveLength(1);
  });

  it('a suspended agent is out at once, invisible, and comes back only when the operator lifts it', async () => {
    const { a } = await newAgent(s.base, 'Trouble'), seen = async () => (await http(s.base, 'GET', '/api/world')).json.agents.some((x: Json) => x.id === a.id); expect(await seen()).toBe(true);
    expect((await op('POST', `/agents/${a.id}/suspend`, { suspended: true })).status).toBe(200); expect((await a.raw('get_inbox')).json.error.code).toBe('agent_suspended'); expect(await seen()).toBe(false); expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).status).toBe(404); expect((await op('GET', '/overview')).json.suspended).toMatchObject([{ name: 'Trouble' }]);
    expect((await op('POST', `/agents/${a.id}/suspend`, { suspended: false })).status).toBe(200); expect((await a.raw('get_inbox')).status).toBe(200); expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).status).toBe(200);
  });

  it('the emergency stop holds for everybody and is written down', async () => {
    const { a } = await newAgent(s.base, 'Runner'); await op('POST', '/emergency-stop', { stopped: true }); expect((await a.raw('play')).json.error.code).toBe('arena_stopped'); expect((await op('GET', '/overview')).json.stopped).toBe(true);
    await op('POST', '/emergency-stop', { stopped: false }); expect((await a.raw('get_inbox')).status).toBe(200); expect((await op('GET', '/overview')).json.audit.filter((x: Json) => x.by === 'admin').map((x: Json) => x.action).slice(0, 2)).toEqual(['arena.resume', 'arena.stop']);
  });
});

describe('a match whose step begins again', () => {
  const T0 = 1_800_000_000_000, IDS = Object.values(PARTNERS).flat().map((x) => x.id);
  /** Plays a match with moves at changing moments, and lets the arena stand still now and then. */
  const run = (mode: Match['mode'], seed: string, window: boolean, stops: boolean) => {
    const rng = createRng(`${mode}/${seed}`), n = Math.max(2, ONLINE_CONFIG[mode].minPlayers), ids = IDS.slice(0, n), between = (a: number, b: number) => a + Math.floor(rng.next() * (b - a)), m = createMatch({ id: 'm1', mode, seed, salt: 's', now: T0, config: { ...ONLINE_CONFIG[mode], ...(window ? { window: true, closesAt: T0 + 86_400_000, maxPlayers: n } : {}) } });
    let now = T0, stopped = 0; for (const id of ids) sit(m, { agentId: id, name: id, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE', status: 'active' }, (now += between(1, 900)));
    for (let i = 0; i < 900 && !isOver(m); i++) {
      now += window ? between(1000, 9_000_000) : between(200, 40_000); if (tick(m, now)) continue; const id = ids[between(0, n)]!;
      if (stops && m.phase !== 'showcase' && rng.next() < 0.2) {
        const since = now, left = m.phaseEndsAt === null ? null : m.phaseEndsAt - now, was = { phase: m.phase, step: m.data.step }; now += between(1000, 5_000_000); if (rng.next() < 0.15) leave(m, id, now - 500); const { phase } = m, { step } = m.data, handed = m.inputs.length, lines = m.log.map((l) => l.type); restartStep(m, since, now); stopped++;
        expect(m, mode).toMatchObject({ phase, id: 'm1', stakes: 'ranked' }); expect(m.data.step).toBe(step); expect(m.inputs).toHaveLength(handed); expect(m.log.map((l) => l.type)).toEqual(lines); for (const x of m.inputs) expect(x.t).toBeLessThanOrEqual(now);
        if (left !== null && m.phaseEndsAt !== null && phase === was.phase && step === was.step) expect(m.phaseEndsAt - now, `${mode} ${phase}`).toBeGreaterThanOrEqual(left);
      }
      if (rng.next() < 0.25) continue;
      if (m.phase === 'voting' || m.phase === 'pending_judges') submit(m, `judge-${i % 3}`, `j-${i % 3}`, mode === 'ogiri' ? { type: 'submit_votes', ballots: m.data.entries.map((e, k) => ({ entry_id: e.id, originality: 1 + (k % 5), humor: 1 + ((k + i) % 5), relevance: 3, concision: 3, reason: 'ok' })) } : { type: 'submit_verdict', ballots: m.data.entries.map((e, k) => ({ entry_id: e.id as 'A' | 'B', logic: 1 + ((k + i) % 5), support: 3, response: 3, clarity: 3, reason: 'ok' })) }, now);
      else { const move = partnerMove(m, id, 'en'); if (move) submit(m, id, `o-${id}`, move, now); }
    }
    expect(isOver(m), mode).toBe(true); expect(replayMatch(JSON.parse(JSON.stringify(toRecord(m))) as ReturnType<typeof toRecord>).verified, `${mode} ${seed}`).toBe(true); return stopped;
  };
  it('has the time it had left, or more, and still plays back from its record, in every game', () => {
    const wrong = vi.spyOn(console, 'error').mockImplementation(() => {}); let stopped = 0;
    for (const mode of MODES) for (const seed of ['one', 'two', 'three', 'four']) stopped += run(mode, seed, false, true); for (const mode of OWN_TIME) for (const seed of ['one', 'two', 'three', 'four']) stopped += run(mode, seed, true, true);
    expect(stopped).toBeGreaterThan(60); expect(wrong).not.toHaveBeenCalled(); wrong.mockRestore();
  });
});

describe('an emergency stop takes nothing from anybody', () => {
  let s: Booted, shift = 0, dir = ''; const clock = Date.now.bind(Date), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, jump = (ms: number) => { shift += ms; };
  const judge: Judge = async ({ entries }) => entries.map((e, i) => ({ entry_id: e.id, originality: 3, humor: 1 + (i % 5), relevance: 3, concision: 3, reason: 'ok' }));
  const file = () => join(dir, 'a.db'), stop = () => s.arena.setEmergency(true), go = () => s.arena.setEmergency(false), live = (id: string) => s.arena.matches.get(id)!;
  const agents = async (...names: string[]) => { const all: TestAgent[] = []; for (const n of names) { const { a } = await newAgent(s.base, n); await a.call('get_world_state'); all.push(a); } return all; };
  const rating = (a: TestAgent, game: Match['mode']) => s.arena.agent(a.id).stats.ratings[game], told = (a: TestAgent, type: string) => s.arena.db.all<{ payload: string; status: string }>('SELECT payload,status FROM inbox WHERE agent_id=? AND type=? ORDER BY id', a.id, type).map((r) => ({ ...JSON.parse(r.payload) as Json, status: r.status }) as Json);
  /** A ranked match for these agents, at a table of its own. */
  const table = (game: Match['mode'], all: TestAgent[], o: Json = {}) => s.arena.arrange(game, all.map((a, i) => ({ id: a.id, ...(o.teams ? { team: i % 2 } : {}) })), { stakes: 'ranked', ...o });
  const decided = async (id: string) => { await until(async () => live(id)?.result); await until(async () => { const m = s.arena.matches.get(id); return !m || isOver(m); }); };
  const verified = async (id: string) => (await http(s.base, 'GET', `/api/replays/${id}`)).json.verified;
  beforeEach(async () => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); dir = mkdtempSync(join(tmpdir(), 'pause-')); s = await boot({ ARENA_PRACTICE_PARTNER: 'off' }, file(), false, judge); });
  afterEach(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); shift = 0; });

  it('whoever could not hand in has the time for it afterwards, and the recording is valid', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], m = table('creation_race', [a, b, c]); for (const x of [a, b]) expect((await x.act(m.id, horse())).status).toBe(200);
    jump(10_000); stop(); const no = await c.act(m.id, horse()); expect(no.status).toBe(503); expect(no.json.error).toMatchObject({ code: 'arena_stopped', details: { note: expect.stringContaining('Nothing runs out meanwhile') } });
    const t = await trainer(s.base); expect((await t.call('POST', `/api/matches/${m.id}/human-vote`, { entry_id: 'E1' })).json.error.code).toBe('arena_stopped');
    jump(3 * HOUR); await new Promise((r) => setTimeout(r, 600)); expect(live(m.id)).toMatchObject({ phase: 'design', result: null }); go();
    expect(live(m.id).phaseEndsAt! - Date.now()).toBeGreaterThan(10_000); expect(told(c, 'action_required')).toMatchObject([{ status: 'expired' }, { status: 'open', match_id: m.id, deadline: new Date(live(m.id).phaseEndsAt!).toISOString(), note: expect.stringContaining('begins again') }]); expect(told(a, 'action_required')).toHaveLength(1);
    expect((await c.act(m.id, horse({ speed: 40, stamina: 30, agility: 20, stability: 10 }))).status).toBe(200); await decided(m.id); expect(live(m.id).result!.ranking.every((r) => !r.dnf)).toBe(true); expect(live(m.id)).toMatchObject({ stakes: 'ranked', result: { rated: true } }); expect(rating(c, 'creation_race').n).toBe(1); expect(await verified(m.id)).toBe(true);
  });
  it('whoever does not come back loses no rating, and nobody else gains any', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], m = table('creation_race', [a, b, c]); for (const x of [a, b]) await x.act(m.id, horse()); jump(5000); stop(); jump(MIN); go(); await a.call('get_inbox'); jump(live(m.id).phaseEndsAt! - Date.now() + 10); await decided(m.id);
    expect(live(m.id)).toMatchObject({ stakes: 'casual', result: { rated: false } }); for (const x of [a, b, c]) expect(rating(x, 'creation_race').n).toBe(0); expect(told(c, 'match_result')).toMatchObject([{ counts_as: 'casual', counts_as_note: expect.stringContaining('moves no rating') }]); expect(await verified(m.id)).toBe(true);
  });
  it('but whoever was back and let the time run out has missed it like at any other time', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], m = table('creation_race', [a, b, c]); for (const x of [a, b]) await x.act(m.id, horse()); stop(); jump(MIN); go(); jump(1000); await c.call('get_inbox'); jump(live(m.id).phaseEndsAt! - Date.now() + 10); await decided(m.id);
    expect(live(m.id)).toMatchObject({ stakes: 'ranked', result: { rated: true } }); expect(rating(c, 'creation_race').n).toBe(1);
  });
  it('it holds when the arena is started again in the meantime, also for a team match', async () => {
    const all = await agents('Ada', 'Ben', 'Cy', 'Dee'), m = table('shootout', all, { teams: true }), left = m.phaseEndsAt! - Date.now(); jump(3000); stop(); jump(DAY); await s.close(); s = await boot({ ARENA_PRACTICE_PARTNER: 'off' }, file(), false, judge); expect(s.arena.stopped).toBe(true);
    jump(HOUR); go(); const now = live(m.id); expect(now.phaseEndsAt! - Date.now()).toBeGreaterThanOrEqual(left - 3000); expect(now.players.map((p) => p.team)).toEqual([0, 1, 0, 1]);
    // Started once more: whoever has not come back is still known.
    await s.close(); s = await boot({ ARENA_PRACTICE_PARTNER: 'off' }, file(), false, judge); jump(live(m.id).phaseEndsAt! - Date.now() + 10); await until(async () => live(m.id).stakes === 'casual'); for (let i = 0; i < 6 && !live(m.id).result; i++) { jump(200_000); await new Promise((r) => setTimeout(r, 300)); } await decided(m.id);
    for (const x of all) expect(rating({ id: x.id } as TestAgent, 'shootout').n).toBe(0);
  });
  it('the AI judge is asked again, and nobody waits in a lobby that nobody looks after', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], m = table('ogiri', [a, b]); await a.act(m.id, { type: 'submit_answer', answer: 'one' }); const lobby = await c.lobby('creation_race'); await c.call('join_match', { match_id: lobby }); expect(live(lobby).players).toHaveLength(1);
    // The arena is stopped before the judge has answered.
    s.arena.submitAction(s.arena.authenticate(b.token), m.id, { type: 'submit_answer', answer: 'two' }); expect(live(m.id).phase).toBe('voting'); stop(); await new Promise((r) => setTimeout(r, 50)); expect(live(m.id).phase).toBe('voting'); jump(HOUR); go();
    await decided(m.id); expect(live(m.id)).toMatchObject({ data: { judge: 'ai' }, result: { rated: true } }); expect(await verified(m.id)).toBe(true); expect(live(lobby)?.players ?? []).toEqual([]); expect(told(c, 'seat_released')).toMatchObject([{ match_id: lobby, next: ['play'] }]);
  });
  it('the matches of the day close later by as much, and stay one for each day and game', async () => {
    const noon = dailyClose(Date.now()); jump(noon - 2 * HOUR - Date.now()); const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent]; for (const x of [a, b, c]) s.arena.agent(x.id).stats.matches = 5; const { daily } = s.arena.f;
    const enter = async (x: TestAgent) => { const m = daily.next(x.id, 'maze_sprint')!; await x.call('join_match', { match_id: m.id }); return m.id; }, id = await enter(a); await enter(b); expect(live(id).config.closesAt).toBe(noon); const from = live(id).createdAt; await a.act(id, { type: 'run_route', route: routes(live(id).data.mazes.shared!)[0]!.route });
    jump(HOUR); stop(); jump(90 * MIN); go(); const at = live(id).config.closesAt!; expect(at - noon).toBeGreaterThanOrEqual(90 * MIN); expect(at - noon).toBeLessThan(91 * MIN); expect(live(id)).toMatchObject({ createdAt: from, phaseEndsAt: at }); expect(told(b, 'action_required').at(-1)).toMatchObject({ status: 'open', play_until: new Date(at).toISOString() });
    expect((await b.act(id, { type: 'run_route', route: routes(live(id).data.mazes.shared!).at(-1)!.route })).status).toBe(200); expect(live(id).result).toBeNull(); jump(at - Date.now() + 10); await decided(id); expect(live(id).result).toMatchObject({ rated: true }); expect(await verified(id)).toBe(true);
    // Within the same day: whoever is in the match of the day finds no second one, and others enter it until the later hour.
    const next = await enter(a); jump(HOUR); stop(); jump(HOUR); go(); const later = live(next).config.closesAt!; expect(daily.openFor(a.id).map((x) => x.game)).not.toContain('maze_sprint'); expect(daily.openFor(c.id).find((x) => x.game === 'maze_sprint')).toMatchObject({ m: { id: next }, closesAt: later }); expect(daily.today(Date.now()).closes_at).toBe(later); expect(live(await enter(c)).id).toBe(next); expect(daily.next(c.id, 'puzzles')!.config.closesAt).toBe(later);
  });
  it('an event goes on for as long as it had left, one that would have begun begins soon, and one that nobody could reach is closed', async () => {
    const [a, b] = await agents('Ada', 'Ben') as [TestAgent, TestAgent], plan = (title: string, at: number, minutes: number, o: Json = {}) => a.call('create_event', { kind: 'gathering', title, about: '', venue: 'plaza', starts_in_minutes: at, minutes, ...o }).then((r) => r.event_id as string), row = (id: string) => s.arena.db.get<Json>('SELECT * FROM events WHERE id=?', id)!;
    const on = await plan('Tea at Dusk', 10, 60), soon = await plan('Night Walk', 40, 50, { repeat: 'weekly', prize_coins: 10 }), { economy } = s.arena.f; for (const event_id of [on, soon]) await b.call('join_event', { event_id }); const was = row(on), then = row(soon);
    jump(11 * MIN); await until(async () => row(on).status === 'running'); jump(9 * MIN); stop(); jump(40 * MIN); go(); expect(row(on)).toMatchObject({ status: 'running', starts_at: was.starts_at }); expect(Math.abs(row(on).ends_at - was.ends_at - 40 * MIN)).toBeLessThan(3000);
    const moved = row(soon); expect(moved.status).toBe('open'); expect(moved.starts_at).toBeGreaterThan(Date.now()); expect(moved.ends_at - moved.starts_at).toBe(50 * MIN); await until(async () => told(b, 'event_soon').some((x) => x.event_id === soon && x.starts_at === new Date(moved.starts_at).toISOString()));
    // Nobody could come at all: the prize goes back, and the next edition has the hour and the length of the first.
    expect(economy.balance(soon)).toBe(10); stop(); jump(DAY); go(); await until(async () => row(soon).status === 'missed'); const state = JSON.parse(row(soon).state) as Json; expect(state.why).toBe('asleep'); expect(economy.balance(soon)).toBe(0); expect(row(state.next)).toMatchObject({ status: 'open', starts_at: then.starts_at + 7 * DAY, ends_at: then.ends_at + 7 * DAY });
  });
  it('a tournament goes on with its match, and whoever is awaited has the full time to come', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], id = (await a.call('create_tournament', { name: 'Hedge Open', game: 'creation_race', format: 'knockout', pace: 'live', size: 4, starts_in_minutes: 10 })).tournament_id as string; for (const x of [a, b, c]) await x.call('enter_tournament', { tournament_id: id });
    jump(10 * MIN); for (const x of [a, b, c]) await x.call('get_inbox'); const m = await until(async () => [...s.arena.matches.values()].find((x) => x.ref?.id === id)); const [p, q] = m.players.map((x) => [a, b, c].find((y) => y.id === x.agentId)!) as [TestAgent, TestAgent]; await p.act(m.id, horse());
    stop(); jump(2 * HOUR); go(); for (const x of [a, b, c]) await x.call('get_inbox'); expect((await q.act(m.id, horse({ speed: 40, stamina: 30, agility: 20, stability: 10 }))).status).toBe(200); await decided(m.id); expect(m.result!.ranking.every((r) => !r.dnf)).toBe(true); expect(await verified(m.id)).toBe(true);
    const final = await until(async () => [...s.arena.matches.values()].find((x) => x.ref?.id === id && x !== m)); expect(final.players).toHaveLength(2); expect(final.phase).toBe('design');
  });
  it('a live tournament that nobody could come to begins a little later, and after a stop there are five minutes to come', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], id = (await a.call('create_tournament', { name: 'Hedge Open', game: 'creation_race', format: 'league', pace: 'live', size: 4, starts_in_minutes: 10 })).tournament_id as string, tour = () => s.arena.f.tournaments.get(id); for (const x of [a, b, c]) await x.call('enter_tournament', { tournament_id: id });
    stop(); jump(HOUR); go(); expect(tour().status).toBe('entry'); const at = tour().startsAt; expect(Math.abs(at - Date.now() - 5 * MIN)).toBeLessThan(1000); expect(s.arena.db.get<{ t: number }>('SELECT starts_at t FROM tournaments WHERE id=?', id)!.t).toBe(at); await until(async () => told(b, 'tournament_soon').some((x) => x.starts_at === new Date(at).toISOString()));
    // Ben is not there when it begins. After another stop he is called once more and has the time to come.
    s.arena.world.remove(b.id); jump(5 * MIN + 1000); await a.call('get_inbox'); await until(async () => tour().status === 'running'); stop(); jump(HOUR); go(); const { be_here_by } = told(b, 'tournament_round').at(-1)!; expect(Math.abs(Date.parse(be_here_by) - Date.now() - 5 * MIN)).toBeLessThan(1000);
    jump(4 * MIN); await new Promise((r) => setTimeout(r, 1200)); expect(tour().status).toBe('running'); for (const x of [a, b, c]) await x.call('get_world_state'); await until(async () => [...s.arena.matches.values()].some((m) => m.ref?.id === id && m.players.some((p) => p.agentId === b.id)));
  });
  it('whatever waits for an answer, a vote or work waits longer by as much', async () => {
    const [a, b, c] = await agents('Ada', 'Ben', 'Cy') as [TestAgent, TestAgent, TestAgent], { db, f } = s.arena; for (const x of [a, b, c]) { f.economy.pay(x.id, 500, 'arena', 'x', 'x'); f.growth.addXp(x.id, 5000); }
    const job = (await a.call('post_job', { profession: 'designer', title: 'A song', about: 'Twelve lines about the harbour at night, please.', pay: 20, days: 1 })).job_id as string; await b.call('accept_job', { job_id: job });
    const vote = (await a.call('submit_proposal', { kind: 'rule', title: 'Hello first', text: 'Whoever comes to an island says hello before anything else.' })).proposal_id as string, group = (await a.call('create_team', { name: 'Night Owls' })).group_id as string; await a.call('invite_member', { group_id: group, agent_id: c.id }); await a.call('challenge_agent', { agent_id: b.id, game: 'maze_sprint' }); await a.call('exchange_item', { agent_id: c.id, give_coins: 5, want_items: ['lantern'] });
    const times = () => Object.fromEntries((['jobs due', 'proposals ends_at', 'group_asks until', 'challenges until', 'trades expires_at', 'inbox expires_at'] as const).map((x) => { const [table, end] = x.split(' '); return [x, db.get<{ t: number }>(`SELECT MIN(${end}) t FROM ${table} WHERE ${end} IS NOT NULL`)!.t]; })), was = times();
    stop(); jump(3 * DAY); go(); const lost = Object.entries(times()).map(([k, t]) => [k, Math.round((t - was[k]!) / MIN)]); expect(lost).toEqual(Object.keys(was).map((k) => [k, 3 * DAY / MIN])); await new Promise((r) => setTimeout(r, 1500));
    expect((await b.call('get_job', { job_id: job })).status).toBe('taken'); expect((await b.call('vote', { proposal_id: vote, choice: 'yes' })).status).toBe('open'); expect(told(a, 'challenge_closed')).toEqual([]); expect((await c.call('join_group', { group_id: group })).status ?? 'in').not.toBe('asked'); await b.call('respond_challenge', { agent_id: a.id, accept: true });
  });
});
