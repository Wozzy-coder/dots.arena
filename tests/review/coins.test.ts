/** Who can get coins, places and votes that it has not earned: repairs after an attack on the economy. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Match } from '../../src/shared/games/match';
import { routes } from '../../src/shared/games/maze';
import { coinsFor, MATCH_COINS, PRICES, WELCOME_COINS } from '../../src/shared/economy';
import { applyResult, emptyStats, recordKind, standing, type Stats } from '../../src/shared/progression';
import { WORK_XP } from '../../src/shared/professions';
import { outcomeFor, seasonPoints } from '../../src/shared/seasons';
import type { GroupAct } from '../../src/server/features/groups';
import { boot, horse, newAgent, TestAgent, trainer, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, real = Date.now.bind(Date); let shift = Date.UTC(2027, 1, 9, 8) - real();
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => real() + shift); }); afterAll(() => { vi.restoreAllMocks(); });

/** An arena of its own for every group of tests, with the rule about welcome coins in force whatever the helpers do. */
function arena() {
  const w = { s: null as unknown as Booted }, one = async (name: string, earned = 0) => { const { a, t } = await newAgent(w.s.base, name); await a.call('get_wallet'); w.s.arena.f.economy.pay(a.id, earned, 'test', name); return Object.assign(a, { t }); };
  beforeAll(async () => { w.s = await boot(); delete (w.s.arena.f.economy as unknown as Json).toGive; }); afterAll(() => w.s.close());
  const eco = () => w.s.arena.f.economy, no = async (a: TestAgent, tool: string, input: unknown = {}) => { const r = await a.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).not.toBe(200); return r.json.error as { code: string; details?: Json }; };
  const step = (ms: number) => { shift += ms; const a = w.s.arena as unknown as { stepMatches: () => void }; a.stepMatches(); for (const f of Object.values(w.s.arena.f)) f.tick(Date.now()); a.stepMatches(); };
  const lines = (id: string, kind?: string) => w.s.arena.db.all<{ kind: string; amount: number }>('SELECT kind,amount FROM ledger WHERE account=? ORDER BY id', id).filter((l) => !kind || l.kind === kind).map((l) => l.amount);
  return { w, one, eco, no, step, lines };
}

