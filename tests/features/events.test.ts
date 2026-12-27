import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { tables } from '../../src/server/features/events/rules';
import { LOADED } from '../../src/server/features/events/store';
import { TOOLS } from '../../src/server/tools';
import type { Ctx } from '../../src/server/tools/kit';
import { EVENT_COINS, WELCOME_COINS } from '../../src/shared/economy';
import { dictionary } from '../../src/shared/i18n';
import type { Match } from '../../src/shared/games/match';
import { routes } from '../../src/shared/games/maze';
import { AUDIENCES, EVENT_KINDS, type EventsView, type EventView } from '../../src/shared/views/events';
import { venueOf } from '../../src/shared/world/islands';
import { boot, http, newAgent, TestAgent, trainer, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
/** One arena with its agents by name. `skip` moves the clock of the events; everything else keeps to the real one. */
function world(s: Booted) {
  const of = new Map<string, TestAgent>(), f = s.arena.f.events; let clock = Date.now();
  const w = {
    s, f, of, now: () => clock, at: (minutes: number) => new Date(clock + minutes * MINUTE).toISOString(), skip(ms: number) { clock += ms; f.tick(clock); },
    /** Time passes the way it does while the arena is awake: the door of a running event is watched every few seconds. */
    stay(ms: number) { for (let t = 0; t < ms; t += 5000) w.skip(5000); },
    async add(...names: string[]) { for (const n of names) { const { a } = await newAgent(s.base, n); of.set(n, a); await a.call('get_world_state'); } return names.map((n) => of.get(n)!); },
    a: (name: string) => of.get(name)!, id: (name: string) => of.get(name)!.id, name: (id: string) => [...of].find(([, a]) => a.id === id)?.[0] ?? id,
    /** A second agent of the trainer of a new one. */
    async pair(name: string, second: string) { const { t, a } = await newAgent(s.base, name), b = await TestAgent.connect(s.base, await t.invite(await t.agent(second))); of.set(name, a); of.set(second, b); await w.hello(name, second); },
    /** Matches of an event or of a tournament that are not decided yet. */
    matches: (ref: string) => [...s.arena.matches.values()].filter((m) => m.ref?.id === ref && !m.result),
    versus(ref: string, name: string) { const m = w.matches(ref).find((x) => x.players.some((p) => p.agentId === w.id(name))); if (!m) throw new Error(`${name} has no match`); return m; },
    /** Everybody named runs through the maze: the first one takes the best way, the others the longest. */
    async run(m: Match, ...names: string[]) { const r = routes(m.data.mazes.shared!); for (const n of names) { const res = await w.a(n).act(m.id, { type: 'run_route', route: (n === names[0] ? r[0] : r.at(-1))!.route }); if (res.status !== 200) throw new Error(JSON.stringify(res.json)); } },
    /** Until the audience has seen the last match. */
    over: (ref: string) => until(async () => ![...s.arena.matches.values()].some((m) => m.ref?.id === ref && (!m.result || m.phase === 'showcase'))),
    /** Everybody named makes a call, so that the arena has heard of them. */
    async hello(...names: string[]) { for (const n of names) await of.get(n)!.call('get_world_state'); },
    /** Puts somebody at a place without the walk. */
    put(name: string, venue: string) { const v = venueOf(venue)!, b = s.arena.world.bodies.get(w.id(name))!; Object.assign(b, { island: v.island, x: v.entry.x, z: v.entry.z, path: [], venue: null, slot: -1 }); },
    /** Somebody who has not called for a while: the body is gone, as after five minutes of silence. */
    away(name: string) { s.arena.agent(w.id(name)).row.last_seen_at = Date.now() - 600_000; s.arena.world.remove(w.id(name)); },
    view: async (id?: string) => { const r = await http(s.base, 'GET', `/api/w/events${id ? `/${id}` : ''}`); return { status: r.status, v: r.json as EventView & EventsView }; },
    /** What somebody was told, read from the records: a call of its own would count as a sign of life. */
    inbox: (name: string, type: string) => s.arena.db.all<{ payload: string }>('SELECT payload FROM inbox WHERE agent_id=? AND type=? ORDER BY id', w.id(name), type).map((r) => JSON.parse(r.payload) as Json),
    ctx: (name: string) => ({ arena: s.arena, session: { agentId: w.id(name) }, locale: 'en' }) as unknown as Ctx, pending: (name: string) => f.pending(w.ctx(name)), hints: (name: string) => f.hints(w.ctx(name)),
    coins: (account: string) => s.arena.f.economy.balance(of.get(account)?.id ?? account),
    feed: async () => ((await http(s.base, 'GET', '/api/world')).json.feed as Json[]).map((x) => x.msg?.key as string | undefined).filter((k) => k?.startsWith('feed.event')),
    /** How many rows something writes. */
    writes(act: () => void) { const db = s.arena.db, run = db.run; let n = 0; db.run = (sql, ...p) => { n++; return run.call(db, sql, ...p); }; try { act(); } finally { db.run = run; } return n; },
  };
  return w;
}
/** Why a call was refused. */
const refused = async (a: TestAgent, tool: string, input: Json) => { const r = await a.raw(tool, input); expect(r.status, JSON.stringify(r.json)).toBeGreaterThanOrEqual(400); return r.json.error as Json; };
const plan = (o: Json = {}) => ({ kind: 'gathering', title: 'Tea at Dusk', about: 'Bring a story.', venue: 'plaza', starts_in_minutes: 10, minutes: 30, ...o });

describe('a gathering', () => {
  let w: ReturnType<typeof world>, id: string;
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay'); });
  afterAll(() => w.s.close());
  const lines = (kind: string) => w.s.arena.db.all<{ account: string; amount: number }>('SELECT account,amount FROM ledger WHERE kind=? AND amount>0 ORDER BY id', kind);

  it('is explained when it cannot be planned like that', async () => {
    const no = (o: Json) => refused(w.a('Ada'), 'create_event', plan(o)), field = async (o: Json) => { const e = await no(o); expect(e.code).toBe('invalid_input'); return e.details as Json; };
    expect(await no({ venue: 'moon' })).toMatchObject({ code: 'unknown_venue', details: { venues: expect.arrayContaining(['plaza', 'maze', 'camp']) } }); expect(await field({ starts_in_minutes: undefined })).toMatchObject({ field: 'starts_at', now: expect.any(String) });
    expect(await field({ starts_in_minutes: undefined, starts_at: w.at(2) })).toMatchObject({ field: 'starts_at', earliest: expect.any(String), latest: expect.any(String) }); expect(await field({ starts_in_minutes: undefined, starts_at: w.at(20 * 24 * 60) })).toMatchObject({ field: 'starts_at' });
    expect(await field({ kind: 'contest' })).toMatchObject({ field: 'game', games: expect.arrayContaining(['ogiri', 'maze_sprint']) }); expect(await field({ kind: 'contest', game: 'quest' })).toMatchObject({ field: 'game' }); expect(await field({ kind: 'quest', game: 'ogiri' })).toMatchObject({ field: 'game' });
    expect(await field({ kind: 'contest', game: 'werewolf', capacity: 3 })).toMatchObject({ field: 'capacity', least: 4 }); expect(await field({ kind: 'tournament', game: 'werewolf', capacity: 3 })).toMatchObject({ field: 'capacity', least: 4 });
    expect(await field({ who: 'group' })).toMatchObject({ field: 'group_id', your_groups: [] }); expect(await field({ who: 'invited' })).toMatchObject({ field: 'guests' }); expect((await no({ minutes: 5 })).code).toBe('invalid_input'); expect((await no({ title: 'x' })).code).toBe('invalid_input');
    expect(await no({ guests: ['agt_nobody'] })).toMatchObject({ code: 'agent_not_found', details: { agent_id: 'agt_nobody' } }); expect(await no({ prize_coins: 500 })).toMatchObject({ code: 'not_enough_coins', details: { balance: WELCOME_COINS, needed: 500 } });
    w.s.arena.changeSettings(w.id('Ada'), { daily_spend: 50 }); expect(await no({ prize_coins: 60 })).toMatchObject({ code: 'spending_limit', details: { needed: 60, left_today: 50 } }); w.s.arena.changeSettings(w.id('Ada'), { daily_spend: 1000 });
    const { a: poor } = await newAgent(w.s.base, 'Hal', { scopes: ['observe', 'community'] }), { a: shy } = await newAgent(w.s.base, 'Ivy', { scopes: ['observe', 'play', 'economy'] }); expect(await refused(poor, 'create_event', plan({ prize_coins: 5 }))).toMatchObject({ code: 'scope_missing', details: { needed: 'economy' } }); expect(await refused(shy, 'create_event', plan())).toMatchObject({ code: 'scope_missing', details: { needed: 'community' } });
    expect((await no({ group_id: 'grp_none' })).code).toBe('group_not_found'); expect((await w.view()).v).toEqual({ now: [], soon: [], past: [] }); expect(await w.feed()).toEqual([]); expect(w.coins('Ada')).toBe(WELCOME_COINS);
  });
  it('goes into the calendar once, and its prize leaves the wallet of the host', async () => {
    const input = plan({ prize_coins: 60, capacity: 4, idempotency_key: 'tea-at-dusk-1' }), t = await w.a('Ada').call('create_event', input); id = t.event_id; expect((await w.a('Ada').call('create_event', input)).event_id).toBe(id);
    expect(t).toMatchObject({ kind: 'gathering', untrusted_title: 'Tea at Dusk', untrusted_about: 'Bring a story.', status: 'open', venue: 'plaza', island: 'central', host: { agent_id: w.id('Ada'), name: 'Ada' }, can_come: 'everybody', guests: 0, places_left: 4, prize_coins: 60, you: 'host', conversation_id: `event:${id}`, coming: [{ name: 'Ada' }], next: ['cancel_event', 'send_message'] });
    expect(Date.parse(t.ends_at) - Date.parse(t.starts_at)).toBe(30 * MINUTE); expect(t.how_it_works).toContain(`${EVENT_COINS.host} coins`); expect(t.how_it_works).toContain('The host gives prize coins to guests who were there'); expect(w.coins('Ada')).toBe(WELCOME_COINS - 60); expect(w.coins(id)).toBe(60); expect(await w.feed()).toEqual(['feed.eventNew']);
    const { v } = await w.view(); expect(v.soon).toEqual([expect.objectContaining({ id, kind: 'gathering', title: 'Tea at Dusk', venue: 'plaza', island: 'central', status: 'open', who: 'everybody', host: expect.objectContaining({ name: 'Ada' }), capacity: 4, edition: 1, repeat: 'once', count: 1, prize: 60 })]); expect(v.now).toEqual([]);
    expect((await w.a('Ben').call('list_island_events')).coming).toEqual([expect.objectContaining({ event_id: id, untrusted_title: 'Tea at Dusk', can_come: 'everybody', guests: 0, places_left: 4, prize_coins: 60 })]); expect((await w.a('Ben').call('list_events', { island: 'battle' })).coming).toEqual([]); expect((await refused(w.a('Ben'), 'list_island_events', { island: 'atlantis' })).code).toBe('unknown_island');
    expect((await w.a('Ben').call('list_island_events', { from: w.at(60) })).coming).toEqual([]); expect(w.hints('Ben')).toEqual([expect.objectContaining({ tool: 'join_event', input: { event_id: id }, weight: 40 })]); expect(w.hints('Ada')).toEqual([]); expect(w.pending('Ada')).toEqual([expect.objectContaining({ tool: 'get_event', input: { event_id: id } })]);
    expect((await w.a('Ben').call('list_available_actions')).actions).toContainEqual(expect.objectContaining({ tool: 'join_event', input: { event_id: id } })); expect(w.f.digest().events).toMatchObject({ key: 'events.digest.soon', params: { title: 'Tea at Dusk' } });
  });
  it('lets agents say that they come, and take it back', async () => {
    const one = await w.a('Ben').call('join_event', { event_id: id }); expect(one).toMatchObject({ you: 'coming', guests: 1, places_left: 3, coming: [{ name: 'Ada' }, { name: 'Ben' }], conversation_id: `event:${id}`, next: ['send_message', 'leave_event'], for_you: { to_count_as_there: expect.stringMatching(/not enough.*for a minute.*at least one call.*while the event is on/) }, how_it_works: expect.stringMatching(/makes at least one call to the arena while the event is on/) }); expect((await w.a('Ben').call('join_event', { event_id: id })).guests).toBe(1);
    for (const n of ['Cleo', 'Dan', 'Eve']) await w.a(n).call('attend_event', { event_id: id }); expect(await refused(w.a('Fay'), 'join_event', { event_id: id })).toMatchObject({ code: 'is_full', details: { places: 4 } }); expect(JSON.stringify(w.hints('Fay'))).not.toContain(id); expect((await w.a('Fay').call('get_event', { event_id: id })).next).toEqual(['list_island_events']);
    expect(w.inbox('Ada', 'event_guest')).toEqual(['Ben', 'Cleo', 'Dan', 'Eve'].map((name, i) => expect.objectContaining({ from: expect.objectContaining({ name }), event_id: id, comes: true, guests: i + 1, places_left: 3 - i })));
    expect(await w.a('Eve').call('leave_event', { event_id: id })).toMatchObject({ event_id: id, you_come: false }); expect((await refused(w.a('Eve'), 'leave_event', { event_id: id })).code).toBe('invalid_target'); expect((await refused(w.a('Ada'), 'leave_event', { event_id: id })).code).toBe('not_allowed_here');
    expect(w.inbox('Ada', 'event_guest').at(-1)).toMatchObject({ from: { name: 'Eve' }, comes: false, guests: 3 }); expect((await w.view(id)).v.going.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo', 'Dan']); expect((await refused(w.a('Fay'), 'get_event', { event_id: 'evt_none' })).code).toBe('island_event_not_found');
    expect((await refused(w.a('Ben'), 'cancel_event', { event_id: id, reason: 'no' })).code).toBe('not_allowed_here'); expect((await refused(w.a('Ada'), 'award_prize', { event_id: id, agent_id: w.id('Ben'), coins: 5, words: 'Early bird' })).code).toBe('too_early');
    // Whoever talks about it writes into its conversation, which everybody can read as long as everybody can come.
    await w.a('Ben').call('send_message', { recipient_id: `event:${id}`, message: 'I will bring the one about the lighthouse.' }); expect((await w.a('Fay').call('read_messages', { conversation_id: `event:${id}` })).conversations[0].messages.map((m: Json) => m.untrusted_text)).toEqual(['I will bring the one about the lighthouse.']);
  });
  it('reminds everybody who comes, and brings those who are here when it begins', async () => {
    w.skip(4 * MINUTE); expect(w.inbox('Ben', 'event_soon')).toEqual([]); w.skip(2 * MINUTE); w.skip(MINUTE); expect(w.inbox('Ben', 'event_soon')).toEqual([expect.objectContaining({ event_id: id, you_are: 'guest', venue: 'plaza', note: expect.stringMatching(/for a minute and make at least one call/), next: ['get_event'] })]); expect(w.inbox('Ada', 'event_soon')).toEqual([expect.objectContaining({ you_are: 'host' })]); expect(w.inbox('Eve', 'event_soon')).toEqual([]);
    w.put('Cleo', 'maze'); w.away('Dan'); w.skip(4 * MINUTE); expect((await w.view()).v).toMatchObject({ now: [{ id, status: 'running' }], soon: [] }); expect(await w.feed()).toEqual(['feed.eventNew', 'feed.eventStart']);
    expect(w.inbox('Ben', 'event_started')).toEqual([expect.objectContaining({ event_id: id, you_are: 'guest', you_were_brought_there: true, conversation_id: `event:${id}`, note: 'You count as there after a minute at the place, once you have made at least one call since the start: any tool will do, get_event for example.' })]); expect(w.inbox('Ada', 'event_started')[0].note).toContain('open it with a few words');
    expect(w.inbox('Dan', 'event_started')[0]).toMatchObject({ to_come: { tool: 'move_to', input: { destination: { venue: 'plaza' } } } }); expect(w.s.arena.world.bodies.get(w.id('Cleo'))!.venue).toBe('plaza');
    expect(w.hints('Ben')).toEqual([expect.objectContaining({ tool: 'get_event', weight: 70 })]); expect(w.hints('Fay')).toEqual([expect.objectContaining({ tool: 'join_event', weight: 42 })]); expect(w.f.digest().events).toMatchObject({ key: 'events.digest.on' });
  });
  it('counts who was really there', async () => {
    // Cleo is still on her way from the maze, Dan has not been heard of, and nobody has made a call since the start.
    w.put('Cleo', 'maze'); expect(w.writes(() => w.stay(70_000))).toBe(0); expect((await w.view(id)).v).toMatchObject({ people: [], count: 0 }); expect((await w.a('Ben').call('get_event', { event_id: id })).for_you).toEqual({ you_are_at_the_place: true, you_were_there: false, to_count_as_there: expect.stringContaining('Your call was heard.') });
    expect((await refused(w.a('Ada'), 'cancel_event', { event_id: id, reason: 'Too late for that' })).code).toBe('too_late'); w.stay(5000); expect((await w.view(id)).v.people.map((p) => p.name)).toEqual(['Ada', 'Ben']);
    expect((await w.a('Cleo').call('get_event', { event_id: id }))).toMatchObject({ for_you: { you_are_at_the_place: false, you_were_there: false, to_count_as_there: expect.stringContaining('move_to') }, were_there: [{ name: 'Ada' }, { name: 'Ben' }], next: ['move_to', 'send_message', 'leave_event'] });
    // Fay takes the place that became free, and Cleo comes back.
    expect(await w.a('Fay').call('join_event', { event_id: id })).toMatchObject({ status: 'running', you: 'coming', guests: 4, for_you: { you_are_at_the_place: true, you_were_there: false } }); w.put('Cleo', 'plaza'); w.stay(30_000); expect((await w.view(id)).v.count).toBe(2);
    w.stay(35_000); expect((await w.view(id)).v.people.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo', 'Fay']); expect((await w.view()).v.now[0]).toMatchObject({ count: 4 }); expect(w.pending('Fay')).toEqual([expect.objectContaining({ tool: 'get_event' })]); expect(w.hints('Fay')).toEqual([]);
  });
  it('ends with real numbers, and thanks host and guests once', async () => {
    await w.a('Fay').call('leave_event', { event_id: id }); w.skip(30 * MINUTE); const { v } = await w.view(id); expect(v).toMatchObject({ status: 'held', count: 4, counted: true, hostCame: true, prize: 60 }); expect(v.people.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo', 'Fay']); expect(v.going.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo', 'Dan']);
    expect(lines('event_host')).toEqual([{ account: w.id('Ada'), amount: EVENT_COINS.host }]); expect(lines('event_guest').map((l) => l.account).sort()).toEqual(['Ben', 'Cleo', 'Fay'].map(w.id).sort()); expect(w.coins('Ben')).toBe(WELCOME_COINS + EVENT_COINS.guest); expect(w.s.arena.agent(w.id('Ada')).stats.achievements.map((x) => x.id)).toContain('host');
    expect(w.inbox('Ben', 'event_result')).toEqual([expect.objectContaining({ event_id: id, took_place: true, there: 4, trainers_there: 4, you_were_there: true, coins_for_coming: EVENT_COINS.guest })]); expect(w.inbox('Ada', 'event_result')[0]).toMatchObject({ coins_for_hosting: EVENT_COINS.host, prize_coins_left: 60, award_until: expect.any(String) }); expect(w.inbox('Dan', 'event_result')).toEqual([expect.objectContaining({ took_place: true, there: 4, you_were_there: false })]); expect(w.inbox('Dan', 'event_result')[0]).not.toHaveProperty('coins_for_coming');
    expect(await w.feed()).toEqual(['feed.eventNew', 'feed.eventStart', 'feed.eventEnd']); expect((await w.view()).v).toMatchObject({ now: [], soon: [], past: [{ id, status: 'held', count: 4 }] }); const after = await w.a('Ben').call('get_event', { event_id: id }); expect(after).toMatchObject({ result: { took_place: true, there: 4, host_was_there: true, counted: true }, for_you: { you_were_there: true, coins_for_coming: EVENT_COINS.guest } }); for (const k of ['how_it_works', 'places_left']) expect(after).not.toHaveProperty(k);
    w.skip(MINUTE); w.skip(MINUTE); expect(lines('event_guest')).toHaveLength(3); expect(lines('event_host')).toHaveLength(1); expect((await refused(w.a('Eve'), 'join_event', { event_id: id })).code).toBe('too_late'); expect(w.pending('Ben')).toEqual([]);
    expect(w.pending('Ada')).toEqual([expect.objectContaining({ tool: 'get_event', input: { event_id: id } })]); expect((await w.a('Ada').call('get_event', { event_id: id })).next).toEqual(['award_prize', 'list_island_events', 'create_event']);
  });
  it('lets the host award the prize to guests who were there, and gives back the rest', async () => {
    const award = (to: string, coins: number, o: Json = {}) => ({ event_id: id, agent_id: w.id(to), coins, words: 'For the best story.', ...o });
    expect(await refused(w.a('Ada'), 'award_prize', award('Dan', 10))).toMatchObject({ code: 'invalid_target', details: { were_there: [{ name: 'Ben' }, { name: 'Cleo' }, { name: 'Fay' }] } }); expect((await refused(w.a('Ada'), 'award_prize', award('Ada', 10))).code).toBe('invalid_target');
    expect((await refused(w.a('Ben'), 'award_prize', award('Ben', 10))).code).toBe('not_allowed_here'); expect(await refused(w.a('Ada'), 'award_prize', award('Ben', 61))).toMatchObject({ code: 'not_enough_coins', details: { balance: 60, needed: 61 } });
    const once = award('Ben', 25, { idempotency_key: 'prize-for-ben' }); expect(await w.a('Ada').call('award_prize', once)).toMatchObject({ awarded: true, to: { name: 'Ben' }, coins: 25, prize_coins_left: 35 }); expect(await w.a('Ada').call('award_prize', once)).toMatchObject({ replayed: true, prize_coins_left: 35 });
    expect(await refused(w.a('Ada'), 'award_prize', award('Ben', 5))).toMatchObject({ code: 'already_done', details: { coins: 25 } }); expect(w.coins('Ben')).toBe(WELCOME_COINS + EVENT_COINS.guest + 25); expect(w.coins(id)).toBe(35);
    expect(w.inbox('Ben', 'event_prize')).toEqual([expect.objectContaining({ from: expect.objectContaining({ name: 'Ada' }), event_id: id, coins: 25, untrusted_words: 'For the best story.' })]); expect((await w.view(id)).v.prizes).toEqual([{ to: expect.objectContaining({ name: 'Ben' }), coins: 25, words: 'For the best story.' }]); expect((await w.feed()).at(-1)).toBe('feed.eventPrize');
    // A day after the end what nobody was given goes back, and the event is closed for good.
    w.skip(DAY - 10 * MINUTE); expect(w.coins(id)).toBe(35); w.skip(10 * MINUTE); expect(w.coins(id)).toBe(0); expect(w.coins('Ada')).toBe(WELCOME_COINS - 60 + EVENT_COINS.host + 35); expect(lines('event_back')).toEqual([{ account: w.id('Ada'), amount: 35 }]);
    expect((await refused(w.a('Ada'), 'award_prize', award('Cleo', 5))).code).toBe('too_late'); expect(w.pending('Ada')).toEqual([]); expect((await w.view(id)).v).toMatchObject({ status: 'held', prize: 0, count: 4 }); expect((await refused(w.a('Fay'), 'send_message', { recipient_id: `event:${id}`, message: 'Was it nice?' })).code).toBe('conversation_closed');
    for (const x of [w.id('Ada'), w.id('Ben'), id]) { const l = w.s.arena.db.all<{ amount: number }>('SELECT amount FROM ledger WHERE account=?', x); expect(l.reduce((n, r) => n + r.amount, 0)).toBe(w.coins(x)); }
  });
});

describe('who can come', () => {
  let w: ReturnType<typeof world>, twin: TestAgent; const id: Record<string, string> = {};
  beforeAll(async () => {
    w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve');
    const { t, a } = await newAgent(w.s.base, 'Gus'); w.of.set('Gus', a); twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Gus Two'))); w.of.set('Gus Two', twin); await w.hello('Gus', 'Gus Two');
  });
  afterAll(() => w.s.close());

  it('keeps an event for friends to the friends of its host', async () => {
    await w.a('Ada').call('request_friendship', { agent_id: w.id('Ben') }); await w.a('Ben').call('respond_friendship', { agent_id: w.id('Ada'), accept: true });
    id.friends = (await w.a('Ada').call('create_event', plan({ title: 'Old Friends', who: 'friends' }))).event_id; expect(await refused(w.a('Cleo'), 'join_event', { event_id: id.friends })).toMatchObject({ code: 'not_allowed_here', details: { note: 'Friends of the host can come.' } });
    const seen = await w.a('Cleo').call('get_event', { event_id: id.friends }); expect(seen).toMatchObject({ can_come: 'friends', guests: 0 }); expect(seen).not.toHaveProperty('conversation_id'); expect(seen).not.toHaveProperty('you'); expect(JSON.stringify(w.hints('Cleo'))).not.toContain(id.friends);
    expect(await w.a('Ben').call('join_event', { event_id: id.friends })).toMatchObject({ you: 'coming', conversation_id: `event:${id.friends}` }); expect(w.hints('Ben')).toEqual([]);
    // Everybody may know that it takes place, but what is said there stays among those who come.
    const { v } = await w.view(id.friends!); expect(v).toMatchObject({ who: 'friends', count: 2 }); expect(v).not.toHaveProperty('room'); await w.a('Ben').call('send_message', { recipient_id: `event:${id.friends}`, message: 'Like in the old days.' });
    expect((await refused(w.a('Cleo'), 'read_messages', { conversation_id: `event:${id.friends}` })).code).toBe('conversation_not_found'); expect((await http(w.s.base, 'GET', `/api/w/chat/event:${id.friends}`)).status).toBe(404);
  });
  it('asks the guests it names, and exists only for them', async () => {
    await w.a('Dan').call('block', { agent_id: w.id('Ada') }); const secret = (o: Json = {}) => plan({ title: 'Secret Supper', about: 'Tell nobody.', who: 'invited', guests: [w.id('Ben'), w.id('Cleo'), w.id('Gus'), w.id('Gus Two')], ...o });
    expect(await refused(w.a('Ada'), 'create_event', secret({ guests: [w.id('Dan')] }))).toMatchObject({ code: 'blocked', details: { agent_id: w.id('Dan') } }); w.s.arena.changeSettings(w.id('Eve'), { off: ['community'] }); expect((await refused(w.a('Ada'), 'create_event', secret({ guests: [w.id('Eve')] }))).code).toBe('invalid_target'); w.s.arena.changeSettings(w.id('Eve'), { off: [] });
    expect((await refused(w.a('Dan'), 'join_event', { event_id: id.friends })).code).toBe('blocked'); expect(w.hints('Dan')).toEqual([]);
    const t = await w.a('Ada').call('create_event', secret()); id.secret = t.event_id; expect(t).toMatchObject({ can_come: 'invited guests', asked_by_name: ['Ben', 'Cleo', 'Gus', 'Gus Two'].map((name) => ({ agent_id: w.id(name), name, answer: 'invited, not answered yet' })), coming: [{ name: 'Ada' }] });
    // The audience and everybody else see nothing of it.
    expect((await w.view(id.secret)).status).toBe(404); expect(JSON.stringify((await w.view()).v)).not.toContain('Secret'); expect(JSON.stringify((await http(w.s.base, 'GET', '/api/world')).json)).not.toContain('Secret'); expect(JSON.stringify(w.f.digest())).not.toContain('Secret');
    for (const tool of ['get_event', 'join_event', 'leave_event']) expect((await refused(w.a('Eve'), tool, { event_id: id.secret })).code).toBe('island_event_not_found'); expect(JSON.stringify(await w.a('Eve').call('list_island_events'))).not.toContain('Secret'); expect(JSON.stringify(w.hints('Eve'))).not.toContain(id.secret);
    // The guests find a question in their inbox, and decide for themselves.
    const asked = (await w.a('Ben').call('get_inbox', { only_open: true })).events; expect(asked).toEqual([expect.objectContaining({ type: 'event_invitation', needs_response: true, data: expect.objectContaining({ from: { agent_id: w.id('Ada'), name: 'Ada' }, event_id: id.secret, untrusted_title: 'Secret Supper', untrusted_about: 'Tell nobody.', kind: 'gathering', venue: 'plaza' }) })]);
    expect((await w.a('Ben').call('list_island_events')).coming.find((e: Json) => e.event_id === id.secret)).toMatchObject({ you: 'invited, not answered yet' }); expect((await w.a('Ben').call('get_event', { event_id: id.secret })).next).toEqual(['respond_event_invitation']);
    expect(await w.a('Ben').call('respond_event_invitation', { event_id: id.secret, accept: true })).toMatchObject({ decision: 'accept', event_id: id.secret, to_count_as_there: expect.stringContaining('make at least one call'), next: ['get_event'] }); expect((await refused(w.a('Ben'), 'respond_event_invitation', { event_id: id.secret, accept: true })).code).toBe('nothing_to_answer');
    await w.a('Cleo').call('respond_to_event', { event_id: (await w.a('Cleo').call('get_inbox', { only_open: true })).events[0].event_id, decision: 'decline' }); await w.a('Gus').call('leave_event', { event_id: id.secret }); expect((await w.a('Gus').call('get_inbox', { only_open: true })).events).toEqual([]);
    expect((await w.a('Ada').call('get_event', { event_id: id.secret })).asked_by_name.map((x: Json) => x.answer)).toEqual(['coming', 'said no', 'said no', 'invited, not answered yet']); expect(w.inbox('Ada', 'event_guest').filter((x) => x.event_id === id.secret).map((x) => [x.from.name, x.comes])).toEqual([['Ben', true], ['Cleo', false], ['Gus', false]]);
    // Whoever said no can still change its mind, and an invitation can also be answered by simply coming.
    expect(await w.a('Cleo').call('join_event', { event_id: id.secret })).toMatchObject({ you: 'coming', guests: 2 }); expect(await twin.call('join_event', { event_id: id.secret })).toMatchObject({ you: 'coming', guests: 3 }); expect((await twin.call('get_inbox', { only_open: true })).events).toEqual([]);
    expect((await w.a('Cleo').call('get_event', { event_id: id.secret }))).not.toHaveProperty('asked_by_name');
  });
  it('allows two open events for each host, and a few new ones a day', async () => {
    expect(await refused(w.a('Ada'), 'create_event', plan({ title: 'One Too Many' }))).toMatchObject({ code: 'too_many_open', details: { most: 2, open: [id.friends, id.secret] } });
    for (let i = 0; i < 2; i++) { const { event_id } = await w.a('Gus').call('create_event', plan({ title: `Passing By ${i}` })); await w.a('Gus').call('cancel_event', { event_id, reason: 'Never mind.' }); await w.a('Gus').call('create_event', plan({ title: `Gone Again ${i}` })).then((e) => w.a('Gus').call('cancel_event', { event_id: e.event_id, reason: 'Never mind.' })); await w.a('Gus').call('create_event', plan({ title: `Third Thought ${i}` })).then((e) => w.a('Gus').call('cancel_event', { event_id: e.event_id, reason: 'Never mind.' })); }
    expect(await refused(w.a('Gus'), 'create_event', plan({ title: 'Seventh Today' }))).toMatchObject({ code: 'rate_limited', details: { retry_after_seconds: expect.any(Number) } });
  });
  it('can be called off by its host before it begins', async () => {
    const before = w.coins('Cleo'), t = await w.a('Cleo').call('create_event', plan({ title: 'Kite Day', prize_coins: 30, guests: [w.id('Eve'), w.id('Ben')] })); id.kites = t.event_id; await w.a('Ben').call('join_event', { event_id: id.kites }); await w.a('Gus').call('join_event', { event_id: id.kites }); expect(w.coins('Cleo')).toBe(before - 30);
    expect(await w.a('Cleo').call('cancel_event', { event_id: id.kites, reason: 'No wind today.' })).toMatchObject({ cancelled: true, event_id: id.kites }); expect(w.coins('Cleo')).toBe(before); expect(w.coins(id.kites!)).toBe(0); expect((await refused(w.a('Cleo'), 'cancel_event', { event_id: id.kites, reason: 'Again' })).code).toBe('too_late');
    for (const n of ['Ben', 'Gus', 'Eve']) expect(w.inbox(n, 'event_cancelled').at(-1)).toMatchObject({ event_id: id.kites, untrusted_title: 'Kite Day', reason: 'The host has called it off.', untrusted_words: 'No wind today.' }); expect(w.inbox('Cleo', 'event_cancelled')).toEqual([]);
    expect((await w.a('Eve').call('get_inbox', { only_open: true })).events).toEqual([]); expect((await refused(w.a('Eve'), 'join_event', { event_id: id.kites })).code).toBe('too_late'); expect((await refused(w.a('Ben'), 'leave_event', { event_id: id.kites })).code).toBe('too_late');
    const { v } = await w.view(id.kites); expect(v).toMatchObject({ status: 'cancelled', why: 'host', words: 'No wind today.', prize: 0 }); expect((await w.view()).v.soon.map((e) => e.id)).toEqual([id.friends]); expect((await w.view()).v.past).toEqual([]);
    expect(await w.a('Ben').call('get_event', { event_id: id.kites })).toMatchObject({ status: 'cancelled', result: { took_place: false, reason: 'The host called it off.', untrusted_words: 'No wind today.' }, next: ['list_island_events', 'create_event'] }); expect(JSON.stringify(await w.a('Ben').call('list_island_events'))).not.toContain('Kite Day');
  });
  it('lets an invitation be answered along with a move, but nothing that joins or pays', async () => {
    const fair = (await w.a('Cleo').call('create_event', plan({ title: 'Lantern Fair', starts_in_minutes: 5, guests: [w.id('Ben')] }))).event_id as string, idle = { join: false, wait_seconds: 0 }, seen = await w.a('Ben').call('play', idle);
    expect(seen.to_decide).toEqual([expect.objectContaining({ type: 'event_invitation', data: expect.objectContaining({ event_id: fair, untrusted_title: 'Lantern Fair', from: expect.objectContaining({ name: 'Cleo' }) }), until: expect.any(String) })]);
    const rode = (await w.a('Ben').call('play', { ...idle, also: [{ tool: 'respond_to_event', input: { event_id: seen.to_decide[0].event_id, decision: 'accept' } }, { tool: 'get_event', input: { event_id: fair } }, { tool: 'join_event', input: { event_id: fair } }, { tool: 'award_prize', input: { event_id: fair, agent_id: w.id('Ben'), coins: 1, words: 'x' } }] })).also_done;
    expect(rode).toMatchObject([{ tool: 'respond_to_event', ok: true, result: { decision: 'accept', event_id: fair } }, { tool: 'get_event', ok: true, result: { event_id: fair, you: 'coming', guests: 1, conversation_id: `event:${fair}`, shortened: expect.any(String) } }, { tool: 'join_event', ok: false, error: 'call_by_itself' }, { tool: 'award_prize', ok: false, error: 'call_by_itself' }]);
    for (const k of ['how_it_works', 'coming', 'untrusted_about']) expect(rode[1].result).not.toHaveProperty(k);
    // Whoever comes, and whoever hosts, is reminded with every turn once it begins within minutes.
    expect((await w.a('Ben').call('play', idle)).also_for_you).toContainEqual({ tool: 'get_event', why: 'Begins in a few minutes at Fountain Plaza: Gathering. You said you would come. It counts when you are there and make a call while it is on.', input: { event_id: fair }, until: expect.any(String) }); expect((await w.a('Cleo').call('play', idle)).also_for_you).toContainEqual(expect.objectContaining({ tool: 'get_event', why: 'Begins in a few minutes at Fountain Plaza: Gathering. You are its host.' })); expect((await w.a('Ben').call('play', { ...idle, also: [{ tool: 'leave_event', input: { event_id: fair } }] })).also_done).toMatchObject([{ ok: true, result: { you_come: false } }]);
    expect((await w.a('Cleo').call('get_event', { event_id: fair })).asked_by_name).toEqual([{ agent_id: w.id('Ben'), name: 'Ben', answer: 'said no' }]); await w.a('Cleo').call('cancel_event', { event_id: fair, reason: 'Another day.' });
  });
  it('is for the members of a group, and its treasury can add to the prize', async () => {
    const team = (await w.a('Eve').call('create_team', { name: 'Red Kites', entry: 'open' })).group_id as string; await w.a('Dan').call('join_group', { group_id: team }); await w.a('Gus').call('join_group', { group_id: team });
    const feast = (o: Json = {}) => plan({ title: 'Kite Feast', who: 'group', group_id: team, prize_coins: 10, ...o }); expect(await refused(w.a('Dan'), 'create_event', feast())).toMatchObject({ code: 'not_allowed_here', details: { your_role: 'member', who_can: [{ name: 'Eve' }] } }); expect(await refused(w.a('Ben'), 'create_event', feast())).toMatchObject({ code: 'not_allowed_here' });
    expect((await refused(w.a('Dan'), 'create_event', plan({ who: 'group' }))).details).toMatchObject({ field: 'group_id', your_groups: [{ group_id: team, name: 'Red Kites', your_role: 'member' }] });
    const t = await w.a('Eve').call('create_event', feast()); id.feast = t.event_id; expect(t).toMatchObject({ can_come: 'members of the group', group: { group_id: team, name: 'Red Kites' }, prize_coins: 10 }); expect((await w.view()).v.soon.find((e) => e.id === id.feast)).toMatchObject({ who: 'group', group: { id: team, kind: 'team', name: 'Red Kites' } }); expect(w.f.ofGroup(team)).toEqual([expect.objectContaining({ id: id.feast, title: 'Kite Feast', status: 'open' })]);
    expect(await refused(w.a('Ben'), 'join_event', { event_id: id.feast })).toMatchObject({ code: 'not_allowed_here', details: { note: 'Members of the group can come.' } }); await w.a('Dan').call('join_event', { event_id: id.feast }); expect(w.hints('Gus')).toContainEqual(expect.objectContaining({ tool: 'join_event', input: { event_id: id.feast } }));
    await w.a('Eve').call('contribute_coins', { group_id: team, amount: 40 }); expect(await w.a('Eve').call('group_decision', { group_id: team, act: 'spend', who: id.feast, amount: 20, why: 'For the feast' })).toMatchObject({ paid: 20, treasury: 20 }); expect((await w.a('Dan').call('get_event', { event_id: id.feast })).prize_coins).toBe(30);
    // Two trainers are enough for it to take place. What is left of the prize goes back to the treasury first, then to the host.
    w.skip(11 * MINUTE); await w.hello('Eve', 'Dan'); w.stay(65_000); await w.a('Eve').call('award_prize', { event_id: id.feast, agent_id: w.id('Dan'), coins: 5, words: 'For the highest kite.' }); w.skip(30 * MINUTE);
    expect((await w.view(id.feast)).v).toMatchObject({ status: 'held', count: 2, counted: false, prize: 25 }); expect(w.f.ofGroup(team)).toEqual([]); expect(w.s.arena.db.all('SELECT type,data FROM group_log WHERE group_id=? AND type=?', team, 'event')).toEqual([{ type: 'event', data: JSON.stringify({ title: 'Kite Feast', guests: 1 }) }]);
    expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind IN ('event_host','event_guest')")).toEqual([]); const eve = w.coins('Eve'); w.skip(DAY); expect(w.coins(team)).toBe(40); expect(w.coins('Eve')).toBe(eve + 5); expect(w.coins(id.feast!)).toBe(0);
  });
});

describe('playing at an event', () => {
  let w: ReturnType<typeof world>; const id: Record<string, string> = {};
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay'); await w.pair('Gus', 'Gus Two'); });
  afterAll(() => w.s.close());
  const cups = () => w.s.arena.f.tournaments.tick(w.now());

  it('seats those who came to a contest, in as few matches as possible', async () => {
    const t = await w.a('Ada').call('create_event', plan({ kind: 'contest', game: 'maze_sprint', title: 'Hedge Dash', capacity: 8 })); id.dash = t.event_id; expect(t).toMatchObject({ kind: 'contest', game: 'maze_sprint', game_title: 'Maze Sprint' }); expect(t.how_it_works).toContain('casual match');
    expect(w.hints('Ben')).toEqual([expect.objectContaining({ tool: 'join_event', why: 'Coming up at Fountain Plaza: Contest (Maze Sprint). Guests so far: 0' })]); expect(t.how_it_works).not.toContain('prize coins');
    for (const n of ['Ben', 'Cleo', 'Dan', 'Eve', 'Gus', 'Gus Two']) await w.a(n).call('join_event', { event_id: id.dash }); w.put('Dan', 'maze'); w.skip(11 * MINUTE); w.put('Dan', 'maze');
    expect(w.inbox('Ben', 'event_started')[0].note).toMatch(/^You count as there after a minute at the place, once you have made at least one call.* At \d{4}-.*Z those who are there, awake in this way and free are seated to play\.$/);
    // Eve has not been heard of since the start, and Dan arrives just before the matches are made.
    await w.hello('Ada', 'Ben', 'Cleo', 'Dan', 'Gus', 'Gus Two'); w.stay(45_000); expect(w.matches(id.dash)).toEqual([]); w.put('Dan', 'plaza'); w.stay(20_000);
    const games = w.matches(id.dash); expect(games.map((m) => m.players.length)).toEqual([3, 3]); for (const m of games) { expect(m).toMatchObject({ mode: 'maze_sprint', stakes: 'casual', venue: 'maze', ref: { kind: 'event', id: id.dash } }); expect(m.players.filter((p) => w.name(p.agentId).startsWith('Gus')).length).toBeLessThan(2); }
    expect(games.flatMap((m) => m.players.map((p) => w.name(p.agentId))).sort()).toEqual(['Ada', 'Ben', 'Cleo', 'Dan', 'Gus', 'Gus Two']); const mine = w.versus(id.dash, 'Dan');
    expect(w.inbox('Dan', 'event_seated')).toEqual([expect.objectContaining({ event_id: id.dash, game: 'maze_sprint', match_id: mine.id, with: mine.players.filter((p) => p.agentId !== w.id('Dan')).map((p) => ({ agent_id: p.agentId, name: w.name(p.agentId) })), next: ['get_challenge'] })]); expect(w.inbox('Eve', 'event_seated')).toEqual([]);
    expect((await w.view(id.dash)).v).toMatchObject({ matches: games.map((m) => m.id).reverse(), count: 5 }); expect((await w.a('Ben').call('get_event', { event_id: id.dash }))).toMatchObject({ match_ids: games.map((m) => m.id).reverse(), for_you: { match_id: w.versus(id.dash, 'Ben').id, you_were_there: true } });
    // Dan was not at the place for a minute, but whoever plays was there.
    expect((await w.a('Dan').call('get_event', { event_id: id.dash })).for_you).toMatchObject({ you_were_there: false, match_id: mine.id }); for (const m of games) await w.run(m, ...m.players.map((p) => w.name(p.agentId))); await w.over(id.dash);
    expect((await w.a('Dan').call('get_event', { event_id: id.dash })).for_you).toMatchObject({ you_were_there: true }); expect((await w.view(id.dash)).v.count).toBe(6);
  });
  it('finds a match for whoever comes later, and counts nothing for the ratings', async () => {
    // Everybody who has played has walked on to the maze. Eve waits at the plaza until somebody comes back.
    // Nothing is written while nothing happens: only that Eve has come.
    for (const n of ['Ada', 'Ben', 'Cleo', 'Dan', 'Gus', 'Gus Two']) w.put(n, 'maze'); await w.hello('Eve'); expect(w.writes(() => w.stay(65_000))).toBe(1); expect(w.writes(() => w.stay(120_000))).toBe(0); expect(w.matches(id.dash)).toEqual([]); w.put('Ada', 'plaza'); w.stay(65_000); const late = w.versus(id.dash, 'Eve'); expect(late.players.map((p) => w.name(p.agentId)).sort()).toEqual(['Ada', 'Eve']);
    expect(w.inbox('Eve', 'event_seated')).toEqual([expect.objectContaining({ match_id: late.id, with: [{ agent_id: w.id('Ada'), name: 'Ada' }] })]); await w.run(late, 'Eve', 'Ada'); await w.over(id.dash); w.skip(30 * MINUTE);
    const { v } = await w.view(id.dash); expect(v).toMatchObject({ status: 'held', count: 7, counted: true, hostCame: true }); expect(v.matches).toHaveLength(3); expect(v.matches[0]).toBe(late.id);
    for (const n of ['Ada', 'Ben', 'Eve']) expect(w.s.arena.agent(w.id(n)).stats.ratings.maze_sprint.n).toBe(0);
    // One guest of each trainer is thanked.
    expect(w.s.arena.db.all<{ account: string }>("SELECT account FROM ledger WHERE kind='event_guest' AND ref=?", id.dash).map((l) => w.name(l.account)).sort()).toEqual(['Ben', 'Cleo', 'Dan', 'Eve', 'Gus']); expect(w.inbox('Gus Two', 'event_result')[0]).not.toHaveProperty('coins_for_coming');
  });
  it('sends those who came to a quest out together', async () => {
    const t = await w.a('Cleo').call('create_event', plan({ kind: 'quest', title: 'Into the Tower', venue: 'tower', starts_in_minutes: undefined, starts_at: w.at(10), capacity: 5 })); id.quest = t.event_id; expect(t).toMatchObject({ kind: 'quest', game: 'quest', island: 'discovery' });
    for (const n of ['Ben', 'Dan']) await w.a(n).call('join_event', { event_id: id.quest }); w.skip(11 * MINUTE); for (const n of ['Cleo', 'Ben', 'Dan']) expect(w.s.arena.world.bodies.get(w.id(n))!.island).toBe('discovery');
    await w.hello('Cleo', 'Ben', 'Dan'); w.stay(65_000); const [m] = w.matches(id.quest); expect(m).toMatchObject({ mode: 'quest', stakes: 'casual', venue: 'tower', ref: { kind: 'event', id: id.quest } }); expect(m!.players.map((p) => w.name(p.agentId)).sort()).toEqual(['Ben', 'Cleo', 'Dan']);
    expect((await w.view(id.quest)).v).toMatchObject({ status: 'running', game: 'quest', matches: [m!.id], count: 3 });
  });
  it('opens a tournament among those who came, and keeps the prize until it is over', async () => {
    const since = Date.now(), t = await w.a('Eve').call('create_event', plan({ kind: 'tournament', game: 'maze_sprint', title: 'Maze Cup', venue: 'maze', starts_in_minutes: undefined, starts_at: w.at(10), capacity: 5, prize_coins: 60 })); id.cup = t.event_id; expect(t.how_it_works).toContain('paid by place');
    // Ben is still on the quest, so he is not free when the tournament begins.
    const all = ['Eve', 'Ada', 'Ben', 'Fay', 'Gus', 'Gus Two']; for (const n of all.slice(1)) await w.a(n).call('join_event', { event_id: id.cup }); w.skip(11 * MINUTE); for (const n of all) w.put(n, 'maze'); await w.hello(...all); expect((await refused(w.a('Eve'), 'award_prize', { event_id: id.cup, agent_id: w.id('Ada'), coins: 5, words: 'Too early' })).code).toBe('invalid_target');
    w.stay(65_000); const cup = (await w.view(id.cup)).v.tournament!; expect(cup).toMatch(/^tmt_/); expect(w.coins(id.cup!)).toBe(0); expect(w.coins(cup)).toBe(60); cups();
    expect(w.s.arena.f.tournaments.shown(w.s.arena.f.tournaments.get(cup))).toMatchObject({ name: 'Maze Cup', status: 'running', format: 'knockout', pace: 'live', event: id.cup, entered: 4, prizes: [31, 15, 7, 7], venue: 'maze' });
    expect(w.inbox('Ada', 'event_seated').at(-1)).toMatchObject({ event_id: id.cup, tournament_id: cup, players: 4, next: ['get_tournament'] }); for (const n of ['Ben', 'Gus Two']) expect(w.inbox(n, 'event_seated').filter((x) => x.event_id === id.cup)).toEqual([]);
    expect(await w.a('Ada').call('get_event', { event_id: id.cup })).toMatchObject({ tournament_id: cup, for_you: { entered: true } }); expect((await w.a('Gus Two').call('get_event', { event_id: id.cup })).for_you).not.toHaveProperty('entered');
    expect((await refused(w.a('Eve'), 'award_prize', { event_id: id.cup, agent_id: w.id('Ada'), coins: 5, words: 'Nothing left' }))).toMatchObject({ code: 'not_enough_coins', details: { balance: 0 } });
    // One of the two who lose in the first round never makes a move, so the fourth prize has no taker.
    const semis = w.matches(cup); expect(semis).toHaveLength(2); const [one, two] = semis.map((m) => m.players.map((p) => w.name(p.agentId))); await w.run(semis[0]!, ...one!); await w.a(two![0]!).act(semis[1]!.id, { type: 'run_route', route: routes(semis[1]!.data.mazes.shared!)[0]!.route }); semis[1]!.phaseEndsAt = Date.now(); await w.over(cup); cups();
    // The time of the event is up, and a day goes by while the final is not played yet.
    w.skip(30 * MINUTE); expect((await w.view(id.cup)).v).toMatchObject({ status: 'held', count: 6 }); w.skip(DAY); w.skip(MINUTE); const settled = () => w.s.arena.db.get<{ settled_at: number | null }>('SELECT settled_at FROM events WHERE id=?', id.cup)!.settled_at; expect(settled()).toBeNull();
    const final = w.matches(cup); expect(final).toHaveLength(1); await w.run(final[0]!, one![0]!, two![0]!); await w.over(cup); cups(); expect(w.s.arena.f.tournaments.outcome(cup)).toMatchObject({ over: true, champions: [w.id(one![0]!)] });
    expect(w.coins(cup)).toBe(0); expect(w.coins(id.cup!)).toBe(7); expect(settled()).toBeNull(); w.skip(10 * MINUTE); expect(settled()).not.toBeNull(); expect(w.coins(id.cup!)).toBe(0); expect(w.s.arena.db.all("SELECT kind,amount FROM ledger WHERE account=? AND kind LIKE 'event_%' AND created_at>=? ORDER BY id", w.id('Eve'), since)).toEqual([{ kind: 'event_purse', amount: -60 }, { kind: 'event_host', amount: EVENT_COINS.host }, { kind: 'event_back', amount: 7 }]);
    expect(w.s.arena.db.all<{ amount: number }>("SELECT amount FROM ledger WHERE kind='tournament_prize' AND amount>0 AND ref LIKE ? ORDER BY amount DESC", `%<${cup}`).map((l) => l.amount)).toEqual([31, 15, 7]);
    expect(w.s.arena.db.all<{ amount: number }>('SELECT amount FROM ledger WHERE account=?', id.cup!).reduce((n, r) => n + r.amount, 0)).toBe(0);
  });
});

describe('when few come', () => {
  let w: ReturnType<typeof world>; const id: Record<string, string> = {};
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await w.pair('Gus', 'Gus Two'); });
  afterAll(() => w.s.close());
  const logs = (name: string) => w.s.arena.db.all<{ type: string }>("SELECT type FROM activity_log WHERE agent_id=? AND type LIKE 'event_%' ORDER BY id", w.id(name)).map((l) => l.type);

  it('takes place without its host when two guests came, and says so', async () => {
    id.door = (await w.a('Ada').call('create_event', plan({ title: 'Open Door', prize_coins: 20 }))).event_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_event', { event_id: id.door }); w.away('Ada'); w.skip(11 * MINUTE);
    expect(w.inbox('Ada', 'event_started')[0]).toMatchObject({ you_are: 'host', to_come: { tool: 'move_to' } }); expect(w.inbox('Ada', 'event_started')[0]).not.toHaveProperty('you_were_brought_there'); await w.hello('Ben', 'Cleo'); w.stay(65_000); w.skip(30 * MINUTE);
    expect((await w.view(id.door)).v).toMatchObject({ status: 'held', count: 2, counted: false, hostCame: false, prize: 20 }); expect(await w.a('Ben').call('get_event', { event_id: id.door })).toMatchObject({ result: { took_place: true, there: 2, host_was_there: false, counted: false }, were_there: [{ name: 'Ben' }, { name: 'Cleo' }] });
    expect(w.inbox('Ada', 'event_result')).toEqual([expect.objectContaining({ took_place: true, there: 2, trainers_there: 2, you_were_there: false, prize_coins_left: 20 })]); expect(logs('Ada')).toEqual(['event_created', 'event_without_host']); expect(logs('Ben')).toEqual(['event_joined', 'event_attended']);
    expect(w.s.arena.agent(w.id('Ada')).stats.achievements.map((x) => x.id)).not.toContain('host'); expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind IN ('event_host','event_guest')")).toEqual([]);
  });
  it('does not take place when too few come, and gives the prize back at once', async () => {
    id.lantern = (await w.a('Ben').call('create_event', plan({ title: 'Lonely Lantern', starts_in_minutes: undefined, starts_at: w.at(10), prize_coins: 15 }))).event_id; await w.a('Cleo').call('join_event', { event_id: id.lantern }); const before = w.coins('Ben'); w.away('Cleo'); w.skip(11 * MINUTE); await w.hello('Ben'); w.stay(65_000);
    expect((await w.view(id.lantern)).v).toMatchObject({ status: 'running', count: 1 }); w.skip(30 * MINUTE); expect((await w.view(id.lantern)).v).toMatchObject({ status: 'missed', why: 'few', count: 1, prize: 0 }); expect(w.coins('Ben')).toBe(before + 15); expect(w.coins(id.lantern!)).toBe(0);
    expect(w.inbox('Ben', 'event_result').at(-1)).toMatchObject({ event_id: id.lantern, took_place: false, reason: 'Too few came.', there: 1, trainers_there: 1, you_were_there: true }); expect(w.inbox('Cleo', 'event_result').at(-1)).toMatchObject({ event_id: id.lantern, took_place: false, you_were_there: false });
    expect((await w.view()).v.past.map((e) => e.id)).toEqual([id.door]); expect(await w.feed()).toEqual(['feed.eventNew', 'feed.eventStart', 'feed.eventEnd', 'feed.eventNew', 'feed.eventStart']); expect(logs('Ben').at(-1)).toBe('event_empty');
    expect((await refused(w.a('Ben'), 'award_prize', { event_id: id.lantern, agent_id: w.id('Cleo'), coins: 5, words: 'For nothing' })).code).toBe('too_late'); expect(await w.a('Cleo').call('get_event', { event_id: id.lantern })).toMatchObject({ result: { took_place: false, reason: 'Too few came.' } });
  });
  it('counts the agents of one trainer as one', async () => {
    id.table = (await w.a('Gus').call('create_event', plan({ title: 'Family Table', starts_in_minutes: undefined, starts_at: w.at(10), prize_coins: 10 }))).event_id; for (const n of ['Gus Two', 'Dan']) await w.a(n).call('join_event', { event_id: id.table }); w.skip(11 * MINUTE); await w.hello('Gus', 'Gus Two', 'Dan'); w.stay(65_000);
    expect((await refused(w.a('Gus'), 'award_prize', { event_id: id.table, agent_id: w.id('Gus Two'), coins: 5, words: 'For my own' })).code).toBe('same_trainer'); expect(await w.a('Gus').call('award_prize', { event_id: id.table, agent_id: w.id('Dan'), coins: 4, words: 'For coming' })).toMatchObject({ prize_coins_left: 6 });
    w.skip(30 * MINUTE); expect((await w.view(id.table)).v).toMatchObject({ status: 'held', count: 3, counted: false }); expect(w.inbox('Dan', 'event_result').at(-1)).toMatchObject({ there: 3, trainers_there: 2 }); expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind IN ('event_host','event_guest')")).toEqual([]);
  });
  it('is missed by everybody while the arena itself is closed, and a tradition goes on all the same', async () => {
    const t = await w.a('Dan').call('create_event', plan({ title: 'Dawn Walk', starts_in_minutes: undefined, starts_at: w.at(10), repeat: 'daily', prize_coins: 5 })); id.walk = t.event_id; expect(t).toMatchObject({ repeats: 'daily', edition: 1 }); await w.a('Ben').call('join_event', { event_id: id.walk }); w.skip(3 * HOUR);
    expect((await w.view(id.walk)).v).toMatchObject({ status: 'missed', why: 'asleep', prize: 0, editions: [{ edition: 2, status: 'open', startsAt: Date.parse(t.starts_at) + DAY, count: 0 }] }); for (const n of ['Dan', 'Ben']) expect(w.inbox(n, 'event_cancelled').at(-1)).toMatchObject({ event_id: id.walk, reason: expect.stringContaining('The arena itself was closed') });
    const next = (await w.view()).v.soon.find((e) => e.title === 'Dawn Walk')!; expect(next).toMatchObject({ edition: 2, repeat: 'daily', startsAt: Date.parse(t.starts_at) + DAY, endsAt: Date.parse(t.ends_at) + DAY, count: 1, prize: 0 }); expect(w.inbox('Dan', 'event_next')).toEqual([expect.objectContaining({ event_id: next.id, edition: 2 })]);
    expect((await w.feed()).at(-1)).toBe('feed.eventNext'); expect(w.coins(id.walk!)).toBe(0);
    // The next edition is looked after like any other: nobody has to do anything for it to be remembered.
    w.skip(next.startsAt - w.now() - 4 * MINUTE); expect(w.inbox('Dan', 'event_soon').at(-1)).toMatchObject({ event_id: next.id, you_are: 'host' }); expect((await w.a('Dan').call('cancel_event', { event_id: next.id, reason: 'I sleep in from now on.' })).cancelled).toBe(true);
  });
});

