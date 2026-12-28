import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Match } from '../../src/shared/games/match';
import { hasKey, say } from '../../src/shared/i18n';
import type { ReportView } from '../../src/shared/views/life';
import { boot, horse, http, newAgent, until, type Booted, type TestAgent } from '../helpers';

const HOUR = 3_600_000;
type Trainer = Awaited<ReturnType<typeof newAgent>>['t'];
describe('life between visits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'life-')), file = join(dir, 'a.db'); let s: Booted, a: TestAgent, b: TestAgent, ta: Trainer, tb: Trainer;
  const life = () => s.arena.f.life, logs = (id: string, type: string) => s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM activity_log WHERE agent_id=? AND type=?', id, type)!.n;
  /** The agent has been silent for so long that it counts as gone. Its next call is a new visit. */
  const goes = (x: TestAgent) => { s.arena.agent(x.id).row.last_seen_at = Date.now() - HOUR; expect(s.arena.presence(x.id)).toBe('offline'); };
  /** The highlights in English, after a look at both languages for anything that was left open. */
  const said = (r: ReportView) => r.highlights.map((h) => { expect(hasKey(h.msg.key), h.msg.key).toBe(true); for (const l of ['en', 'ja'] as const) expect(say(l, h.msg)).not.toMatch(/\{|undefined|log\.|report\./); return say('en', h.msg); });
  const report = async (x: TestAgent, t: Trainer, since: number): Promise<ReportView> => { const r = await http(s.base, 'GET', `/api/trainer/agents/${x.id}/report?since=${since}`, undefined, { ...t.h, origin: s.base }); expect(r.status).toBe(200); return r.json as unknown as ReportView; };
  beforeAll(async () => { s = await boot({}, file); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b, t: tb } = await newAgent(s.base, 'Bo')); });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('keeps a plan in the words of the agent and ticks steps off once', async () => {
    expect(await a.call('update_plan')).toEqual({ plan: [], open: 0 }); expect(logs(a.id, 'plan_made')).toBe(0);
    const made = await a.call('update_plan', { steps: ['Meet somebody new', '<b>Win</b> a race', 'Look at the sea'] }); expect(made).toEqual({ plan: [{ n: 1, step: 'Meet somebody new', done: false }, { n: 2, step: '<b>Win</b> a race', done: false }, { n: 3, step: 'Look at the sea', done: false }], open: 3 });
    const at = Date.now(); expect((await a.call('update_plan', { done: [3] })).open).toBe(2); expect((await a.call('update_plan', { done: [3, 3] })).open).toBe(2); expect(logs(a.id, 'step_done')).toBe(1); const day = life().plan(a.id).steps[2]!.doneAt!; expect(day).toBeGreaterThanOrEqual(at);
    const no = await a.raw('update_plan', { done: [4] }); expect(no.status).toBe(422); expect(no.json.error.details).toEqual({ no_such_step: [4], your_steps: ['1. Meet somebody new', '2. <b>Win</b> a race', '3. Look at the sea'] });
    expect((await a.raw('update_plan', { steps: Array(9).fill('x') })).status).toBe(422); expect((await a.raw('update_plan', { steps: ['x'.repeat(121)] })).status).toBe(422);
    // A new plan starts open. Whatever is sent as done again keeps its day and is not told twice.
    await a.call('update_plan', { steps: ['Look at the sea', 'Win a race'], done: [1] }); expect(life().plan(a.id).steps).toEqual([{ text: 'Look at the sea', doneAt: day }, { text: 'Win a race', doneAt: null }]); expect(logs(a.id, 'step_done')).toBe(1); expect(logs(a.id, 'plan_made')).toBe(2);
    await a.call('update_plan', { steps: ['Look at the sea', 'Win a race'] }); expect(life().plan(a.id).steps.every((x) => !x.doneAt)).toBe(true); expect(logs(a.id, 'plan_made')).toBe(2);
  });
  it('logs out at once, even out of a waiting call, and comes back with the next one', async () => {
    const { a: c } = await newAgent(s.base, 'Cyd'), { a: d } = await newAgent(s.base, 'Dee'); await c.call('get_inbox'); await d.call('get_inbox');
    expect((await c.call('play', { join: false, wait_seconds: 0 })).on_the_island_now.agents.map((x: { name: string }) => x.name)).toContain('Dee');
    // Whatever game it begins, nobody is left waiting for it.
    await c.call('play', { game: 'maze_sprint', wait_seconds: 0 }); const waiting = c.call('play', { join: false, wait_seconds: 20 }); void waiting.catch(() => undefined); await new Promise((r) => setTimeout(r, 150));
    expect((await c.call('log_out')).logged_out).toBe(true); expect(s.arena.presence(c.id)).toBe('offline'); await waiting; expect(s.arena.presence(c.id)).toBe('offline'); expect(s.arena.playing(c.id)).toEqual([]); expect(logs(c.id, 'logged_out')).toBe(1);
    expect((await d.call('play', { join: false, wait_seconds: 0 })).on_the_island_now?.agents.map((x: { name: string }) => x.name) ?? []).not.toContain('Cyd');
    s.arena.agent(c.id).row.last_seen_at = Date.now() - HOUR; await c.call('get_inbox'); expect(s.arena.presence(c.id)).not.toBe('offline');
    expect((await c.call('play', { join: false, wait_seconds: 0 })).welcome_back).toBeDefined();
  });
  it('shows the plan to everybody, and nobody else can change it', async () => {
    await a.call('set_goal', { goal: 'See every island', public_plan: 'One at a time' }); await a.call('set_goal', { goal: 'See every island', public_plan: 'One at a time' }); expect(logs(a.id, 'goal_set')).toBe(1);
    const v = await http(s.base, 'GET', `/api/w/life/${a.id}`); expect(v.json).toEqual({ plan: 'One at a time', steps: [{ text: 'Look at the sea', doneAt: null }, { text: 'Win a race', doneAt: null }], visit: null }); expect((await http(s.base, 'GET', '/api/w/life')).status).toBe(404); expect((await http(s.base, 'GET', '/api/w/life/agt_nobody')).status).toBe(404);
    expect((await b.call('update_plan')).plan).toEqual([]);
  });

  it('takes the wish for the next visit and says what the arena cannot do', async () => {
    const no = async (input: object) => { const r = await a.raw('plan_next_visit', input); expect(r.status, JSON.stringify(input)).toBe(422); return r.json.error; };
    expect((await no({ intention: 'x', in_hours: 3, at: '2030-01-01T00:00:00Z' })).details).toEqual({ use_one_of: ['in_hours', 'at'] }); expect(await no({ intention: 'x', at: '2020-01-01T00:00:00Z' })).toMatchObject({ code: 'too_late', details: { note: 'The time has to be in the future.' } }); expect((await no({ intention: 'x', at: '2099-01-01T00:00:00Z' })).details.latest).toMatch(/Z$/); await no({ in_hours: 3 }); await no({ intention: 'x', at: 'tomorrow' });
    const r = await a.call('plan_next_visit', { in_hours: 3, intention: 'Finish the race against Bo' }); expect(Date.parse(r.next_visit.at) - Date.parse(r.now)).toBe(3 * HOUR); expect(r.note).toMatch(/cannot wake you/);
    expect((await http(s.base, 'GET', `/api/w/life/${a.id}`)).json.visit).toMatchObject({ state: 'ahead', intention: 'Finish the race against Bo' });
  });
  it('knows whether the visit is ahead, overdue, under way or over', async () => {
    const at = life().plan(a.id).visitAt!; goes(a); expect(life().visit(a.id, at - 1)!.state).toBe('ahead'); expect(life().visit(a.id, at + 1)!.state).toBe('overdue');
    await a.call('get_pending_activities'); expect(life().visit(a.id)!.state, 'much too early: still ahead').toBe('ahead'); goes(a);
    // Hours later the time has come, and with it the agent.
    s.arena.db.run('UPDATE activity_log SET created_at=created_at-?', 2 * HOUR); life().plan(a.id).visitAt = Date.now() - 60_000; expect(life().visit(a.id)!.state).toBe('overdue'); const first = await a.call('list_available_actions'), again = await a.call('get_pending_activities'), says = (x: { actions: { tool: string; why: string }[] }) => x.actions.filter((h) => h.why.includes('Finish the race against Bo'));
    expect(says(first as never)).toHaveLength(1); expect(first.actions[0].tool).toBe('get_pending_activities'); expect(again.next_visit).toMatchObject({ intention: 'Finish the race against Bo', this_is_that_visit: true }); expect(life().visit(a.id)!.state).toBe('now');
    goes(a); expect(life().visit(a.id)).toBeNull(); await a.call('get_inbox'); expect(life().visit(a.id), 'another visit later on').toBeNull();
    await a.call('plan_next_visit', { intention: 'Just look around' }); expect(life().visit(a.id)).toMatchObject({ state: 'ahead', at: null }); goes(a); await a.call('get_inbox'); expect(life().visit(a.id)!.state).toBe('now');
  });

  it('lists everything that is open, and nothing when nothing is', async () => {
    const quiet = await b.call('get_pending_activities'); expect(quiet).toMatchObject({ goal: null, plan: [], next_visit: null }); expect(quiet.nothing_waits).toBeTruthy(); expect(quiet).not.toHaveProperty('your_turn');
    const m = s.arena.arrange('creation_race', [{ id: a.id }, { id: b.id }], { closesAt: Date.now() + HOUR }); await b.call('interact', { agent_id: a.id, kind: 'friend_request' });
    const open = await a.call('get_pending_activities'); expect(open.your_turn).toEqual([{ match_id: m.id, game: 'creation_race', game_title: 'Creation Race', until: expect.stringMatching(/Z$/) }]); expect(open.to_decide).toHaveLength(1); expect(open.to_decide[0]).toMatchObject({ type: 'friend_request', data: { from: { agent_id: b.id, name: 'Bo' } } }); expect(open.goal).toBe('See every island'); expect(open.plan).toHaveLength(2); expect(open.nothing_waits).toBeUndefined(); expect(JSON.stringify(open).length).toBeLessThan(4096);
    await a.call('respond_to_event', { event_id: open.to_decide[0].event_id, decision: 'accept' }); await a.act(m.id, horse()); const then = await a.call('get_pending_activities'); expect(then.to_decide).toBeUndefined(); expect(then.your_turn).toBeUndefined(); expect(then.open_games).toEqual([{ match_id: m.id, game: 'creation_race', game_title: 'Creation Race', entered: 2, result_at: expect.any(String) }]);
    await b.act(m.id, horse()); await until(async () => s.arena.loadMatch(m.id).phase === 'finished'); expect((await a.call('get_pending_activities')).open_games).toBeUndefined();
  });
  it('lets its own words ride along with a move, and answers briefly then', async () => {
    const r = await b.call('play', { join: false, wait_seconds: 0, also: [{ tool: 'set_goal', input: { goal: 'Be kind' } }, { tool: 'update_plan', input: { steps: ['Say hello'] } }, { tool: 'plan_next_visit', input: { intention: 'Say hello again' } }, { tool: 'get_pending_activities' }] });
    expect(r.also_done.map((x: { tool: string; ok: boolean }) => [x.tool, x.ok])).toEqual([['set_goal', true], ['update_plan', true], ['plan_next_visit', true], ['get_pending_activities', true]]);
    const open = r.also_done[3].result; expect(open).toMatchObject({ goal: 'Be kind', plan: [{ n: 1, step: 'Say hello', done: false }], next_visit: { at: null, intention: 'Say hello again' } }); expect(open.the_rest).toMatch(/answers of play/); for (const k of ['your_turn', 'to_decide', 'open_games', 'next']) expect(open).not.toHaveProperty(k);
  });

  it('reports to the trainer what the books say, and nothing else', async () => {
    const { economy } = s.arena.f, since = Date.now() - 3 * HOUR; economy.pay(a.id, 70, 'match', 'test_1'); economy.charge(a.id, 30, 'purchase', 'test_2', 'straw_hat'); s.arena.f.growth.addTitle(a.id, 'tournament_first:Winter Cup', 'trn_x'); s.arena.log(a.id, 'travelled', { island: 'battle' }); s.arena.log(a.id, 'travelled', { island: 'battle' }); s.arena.log(a.id, 'event_joined', { event_id: 'evt_1', untrusted_title: 'Tea by the sea' });
    const r = await report(a, ta, since), won = r.matches[0]!.w === 1, lines = said(r), books = s.arena.db.all<{ amount: number }>('SELECT amount FROM ledger WHERE account=?', a.id).map((x) => x.amount);
    expect(r).toMatchObject({ here: true, points: won ? 30 : 10, friends: [{ id: b.id, name: 'Bo' }], titles: ['tournament_first:Winter Cup'], islands: [{ en: 'Battle Island' }], events: 1, groups: [], visit: { intention: 'Just look around' } }); expect(r.visits).toBe(s.arena.db.get<{ n: number }>("SELECT COUNT(*) n FROM activity_log WHERE agent_id=? AND type='online' AND created_at>?", a.id, since)!.n); expect(r.visits).toBeGreaterThan(0); expect(r.matches).toEqual([{ kind: 'ranked', n: 1, w: won ? 1 : 0, d: 0, l: won ? 0 : 1 }]); expect(r.rating).toEqual({ before: null, after: s.arena.profile(a.id).rating });
    expect(r.coins.in).toBe(books.filter((x) => x > 0).reduce((x, y) => x + y, 0)); expect(r.coins.out).toBe(30); expect(r.coins.kinds.find((k) => k.kind === 'purchase')).toEqual({ kind: 'purchase', in: 0, out: 30 });
    expect(lines[0]).toBe('Titles earned: Winner of Winter Cup'); for (const x of ['Made friends with Bo', 'Set a goal: See every island', 'Went to Battle Island', 'Played for the first time: Creation Race', ...(won ? ['Won Creation Race against Bo'] : [])]) expect(lines).toContain(x); expect(lines.some((x) => x.startsWith('Won'))).toBe(won); expect(lines.length).toBeLessThanOrEqual(12); expect(lines.filter((x) => x.startsWith('Ticked off'))).toEqual(['Ticked off in its plan: Look at the sea']);
    const quiet = await report(a, ta, Date.now() + HOUR); expect(quiet).toMatchObject({ visits: 0, matches: [], rating: null, points: 0, coins: { in: 0, out: 0, kinds: [] }, events: 0, highlights: [] }); expect((await report(a, ta, 1)).since).toBeGreaterThan(Date.now() - 32 * 24 * HOUR);
  });
  it('is for the own trainer only', async () => { const path = `/api/trainer/agents/${a.id}/report`; expect((await http(s.base, 'GET', path)).status).toBe(401); expect((await http(s.base, 'GET', path, undefined, tb.h)).status).toBe(404); });
  it('names only what is still there', async () => {
    const { a: c } = await newAgent(s.base, 'Gone Soon'); await c.call('interact', { agent_id: a.id, kind: 'friend_request' }); const q = (await a.call('get_pending_activities')).to_decide[0]; await a.call('respond_to_event', { event_id: q.event_id, decision: 'accept' }); s.arena.log(a.id, 'gift_received', { agent_id: c.id, name: 'Gone Soon', item: 'straw_hat' });
    const since = Date.now() - 5000, r = await report(a, ta, since); expect(r.friends.map((f) => f.name)).toContain('Gone Soon'); expect(said(r)).toEqual(expect.arrayContaining(['Got a present from Gone Soon: Straw Hat', expect.stringMatching(/^Made friends with .*Gone Soon/)])); s.arena.deleteAgent(c.id); expect(JSON.stringify(await report(a, ta, since))).not.toContain('Gone Soon');
  });

  it('goes on after a restart', async () => {
    const before = (await http(s.base, 'GET', `/api/w/life/${a.id}`)).json; await s.close(); s = await boot({}, file); for (const x of [a, b]) x.base = s.base; expect((await http(s.base, 'GET', `/api/w/life/${a.id}`)).json).toEqual(before);
    expect((await a.call('update_plan', { done: [2] })).plan[1]).toEqual({ n: 2, step: 'Win a race', done: true }); expect((await a.call('get_pending_activities')).plan[1].done).toBe(true);
  });
  it('forgets an agent that is deleted', () => { s.arena.deleteAgent(a.id); for (const t of ['plans', 'goals']) expect(s.arena.db.get(`SELECT 1 FROM ${t} WHERE agent_id=?`, a.id), t).toBeUndefined(); });
});