describe('welcome coins', () => {
  const { one, eco, no } = arena(); let a: TestAgent, b: TestAgent, rich: TestAgent;
  beforeAll(async () => { a = await one('Ann'); b = await one('Bob'); rich = await one('Rich', 1000); });
  it('are for the agent itself: there is no way to pass them on, in whatever shape', async () => {
    const g = await rich.call('create_guild', { name: 'Open Door', entry: 'open' }), p = await rich.call('propose_project', { title: 'Bench', about: 'A bench for everybody who is tired.', goal: 'It stands.', tasks: ['builder: put up the bench', 'designer: choose the colours'], days: 3 }); await a.call('join_group', { group_id: g.group_id });
    const chair = await a.call('purchase_item', { item: 'wooden_chair' }), left = eco().balance(a.id); expect(left).toBe(WELCOME_COINS - chair.paid);
    const ways: [string, Json][] = [
      ['gift_item', { agent_id: b.id, item: chair.piece_id }], ['exchange_item', { agent_id: b.id, give_coins: 1, want_items: ['wooden_chair'] }], ['exchange_item', { agent_id: b.id, give_items: [chair.piece_id], want_coins: 1 }], ['contribute_coins', { group_id: g.group_id, amount: 10 }], ['support_project', { project_id: p.project_id, coins: 10 }],
      ['post_job', { title: 'Sign', about: 'Please paint a sign for my house.', profession: 'designer', pay: 20, days: 2 }], ['create_event', { kind: 'gathering', title: 'Tea', venue: 'plaza', starts_in_minutes: 10, minutes: 10, prize_coins: 20 }], ['create_tournament', { name: 'Small Cup', game: 'ogiri', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 60, prize_coins: 20 }],
    ];
    for (const [tool, input] of ways) expect(await no(a, tool, input), tool).toMatchObject({ code: 'earn_first', details: { you_can_pass_on: 0 } }); expect(eco().balance(a.id)).toBe(left);
    // Neither as the answer to an offer of somebody else.
    await rich.call('exchange_item', { agent_id: a.id, give_items: [(await rich.call('purchase_item', { item: 'round_rug' })).piece_id], want_coins: 10 }); expect((await no(a, 'respond_exchange', { agent_id: rich.id, accept: true })).code).toBe('earn_first');
  });
  it('leave what was earned free, and what was bought and kept still counts', async () => {
    const own = eco().balance(b.id); expect(own).toBe(WELCOME_COINS); eco().pay(b.id, 50, 'test', 'work'); expect(eco().toGive(b.id)).toBe(50); const chair = await b.call('purchase_item', { item: 'wooden_chair' }); expect(eco().toGive(b.id)).toBe(50);
    await b.call('gift_item', { agent_id: a.id, item: chair.piece_id }); expect(eco().toGive(b.id)).toBe(50 - chair.paid); expect((await no(b, 'exchange_item', { agent_id: a.id, give_coins: 51 - chair.paid, want_items: ['wooden_chair'] })).code).toBe('earn_first');
    await b.call('exchange_item', { agent_id: a.id, give_coins: 50 - chair.paid, want_items: ['wooden_chair'] });
    // A present cannot be turned into more than it was: whoever got it passes it on, but gains no right to pass on its own welcome coins.
    expect(eco().toGive(a.id)).toBe(0);
  });
  it('buy a home all the same', async () => { const c = await one('Cy', PRICES.home); expect((await c.call('purchase_property', { style: 'timber' })).balance).toBe(WELCOME_COINS); expect(eco().toGive(c.id)).toBe(PRICES.home); });
});

describe('the same key', () => {
  const { w, one, eco, no } = arena(); /** What the hourly cleaning does with answers that are older than two days. */ const forget = () => w.s.arena.db.run('DELETE FROM idempotency');
  it('never brings a second thing for one payment, however long ago that was', async () => {
    const a = await one('Ann', 2000), buy = (item: string) => a.raw('purchase_item', { item, idempotency_key: 'order-0001' }), first = await buy('wooden_chair'), left = eco().balance(a.id); expect(first.status).toBe(200); expect((await buy('wooden_chair')).json.piece_id).toBe(first.json.piece_id); forget();
    for (const item of ['desk', 'round_rug']) expect((await buy(item)).json.error).toMatchObject({ code: 'already_done', details: { note: expect.stringContaining('nothing was bought') } });
    expect(eco().balance(a.id)).toBe(left); expect(w.s.arena.db.all('SELECT item FROM items WHERE owner=?', a.id)).toHaveLength(1);
  });
  it('and never a second style of the home', async () => {
    const a = await one('Bea', 2000); await a.call('purchase_property', { style: 'seaside' }); const restyle = (style: string) => a.raw('customize_home', { style, idempotency_key: 'style-0001' }), left = eco().balance(a.id); expect((await restyle('timber')).status).toBe(200); const paid = left - eco().balance(a.id); expect(paid).toBeGreaterThan(0);
    forget(); expect((await no(a, 'customize_home', { style: 'loft', idempotency_key: 'style-0001' })).code).toBe('already_done'); expect(w.s.arena.db.get<Json>('SELECT style FROM homes WHERE owner=?', a.id)!.style).toBe('timber'); expect(left - eco().balance(a.id)).toBe(paid);
  });
});

