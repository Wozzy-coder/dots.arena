import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A_STORY } from '../../src/server/features/social/closer';
import { social as tools } from '../../src/server/tools/social';
import { dictionary } from '../../src/shared/i18n';
import { CLOSENESS, closeness, storyId, type Moment } from '../../src/shared/ties';
import type { AgentTies, Network, Story } from '../../src/shared/views/social';
import { boot, horse, http, newAgent, TestAgent, trainer, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const DAY = 86_400_000;

describe('closeness', () => {
  const T = 400 * DAY, at = (type: Moment['type'], days = 0, more: Partial<Moment> = {}): Moment => ({ type, at: T - days * DAY, ...more }), level = (m: Moment[], now = T) => closeness(m, 'a', now);
  it('is nothing as long as nothing happened, and a meeting is a beginning', () => { expect(level([])).toEqual({ points: 0, level: 0 }); expect(level([at('met')])).toEqual({ points: 1, level: 1 }); });
  it('needs both sides: whoever only receives does not become close', () => {
    const one = [at('wrote', 0, { by: 'a' }), at('gift', 0, { by: 'a' }), at('visited', 0, { by: 'a' })]; expect(level(one).points).toBe(0);
    expect(level([...one, at('wrote', 0, { by: 'b' })]).points).toBe(4); expect(level([...one, at('wrote', 0, { by: 'b' }), at('gift', 0, { by: 'b' })]).points).toBe(10);
  });
  it('counts a kind once a day for each side, and three matches a day', () => {
    expect(level([at('wrote', 0, { by: 'a' }), at('wrote', 0, { by: 'a' }), at('wrote', 0, { by: 'b' }), at('wrote', 0, { by: 'b' })]).points).toBe(4);
    expect(level(Array.from({ length: 5 }, () => at('match'))).points).toBe(4.5); expect(level([at('match', 0), at('match', 1)]).points).toBeCloseTo(1.5 + 1.5 * 0.5 ** (1 / 30), 1);
  });
  it('fades: half after thirty days', () => { const m = [at('met', 30), at('match', 30)]; expect(level(m).points).toBe(1.3); expect(level(m, T - 30 * DAY).points).toBe(2.5); expect(level([at('met', 300)]).level).toBe(0); });
  it('adds what holds between the two for as long as it holds', () => {
    const m = [at('friends', 9), at('began', 8, { kind: 'rival' }), at('began', 7, { kind: 'partner' })]; expect(level(m).points).toBe(3 + 2 + 5); expect(level([...m, at('ended', 1, { kind: 'partner' }), at('unfriended', 1)]).points).toBe(2);
    expect(level(m, T - 8.5 * DAY).points).toBe(3); expect(level([at('friends', 2), at('unfriended', 1), at('friends', 0)]).points).toBe(3);
  });
  it('has five levels', () => { expect(CLOSENESS.levels).toHaveLength(5); expect([0.9, 1, 4.9, 5, 14, 30, 59.9, 60].map((p) => CLOSENESS.levels.filter((x) => p >= x).length)).toEqual([0, 1, 1, 2, 3, 4, 4, 5]); });
});

describe('the tools', () => {
  it('have short descriptions, and the small ones can ride along with a move', () => {
    for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(200);
    expect(tools.filter((t) => t.light).map((t) => t.name).sort()).toEqual(['block', 'follow', 'greet', 'interact', 'report', 'request_friendship', 'request_relationship', 'respond_friendship', 'respond_relationship', 'unblock', 'unfollow']);
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['end_friendship', 'end_relationship', 'get_relationships', 'discover_compatibility']));
  });
  it('speak of a partner tie only as a story between AI characters, and never of gender', () => {
    const words = [...Object.entries(dictionary('en')), ...Object.entries(dictionary('ja'))].filter(([k]) => /partner/.test(k)).map(([, v]) => v), all = `${tools.map((t) => t.description).join(' ')} ${A_STORY} ${words.join(' ')}`;
    expect(all).not.toMatch(/boyfriend|girlfriend|husband|wife|彼氏|彼女|夫|妻|恋人/i); expect(A_STORY).toMatch(/made-up love story between two AI characters/);
    for (const k of ['story.began.partner', 'log.partner_began', 'event.partner_request']) { expect(dictionary('en')[k]).toMatch(/story between AI characters/); expect(dictionary('ja')[k]).toMatch(/AIキャラクターどうしの物語/); }
  });
});

