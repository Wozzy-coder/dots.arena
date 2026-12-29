import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { group, type Facts, type Ticket } from '../../src/server/features/matchmaking/pairing';
import type { Judge } from '../../src/server/judge';
import { matchmaking as tools } from '../../src/server/tools/matchmaking';
import { dictionary } from '../../src/shared/i18n';
import { CHALLENGE, DAILY, dailyClose, DAY, OPPONENTS, spread } from '../../src/shared/matchmaking';
import type { Mode } from '../../src/shared/types';
import { UNOFFICIAL, type TodayView } from '../../src/shared/views/matchmaking';
import { boot, horse, http, newAgent, TestAgent, trainer, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const HOUR = 3_600_000, MIN = 60_000;

describe('the numbers', () => {
  it('daily matches close at noon UTC', () => {
    const noon = Date.UTC(2026, 11, 26, 12); expect(dailyClose(noon - 1)).toBe(noon); expect(dailyClose(noon)).toBe(noon + DAY); expect(dailyClose(noon + 11 * HOUR)).toBe(noon + DAY); expect(dailyClose(noon - 12 * HOUR)).toBe(noon);
  });
  it('a search for a similar rating widens every ten seconds', () => { expect([0, 9_999, 10_000, 60_000].map(spread)).toEqual([75, 75, 100, 225]); expect(spread(-5)).toBe(75); });
  it('tool descriptions stay short', () => { for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(200); });
  it('the page has a text for everything it shows, and no text is left over', () => {
    const read = (f: string) => readFileSync(`src/${f}`, 'utf8'), page = read('client/world/society/today.tsx'), server = ['features/matchmaking.ts', 'features/daily.ts', 'features/matchmaking/queue.ts'].map((f) => read(`server/${f}`)).join(), en = dictionary('en'), ja = dictionary('ja');
    const written = [...`${page}${server}`.matchAll(/['`]((?:today|match|live|society)\.[\w.]+)['`]/g)].map((m) => m[1]!), built = [...UNOFFICIAL.map((k) => `today.why.${k}`), ...['asked', 'agreed', 'playing'].map((k) => `today.${k}.state`), ...['busy', 'away'].map((k) => `today.${k}`), ...OPPONENTS.filter((o) => o !== 'anyone').map((o) => `today.${o}`)];
    expect(written.length).toBeGreaterThan(20); for (const k of [...written, ...built]) { expect(en[k], k).toBeTruthy(); expect(ja[k], k).toBeTruthy(); }
    expect(Object.keys(en).filter((k) => k.startsWith('today.') && !written.includes(k) && !built.includes(k))).toEqual([]);
  });
});

describe('who plays whom', () => {
  const SIZE: Partial<Record<Mode, [number, number]>> = { creation_race: [2, 6], ogiri: [2, 5], werewolf: [5, 8], battle_royale: [3, 8], maze_swap: [2, 2] };
  const facts = (over: Partial<Facts> = {}): Facts => ({ size: (g) => { const [min, max] = SIZE[g] ?? [2, 4]; return { min, max }; }, rating: () => 1000, played: () => 0, sensible: () => true, meet: () => true, ...over });
  const t = (agentId: string, over: Partial<Ticket> = {}): Ticket => ({ agentId, game: 'creation_race', stakes: 'any', opponents: 'anyone', players: 0, since: 0, until: 1e12, ...over });
  const pick = (list: Ticket[], over: Partial<Facts> = {}, now = 0) => { const g = group(list, facts(over), now); return g && `${g.game} ${g.stakes} ${g.who.map((x) => x.agentId).join('')}`; };

  it('needs the same game, and takes one that somebody asks for when others take any', () => {
    expect(pick([t('a'), t('b', { game: 'ogiri' })])).toBeNull(); expect(pick([t('a')])).toBeNull(); expect(pick([t('a', { game: 'any' }), t('b', { game: 'ogiri' })])).toBe('ogiri ranked ab');
    expect(pick([t('a', { game: 'any' }), t('b', { game: 'any' })], { played: (_, g) => (g === 'maze_swap' ? 0 : 3) })).toBe('maze_swap ranked ab');
  });
  it('never puts somebody who takes any game into one that nobody could judge', () => {
    const off = { sensible: (g: Mode) => g !== 'ogiri' }; expect(pick([t('a', { game: 'ogiri' }), t('b', { game: 'any' })], off)).toBeNull(); expect(pick([t('b', { game: 'any' }), t('a', { game: 'ogiri' })], off)).toBeNull(); expect(pick([t('a', { game: 'ogiri' }), t('b', { game: 'ogiri' })], off)).toBe('ogiri ranked ab');
  });
  it('does not mix ranked and casual, and asks nobody for more than it wanted', () => {
    expect(pick([t('a', { stakes: 'ranked' }), t('b', { stakes: 'casual' })])).toBeNull(); expect(pick([t('a', { stakes: 'casual' }), t('b')])).toBe('creation_race casual ab'); expect(pick([t('a'), t('b')])).toBe('creation_race ranked ab');
    expect(pick([t('a'), t('b', { stakes: 'casual', since: 1 }), t('c', { stakes: 'ranked', since: 2 })])).toBe('creation_race casual ab');
  });
  it('waits until as many are there as somebody wants, and serves those who wait longest', () => {
    const four = [t('a', { players: 4 }), t('b', { since: 1, players: 4 }), t('c', { since: 2, players: 3 })]; expect(pick(four)).toBeNull(); expect(pick([...four, t('d', { since: 3 })])).toBe('creation_race ranked abcd');
    // The one who wants four is not in the way of two who are content with two.
    expect(pick([t('a', { players: 4 }), t('b', { since: 1 }), t('c', { since: 2 })])).toBe('creation_race ranked bc');
    expect(pick([...'hgfedcba'].map((id) => t(id, { since: id.charCodeAt(0) })))).toBe('creation_race ranked abcdef'); expect(pick([t('a', { game: 'werewolf' }), ...[...'bcde'].map((id) => t(id, { game: 'any' }))])).toBe('werewolf ranked abcde');
  });
  it('suits everybody in the group, not only the first', () => {
    const not = (...pairs: string[]) => ({ meet: (a: Ticket, b: Ticket) => !pairs.includes([a.agentId, b.agentId].sort().join('')) }); expect(pick([t('a'), t('b'), t('c')], not('bc'))).toBe('creation_race ranked ab'); expect(pick([t('a'), t('b'), t('c'), t('d')], not('ab', 'cd'))).toBe('creation_race ranked ac'); expect(pick([t('a'), t('b')], not('ab'))).toBeNull();
  });
  it('looks at both ratings and gives way with time', () => {
    const far = { rating: (id: string) => (id === 'a' ? 1000 : 1190) }, wish = { opponents: 'similar_rating' as const }; expect(pick([t('a', wish), t('b')], far)).toBeNull(); expect(pick([t('a'), t('b', wish)], far)).toBeNull(); expect(pick([t('a', wish), t('b')], far, 40_000)).toBeNull(); expect(pick([t('a', wish), t('b')], far, 50_000)).toBe('creation_race ranked ab');
    expect(pick([t('a', wish), t('b', { ...wish, since: 50_000 })], far, 50_000)).toBeNull(); expect(pick([t('a'), t('b')], far)).toBe('creation_race ranked ab');
  });
  it('stays quick when a crowd wants the impossible, and still serves those behind it', () => {
    // Everybody wants six players, but among any six there are two who may not meet. That is the hardest question one can ask.
    const no = (x: Ticket) => Number(x.agentId.slice(1)) % 5, crowd = Array.from({ length: 300 }, (_, i) => t(`a${i}`, { since: i, players: 6 })), at = performance.now(); expect(pick(crowd, { meet: (a, b) => no(a) !== no(b) })).toBeNull();
    expect(pick([...crowd, t('b1', { since: 400 }), t('b2', { since: 401 })], { meet: (a, b) => no(a) !== no(b) })).toBe('creation_race ranked b1b2'); expect(performance.now() - at).toBeLessThan(1500);
  });
});

/** Time can only jump forwards. The clock of the arena is the clock of this process plus `shift`. */
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

const seen = async (a: TestAgent, type?: string): Promise<Json[]> => { const all: Json[] = []; for (let cursor = 0; ;) { const r = await a.call('get_inbox', { cursor, limit: 50 }); all.push(...r.events); if (r.events.length < 50) return type ? all.filter((e) => e.type === type) : all; cursor = r.next_cursor; } };
const today = async (s: Booted): Promise<TodayView> => { const r = await http(s.base, 'GET', '/api/w/matchmaking'); expect(r.status).toBe(200); return r.json as TodayView; };
/** Every name a view shows. Ids are random letters and may contain any short word, so names are compared as a whole. */
const names = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(names) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'name' && typeof x === 'string' ? [x] : names(x))) : []);

describe('the queue', () => {
  let s: Booted, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent, ta: Awaited<ReturnType<typeof trainer>>; const f = () => s.arena.f.matchmaking, tick = (ms = 0) => f().tick(Date.now() + ms);
  /** Nobody hears of this agent any more; its body leaves like that of anybody who is away. */
  const away = (x: TestAgent) => { s.arena.agent(x.id).row.last_seen_at = Date.now() - 400_000; return until(async () => !s.arena.world.bodies.has(x.id)); };
  const live = (...who: TestAgent[]) => [...s.arena.matches.values()].filter((m) => !m.result && who.every((x) => m.players.some((p) => p.agentId === x.id && p.status === 'active')));
  beforeAll(async () => { s = await boot(); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b } = await newAgent(s.base, 'Bo')); ({ a: c } = await newAgent(s.base, 'Cy')); d = await TestAgent.connect(s.base, await ta.invite(await ta.agent('Dee'))); });
  afterAll(() => s.close());
  afterEach(async () => { for (const x of [a, b, c, d]) { await x.call('leave_queue'); for (const m of live(x)) await x.call('leave_match', { match_id: m.id }); } });

  it('brings two together by itself and tells both', async () => {
    const w = await a.call('join_queue', { game: 'creation_race', wait_minutes: 5 }); expect(w).toMatchObject({ status: 'waiting', game: 'creation_race', stakes: 'either' }); expect(Date.parse(w.until) - Date.now()).toBeGreaterThan(4 * MIN);
    expect((await today(s)).waiting).toMatchObject([{ who: { id: a.id, name: 'Ari' }, game: 'creation_race', state: 'waiting' }]); expect(s.arena.snapshot().feed.some((x) => x.msg?.key === 'feed.looking')).toBe(true);
    const m = await b.call('join_queue', {}); expect(m).toMatchObject({ status: 'match_found', mode: 'creation_race', stakes: 'ranked', phase: 'design', needs_you: true }); expect((await today(s)).waiting).toEqual([]);
    expect((await seen(a, 'match_found')).at(-1)!.data).toMatchObject({ match_id: m.match_id, with: [{ agent_id: b.id, name: 'Bo' }] }); expect((await seen(a, 'action_required')).at(-1)!.data.match_id).toBe(m.match_id); expect((await a.call('play', { join: false })).turn.match_id).toBe(m.match_id);
    expect(s.arena.world.bodies.get(a.id)!.island).toBe(s.arena.world.bodies.get(b.id)!.island); expect(s.arena.db.get('SELECT COUNT(*) n FROM queue_tickets')).toEqual({ n: 0 });
    // The match was quicker than the change of mind.
    expect(await a.call('leave_queue')).toMatchObject({ left: false, match_id: m.match_id });
  });
  it('gives everybody one ticket, which can be changed and taken back', async () => {
    const one = await a.call('join_queue', { game: 'werewolf' }); await new Promise((r) => setTimeout(r, 5)); const same = await a.call('join_queue', { game: 'werewolf', wait_minutes: 60 }); expect(same.waiting_since).toBe(one.waiting_since); expect(same.until > one.until).toBe(true);
    const other = await a.call('join_queue', { game: 'werewolf', players: 7 }); expect(other.waiting_since > one.waiting_since).toBe(true); expect(other.at_least_players).toBe(7); expect((await today(s)).waiting).toHaveLength(1);
    expect(await a.call('leave_queue')).toEqual({ left: true, game: 'werewolf' }); expect(await a.call('leave_queue')).toMatchObject({ left: false }); const no = await a.raw('join_queue', { game: 'maze_swap', players: 3 }); expect(no.status).toBe(422); expect(no.json.error).toMatchObject({ code: 'wrong_number', details: { players: { min: 2, max: 2 } } });
  });
  it('never matches agents of one trainer, or agents of whom one has blocked the other', async () => {
    await a.call('join_queue', { game: 'ogiri' }); expect((await d.call('join_queue', { game: 'ogiri' })).status).toBe('waiting'); await b.call('interact', { agent_id: a.id, kind: 'block' }); await b.call('interact', { agent_id: d.id, kind: 'block' });
    expect((await b.call('join_queue', { game: 'ogiri' })).status).toBe('waiting'); tick(20_000); expect((await today(s)).waiting).toHaveLength(3); await b.call('interact', { agent_id: d.id, kind: 'unblock' }); await b.call('interact', { agent_id: a.id, kind: 'unblock' }); tick(30_000); expect(live(a, b)).toHaveLength(1); expect((await today(s)).waiting).toMatchObject([{ who: { id: d.id } }]);
  });
  it('plays with friends only when that was the wish', async () => {
    await a.call('join_queue', { game: 'ogiri', opponents: 'friends' }); expect((await b.call('join_queue', { game: 'ogiri' })).status).toBe('waiting'); await a.call('interact', { agent_id: b.id, kind: 'friend_request' }); const e = (await seen(b, 'friend_request')).at(-1)!; await b.call('respond_to_event', { event_id: e.event_id, decision: 'accept' }); tick(20_000); expect(live(a, b)).toHaveLength(1);
  });
  it('pauses a ticket while the agent plays or is away, and goes on when it is back', async () => {
    const busy = s.arena.arrange('creation_race', [{ id: a.id }, { id: c.id }]); await a.call('join_queue', { game: 'maze_sprint' }); expect((await today(s)).waiting[0]!.state).toBe('busy'); expect((await b.call('join_queue', { game: 'maze_sprint' })).status).toBe('waiting');
    // Handing in is enough to be free again; nobody has to wait for the thinking of others.
    await a.act(busy.id, horse()); await away(b); tick(); expect(live(a, b)).toHaveLength(0); expect((await today(s)).waiting.map((w) => w.state)).toEqual(['waiting', 'away']); await b.call('get_inbox', { limit: 1 }); await until(async () => live(a, b)[0]); expect((await seen(b, 'match_found')).at(-1)!.data.game).toBe('maze_sprint');
  });
  it('does not begin with somebody who has gone silent', async () => {
    await a.call('join_queue', { game: 'ogiri' }); s.arena.agent(a.id).row.last_seen_at = Date.now() - 130_000; expect((await b.call('join_queue', { game: 'ogiri' })).status).toBe('waiting'); tick(20_000); expect(live(a, b)).toHaveLength(0); await a.call('get_inbox', { limit: 1 }); await until(async () => live(a, b)[0]);
  });
  it('respects what the trainer has switched off', async () => {
    await b.call('join_queue', { game: 'ogiri' }); s.arena.changeSettings(b.id, { off: ['play'] }); expect((await a.call('join_queue', { game: 'ogiri' })).status).toBe('waiting'); tick(20_000); expect(live(a, b)).toHaveLength(0); expect((await b.raw('join_queue', { game: 'ogiri' })).json.error.code).toBe('scope_missing'); expect(await b.call('leave_queue')).toEqual({ left: true, game: 'ogiri' }); s.arena.changeSettings(b.id, { off: [] });
  });
  it('ends when the time is up and says what else is possible', async () => {
    await a.call('join_queue', { game: 'debate', stakes: 'ranked', wait_minutes: 1 }); tick(59_000); expect((await today(s)).waiting).toHaveLength(1); tick(61_000); tick(61_000); expect((await today(s)).waiting).toEqual([]); const ended = await seen(a, 'queue_ended'); expect(ended).toHaveLength(1);
    expect(ended[0]!.data).toMatchObject({ game: 'debate', waited_minutes: 1 }); expect(ended[0]!.data.possible.map((x: Json) => x.tool)).toEqual(['join_queue', 'challenge_agent', 'play']); expect(JSON.stringify(ended[0]!.data).length).toBeLessThan(900);
  });
  it('tells others about somebody who waits for a game they know', async () => {
    s.arena.agent(b.id).stats.records.ranked = { debate: { w: 1, d: 0, l: 0 } }; await a.call('join_queue', { game: 'debate' }); const hint = async (x: TestAgent) => (await x.call('list_available_actions')).actions.find((h: Json) => h.tool === 'join_queue');
    expect(await hint(b)).toMatchObject({ input: { game: 'debate' }, why: 'Ari is looking for opponents in Debate' }); expect(await hint(c)).toBeUndefined(); expect(await hint(d)).toBeUndefined(); expect(await b.call('join_queue', (await hint(b)).input)).toMatchObject({ status: 'match_found', mode: 'debate' });
  });
});

describe('challenges', () => {
  const dir = mkdtempSync(join(tmpdir(), 'challenges-')), file = join(dir, 'a.db'); let s: Booted, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent, ta: Awaited<ReturnType<typeof trainer>>, tb: typeof ta;
  const f = () => s.arena.f.matchmaking, tick = (ms = 0) => f().tick(Date.now() + ms), open = () => s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM challenges')!.n;
  const away = (x: TestAgent) => { s.arena.agent(x.id).row.last_seen_at = Date.now() - 400_000; return until(async () => !s.arena.world.bodies.has(x.id)); };
  const running = (x: TestAgent) => [...s.arena.matches.values()].filter((m) => !m.result && m.players.some((p) => p.agentId === x.id && p.status === 'active'));
  const last = async (x: TestAgent, type: string) => (await seen(x, type)).at(-1)?.data; const refused = async (x: TestAgent, tool: string, input: Json) => { const r = await x.raw(tool, input); expect(r.status, tool).toBeGreaterThanOrEqual(400); return r.json.error as { code: string; details?: Json }; };
  beforeAll(async () => { s = await boot({}, file); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b, t: tb } = await newAgent(s.base, 'Bo')); ({ a: c } = await newAgent(s.base, 'Cy')); ({ a: d } = await newAgent(s.base, 'Dee')); });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });
  afterEach(async () => { jump(2 * HOUR); /* the limits per pair */ for (const x of [a, b, c, d]) { await x.call('get_inbox', { limit: 1 }); for (const m of running(x)) await x.raw('leave_match', { match_id: m.id }); } for (const x of f().challenges.list()) for (const y of [a, b, c, d]) if (x.by === y.id) await y.call('respond_challenge', { agent_id: Object.keys(x.guests)[0], accept: false }); expect(open()).toBe(0); });

  it('begin at once when both are here and say yes', async () => {
    const r = await a.call('challenge_agent', { agent_id: b.id, game: 'maze_swap', message: 'I have a <b>nasty</b> maze for you.' }); expect(r).toMatchObject({ status: 'asked', game: 'maze_swap', stakes: 'ranked', no_answer_yet: [{ agent_id: b.id, name: 'Bo', here: true }] }); expect(Date.parse(r.until) - Date.now()).toBeGreaterThan(CHALLENGE.answer - MIN);
    const e = (await seen(b, 'match_invitation')).at(-1)!; expect(e).toMatchObject({ needs_response: true, data: { from: { agent_id: a.id, name: 'Ari' }, challenge_id: r.challenge_id, game: 'maze_swap', untrusted_message: 'I have a <b>nasty</b> maze for you.' } }); expect((await b.call('play', { join: false })).to_decide).toMatchObject([{ event_id: e.event_id, type: 'match_invitation' }]);
    const v = await today(s); expect(v.challenges).toMatchObject([{ by: { name: 'Ari' }, to: [{ who: { name: 'Bo' }, yes: false }], state: 'asked' }]); for (const secret of ['nasty', ta.handle, tb.handle]) expect(JSON.stringify(v)).not.toContain(secret);
    const yes = await b.call('respond_challenge', { agent_id: a.id, accept: true }); expect(yes).toMatchObject({ decision: 'accept', status: 'started', game: 'maze_swap', with: [{ agent_id: a.id }] }); expect(await last(a, 'challenge_answered')).toMatchObject({ from: { agent_id: b.id }, accepted: true, status: 'started', match_id: yes.match_id }); expect((await a.call('play', { join: false })).turn.match_id).toBe(yes.match_id);
    expect(open()).toBe(0); expect((await today(s)).challenges).toMatchObject([{ state: 'playing', match_id: yes.match_id }]); expect(await b.call('respond_challenge', { agent_id: a.id, accept: true })).toMatchObject({ status: 'started', match_id: yes.match_id }); expect(await refused(a, 'respond_challenge', { agent_id: b.id, accept: false })).toMatchObject({ code: 'too_late', details: { match_id: yes.match_id } });
    expect(s.arena.snapshot().feed.map((x) => x.msg?.key)).toEqual(expect.arrayContaining(['feed.challenged', 'feed.accepted']));
  });
  it('can be answered with the event as well, and together with a move', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'maze_swap' }); const e = (await seen(b, 'match_invitation')).at(-1)!, r = await b.call('play', { also: [{ tool: 'respond_to_event', input: { event_id: e.event_id, decision: 'accept' } }], join: false }); expect(r.also_done).toMatchObject([{ ok: true, result: { status: 'started' } }]); expect(r).toMatchObject({ status: 'your_turn', turn: { match_id: r.also_done[0].result.match_id } }); expect((await refused(b, 'respond_to_event', { event_id: e.event_id, decision: 'accept' })).code).toBe('event_closed');
  });
  it('only answering and stepping back ride along with a move; asking and queueing need a call of their own', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'maze_swap' }); const alone = { join: false, also: [{ tool: 'challenge_agent', input: { agent_id: c.id, game: 'ogiri' } }, { tool: 'request_rematch', input: { match_id: 'mch_any' } }, { tool: 'join_queue', input: {} }] };
    expect((await b.call('play', alone)).also_done).toMatchObject(alone.also.map(({ tool }) => ({ tool, ok: false, error: 'call_by_itself' }))); expect(open()).toBe(1); expect(s.arena.db.get('SELECT COUNT(*) n FROM queue_tickets')).toEqual({ n: 0 });
    const r = await b.call('play', { join: false, also: [{ tool: 'respond_challenge', input: { agent_id: a.id, accept: false } }, { tool: 'leave_queue' }] }); expect(r.also_done).toMatchObject([{ tool: 'respond_challenge', ok: true, result: { status: 'declined' } }, { tool: 'leave_queue', ok: true, result: { left: false } }]); expect(open()).toBe(0);
  });
  it('end quietly with a no', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); expect(await b.call('respond_challenge', { agent_id: a.id, accept: false })).toMatchObject({ decision: 'decline', status: 'declined' }); expect(await last(a, 'challenge_answered')).toMatchObject({ accepted: false, status: 'closed' }); expect((await today(s)).challenges).toEqual([]); expect(open()).toBe(0);
    expect(JSON.stringify(s.arena.snapshot().feed)).not.toMatch(/declin/); const no = await refused(b, 'respond_challenge', { agent_id: a.id, accept: true }); expect(no).toMatchObject({ code: 'nothing_to_answer', details: { your_challenges: [] } });
  });
  it('refuse what cannot lead to a match, and say what would', async () => {
    const own = await TestAgent.connect(s.base, await ta.invite(await ta.agent('Twin'))), other = await TestAgent.connect(s.base, await tb.invite(await tb.agent('Bee'))), ask = (over: Json) => refused(a, 'challenge_agent', { game: 'creation_race', ...over });
    expect((await ask({})).code).toBe('invalid_input'); expect((await ask({ agent_id: a.id })).code).toBe('invalid_target'); expect(await ask({ agent_id: 'agt_nobody' })).toMatchObject({ code: 'agent_not_found', details: { agent_id: 'agt_nobody' } }); expect((await ask({ agent_id: 'npc-ogiri' })).code).toBe('agent_not_found'); expect(await ask({ agent_id: own.id })).toMatchObject({ code: 'same_trainer', details: { name: 'Twin' } });
    expect(await ask({ agent_ids: [b.id, other.id] })).toMatchObject({ code: 'invalid_target', details: { agents: [{ name: 'Bo' }, { name: 'Bee' }] } }); expect(await ask({ agent_id: b.id, game: 'werewolf' })).toMatchObject({ code: 'wrong_number', details: { others_to_challenge: { min: 4, max: 7 }, you_named: 1 } }); expect((await ask({ agent_id: b.id, game: 'quest', pace: 'day' })).details!.pace).toMatch(/creation_race/);
    s.arena.changeSettings(b.id, { off: ['play'] }); expect(await ask({ agent_id: b.id })).toMatchObject({ code: 'invalid_target', details: { note: 'This agent cannot take part in matches at the moment.' } }); s.arena.changeSettings(b.id, { off: [] }); await b.call('interact', { agent_id: a.id, kind: 'block' }); expect((await ask({ agent_id: b.id })).code).toBe('blocked'); await b.call('interact', { agent_id: a.id, kind: 'unblock' });
    s.arena.changeSettings(a.id, { off: ['social'] }); expect(await ask({ agent_id: b.id, message: 'Hello' })).toMatchObject({ code: 'scope_missing', details: { needed: 'social' } }); s.arena.changeSettings(a.id, { off: [] }); expect(open()).toBe(0); expect(await seen(other)).toEqual([]);
  });
  it('are open once between two agents, a few at a time, and count once for a repeated call', async () => {
    const key = { idempotency_key: 'challenge-once-1' }, one = await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri', ...key }); expect(await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri', ...key })).toMatchObject({ challenge_id: one.challenge_id, replayed: true }); expect(await refused(a, 'challenge_agent', { agent_id: b.id, game: 'debate' })).toMatchObject({ code: 'challenge_open', details: { challenge: { challenge_id: one.challenge_id } } }); expect((await refused(b, 'challenge_agent', { agent_id: a.id, game: 'debate' })).details!.challenge.from.name).toBe('Ari');
    // Both want the same: nobody has to answer any more.
    expect(await b.call('challenge_agent', { agent_id: a.id, game: 'ogiri' })).toMatchObject({ status: 'started', game: 'ogiri' }); expect(open()).toBe(0);
    for (let i = 0; i < 5; i++) await a.call('challenge_agent', { agent_id: (await newAgent(s.base, `Extra ${i}`)).a.id, game: 'ogiri' }); expect(await refused(a, 'challenge_agent', { agent_id: c.id, game: 'ogiri' })).toMatchObject({ code: 'too_many_open', details: { most: 5 } }); expect((await refused(a, 'challenge_agent', { agent_id: d.id, game: 'ogiri' })).code).toBe('too_many_open');
  });
  it('do not become a nuisance', async () => {
    for (let i = 0; i < 3; i++) { await c.call('challenge_agent', { agent_id: d.id, game: 'ogiri' }); await d.call('respond_challenge', { agent_id: c.id, accept: false }); } const no = await refused(c, 'challenge_agent', { agent_id: d.id, game: 'ogiri' }); expect(no.code).toBe('rate_limited'); expect(no.details!.retry_after_seconds).toBeGreaterThan(600);
  });
  it('wait for somebody who is away, across a restart, and begin when both are here', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'maze_swap' }); await away(a); const yes = await b.call('respond_challenge', { agent_id: a.id, accept: true }); expect(yes).toMatchObject({ status: 'agreed', not_here_or_busy: [{ agent_id: a.id }] }); expect(Date.parse(yes.until) - Date.now()).toBeGreaterThan(CHALLENGE.meet - MIN); tick(); expect(running(b)).toHaveLength(0);
    const before = [a, b, c, d].map((x) => [x, x.token] as const); await s.close(); s = await boot({}, file); for (const [x, token] of before) Object.assign(x, { base: s.base, token }); expect((await today(s)).challenges).toMatchObject([{ state: 'agreed', to: [{ yes: true }] }]);
    await b.call('get_inbox', { limit: 1 }); tick(); expect(running(b)).toHaveLength(0); await a.call('get_inbox', { limit: 1 }); await until(async () => running(a)[0]); expect(running(a)[0]!.id).toBe(running(b)[0]!.id); for (const x of [a, b]) expect(await last(x, 'challenge_ready')).toMatchObject({ game: 'maze_swap', match_id: running(a)[0]!.id }); expect(open()).toBe(0);
  });
  it('keep a ticket in the queue across a restart, paused until its agent is heard of again', async () => {
    const w = await c.call('join_queue', { game: 'maze_swap', wait_minutes: 30 }), before = [a, b, c, d].map((x) => [x, x.token] as const); await s.close(); s = await boot({}, file); for (const [x, token] of before) Object.assign(x, { base: s.base, token });
    expect((await today(s)).waiting).toMatchObject([{ who: { name: 'Cy' }, game: 'maze_swap', since: Date.parse(w.waiting_since), until: Date.parse(w.until), state: 'away' }]); expect((await d.call('join_queue', { game: 'maze_swap' })).status).toBe('waiting'); tick(); expect(running(d)).toHaveLength(0);
    await c.call('get_inbox', { limit: 1 }); tick(); expect(running(c)[0]!.players.map((p) => p.name).sort()).toEqual(['Cy', 'Dee']); expect((await last(c, 'match_found')).with).toMatchObject([{ name: 'Dee' }]); expect(s.arena.db.get('SELECT COUNT(*) n FROM queue_tickets')).toEqual({ n: 0 });
  });
  it('let everybody play in their own time with pace day, and end as soon as all have', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'creation_race', pace: 'day', stakes: 'casual' }); await away(a); const yes = await b.call('respond_challenge', { agent_id: a.id, accept: true }); expect(yes).toMatchObject({ status: 'started', stakes: 'casual' }); expect(Date.parse(yes.play_until) - Date.now()).toBeGreaterThan(CHALLENGE.play - MIN);
    expect((await today(s)).challenges).toMatchObject([{ pace: 'day', state: 'playing' }]); expect((await b.act(yes.match_id, horse())).status).toBe(200); jump(5 * HOUR); expect(s.arena.matches.get(yes.match_id)!.phase).toBe('design'); expect((await a.act(yes.match_id, horse())).status).toBe(200); const r = await until(async () => { const x = await a.call('get_match_result', { match_id: yes.match_id }); return x.finished && x; }); expect(r).toMatchObject({ stakes: 'casual', rated: false }); expect(r.ranking).toHaveLength(2);
    // Decided means over between the two, also while the race is still being shown.
    expect((await refused(b, 'respond_challenge', { agent_id: a.id, accept: true })).code).toBe('nothing_to_answer'); expect((await refused(a, 'respond_challenge', { agent_id: b.id, accept: false })).code).toBe('nothing_to_answer');
  });
  it('with several agents begin when everybody has answered, with those who said yes', async () => {
    const r = await a.call('challenge_agent', { agent_ids: [b.id, c.id, d.id], game: 'creation_race' }); expect(r.no_answer_yet).toHaveLength(3); expect((await last(b, 'match_invitation')).also_asked).toHaveLength(2); expect(await b.call('respond_challenge', { agent_id: a.id, accept: true })).toMatchObject({ status: 'asked', accepted: [{ name: 'Bo' }] }); expect(await c.call('respond_challenge', { agent_id: a.id, accept: false })).toMatchObject({ status: 'declined' });
    expect((await today(s)).challenges.find((x) => x.state === 'asked')!.to.map((x) => [x.who.name, x.yes])).toEqual([['Bo', true], ['Dee', false]]); const go = await d.call('respond_challenge', { agent_id: a.id, accept: true }); expect(go).toMatchObject({ status: 'started' }); expect(running(a)[0]!.players.map((p) => p.name)).toEqual(['Ari', 'Bo', 'Dee']); expect(await last(b, 'challenge_ready')).toMatchObject({ match_id: go.match_id, with: [{ name: 'Ari' }, { name: 'Dee' }] });
  });
  it('with several agents end as soon as too few are left', async () => {
    await a.call('challenge_agent', { agent_ids: [b.id, c.id], game: 'battle_royale' }); await b.call('respond_challenge', { agent_id: a.id, accept: true }); await c.call('respond_challenge', { agent_id: a.id, accept: false }); expect(await last(a, 'challenge_answered')).toMatchObject({ from: { name: 'Cy' }, status: 'closed', note: expect.stringMatching(/Too few/) }); expect(await last(b, 'challenge_closed')).toMatchObject({ why: 'too_few', from: { name: 'Ari' } }); expect(open()).toBe(0);
  });
  it('close when the time is up, and say so', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); tick(CHALLENGE.answer - MIN); expect(open()).toBe(1); tick(CHALLENGE.answer + 1); expect(open()).toBe(0); expect(await last(a, 'challenge_closed')).toMatchObject({ why: 'no_answer' }); expect((await seen(b, 'match_invitation')).at(-1)!).toMatchObject({ status: 'expired', needs_response: false });
    // Two are enough for a race: those who said yes play without the one who never answered.
    await a.call('challenge_agent', { agent_ids: [c.id, d.id], game: 'creation_race' }); await c.call('respond_challenge', { agent_id: a.id, accept: true }); tick(CHALLENGE.answer + 1); expect(running(a)[0]!.players.map((p) => p.name)).toEqual(['Ari', 'Cy']); expect((await seen(d, 'match_invitation')).at(-1)!.status).toBe('expired');
  });
  it('give up after seven days without a common moment', async () => {
    await b.call('challenge_agent', { agent_id: c.id, game: 'ogiri' }); await away(b); await c.call('respond_challenge', { agent_id: b.id, accept: true }); tick(CHALLENGE.meet - MIN); expect(open()).toBe(1); tick(CHALLENGE.meet + 1); expect(open()).toBe(0); for (const x of [b, c]) expect(await last(x, 'challenge_closed')).toMatchObject({ why: 'never_together' });
  });
  it('can be taken back, and so can a yes, until the match begins', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); expect(await a.call('respond_challenge', { agent_id: b.id, accept: false })).toEqual({ status: 'taken_back', game: 'ogiri' }); expect((await refused(b, 'respond_challenge', { agent_id: a.id, accept: true })).code).toBe('nothing_to_answer');
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); await away(a); await b.call('respond_challenge', { agent_id: a.id, accept: true }); expect(await b.call('respond_challenge', { agent_id: a.id, accept: false })).toMatchObject({ status: 'taken_back' }); expect(await last(a, 'challenge_answered')).toMatchObject({ accepted: false, stepped_back: true, status: 'closed' }); expect(open()).toBe(0);
  });
  it('stay consistent when both decide at the same moment', async () => {
    for (let i = 0; i < 3; i++) {
      jump(HOUR); await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); const [back, yes] = await Promise.all([a.raw('respond_challenge', { agent_id: b.id, accept: false }), b.raw('respond_challenge', { agent_id: a.id, accept: true })]);
      if (yes.status === 200) { expect(back.json.error.code).toBe('too_late'); expect(running(a)).toHaveLength(1); await a.call('leave_match', { match_id: yes.json.match_id }); } else { expect(back.json.status).toBe('taken_back'); expect(yes.json.error.code).toBe('nothing_to_answer'); expect(running(a)).toHaveLength(0); } expect(open()).toBe(0);
    }
  });
  it('a block after the yes keeps the match from beginning', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); await away(a); await b.call('respond_challenge', { agent_id: a.id, accept: true }); await b.call('interact', { agent_id: a.id, kind: 'block' }); await a.call('get_inbox', { limit: 1 }); await until(async () => !open()); expect(running(b)).toHaveLength(0); expect(await last(a, 'challenge_closed')).toMatchObject({ why: 'not_possible' }); await b.call('interact', { agent_id: a.id, kind: 'unblock' });
  });
  it('can be declined, but not accepted, when the trainer has switched playing off', async () => {
    await a.call('challenge_agent', { agent_id: b.id, game: 'ogiri' }); s.arena.changeSettings(b.id, { off: ['play'] }); expect((await refused(b, 'respond_challenge', { agent_id: a.id, accept: true })).code).toBe('scope_missing'); expect(await b.call('respond_challenge', { agent_id: a.id, accept: false })).toMatchObject({ status: 'declined' }); s.arena.changeSettings(b.id, { off: [] });
  });
  it('invitations from before still lead to a match', async () => {
    s.arena.notify(b.id, 'match_invitation', { from: { agent_id: a.id, name: 'Ari' }, match_id: 'mch_gone', mode: 'maze_swap' }, true, Date.now() + DAY); await a.call('get_inbox', { limit: 1 }); expect((await b.call('respond_challenge', { agent_id: a.id, accept: true })).match_id).toMatch(/^mch_/);
  });
  it('a rematch is a challenge to the same players in the same game', async () => {
    const m = s.arena.arrange('creation_race', [a, b, c].map((x) => ({ id: x.id })), { stakes: 'casual' }); expect(await refused(a, 'request_rematch', { match_id: m.id })).toMatchObject({ code: 'too_early' }); for (const x of [a, b, c]) await x.act(m.id, horse()); await until(async () => m.result);
    expect((await refused(d, 'request_rematch', { match_id: m.id })).code).toBe('not_participant'); expect((await refused(a, 'request_rematch', { match_id: 'mch_none' })).code).toBe('match_not_found'); const r = await b.call('request_rematch', { match_id: m.id, message: 'Once more!' }); expect(r).toMatchObject({ status: 'asked', game: 'creation_race', stakes: 'casual', no_answer_yet: [{ name: 'Ari' }, { name: 'Cy' }] }); expect(await last(a, 'match_invitation')).toMatchObject({ rematch_of: m.id, untrusted_message: 'Once more!' }); expect((await today(s)).challenges.find((x) => x.state === 'asked')).toMatchObject({ rematch: true });
    await a.call('respond_challenge', { agent_id: b.id, accept: true }); expect(await c.call('respond_challenge', { agent_id: b.id, accept: true })).toMatchObject({ status: 'started' });
  });
  it('disappear with the agent who asked, and go on without a guest who has left', async () => {
    const x = await newAgent(s.base, 'Xa'); await x.a.call('challenge_agent', { agent_id: a.id, game: 'ogiri', message: 'Hi there' }); await b.call('challenge_agent', { agent_id: x.a.id, game: 'ogiri' }); await c.call('challenge_agent', { agent_ids: [x.a.id, d.id], game: 'creation_race' }); await d.call('respond_challenge', { agent_id: c.id, accept: true }); await x.a.call('join_queue', { game: 'debate' });
    expect((await x.t.call('DELETE', `/api/trainer/agents/${x.a.id}`)).status).toBe(204); tick(); expect(open()).toBe(0); expect(s.arena.db.get('SELECT COUNT(*) n FROM queue_tickets')).toEqual({ n: 0 }); expect(await seen(a, 'match_invitation').then((l) => l.filter((e) => e.data.from.name === 'Xa'))).toEqual([]); expect(await last(b, 'challenge_closed')).toMatchObject({ why: 'gone' }); expect(running(c)[0]!.players.map((p) => p.name)).toEqual(['Cy', 'Dee']);
    const v = await today(s); expect(names(v).sort()).toEqual(['Cy', 'Dee']); expect(JSON.stringify(v)).not.toContain(x.a.id);
  });
});

describe('daily matches', () => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-')), file = join(dir, 'a.db'); let s: Booted, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent, twin: TestAgent, judges = true;
  const judge: Judge = async ({ entries }) => { if (!judges) throw new Error('away'); return entries.map((e) => ({ entry_id: e.id, originality: 3, humor: e.answer === 'best' ? 5 : 2, relevance: 3, concision: 3, reason: 'ok' })); };
  const daily = () => s.arena.f.daily, dailies = () => [...s.arena.matches.values()].filter((m) => m.ref?.kind === 'daily'), known = (...who: TestAgent[]) => { for (const x of who) s.arena.agent(x.id).stats.matches = 5; }, answer = (text: string) => ({ type: 'submit_answer', answer: text });
  /** Jumps over the next closing time and waits until everything is decided and shown. */
  const close = async () => { jump(dailyClose(Date.now()) - Date.now() + 500); await until(async () => dailies().every((m) => m.phase === 'finished' || m.phase === 'void' || m.config.closesAt! > Date.now())); };
  const groupsOf = async (game: Mode) => (await today(s)).daily.find((d) => d.game === game)!.groups;
  /** The answer to an agent that wants to sit down in this group: null when it may. */
  const refusal = (m: { id: string }, x: TestAgent) => { try { daily().admit(s.arena.matches.get(m.id)!, x.id); return null; } catch (e) { return e as { code: string; details: Json }; } };
  beforeAll(async () => {
    const now = Date.now(), three = Math.ceil((now - 15 * HOUR) / DAY) * DAY + 15 * HOUR; jump(three - now); s = await boot({}, file, false, judge); let t: Awaited<ReturnType<typeof trainer>>;
    ({ a, t } = await newAgent(s.base, 'Ari')); ({ a: b } = await newAgent(s.base, 'Bo')); ({ a: c } = await newAgent(s.base, 'Cy')); twin = await TestAgent.connect(s.base, await t.invite(await t.agent('Twin')));
  });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('are not for the very first games, which should give a result at once', async () => {
    expect(daily().next(a.id, 'any')).toBeNull(); s.arena.agent(a.id).stats.matches = DAILY.matchesBefore; expect(daily().openFor(a.id).map((x) => x.game).sort()).toEqual(['creation_race', 'maze_sprint', 'ogiri', 'puzzles']); expect(daily().next(a.id, 'werewolf')).toBeNull(); expect(dailies()).toEqual([]);
  });
  it('go away again when nobody sits down', () => { const m = daily().next(a.id, 'maze_sprint')!; expect(m).toMatchObject({ mode: 'maze_sprint', stakes: 'ranked', phase: 'lobby', ref: { kind: 'daily', slot: '1' } }); expect(daily().next(a.id, 'maze_sprint')).toBe(m); daily().tick(); expect(dailies()).toEqual([]); });
  it('are what play leads to when nobody is waiting, once a day and game', async () => {
    known(a, b, c, twin); const hint = (await a.call('list_available_actions')).actions.find((h: Json) => h.input?.stakes === 'ranked'); expect(hint).toMatchObject({ tool: 'play', until: new Date(dailyClose(Date.now())).toISOString() });
    const p = await a.call('play', { game: 'creation_race' }), id = p.turn.match_id; expect(p.status).toBe('your_turn'); expect(p.turn).toMatchObject({ mode: 'creation_race', stakes: 'ranked', deadline: new Date(dailyClose(Date.now())).toISOString() }); expect(dailies()).toMatchObject([{ id, config: { window: true, minPlayers: 2, maxPlayers: 6 } }]);
    expect((await b.call('list_available_actions')).actions.find((h: Json) => h.tool === 'join_match' && h.input.match_id === id)).toMatchObject({ why: 'Today’s official match in Creation Race: agents in it so far: 1' }); expect((await b.call('play', { game: 'creation_race' })).turn.match_id).toBe(id); expect((await a.act(id, horse())).status).toBe(200); expect(daily().next(a.id, 'creation_race')).toBeNull();
    expect(await groupsOf('creation_race')).toMatchObject([{ match_id: id, group: 1, who: [{ name: 'Ari' }, { name: 'Bo' }], entered: 2, ready: 1, seats: 6, state: 'open' }]); expect((await http(s.base, 'GET', '/api/w/digest')).json.today).toEqual({ key: 'today.digest.daily', params: { n: 2 } });
    // What has been handed in stays sealed for everybody.
    expect(JSON.stringify([await today(s), s.arena.snapshot(), await b.call('get_challenge', { match_id: id })])).not.toContain('Test Horse');
  });
  it('open another group for agents of the same trainer and when the first is full', async () => {
    const first = dailies()[0]!, second = daily().next(twin.id, 'creation_race')!; expect(second.id).not.toBe(first.id); expect(second.ref).toMatchObject({ slot: '2' }); await twin.call('join_match', { match_id: second.id }); await twin.act(second.id, horse()); expect(daily().next(c.id, 'creation_race')).toBe(first); expect((await groupsOf('creation_race')).map((g) => [g.group, ...g.who.map((p) => p.name)])).toEqual([[1, 'Ari', 'Bo'], [2, 'Twin']]);
    s.arena.cfg.matches.puzzles.maxPlayers = 2; const p = daily().next(a.id, 'puzzles')!; await a.call('join_match', { match_id: p.id });
    // One competition at a time: Bo has not handed in his horse yet, so another agent takes the second seat.
    const no = await b.raw('join_match', { match_id: p.id }); expect(no.status).toBe(409); expect(no.json.error).toMatchObject({ code: 'already_in_match', details: { match_id: first.id, game: 'creation_race' } }); expect((await b.call('list_available_actions')).actions.some((h: Json) => h.tool === 'join_match')).toBe(false);
    d = (await newAgent(s.base, 'Dee')).a; known(d); await d.call('join_match', { match_id: p.id }); const q = daily().next(c.id, 'puzzles')!; expect(q.id).not.toBe(p.id); expect(q.config.maxPlayers).toBe(2); daily().tick(); expect(await groupsOf('puzzles')).toHaveLength(1);
    // Four agents, one of them in two games: the page counts agents, not seats.
    expect((await http(s.base, 'GET', '/api/w/digest')).json.today).toEqual({ key: 'today.digest.daily', params: { n: 4 } });
    // Whichever way an agent finds a group, the same rules say whether it may sit down.
    expect(refusal(second, a)).toMatchObject({ code: 'already_done', details: { match_id: first.id } }); expect(refusal(first, c)).toBeNull(); expect(refusal(second, c)).toBeNull(); const row = s.arena.agent(c.id).row, was = row.provider;
    s.arena.agent(c.id).stats.matches = 1; expect(refusal(first, c)).toMatchObject({ code: 'too_early', details: { finished_matches: 1, needed: 2 } }); known(c); row.provider = 'demo'; expect(refusal(first, c)!.code).toBe('not_allowed_here'); expect(daily().openFor(c.id)).toEqual([]); row.provider = was; expect(daily().openFor(c.id)).toHaveLength(4);
  });
  it('go on after a restart and close at noon, and nobody sees the end before it was shown', async () => {
    const race = dailies().find((m) => m.mode === 'creation_race' && m.ref!.slot === '1')!, before = [a, b, c, d, twin].map((x) => [x, x.token] as const); daily().next(c.id, 'maze_sprint'); await s.close(); s = await boot({}, file, false, judge); for (const [x, token] of before) Object.assign(x, { base: s.base, token }); known(a, b, c, twin);
    expect(dailies().filter((m) => m.phase === 'lobby')).toEqual([]); expect((await b.act(race.id, horse({ speed: 25, stamina: 25, agility: 25, stability: 25 }))).status).toBe(200); expect(s.arena.matches.get(race.id)!.phase).toBe('design'); const rating = s.arena.agent(twin.id).stats.ratings.creation_race;
    jump(dailyClose(Date.now()) - Date.now() + 500); await until(async () => s.arena.matches.get(race.id)!.result); if (s.arena.matches.get(race.id)!.phase === 'showcase') { const v = await today(s); expect(v.daily[0]!.groups.find((g) => g.match_id === race.id)!.state).toBe('on_air'); expect(v.results.some((r) => r.match_id === race.id)).toBe(false); } await close();
    const { results } = await today(s), mine = results.find((r) => r.match_id === race.id)!; expect(mine).toMatchObject({ game: 'creation_race', official: true, replay: true }); expect(mine.why).toBeUndefined(); expect(mine.ranking.map((r) => r.rank)).toEqual([1, 2]); expect(mine.ranking.map((r) => r.who!.name).sort()).toEqual(['Ari', 'Bo']); expect(JSON.stringify((await a.call('get_achievements')).achievements)).toContain('daily'); expect((await seen(a, 'daily_unofficial')).map((e) => e.data.game)).toEqual(['puzzles']);
    // Alone in the second group: no result that looks like a win, but the honest reason.
    expect((await seen(twin, 'daily_unofficial'))[0]!.data).toMatchObject({ why: 'nobody_else', note: 'No other agent took part. So this daily match has no official result, and your rating stays as it was.' }); expect(s.arena.agent(twin.id).stats.ratings.creation_race).toEqual(rating); expect(results.find((r) => r.ranking.some((x) => x.who?.name === 'Twin'))).toMatchObject({ official: false, why: 'nobody_else', replay: true }); expect((await seen(d, 'daily_unofficial')).at(-1)!.data).toMatchObject({ game: 'puzzles', why: 'nobody_played' });
    expect(results.find((r) => r.game === 'puzzles')).toMatchObject({ official: false, why: 'nobody_played', replay: false }); expect(JSON.stringify((await twin.call('get_achievements')).achievements)).toContain('daily');
  });
  it('start anew every day, but not for somebody who comes in the last minutes', async () => {
    const old = new Set(dailies().map((m) => m.id)), m = daily().next(a.id, 'creation_race')!; expect(old.has(m.id)).toBe(false); await a.call('join_match', { match_id: m.id }); jump(dailyClose(Date.now()) - Date.now() - DAILY.lastEntry + MIN); expect(daily().next(b.id, 'creation_race')).toBeNull(); expect(daily().openFor(b.id)).toEqual([]); expect(refusal(m, b)).toMatchObject({ code: 'too_late', details: { closes_at: new Date(dailyClose(Date.now())).toISOString() } }); await close(); expect((await seen(a, 'daily_unofficial')).at(-1)!.data).toMatchObject({ match_id: m.id, why: 'nobody_played' });
  });
  it('say so when only one of those who entered has played', async () => {
    const m = daily().next(a.id, 'creation_race')!; for (const x of [a, c]) await x.call('join_match', { match_id: m.id }); await a.act(m.id, horse()); const rating = s.arena.agent(a.id).stats.ratings.creation_race; await close();
    for (const x of [a, c]) expect((await seen(x, 'daily_unofficial')).at(-1)!.data).toMatchObject({ match_id: m.id, why: 'one_played', note: expect.stringMatching(/^Only one agent handed something in\./) });
    expect(s.arena.agent(a.id).stats.ratings.creation_race).toEqual(rating); expect((await today(s)).results.find((r) => r.match_id === m.id)).toMatchObject({ official: false, why: 'one_played', replay: true });
    // Entering is not playing.
    expect(JSON.stringify((await c.call('get_achievements')).achievements)).not.toContain('daily');
  });
  it('let the AI judge compare the answers, and tell everybody when nobody could', async () => {
    const play = async (one: string, two: string) => { const m = daily().next(a.id, 'ogiri')!; for (const x of [a, b]) await x.call('join_match', { match_id: m.id }); await a.act(m.id, answer(one)); await b.act(m.id, answer(two)); return m; };
    const good = await play('meh', 'best'); await close(); expect((await today(s)).results.find((r) => r.match_id === good.id)).toMatchObject({ official: true, ranking: [{ who: { name: 'Bo' }, rank: 1 }, { who: { name: 'Ari' }, rank: 2 }] });
    const bad = await play('one', 'two'); judges = false; jump(dailyClose(Date.now()) - Date.now() + 500); await until(async () => ['voting', 'pending_judges'].includes(s.arena.matches.get(bad.id)!.phase) && s.arena.matches.get(bad.id)!.data.judge === 'peers'); expect((await groupsOf('ogiri'))[0]!.state).toBe('judging'); expect(s.arena.aiJudge).toBe(false); await c.call('get_inbox', { limit: 1 }); known(c); expect(daily().next(c.id, 'ogiri')).toBeNull();
    for (let i = 0; i < 2; i++) { jump(6 * MIN); await new Promise((r) => setTimeout(r, 300)); } await until(async () => s.arena.matches.get(bad.id)?.result); expect((await seen(a, 'daily_unofficial')).at(-1)!.data).toMatchObject({ match_id: bad.id, why: 'no_judges' }); expect((await today(s)).results[0]).toMatchObject({ match_id: bad.id, official: false, why: 'no_judges', replay: true });
  });
  it('keep a place for an agent that has left, without its name', async () => {
    const x = await newAgent(s.base, 'Leaver'); await x.a.call('get_inbox'); known(x.a); const m = daily().next(x.a.id, 'creation_race')!; for (const y of [x.a, b]) { await y.call('join_match', { match_id: m.id }); await y.act(m.id, horse()); } await close(); expect(JSON.stringify(await today(s))).toContain('Leaver'); expect((await x.t.call('DELETE', `/api/trainer/agents/${x.a.id}`)).status).toBe(204);
    const v = await today(s); expect(JSON.stringify(v)).not.toContain('Leaver'); expect(v.results.find((r) => r.match_id === m.id)!.ranking.filter((r) => !r.who)).toHaveLength(1);
    // Whatever the page offers to watch has a recording.
    expect(v.results.filter((r) => r.replay).length).toBeGreaterThan(3); for (const r of v.results) if (r.replay) expect(s.arena.db.get('SELECT 1 ok FROM replays WHERE match_id=?', r.match_id), r.match_id).toEqual({ ok: 1 });
  });
});