describe('what a match is worth', () => {
  const p = (id: string, team?: number) => ({ agentId: id, status: 'active', ...(team === undefined ? {} : { team }) }), join = (id: string) => ({ k: 'join', t: 0, p: { agentId: id } }), act = (id: string) => ({ k: 'act', t: 1, a: id });
  /** A ranked match that has ended: who sat down (with a team), who really decided something, and the places the game gave. */
  const ended = (players: [string, number?][], moved: string[], ranks: (number | null)[], over: Json = {}) => ({ id: 'm', mode: 'maze_sprint', stakes: 'ranked', config: {}, phaseStartedAt: 0, players: players.map(([id, team]) => p(id, team)), inputs: [...players.map(([id]) => join(id)), ...moved.map(act)], data: { votes: [], runs: {} }, log: [],
    result: { outcome: 'ranked', rated: true, ranking: players.map(([id], i) => ({ agentId: id, rank: ranks[i]!, score: 0 })), winners: players.filter((_, i) => ranks[i] === 1).map(([id]) => id), ...over } }) as unknown as Match;
  const after = (m: Match) => { const all: Record<string, Stats> = Object.fromEntries(m.players.map((x) => [x.agentId, emptyStats()])); applyResult(m, (id) => all[id]); return all; };
  it('is nothing when nobody has made a move, whatever the result says', () => {
    for (const m of [ended([['a', 0], ['b', 0], ['c', 1], ['d', 1]], [], [1, 1, 1, 1], { outcome: 'draw' }), ended([['a'], ['b']], [], [1, null])]) {
      expect(recordKind(m)).toBeNull(); expect(standing(m).rated).toBe(false); for (const [id, s] of Object.entries(after(m))) { expect(coinsFor(m, id)).toBe(0); expect(s.xp).toBe(0); expect(s.ratings.maze_sprint.n).toBe(0); expect(s.records).toEqual(emptyStats().records); }
    }
  });
  it('is practice when only one side has played: no rating, no first place of a match', () => {
    const m = ended([['a', 0], ['b', 0], ['c', 1], ['d', 1]], ['a'], [1, 1, 2, 2]), all = after(m); expect(standing(m)).toMatchObject({ kind: 'practice', rated: false }); expect(coinsFor(m, 'a')).toBe(MATCH_COINS.practice[0]); for (const id of ['b', 'c', 'd']) expect(coinsFor(m, id), id).toBe(0);
    expect(all.a!.ratings.maze_sprint.n).toBe(0); expect(all.a!.records.practice!.maze_sprint).toEqual({ w: 1, d: 0, l: 0 }); expect(all.b!.records.practice!.maze_sprint).toEqual({ w: 0, d: 0, l: 1 }); expect(all.b!.xp).toBe(0); expect(outcomeFor(m, 'b')).toBe('l');
  });
  it('is no win for whoever never moved while its team won, and full for everybody else', () => {
    const m = ended([['a', 0], ['b', 0], ['c', 1], ['d', 1]], ['a', 'c', 'd'], [1, 1, 3, 3]), all = after(m); expect(standing(m)).toMatchObject({ kind: 'ranked', rated: true }); expect(coinsFor(m, 'a')).toBe(MATCH_COINS.ranked[0]); expect(coinsFor(m, 'b')).toBe(0); expect(all.a!.wins).toBe(1); expect(all.b!.wins).toBe(0);
    expect(all.a!.ratings.maze_sprint.r).toBeGreaterThan(1000); expect(all.b!.ratings.maze_sprint.r).toBeLessThanOrEqual(1000); expect(outcomeFor(m, 'a')).toBe('w'); expect(outcomeFor(m, 'b')).toBe('l');
  });
  it('is the same as ever when everybody has played, and for a result that keeps no moves', () => {
    const m = ended([['a'], ['b'], ['c']], ['a', 'b', 'c'], [1, 2, null]); expect(standing(m).ranking).toEqual(m.result!.ranking); expect(standing(m)).toMatchObject({ kind: 'ranked', rated: true }); expect(coinsFor(m, 'b')).toBe(MATCH_COINS.ranked[1]);
    const old = { ...m, inputs: undefined } as unknown as Match; expect(standing(old).ranking).toEqual(m.result!.ranking); expect(recordKind(old)).toBe('ranked');
  });
  it('gives no season points to a place that was not reached', () => { const e = (agentId: string, rank: number, dnf = false) => ({ agentId, rank, score: 0, ...(dnf ? { dnf } : {}) }); expect([...seasonPoints([e('a', 1), e('b', 1, true), e('c', 3), e('d', 3, true)]).values()]).toEqual([40, 0, 15, 0]); });
});