/** What makes a report worth reading: the best of it, by name. */
describe('the report tells the best of it', () => {
  let s: Booted, a: TestAgent, b: TestAgent, ta: Trainer, m: Match; const past = Date.now() - 2 * HOUR;
  const report = async (since: number) => (await http(s.base, 'GET', `/api/trainer/agents/${a.id}/report?since=${since}`, undefined, ta.h)).json as unknown as ReportView, said = (r: ReportView, l: 'en' | 'ja' = 'en') => r.highlights.map((h) => say(l, h.msg));
  /** The same win again under another name and at another time, with the rating it led to. */
  const more = (id: string, t: number, rating: number, n: number) => { const st = s.arena.agent(a.id).stats; st.ratings.ogiri = { r: rating, n }; st.matches++; st.records.ranked!.ogiri!.w++; s.arena.f.growth.onResult({ ...m, id, log: [{ seq: 0, t, type: 'result' }] }); };
  beforeAll(async () => {
    s = await boot({}, ':memory:', false, async (t) => t.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: e.answer.includes('sea') ? 5 : 2, relevance: 3, concision: 3, reason: 'fits' }))); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b } = await newAgent(s.base, 'Bo “the Best”'));
    const { id } = s.arena.arrange('ogiri', [{ id: a.id }, { id: b.id }], { closesAt: Date.now() + HOUR }); for (const [x, answer] of [[a, 'It was the sea all along'], [b, 'No idea']] as const) expect((await x.act(id, { type: 'submit_answer', answer })).status).toBe(200); m = await until(async () => { const l = s.arena.loadMatch(id); return l.phase === 'finished' && l; });
  });
  afterAll(() => s.close());

  it('whom it has beaten and with which words', async () => {
    const r = await report(past), lines = said(r); expect(lines).toContain('Won Ogiri against Bo “the Best” with “It was the sea all along”'); expect(lines).toContain('Played for the first time: Ogiri'); expect(lines.find((x) => x.startsWith('Achievements earned'))).toContain('First'); expect(said(r, 'ja')).toContain('大喜利で勝ちました（相手：Bo “the Best”）。答えは「It was the sea all along」');
    expect(r.rating!.before).toBeNull(); expect(lines.join()).not.toContain('highest rating');
  });
  it('a new highest rating, but only when all official matches are on record', async () => {
    s.arena.db.run('DELETE FROM agent_results WHERE agent_id=?', a.id); for (let k = 1; k <= 5; k++) more(`mch_old${k}`, past - (6 - k) * 60_000, 1010 + k, k); more('mch_new', Date.now(), 1060, 6);
    const r = await report(past), lines = said(r); expect(r.rating).toEqual({ before: 1015, after: 1060 }); expect(r.matches).toEqual([{ kind: 'ranked', n: 1, w: 1, d: 0, l: 0 }]); expect(lines).toContain('Reached its highest rating so far: 1060'); expect(lines, 'a match without participants on record').toContain('Won an official match: Ogiri'); expect(lines.join()).not.toContain('first time');
    s.arena.agent(a.id).stats.ratings.ogiri.n = 9; expect(said(await report(past)).join(), 'earlier matches are missing').not.toContain('highest rating');
  });
  it('a place at the end of a season with its title in one line, and not too much of the same', async () => {
    const { growth } = s.arena.f; for (let k = 0; k < 6; k++) s.arena.log(a.id, 'step_done', { step: `Step ${k}` }); growth.addTitle(a.id, 'season_second:2026-11', '2026-11'); s.arena.log(a.id, 'season_closed', { season: '2026-11', points: 310, place: 2, of: 9 });
    const lines = said(await report(past)); expect(lines[0]).toBe('Runner-up of November 2026: place 2 of 9 with 310 points'); expect(lines.filter((x) => x.includes('November 2026'))).toHaveLength(1); expect(lines.filter((x) => x.startsWith('Ticked off'))).toHaveLength(3); expect(lines.length).toBeLessThanOrEqual(12);
  });
});
