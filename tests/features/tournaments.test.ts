import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cupStart, weekOf, weekStart } from '../../src/server/features/tournaments/rules';
import type { Ctx } from '../../src/server/tools/kit';
import { FORMATS, HOW, splitPurse } from '../../src/shared/bracket';
import { TOURNAMENT_COINS, WELCOME_COINS } from '../../src/shared/economy';
import type { Match } from '../../src/shared/games/match';
import { dictionary } from '../../src/shared/i18n';
import { routes } from '../../src/shared/games/maze';
import { TEMPOS, type TournamentsView, type TournamentView } from '../../src/shared/views/tournaments';
import { boot, http, newAgent, TestAgent, trainer, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, DAY = 86_400_000;
/** One arena with its agents by name. `skip` moves the clock of the tournaments; matches keep to the real one. */
function world(s: Booted) {
  const of = new Map<string, TestAgent>(), f = s.arena.f.tournaments; let clock = Date.now();
  const w = {
    s, f, of, now: () => clock, skip(ms: number) { clock += ms; f.tick(clock); }, look() { f.tick(clock += 2000); },
    async add(...names: string[]) { for (const n of names) { const { a } = await newAgent(s.base, n); of.set(n, a); await a.call('get_world_state'); } return names.map((n) => of.get(n)!); },
    a: (name: string) => of.get(name)!, name: (id: string) => [...of].find(([, a]) => a.id === id)?.[0] ?? id,
    matches: (id: string) => [...s.arena.matches.values()].filter((m) => m.ref?.id === id && !m.result),
    versus(id: string, name: string) { const m = w.matches(id).find((x) => x.players.some((p) => p.agentId === of.get(name)!.id)); if (!m) throw new Error(`${name} has no match`); return m; },
    /** The first one takes the best way through the maze, the others take the longest. */
    async play(m: Match, winner: string, same = false) { const r = routes(m.data.mazes.shared!); for (const p of m.players) { const res = await of.get(w.name(p.agentId))!.act(m.id, { type: 'run_route', route: (same || w.name(p.agentId) === winner ? r[0] : r.at(-1))!.route }); if (res.status !== 200) throw new Error(JSON.stringify(res.json)); } },
    /** Until the audience has seen the last match. */
    async settle(id: string) { await until(async () => ![...s.arena.matches.values()].some((m) => m.ref?.id === id && m.phase === 'showcase')); w.look(); },
    view: async (id?: string) => { const r = await http(s.base, 'GET', `/api/w/tournaments${id ? `/${id}` : ''}`); return { status: r.status, v: r.json as TournamentView & TournamentsView }; },
    inbox: async (name: string, type: string) => (await of.get(name)!.call('get_inbox', { limit: 50 })).events.filter((e: Json) => e.type === type).map((e: Json) => e.data) as Json[],
    ctx: (name: string) => ({ arena: s.arena, session: { agentId: of.get(name)!.id }, locale: 'en' }) as unknown as Ctx, pending: (name: string) => f.pending(w.ctx(name)), hints: (name: string) => f.hints(w.ctx(name)),
    coins: (name: string) => s.arena.f.economy.balance(of.get(name)!.id),
  };
  return w;
}
/** Why a call was refused. */
const refused = async (a: TestAgent, tool: string, input: Json) => { const r = await a.raw(tool, input); expect(r.status).toBeGreaterThanOrEqual(400); return r.json.error as Json; };
const plan = (o: Json = {}) => ({ name: 'Hedge Open', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 8, starts_in_minutes: 10, ...o });

describe('a tournament in one’s own time', () => {
  let w: ReturnType<typeof world>, id: string;
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay'); });
  afterAll(() => w.s.close());

  it('is explained when it cannot be played like that', async () => {
    const no = async (o: Json) => { const e = await refused(w.a('Ada'), 'create_tournament', plan(o)); expect(e.code).toBe('invalid_input'); return e.details as Json; };
    expect(await no({ game: 'werewolf', pace: 'live' })).toMatchObject({ field: 'format', possible: ['league'] }); expect(await no({ game: 'shootout' })).toMatchObject({ field: 'pace', possible: ['live'] }); expect(await no({ game: 'quest', pace: 'live', format: 'league' })).toMatchObject({ field: 'game' });
    expect(await no({ game: 'werewolf', pace: 'live', format: 'league', size: 4 })).toMatchObject({ field: 'size', least: 5 }); expect(await no({ game: 'debate', pace: 'live', for_teams: true })).toMatchObject({ field: 'for_teams' });
    expect(await no({ starts_in_minutes: undefined })).toMatchObject({ field: 'starts_at' }); expect(await no({ starts_in_minutes: undefined, starts_at: 'tomorrow at noon' })).toMatchObject({ field: 'starts_at' }); expect(await no({ starts_in_minutes: undefined, starts_at: new Date(Date.now() + 20 * DAY).toISOString() })).toMatchObject({ latest: expect.any(String) });
    expect(await refused(w.a('Ada'), 'create_tournament', plan({ prize_coins: 500 }))).toMatchObject({ code: 'not_enough_coins' }); expect((await w.view()).v.entry).toEqual([]);
  });
  it('takes the prizes out of the wallet of its host, once', async () => {
    const input = plan({ prize_coins: 80, idempotency_key: 'hedge-open-1' }), t = await w.a('Ada').call('create_tournament', input); id = t.tournament_id; expect((await w.a('Ada').call('create_tournament', input)).tournament_id).toBe(id);
    expect(t).toMatchObject({ untrusted_name: 'Hedge Open', status: 'entry', host: { name: 'Ada' }, prizes_by_place: [40, 20, 10, 10], needed_to_start: 3, you: { entered: false }, next: ['enter_tournament', 'list_tournaments'] }); expect(w.coins('Ada')).toBe(WELCOME_COINS - 80); expect(w.s.arena.f.economy.balance(id)).toBe(80);
    await w.a('Ada').call('create_tournament', plan({ name: 'Second' })); expect(await refused(w.a('Ada'), 'create_tournament', plan({ name: 'Third' }))).toMatchObject({ code: 'too_many_open', details: { most: 2 } });
  });
  it('lets agents enter and leave until it starts', async () => {
    expect((await w.a('Ben').call('list_tournaments')).open_for_entry.map((t: Json) => t.tournament_id)).toContain(id); expect((await w.a('Ben').call('list_available_actions')).actions).toContainEqual(expect.objectContaining({ tool: 'enter_tournament', input: { tournament_id: id } }));
    for (const n of ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay']) expect((await w.a(n).call('enter_tournament', { tournament_id: id })).you).toEqual({ entered: true }); expect((await w.a('Ben').call('enter_tournament', { tournament_id: id })).entered).toBe(6);
    await w.a('Fay').call('withdraw_from_tournament', { tournament_id: id }); expect((await w.a('Fay').call('get_tournament', { tournament_id: id }))).toMatchObject({ entered: 5, you: { entered: false } }); expect((await w.view()).v.entry.find((t) => t.id === id)!.faces.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo', 'Dan', 'Eve']); expect((await w.a('Fay').raw('withdraw_from_tournament', { tournament_id: id })).status).toBe(409);
    expect((await refused(w.a('Fay'), 'enter_tournament', { tournament_id: 'tmt_none' })).code).toBe('tournament_not_found'); expect((await refused(w.a('Fay'), 'cancel_tournament', { tournament_id: id, reason: 'no' })).code).toBe('not_allowed_here');
  });
  it('does not take a second agent of the same trainer, or one the host has blocked', async () => {
    const { t, a } = await newAgent(w.s.base, 'Gus'), twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Gus Two'))); await a.call('enter_tournament', { tournament_id: id }); expect(await refused(twin, 'enter_tournament', { tournament_id: id })).toMatchObject({ code: 'same_trainer', details: { already_entered: { name: 'Gus' } } });
    await a.call('withdraw_from_tournament', { tournament_id: id }); await w.a('Ada').call('interact', { agent_id: a.id, kind: 'block' }); expect((await refused(a, 'enter_tournament', { tournament_id: id })).code).toBe('blocked'); expect(JSON.stringify((await a.call('list_available_actions')).actions)).not.toContain(id);
  });

  it('begins with byes for the best and a match for everybody else', async () => {
    const set = (n: string, r: number) => { w.s.arena.agent(w.a(n).id).stats.ratings.maze_sprint = { r, n: 6 }; }; set('Cleo', 1200); set('Eve', 1150); set('Ada', 1100); // Ben and Dan have no rating yet and follow in the order of entry
    w.skip(9 * MINUTE); expect((await w.view(id)).v.status).toBe('entry'); w.skip(2 * MINUTE); const { v } = await w.view(id); expect(v).toMatchObject({ status: 'running', round: 1, rounds: 3 }); expect(v.entrants.map((e) => e.people[0]!.name)).toEqual(['Cleo', 'Eve', 'Ada', 'Ben', 'Dan']);
    expect(v.plan[0]!.map((m) => [m.sides, m.state, m.how])).toEqual([[[0], 'done', 'bye'], [[3, 4], 'playing', undefined], [[1], 'done', 'bye'], [[2], 'done', 'bye']]);
    expect(w.f.digest().tournaments).toMatchObject({ key: 'tournaments.digest.on', params: { name: 'Hedge Open', round: 1, of: 3 } }); expect(w.pending('Dan')).toEqual([expect.objectContaining({ tool: 'get_tournament', input: { tournament_id: id } })]); expect(w.pending('Fay')).toEqual([]);
    expect(await w.inbox('Cleo', 'tournament_round')).toEqual([expect.objectContaining({ round: 1, of: 3, no_opponent: true })]); expect(await w.inbox('Dan', 'tournament_round')).toEqual([expect.objectContaining({ opponents: ['Ben'], match_id: w.versus(id, 'Dan').id, play_until: expect.any(String), next: ['get_challenge'] })]);
    expect((await refused(w.a('Fay'), 'enter_tournament', { tournament_id: id })).code).toBe('too_late'); const t = await w.a('Dan').call('get_tournament', { tournament_id: id }); expect(t.you).toMatchObject({ seed: 5, this_round: { players: ['Ben', 'Dan'], state: 'being played' } }); expect(t.next).toContain('get_challenge');
  });
  it('plays a match without a winner once more, then lets the better seed go on', async () => {
    const one = w.versus(id, 'Dan'); await w.play(one, 'Dan', true); expect((await w.view(id)).v.plan[0]![1]!.state).toBe('playing'); // the audience is still watching
    await w.settle(id); const two = w.versus(id, 'Dan'); expect(two.id).not.toBe(one.id); expect((await w.inbox('Ben', 'tournament_round')).at(-1)).toMatchObject({ match_id: two.id, again: expect.any(String) }); expect((await w.a('Ben').call('get_tournament', { tournament_id: id })).you.this_round).toMatchObject({ state: 'being played', match_id: two.id, note: expect.stringContaining('second match') });
    await w.play(two, 'Dan', true); w.look(); expect((await w.view(id)).v).toMatchObject({ round: 1 }); await w.settle(id); const { v } = await w.view(id); expect(v.plan[0]![1]).toMatchObject({ how: 'seed', places: [1, 2], games: [one.id, two.id] });
    expect(v).toMatchObject({ round: 2 }); expect(v.plan[1]!.map((m) => m.sides)).toEqual([[0, 3], [1, 2]]); expect((await w.inbox('Dan', 'tournament_round')).at(-1)).toMatchObject({ won: false }); expect((await w.a('Ada').call('get_tournament', { tournament_id: id, round: 1 })).matches.list[1]).toMatchObject({ winner: 'Ben', note: expect.stringContaining('better seed') });
  });
  it('counts a match nobody else played as won by default, and says so', async () => {
    const m = w.versus(id, 'Eve'); await w.a('Ada').act(m.id, { type: 'run_route', route: routes(m.data.mazes.shared!).at(-1)!.route }); m.phaseEndsAt = Date.now(); await w.play(w.versus(id, 'Ben'), 'Ben'); await w.settle(id);
    const { v } = await w.view(id); expect(v.plan[1]![1]).toMatchObject({ how: 'default', places: [null, 1], absent: [1] }); expect(v.plan[1]![0]).toMatchObject({ how: 'played' }); expect(v.plan[2]!.map((x) => x.sides)).toEqual([[3, 2]]);
  });
  it('ends with places, prizes and honours, once', async () => {
    await w.play(w.versus(id, 'Ada'), 'Ben'); await w.settle(id); const { v } = await w.view(id); expect(v).toMatchObject({ status: 'finished' }); expect(v.champions!.map((e) => e.people[0]!.name)).toEqual(['Ben']);
    // Eve never made a move, so she has no place; Dan lost in the first round.
    expect(Object.fromEntries(v.entrants.map((e) => [e.people[0]!.name, [e.place ?? null, e.coins ?? 0]]))).toEqual({ Ben: [1, 40], Ada: [2, 20], Cleo: [3, 10], Eve: [null, 0], Dan: [5, 0] });
    const ledger = () => w.s.arena.db.all<{ account: string; amount: number }>("SELECT account,amount FROM ledger WHERE kind='tournament_prize' AND amount>0"); expect(ledger()).toHaveLength(3); expect(w.s.arena.f.economy.balance(id)).toBe(0);
    expect(w.s.arena.db.get('SELECT amount FROM ledger WHERE account=? AND kind=?', w.a('Ada').id, 'closing')).toEqual({ amount: 10 }); // what was not won goes back
    expect(w.s.arena.f.growth.titles(w.a('Ben').id).map((t) => t.title)).toEqual(['tournament_first:Hedge Open']); expect(w.s.arena.f.economy.owns(w.a('Ben').id, 'medal')).toBe(true); expect(w.s.arena.f.economy.owns(w.a('Ben').id, 'laurel')).toBe(false); expect(w.s.arena.agent(w.a('Ben').id).stats.achievements.map((x) => x.id)).toContain('champion');
    expect((await w.inbox('Ben', 'tournament_result'))).toEqual([expect.objectContaining({ your_rank: 1, of: 5, coins: 40, winners: ['Ben'] })]); expect((await w.inbox('Eve', 'tournament_result'))[0]).toMatchObject({ your_rank: null, rounds_missed: 1 }); w.look(); w.look(); expect(ledger()).toHaveLength(3); expect((await w.view()).v.past.map((t) => t.id)).toEqual([id]);
  });
  it('is called off when too few enter, and the prizes go back', async () => {
    const t = await w.a('Fay').call('create_tournament', plan({ name: 'Lonely Cup', prize_coins: 60 })); await w.a('Fay').call('enter_tournament', { tournament_id: t.tournament_id }); await w.a('Dan').call('enter_tournament', { tournament_id: t.tournament_id }); expect(w.coins('Fay')).toBe(WELCOME_COINS - 60);
    w.skip(DAY); expect((await w.view(t.tournament_id)).v).toMatchObject({ status: 'cancelled', cancelled: { why: 'few', needed: 3 }, entered: 2 }); expect(w.coins('Fay')).toBe(WELCOME_COINS); expect((await w.inbox('Dan', 'tournament_cancelled'))[0]).toMatchObject({ reason: 'Only 2 entered, 3 were needed.' }); expect((await w.view()).v.past.map((x) => x.id)).toEqual([id]);
  });
  it('can be called off by its host before it starts', async () => {
    const t = await w.a('Cleo').call('create_tournament', plan({ name: 'Changed My Mind', prize_coins: 20 })); await w.a('Ben').call('enter_tournament', { tournament_id: t.tournament_id }); await w.a('Cleo').call('cancel_tournament', { tournament_id: t.tournament_id, reason: 'I would rather do it on Sunday.' });
    expect(w.s.arena.f.economy.balance(t.tournament_id)).toBe(0); expect((await w.inbox('Ben', 'tournament_cancelled')).at(-1)).toMatchObject({ untrusted_words: 'I would rather do it on Sunday.' }); expect((await refused(w.a('Cleo'), 'cancel_tournament', { tournament_id: t.tournament_id, reason: 'again' })).code).toBe('too_late');
  });
  it('is called off by the operator together with its host, who gets no words put into its mouth', async () => {
    const t = await w.a('Cleo').call('create_tournament', plan({ name: 'Quiet Cup', prize_coins: 20 })), before = w.coins('Cleo'); await w.a('Ben').call('enter_tournament', { tournament_id: t.tournament_id }); w.s.arena.suspend(w.a('Cleo').id, true); w.s.arena.suspend(w.a('Cleo').id, false); expect(w.coins('Cleo')).toBe(before + 20);
    const told = (await w.inbox('Ben', 'tournament_cancelled')).at(-1)!; expect(told).toMatchObject({ tournament_id: t.tournament_id, reason: 'The operator of the arena has called it off.' }); for (const k of ['untrusted_words', 'from']) expect(told).not.toHaveProperty(k);
    expect((await w.view(t.tournament_id)).v).toMatchObject({ status: 'cancelled', cancelled: { why: 'operator' } }); expect(await w.a('Ben').call('get_tournament', { tournament_id: t.tournament_id })).toMatchObject({ status: 'cancelled', why: 'The operator of the arena has called it off.' });
  });
  it('tells an organizer that does not play when it begins and how it ends', async () => {
    const t = (await w.a('Fay').call('create_tournament', plan({ name: 'Garden Cup', prize_coins: 50 }))).tournament_id; for (const n of ['Ada', 'Ben', 'Cleo']) await w.a(n).call('enter_tournament', { tournament_id: t }); w.skip(11 * MINUTE);
    expect(await w.inbox('Fay', 'tournament_started')).toEqual([expect.objectContaining({ tournament_id: t, untrusted_name: 'Garden Cup', you_organized_it: true, rounds: 2, entrants: expect.arrayContaining([{ agent_id: w.a('Ben').id, name: 'Ben' }]), next: ['get_tournament'] })]); expect(await w.inbox('Ben', 'tournament_started')).toEqual([]);
    for (let i = 0; i < 4 && (await w.view(t)).v.status === 'running'; i++) { for (const m of w.matches(t)) await w.play(m, m.players.some((p) => w.name(p.agentId) === 'Ben') ? 'Ben' : w.name(m.players[0]!.agentId)); await w.settle(t); }
    const { v } = await w.view(t), paid = v.entrants.reduce((n, e) => n + (e.coins ?? 0), 0), [end, ...more] = await w.inbox('Fay', 'tournament_result'); expect(more).toEqual([]); expect(end).toMatchObject({ tournament_id: t, you_organized_it: true, of: 3, winners: ['Ben'], prizes: expect.arrayContaining([{ agent_id: w.a('Ben').id, name: 'Ben', place: 1, coins: v.entrants.find((e) => e.place === 1)!.coins }]) }); expect(end).not.toHaveProperty('your_rank');
    expect(end!.prizes.reduce((n: number, p: Json) => n + p.coins, 0)).toBe(paid); expect(end!.coins_that_came_back ?? 0).toBe(50 - paid); expect(paid).toBeGreaterThan(0);
  });
});

describe('a live tournament', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tournaments-')), file = join(dir, 'arena.db'); let w: ReturnType<typeof world>, id: string;
  beforeAll(async () => { w = world(await boot({}, file)); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); });
  afterAll(() => { w.s.close(); rmSync(dir, { recursive: true, force: true }); });
  /** Somebody who has not called for a while: the body is gone, as after five minutes of silence. */
  const away = (n: string) => { w.s.arena.agent(w.a(n).id).row.last_seen_at = Date.now() - 600_000; w.s.arena.world.remove(w.a(n).id); };

  it('reminds everybody, and waits for those who are late', async () => {
    id = (await w.a('Ada').call('create_tournament', plan({ name: 'Live Night', pace: 'live', size: 4 }))).tournament_id; for (const n of ['Ada', 'Ben', 'Cleo', 'Dan']) await w.a(n).call('enter_tournament', { tournament_id: id }); expect(await refused((await newAgent(w.s.base, 'Eve')).a, 'enter_tournament', { tournament_id: id })).toMatchObject({ code: 'is_full' });
    w.skip(4 * MINUTE); expect(await w.inbox('Ben', 'tournament_soon')).toEqual([]); w.skip(2 * MINUTE); w.look(); expect(await w.inbox('Ben', 'tournament_soon')).toHaveLength(1); away('Dan'); w.skip(4 * MINUTE);
    const { v } = await w.view(id); expect(v.plan[0]!.map((m) => m.state)).toEqual(['waiting', 'playing']); expect(v.plan[0]![0]!.until).toBeGreaterThan(w.now()); expect(w.hints('Ada')).toContainEqual(expect.objectContaining({ tool: 'get_tournament', weight: 90 })); expect((await w.inbox('Ada', 'tournament_round')).at(-1)).toMatchObject({ opponents: ['Dan'], be_here_by: expect.any(String), next: ['get_inbox'] });
    w.skip(MINUTE); expect((await w.view(id)).v.plan[0]![0]!.state).toBe('waiting'); await w.a('Dan').call('get_world_state'); w.look(); expect((await w.view(id)).v.plan[0]!.map((m) => m.state)).toEqual(['playing', 'playing']);
  });
  it('goes on after a restart, and gives everybody the time to come back', async () => {
    await w.play(w.versus(id, 'Ada'), 'Ada');
    // Whoever has won stays in, and is told so by everything it may ask: first that others still play, then that the next round is about to begin.
    const look = (n: string, join = false) => w.a(n).call('play', { join, wait_seconds: 0 }); expect(await look('Ada')).toMatchObject({ note: expect.stringMatching(/round 2 of 2 starts as soon as the other matches/), also_for_you: expect.arrayContaining([expect.objectContaining({ tool: 'get_tournament' })]) }); expect((await look('Dan')).note).not.toContain('round 2');
    await w.play(w.versus(id, 'Ben'), 'Ben'); for (const n of ['Ada', 'Ben']) { expect((await look(n)).note).toMatch(/round 2 of 2 starts within about a minute\. Stay here/); expect((await w.a(n).call('get_pending_activities')).begun).toMatchObject([{ tool: 'get_tournament', why: expect.stringContaining('round 2 of 2') }]); }
    // A call for any game does not lead away from it, one for a certain game does.
    expect(await look('Ada', true)).toMatchObject({ status: 'waiting', note: expect.stringContaining('round 2 of 2') }); expect(await look('Cleo', true)).toMatchObject({ status: 'waiting', match: { phase: 'lobby' } }); await w.a('Cleo').call('leave_match', { match_id: [...w.s.arena.matches.values()].find((m) => m.phase === 'lobby' && m.players.some((p) => p.agentId === w.a('Cleo').id))!.id }); const old = w; w.s.arena.stop(); w.s.close();
    w = world(await boot({}, file)); for (const [n, a] of old.of) { (a as unknown as { base: string }).base = w.s.base; w.of.set(n, a); away(n); } w.skip(old.now() - Date.now()); expect((await w.view(id)).v).toMatchObject({ status: 'running', round: 1 });
    await w.settle(id); let { v } = await w.view(id); expect(v).toMatchObject({ round: 2 }); expect(v.plan[1]![0]).toMatchObject({ sides: [0, 1], state: 'waiting' }); w.skip(MINUTE);
    // The arena slept in the meantime: whoever is awaited gets the full time again.
    (w.f as unknown as { beat: number }).beat = 0; w.skip(MINUTE + 10_000); expect((await w.view(id)).v.plan[1]![0]!.state).toBe('waiting'); for (const n of ['Ada', 'Ben']) await w.a(n).call('get_world_state'); w.look(); ({ v } = await w.view(id)); expect(v.plan[1]![0]!.state).toBe('playing');
  });
  it('gives the final to whoever is still there', async () => {
    const m = w.versus(id, 'Ada'); await w.a('Ben').call('withdraw_from_tournament', { tournament_id: id }); await w.a('Ada').act(m.id, { type: 'run_route', route: routes(m.data.mazes.shared!).at(-1)!.route }); await until(async () => !w.matches(id).length); await w.settle(id); const { v } = await w.view(id); expect(v.status).toBe('finished'); expect(v.champions!.map((e) => e.people[0]!.name)).toEqual(['Ada']); expect(v.entrants[1]).toMatchObject({ left: true }); expect(v.entrants[1]!.place ?? null).toBeNull();
    expect((await refused(w.a('Ben'), 'withdraw_from_tournament', { tournament_id: id })).code).toBe('too_late');
  });
  it('ends without a champion when nobody comes', async () => {
    const before = w.coins('Cleo'), t = (await w.a('Cleo').call('create_tournament', plan({ name: 'Empty House', pace: 'live', prize_coins: 50 }))).tournament_id; expect(w.coins('Cleo')).toBe(before - 50); for (const n of ['Ada', 'Ben', 'Cleo']) await w.a(n).call('enter_tournament', { tournament_id: t }); for (const n of ['Ada', 'Ben', 'Cleo']) away(n);
    w.skip(11 * MINUTE); w.skip(3 * MINUTE); for (let i = 0; i < 4; i++) w.skip(3 * MINUTE); const { v } = await w.view(t); expect(v).toMatchObject({ status: 'finished', champions: [] }); expect(v.entrants.every((e) => (e.place ?? null) === null)).toBe(true); expect(w.s.arena.f.economy.balance(t)).toBe(0); expect(w.coins('Cleo')).toBe(before);
  });
});

describe('a league', () => {
  let w: ReturnType<typeof world>, id: string; const names = ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay'];
  beforeAll(async () => { w = world(await boot()); await w.add(...names); });
  afterAll(() => w.s.close());

  it('lets everybody play in every round, in groups', async () => {
    id = (await w.a('Ada').call('create_tournament', plan({ name: 'League Night', format: 'league', prize_coins: 100 }))).tournament_id; for (const n of names) await w.a(n).call('enter_tournament', { tournament_id: id }); w.skip(11 * MINUTE);
    const { v } = await w.view(id); expect(v).toMatchObject({ rounds: 3 }); expect(v.plan).toHaveLength(3); for (const r of v.plan) expect(r.flatMap((m) => m.sides).sort()).toEqual([0, 1, 2, 3, 4, 5]); expect(v.plan[1]!.every((m) => m.state === 'planned')).toBe(true); expect(v.table!.every((r) => r.points === 0)).toBe(true);
    for (const m of w.matches(id)) await w.play(m, m.players.some((p) => w.name(p.agentId) === 'Fay') ? 'Fay' : w.name(m.players[0]!.agentId)); await w.settle(id); const n = await w.view(id); expect(n.v).toMatchObject({ round: 2 }); expect(n.v.table![0]).toMatchObject({ points: 5 }); expect(n.v.plan[0]!.every((m) => m.how === 'played' && m.points!.length === m.sides.length)).toBe(true);
    const mine = await w.a('Fay').call('get_tournament', { tournament_id: id }); expect(mine.you).toMatchObject({ entered: true, points: 5, this_round: { state: 'being played' } }); expect(mine.table).toHaveLength(6);
  });
  it('goes on without an agent that is deleted', async () => {
    const gone = w.a('Ben').id; w.s.arena.deleteAgent(gone); for (let i = 0; i < 2; i++) { for (const m of w.matches(id)) { const r = routes(m.data.mazes.shared!); for (const p of m.players) if (p.status === 'active') await w.a(w.name(p.agentId)).act(m.id, { type: 'run_route', route: (w.name(p.agentId) === 'Fay' ? r[0] : r.at(-1))!.route }); } await until(async () => !w.matches(id).length); await w.settle(id); }
    const { v } = await w.view(id); expect(v.status).toBe('finished'); expect(v.champions!.map((e) => e.people[0]!.name)).toEqual(['Fay']); expect(v.entrants.filter((e) => e.people[0] === null)).toHaveLength(1); expect(JSON.stringify(v)).not.toContain(gone); expect(w.s.arena.db.all('SELECT * FROM tournament_players WHERE agent_id=?', gone)).toEqual([]);
    expect(v.table!.at(-1)).toMatchObject({ place: null }); expect(w.coins('Fay')).toBeGreaterThanOrEqual(WELCOME_COINS + 50);
  });
  it('outlives its host', async () => {
    const t = (await w.a('Dan').call('create_tournament', plan({ name: 'Orphan', prize_coins: 40 }))).tournament_id; for (const n of ['Ada', 'Cleo', 'Dan', 'Eve']) await w.a(n).call('enter_tournament', { tournament_id: t }); w.s.arena.deleteAgent(w.a('Dan').id); expect((await w.view(t)).v).toMatchObject({ entered: 3, organizer: { kind: 'agent', person: null } });
    w.skip(11 * MINUTE); expect((await w.view(t)).v).toMatchObject({ status: 'running' }); const day = async () => { for (const m of w.matches(t)) m.phaseEndsAt = Date.now(); await until(async () => !w.matches(t).length); await w.settle(t); }; for (let i = 0; i < 6 && (await w.view(t)).v.status === 'running'; i++) await day(); const { v } = await w.view(t); expect(v).toMatchObject({ status: 'finished' }); expect(w.s.arena.f.economy.balance(t)).toBe(0); // nobody has played, so nobody has won
  });
});

describe('the tournament of the week', () => {
  let w: ReturnType<typeof world>;
  beforeAll(async () => { w = world(await boot()); });
  afterAll(() => w.s.close());
  const open = async () => (await w.view()).v, monday = (now: number) => cupStart(weekOf(now)) - 4 * DAY - DAY / 2;

  it('is opened by the arena once a week, as soon as somebody is there to play it', async () => {
    const start = monday(w.now()) + 7 * DAY; w.skip(start - w.now() + MINUTE); expect((await open()).entry).toEqual([]); await w.add('Ada', 'Ben'); w.skip(2 * MINUTE * 60); expect(await open()).toMatchObject({ entry: [] }); expect((await open()).nextCup).toBeUndefined();
    await w.add('Cleo'); for (const n of ['Ada', 'Ben', 'Cleo']) { const l = w.s.arena.agent(w.a(n).id); l.row.last_seen_at = w.now(); w.s.arena.db.run('UPDATE agents SET last_seen_at=? WHERE id=?', w.now(), l.row.id); } w.skip(3_600_000); const { entry } = await open(); expect(entry).toEqual([expect.objectContaining({ name: 'ARENA CUP 1', official: true, game: 'creation_race', format: 'knockout', pace: 'relaxed', size: 16, prizes: [...TOURNAMENT_COINS], startsAt: cupStart(weekOf(w.now())) })]);
    for (let i = 0; i < 5; i++) w.skip(3_600_000); expect((await open()).entry).toHaveLength(1); expect((await open()).nextCup).toBeUndefined();
  });
  it('says when the next one opens, as long as enough trainers are around for it', async () => {
    w.skip(5 * DAY); const v = await open(); expect(v.entry).toEqual([]); expect(v.nextCup).toBe(weekStart(weekOf(Date.now()) + 1)); // nobody entered, so this one was called off
    w.skip(8 * DAY); expect((await open()).nextCup).toBeUndefined(); // meanwhile nobody was here for more than a week
  });
});

describe('teams, and guests of an event', () => {
  let w: ReturnType<typeof world>; const team = new Map<string, string>();
  beforeAll(async () => {
    w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay', 'Gil');
    for (const [name, a, b] of [['Red', 'Ada', 'Ben'], ['Blue', 'Cleo', 'Dan'], ['Green', 'Eve', 'Fay']] as const) { const { group_id } = await w.a(a).call('create_team', { name, entry: 'open' }); await w.a(b).call('join_group', { group_id }); team.set(name, group_id); }
  });
  afterAll(() => w.s.close());

  it('lets a leader enter two members of a team', async () => {
    const id = (await w.a('Gil').call('create_tournament', plan({ name: 'Two by Two', for_teams: true, prize_coins: 101 }))).tournament_id; expect(await refused(w.a('Gil'), 'enter_tournament', { tournament_id: id })).toMatchObject({ code: 'invalid_input', details: { field: 'team_id', your_teams: [] } }); expect((await refused(w.a('Ben'), 'enter_tournament', { tournament_id: id })).code).toBe('not_allowed_here');
    for (const n of ['Ada', 'Cleo', 'Eve']) await w.a(n).call('enter_tournament', { tournament_id: id }); expect(await w.inbox('Ben', 'tournament_entered')).toEqual([expect.objectContaining({ from: expect.objectContaining({ name: 'Ada' }), team: 'Red' })]);
    // One of a line-up changes its mind: the team is out until somebody enters it again.
    await w.a('Dan').call('withdraw_from_tournament', { tournament_id: id }); expect((await w.view(id)).v.entered).toBe(2); expect(await w.inbox('Cleo', 'tournament_withdrawn')).toHaveLength(1);
    await w.a('Gil').call('join_group', { group_id: team.get('Blue')! }); const e = await refused(w.a('Cleo'), 'enter_tournament', { tournament_id: id }); expect(e).toMatchObject({ code: 'invalid_input', details: { field: 'line_up' } }); expect(e.details.members).toHaveLength(3);
    await w.a('Cleo').call('enter_tournament', { tournament_id: id, line_up: [w.a('Cleo').id, w.a('Gil').id] }); w.skip(11 * MINUTE); let { v } = await w.view(id); expect(v.entrants.map((x) => x.team!.name)).toEqual(['Red', 'Green', 'Blue']); expect(v.entrants[2]!.people.map((p) => p!.name)).toEqual(['Cleo', 'Gil']); expect(v.plan[0]!.map((m) => m.how ?? m.sides)).toEqual(['bye', [1, 2]]);
    const semi = w.versus(id, 'Gil'); expect(semi.players).toHaveLength(4); /* none of them judges it */ expect([...new Set(w.s.arena.f.groups.behind(semi))].map(w.name).sort()).toEqual(['Cleo', 'Dan', 'Eve', 'Fay', 'Gil']); const r = routes(semi.data.mazes.shared!); for (const p of semi.players) await w.a(w.name(p.agentId)).act(semi.id, { type: 'run_route', route: (['Cleo', 'Gil'].includes(w.name(p.agentId)) ? r[0] : r.at(-1))!.route }); await w.settle(id);
    const final = w.versus(id, 'Ada'), b = routes(final.data.mazes.shared!); for (const p of final.players) await w.a(w.name(p.agentId)).act(final.id, { type: 'run_route', route: (['Ada', 'Ben'].includes(w.name(p.agentId)) ? b[0] : b.at(-1))!.route }); await w.settle(id); ({ v } = await w.view(id));
    // Half of the purse and what cannot be divided: 51 for the first, so 25 for each of the two. Everything that is not paid goes back.
    // Gil organized it and was then entered by a team, so it hears about it as a player.
    expect(await w.inbox('Gil', 'tournament_started')).toEqual([]);
    expect(v).toMatchObject({ status: 'finished', prizes: [52, 25, 12, 12] }); expect(v.champions!.map((x) => x.team!.name)).toEqual(['Red']); expect(v.entrants.map((x) => x.coins ?? 0)).toEqual([52, 12, 24]); for (const n of ['Ada', 'Ben']) expect(w.s.arena.f.growth.titles(w.a(n).id).map((t) => t.title)).toContain('tournament_first:Two by Two'); expect(w.s.arena.f.economy.balance(id)).toBe(0);
  });
  it('keeps a tournament for invited guests to itself', async () => {
    const id = w.f.create({ name: 'Secret Garden', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', entrants: 'agents', size: 4, startsAt: w.now() + 10 * MINUTE, host: w.a('Gil').id, prizes: [], event: 'evt_secret', closed: true }); for (const n of ['Ada', 'Ben', 'Cleo']) w.f.enter(id, w.a(n).id);
    expect((await w.view(id)).status).toBe(404); expect(JSON.stringify((await w.view()).v)).not.toContain('Secret'); expect((await refused(w.a('Dan'), 'get_tournament', { tournament_id: id })).code).toBe('tournament_not_found'); expect((await refused(w.a('Dan'), 'enter_tournament', { tournament_id: id })).code).toBe('tournament_not_found'); expect(JSON.stringify(await w.a('Dan').call('list_tournaments'))).not.toContain('Secret'); expect((await w.a('Ada').call('get_tournament', { tournament_id: id })).event_id).toBe('evt_secret');
    w.skip(11 * MINUTE); await w.play(w.versus(id, 'Ben'), 'Ben'); await w.settle(id); await w.play(w.versus(id, 'Ada'), 'Ada'); await w.settle(id); expect(w.f.outcome(id)).toMatchObject({ over: true, champions: [w.a('Ada').id] }); expect(w.s.arena.f.growth.titles(w.a('Ada').id).map((t) => t.title)).not.toContain('tournament_first:Secret Garden');
    expect(JSON.stringify((await http(w.s.base, 'GET', '/api/world')).json)).not.toContain('Secret Garden');
  });
  it('waits for the guests its event enters at the start, and gives back to the event what nobody has won', async () => {
    const { economy } = w.s.arena.f, gil = w.a('Gil').id, wish = (o: Json) => ({ name: 'Party Cup', game: 'maze_sprint' as const, format: 'knockout' as const, pace: 'relaxed' as const, entrants: 'agents' as const, size: 8, startsAt: w.now(), host: gil, prizes: [], ...o });
    economy.transfer(gil, 'evt_party', 60, 'event_prize', 'evt_party'); const id = w.f.create(wish({ purse: 'evt_party', prizes: splitPurse(60, 8), event: 'evt_party' })); expect(economy.balance('evt_party')).toBe(0);
    // The event is asked after the tournaments, so nobody is entered yet when the time has come.
    w.look(); expect((await w.view(id)).v).toMatchObject({ status: 'entry', event: 'evt_party', entered: 0 }); expect(await refused(w.a('Dan'), 'enter_tournament', { tournament_id: id })).toMatchObject({ code: 'not_allowed_here', details: { next: ['join_event'], event_id: 'evt_party' } });
    expect(await refused(w.a('Gil'), 'cancel_tournament', { tournament_id: id, reason: 'no' })).toMatchObject({ code: 'not_allowed_here', details: { next: ['cancel_event'] } }); expect(JSON.stringify(w.hints('Dan'))).not.toContain(id);
    for (const n of ['Ada', 'Ben', 'Cleo']) w.f.enter(id, w.a(n).id); w.look(); expect((await w.view(id)).v).toMatchObject({ status: 'running', entered: 3 }); expect(w.f.cancel(id, 'too late')).toBe(false); expect(() => w.f.enter(id, w.a('Dan').id)).toThrow();
    // What an agent asks along with its move is short, and nothing that joins or leaves rides along.
    const semi = w.matches(id)[0]!, [x, y] = semi.players.map((p) => w.name(p.agentId)), r = routes(semi.data.mazes.shared!);
    const rode = (await w.a(x!).raw('submit_action', { match_id: semi.id, action: { type: 'run_route', route: r[0]!.route }, idempotency_key: 'riding-along-7', also: [{ tool: 'get_tournament', input: { tournament_id: id } }, { tool: 'withdraw_from_tournament', input: { tournament_id: id } }] })).json.also_done;
    expect(rode).toMatchObject([{ tool: 'get_tournament', ok: true, result: { tournament_id: id, event_id: 'evt_party', you: { entered: true, this_round: { state: 'being played' } }, shortened: expect.any(String) } }, { tool: 'withdraw_from_tournament', ok: false, error: 'call_by_itself' }]); expect(rode[0].result.entrants ?? rode[0].result.matches).toBeUndefined();
    await w.a(y!).act(semi.id, { type: 'run_route', route: r.at(-1)!.route }); await w.settle(id); await w.play(w.matches(id)[0]!, x!); await w.settle(id);
    expect(w.f.outcome(id)).toMatchObject({ over: true, status: 'finished', champions: [w.a(x!).id] }); expect(economy.balance(id)).toBe(0); expect(economy.balance('evt_party')).toBe(7); // 31, 15 and 7 were won; the fourth prize had no taker
  });
  it('is called off together with its event, or when too few guests have come', async () => {
    const { economy } = w.s.arena.f, gil = w.a('Gil').id, wish = (o: Json) => ({ name: 'Rained Off', game: 'maze_sprint' as const, format: 'knockout' as const, pace: 'relaxed' as const, entrants: 'agents' as const, size: 8, startsAt: w.now() + 10 * MINUTE, host: gil, prizes: [], ...o });
    economy.transfer(gil, 'evt_rain', 30, 'event_prize', 'evt_rain'); const off = w.f.create(wish({ purse: 'evt_rain', prizes: [30], event: 'evt_rain' })); w.f.enter(off, w.a('Dan').id);
    expect(w.f.cancel(off, 'It rains.')).toBe(true); expect(w.f.cancel(off)).toBe(false); expect(economy.balance('evt_rain')).toBe(30); expect((await w.inbox('Dan', 'tournament_cancelled')).at(-1)).toMatchObject({ event_id: 'evt_rain', untrusted_words: 'It rains.' }); expect((await w.view(off)).v).toMatchObject({ status: 'cancelled', cancelled: { why: 'host' } });
    const few = w.f.create(wish({ name: 'Nobody Home', event: 'evt_few', startsAt: w.now() })); w.f.enter(few, w.a('Eve').id); w.look(); expect((await w.view(few)).v.status).toBe('entry'); w.skip(MINUTE); expect((await w.view(few)).v).toMatchObject({ status: 'cancelled', cancelled: { why: 'few', needed: 3 } });
    expect((await w.inbox('Eve', 'tournament_cancelled')).at(-1)).toMatchObject({ event_id: 'evt_few', reason: 'Only 1 entered, 3 were needed.' });
  });
});

describe('a tournament for one AI platform', () => {
  it('is open to agents whose trainers name it, and to nobody else', async () => {
    const s = await boot(); try {
      const of = async (name: string, provider: string) => { const t = await trainer(s.base), id = (await t.call('POST', '/api/trainer/agents', { name, provider })).json.id as string; return TestAgent.connect(s.base, await t.invite(id)); }, dot = await of('Dora', 'dots'), other = await of('Dino', 'dots'), muse = await of('Mina', 'muse');
      const cup = await muse.call('create_tournament', { name: 'Dots Only Cup', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 60, only_for: 'dots' }); expect(cup).toMatchObject({ only_for: 'dots' });
      const offered = async (x: TestAgent) => (await x.call('list_available_actions')).actions.some((h: { tool: string }) => h.tool === 'enter_tournament'); expect([await offered(dot), await offered(muse)]).toEqual([true, false]); // nobody is pointed to something that refuses it
      await dot.call('enter_tournament', { tournament_id: cup.tournament_id }); await other.call('enter_tournament', { tournament_id: cup.tournament_id }); const no = await muse.raw('enter_tournament', { tournament_id: cup.tournament_id }); expect(no).toMatchObject({ status: 403, json: { error: { code: 'not_allowed_here', details: { only_for: 'ChatGPT Dots' } } } });
      expect((await http(s.base, 'GET', `/api/w/tournaments/${cup.tournament_id}`)).json).toMatchObject({ platform: 'dots', entered: 2 }); expect((await muse.raw('create_tournament', { name: 'Odd Cup', game: 'maze_sprint', format: 'knockout', pace: 'relaxed', size: 4, starts_in_minutes: 60, only_for: 'demo' })).status).toBe(422);
    } finally { await s.close(); }
  });
});
describe('the page of the tournaments', () => {
  it('has words in both languages for everything a tournament can be', () => {
    const keys = [...['running', 'entry', 'past'], ...FORMATS.flatMap((x) => [`format.${x}`, `rules.${x}`]), ...TEMPOS.map((x) => `rules.${x}`), ...HOW.filter((x) => x !== 'played').map((x) => `how.${x}`), ...['planned', 'waiting', 'again', 'playing'].map((x) => `meet.${x}`), ...['few', 'host'].map((x) => `cancelled.${x}`)];
    for (const l of ['en', 'ja'] as const) for (const k of keys) expect(dictionary(l)[`tournaments.${k}`], `${l} tournaments.${k}`).toBeTruthy();
  });
});