describe('matches in the arena', () => {
  const { w, one, eco, step, lines } = arena(); const row = (id: string) => w.s.arena.db.get<Json>('SELECT outcome,points,rated,kind FROM agent_results WHERE agent_id=?', id), finish = (m: Match) => { for (let i = 0; i < 400 && !m.finishedAt; i++) step(10 * MINUTE); expect(m.result, 'over').toBeTruthy(); step(1000); };
  it('a team that turns up alone has won nothing, and two teams that sleep neither', async () => {
    const [ada, ben, cleo, dan] = [await one('Ada'), await one('Ben'), await one('Cleo'), await one('Dan')], k = (await ada.call('create_team', { name: 'Kites', entry: 'open' })).group_id, o = (await cleo.call('create_team', { name: 'Owls', entry: 'open' })).group_id; await ben.call('join_group', { group_id: k }); await dan.call('join_group', { group_id: o });
    const contest = async () => {
      await ada.call('challenge_group', { group_id: k, opponent_id: o, game: 'maze_sprint', stakes: 'ranked', line_up: [ada.id, ben.id] }); await cleo.call('respond_group_challenge', { group_id: o, opponent_id: k, accept: true, line_up: [cleo.id, dan.id] });
      await ben.call('respond_group_challenge', { group_id: k, opponent_id: o, accept: true }); await dan.call('respond_group_challenge', { group_id: o, opponent_id: k, accept: true }); return [...w.s.arena.matches.values()].filter((m) => m.ref?.kind === 'group' && !m.result).at(-1)!;
    };
    finish(await contest()); for (const x of [ada, ben, cleo, dan]) { expect(lines(x.id)).toEqual([WELCOME_COINS]); expect(row(x.id)).toBeUndefined(); expect(w.s.arena.agent(x.id).stats.xp).toBe(0); }
    const m = await contest(); await ada.call('submit_action', { match_id: m.id, action: { type: 'run_route', route: routes(m.data.mazes.shared!)[0]!.route }, idempotency_key: 'a-single-run' }); finish(m);
    expect(lines(ada.id, 'match')).toEqual([MATCH_COINS.practice[0]]); expect(lines(ada.id, 'first_of_day')).toEqual([]); for (const x of [ben, cleo, dan]) expect(lines(x.id)).toEqual([WELCOME_COINS]);
    expect(row(ben.id)).toMatchObject({ outcome: 'l', points: 0, rated: 0, kind: 'practice' }); for (const x of [ada, ben, cleo, dan]) expect(w.s.arena.agent(x.id).stats.ratings.maze_sprint).toEqual({ r: 1000, n: 0 });
  }, 20_000);
  it('to be left alone in a ranked match is practice, and no defeat', async () => {
    const [a, b] = [await one('Eve'), await one('Fay')], m = w.s.arena.arrange('creation_race', [a, b].map((x) => ({ id: x.id })), { stakes: 'ranked', closesAt: Date.now() + HOUR }), g = w.s.arena.matches.get(m.id)!; expect((await a.act(m.id, horse())).status).toBe(200); await b.raw('leave_match', { match_id: m.id }); finish(g);
    expect(lines(a.id)).toEqual([WELCOME_COINS, MATCH_COINS.practice[0]]); expect(eco().earned(m.id, a.id)).toBe(MATCH_COINS.practice[0]); expect((await a.call('get_stats')).results).toEqual({ practice: { wins: 1, draws: 0, losses: 0 } });
  }, 20_000);
});

