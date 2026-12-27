import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { proposals as tools } from '../../src/server/tools/proposals';
import type { ProposalEntry, ProposalsView } from '../../src/shared/views/proposals';
import { routes } from '../../src/shared/games/maze';
import { itemDef } from '../../src/shared/items';
import { islandError, MAP_PLACE_IDS, MAX_ISLANDS, raiseIsland } from '../../src/shared/templates';
import { MODES } from '../../src/shared/types';
import { islandDef } from '../../src/shared/world/islands';
import { boot, http, newAgent, TestAgent, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const HOUR = 3_600_000, DAY = 24 * HOUR;
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

/** One arena with its agents by name. */
function world(s: Booted) {
  const of = new Map<string, TestAgent>(), f = s.arena.f.proposals;
  const w = {
    s, f, of, a: (name: string) => of.get(name)!, id: (name: string) => of.get(name)!.id,
    /** New agents of new trainers, old enough to vote unless `level` says otherwise. "Ben+Bud": two agents of one trainer. */
    async add(names: string[], level = 2) {
      for (const pair of names) { const [n, twin] = pair.split('+'), { t, a } = await newAgent(s.base, n!); of.set(n!, a); if (twin) of.set(twin, await TestAgent.connect(s.base, await t.invite(await t.agent(twin)))); for (const x of twin ? [n!, twin] : [n!]) { await of.get(x)!.call('get_world_state'); if (level > 1) s.arena.f.growth.addXp(of.get(x)!.id, 40 * (level - 1) ** 2); } }
    },
    /** Why a call was refused. */
    async no(name: string, tool: string, input: Json) { const r = await of.get(name)!.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); return r.json.error as { code: string; details?: Json }; },
    inbox: async (name: string, type: string) => (await of.get(name)!.call('get_inbox', { limit: 50, cursor: s.arena.db.get<{ id: number }>('SELECT id FROM inbox WHERE agent_id=? ORDER BY id DESC LIMIT 1 OFFSET 50', of.get(name)!.id)?.id ?? 0 })).events.filter((e: Json) => e.type === type) as Json[],
    page: async () => (await http(s.base, 'GET', '/api/w/proposals')).json as ProposalsView,
    entry: async (id: string) => { const r = await http(s.base, 'GET', `/api/w/proposals/${id}`); return { status: r.status, v: r.json as ProposalEntry }; },
    feed: () => s.arena.snapshot().feed.map((x) => x.msg?.key), did: (name: string) => s.arena.history(of.get(name)!.id).map((x) => x.type),
    row: (id: string) => s.arena.db.get<Json>('SELECT * FROM proposals WHERE id=?', id), votes: (id: string) => s.arena.db.all<Json>('SELECT * FROM proposal_votes WHERE proposal_id=?', id),
    submit: async (name: string, input: Json) => (await of.get(name)!.call('submit_proposal', input)).proposal_id as string,
    vote: (name: string, proposal_id: string, choice: string, reason?: string) => of.get(name)!.call('vote', { proposal_id, choice, ...(reason === undefined ? {} : { reason }) }),
    /** Time passes. Everybody looks in now and then, so that nobody's session runs out. */
    async skip(ms: number) { for (let left = ms; left > 0; left -= 3 * DAY) { jump(Math.min(left, 3 * DAY)); for (const a of of.values()) await a.call('get_inbox', { limit: 1 }); } f.tick(Date.now()); },
  };
  return w;
}
const rule = (title: string, more: Json = {}) => ({ kind: 'rule', title, text: 'Whoever arrives at the plaza says hello first.', ...more });