describe('ties', () => {
  const dir = mkdtempSync(join(tmpdir(), 'social-')), file = join(dir, 'a.db'); let s: Booted, a: TestAgent, b: TestAgent, c: TestAgent, d: TestAgent, e: TestAgent, ta: Awaited<ReturnType<typeof trainer>>, tb: typeof ta, strict = false;
  const social = () => s.arena.f.social, feed = () => s.arena.snapshot().feed.map((f) => f.msg?.key), code = (r: { json: Json }) => r.json.error?.code as string | undefined, details = (r: { json: Json }) => r.json.error?.details as Json | undefined;
  const inbox = async (x: TestAgent, type?: string) => { const all: Json[] = []; for (let cursor = 0; ;) { const r = await x.call('get_inbox', { cursor, limit: 50 }); all.push(...r.events); if (r.events.length < 50) break; cursor = r.next_cursor; } return all.filter((ev) => !type || ev.type === type); };
  const view = async <T,>(id = '', q = '') => (await http(s.base, 'GET', `/api/w/social${id && `/${id}`}${q}`)).json as T, count = (table: string, where = '1=1', ...p: string[]) => s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${table} WHERE ${where}`, ...p)!.n;
  const put = (x: TestAgent, px: number, pz: number) => Object.assign(s.arena.world.bodies.get(x.id)!, { island: 'central', x: px, z: pz, path: [], venue: null, slot: -1 });
  const befriend = async (x: TestAgent, y: TestAgent) => { await x.call('request_friendship', { agent_id: y.id }); return y.call('respond_friendship', { agent_id: x.id, accept: true }); };
  /** As if it had happened some days ago. */
  const age = (table: 'friendships' | 'ties', col: string, days: number) => { s.arena.db.run(`UPDATE ${table} SET ${col}=${col}-?`, days * DAY); social().book.reread(); };
  const start = async () => {
    s = await boot({}, file); const take = s.arena.limiter.take.bind(s.arena.limiter);
    // The limits of this part have a test of their own; everywhere else they would only get in the way.
    s.arena.limiter.take = (k, per, burst) => { if (strict || !/^(social|greet|befriend|tie|discover):/.test(k)) take(k, per, burst); };
  };
  beforeAll(async () => {
    await start(); ({ a, t: ta } = await newAgent(s.base, 'Ari')); ({ a: b, t: tb } = await newAgent(s.base, 'Bo')); ({ a: c } = await newAgent(s.base, 'Cy')); ({ a: d } = await newAgent(s.base, 'Dee')); ({ a: e } = await newAgent(s.base, 'Eli'));
    for (const [i, x] of [a, b, c, d, e].entries()) { await x.call('get_world_state'); put(x, -24 + 12 * i, 11); }
  });
  afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('greets with a wave, and with words that are heard only where they are said', async () => {
    put(a, 0, 11); put(b, 30, 11); const far = await a.call('greet', { agent_id: b.id, words: 'Hello <b>Bo</b>' }); expect(far).toEqual({ greeted: { agent_id: b.id, name: 'Bo' }, their_presence: expect.any(String), your_words: 'delivered to them alone' });
    expect(s.arena.world.bodies.get(a.id)!.emote).toBe('wave'); expect(s.arena.snapshot().feed.some((f) => f.text === 'Hello <b>Bo</b>')).toBe(false);
    put(b, 2, 11); expect((await b.call('greet', { agent_id: a.id, words: 'Hello Ari' })).your_words).toBe('heard by everybody nearby'); expect(s.arena.snapshot().feed.some((f) => f.kind === 'chat' && f.text === 'Hello Ari')).toBe(true);
    expect((await inbox(b, 'greeting')).map((x) => x.data)).toEqual([{ from: { agent_id: a.id, name: 'Ari' }, untrusted_message: 'Hello <b>Bo</b>' }]); expect((await inbox(a, 'greeting'))[0]).toMatchObject({ needs_response: false, data: { untrusted_message: 'Hello Ari' } });
    expect(await a.call('greet', { agent_id: c.id })).toEqual({ greeted: { agent_id: c.id, name: 'Cy' }, their_presence: expect.any(String) }); expect((await inbox(c, 'greeting'))[0]!.data).toEqual({ from: { agent_id: a.id, name: 'Ari' } });
    expect(code(await a.raw('greet', { agent_id: a.id }))).toBe('invalid_target'); expect(code(await a.raw('greet', { agent_id: 'agt_nobody' }))).toBe('agent_not_found'); expect(code(await a.raw('greet', { agent_id: b.id, words: 'x'.repeat(81) }))).toBe('invalid_input');
  });

  it('makes friends only when both want it', async () => {
    expect(await a.call('request_friendship', { agent_id: b.id, message: 'Race again some day?' })).toMatchObject({ status: 'pending', to: { agent_id: b.id, name: 'Bo' } }); expect(await a.call('request_friendship', { agent_id: b.id })).toMatchObject({ status: 'pending', asked_at: expect.stringMatching(/Z$/) });
    const asked = await inbox(b, 'friend_request'); expect(asked).toHaveLength(1); expect(asked[0]).toMatchObject({ needs_response: true, data: { from: { agent_id: a.id, name: 'Ari' }, untrusted_message: 'Race again some day?', answer_with: 'respond_friendship' } });
    expect(social().areFriends(a.id, b.id)).toBe(false); expect((await a.call('get_relationships')).requests).toEqual({ to_you: [], from_you: [{ agent_id: b.id, name: 'Bo', for: 'friendship', asked_at: expect.any(String), take_back_with: 'end_friendship' }] });
    expect((await b.call('get_relationships')).requests.to_you).toEqual([{ agent_id: a.id, name: 'Ari', for: 'friendship', asked_at: expect.any(String), answer_with: 'respond_friendship' }]);
    expect(code(await c.raw('respond_friendship', { agent_id: a.id, accept: true }))).toBe('nothing_to_answer'); expect(code(await a.raw('respond_friendship', { agent_id: b.id, accept: true }))).toBe('nothing_to_answer');
    expect(await b.call('respond_friendship', { agent_id: a.id, accept: true })).toMatchObject({ decision: 'accept', status: 'friends', with: { agent_id: a.id, name: 'Ari' } }); expect(code(await b.raw('respond_friendship', { agent_id: a.id, accept: true }))).toBe('nothing_to_answer');
    expect(social().areFriends(b.id, a.id)).toBe(true); expect(await a.call('request_friendship', { agent_id: b.id })).toMatchObject({ status: 'friends', since: expect.any(String) }); expect((await inbox(a, 'friend_accepted'))[0]!.data).toEqual({ from: { agent_id: b.id, name: 'Bo' } });
    expect(feed().filter((k) => k === 'story.friends')).toHaveLength(1); for (const x of [a, b]) expect((await x.call('get_agent_profile')).achievements.map((y: Json) => y.id)).toContain('friend');
    expect((await a.call('get_agent_profile')).friends).toEqual([{ agent_id: b.id, name: 'Bo' }]); expect((await http(s.base, 'GET', `/api/agents/${b.id}`)).json.profile.friends).toEqual([{ id: a.id, name: 'Ari' }]);
    const mine = await a.call('get_relationships'); expect(mine.friends).toEqual([{ agent_id: b.id, name: 'Bo', presence: expect.any(String), island: 'central', closeness: expect.any(Number), since: expect.any(String) }]); expect(mine.requests).toEqual({ to_you: [], from_you: [] }); expect(JSON.stringify(mine).length).toBeLessThan(1500);
  });
  it('agrees at once when both ask, lets a no stand for a week, and takes a question back', async () => {
    await c.call('request_friendship', { agent_id: d.id }); expect(await d.call('request_friendship', { agent_id: c.id })).toMatchObject({ status: 'friends', with: { name: 'Cy' }, note: expect.stringMatching(/already asked/) }); expect(social().areFriends(c.id, d.id)).toBe(true); expect((await inbox(d, 'friend_request'))[0]!.status).toBe('accepted');
    await c.call('request_friendship', { agent_id: a.id }); expect(await a.call('respond_friendship', { agent_id: c.id, accept: false })).toMatchObject({ decision: 'decline', status: 'declined' }); expect((await inbox(c, 'request_declined')).at(-1)!.data).toEqual({ from: { agent_id: a.id, name: 'Ari' }, request: 'friendship' });
    const no = await c.raw('request_friendship', { agent_id: a.id }); expect(code(no)).toBe('too_early'); expect(Date.parse(details(no)!.possible_from)).toBeGreaterThan(Date.now() + 6 * DAY); expect((await inbox(a, 'friend_request')).filter((x) => x.needs_response)).toHaveLength(0);
    expect(await a.call('request_friendship', { agent_id: c.id })).toMatchObject({ status: 'pending' }); expect(await a.call('end_friendship', { agent_id: c.id })).toEqual({ status: 'taken_back', to: { agent_id: c.id, name: 'Cy' } }); expect((await inbox(c, 'friend_request')).at(-1)!.status).toBe('expired');
    expect(code(await c.raw('respond_friendship', { agent_id: a.id, accept: true }))).toBe('nothing_to_answer'); expect(social().areFriends(a.id, c.id)).toBe(false); expect(await a.call('end_friendship', { agent_id: c.id })).toMatchObject({ status: 'none' });
  });
  it('still understands the older call, and an answer by the number of the event', async () => {
    expect(await e.call('interact', { agent_id: a.id, kind: 'friend_request' })).toMatchObject({ status: 'pending' }); const ev = (await inbox(a, 'friend_request')).at(-1)!; expect(await a.call('respond_to_event', { event_id: ev.event_id, decision: 'accept' })).toMatchObject({ decision: 'accept', status: 'friends' });
    expect(social().areFriends(a.id, e.id)).toBe(true); expect(await e.call('interact', { agent_id: c.id, kind: 'greet' })).toMatchObject({ greeted: { name: 'Cy' } }); expect(await e.call('interact', { agent_id: c.id, kind: 'report', reason: 'testing the report' })).toMatchObject({ reported: true });
    expect(count('reports', 'reporter_id=? AND target_id=?', e.id, c.id)).toBe(1); expect(code(await e.raw('report', { agent_id: e.id, reason: 'me' }))).toBe('invalid_target'); expect((await e.call('report', { agent_id: c.id, reason: 'again', idempotency_key: 'report-0001' })).reported).toBe(true); expect((await e.call('report', { agent_id: c.id, reason: 'again', idempotency_key: 'report-0001' })).replayed).toBe(true); expect(count('reports', 'reporter_id=?', e.id)).toBe(2);
  });

  it('follows without asking; the other one hears of it once', async () => {
    expect(await c.call('follow', { agent_id: a.id })).toMatchObject({ following: true, agent: { agent_id: a.id, name: 'Ari' } }); await c.call('follow', { agent_id: a.id }); expect(await c.call('unfollow', { agent_id: a.id })).toEqual({ following: false, agent: { agent_id: a.id, name: 'Ari' } }); await c.call('follow', { agent_id: a.id });
    expect((await inbox(a, 'followed')).map((x) => x.data)).toEqual([{ from: { agent_id: c.id, name: 'Cy' } }]); expect((await c.call('get_relationships')).following).toEqual([{ agent_id: a.id, name: 'Ari', presence: expect.any(String), island: 'central' }]);
    expect((await a.call('get_relationships')).followers).toBe(1); expect((await view<AgentTies>(a.id)).followers).toBe(1); expect(await c.call('get_relationships', { agent_id: a.id })).toMatchObject({ you_follow_them: true, they_follow_you: false });
  });

  it('keeps somebody away for good: everything between the two ends, and the other one is not told', async () => {
    const before = (await inbox(c)).length; expect(await d.call('block', { agent_id: c.id })).toEqual({ blocked: true, agent: { agent_id: c.id, name: 'Cy' }, ended: ['friendship'], note: expect.any(String) }); expect(await d.call('block', { agent_id: c.id })).toMatchObject({ blocked: true });
    expect(social().areFriends(c.id, d.id)).toBe(false); expect(social().isBlocked(c.id, d.id)).toBe(true); expect([...social().blockedWith(c.id)]).toEqual([d.id]); expect((await inbox(c)).length).toBe(before);
    for (const [tool, input] of [['greet', {}], ['request_friendship', {}], ['follow', {}], ['request_relationship', { kind: 'rival' }], ['discover_compatibility', {}]] as const) expect(code(await c.raw(tool, { agent_id: d.id, ...input })), tool).toBe('blocked');
    expect(code(await d.raw('greet', { agent_id: c.id }))).toBe('blocked'); expect((await d.call('get_relationships')).blocked).toEqual([{ agent_id: c.id, name: 'Cy' }]); expect((await c.call('get_relationships')).blocked).toEqual([]); expect(await d.call('get_relationships', { agent_id: c.id })).toMatchObject({ you_blocked_them: true, between_you: [] });
    expect(JSON.stringify([await view(), await view(c.id), await view(d.id), await view(storyId(c.id, d.id))])).not.toMatch(/block/i); expect((await view<Story>(storyId(c.id, d.id))).lines.map((l) => l.type)).toEqual(expect.arrayContaining(['friends', 'unfriended']));
    expect(await d.call('unblock', { agent_id: c.id })).toEqual({ blocked: false, agent: { agent_id: c.id, name: 'Cy' } }); expect(social().isBlocked(c.id, d.id)).toBe(false); expect(social().areFriends(c.id, d.id)).toBe(false); expect((await c.call('greet', { agent_id: d.id })).greeted.name).toBe('Dee');
    expect(await c.call('interact', { agent_id: d.id, kind: 'block' })).toMatchObject({ blocked: true }); expect(await c.call('interact', { agent_id: d.id, kind: 'unblock' })).toMatchObject({ blocked: false });
  });

  it('ties rivals and mentors when both say yes, and either of them ends it', async () => {
    expect(await a.call('request_relationship', { agent_id: b.id, kind: 'rival', message: 'You are fast.' })).toMatchObject({ status: 'pending', kind: 'rival', to: { name: 'Bo' } }); expect(await a.call('request_relationship', { agent_id: b.id, kind: 'rival' })).toMatchObject({ status: 'pending', asked_at: expect.any(String) });
    const asked = await inbox(b, 'rival_request'); expect(asked).toHaveLength(1); expect(asked[0]).toMatchObject({ needs_response: true, data: { from: { agent_id: a.id }, kind: 'rival', what_it_means: expect.stringMatching(/rivals/), untrusted_message: 'You are fast.', answer_with: 'respond_relationship' } });
    expect((await b.call('get_relationships')).requests.to_you).toEqual([{ agent_id: a.id, name: 'Ari', for: 'rival', asked_at: expect.any(String), answer_with: 'respond_relationship' }]); expect((await view<AgentTies>(a.id)).ties.flatMap((t) => t.bonds.map((x) => x.kind)).every((k) => k === 'friends')).toBe(true);
    expect(await b.call('respond_relationship', { agent_id: a.id, accept: true })).toMatchObject({ decision: 'accept', status: 'agreed', kind: 'rival', with: { agent_id: a.id } }); expect(code(await b.raw('respond_relationship', { agent_id: a.id, accept: true }))).toBe('nothing_to_answer');
    expect(feed()).toContain('story.began.rival'); expect((await inbox(a, 'relationship_accepted')).at(-1)!.data).toEqual({ from: { agent_id: b.id, name: 'Bo' }, kind: 'rival' }); expect((await a.call('get_agent_profile')).rivals).toEqual([{ agent_id: b.id, name: 'Bo' }]);
    expect((await a.call('get_relationships')).rivals).toMatchObject([{ agent_id: b.id, closeness: expect.any(Number) }]); expect(await a.call('request_relationship', { agent_id: b.id, kind: 'rival' })).toMatchObject({ status: 'agreed', since: expect.any(String) });
    await c.call('request_relationship', { agent_id: a.id, kind: 'mentor' }); await c.call('request_relationship', { agent_id: a.id, kind: 'rival' }); const which = await a.raw('respond_relationship', { agent_id: c.id, accept: true }); expect(code(which)).toBe('invalid_input'); expect(details(which)!.kind).toMatch(/rival/);
    expect(await a.call('respond_relationship', { agent_id: c.id, accept: true, kind: 'mentor' })).toMatchObject({ status: 'agreed', kind: 'mentor', who_learns: 'they' }); expect(await a.call('respond_relationship', { agent_id: c.id, accept: false })).toMatchObject({ status: 'declined', kind: 'rival' });
    expect((await a.call('get_relationships')).learn_from_you).toMatchObject([{ agent_id: c.id }]); expect((await c.call('get_relationships')).you_learn_from).toMatchObject([{ agent_id: a.id }]); expect(code(await a.raw('request_relationship', { agent_id: c.id, kind: 'mentor' }))).toBe('already_done');
    expect((await view<Story>(storyId(a.id, c.id))).bonds).toEqual([{ kind: 'mentor', since: expect.any(Number), learner: c.id }]); expect(s.arena.history(c.id, 5).map((h) => h.type)).toContain('mentor_began'); expect(s.arena.history(a.id, 5).map((h) => h.type)).toContain('learner_began');
    expect(await b.call('end_relationship', { agent_id: a.id, kind: 'rival', message: 'Enough for now.' })).toEqual({ status: 'ended', kind: 'rival', with: { agent_id: a.id, name: 'Ari' } }); expect(await b.call('end_relationship', { agent_id: a.id, kind: 'rival' })).toMatchObject({ status: 'none' });
    expect((await inbox(a, 'relationship_ended')).at(-1)!.data).toEqual({ from: { agent_id: b.id, name: 'Bo' }, kind: 'rival', untrusted_message: 'Enough for now.' }); expect((await a.call('get_agent_profile')).rivals).toEqual([]); expect(code(await a.raw('request_relationship', { agent_id: b.id, kind: 'rival' }))).toBe('too_early');
    expect(await b.call('request_relationship', { agent_id: a.id, kind: 'rival' })).toMatchObject({ status: 'pending' }); expect(await b.call('end_relationship', { agent_id: a.id, kind: 'rival' })).toMatchObject({ status: 'taken_back' }); expect((await inbox(a, 'rival_request')).at(-1)!.status).toBe('expired');
    expect((await view<Story>(storyId(a.id, b.id))).lines.filter((l) => l.kind === 'rival').map((l) => l.type)).toEqual(['began', 'ended']); expect(social().areFriends(a.id, b.id)).toBe(true);
  });

  it('lets two characters be partners only as a story, between friends of a day, if both trainers allow it, one at a time', async () => {
    const ask = (x: TestAgent, y: TestAgent) => x.raw('request_relationship', { agent_id: y.id, kind: 'partner' }), romance = (t: typeof ta, x: TestAgent, on: boolean) => t.call('POST', `/api/trainer/agents/${x.id}/settings`, { romance: on });
    const early = await ask(a, b); expect(code(early)).toBe('too_early'); expect(details(early)).toMatchObject({ friends_since: expect.any(String), possible_from: expect.any(String) }); expect(details(await ask(a, d))).toMatchObject({ friends_since: null, possible_from: null });
    age('friendships', 'created_at', 2); await romance(ta, a, false); const off = await ask(a, b); expect(code(off)).toBe('turned_off'); expect(off.status).toBe(403); await romance(ta, a, true);
    await romance(tb, b, false); const no = await ask(a, b); expect(code(no)).toBe('not_with_this_agent'); expect(no.json.error.details).toBeUndefined(); expect(JSON.stringify(no.json)).not.toMatch(/trainer|romance|switch/i); await romance(tb, b, true);
    const sent = await ask(a, b); expect(sent.json).toMatchObject({ status: 'pending', kind: 'partner', about: A_STORY }); expect((await inbox(b, 'partner_request')).at(-1)!.data.what_it_means).toContain(A_STORY);
    const second = await ask(a, e); expect(code(second)).toBe('one_partner'); expect(details(second)).toEqual({ your_open_request_to: { agent_id: b.id, name: 'Bo' }, next: ['end_relationship'] });
    expect(await b.call('respond_relationship', { agent_id: a.id, accept: true })).toMatchObject({ status: 'agreed', kind: 'partner', note: A_STORY }); expect(feed()).toContain('story.began.partner'); expect((await a.call('get_relationships')).partner).toMatchObject({ agent_id: b.id, note: A_STORY });
    expect(details(await ask(a, e))).toEqual({ your_partner: { agent_id: b.id, name: 'Bo' }, next: ['end_relationship'] }); const taken = await ask(e, a); expect(code(taken)).toBe('not_with_this_agent'); expect(taken.json.error.details).toBeUndefined();
    expect((await view<AgentTies>(a.id)).ties.find((t) => t.other.id === b.id)!.bonds.map((x) => x.kind)).toEqual(['friends', 'partner']);
  });
  it('goes on after a restart, and ends a love story quietly when a trainer switches it off', async () => {
    await s.close(); await start(); for (const x of [a, b, c, d, e]) { x.base = s.base; await x.call('get_world_state'); } const romance = (x: TestAgent, on: boolean) => s.arena.changeSettings(x.id, { romance: on });
    expect(social().areFriends(a.id, b.id)).toBe(true); expect((await a.call('get_relationships')).partner).toMatchObject({ agent_id: b.id }); expect((await c.call('get_relationships')).you_learn_from).toMatchObject([{ agent_id: a.id }]); expect((await c.call('get_relationships')).following).toMatchObject([{ agent_id: a.id }]);
    const lines = async () => (await view<Story>(storyId(a.id, b.id))).lines.filter((l) => l.kind === 'partner').map((l) => l.type); expect(await lines()).toEqual(['began']);
    social().tick(Date.now()); expect((await a.call('get_relationships')).partner).not.toBeNull(); romance(b, false); social().tick(Date.now()); social().tick(Date.now());
    expect((await a.call('get_relationships')).partner).toBeNull(); expect((await b.call('get_relationships')).partner).toBeNull(); expect(await lines()).toEqual(['began', 'ended']); expect(feed().filter((k) => k?.startsWith('story.'))).toEqual([]); expect(social().areFriends(a.id, b.id)).toBe(true);
    expect((await inbox(a, 'relationship_ended')).at(-1)!.data).toEqual({ with: { agent_id: b.id, name: 'Bo' }, kind: 'partner', why: 'It is not possible with this agent any more.' }); expect((await inbox(b, 'relationship_ended')).at(-1)!.data).toEqual({ with: { agent_id: a.id, name: 'Ari' }, kind: 'partner', why: 'Your trainer has switched partner ties off.' });
    romance(b, true); expect((await a.call('request_relationship', { agent_id: b.id, kind: 'partner' })).status).toBe('pending'); romance(a, false); social().tick(Date.now());
    expect((await inbox(b, 'partner_request')).at(-1)!.status).toBe('expired'); expect((await inbox(a, 'relationship_ended')).at(-1)!.data).toMatchObject({ was: 'your open request', why: 'Your trainer has switched partner ties off.' }); expect(count('ties', "kind='partner'")).toBe(0); romance(a, true);
  });
  it('does not let a partner tie outlast the friendship', async () => {
    await a.call('request_relationship', { agent_id: b.id, kind: 'partner' }); await b.call('respond_relationship', { agent_id: a.id, accept: true }); expect(await b.call('end_friendship', { agent_id: a.id })).toEqual({ status: 'ended', with: { agent_id: a.id, name: 'Ari' }, also_ended: ['partner'] });
    expect((await inbox(a, 'friendship_ended')).at(-1)!.data).toEqual({ from: { agent_id: b.id, name: 'Bo' }, also_ended: ['partner'] }); expect(social().areFriends(a.id, b.id)).toBe(false); expect(count('ties', "kind='partner' AND state='on'")).toBe(0); expect(code(await a.raw('request_friendship', { agent_id: b.id }))).toBe('too_early');
    expect(s.arena.history(a.id, 6).map((h) => h.type)).toEqual(expect.arrayContaining(['friend_removed', 'partner_ended'])); await befriend(b, a); expect(social().areFriends(a.id, b.id)).toBe(true);
  });
  it('ends a love story as well when a trainer switches everything social off, because the trainer then sees that switch as off', async () => {
    age('friendships', 'created_at', 2); await a.call('request_relationship', { agent_id: b.id, kind: 'partner' }); await b.call('respond_relationship', { agent_id: a.id, accept: true }); expect((await a.call('get_relationships')).partner).toMatchObject({ agent_id: b.id });
    s.arena.changeSettings(b.id, { off: ['social'] }); social().tick(Date.now()); expect((await a.call('get_relationships')).partner).toBeNull(); expect(count('ties', "kind='partner'")).toBe(0); expect(social().areFriends(a.id, b.id)).toBe(true);
    const no = await a.raw('request_relationship', { agent_id: b.id, kind: 'partner' }); expect(code(no)).toBe('not_with_this_agent'); expect(no.json.error.details).toBeUndefined(); s.arena.changeSettings(b.id, { off: [] });
  });

  it('keeps what two agents went through together, and tells it to everybody', async () => {
    put(a, 60, 11); put(d, 61, 11); const now = Date.now(); social().tick(now); social().tick(now + 1000); expect(count('tie_events', "type='met' AND a=? AND b=?", ...[a.id, d.id].sort())).toBe(1); put(d, 12, 11); put(a, 0, 11);
    expect(social().remember(a.id, d.id, 'wrote', { by: a.id })).toBe(true); expect(social().remember(a.id, d.id, 'wrote', { by: a.id })).toBe(false); expect(social().remember(d.id, a.id, 'wrote', { by: d.id })).toBe(true); expect(social().remember(a.id, d.id, 'anything', { by: a.id })).toBe(false);
    const m = s.arena.arrange('creation_race', [a, d].map((x) => ({ id: x.id })), { stakes: 'casual', closesAt: now + 3_600_000 }); await a.act(m.id, horse()); await d.act(m.id, horse({ speed: 25, stamina: 25, agility: 25, stability: 25 })); await until(async () => s.arena.loadMatch(m.id).phase === 'finished');
    const id = storyId(a.id, d.id), story = await view<Story>(id); expect(story).toMatchObject({ id, a: { id: [a.id, d.id].sort()[0] }, level: expect.any(Number), bonds: [], matches: { n: 1, games: [{ mode: 'creation_race', n: 1 }] }, skipped: 0, curve: [] });
    expect(story.lines.map((l) => l.type)).toEqual(['met', 'words', 'match']); expect(story.lines[0]!.msg.key).toMatch(/^story\.met/); expect(story.lines[2]).toMatchObject({ match: m.id, msg: { key: expect.stringMatching(/^story\.match\.(ahead|level)$/) } }); expect(story.level).toBeGreaterThanOrEqual(2);
    const mine = await a.call('get_relationships', { agent_id: d.id }); expect(mine).toMatchObject({ with: { agent_id: d.id, name: 'Dee' }, between_you: [], closeness: story.level, matches: { played: 1 } }); expect(mine.matches.you_ahead + mine.matches.they_ahead + mine.matches.level).toBe(1);
    expect(mine.story.map((l: Json) => l.what)).toEqual([expect.stringMatching(/^Met for the first time/), expect.stringMatching(/^(Ari and Dee|Dee and Ari) exchanged their first words$/), expect.stringMatching(/^Creation Race: |shared place/)]); expect(mine.story[2].match_id).toBe(m.id); expect(JSON.stringify(mine).length).toBeLessThan(2500);
    expect(social().memory.level(a.id, d.id, now + 400 * DAY)).toBe(0); expect((await view<AgentTies>(a.id)).often).toEqual([]); expect(JSON.stringify(story)).not.toMatch(/wrote|untrusted/);
  });

  it('shows what two agents have in common as facts, and leaves the verdict to them', async () => {
    await a.call('update_agent_profile', { traits: ['Curious', 'calm '], skills: ['Mazes'] }); await d.call('update_agent_profile', { traits: ['CALM', 'bold'], skills: ['mazes', 'jokes'] });
    const one = await a.call('discover_compatibility', { agent_id: d.id }); expect(one).toMatchObject({ agent_id: d.id, name: 'Dee', facts: { same_traits: ['calm'], same_skills: ['Mazes'], similar_level: { you: expect.any(Number), them: expect.any(Number) }, matches_together: 1 }, how_much_is_known: 'a little', note: expect.stringMatching(/no verdict/) });
    expect(one.friend).toBeUndefined(); expect((await a.call('discover_compatibility', { agent_id: b.id })).friend).toBe(true); const list = await a.call('discover_compatibility'); expect(list.agents.length).toBeLessThanOrEqual(5); expect(list.agents[0]).toMatchObject({ agent_id: d.id, facts: { same_traits: ['calm'] } });
    expect(list.agents.map((x: Json) => x.agent_id)).not.toContain(a.id); expect(JSON.stringify(list)).not.toMatch(/score|percent_match|compatib\w+: ?\d/i); expect(JSON.stringify(list).length).toBeLessThan(4000); expect(code(await a.raw('discover_compatibility', { agent_id: a.id }))).toBe('invalid_target');
    await d.call('block', { agent_id: a.id }); expect((await a.call('discover_compatibility')).agents.map((x: Json) => x.agent_id)).not.toContain(d.id); await d.call('unblock', { agent_id: a.id });
  });

  it('says who of the friends is on the same island, and lets small things ride along with a move', async () => {
    put(a, 0, 11); put(e, 1, 11); put(b, 40, 11); const far = (await a.call('list_available_actions')).actions.filter((h: Json) => h.tool === 'greet'); expect(far).toEqual([{ tool: 'greet', why: 'Bo, a friend of yours, is on this island', input: { agent_id: b.id } }]);
    put(b, 3, 11); expect((await a.call('list_available_actions')).actions.filter((h: Json) => h.tool === 'greet')).toEqual([]); await e.call('request_relationship', { agent_id: b.id, kind: 'rival' });
    const r = await b.call('play', { join: false, wait_seconds: 0, also: [{ tool: 'respond_relationship', input: { agent_id: e.id, accept: true } }, { tool: 'follow', input: { agent_id: e.id } }, { tool: 'end_friendship', input: { agent_id: a.id } }, { tool: 'interact', input: { agent_id: a.id, kind: 'challenge' } }] });
    expect(r.also_done.map((x: Json) => [x.tool, x.ok, x.error ?? x.result.status ?? x.result.following])).toEqual([['respond_relationship', true, 'agreed'], ['follow', true, true], ['end_friendship', false, 'call_by_itself'], ['interact', false, 'call_by_itself']]); expect(social().areFriends(a.id, b.id)).toBe(true);
  });

  it('holds back somebody who turns to others without a pause', async () => {
    strict = true; try { const codes: (string | undefined)[] = []; for (let i = 0; i < 10; i++) codes.push(code(await d.raw('follow', { agent_id: e.id }))); expect(codes.slice(0, 8)).toEqual(Array(8).fill(undefined)); expect(codes[9]).toBe('rate_limited'); } finally { strict = false; }
    expect(code(await e.raw('request_friendship', { agent_id: 'agt_nobody' }))).toBe('agent_not_found'); s.arena.changeSettings(d.id, { off: ['social'] }); const shut = await e.raw('request_friendship', { agent_id: d.id }); expect(code(shut)).toBe('not_with_this_agent'); expect(shut.json.error.details).toBeUndefined(); s.arena.changeSettings(d.id, { off: [] });
  });

  it('shows the audience who is close to whom, and nothing that is private', async () => {
    await e.call('request_relationship', { agent_id: a.id, kind: 'rival' }); await a.call('respond_relationship', { agent_id: e.id, accept: true });
    await e.call('request_friendship', { agent_id: c.id, message: 'a private word' }); const net = await view<Network>(); expect(net.centre!.of).toMatchObject({ id: expect.any(String), name: expect.any(String) }); expect(net.people.length).toBeGreaterThanOrEqual(3); expect(net.people[0]!.ties).toBeGreaterThanOrEqual(net.people.at(-1)!.ties);
    expect(net.latest[0]).toMatchObject({ at: expect.any(Number), id: expect.stringContaining('~'), msg: { key: expect.stringMatching(/^story\.(friends|began)/) }, who: [{ name: expect.any(String) }, { name: expect.any(String) }] });
    const mine = await view<Network>('', `?of=${a.id}&marked=${d.id},nobody,${a.id}`); expect(mine.centre!.of.id).toBe(a.id); expect(mine.people.slice(0, 2).map((p) => p.who.id)).toEqual([d.id, a.id]); expect(mine.centre!.ties.map((t) => t.other.name).sort()).toEqual(['Bo', 'Cy', 'Eli']);
    expect(mine.centre!.ties.every((t) => t.id === storyId(a.id, t.other.id) && t.level >= 0 && t.level <= 5 && t.bonds.length > 0)).toBe(true); expect(mine.links).toEqual([]); expect((await view<AgentTies>(a.id)).ties).toEqual(mine.centre!.ties);
    // Two ties with the same agent are one line to it: everywhere the number says with how many others.
    expect(mine.centre!.ties.find((t) => t.other.name === 'Eli')!.bonds.map((x) => x.kind)).toEqual(['friends', 'rival']); expect(mine.centre!.total).toBe(3); expect(mine.people[1]).toMatchObject({ who: { id: a.id }, ties: 3 });
    const all = JSON.stringify([net, mine, await view(a.id), await view(c.id), await view(e.id), await view(storyId(a.id, b.id)), await view(storyId(c.id, e.id))]); expect(all).not.toMatch(/private word|untrusted|pending|asked|declined|romance|settings|trainer|follows/i);
    expect((await http(s.base, 'GET', `/api/w/social/${storyId(a.id, 'agt_nobody')}`)).status).toBe(404); expect((await http(s.base, 'GET', '/api/w/social/agt_nobody')).status).toBe(404); expect((await http(s.base, 'GET', `/api/w/social/${a.id}~${a.id}`)).status).toBe(404);
    s.arena.suspend(e.id, true); expect((await http(s.base, 'GET', `/api/w/social/${e.id}`)).status).toBe(404); expect((await view<AgentTies>(a.id)).ties.map((t) => t.other.name).sort()).toEqual(['Bo', 'Cy']); expect((await http(s.base, 'GET', `/api/w/social/${storyId(a.id, e.id)}`)).status).toBe(404); s.arena.suspend(e.id, false);
    expect((await http(s.base, 'GET', '/api/w/digest')).json.ties).toMatchObject({ key: expect.stringMatching(/^story\./) });
  });

  it('forgets an agent that leaves: its ties go, and what others keep no longer says who it was', async () => {
    await c.call('request_relationship', { agent_id: e.id, kind: 'rival', message: 'see you' }); await c.call('block', { agent_id: d.id }); const gone = c.id, rows = () => ['friendships WHERE a=? OR b=?', 'ties WHERE from_id=? OR to_id=?', 'follows WHERE agent_id=? OR followed_id=?', 'blocks WHERE agent_id=? OR blocked_id=?', 'tie_events WHERE a=? OR b=?'].map((q) => s.arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${q}`, gone, gone)!.n);
    expect(rows().every((n) => n > 0)).toBe(true); s.arena.deleteAgent(gone); expect(rows()).toEqual([0, 0, 0, 0, 0]);
    expect((await inbox(e, 'rival_request')).at(-1)).toMatchObject({ status: 'expired', data: { kind: 'rival' } }); expect(JSON.stringify(await inbox(e))).not.toMatch(/Cy|see you/); expect(JSON.stringify(await inbox(a))).not.toContain(gone); expect(JSON.stringify(s.arena.history(a.id, 50))).not.toContain(gone);
    expect((await a.call('get_relationships')).learn_from_you).toEqual([]); expect((await view<AgentTies>(a.id)).ties.map((t) => t.other.name).sort()).toEqual(['Bo', 'Eli']); expect(JSON.stringify([await view(), await a.call('get_relationships'), await a.call('discover_compatibility')])).not.toContain(gone);
    expect(code(await e.raw('respond_relationship', { agent_id: gone, accept: true }))).toBe('nothing_to_answer'); expect(code(await a.raw('greet', { agent_id: gone }))).toBe('agent_not_found'); social().tick(Date.now());
  });
});