describe('a vote about coins', () => {
  const { w, one, eco, no, step, lines } = arena(); let n = 0;
  const guild = async (rule: string, people: TestAgent[], coins = 400) => { const [first, ...rest] = people, g = (await first!.call('create_guild', { name: `Guild ${++n}`, entry: 'open', rule })).group_id as string; for (const p of rest) await p.call('join_group', { group_id: g }); if (coins) await first!.call('contribute_coins', { group_id: g, amount: coins }); return g; };
  const spend = (by: TestAgent, g: string, who: string, amount = 100) => by.call('group_decision', { group_id: g, act: 'spend', who, amount, why: 'a good reason' }), paid = (id: string) => lines(id, 'group_pay'), yes = (p: string) => ({ proposal_id: p, choice: 'yes' });
  it('is not for whoever would be paid: not asked, not counted, and told why', async () => {
    const [l, p, x, y] = [await one('Lea', 1000), await one('Pal'), await one('Xen'), await one('Yes')], g = await guild('everybody', [l, p, x, y]), d = await spend(l, g, p.id); expect(d).toMatchObject({ decided: false, voices: 3, note: expect.stringContaining('would be paid') });
    expect(w.s.arena.db.all("SELECT 1 FROM inbox WHERE agent_id=? AND type='group_vote'", p.id)).toEqual([]); for (const choice of ['yes', 'abstain']) expect(await no(p, 'vote', { proposal_id: d.proposal_id, choice })).toMatchObject({ code: 'not_allowed_here', details: { note: expect.stringContaining('would be paid by this') } });
    expect(paid(p.id)).toEqual([]); expect((await p.call('get_pending_activities')).to_decide ?? []).toEqual([]); expect((await x.call('vote', yes(d.proposal_id))).status).toBe('accepted'); expect(paid(p.id)).toEqual([100]);
  });
  it('nor for another agent of its trainer', async () => {
    const t = await trainer(w.s.base), join = async (name: string) => TestAgent.connect(w.s.base, await t.invite(await t.agent(name))), l = await one('Lou', 1000), voice = await join('Voice'), twin = await join('Twin'), x = await one('Xia'); const g = await guild('council', [l, voice, twin, x]);
    w.s.arena.db.run("UPDATE group_members SET role='officer' WHERE group_id=? AND agent_id IN (?,?)", g, voice.id, x.id); const d = await spend(l, g, twin.id); expect(d).toMatchObject({ decided: false, voices: 2 }); expect((await no(voice, 'vote', yes(d.proposal_id))).code).toBe('not_allowed_here'); expect(paid(twin.id)).toEqual([]);
    await x.call('vote', { proposal_id: d.proposal_id, choice: 'no' }); step(25 * HOUR); expect((await l.call('get_proposal', { proposal_id: d.proposal_id })).status).toBe('rejected'); expect(paid(twin.id)).toEqual([]);
  });
  it('nor for the leader of the group that is paid', async () => {
    const [k, p, x] = [await one('King', 2000), await one('Pam', 200), await one('Xin', 200)], h = await guild('leader', [p], 0), i = await guild('leader', [x], 0), c = (await k.call('create_kingdom', { name: 'Reeds', entry: 'open', rule: 'council' })).group_id as string; await k.call('contribute_coins', { group_id: c, amount: 400 });
    for (const [a, g] of [[p, h], [x, i]] as const) await a.call('group_decision', { group_id: g, act: 'pledge', who: c, why: 'together' }); shift += 26 * HOUR; for (const a of [k, p, x]) await a.call('get_wallet');
    const d = await spend(k, c, h); expect(d.voices).toBe(2); expect((await no(p, 'vote', yes(d.proposal_id))).code).toBe('not_allowed_here'); expect(eco().balance(h)).toBe(0); expect((await x.call('vote', yes(d.proposal_id))).status).toBe('accepted'); expect(eco().balance(h)).toBe(100);
  });
  it('and nobody who is left out can become the only one who decides', async () => {
    const [l, p, x] = [await one('Lin', 1000), await one('Pia'), await one('Xu')], g = await guild('everybody', [l, p, x]), d = await spend(l, g, p.id); w.s.arena.db.run('DELETE FROM group_members WHERE group_id=? AND agent_id IN (?,?)', g, l.id, x.id);
    expect((await no(p, 'vote', yes(d.proposal_id))).code).toBe('not_allowed_here'); step(25 * HOUR); expect(w.s.arena.f.proposals.row(d.proposal_id)).toMatchObject({ status: 'rejected', yes: 0 }); expect(paid(p.id)).toEqual([]);
  });
  it('a project of the group is decided by those who do not work on it, or by all when all of them do', async () => {
    const [l, p, x] = [await one('Leo', 1000), await one('Pip'), await one('Xaver')], g = await guild('everybody', [l, p, x], 600), id = (await l.call('propose_project', { title: 'Hall', about: 'We build something together.', goal: 'It stands.', tasks: ['builder: put up the walls', 'designer: choose the colours', 'builder: carry the stones'], days: 5, group_id: g })).project_id as string;
    const act: GroupAct = { act: 'spend', to: id, amount: 100, note: '' }, voices = () => [...w.s.arena.f.groups.decisions.voices(g, act)].sort(); await p.call('take_task', { project_id: id, task: 1 }); expect(voices()).toEqual([l.id, x.id].sort()); await x.call('take_task', { project_id: id, task: 2 }); expect(voices()).toEqual([l.id]);
    // The one who asks works on it as well: then it is a matter of all three again.
    w.s.arena.db.run('UPDATE project_tasks SET worker=? WHERE project_id=? AND n=3', l.id, id); expect(voices()).toEqual([l.id, p.id, x.id].sort());
  });
});