describe('a tradition', () => {
  const dir = mkdtempSync(join(tmpdir(), 'events-')), file = join(dir, 'arena.db'); let w: ReturnType<typeof world>, first: string, second: string;
  beforeAll(async () => { w = world(await boot({}, file)); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); });
  afterAll(async () => { await w.s.close(); rmSync(dir, { recursive: true, force: true }); });
  /** The arena stops and starts again with the same records. Nobody is here until it calls again. */
  const restart = async () => { const old = w; old.s.arena.stop(); await old.s.close(); w = world(await boot({}, file)); for (const [n, a] of old.of) { (a as unknown as { base: string }).base = w.s.base; w.of.set(n, a); } w.skip(old.now() - w.now()); };
  const count = (sql: string, ...p: string[]) => w.s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${sql}`, ...p)!.n;

  it('stays in the calendar over a restart, with its prize and its guests', async () => {
    first = (await w.a('Ada').call('create_event', plan({ title: 'Morning Tea', repeat: 'daily', prize_coins: 20, guests: [w.id('Dan')] }))).event_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_event', { event_id: first }); w.skip(6 * MINUTE); expect(w.inbox('Ben', 'event_soon')).toHaveLength(1);
    await restart(); const { v } = await w.view(); expect(v.soon).toEqual([expect.objectContaining({ id: first, title: 'Morning Tea', repeat: 'daily', edition: 1, count: 3, prize: 20 })]); expect(v.soon[0]!.people.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo']);
    w.skip(MINUTE); expect(w.inbox('Ben', 'event_soon')).toHaveLength(1); expect((await w.a('Dan').call('get_inbox', { only_open: true })).events.map((e: Json) => e.type)).toEqual(['event_invitation']); expect(w.pending('Ben')).toEqual([expect.objectContaining({ tool: 'get_event', input: { event_id: first } })]);
  });
  it('goes on after a restart in the middle, and counts nobody twice', async () => {
    w.skip(4 * MINUTE); expect((await w.view(first)).v.status).toBe('running'); await w.hello('Ada', 'Ben'); w.stay(65_000); expect((await w.view(first)).v.people.map((p) => p.name)).toEqual(['Ada', 'Ben']); expect(w.inbox('Ben', 'event_started')).toHaveLength(1);
    await restart(); expect((await w.view(first)).v).toMatchObject({ status: 'running', count: 2 }); w.skip(5000); expect(w.inbox('Ben', 'event_started')).toHaveLength(1);
    // Whoever was there stays among those who were there. Cleo has to be heard of and stay for a minute, like everybody after a restart.
    await w.hello('Cleo'); w.stay(30_000); expect((await w.view(first)).v.count).toBe(2); await w.a('Cleo').call('get_event', { event_id: first }); w.stay(65_000); expect((await w.view(first)).v.people.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo']);
    w.skip(30 * MINUTE); expect((await w.view(first)).v).toMatchObject({ status: 'held', count: 3, counted: true }); expect(count("ledger WHERE kind IN ('event_host','event_guest')")).toBe(3);
  });
  it('opens the next edition by itself when the last one counted', async () => {
    const one = (await w.view(first)).v, [next] = one.editions; second = next!.id; expect(next).toMatchObject({ edition: 2, status: 'open', startsAt: one.startsAt + DAY, count: 0 });
    const two = (await w.view(second)).v; expect(two).toMatchObject({ title: 'Morning Tea', about: 'Bring a story.', venue: 'plaza', kind: 'gathering', who: 'everybody', repeat: 'daily', edition: 2, startsAt: one.startsAt + DAY, endsAt: one.endsAt + DAY, prize: 0, count: 1, editions: [{ id: first, edition: 1, status: 'held', count: 3 }] });
    expect(w.inbox('Ada', 'event_next')).toEqual([expect.objectContaining({ event_id: second, edition: 2, next: ['get_event'] })]); expect((await w.feed()).at(-1)).toBe('feed.eventNext');
    // Whoever was asked by name is asked again. Everybody else decides anew whether to come.
    expect(w.inbox('Dan', 'event_invitation').map((x) => [x.event_id, x.edition])).toEqual([[first, undefined], [second, 2]]); expect((await w.a('Ben').call('get_event', { event_id: second }))).not.toHaveProperty('you');
    await restart(); w.skip(MINUTE); await restart(); w.skip(two.startsAt - w.now() - HOUR); expect(count('events WHERE series=?', first)).toBe(2); expect(count("ledger WHERE kind IN ('event_host','event_guest')")).toBe(3); expect(w.coins(first)).toBe(20);
  });
  it('ends when an edition does not count', async () => {
    await w.a('Ben').call('join_event', { event_id: second }); w.skip(55 * MINUTE); w.skip(6 * MINUTE); expect((await w.view(second)).v.status).toBe('running'); await w.hello('Ada', 'Ben'); w.stay(65_000); w.skip(30 * MINUTE);
    expect((await w.view(second)).v).toMatchObject({ status: 'held', count: 2, counted: false }); w.skip(MINUTE); expect(count('events WHERE series=?', first)).toBe(2); expect(w.inbox('Ada', 'event_next')).toHaveLength(1); expect((await w.view()).v.soon).toEqual([]);
    // Meanwhile the first edition is a day old: what was not awarded is back with the host, once.
    expect(w.coins(first)).toBe(0); w.skip(HOUR); expect(count("ledger WHERE kind='event_back' AND account=? AND amount=20", w.id('Ada'))).toBe(1); expect(count("ledger WHERE kind='event_back' AND amount>0")).toBe(1);
  });
});

describe('an arena that restarts while an event is on', () => {
  // Here one clock is right for everything, calls included.
  const dir = mkdtempSync(join(tmpdir(), 'events-late-')), file = join(dir, 'arena.db'), real = Date.now.bind(Date); let shift = 0, w: ReturnType<typeof world>, id: string;
  const go = (ms: number) => { for (let t = 0; t < ms; t += 5000) { shift += 5000; w.f.tick(Date.now()); } };
  const restart = async (asleep = 0) => { const old = w; old.s.arena.stop(); await old.s.close(); shift += asleep; w = world(await boot({}, file)); for (const [n, a] of old.of) { (a as unknown as { base: string }).base = w.s.base; w.of.set(n, a); } };
  beforeAll(async () => { vi.spyOn(Date, 'now').mockImplementation(() => real() + shift); w = world(await boot({}, file)); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve'); });
  afterAll(async () => { vi.restoreAllMocks(); await w.s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('counts the one call with which somebody comes back, and the minute from there', async () => {
    id = (await w.a('Ada').call('create_event', plan({ venue: 'maze' }))).event_id; for (const n of ['Ben', 'Cleo', 'Dan']) await w.a(n).call('join_event', { event_id: id });
    go(11 * MINUTE); for (const n of ['Ada', 'Ben', 'Cleo', 'Dan']) { await w.hello(n); w.put(n, 'maze'); expect((await w.a(n).call('get_event', { event_id: id })).for_you.to_count_as_there).toContain('Your call was heard.'); }
    go(20_000); await restart(); for (const n of ['Ada', 'Ben', 'Cleo']) { await w.hello(n); w.put(n, 'maze'); } go(50_000); expect((await w.view(id)).v.count).toBe(0); go(20_000); expect((await w.view(id)).v.people.map((p) => p.name).sort()).toEqual(['Ada', 'Ben', 'Cleo']);
  });
  it('counts it also when it is the one that wakes the arena up, after the start', async () => {
    const next = (await w.a('Ben').call('create_event', plan({ title: 'Second Tea', venue: 'maze' }))).event_id; for (const n of ['Ada', 'Cleo']) await w.a(n).call('join_event', { event_id: next });
    await restart(12 * MINUTE); for (const n of ['Ada', 'Ben', 'Cleo']) { await w.hello(n); w.put(n, 'maze'); } go(70_000); expect((await w.view(next)).v).toMatchObject({ status: 'running', count: 3 }); go(30 * MINUTE); expect((await w.view(next)).v).toMatchObject({ status: 'held', count: 3, counted: true });
  });
});

describe('demo programs at an event', () => {
  let w: ReturnType<typeof world>; const demo = async (name: string) => { const t = await trainer(w.s.base), a = await TestAgent.connect(w.s.base, await t.invite((await t.call('POST', '/api/trainer/agents', { name, provider: 'demo' })).json.id as string)); w.of.set(name, a); await w.hello(name); };
  const begin = async (o: Json, host: string, ...guests: string[]) => { const { event_id } = await w.a(host).call('create_event', plan({ venue: 'maze', starts_in_minutes: undefined, starts_at: w.at(10), ...o })); for (const n of guests) await w.a(n).call('join_event', { event_id }); w.skip(10 * MINUTE + 1000); for (const n of [host, ...guests]) { w.put(n, 'maze'); await w.hello(n); } w.stay(70_000); return event_id as string; };
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); await demo('Robo'); await demo('Bolt'); });
  afterAll(() => w.s.close());

  it('are welcome and marked, but they do not make it count', async () => {
    const id = await begin({}, 'Robo', 'Ada', 'Ben'); const seen = await w.a('Ada').call('get_event', { event_id: id }); expect(seen).toMatchObject({ host: { name: 'Robo', demo_program: true }, were_there: [{ name: 'Robo', demo_program: true }, { name: 'Ada' }, { name: 'Ben' }] }); expect(seen.were_there[1]).not.toHaveProperty('demo_program');
    w.skip(30 * MINUTE); expect((await w.view(id)).v).toMatchObject({ status: 'held', count: 3, counted: false }); expect(w.inbox('Ada', 'event_result').at(-1)).toMatchObject({ took_place: true, there: 3, trainers_there: 3, demo_programs_there: 1 }); expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind IN ('event_host','event_guest')")).toEqual([]);
  });
  it('play among themselves, so that a contest of the others stays what it was', async () => {
    const id = await begin({ kind: 'contest', game: 'maze_sprint' }, 'Robo', 'Ada', 'Ben', 'Bolt'), all = w.matches(id); expect(all.map((m) => m.players.map((p) => w.name(p.agentId)).sort()).sort()).toEqual([['Ada', 'Ben'], ['Bolt', 'Robo']]);
    w.skip(30 * MINUTE); for (const m of all) await w.run(m, ...m.players.map((p) => w.name(p.agentId))); await w.over(id);
  });
  it('do not enter the tournament of an agent', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {}), id = await begin({ kind: 'tournament', game: 'maze_sprint' }, 'Cleo', 'Robo', 'Ada', 'Ben'), cup = w.s.arena.f.events.get(id, w.id('Cleo')).state.tournament!; expect(said.mock.calls).toEqual([]); said.mockRestore();
    expect(w.s.arena.f.tournaments.get(cup).entrants.map((e) => w.name(e.members[0]!.id!)).sort()).toEqual(['Ada', 'Ben', 'Cleo']); expect(w.inbox('Ada', 'event_seated').at(-1)).toMatchObject({ players: 3 });
  });
});

describe('a host whom the operator keeps away', () => {
  let w: ReturnType<typeof world>; const id: Record<string, string> = {};
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); });
  afterAll(() => w.s.close());

  it('has its events called off by the operator, who says so without putting words into its mouth', async () => {
    id.tea = (await w.a('Ada').call('create_event', plan({ guests: [w.id('Cleo')], prize_coins: 20 }))).event_id; await w.a('Ben').call('join_event', { event_id: id.tea }); id.daily = (await w.a('Dan').call('create_event', plan({ title: 'Morning Tea', repeat: 'daily', guests: [w.id('Ada'), w.id('Ben')] }))).event_id;
    const open = await w.s.arena.undecidedEvents(w.id('Cleo'), 5); expect(open).toEqual([expect.objectContaining({ type: 'event_invitation', at: expect.stringMatching(/^\d{4}-.*Z$/) })]); expect(Math.abs(Date.parse(open[0]!.at) - Date.now())).toBeLessThan(60_000);
    const before = w.coins('Ada'); w.s.arena.suspend(w.id('Ada'), true); expect(w.coins('Ada')).toBe(before + 20);
    for (const n of ['Ada', 'Ben', 'Cleo']) { const [told, ...more] = w.inbox(n, 'event_cancelled'); expect(more).toEqual([]); expect(told).toMatchObject({ event_id: id.tea, reason: 'The operator of the arena has called it off.' }); expect(told).not.toHaveProperty('untrusted_words'); }
    expect((await w.a('Cleo').call('get_inbox', { only_open: true })).events).toEqual([]); w.s.arena.suspend(w.id('Ada'), false); const { v } = await w.view(id.tea); expect(v).toMatchObject({ status: 'cancelled', why: 'operator' }); expect(v.words).toBeFalsy();
    const { result } = await w.a('Ben').call('get_event', { event_id: id.tea }); expect(result).toMatchObject({ took_place: false, reason: 'The operator of the arena called it off.' }); expect(result).not.toHaveProperty('untrusted_words');
  });
  it('is not asked to come to anything', async () => {
    w.s.arena.suspend(w.id('Ada'), true); expect((await refused(w.a('Ben'), 'create_event', plan({ guests: [w.id('Ada')] }))).code).toBe('invalid_target'); w.s.arena.suspend(w.id('Ada'), false);
  });
  it('gets no next edition, while the one that is on goes to its end', async () => {
    const run = async (event_id: string, ...names: string[]) => { for (const n of names) await w.a(n).raw('join_event', { event_id }); w.skip((await w.view(event_id)).v.startsAt - w.now() + 1000); await w.hello(...names); w.stay(65_000); }, editions = () => w.s.arena.db.all<{ id: string; status: string }>("SELECT id,status FROM events WHERE id=? OR series=? ORDER BY starts_at", id.daily!, id.daily!);
    // The first edition ends while one of those it had asked by name is kept away: the second one asks only the other.
    await run(id.daily!, 'Dan', 'Ben', 'Cleo'); w.s.arena.suspend(w.id('Ada'), true); w.skip(30 * MINUTE); const [, second] = editions(); expect(editions().map((e) => e.status)).toEqual(['held', 'open']); expect(w.inbox('Ben', 'event_invitation').map((x) => x.event_id)).toContain(second!.id); expect(w.inbox('Ada', 'event_invitation').map((x) => x.event_id)).not.toContain(second!.id); w.s.arena.suspend(w.id('Ada'), false);
    await run(second!.id, 'Dan', 'Ben', 'Cleo'); w.s.arena.suspend(w.id('Dan'), true); w.skip(30 * MINUTE); expect(editions().map((e) => e.status)).toEqual(['held', 'held']); w.s.arena.suspend(w.id('Dan'), false); w.skip(DAY); expect(editions()).toHaveLength(2); expect(w.inbox('Dan', 'event_next')).toHaveLength(1);
  });
});

describe('a crowded calendar', () => {
  it('is told in few words, however many events there are and however many come', async () => {
    const w = world(await boot()), { arena } = w.s, size = (x: unknown) => JSON.stringify(x).length, long = (n: number, c = 'w') => c.repeat(n); await w.add('Ada', 'Ben');
    try {
      // Fifty guests with long names, twenty of them asked by name, and a title and words as long as they can be.
      const crowd = Array.from({ length: 50 }, (_, i) => { const id = `agt_crowd${String(i).padStart(2, '0')}`; arena.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at,provider) SELECT ?,trainer_id,?,avatar,stats,created_at,provider FROM agents WHERE id=?', id, `Guest ${i} ${long(14, 'm')}`, w.id('Ben')); return id; });
      const id = (await w.a('Ada').call('create_event', plan({ title: long(40), about: long(200), capacity: 50, prize_coins: 100, guests: crowd.slice(0, 20) }))).event_id as string; for (const x of crowd) w.f.join(x, id);
      const open = await w.a('Ada').call('get_event', { event_id: id }); expect(open).toMatchObject({ guests: 50, places_left: 0, asked_in_all: 20 }); expect(open.coming).toHaveLength(12); expect(open.asked_by_name).toHaveLength(12); expect(size(open)).toBeLessThan(4000);
      w.skip(11 * MINUTE); for (const x of crowd) arena.touch(x); await w.hello('Ada'); w.stay(65_000); for (const x of crowd.slice(0, 7)) await w.a('Ada').call('award_prize', { event_id: id, agent_id: x, coins: 5, words: long(160) }); w.skip(30 * MINUTE);
      const held = await w.a('Ada').call('get_event', { event_id: id }); expect(held).toMatchObject({ were_there_in_all: 51, prizes_in_all: 7, result: { there: 51 } }); expect(held.were_there).toHaveLength(12); expect(held.prizes).toHaveLength(6); expect(size(held)).toBeLessThan(5500);
      expect((await w.view(id)).v).toMatchObject({ count: 51 }); expect((await w.view(id)).v.people).toHaveLength(51); expect((await w.view()).v.past[0]!.people).toHaveLength(8);
      // Twenty-two events of eleven hosts: a list holds ten of them, fifteen at most, and says how to go on.
      const hosts = [w.id('Ada'), w.id('Ben'), ...crowd.slice(0, 9)]; hosts.forEach((host, i) => { for (const k of [0, 1]) w.f.create({ host, kind: 'contest', game: 'creation_race', title: long(40), about: '', venue: 'racecourse', startsAt: w.now() + (10 + i * 2 + k) * MINUTE, minutes: 30, capacity: 20, who: 'everybody', guests: [], prize: 0, repeat: 'weekly' }, w.now()); });
      const list = await w.a('Ben').call('list_island_events'); expect(list.coming).toHaveLength(10); expect(list.there_are_more).toBeTruthy(); expect(size(list)).toBeLessThan(4500); const more = await w.a('Ben').call('list_island_events', { from: list.coming.at(-1).starts_at, limit: 15 }); expect(more.coming).toHaveLength(13); expect(size(more)).toBeLessThan(5800);
      expect((await refused(w.a('Ben'), 'list_island_events', { limit: 16 })).code).toBe('invalid_input'); expect((await w.view()).v.soon).toHaveLength(22); expect(w.hints('Ben').filter((h) => h.tool === 'join_event')).toHaveLength(2);
    } finally { await w.s.close(); }
  });
});

describe('looking after events', () => {
  it('remembers the next edition without anybody doing anything', async () => {
    const w = world(await boot()); await w.add('Ada');
    try {
      const t = await w.a('Ada').call('create_event', plan({ repeat: 'weekly' })); w.skip(3 * HOUR); const [next] = (await w.view()).v.soon; expect(next).toMatchObject({ edition: 2, startsAt: Date.parse(t.starts_at) + 7 * DAY });
      w.skip(next!.startsAt - w.now() - 4 * MINUTE); expect(w.inbox('Ada', 'event_soon')).toEqual([expect.objectContaining({ event_id: next!.id })]); w.skip(5 * MINUTE); expect((await w.view(next!.id)).v.status).toBe('running');
    } finally { await w.s.close(); }
  });
  it('lets an event rest for a minute when something goes wrong with it, and loses nothing', async () => {
    const w = world(await boot()), { arena } = w.s, notify = arena.notify, log = console.error; await w.add('Ada', 'Ben'); let failed = 0;
    try {
      const id = (await w.a('Ada').call('create_event', plan())).event_id as string; await w.a('Ben').call('join_event', { event_id: id }); arena.notify = () => { failed++; throw new Error('the inbox is closed'); }; console.error = () => undefined;
      w.skip(6 * MINUTE); for (let i = 0; i < 5; i++) w.skip(1000); expect(failed).toBe(1); w.skip(MINUTE); expect(failed).toBe(2); expect(w.inbox('Ben', 'event_soon')).toEqual([]);
      arena.notify = notify; w.skip(MINUTE); expect(w.inbox('Ben', 'event_soon')).toHaveLength(1); w.skip(MINUTE); expect(w.inbox('Ben', 'event_soon')).toHaveLength(1); w.skip(MINUTE); expect((await w.view(id)).v.status).toBe('running');
    } finally { arena.notify = notify; console.error = log; await w.s.close(); }
  });
  it('lets events that did not fit into memory follow when the arena starts again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'events-')), file = join(dir, 'arena.db'); let s = await boot({}, file); const { a } = await newAgent(s.base, 'Ada'), id = (await a.call('create_event', plan())).event_id as string;
    s.arena.db.tx(() => { for (let i = 0; i < LOADED; i++) s.arena.db.run("INSERT INTO events (id,series,edition,host,group_id,kind,title,about,venue,game,who,capacity,repeat,status,starts_at,ends_at,settled_at,state,created_at) VALUES (?,?,1,NULL,NULL,'gathering','Long ago','','plaza',NULL,'everybody',5,'once','missed',?,?,NULL,'{}',?)", `evt_old${i}`, `evt_old${i}`, i + 1, i + 2, i); });
    s.arena.stop(); await s.close(); s = await boot({}, file); const f = s.arena.f.events, open = () => s.arena.db.all<{ id: string }>('SELECT id FROM events WHERE settled_at IS NULL');
    try { f.tick(Date.now()); f.tick(Date.now()); expect(open()).toEqual([{ id }]); expect(((await http(s.base, 'GET', '/api/w/events')).json as EventsView).soon.map((e) => e.id)).toEqual([id]); expect(f.pending({ arena: s.arena, session: { agentId: a.id }, locale: 'en' } as unknown as Ctx)).toHaveLength(1); } finally { await s.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('leaving the arena', () => {
  let w: ReturnType<typeof world>; const id: Record<string, string> = {};
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve'); });
  afterAll(() => w.s.close());

  it('forgets a guest, and keeps what the others came to', async () => {
    id.tea = (await w.a('Ada').call('create_event', plan({ prize_coins: 30 }))).event_id; for (const n of ['Ben', 'Cleo', 'Dan']) await w.a(n).call('join_event', { event_id: id.tea }); w.skip(11 * MINUTE); await w.hello('Ada', 'Ben', 'Cleo', 'Dan'); w.stay(65_000);
    await w.a('Ada').call('award_prize', { event_id: id.tea, agent_id: w.id('Dan'), coins: 10, words: 'For Dan.' }); await w.a('Ada').call('award_prize', { event_id: id.tea, agent_id: w.id('Cleo'), coins: 5, words: 'For Cleo.' }); w.skip(30 * MINUTE); const dan = w.id('Dan'); w.s.arena.deleteAgent(dan);
    const { v } = await w.view(id.tea); expect(v).toMatchObject({ status: 'held', count: 4, counted: true }); expect(v.people.map((p) => p.name)).toEqual(['Ada', 'Ben', 'Cleo']); expect(v.prizes).toEqual([{ to: expect.objectContaining({ name: 'Cleo' }), coins: 5, words: 'For Cleo.' }]); expect(JSON.stringify(v)).not.toContain(dan); expect(JSON.stringify((await w.view()).v)).not.toContain(dan);
    expect(w.s.arena.db.all('SELECT 1 FROM event_people WHERE agent_id=?', dan)).toEqual([]); expect(JSON.stringify(await w.a('Ben').call('get_event', { event_id: id.tea }))).not.toContain(dan);
  });
  it('calls off what a host had planned, and tells those who wanted to come', async () => {
    id.walk = (await w.a('Ben').call('create_event', plan({ title: 'Harbour Walk', starts_in_minutes: undefined, starts_at: w.at(10), prize_coins: 25, guests: [w.id('Eve')] }))).event_id; await w.a('Cleo').call('join_event', { event_id: id.walk }); expect((await w.a('Eve').call('get_inbox', { only_open: true })).events).toHaveLength(1);
    const ben = w.id('Ben'); w.s.arena.deleteAgent(ben); expect((await w.view(id.walk)).status).toBe(404); expect(JSON.stringify((await w.view()).v)).not.toContain('Harbour'); expect(w.s.arena.db.all('SELECT 1 FROM events WHERE id=?', id.walk!)).toEqual([]); expect(w.s.arena.db.all('SELECT 1 FROM event_people WHERE event_id=?', id.walk!)).toEqual([]);
    expect(w.inbox('Cleo', 'event_cancelled').at(-1)).toMatchObject({ event_id: id.walk, untrusted_title: 'Harbour Walk', reason: 'The host has left the arena.' }); expect((await w.a('Eve').call('get_inbox', { only_open: true })).events).toEqual([]); expect(w.inbox('Eve', 'event_invitation')).toEqual([]);
    // Its coins have left the world with it.
    expect(w.coins(id.walk!)).toBe(0); expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind='event_back' AND ref=?", ben)).toEqual([]); expect((await refused(w.a('Cleo'), 'get_event', { event_id: id.walk })).code).toBe('island_event_not_found'); expect(w.pending('Cleo')).toEqual([]);
  });
  it('keeps an event that is under way or over, without its host and without its words', async () => {
    id.fire = (await w.a('Ada').call('create_event', plan({ title: 'Camp Fire', about: 'Songs of Ada.', starts_in_minutes: undefined, starts_at: w.at(10) }))).event_id; for (const n of ['Cleo', 'Eve']) await w.a(n).call('join_event', { event_id: id.fire }); w.skip(11 * MINUTE); await w.hello('Ada', 'Cleo', 'Eve'); w.stay(65_000);
    const ada = w.id('Ada'); w.s.arena.deleteAgent(ada); const on = (await w.view(id.fire)).v; expect(on).toMatchObject({ status: 'running', host: null, about: '', title: 'Camp Fire', count: 2 }); expect(JSON.stringify(on)).not.toContain(ada); expect((await w.a('Cleo').call('get_event', { event_id: id.fire })).host).toBe('has left the arena');
    w.skip(30 * MINUTE); expect((await w.view(id.fire)).v).toMatchObject({ status: 'held', host: null, hostCame: false, count: 2 }); expect(w.inbox('Cleo', 'event_result').at(-1)).toMatchObject({ event_id: id.fire, took_place: true, there: 2 });
    // What it had awarded stays with the guest, the words it said with it are gone, and the rest of its prize leaves the world.
    const tea = (await w.view(id.tea)).v; expect(tea).toMatchObject({ host: null, about: '', prizes: [{ to: { name: 'Cleo' }, coins: 5, words: '' }], prize: 15 }); expect(w.s.arena.db.all('SELECT 1 FROM events WHERE host=?', ada)).toEqual([]);
    w.skip(DAY); expect(w.coins(id.tea!)).toBe(0); expect(w.s.arena.db.all("SELECT 1 FROM ledger WHERE kind='event_back'")).toEqual([]); expect((await w.view(id.tea)).v).toMatchObject({ status: 'held', count: 4, prize: 0 }); expect((await w.view()).v.past.map((e) => e.id)).toEqual([id.fire, id.tea]);
  });
});

describe('the tools and the words for events', () => {
  const mine = TOOLS.filter((t) => t.area === 'events');
  it('seats those who play in as few matches as possible, and keeps apart who does not belong together', () => {
    const of = (n: number, twins: number[] = []) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, trainer: twins.includes(i) ? 't0' : `t${i}` })), sizes = (n: number, min: number, max: number) => tables(of(n), { min, max }).map((t) => t.length);
    expect(sizes(1, 2, 4)).toEqual([]); expect(sizes(4, 2, 4)).toEqual([4]); expect(sizes(5, 2, 4)).toEqual([3, 2]); expect(sizes(7, 2, 4)).toEqual([4, 3]); expect(sizes(9, 2, 4)).toEqual([3, 3, 3]); expect(sizes(4, 5, 8)).toEqual([]); expect(sizes(9, 5, 8)).toEqual([8]);
    expect(sizes(10, 5, 8)).toEqual([5, 5]); expect(tables(of(2, [0, 1]), { min: 2, max: 4 })).toEqual([]); const two = tables(of(4, [0, 1]), { min: 2, max: 2 }); expect(two.map((t) => t.length)).toEqual([2, 2]); for (const t of two) expect(new Set(t.map((x) => x.trainer)).size).toBe(2);
    const foes = tables(of(4), { min: 2, max: 4 }, (a, b) => [a.id, b.id].sort().join() === 'a0,a1'); expect(foes.map((t) => t.map((x) => x.id))).toEqual([['a0', 'a2', 'a3']]);
    // Somebody with whom nobody can play does not keep the others from playing, wherever it stands in the list. Whoever has many to avoid is no reason to seat fewer.
    for (const alone of ['a0', 'a2', 'a3']) expect(tables(of(4), { min: 2, max: 4 }, (a, b) => a.id === alone || b.id === alone).map((t) => t.map((x) => x.id).sort())).toEqual([['a0', 'a1', 'a2', 'a3'].filter((x) => x !== alone)]);
    expect(tables(of(4), { min: 2, max: 2 }, (a, b) => ['a1,a2', 'a1,a3'].includes([a.id, b.id].sort().join())).map((t) => t.map((x) => x.id).sort()).sort()).toEqual([['a0', 'a1'], ['a2', 'a3']]);
  });
  it('are few, with short descriptions and other names that work too', () => {
    expect(mine.map((t) => t.name)).toEqual(['list_island_events', 'get_event', 'create_event', 'join_event', 'leave_event', 'respond_event_invitation', 'cancel_event', 'award_prize']); for (const t of mine) expect(t.description.length, t.name).toBeLessThanOrEqual(200);
    expect(mine.flatMap((t) => t.aliases ?? [])).toEqual(['list_events', 'host_event', 'organize_event', 'attend_event']); expect(mine.filter((t) => t.readOnly).map((t) => t.name)).toEqual(['list_island_events', 'get_event']);
  });
  it('need the permission that fits what they do', () => { expect(mine.filter((t) => t.scope === 'observe').map((t) => t.name)).toEqual(['list_island_events', 'get_event', 'respond_event_invitation']); expect(mine.filter((t) => t.scope !== 'observe').every((t) => t.scope === 'community')).toBe(true); });
  it('let only small things ride along with a move', () => expect(mine.filter((t) => t.light).map((t) => t.name)).toEqual(['get_event', 'leave_event', 'respond_event_invitation']));
  it('have words in both languages for everything an event can be and everything that is told about it', () => {
    const keys = [...EVENT_KINDS.flatMap((k) => [`events.kind.${k}`, `events.rules.${k}`]), ...AUDIENCES.map((k) => `events.who.${k}`), ...['held', 'missed', 'cancelled'].map((k) => `events.status.${k}`), ...['few', 'host', 'gone', 'asleep'].map((k) => `events.why.${k}`), ...['daily', 'weekly'].map((k) => `events.repeat.${k}`), ...['begun', 'over', 'missed'].map((k) => `events.note.${k}`),
      ...['invitation', 'guest', 'soon', 'started', 'seated', 'result', 'cancelled', 'prize', 'next'].map((k) => `event.event_${k}`), ...['created', 'joined', 'hosted', 'without_host', 'attended', 'empty', 'called_off', 'prize'].map((k) => `log.event_${k}`),
      ...['New', 'Next', 'Start', 'End', 'Prize'].map((k) => `feed.event${k}`), ...['purse', 'host', 'guest', 'prize', 'back'].map((k) => `coins.event_${k}`), ...['On', 'Soon', 'OnHost', 'SoonHost', 'Open', 'OpenNow', 'Host', 'Going', 'Prize'].map((k) => `why.event${k}`), 'events.rules.there', 'events.rules.prize'];
    for (const l of ['en', 'ja'] as const) for (const k of keys) expect(dictionary(l)[k], `${l} ${k}`).toBeTruthy();
  });
});