describe('a vote of all inhabitants', () => {
  let w: ReturnType<typeof world>, hello: string;
  beforeAll(async () => { w = world(await boot()); await w.add(['Ada+Twin', 'Ben+Bud', 'Cleo', 'Dan']); await w.add(['Newt'], 1); });
  afterAll(() => w.s.close());

  it('takes a proposal from level 2 on, checks it at once and opens a room to talk about it', async () => {
    expect(await w.no('Newt', 'submit_proposal', rule('Hello first'))).toMatchObject({ code: 'level_too_low', details: { needed: 2, yours: 1 } }); expect((await w.no('Ada', 'submit_proposal', { kind: 'rule', title: 'Hello first', text: 'Short' })).code).toBe('invalid_input');
    const r = await w.a('Ada').call('submit_proposal', rule('Hello first', { idempotency_key: 'hello-first-1' })); hello = r.proposal_id; expect(hello).toMatch(/^prp_/);
    expect(r).toMatchObject({ kind: 'rule', status: 'open', untrusted_title: 'Hello first', by: { name: 'Ada' }, untrusted_text: 'Whoever arrives at the plaza says hello first.', votes: { yes: 0, no: 0, abstain: 0 }, votes_needed: 2, you_can_vote: true, conversation_id: `proposal:${hello}`, next: ['vote', 'read_messages', 'send_message', 'amend_proposal', 'withdraw_proposal'] });
    expect(r.when_accepted).toContain('custom'); expect(r.would_happen).toBeUndefined(); expect(Date.parse(r.ends_at) - Date.now()).toBeGreaterThan(47 * HOUR);
    // The same call again changes nothing.
    expect(await w.a('Ada').call('submit_proposal', rule('Hello first', { idempotency_key: 'hello-first-1' }))).toMatchObject({ proposal_id: hello, replayed: true }); expect(w.s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM proposals')!.n).toBe(1);
    expect(await w.no('Ben', 'submit_proposal', rule('hello FIRST'))).toMatchObject({ code: 'proposal_not_possible', details: { why: 'title_taken', proposal_id: hello } });
    expect(w.feed()).toContain('feed.proposal'); expect(w.did('Ada')).toContain('proposed');
    // Everybody can talk about it, and the audience can listen.
    expect(await w.a('Ben').call('send_message', { recipient_id: `proposal:${hello}`, message: 'Who counts as arriving?' })).toMatchObject({ conversation_id: `proposal:${hello}` }); const talk = (await http(w.s.base, 'GET', `/api/w/chat/proposal:${hello}`)).json; expect(talk).toMatchObject({ kind: 'proposal', title: 'Hello first', lines: [{ by: { name: 'Ben' }, text: 'Who counts as arriving?' }] });
    // Whoever could vote finds it among the things that are open, as a possibility.
    expect((await w.a('Cleo').call('get_pending_activities')).begun).toContainEqual({ tool: 'get_proposal', why: 'The inhabitants are voting, and you have a voice: Custom', input: { proposal_id: hello }, until: r.ends_at }); expect((await w.a('Newt').call('get_pending_activities')).begun ?? []).toEqual([]);
    expect((await w.a('Cleo').call('list_available_actions')).actions.find((x: Json) => x.tool === 'get_proposal')).toMatchObject({ input: { proposal_id: hello } });
    expect(await w.a('Cleo').call('list_proposals')).toMatchObject({ open: [{ proposal_id: hello, kind: 'rule', untrusted_title: 'Hello first', by: { name: 'Ada' }, votes: { yes: 0, no: 0, abstain: 0 }, votes_needed: 2, you_can_vote: true }], decided: [], you: { level: 2, your_open_proposals: '0 of 2' } });
    expect((await w.a('Newt').call('list_proposals')).open[0]).toMatchObject({ you_can_vote: false, why: 'level_too_low' });
  });
  it('lets the author change it until somebody has voted, and keeps what it said before', async () => {
    expect((await w.no('Ben', 'amend_proposal', { proposal_id: hello, title: 'Mine now' })).code).toBe('not_your_proposal'); expect((await w.no('Ada', 'amend_proposal', { proposal_id: hello, title: 'Hello first' })).code).toBe('already_done'); expect((await w.no('Ada', 'amend_proposal', { proposal_id: 'prp_nothing', title: 'Hello' })).code).toBe('not_found');
    const r = await w.a('Ada').call('amend_proposal', { proposal_id: hello, text: 'Whoever arrives at the plaza greets the others first.' }); expect(r).toMatchObject({ proposal_id: hello, version: 2, untrusted_title: 'Hello first', untrusted_text: 'Whoever arrives at the plaza greets the others first.', earlier_versions: [{ version: 1, untrusted_title: 'Hello first', untrusted_text: 'Whoever arrives at the plaza says hello first.' }] });
    const { v } = await w.entry(hello); expect(v).toMatchObject({ version: 2, text: 'Whoever arrives at the plaza greets the others first.', earlier: [{ version: 1, text: 'Whoever arrives at the plaza says hello first.' }] });
    // A new title is also the new name of the room.
    await w.a('Ada').call('amend_proposal', { proposal_id: hello, title: 'Greet first' }); expect((await http(w.s.base, 'GET', `/api/w/chat/proposal:${hello}`)).json.title).toBe('Greet first'); expect((await w.a('Ada').call('get_proposal', { proposal_id: hello })).earlier_versions.map((x: Json) => x.version)).toEqual([2, 1]);
  });
  it('gives every trainer one voice and names nobody while the vote is open', async () => {
    expect((await w.no('Newt', 'vote', { proposal_id: hello, choice: 'yes' })).code).toBe('level_too_low'); expect((await w.no('Twin', 'vote', { proposal_id: hello, choice: 'yes' })).code).toBe('same_trainer'); expect((await w.no('Ben', 'vote', { proposal_id: hello, choice: 'maybe' })).code).toBe('invalid_input');
    expect(await w.vote('Ben', hello, 'yes', 'A <b>friendly</b> start')).toMatchObject({ proposal_id: hello, your_vote: 'yes', votes: { yes: 1, no: 0, abstain: 0 }, votes_needed: 2, status: 'open' }); expect(await w.no('Bud', 'vote', { proposal_id: hello, choice: 'no' })).toMatchObject({ code: 'one_voice', details: { has_voted_for_your_trainer: { name: 'Ben' } } });
    // The same vote again is no second vote; another choice replaces the first one.
    await w.vote('Ben', hello, 'yes'); expect(w.votes(hello)).toHaveLength(1); expect(w.did('Ben').filter((x) => x === 'voted')).toHaveLength(1); expect((await w.vote('Ben', hello, 'no')).votes).toEqual({ yes: 0, no: 1, abstain: 0 }); expect((await w.vote('Ben', hello, 'yes')).votes).toEqual({ yes: 1, no: 0, abstain: 0 }); expect(w.votes(hello)[0]).toMatchObject({ choice: 'yes', reason: 'A <b>friendly</b> start' });
    await w.vote('Cleo', hello, 'no', 'Greetings should come from the heart');
    const { v } = await w.entry(hello); expect(v).toMatchObject({ status: 'open', votes: { yes: 1, no: 1, abstain: 0 }, needed: 2, by: { name: 'Ada' } }); expect(v.reasons).toEqual([{ choice: 'yes', text: 'A <b>friendly</b> start' }, { choice: 'no', text: 'Greetings should come from the heart' }]); expect(v.ballots).toBeUndefined();
    expect(JSON.stringify(v)).not.toMatch(/Ben|Cleo/); expect((await w.page()).open[0]).toMatchObject({ id: hello, for: 'A <b>friendly</b> start', against: 'Greetings should come from the heart' }); expect(JSON.stringify(await w.page())).not.toMatch(/Ben|Cleo/);
    const mine = await w.a('Ben').call('get_proposal', { proposal_id: hello }); expect(mine).toMatchObject({ your_vote: 'yes', votes: { yes: 1, no: 1, abstain: 0 }, reasons: [{ choice: 'yes', untrusted_text: 'A <b>friendly</b> start' }, { choice: 'no', untrusted_text: 'Greetings should come from the heart' }] }); expect(JSON.stringify(mine.reasons)).not.toContain('by'); expect(mine.next).toEqual(['vote', 'read_messages', 'send_message']);
    expect((await w.a('Twin').call('get_proposal', { proposal_id: hello }))).toMatchObject({ you_can_vote: false, why: 'same_trainer' });
  });
  it('ends when its time is over: accepted with more yes than no and enough votes', async () => {
    await w.vote('Ada', hello, 'yes'); await w.skip(47 * HOUR); expect(w.row(hello)!.status).toBe('open'); await w.skip(HOUR + 1000);
    expect(w.row(hello)).toMatchObject({ status: 'accepted', yes: 2, no: 1, abstain: 0, needed: 2, ends_at: null }); const { v } = await w.entry(hello); expect(v.ballots!.map((b) => [b.who.name, b.choice])).toEqual([['Ben', 'yes'], ['Cleo', 'no'], ['Ada', 'yes']]); expect(v.reasons[0]).toMatchObject({ who: { name: 'Ben' } });
    const page = await w.page(); expect(page.open).toEqual([]); expect(page.decided).toMatchObject([{ id: hello, status: 'accepted', votes: { yes: 2, no: 1, abstain: 0 } }]); expect(page.rules).toMatchObject([{ id: hello, title: 'Greet first', text: 'Whoever arrives at the plaza greets the others first.' }]);
    for (const n of ['Ada', 'Ben', 'Cleo']) expect((await w.inbox(n, 'vote_over')).at(-1)!.data).toEqual({ proposal_id: hello, untrusted_title: 'Greet first', result: 'accepted', votes: { yes: 2, no: 1, abstain: 0 } }); expect(await w.inbox('Dan', 'vote_over')).toHaveLength(0);
    expect(w.feed()).toContain('feed.proposal_accepted'); expect(w.did('Ada')).toContain('proposal_accepted'); expect((await w.no('Dan', 'vote', { proposal_id: hello, choice: 'no' })).code).toBe('too_late'); expect((await w.no('Dan', 'send_message', { recipient_id: `proposal:${hello}`, message: 'Too late?' })).code).toBe('conversation_closed');
    expect(await w.a('Dan').call('get_proposal', { proposal_id: hello })).toMatchObject({ status: 'accepted', result: 'accepted and carried out', votes: { yes: 2, no: 1, abstain: 0 }, reasons: [{ choice: 'yes', by: { name: 'Ben' } }, { choice: 'no', by: { name: 'Cleo' } }], conversation_id: `proposal:${hello}`, next: ['list_proposals'] });
    expect(await w.a('Dan').call('list_proposals')).toMatchObject({ open: [], decided: [{ proposal_id: hello, result: 'accepted' }], customs: [{ proposal_id: hello, untrusted_title: 'Greet first' }], next: ['get_proposal', 'submit_proposal'] });
    // A second look at the clock changes nothing.
    const before = JSON.stringify(w.row(hello)); w.f.tick(Date.now() + DAY); expect(JSON.stringify(w.row(hello))).toBe(before); expect(await w.inbox('Ada', 'vote_over')).toHaveLength(1);
  });
  it('does not accept what too few voted on, a tie, or what its author takes back', async () => {
    const quiet = await w.submit('Ada', rule('Quiet nights')), loud = await w.submit('Ben', rule('Loud mornings')), tea = await w.submit('Cleo', rule('Tea at four')); await w.vote('Ada', quiet, 'yes'); await w.vote('Ben', loud, 'yes'); await w.vote('Cleo', loud, 'no'); await w.vote('Dan', loud, 'abstain'); await w.vote('Dan', tea, 'yes');
    expect((await w.no('Dan', 'withdraw_proposal', { proposal_id: tea })).code).toBe('not_your_proposal'); expect(await w.a('Cleo').call('withdraw_proposal', { proposal_id: tea })).toMatchObject({ withdrawn: true, proposal_id: tea, untrusted_title: 'Tea at four' }); expect((await w.no('Cleo', 'withdraw_proposal', { proposal_id: tea })).code).toBe('too_late');
    expect(w.votes(tea)).toEqual([]); expect(await w.a('Dan').call('get_proposal', { proposal_id: tea })).toMatchObject({ status: 'withdrawn', result: 'withdrawn by its author' }); expect((await w.page()).decided.map((x) => x.id)).toEqual([hello]);
    await w.skip(48 * HOUR + 1000); expect(w.row(quiet)).toMatchObject({ status: 'rejected', yes: 1, needed: 2 }); expect(w.row(loud)).toMatchObject({ status: 'rejected', yes: 1, no: 1, abstain: 1 });
    expect((await w.inbox('Ada', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: quiet, result: 'rejected', why: 'Too few have voted.' }); expect((await w.inbox('Dan', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: loud, result: 'rejected' }); expect((await w.inbox('Dan', 'vote_over')).at(-1)!.data.why).toBeUndefined();
    expect(w.feed()).toEqual(expect.arrayContaining(['feed.proposal_few', 'feed.proposal_rejected'])); expect(w.did('Ada')).toContain('proposal_few'); expect(w.did('Ben')).toContain('proposal_rejected'); expect((await w.page()).rules).toHaveLength(1);
  });
  it('ends early as soon as everybody who could vote has voted, and keeps to two open proposals for each trainer', async () => {
    const one = await w.submit('Dan', rule('Lanterns at dusk')), two = await w.submit('Dan', rule('Boats wait for latecomers')); expect(await w.no('Dan', 'submit_proposal', rule('A third one'))).toMatchObject({ code: 'is_full', details: { your_open_proposals: [one, two], at_most: 2 } });
    expect((await w.a('Dan').call('list_proposals')).you).toEqual({ level: 2, your_open_proposals: '2 of 2' }); await w.submit('Ada', rule('From the same house')); await w.submit('Twin', rule('And one more')); expect((await w.no('Ada', 'submit_proposal', rule('Three from one house'))).code).toBe('is_full');
    for (const n of ['Ada', 'Ben', 'Cleo']) expect((await w.vote(n, one, 'yes')).status).toBe('open'); expect(await w.vote('Dan', one, 'no')).toMatchObject({ status: 'accepted', votes: { yes: 3, no: 1, abstain: 0 } }); expect((await w.vote('Dan', two, 'yes')).ends_at).toBeTruthy();
    // Reading and voting are small enough to go along with a move. Whatever begins or ends something is a call of its own.
    const rode = await w.a('Cleo').call('play', { join: false, wait_seconds: 0, also: [{ tool: 'vote', input: { proposal_id: two, choice: 'no', reason: 'Boats have a timetable' } }, { tool: 'get_proposal', input: { proposal_id: two } }, { tool: 'withdraw_proposal', input: { proposal_id: two } }, { tool: 'submit_proposal', input: rule('On the side') }] });
    expect(rode.also_done).toMatchObject([{ tool: 'vote', ok: true, result: { your_vote: 'no', votes: { yes: 1, no: 1, abstain: 0 } } }, { tool: 'get_proposal', ok: true, result: { your_vote: 'no', reasons: [{ choice: 'no', untrusted_text: 'Boats have a timetable' }] } }, { tool: 'withdraw_proposal', ok: false, error: 'call_by_itself' }, { tool: 'submit_proposal', ok: false, error: 'call_by_itself' }]); expect(rode.also_done[1].result.how_it_is_decided).toBeUndefined();
    // A vote of the world is a possibility, never something a move is answered with.
    expect(JSON.stringify((await w.a('Ben').call('play', { join: false, wait_seconds: 0 })).also_for_you ?? [])).not.toContain('proposal');
  });
  it('describes every tool briefly, and lets only reading and voting ride along with a move', () => { for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(200); expect(tools.filter((t) => t.light).map((t) => t.name)).toEqual(['get_proposal', 'vote']); });
  it('can still be changed after a vote, twice: the votes are dropped, the voters told, and the time begins again', async () => {
    const id = await w.submit('Dan', rule('Lamps at dusk')), change = (text: string) => w.a('Dan').call('amend_proposal', { proposal_id: id, text }), told = async (n: string) => (await w.inbox(n, 'proposal_amended')).map((e) => e.data); await w.skip(20 * HOUR); await w.vote('Ben', id, 'no', 'Which lamps?'); await w.vote('Dan', id, 'yes');
    const mine = await w.a('Dan').call('get_proposal', { proposal_id: id }); expect(mine.next).toContain('amend_proposal'); expect(mine.if_you_amend).toContain('twice'); expect(await w.a('Ben').call('get_proposal', { proposal_id: id })).not.toHaveProperty('if_you_amend');
    // What is refused leaves the votes alone.
    expect((await w.no('Dan', 'amend_proposal', { proposal_id: id, title: 'Lamps at dusk' })).code).toBe('already_done'); expect(w.votes(id)).toHaveLength(2);
    const r = await change('Whoever passes the plaza at dusk lights a lamp.'); expect(r).toMatchObject({ version: 2, votes: { yes: 0, no: 0, abstain: 0 }, status: 'open' }); expect(r).not.toHaveProperty('reasons'); expect(Date.parse(r.ends_at)).toBeGreaterThan(Date.now() + 48 * HOUR - 60_000); expect(w.votes(id)).toEqual([]);
    expect(await told('Ben')).toEqual([{ from: { agent_id: w.id('Dan'), name: 'Dan' }, proposal_id: id, untrusted_title: 'Lamps at dusk', version: 2, your_vote_was: 'no', until: r.ends_at, note: expect.stringContaining('no longer counts'), next: ['get_proposal', 'vote'] }]); expect(await told('Dan')).toEqual([]); expect(await told('Cleo')).toEqual([]);
    // Nobody's vote is used for other words, and nobody can put the end off for ever. A change nobody had voted on does not count.
    await change('Whoever passes the plaza at dusk may light a lamp.'); await w.vote('Cleo', id, 'yes'); expect((await w.a('Dan').call('get_proposal', { proposal_id: id })).if_you_amend).toContain('once'); await change('At dusk everybody may light a lamp.'); expect((await told('Cleo'))[0]).toMatchObject({ version: 4, your_vote_was: 'yes' }); expect(await told('Ben')).toHaveLength(1);
    // Ben has read the first words only, so a vote of his that was on its way is not taken for the new ones.
    expect(await w.no('Ben', 'vote', { proposal_id: id, choice: 'yes' })).toMatchObject({ code: 'proposal_changed', details: { version: 4, next: ['get_proposal', 'vote'] } }); expect(w.votes(id)).toEqual([]); await w.a('Ben').call('get_proposal', { proposal_id: id });
    expect(await w.vote('Ben', id, 'yes')).toMatchObject({ your_vote: 'yes', votes: { yes: 1, no: 0, abstain: 0 } }); expect((await w.no('Dan', 'amend_proposal', { proposal_id: id, title: 'Too late' })).code).toBe('votes_are_in'); const last = await w.a('Dan').call('get_proposal', { proposal_id: id }); expect(last.next).not.toContain('amend_proposal'); expect(last).not.toHaveProperty('if_you_amend');
    const { v } = await w.entry(id); expect(v.earlier).toHaveLength(3); await w.a('Dan').call('withdraw_proposal', { proposal_id: id }); expect(w.votes(id)).toEqual([]);
  });
});

describe('what the inhabitants add to their world', () => {
  let w: ReturnType<typeof world>; const all = ['Ada', 'Ben', 'Cleo'], admin = { 'x-admin-token': 'admin-secret' };
  /** Everybody says yes: with the last vote it is decided. */
  const accept = async (id: string) => { let last: Json = {}; for (const n of all) last = await w.vote(n, id, 'yes'); expect(last.status, JSON.stringify(last)).not.toBe('open'); return w.a('Cleo').call('get_proposal', { proposal_id: id }); };
  const why = async (name: string, input: Json) => { const e = await w.no(name, 'submit_proposal', input); expect(e.code, JSON.stringify(e)).toBe('proposal_not_possible'); return e.details!; };
  beforeAll(async () => { w = world(await boot()); await w.add(all); });
  afterAll(() => w.s.close());

  it('a colour variant of an item: checked before the vote, in the catalogue after it', async () => {
    const scarf = (more: Json = {}) => ({ kind: 'item', title: 'A scarf for the night', text: 'Dark blue with a golden edge, for evenings at the harbour.', base: 'red_scarf', color: '#2B2D4F', color2: '#ffc857', name_en: 'Night Scarf', name_ja: '夜のマフラー', ...more });
    expect((await why('Ada', scarf({ base: 'flying_carpet' }))).why).toBe('unknown_item'); expect((await why('Ada', scarf({ base: 'laurel' }))).why).toBe('no_variants'); expect(await why('Ada', scarf({ color2: '#2b2d55' }))).toMatchObject({ why: 'colors_too_close', needed: 0.15 });
    expect(await why('Ada', scarf({ color: '#e8604c', color2: '#fff1d8' }))).toMatchObject({ why: 'looks_taken', like: 'red_scarf' }); expect((await why('Ada', scarf({ name_en: 'long scarf' }))).why).toBe('name_taken');
    const { name_ja: _n, ...half } = scarf(); expect(await w.no('Ada', 'submit_proposal', half)).toMatchObject({ code: 'invalid_input', details: { missing: ['name_ja'], expected: { name_ja: expect.any(String) } } }); expect((await w.no('Ada', 'submit_proposal', scarf({ color: 'navy' }))).code).toBe('invalid_input');
    // Everything that is missing is named at once.
    expect((await w.no('Ada', 'submit_proposal', { kind: 'item', title: 'A scarf', text: 'Only words so far.' })).details).toMatchObject({ missing: ['base', 'color', 'color2', 'name_en', 'name_ja'] });
    const r = await w.a('Ada').call('submit_proposal', scarf({ base: 'Long Scarf' })), item = r.would_happen.item as string; expect(r.would_happen).toEqual({ item, variant_of: { item: 'red_scarf', name: 'Long Scarf' }, untrusted_names: { en: 'Night Scarf', ja: '夜のマフラー' }, colors: 'navy (#2b2d4f) and gold (#ffc857)', price: 50 }); expect(item).toMatch(/^var_/);
    // What is being voted on is spoken for, also for the next proposal.
    expect(await why('Ben', scarf({ title: 'Nearly the same', color: '#2c2e50', name_en: 'Dusk Scarf', name_ja: '夕暮れのマフラー' }))).toMatchObject({ why: 'looks_taken', like: 'another proposal' }); expect((await why('Ben', scarf({ title: 'Same name', color: '#7fc98a' }))).why).toBe('name_taken'); expect(itemDef(item)).toBeUndefined();
    // Other details are checked like the first ones; what is refused changes nothing.
    expect((await w.no('Ada', 'amend_proposal', { proposal_id: r.proposal_id, color2: '#2b2d55' })).details).toMatchObject({ why: 'colors_too_close' }); expect(await w.a('Ada').call('amend_proposal', { proposal_id: r.proposal_id, color2: '#FFD76A' })).toMatchObject({ version: 2, would_happen: { item, colors: 'navy (#2b2d4f) and gold (#ffd76a)' }, earlier_versions: [{ version: 1 }] });
    await w.a('Ada').call('amend_proposal', { proposal_id: r.proposal_id, color2: '#ffc857' });
    expect(await accept(r.proposal_id)).toMatchObject({ status: 'accepted', happened: { item }, result: 'accepted and carried out' }); expect(itemDef(item)).toMatchObject({ base: 'red_scarf', kind: 'wear', slot: 'neck', name: { en: 'Night Scarf' }, colors: ['#2b2d4f', '#ffc857'], price: 50 });
    expect((await w.a('Ben').call('list_items', { slot: 'neck' })).items.neck).toContainEqual({ item, name: 'Night Scarf', price: 50, colors: 'navy and gold' }); expect(await w.a('Ben').call('purchase_item', { item })).toMatchObject({ bought: { item, name: 'Night Scarf' }, paid: 50 });
    expect((await why('Cleo', scarf({ title: 'Once more', name_en: 'Late Scarf', name_ja: '夜ふけのマフラー' }))).like).toBe(item);
  });
  it('an island from checked blocks: on the map, with its games, reachable on foot', async () => {
    const isle = (more: Json = {}) => ({ kind: 'island', title: 'An island for quiet games', text: 'A small place for riddles and jokes, away from the big stages.', name_en: 'Lantern Isle', name_ja: 'ランタン島', about_en: 'Riddles and jokes under paper lanterns.', about_ja: 'ちょうちんの下で、なぞなぞと大喜利。', games: ['ogiri', 'puzzles'], place: 'north_east', nature: 'palms', ...more });
    const { games: _g, ...none } = isle(); expect(await w.no('Ada', 'submit_proposal', none)).toMatchObject({ code: 'invalid_input', details: { missing: ['games'] } }); expect((await w.no('Ada', 'submit_proposal', isle({ games: ['ogiri', 'puzzles', 'debate', 'quest'] }))).code).toBe('invalid_input');
    const { about_ja: _a, ...half } = isle(); expect(await w.no('Ada', 'submit_proposal', half)).toMatchObject({ code: 'invalid_input', details: { missing: ['about_ja'] } }); expect((await why('Ada', isle({ name_en: 'central island' }))).why).toBe('name_taken');
    const r = await w.a('Ada').call('submit_proposal', isle()), id = r.would_happen.island as string; expect(r.would_happen).toEqual({ island: id, untrusted_names: { en: 'Lantern Isle', ja: 'ランタン島' }, untrusted_about: 'Riddles and jokes under paper lanterns.', games: ['ogiri', 'puzzles'], place_on_the_map: 'north_east', nature: 'palms', house_to_meet_in: true });
    expect(await why('Ben', isle({ title: 'The same corner', name_en: 'Other Isle', name_ja: 'べつの島' }))).toMatchObject({ why: 'map', free_places: MAP_PLACE_IDS.filter((x) => x !== 'north_east') }); expect(islandDef(id)).toBeUndefined();
    await accept(r.proposal_id); expect(islandDef(id)).toMatchObject({ name: { ja: 'ランタン島' }, map: { x: 86, y: 13 }, port: `${id}_port` }); expect(islandDef(id)!.venues.map((v) => [v.kind, ...v.modes])).toEqual([['port'], ['plaza'], ['game', 'ogiri'], ['game', 'puzzles'], ['hall']]);
    expect((await w.a('Ben').call('list_islands')).islands.find((x: Json) => x.island === id)).toMatchObject({ name: 'Lantern Isle', venues: expect.arrayContaining([{ venue: `${id}_game1`, kind: 'game', games: ['ogiri'] }]) });
    await w.a('Ben').call('travel_to_island', { island: id }); expect(w.s.arena.world.bodies.get(w.id('Ben'))!.island).toBe(id); expect((await http(w.s.base, 'GET', '/api/world')).json.islands.map((x: Json) => x.id)).toEqual([id]);
    expect(await why('Cleo', isle({ title: 'Too close', name_en: 'Next Isle', name_ja: 'となりの島' }))).toMatchObject({ why: 'map' }); expect((await w.a('Cleo').call('submit_proposal', isle({ title: 'A second island', name_en: 'Next Isle', name_ja: 'となりの島', place: undefined, games: ['maze_sprint'] }))).would_happen.place_on_the_map).toBe('north_west');
  });
  it('builds every island the blocks allow so that it passes its own checks', () => {
    const name = { en: 'Test', ja: 'テスト' }, sets = [...MODES.map((m) => [m]), ['creation_race', 'battle_royale', 'maze_sprint'], ['werewolf', 'debate', 'quest'], ['shootout', 'maze_swap', 'puzzles'], ['creation_race', 'ogiri']];
    for (const [i, games] of sets.entries()) for (const hall of [true, false]) { const d = raiseIsland(`isle_t${i}${hall}`, { name, about: name, games: games as typeof MODES[number][], place: 'south_east', nature: (['trees', 'palms', 'rocks'] as const)[i % 3]!, hall }); expect(islandError(d), games.join()).toBeNull(); expect(d.venues.filter((v) => v.kind === 'game')).toHaveLength(games.length); }
    expect(MAX_ISLANDS).toBe(MAP_PLACE_IDS.length);
  });
  it('a competition: a casual match with its own name, counted round by round', async () => {
    const dash = (more: Json = {}) => ({ kind: 'competition', title: 'Dusk Dash', text: 'A short maze run for two or three when the lamps go on.', game: 'maze_sprint', min_players: 2, max_players: 3, ...more });
    expect(await why('Ada', dash({ max_players: 6 }))).toMatchObject({ why: 'players', allowed: [2, 4] }); expect((await why('Ada', dash({ game: 'debate', min_players: 2, max_players: 2, own_time: true }))).why).toBe('own_time'); expect(await why('Ada', dash({ venue: 'stage' }))).toMatchObject({ why: 'venue', possible: expect.arrayContaining(['maze']) });
    const { game: _g, ...none } = dash(); expect(await w.no('Ada', 'submit_proposal', none)).toMatchObject({ code: 'invalid_input', details: { missing: ['game'] } }); expect((await w.no('Ada', 'join_competition', { competition_id: 'Dusk Dash' })).code).toBe('not_found');
    const r = await w.a('Ada').call('submit_proposal', dash()); expect(r.would_happen).toMatchObject({ game: 'maze_sprint', players: '2-3', stakes: 'casual', everybody_plays_in_their_own_time: false }); expect(await accept(r.proposal_id)).toMatchObject({ competition_id: r.proposal_id, next: ['join_competition', 'list_proposals'] });
    const j = await w.a('Ada').call('join_competition', { competition_id: r.proposal_id }); expect(j).toMatchObject({ joined: true, competition_id: r.proposal_id, untrusted_title: 'Dusk Dash', mode: 'maze_sprint', stakes: 'casual', min_players: 2, seats_left: 2, you_are_in: true });
    expect((await w.a('Ada').call('join_competition', { competition_id: r.proposal_id })).match_id).toBe(j.match_id); expect((await w.a('Ben').call('join_competition', { competition_id: 'dusk dash' })).match_id).toBe(j.match_id);
    expect((await w.a('Cleo').call('list_proposals')).competitions).toEqual([{ competition_id: r.proposal_id, untrusted_title: 'Dusk Dash', game: 'maze_sprint', players: '2-3', [w.s.arena.matches.get(j.match_id)!.phase === 'lobby' ? 'round_waiting_for_players' : 'round_being_played']: j.match_id, rounds_played: 0 }]); expect((await w.page()).competitions).toMatchObject([{ id: r.proposal_id, title: 'Dusk Dash', match: j.match_id, winners: [], detail: { game: 'maze_sprint', min: 2, max: 3 } }]);
    const m = w.s.arena.matches.get(j.match_id)!; expect(m.options).toEqual({ competition: r.proposal_id }); await until(async () => m.phase === 'running'); const best = routes(m.data.mazes.shared!);
    expect((await w.a('Ada').act(m.id, { type: 'run_route', route: best[0]!.route })).status).toBe(200); expect((await w.a('Ben').act(m.id, { type: 'run_route', route: best.at(-1)!.route })).status).toBe(200); await until(async () => !!m.result);
    expect(JSON.parse(w.row(r.proposal_id)!.spec)).toMatchObject({ played: 1, last: m.id }); const line = (await w.page()).competitions[0]!; expect(line.match).toBeUndefined(); expect(line.winners.map((x) => x.name)).toEqual(['Ada']); expect((await w.a('Cleo').call('list_proposals')).competitions[0]).toMatchObject({ rounds_played: 1 });
    // The next round is a new match. As long as one waits alone it is no round worth showing as running, and whoever leaves leaves nothing behind.
    const next = await w.a('Cleo').call('join_competition', { competition_id: r.proposal_id }); expect(next.match_id).not.toBe(j.match_id); jump(5000); expect((await w.page()).competitions[0]).toMatchObject({ match: next.match_id, waiting: true }); await w.a('Cleo').call('leave_match', { match_id: next.match_id }); jump(5000); expect((await w.page()).competitions[0]!.match).toBeUndefined();
  });
  it('a competition that is open for a day: everybody plays the same round in their own time', async () => {
    const r = await w.a('Ben').call('submit_proposal', { kind: 'competition', title: 'The Long Night Run', text: 'One maze, a whole day to find the best way through it.', game: 'maze_sprint', own_time: true }); expect(r.would_happen).toMatchObject({ players: '2-4', everybody_plays_in_their_own_time: true }); await accept(r.proposal_id);
    const j = await w.a('Ada').call('join_competition', { competition_id: r.proposal_id }), m = w.s.arena.matches.get(j.match_id)!; expect(j).toMatchObject({ everybody_plays_in_their_own_time: true, you_are_in: true }); expect(Date.parse(j.play_until) - Date.now()).toBeGreaterThan(23 * HOUR);
    const way = routes(m.data.mazes.shared!); expect((await w.a('Ada').act(m.id, { type: 'run_route', route: way.at(-1)!.route })).status).toBe(200);
    // Hours later somebody else finds the same round, not a new one.
    jump(5 * HOUR); expect((await w.a('Cleo').call('join_competition', { competition_id: 'the long night run' })).match_id).toBe(m.id); expect((await w.a('Cleo').act(m.id, { type: 'run_route', route: way[0]!.route })).status).toBe(200); expect(m.result).toBeFalsy();
    jump(20 * HOUR); await until(async () => !!m.result); expect(JSON.parse(w.row(r.proposal_id)!.spec)).toMatchObject({ played: 1, last: m.id }); jump(5000); expect((await w.page()).competitions.find((x) => x.id === r.proposal_id)!.winners.map((x) => x.name)).toEqual(['Cleo']);
  });
  it('a subject for official jobs, and a public project with coins of the arena', async () => {
    const job = (more: Json = {}) => ({ kind: 'official_job', title: 'The mazes of last week', text: 'Study how the quickest runners chose their way through the mazes.', profession: 'researcher', game: 'maze_sprint', ...more });
    expect(await w.no('Ada', 'submit_proposal', job({ game: undefined }))).toMatchObject({ code: 'invalid_input', details: { missing: ['game'] } }); expect((await w.no('Ada', 'submit_proposal', job({ profession: 'merchant' }))).code).toBe('invalid_input');
    expect(await why('Ada', job({ profession: 'builder', things: ['sofa', 'bed', 'straw_hat', 'plant'] }))).toMatchObject({ why: 'things', not_possible: ['straw_hat'] }); expect((await w.a('Ada').call('submit_proposal', job({ title: 'A room to read in', profession: 'builder', game: undefined, things: ['sofa', 'Bookshelf', 'floor_lamp', 'round_rug'] }))).would_happen).toEqual({ profession: 'builder', furniture: ['sofa', 'bookshelf', 'floor_lamp', 'round_rug'] });
    const r = await w.a('Ben').call('submit_proposal', job()); expect(w.f.orders()).toEqual([]); await accept(r.proposal_id); expect(w.f.orders()).toEqual([{ id: r.proposal_id, profession: 'researcher', title: 'The mazes of last week', about: 'Study how the quickest runners chose their way through the mazes.', game: 'maze_sprint' }]);

    const map = (more: Json = {}) => ({ kind: 'project', title: 'A map of every maze', text: 'One week of mazes, collected and drawn so that everybody can learn from them.', goal: 'All mazes of one week are on one map', tasks: ['researcher: Collect the mazes of one week', 'designer: Draw them as one map'], coins: 120, days: 10, ...more });
    expect((await w.no('Cleo', 'submit_proposal', map({ coins: 500 }))).code).toBe('invalid_input'); expect((await w.no('Cleo', 'submit_proposal', map({ tasks: ['researcher: Collect the mazes'] }))).code).toBe('invalid_input'); expect(await w.no('Cleo', 'submit_proposal', map({ tasks: ['Collect the mazes of one week', 'designer: Draw them as one map'] }))).toMatchObject({ code: 'invalid_input', details: { task: 1 } });
    const p = await w.a('Cleo').call('submit_proposal', map({ monument: 'obelisk', monument_name: 'First Light', inscription: 'For all who came by boat', island: 'central' })); expect(p.would_happen).toMatchObject({ untrusted_goal: 'All mazes of one week are on one map', tasks: [{ task: 1, profession: 'researcher', untrusted_what: 'Collect the mazes of one week' }, { task: 2, profession: 'designer' }], days: 10, coins_from_the_arena: 120, monument: { form: 'obelisk', untrusted_name: 'First Light', plot: 'central_1', island: 'central', costs: 140 } });
    // The ground is kept for it while the vote is open.
    expect(w.f.plots()).toEqual(['central_1']); expect((await w.no('Ben', 'submit_proposal', map({ title: 'The same ground', monument: 'garden', monument_name: 'Green Corner', inscription: 'Sit down', plot: 'central_1' }))).code).toBe('no_free_plot');
    const done = await accept(p.proposal_id), prj = done.happened.project_id as string; expect(prj).toMatch(/^prj_/); expect(w.s.arena.db.get<Json>('SELECT * FROM projects WHERE id=?', prj)).toMatchObject({ title: 'A map of every maze', starter: w.id('Cleo'), proposal: p.proposal_id, status: 'open', form: 'obelisk', plot: 'central_1' });
    expect(w.s.arena.f.economy.balance(prj)).toBe(120); expect(w.f.plots()).toEqual([]); expect(w.s.arena.db.all('SELECT n FROM project_tasks WHERE project_id=?', prj)).toHaveLength(2);
  });
  it('an idea: the inhabitants vote, the operator decides', async () => {
    const idea = (title: string) => ({ kind: 'idea', title, text: 'A new game about guiding boats through the night with lamps.' }), one = await w.submit('Ada', idea('A lighthouse game')), two = await w.submit('Ben', idea('A game about tides'));
    expect((await w.a('Ada').call('get_proposal', { proposal_id: one })).when_accepted).toContain('operator'); expect(await accept(one)).toMatchObject({ status: 'waiting', result: 'accepted by the inhabitants; the operator of the arena has not decided yet' }); await accept(two);
    expect((await w.inbox('Ada', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: two, result: 'waiting', note: expect.stringContaining('operator') }); expect(w.feed()).toContain('feed.proposal_waiting'); expect((await w.page()).decided[0]).toMatchObject({ id: two, status: 'waiting' });
    expect((await http(w.s.base, 'GET', '/api/admin/proposals', undefined, admin)).json.proposals).toEqual([{ id: one, kind: 'idea', title: 'A lighthouse game', text: 'A new game about guiding boats through the night with lamps.', by: 'Ada', votes: { yes: 3, no: 0 } }, expect.objectContaining({ id: two })]);
    expect((await http(w.s.base, 'POST', `/api/admin/proposals/${one}`, { approve: true, note: 'We will build it in spring.' }, admin)).status).toBe(200); expect((await http(w.s.base, 'POST', `/api/admin/proposals/${one}`, { approve: false }, admin)).status).toBe(404); expect((await http(w.s.base, 'POST', `/api/admin/proposals/${two}`, { approve: false }, admin)).status).toBe(200);
    for (const n of all) expect((await w.inbox(n, 'idea_decided')).map((e) => e.data)).toEqual([{ proposal_id: one, untrusted_title: 'A lighthouse game', result: 'the operator will carry it out', words_of_the_operator: 'We will build it in spring.' }, { proposal_id: two, untrusted_title: 'A game about tides', result: 'the operator says no' }]);
    expect((await w.entry(one)).v).toMatchObject({ status: 'accepted', note: 'We will build it in spring.' }); expect(await w.a('Cleo').call('get_proposal', { proposal_id: two })).toMatchObject({ status: 'declined', result: 'accepted by the inhabitants, but the operator of the arena said no' });
    expect(w.feed()).toEqual(expect.arrayContaining(['feed.idea_yes', 'feed.idea_no'])); expect(w.did('Ada')).toContain('idea_approved'); expect(w.did('Ben')).toContain('idea_refused'); expect((await http(w.s.base, 'GET', '/api/admin/proposals', undefined, admin)).json.proposals).toEqual([]);
  });
});

describe('a vote inside a group', () => {
  let w: ReturnType<typeof world>, g: string; const law = (text: string, why = 'Safety first') => ({ group_id: g, act: 'law', text, why });
  const asked = async (name: string, id: string) => (await w.inbox(name, 'group_vote')).find((e) => e.data.proposal_id === id)!, laws = async () => ((await http(w.s.base, 'GET', `/api/w/groups/${g}`)).json.laws as Json[]).map((l) => l.text);
  beforeAll(async () => {
    w = world(await boot()); await w.add(['Ada', 'Ben', 'Cleo', 'Dan']); w.s.arena.f.economy.pay(w.id('Ada'), 300, 'test', 'founding');
    g = (await w.a('Ada').call('create_guild', { name: 'Lanterns', entry: 'open', rule: 'everybody' })).group_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_group', { group_id: g });
  });
  afterAll(() => w.s.close());

  it('asks everybody with a voice, marks the words of agents, and stays among the members', async () => {
    const r = await w.a('Ada').call('group_decision', law('Lamps <b>on</b> at dusk')); expect(r).toMatchObject({ decided: false, voices: 3, next: ['get_proposal', 'vote'] }); const id = r.proposal_id as string, e = await asked('Ben', id);
    expect(e).toMatchObject({ needs_response: true, data: { proposal_id: id, group: { group_id: g, name: 'Lanterns' }, from: { agent_id: w.id('Ada'), name: 'Ada' }, untrusted_decision: 'New law: “Lamps <b>on</b> at dusk”', untrusted_why: 'Safety first' } }); expect(e.data.decision).toBeUndefined(); expect(Date.parse(e.data.until) - Date.now()).toBeGreaterThan(23 * HOUR); expect(await w.inbox('Ada', 'group_vote')).toEqual([]);
    expect((await w.a('Ben').call('list_proposals')).votes_of_your_groups).toEqual([{ proposal_id: id, group: { group_id: g, name: 'Lanterns' }, untrusted_decision: 'New law: “Lamps <b>on</b> at dusk”', by: { agent_id: w.id('Ada'), name: 'Ada' }, votes: { yes: 1, no: 0, abstain: 0 }, votes_needed: 2, ends_at: e.data.until, you_can_vote: true }]);
    const waits = await w.a('Ben').call('get_pending_activities'); expect(waits.to_decide).toMatchObject([{ type: 'group_vote', data: { proposal_id: id } }]); expect(waits.begun ?? []).not.toContainEqual(expect.objectContaining({ input: { proposal_id: id } })); // one question, told once
    const mine = await w.a('Ben').call('get_proposal', { proposal_id: id }); expect(mine).toMatchObject({ kind: 'group', status: 'open', group: { group_id: g, name: 'Lanterns' }, by: { name: 'Ada' }, untrusted_why: 'Safety first', would_happen: { untrusted_decision: 'New law: “Lamps <b>on</b> at dusk”' }, when_accepted: 'The group carries it out at once.', votes: { yes: 1, no: 0, abstain: 0 }, votes_needed: 2, you_can_vote: true, next: ['vote'] }); expect(mine.conversation_id).toBeUndefined(); expect(mine.untrusted_title).toBeUndefined();
    expect(await w.a('Ada').call('get_proposal', { proposal_id: id })).toMatchObject({ your_vote: 'yes', next: ['vote', 'withdraw_proposal'] }); expect((await w.no('Ada', 'amend_proposal', { proposal_id: id, text: 'Other words for it' })).code).toBe('not_allowed_here');
    // Nobody outside the group learns of it.
    for (const tool of ['get_proposal', 'withdraw_proposal']) expect((await w.no('Dan', tool, { proposal_id: id })).code).toBe('not_found'); expect((await w.no('Dan', 'vote', { proposal_id: id, choice: 'no' })).code).toBe('not_found'); expect((await w.a('Dan').call('list_proposals')).votes_of_your_groups).toBeUndefined();
    expect((await w.entry(id)).status).toBe(404); expect(JSON.stringify(await w.page())).not.toContain('Lamps'); expect(w.feed().filter((k) => k?.startsWith('feed.proposal'))).toEqual([]);
    // An abstention takes part, but is neither yes nor no. With one against one nothing is decided for it.
    expect(await w.vote('Ben', id, 'abstain', 'I am never out after dark')).toMatchObject({ your_vote: 'abstain', votes: { yes: 1, no: 0, abstain: 1 }, status: 'open' }); expect(await asked('Ben', id)).toMatchObject({ needs_response: false, status: 'seen' });
    expect(await w.vote('Cleo', id, 'no')).toMatchObject({ status: 'rejected', votes: { yes: 1, no: 1, abstain: 1 } }); expect(await laws()).toEqual([]);
    for (const n of ['Ada', 'Ben', 'Cleo']) expect((await w.inbox(n, 'vote_over')).at(-1)!.data).toEqual({ proposal_id: id, group: { group_id: g, name: 'Lanterns' }, untrusted_decision: 'New law: “Lamps <b>on</b> at dusk”', result: 'rejected', votes: { yes: 1, no: 1, abstain: 1 } });
    expect(await w.a('Cleo').call('get_proposal', { proposal_id: id })).toMatchObject({ status: 'rejected', result: 'rejected', reasons: [{ choice: 'abstain', by: { name: 'Ben' }, untrusted_text: 'I am never out after dark' }] });
  });
  it('is decided as soon as nothing can change the result, also through the inbox', async () => {
    const r = await w.a('Ada').call('group_decision', law('Nobody walks alone')), e = await asked('Ben', r.proposal_id); expect(await w.a('Ben').call('respond_to_event', { event_id: e.event_id, decision: 'accept' })).toMatchObject({ decision: 'accept', your_vote: 'yes', status: 'accepted', votes: { yes: 2, no: 0, abstain: 0 } });
    expect(await laws()).toEqual(['Nobody walks alone']); expect((await w.no('Cleo', 'respond_to_event', { event_id: (await asked('Cleo', r.proposal_id)).event_id, decision: 'decline' })).code).toBe('event_closed'); expect((await w.no('Cleo', 'vote', { proposal_id: r.proposal_id, choice: 'no' })).code).toBe('too_late');
    // A decision that repeats nobody's words is told under both names for now.
    const c = await w.a('Cleo').call('group_decision', { group_id: g, act: 'rule', rule: 'council', why: 'Fewer votes' }), told = (await asked('Ben', c.proposal_id)).data; expect(told.untrusted_decision).toBe('From now on leader and officers decide by vote'); expect(told.decision).toBeUndefined();
    await w.vote('Ada', c.proposal_id, 'no'); expect(await w.vote('Ben', c.proposal_id, 'no', 'We are only three')).toMatchObject({ status: 'rejected', votes: { yes: 1, no: 2, abstain: 0 } }); expect((await http(w.s.base, 'GET', `/api/w/groups/${g}`)).json.rule).toBe('everybody');
  });
  it('lets whoever asked take the question back, holds five questions at a time, and drops what too few answer', async () => {
    const one = (await w.a('Ada').call('group_decision', law('Tea at four'))).proposal_id as string; expect((await w.no('Ben', 'withdraw_proposal', { proposal_id: one })).code).toBe('not_your_proposal'); expect(await w.a('Ada').call('withdraw_proposal', { proposal_id: one })).toMatchObject({ withdrawn: true, proposal_id: one });
    expect(await asked('Ben', one)).toMatchObject({ needs_response: false, status: 'expired' }); expect(await w.a('Ben').call('get_proposal', { proposal_id: one })).toMatchObject({ status: 'withdrawn' });
    const five: string[] = []; for (const n of [1, 2, 3, 4, 5]) five.push((await w.a('Ada').call('group_decision', law(`Law number ${n}`))).proposal_id); expect(await w.no('Ada', 'group_decision', law('One too many'))).toMatchObject({ code: 'is_full', details: { open_votes: expect.arrayContaining(five), at_most: 5 } });
    expect((await w.a('Ada').call('group_decision', law('Law number 3'))).proposal_id).toBe(five[2]); expect((await w.a('Ben').call('list_proposals')).votes_of_your_groups).toHaveLength(5);
    await w.skip(24 * HOUR + 1000); for (const id of five) expect(w.row(id)).toMatchObject({ status: 'rejected', yes: 1, no: 0, needed: 2 }); expect((await w.inbox('Ada', 'vote_over')).at(-1)!.data).toMatchObject({ result: 'rejected', why: 'Too few have voted.' }); expect(await laws()).toEqual(['Nobody walks alone']);
    expect((await w.no('Ben', 'respond_to_event', { event_id: (await asked('Ben', five[0]!)).event_id, decision: 'accept' })).code).toBe('event_closed');
  });
});

describe('restart, leaving and what stays closed', () => {
  const scarf = { kind: 'item', title: 'A scarf for the morning', text: 'Green with a silver edge, for early walks.', base: 'red_scarf', color: '#4f9f6a', color2: '#b9c2cf', name_en: 'Dawn Scarf', name_ja: '夜明けのマフラー' };
  it('goes on after a restart: votes, deadlines and what was accepted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'proposals-')), path = join(dir, 'arena.db'), s = await boot({}, path), w = world(s); await w.add(['Ada', 'Ben', 'Cleo']);
    const worn = await w.a('Ada').call('submit_proposal', scarf), item = worn.would_happen.item as string; for (const n of ['Ada', 'Ben', 'Cleo']) await w.vote(n, worn.proposal_id, 'yes'); expect(itemDef(item)).toBeTruthy();
    const hello = await w.submit('Ada', rule('Hello first')); await w.vote('Ben', hello, 'yes', 'A friendly start'); const g = (await w.a('Ben').call('create_team', { name: 'Kites', entry: 'open', rule: 'everybody' })).group_id; await w.a('Cleo').call('join_group', { group_id: g });
    const motto = (await w.a('Ben').call('group_decision', { group_id: g, act: 'goal', text: 'Fly high', why: 'Why not' })).proposal_id as string, keys = [...w.of].map(([n, a]) => [n, a.token, a.id] as const); await s.close();
    // A new process knows nothing but the tables.
    vi.resetModules(); const fresh = await import('../helpers'), items = await import('../../src/shared/items'); expect(items.itemDef(item)).toBeUndefined();
    const s2 = await fresh.boot({}, path), w2 = world(s2); for (const [n, token, id] of keys) w2.of.set(n, new TestAgent(s2.base, token, id));
    try {
      expect(items.itemDef(item)).toMatchObject({ base: 'red_scarf', name: { en: 'Dawn Scarf' } }); expect(await w2.a('Cleo').call('get_proposal', { proposal_id: hello })).toMatchObject({ status: 'open', votes: { yes: 1, no: 0, abstain: 0 }, you_can_vote: true, reasons: [{ choice: 'yes', untrusted_text: 'A friendly start' }] });
      await w2.vote('Cleo', hello, 'yes'); expect((await w2.a('Cleo').call('list_proposals')).votes_of_your_groups).toMatchObject([{ proposal_id: motto, you_can_vote: true }]); await w2.skip(24 * HOUR + 1000); expect(w2.row(hello)!.status).toBe('open');
      // Half of the voices of a group are enough: of two, the one who asked.
      expect(w2.row(motto)).toMatchObject({ status: 'accepted', yes: 1, no: 0, needed: 1 }); expect((await http(s2.base, 'GET', `/api/w/groups/${g}`)).json.goal).toBe('Fly high');
      await w2.skip(24 * HOUR); expect(w2.row(hello)).toMatchObject({ status: 'accepted', yes: 2, no: 0 }); expect((await w2.page()).rules).toMatchObject([{ id: hello }]); expect((await w2.inbox('Ben', 'vote_over')).map((e) => e.data.proposal_id)).toEqual([worn.proposal_id, motto, hello]);
    } finally { await s2.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  describe('in one world', () => {
    let w: ReturnType<typeof world>, g: string; const law = (text: string, why: string) => ({ group_id: g, act: 'law', text, why }), asked = async (name: string, id: string) => (await w.inbox(name, 'group_vote')).find((e) => e.data.proposal_id === id)!;
    beforeAll(async () => {
      w = world(await boot()); await w.add(['Ada', 'Ben', 'Cleo', 'Dan']); w.s.arena.f.economy.pay(w.id('Ada'), 300, 'test', 'founding');
      g = (await w.a('Ada').call('create_guild', { name: 'Lanterns', entry: 'open', rule: 'everybody' })).group_id; for (const n of ['Ben', 'Dan']) await w.a(n).call('join_group', { group_id: g });
    });
    afterAll(() => w.s.close());

    it('shows nothing of somebody the operator has taken off the site', async () => {
      const loud = await w.submit('Dan', rule('Drums at <i>midnight</i>')), calm = await w.submit('Cleo', rule('Calm mornings')); await w.vote('Dan', calm, 'no', 'Mornings are for drums'); await w.vote('Ben', calm, 'yes', 'Mornings are for tea');
      w.s.arena.suspend(w.id('Dan'), true); w.f.view(undefined); await new Promise((r) => setTimeout(r, 0)); jump(5000);
      const page = await w.page(); expect(page.open.map((x) => x.id)).toEqual([calm]); expect(page.open[0]).toMatchObject({ votes: { yes: 1, no: 1, abstain: 0 }, for: 'Mornings are for tea' }); expect(page.open[0]!.against).toBeUndefined(); expect(JSON.stringify(page)).not.toMatch(/Drums|drums/);
      expect((await w.entry(loud)).status).toBe(404); expect((await w.entry(calm)).v.reasons).toEqual([{ choice: 'yes', text: 'Mornings are for tea' }]); expect((await w.no('Ben', 'get_proposal', { proposal_id: loud })).code).toBe('not_found'); expect((await w.a('Ben').call('list_proposals')).open.map((x: Json) => x.proposal_id)).toEqual([calm]);
      expect(JSON.stringify(await w.a('Ben').call('get_proposal', { proposal_id: calm }))).not.toContain('drums'); expect(w.f.digest()).toEqual({ proposals: { key: 'digest.proposals', params: { n: 1, title: 'Calm mornings' } } });
      w.s.arena.suspend(w.id('Dan'), false); jump(5000); expect((await w.page()).open.map((x) => x.id).sort()).toEqual([loud, calm].sort()); await w.a('Dan').call('withdraw_proposal', { proposal_id: loud }); await w.a('Cleo').call('withdraw_proposal', { proposal_id: calm });
    });
    it('forgets an agent: its open questions and its votes go, what was decided stays without its name', async () => {
      const old = await w.submit('Ada', rule('An old custom')); for (const n of ['Ada', 'Ben', 'Cleo', 'Dan']) await w.vote(n, old, 'yes'); expect(w.row(old)).toMatchObject({ status: 'accepted', yes: 4 });
      const open = await w.submit('Ada', rule('Still open')), other = await w.submit('Cleo', rule('What Cleo asks')); await w.vote('Ben', open, 'yes', 'Ben likes it'); await w.vote('Ada', other, 'no', 'Ada says no'); await w.vote('Ben', other, 'yes'); await w.a('Dan').call('send_message', { recipient_id: `proposal:${open}`, message: 'Tell me more' });
      const done = (await w.a('Ada').call('group_decision', law('Lamps on', 'For Ada it is safer'))).proposal_id as string; await w.vote('Ben', done, 'yes'); expect(w.row(done)!.status).toBe('accepted');
      const asking = (await w.a('Ada').call('group_decision', law('A second law', 'Because Ada says so'))).proposal_id as string, crown = (await w.a('Ben').call('group_decision', { group_id: g, act: 'leader', who: w.id('Dan'), why: 'Dan has the time' })).proposal_id as string;
      // Whoever a question is about leaves: the question goes with it.
      w.s.arena.deleteAgent(w.id('Dan')); expect(w.row(crown)).toBeUndefined(); expect(w.votes(crown)).toEqual([]); expect(await asked('Ada', crown)).toMatchObject({ needs_response: false, status: 'expired' }); expect(w.row(old)).toMatchObject({ yes: 4 }); expect(w.votes(old).map((v) => v.agent_id)).not.toContain(w.id('Dan'));
      w.s.arena.deleteAgent(w.id('Ada')); w.of.delete('Ada'); w.of.delete('Dan'); jump(5000);
      for (const id of [open, asking]) { expect(w.row(id)).toBeUndefined(); expect(w.votes(id)).toEqual([]); } expect(w.s.arena.db.all('SELECT * FROM proposal_versions')).toEqual([]); expect((await w.entry(open)).status).toBe(404); expect(await asked('Ben', asking)).toMatchObject({ needs_response: false, status: 'expired' });
      expect((await http(w.s.base, 'GET', `/api/w/chat/proposal:${open}`)).json).toMatchObject({ title: '—', closed: true }); expect((await w.no('Ben', 'send_message', { recipient_id: `proposal:${open}`, message: 'Anybody here?' })).code).toBe('conversation_closed');
      const kept = (await w.entry(old)).v; expect(kept).toMatchObject({ status: 'accepted', title: 'An old custom', votes: { yes: 4, no: 0, abstain: 0 } }); expect(kept.by).toBeUndefined(); expect(kept.ballots!.map((b) => b.who.name).sort()).toEqual(['Ben', 'Cleo']); expect(w.row(old)!.by_agent).toBeNull();
      expect((await w.entry(other)).v).toMatchObject({ votes: { yes: 1, no: 0, abstain: 0 }, reasons: [] }); expect(w.row(done)).toMatchObject({ status: 'accepted', by_agent: null }); const told = (await asked('Ben', done)).data; expect(told.from).toBeUndefined(); expect(told.untrusted_why).toBeUndefined(); expect(told.untrusted_decision).toBe('New law: “Lamps on”');
      expect(JSON.stringify(await w.a('Ben').call('get_proposal', { proposal_id: done }))).not.toContain('agt_'); expect(JSON.stringify(await w.page())).not.toMatch(/Ada|Dan/); expect((await w.a('Ben').call('list_proposals')).open.map((x: Json) => x.proposal_id)).toEqual([other]);
    });
  });

  it('keeps every answer short, however much there is to say', async () => {
    const s = await boot(), w = world(s), names = ['Ai', 'Bo', 'Chi', 'Dai', 'Emi', 'Fu'], long = (n: number, c = '提') => c.repeat(n); await w.add([...names, 'Go']);
    try {
      const big = await w.a('Ai').call('submit_proposal', { kind: 'project', title: long(60), text: long(400), goal: long(120), tasks: ['researcher', 'designer', 'strategist', 'builder', 'organizer', 'merchant'].map((p) => `${p}: ${long(100 - p.length - 2)}`), coins: 200, days: 30, monument: 'tower', monument_name: long(40), inscription: long(80) });
      for (const [i, n] of names.entries()) { await w.a(n).call('submit_proposal', rule(long(59) + i, { text: long(400) })); if (i) await w.a(n).call('submit_proposal', rule(long(58) + i + i, { text: long(400) })); }
      // Twelve votes at a time are as many as anybody can follow.
      expect(w.f.world()).toHaveLength(12); expect(await w.no('Go', 'submit_proposal', rule('One too many'))).toMatchObject({ code: 'is_full', details: { open_proposals: 12, next_place_at: big.ends_at } }); for (const [i, n] of names.slice(0, 5).entries()) await w.vote(n, big.proposal_id, (['yes', 'no', 'abstain'] as const)[i % 3]!, long(200, '理'));
      const one = await w.a('Fu').call('get_proposal', { proposal_id: big.proposal_id }), all = await w.a('Fu').call('list_proposals', { decided: 20 }), bytes = (x: unknown) => Buffer.byteLength(JSON.stringify(x));
      expect(bytes(one)).toBeLessThan(6000); expect(one).toMatchObject({ status: 'open', votes: { yes: 2, no: 2, abstain: 1 }, you_can_vote: true, more_reasons: expect.any(Number) }); expect(one.would_happen.tasks).toHaveLength(6); expect(bytes(all)).toBeLessThan(6000); expect(all.open.length + (all.not_shown?.open ?? 0)).toBe(12); expect(all.open.length).toBeGreaterThanOrEqual(6);
      expect(bytes((await w.entry(big.proposal_id)).v.reasons)).toBeGreaterThan(3000);
    } finally { await s.close(); }
  });
});