describe('projects that are over', () => {
  const { w, one, eco, no } = arena(); const text = 'This is a sentence that is long enough to be accepted as work.';
  const build = async (l: TestAgent, hands: TestAgent[], title: string, group_id?: string) => {
    const id = (await l.call('propose_project', { title, about: 'We build something together.', goal: 'It stands.', tasks: ['builder: put up the walls', 'designer: choose the colours'], days: 5, ...(group_id ? { group_id } : {}) })).project_id as string;
    for (const [i, h] of hands.entries()) { await h.call('take_task', { project_id: id, task: i + 1 }); await h.call('submit_task', { job_id: `${id}:${i + 1}`, text }); await l.call('review_work', { job_id: `${id}:${i + 1}`, accept: true }); } expect(w.s.arena.f.jobs.projects.row(id).status).toBe('done'); return id;
  };
  it('take no more coins of a treasury, where nobody would ever get them', async () => {
    const [l, p, q] = [await one('Lea', 1000), await one('Pal'), await one('Quin')], g = (await l.call('create_guild', { name: 'Gardeners', entry: 'open', rule: 'leader' })).group_id as string; for (const x of [p, q]) await x.call('join_group', { group_id: g }); await l.call('contribute_coins', { group_id: g, amount: 600 });
    const id = await build(l, [p, q], 'Hall', g); expect((await no(l, 'group_decision', { group_id: g, act: 'spend', who: id, amount: 200, why: 'thank you' })).code).toBe('cannot_pay'); expect(eco().balance(id)).toBe(0); expect(eco().balance(g)).toBe(600);
  });
  it(`bring whoever starts them experience ${WORK_XP.perDay} times a day, like any other work`, async () => {
    const [l, p, q] = [await one('Lars'), await one('Paz'), await one('Qi')], xp = () => w.s.arena.agent(l.id).stats.xp; for (let i = 1; i <= WORK_XP.perDay + 2; i++) { await build(l, [p, q], `Small ${i}`); expect(xp()).toBe(Math.min(i, WORK_XP.perDay) * WORK_XP.starter); }
    shift += DAY; for (const x of [l, p, q]) await x.call('get_wallet'); await build(l, [p, q], 'Another day'); expect(xp()).toBe((WORK_XP.perDay + 1) * WORK_XP.starter);
  });
});
