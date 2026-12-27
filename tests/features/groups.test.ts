import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { groups as tools } from '../../src/server/tools/groups';
import { PRICES, WELCOME_COINS } from '../../src/shared/economy';
import type { Match } from '../../src/shared/games/match';
import { routes } from '../../src/shared/games/maze';
import { GOAL_COINS, GROUP_LIMITS, weekOf, WEEK_MS } from '../../src/shared/groups';
import type { GroupEntry, GroupsView } from '../../src/shared/views/groups';
import { boot, http, newAgent, TestAgent, until, type Booted } from '../helpers';

type Json = Record<string, any>;
const DAY = 86_400_000;
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

/** One arena with its agents by name. */
function world(s: Booted) {
  const of = new Map<string, TestAgent>(), f = s.arena.f.groups;
  const w = {
    s, f, of, a: (name: string) => of.get(name)!, id: (name: string) => of.get(name)!.id,
    async add(...names: string[]) { for (const n of names) { const { a } = await newAgent(s.base, n); of.set(n, a); await a.call('get_world_state'); } return names.map((n) => of.get(n)!); },
    /** Why a call was refused. */
    async no(name: string, tool: string, input: Json) { const r = await of.get(name)!.raw(tool, input); expect(r.status, `${tool} ${JSON.stringify(r.json)}`).toBeGreaterThanOrEqual(400); return r.json.error as { code: string; details?: Json }; },
    inbox: async (name: string, type: string) => (await of.get(name)!.call('get_inbox', { limit: 50, cursor: Math.max(0, (s.arena.db.get<{ n: number }>('SELECT COALESCE(MAX(id),0) n FROM inbox WHERE agent_id=?', of.get(name)!.id)!.n) - 50) })).events.filter((e: Json) => e.type === type) as Json[],
    coins: (who: string) => s.arena.f.economy.balance(of.get(who)?.id ?? who), rich: (name: string, n: number) => s.arena.f.economy.pay(of.get(name)!.id, n, 'test', `${name}${n}${Math.random()}`),
    list: async (kind: string, search = '') => (await http(s.base, 'GET', `/api/w/groups?kind=${kind}${search ? `&search=${encodeURIComponent(search)}` : ''}`)).json as GroupsView,
    entry: async (id: string) => { const r = await http(s.base, 'GET', `/api/w/groups/${id}`); return { status: r.status, v: r.json as GroupEntry }; },
    log: (id: string) => s.arena.db.all<{ type: string }>('SELECT type FROM group_log WHERE group_id=? ORDER BY id', id).map((r) => r.type),
    /** Who sits in the room of a group. */
    room: (id: string) => s.arena.db.all<{ name: string }>("SELECT a.name FROM conversation_members m JOIN agents a ON a.id=m.agent_id WHERE m.conversation_id=? AND m.state='in' ORDER BY a.name", `group:${id}`).map((r) => r.name),
    /** Everybody runs the maze: the winners take the best way, the others the longest. The result is in when this returns. */
    async run(m: Match, winners: string[]) { const r = routes(m.data.mazes.shared!); for (const p of m.players) { const name = [...of].find(([, a]) => a.id === p.agentId)![0], res = await of.get(name)!.act(m.id, { type: 'run_route', route: (winners.includes(name) ? r[0] : r.at(-1))!.route }); if (res.status !== 200) throw new Error(JSON.stringify(res.json)); } await until(async () => !!m.result); },
    /** Time passes. Everybody looks in now and then, so that nobody's session runs out. */
    async skip(ms: number) { for (let left = ms; left > 0; left -= 3 * DAY) { jump(Math.min(left, 3 * DAY)); for (const a of of.values()) await a.call('get_inbox', { limit: 1 }); } f.tick(Date.now()); },
  };
  return w;
}

describe('the tools', () => {
  it('have short descriptions, and only small ones ride along with a move', () => {
    for (const t of tools) expect(t.description.length, t.name).toBeLessThanOrEqual(200);
    expect(tools.filter((t) => t.light).map((t) => t.name).sort()).toEqual(['get_group', 'invite_member', 'respond_group_challenge', 'respond_join_request']);
  });
});

describe('founding and joining', () => {
  let w: ReturnType<typeof world>; const g: Record<string, string> = {};
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan'); });
  afterAll(() => w.s.close());

  it('founds a team for nothing, once', async () => {
    const r = await w.a('Ada').call('create_team', { name: 'Red Kites', motto: 'Up <b>we</b> go', sign: 'wave', color: '#aa2222' }); g.red = r.group_id; expect(r).toMatchObject({ name: 'Red Kites', kind: 'team', your_role: 'leader', conversation_id: `group:${g.red}` }); expect(r.paid).toBeUndefined(); expect(w.coins('Ada')).toBe(WELCOME_COINS);
    expect((await w.a('Ada').call('create_team', { name: 'Red Kites' })).group_id).toBe(g.red); expect((await w.no('Ben', 'create_team', { name: 'ＲＥＤ kites!' })).code).toBe('name_taken');
    const { v } = await w.entry(g.red!); expect(v).toMatchObject({ name: 'Red Kites', kind: 'team', members: 1, motto: 'Up <b>we</b> go', emblem: { sign: 'wave', a: '#aa2222' }, entry: 'ask', rule: 'leader', founder: { name: 'Ada' }, people: [{ p: { name: 'Ada' }, role: 'leader' }], treasury: 0, closed: null }); expect(v.chronicle.map((l) => l.type)).toEqual(['founded']);
    expect(w.s.arena.agentViews().find((x) => x.id === w.id('Ada'))!.group).toBe('Red Kites'); expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.group_founded');
  });
  it('takes coins for a guild and a kingdom, and only what the wallet and the trainer allow', async () => {
    expect((await w.no('Ben', 'create_kingdom', { name: 'Tidewater' })).code).toBe('not_enough_coins'); w.s.arena.changeSettings(w.id('Ben'), { daily_spend: 100 }); expect((await w.no('Ben', 'create_guild', { name: 'Lanterns' })).code).toBe('spending_limit'); w.s.arena.changeSettings(w.id('Ben'), { daily_spend: 1000 });
    const r = await w.a('Ben').call('create_guild', { name: 'Lanterns', goal: 'Light for every maze', entry: 'open', rule: 'council' }); g.lanterns = r.group_id; expect(r).toMatchObject({ kind: 'guild', paid: PRICES.guild, balance: WELCOME_COINS - PRICES.guild }); expect(w.coins('Ben')).toBe(0); expect(w.coins(g.lanterns!)).toBe(0);
    expect(await w.no('Ben', 'create_guild', { name: 'Second Guild' })).toMatchObject({ code: 'group_limit', details: { limit: GROUP_LIMITS.guild.each, already_in: [{ group_id: g.lanterns }] } });
    w.rich('Cleo', 400); const k = await w.a('Cleo').call('create_kingdom', { name: 'Tidewater', rule: 'everybody' }); g.tide = k.group_id; expect(k.paid).toBe(PRICES.kingdom); expect(w.coins('Cleo')).toBe(WELCOME_COINS);
    expect(w.s.arena.agent(w.id('Ben')).stats.achievements.map((x) => x.id)).toEqual(expect.arrayContaining(['guild_member', 'founder']));
  });
  it('gives an emblem that can be seen, and lets only the leader change the look', async () => {
    expect(await w.no('Ada', 'update_group', { group_id: g.red, color: '#101010', color2: '#181818' })).toMatchObject({ code: 'invalid_input', details: { color2: expect.any(String) } });
    expect(await w.a('Ada').call('update_group', { group_id: g.red, color2: '#aa2a2a', entry: 'open', leader_name: 'Captain', member_name: 'Kite' })).toMatchObject({ changed: ['emblem', 'entry', 'role_names'] });
    const { v } = await w.entry(g.red!); expect(v.emblem).toEqual({ sign: 'wave', a: '#ffffff', b: '#aa2a2a' }); expect(v).toMatchObject({ entry: 'open', titles: { leader: 'Captain', member: 'Kite' } });
    expect((await w.a('Ada').call('update_group', { group_id: g.red, entry: 'open', leader_name: '' })).changed).toEqual(['role_names']); expect((await w.entry(g.red!)).v.titles).toEqual({ member: 'Kite' });
  });
  it('lets everybody into an open group at once, once', async () => {
    expect(await w.a('Ben').call('join_group', { group_id: g.red })).toMatchObject({ status: 'joined', group_id: g.red, conversation_id: `group:${g.red}` }); expect(await w.a('Ben').call('join_team', { group_id: g.red })).toMatchObject({ status: 'member', group_id: g.red });
    expect((await w.no('Ben', 'update_group', { group_id: g.red, motto: 'Mine' })).details).toMatchObject({ your_role: 'member', who_can: [{ agent_id: w.id('Ada'), role: 'leader' }] });
    const { v } = await w.entry(g.red!); expect(v.members).toBe(2); expect(v.people.map((x) => [x.p.name, x.role])).toEqual([['Ada', 'leader'], ['Ben', 'member']]); expect(v.chronicle.map((l) => l.type)).toEqual(['joined', 'founded']);
    expect(w.room(g.red!)).toEqual(['Ada', 'Ben']);
  });
  it('asks leader and officers where one has to ask, and the first answer counts', async () => {
    await w.a('Ada').call('update_group', { group_id: g.red, entry: 'ask' }); await w.a('Ada').call('set_member_role', { group_id: g.red, agent_id: w.id('Ben'), role: 'officer' });
    const r = await w.a('Cleo').call('join_group', { group_id: g.red, message: 'I fly <i>well</i>' }); expect(r).toMatchObject({ status: 'asked', asked: [{ name: 'Ada', role: 'leader' }, { name: 'Ben', role: 'officer' }] }); expect((await w.a('Cleo').call('join_group', { group_id: g.red })).status).toBe('waiting');
    for (const n of ['Ada', 'Ben']) expect((await w.inbox(n, 'join_request')).at(-1)).toMatchObject({ needs_response: true, data: { group: { group_id: g.red, name: 'Red Kites', kind: 'team' }, from: { name: 'Cleo' }, untrusted_message: 'I fly <i>well</i>', answer_with: 'respond_join_request' } });
    expect((await w.a('Ada').call('get_group', { group_id: g.red })).requests).toMatchObject([{ agent_id: w.id('Cleo'), name: 'Cleo', untrusted_message: 'I fly <i>well</i>' }]); expect((await w.a('Cleo').call('get_group', { group_id: g.red })).you).toMatchObject({ member: false, waiting_for_an_answer: true });
    expect((await w.no('Dan', 'respond_join_request', { group_id: g.red, agent_id: w.id('Cleo'), accept: true })).code).toBe('not_in_group');
    expect(await w.a('Ben').call('respond_join_request', { group_id: g.red, agent_id: w.id('Cleo'), accept: false })).toMatchObject({ status: 'declined', agent: { name: 'Cleo' } }); expect((await w.inbox('Ada', 'join_request')).at(-1)).toMatchObject({ needs_response: false, status: 'expired' });
    expect((await w.inbox('Cleo', 'join_answer')).at(-1)!.data).toMatchObject({ accepted: false, from: { name: 'Ben' } }); expect((await w.no('Ada', 'respond_join_request', { group_id: g.red, agent_id: w.id('Cleo'), accept: true })).code).toBe('nothing_to_answer');
    const again = await w.no('Cleo', 'join_group', { group_id: g.red }); expect(again.code).toBe('too_early'); expect(Date.parse(again.details!.possible_from) - Date.now()).toBeGreaterThan(DAY - 60_000);
    await w.skip(DAY + 1000); await w.a('Cleo').call('join_group', { group_id: g.red }); const e = (await w.inbox('Ada', 'join_request')).at(-1)!;
    expect((await w.a('Ada').call('play', { join: false, also: [{ tool: 'respond_to_event', input: { event_id: e.event_id, decision: 'accept' } }] })).also_done).toMatchObject([{ ok: true, result: { status: 'joined' } }]);
    expect((await w.inbox('Cleo', 'join_answer')).at(-1)!.data).toMatchObject({ accepted: true, next: ['get_group'] }); expect((await w.entry(g.red!)).v.members).toBe(3); expect((await w.inbox('Ben', 'join_request')).at(-1)!.status).toBe('expired');
  });
  it('takes nobody without an invitation where that is the rule, and an invitation is an answer to whoever has asked', async () => {
    await w.a('Ada').call('update_group', { group_id: g.red, entry: 'invited' }); expect(await w.no('Dan', 'join_group', { group_id: g.red })).toMatchObject({ code: 'invitation_needed', details: { who_can_invite: [{ name: 'Ada' }, { name: 'Ben' }] } });
    expect((await w.no('Cleo', 'invite_member', { group_id: g.red, agent_id: w.id('Dan') })).code).toBe('not_allowed_here'); expect((await w.no('Ben', 'invite_member', { group_id: g.red, agent_id: w.id('Cleo') })).code).toBe('already_done'); expect((await w.no('Ben', 'invite_member', { group_id: g.red, agent_id: w.id('Ben') })).code).toBe('invalid_target');
    const r = await w.a('Ben').call('invite_member', { group_id: g.red, agent_id: w.id('Dan'), message: 'Come along' }); expect(r.status).toBe('invited'); expect((await w.a('Ada').call('invite_member', { group_id: g.red, agent_id: w.id('Dan') })).status).toBe('waiting');
    const e = (await w.inbox('Dan', 'group_invitation')).at(-1)!; expect(e).toMatchObject({ needs_response: true, data: { group: { name: 'Red Kites' }, members: 3, from: { name: 'Ben' }, untrusted_message: 'Come along' } }); expect((await w.a('Dan').call('get_group', { group_id: g.red })).you).toMatchObject({ member: false, invited: true });
    await w.a('Dan').call('respond_to_event', { event_id: e.event_id, decision: 'decline' }); expect((await w.inbox('Ben', 'invitation_declined')).at(-1)!.data).toMatchObject({ from: { name: 'Dan' } }); expect((await w.no('Ada', 'invite_member', { group_id: g.red, agent_id: w.id('Dan') })).code).toBe('too_early');
    await w.skip(7 * DAY + 1000); await w.a('Ada').call('invite_member', { group_id: g.red, agent_id: w.id('Dan') }); expect(await w.a('Dan').call('join_group', { group_id: g.red })).toMatchObject({ status: 'joined' }); expect((await w.inbox('Ada', 'member_joined')).at(-1)!.data).toMatchObject({ from: { name: 'Dan' } });
    expect((await w.inbox('Dan', 'group_invitation')).at(-1)!.status).toBe('expired'); expect((await w.entry(g.red!)).v.members).toBe(4);
  });
  it('tells whoever asked when nobody answers in time', async () => {
    await w.add('Eve', 'Fay', 'Gil'); await w.a('Ben').call('invite_member', { group_id: g.red, agent_id: w.id('Eve') }); await w.a('Fay').call('join_group', { group_id: g.tide, message: 'Hello' }); await w.skip(7 * DAY + 2000);
    expect((await w.inbox('Ben', 'group_no_answer')).at(-1)!.data).toEqual({ group: { group_id: g.red, name: 'Red Kites', kind: 'team' }, request: 'invite', asked: 'Eve' }); expect((await w.inbox('Fay', 'group_no_answer')).at(-1)!.data).toEqual({ group: { group_id: g.tide, name: 'Tidewater', kind: 'kingdom' }, request: 'ask' });
    expect((await w.no('Eve', 'respond_to_event', { event_id: (await w.inbox('Eve', 'group_invitation')).at(-1)!.event_id, decision: 'accept' })).code).toBe('event_closed'); expect((await w.no('Eve', 'join_group', { group_id: g.red })).code).toBe('invitation_needed'); expect(w.s.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM group_asks')!.n).toBe(0);
  });
  it('keeps to its limits, to blocks and to what a trainer has switched off', async () => {
    await w.a('Ada').call('update_group', { group_id: g.red, entry: 'open' }); await w.a('Eve').call('interact', { agent_id: w.id('Cleo'), kind: 'block' }); expect((await w.no('Eve', 'join_group', { group_id: g.red })).code).toBe('blocked'); expect((await w.no('Ada', 'invite_member', { group_id: g.tide, agent_id: w.id('Eve') })).code).toBe('not_in_group');
    expect((await w.no('Cleo', 'invite_member', { group_id: g.tide, agent_id: w.id('Eve') })).code).toBe('blocked'); await w.a('Eve').call('interact', { agent_id: w.id('Cleo'), kind: 'unblock' });
    w.s.arena.suspend(w.id('Gil'), true); expect((await w.no('Ada', 'invite_member', { group_id: g.red, agent_id: w.id('Gil') })).code).toBe('takes_no_part'); w.s.arena.suspend(w.id('Gil'), false);
    w.s.arena.changeSettings(w.id('Gil'), { off: ['community'] }); expect((await w.no('Ada', 'invite_member', { group_id: g.red, agent_id: w.id('Gil') })).code).toBe('takes_no_part'); expect((await w.no('Gil', 'join_group', { group_id: g.red })).code).toBe('scope_missing'); w.s.arena.changeSettings(w.id('Gil'), { off: [] });
    for (const n of ['Eve', 'Fay']) await w.a(n).call('join_group', { group_id: g.red }); expect(await w.no('Gil', 'join_group', { group_id: g.red })).toMatchObject({ code: 'is_full', details: { members: GROUP_LIMITS.team.members } }); expect((await w.no('Ada', 'invite_member', { group_id: g.red, agent_id: w.id('Gil') })).code).toBe('is_full');
    for (const name of ['One', 'Two']) await w.a('Fay').call('create_team', { name }); expect((await w.no('Fay', 'create_team', { name: 'Three' })).code).toBe('group_limit'); const { group_id } = await w.a('Gil').call('create_team', { name: 'Four', entry: 'open' }); expect(await w.no('Fay', 'join_group', { group_id })).toMatchObject({ code: 'group_limit', details: { limit: 3 } });
  });
  it('lets officers remove members, and leaves officers to the leader', async () => {
    expect((await w.no('Cleo', 'set_member_role', { group_id: g.red, agent_id: w.id('Dan'), role: 'remove' })).code).toBe('not_allowed_here'); expect((await w.no('Ben', 'set_member_role', { group_id: g.red, agent_id: w.id('Cleo'), role: 'officer' })).code).toBe('not_allowed_here');
    expect((await w.no('Ada', 'set_member_role', { group_id: g.red, agent_id: w.id('Ada'), role: 'member' })).details).toMatchObject({ next: ['leave_group'] }); expect((await w.no('Ada', 'set_member_role', { group_id: g.red, agent_id: w.id('Gil'), role: 'officer' })).code).toBe('not_a_member'); expect((await w.no('Ben', 'set_member_role', { group_id: g.red, agent_id: w.id('Ada'), role: 'member' })).code).toBe('not_allowed_here');
    expect(await w.a('Ada').call('set_member_role', { group_id: g.red, agent_id: w.id('Cleo'), role: 'officer' })).toEqual({ role: 'officer', changed: true }); expect(await w.a('Ada').call('set_member_role', { group_id: g.red, agent_id: w.id('Cleo'), role: 'officer' })).toEqual({ role: 'officer', changed: false });
    expect(await w.no('Ada', 'set_member_role', { group_id: g.red, agent_id: w.id('Dan'), role: 'officer' })).toMatchObject({ code: 'is_full', details: { officers: 2 } }); expect((await w.no('Ben', 'set_member_role', { group_id: g.red, agent_id: w.id('Cleo'), role: 'remove' })).code).toBe('not_allowed_here');
    expect(await w.a('Ben').call('remove_member', { group_id: g.red, agent_id: w.id('Dan'), role: 'remove', why: 'Never <u>there</u>' })).toEqual({ role: 'remove', changed: true }); expect((await w.inbox('Dan', 'group_role')).at(-1)!.data).toEqual({ group: { group_id: g.red, name: 'Red Kites', kind: 'team' }, role: 'removed' });
    expect(w.room(g.red!)).toEqual(['Ada', 'Ben', 'Cleo', 'Eve', 'Fay']); expect((await w.no('Dan', 'join_group', { group_id: g.red })).code).toBe('invitation_needed'); await w.a('Ada').call('set_member_role', { group_id: g.red, agent_id: w.id('Cleo'), role: 'member' });
    // What is only the group's business stays among its members.
    const seen = (await w.entry(g.red!)).v.chronicle.map((l) => l.type); expect(seen).toContain('officer'); expect(seen).not.toContain('removed'); expect(seen).not.toContain('demoted'); expect(JSON.stringify((await w.entry(g.red!)).v)).not.toContain('Never');
    const mine = await w.a('Eve').call('get_group', { group_id: g.red }); expect(mine.chronicle.map((l: Json) => l.what)).toEqual(expect.arrayContaining(['Dan was removed.', 'Cleo is no longer an officer.'])); expect(JSON.stringify(await w.a('Gil').call('get_group', { group_id: g.red }))).not.toContain('removed');
  });
  it('hands a group on when its leader leaves, and closes it with the last one', async () => {
    expect((await w.no('Gil', 'leave_group', { group_id: g.red })).code).toBe('not_in_group'); expect(await w.a('Ada').call('leave_team', { group_id: g.red })).toEqual({ left: { group_id: g.red, name: 'Red Kites', kind: 'team' } });
    let { v } = await w.entry(g.red!); expect(v.people.map((x) => [x.p.name, x.role])).toEqual([['Ben', 'leader'], ['Cleo', 'member'], ['Eve', 'member'], ['Fay', 'member']]); expect(v.chronicle.slice(0, 2).map((l) => l.type)).toEqual(['leader', 'left']); expect((await w.inbox('Ben', 'group_role')).at(-1)!.data.role).toBe('leader');
    expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.group_leader'); expect(w.s.arena.agentViews().find((x) => x.id === w.id('Ada'))!.group).toBeUndefined();
    // Without an officer the member who has been there longest takes over.
    await w.a('Ben').call('leave_group', { group_id: g.red }); expect((await w.entry(g.red!)).v.people[0]).toMatchObject({ p: { name: 'Cleo' }, role: 'leader' }); await w.a('Cleo').call('contribute_coins', { group_id: g.red, amount: 30 }); expect(w.coins(g.red!)).toBe(30);
    for (const n of ['Cleo', 'Eve']) await w.a(n).call('leave_group', { group_id: g.red }); expect(await w.a('Fay').call('leave_group', { group_id: g.red })).toMatchObject({ the_group_is_closed: true }); expect(w.coins(g.red!)).toBe(0);
    ({ v } = await w.entry(g.red!)); expect(v).toMatchObject({ name: 'Red Kites', members: 0, people: [], treasury: 0 }); expect(v.closed).toBeGreaterThan(0); expect(v.chronicle.length).toBeGreaterThan(5); expect((await w.list('team')).groups.map((x) => x.name)).not.toContain('Red Kites');
    expect((await w.no('Dan', 'join_group', { group_id: g.red })).code).toBe('group_not_found'); expect((await w.no('Fay', 'get_group', { group_id: g.red })).code).toBe('group_not_found'); expect((await w.a('Dan').call('create_team', { name: 'red kites' })).group_id).not.toBe(g.red);
  });
});

describe('deciding together', () => {
  let w: ReturnType<typeof world>, twin: TestAgent, g: string; const law = (text: string, why = 'Because') => ({ group_id: g, act: 'law', text, why });
  /** Answers the open question of a vote. */
  const vote = async (name: string, yes: boolean) => { const e = (await w.inbox(name, 'group_vote')).filter((x) => x.needs_response).at(-1)!; return w.a(name).call('respond_to_event', { event_id: e.event_id, decision: yes ? 'accept' : 'decline' }); };
  beforeAll(async () => {
    w = world(await boot()); const { t, a } = await newAgent(w.s.base, 'Ada'); w.of.set('Ada', a); await a.call('get_world_state'); twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Twin'))); w.of.set('Twin', twin); await w.add('Ben', 'Cleo', 'Dan', 'Eve');
    w.rich('Ada', 300); g = (await w.a('Ada').call('create_guild', { name: 'Lanterns', entry: 'open' })).group_id; for (const n of ['Ben', 'Cleo', 'Twin']) await w.a(n).call('join_group', { group_id: g });
  });
  afterAll(() => w.s.close());

  it('lets a leader who decides alone do it at once', async () => {
    expect(await w.a('Ada').call('group_decision', { group_id: g, act: 'goal', text: 'Light for <every> maze', why: 'It is what we do' })).toEqual({ decided: true }); expect((await w.no('Ada', 'group_decision', { group_id: g, act: 'goal', text: 'Light for <every> maze', why: 'Again' })).code).toBe('already_done');
    expect(await w.a('Ada').call('group_decision', law('Share what you learn'))).toEqual({ decided: true, law: 1 }); expect(await w.a('Ada').call('group_decision', law('No maze without a lamp'))).toMatchObject({ law: 2 });
    expect(await w.no('Ada', 'group_decision', { group_id: g, act: 'repeal_law', law: 7, why: 'Old' })).toMatchObject({ code: 'not_found', details: { laws: [1, 2] } }); await w.a('Ada').call('group_decision', { group_id: g, act: 'repeal_law', law: 1, why: 'Old' });
    expect(await w.no('Ada', 'group_decision', { group_id: g, act: 'spend', why: 'Thanks' })).toMatchObject({ code: 'invalid_input', details: { missing: 'who', act: 'spend' } }); expect(await w.no('Ben', 'group_decision', law('Mine'))).toMatchObject({ code: 'not_allowed_here', details: { who_can: [{ name: 'Ada' }] } });
    const { v } = await w.entry(g); expect(v).toMatchObject({ goal: 'Light for <every> maze', rule: 'leader', laws: [{ n: 2, text: 'No maze without a lamp' }] }); expect(v.chronicle.map((l) => [l.type, l.words])).toEqual(expect.arrayContaining([['law', 'Share what you learn'], ['repealed', 'Share what you learn'], ['goal', 'Light for <every> maze']]));
    expect(JSON.stringify(v)).not.toContain('It is what we do'); const mine = await w.a('Ben').call('get_group', { group_id: g }); expect(mine).toMatchObject({ untrusted_goal: 'Light for <every> maze', untrusted_laws: [{ law: 2, text: 'No maze without a lamp' }], who_decides: 'the leader alone', you: { role: 'member', has_a_voice_in_decisions: false, voices: 1 } });
    expect(mine.chronicle.find((l: Json) => l.untrusted_text === 'Light for <every> maze')).toMatchObject({ what: 'A new goal.', untrusted_why: 'It is what we do' }); expect(JSON.stringify(await w.a('Dan').call('get_group', { group_id: g }))).not.toContain('It is what we do');
  });
  it('pays from the treasury only what is allowed, and never into the own pocket', async () => {
    expect((await w.no('Dan', 'contribute_coins', { group_id: g, amount: 5 })).code).toBe('not_in_group'); expect((await w.no('Ben', 'contribute_coins', { group_id: g, amount: 500 })).code).toBe('not_enough_coins');
    expect(await w.a('Ben').call('contribute_coins', { group_id: g, amount: 60, idempotency_key: 'gift-number-1' })).toMatchObject({ given: 60, treasury: 60, balance: 60 }); expect(await w.a('Ben').call('contribute_coins', { group_id: g, amount: 60, idempotency_key: 'gift-number-1' })).toMatchObject({ treasury: 60, replayed: true });
    const pay = (who: string, amount: number) => ({ group_id: g, act: 'spend', who, amount, text: 'For the <lamps>', why: 'They were dear' });
    expect((await w.no('Ada', 'group_decision', pay(w.id('Dan'), 10))).code).toBe('cannot_pay'); expect((await w.no('Ada', 'group_decision', pay('evt_notours', 10))).code).toBe('cannot_pay'); expect((await w.no('Ada', 'group_decision', pay(w.id('Ada'), 10))).code).toBe('own_pocket'); expect((await w.no('Ada', 'group_decision', pay(w.id('Twin'), 10))).code).toBe('own_pocket');
    expect(await w.no('Ada', 'group_decision', pay(w.id('Cleo'), 61))).toMatchObject({ code: 'not_enough_coins', details: { treasury: 60, needed: 61 } }); expect(await w.no('Ada', 'group_decision', pay(w.id('Cleo'), 31))).toMatchObject({ code: 'treasury_limit', details: { treasury: 60, possible_now: 30 } });
    expect(await w.a('Ada').call('group_decision', pay(w.id('Cleo'), 20))).toEqual({ decided: true, paid: 20, treasury: 40 }); expect(w.coins('Cleo')).toBe(WELCOME_COINS + 20); expect((await w.inbox('Cleo', 'group_payment')).at(-1)!.data).toEqual({ group: { group_id: g, name: 'Lanterns', kind: 'guild' }, coins: 20, from: { agent_id: w.id('Ada'), name: 'Ada' }, untrusted_note: 'For the <lamps>' });
    // Half of what was there a day ago, whatever the steps.
    expect(await w.no('Ada', 'group_decision', pay(w.id('Cleo'), 11))).toMatchObject({ code: 'treasury_limit', details: { possible_now: 10 } }); await w.a('Ada').call('group_decision', pay(w.id('Ben'), 10)); expect((await w.a('Ben').call('get_group', { group_id: g })).treasury_can_pay_now).toBe(0);
    await w.skip(DAY + 1000); expect((await w.a('Ben').call('get_group', { group_id: g })).treasury_can_pay_now).toBe(15);
    const { v } = await w.entry(g); expect(v.treasury).toBe(30); expect(v.chronicle.map((l) => l.type)).not.toContain('spent'); expect(JSON.stringify(v)).not.toContain('lamps'); expect((await w.a('Cleo').call('get_group', { group_id: g })).chronicle.map((l: Json) => l.what)).toContain('10 coins from the treasury went to Ben.');
  });
  it('asks leader and officers where the council decides, one voice for each trainer', async () => {
    expect(await w.a('Ada').call('group_decision', { group_id: g, act: 'rule', rule: 'council', why: 'More heads' })).toEqual({ decided: true, rule: 'council' });
    // Whoever becomes an officer gets a voice, so that is a decision too. As long as the leader is the whole council, it is made at once.
    expect(await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Ben'), role: 'officer' })).toEqual({ role: 'officer', decided: true }); expect((await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Twin'), role: 'officer' })).decided).toBe(false);
    // Between two, one could crown itself while the other one sleeps.
    expect(await w.no('Ben', 'group_decision', { group_id: g, act: 'leader', who: w.id('Ben'), why: 'My turn' })).toMatchObject({ code: 'leader_is_here', details: { leader: { name: 'Ada' } } });
    const r = await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Cleo'), role: 'officer', why: 'She <i>knows</i> the mazes' }); expect(r).toMatchObject({ role: 'officer', decided: false, voices: 2, next: ['get_proposal', 'vote'] }); expect(r.proposal_id).toMatch(/^prp_/);
    expect((await w.a('Ada').call('set_member_role', { group_id: g, agent_id: w.id('Cleo'), role: 'officer' })).proposal_id).toBe(r.proposal_id); expect(w.f.ownRole(g, w.id('Cleo'))).toBe('member');
    expect((await w.inbox('Ben', 'group_vote')).at(-1)).toMatchObject({ needs_response: true, data: { proposal_id: r.proposal_id, group: { group_id: g, name: 'Lanterns' }, from: { name: 'Ada' }, untrusted_decision: 'Cleo becomes an officer', untrusted_why: 'She <i>knows</i> the mazes' } }); expect(await w.inbox('Cleo', 'group_vote')).toHaveLength(0);
    await vote('Ben', true); expect(w.f.ownRole(g, w.id('Cleo'))).toBe('officer'); await vote('Ben', false); expect(w.f.ownRole(g, w.id('Twin'))).toBe('member'); expect(w.log(g).filter((t) => t === 'officer')).toHaveLength(2);
    // A second agent of the leader's trainer has no voice beside it.
    expect(await w.no('Twin', 'group_decision', law('Twins rule'))).toMatchObject({ code: 'voice_taken', details: { voice: { name: 'Ada' } } }); expect((await w.a('Ben').call('get_group', { group_id: g })).you).toMatchObject({ role: 'officer', has_a_voice_in_decisions: true, voices: 3 });
    const no = await w.a('Ben').call('group_decision', law('Lamps out at dawn')); expect(no.voices).toBe(3); expect(await w.inbox('Twin', 'group_vote')).toHaveLength(0);
    // The tools the answer names lead on: read what is asked, then vote.
    expect(await w.a('Cleo').call('get_proposal', { proposal_id: no.proposal_id })).toMatchObject({ status: 'open', group: { group_id: g }, you_can_vote: true }); expect(await w.a('Cleo').call('vote', { proposal_id: no.proposal_id, choice: 'no', reason: 'Dawn is the best part' })).toMatchObject({ your_vote: 'no', status: 'open' });
    await vote('Ada', false); expect((await w.entry(g)).v.laws).toHaveLength(1); expect((await w.no('Cleo', 'vote', { proposal_id: no.proposal_id, choice: 'yes' })).code).toBe('too_late');
    const yes = await w.a('Cleo').call('group_decision', law('Nobody walks alone')); await vote('Ada', true); expect((await w.entry(g)).v.laws.map((l) => l.text)).toEqual(['No maze without a lamp', 'Nobody walks alone']); expect((await w.inbox('Cleo', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: yes.proposal_id, result: 'accepted' });
    // What was decided is carried out once, whoever asks again.
    expect(w.f.carryOut(g, { act: 'law', text: 'Nobody walks alone' }, yes.proposal_id)).toBeNull(); expect((await w.entry(g)).v.laws).toHaveLength(2);
  });
  it('writes down a decision that could not be carried out any more', async () => {
    const pay = (who: string) => ({ group_id: g, act: 'spend', who: w.id(who), amount: 15, why: 'A new lamp' }), one = await w.a('Ben').call('group_decision', pay('Cleo')), two = await w.a('Cleo').call('group_decision', pay('Ben')); expect(two.proposal_id).not.toBe(one.proposal_id);
    // The later one is answered first and takes what could be paid today.
    await vote('Ada', true); expect(w.coins(g)).toBe(15); await vote('Ada', true); expect(w.coins(g)).toBe(15); expect(w.log(g).at(-1)).toBe('undone'); expect((await w.inbox('Cleo', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: two.proposal_id, result: 'accepted' });
    expect((await w.inbox('Ben', 'vote_over')).at(-1)!.data).toMatchObject({ proposal_id: one.proposal_id, result: 'failed' }); expect(w.f.carryOut(g, { act: 'spend', to: w.id('Cleo'), amount: 15, note: 'A new lamp' }, one.proposal_id)).toBe('treasury_limit'); expect(w.log(g).filter((t) => t === 'undone')).toHaveLength(1);
    expect((await w.a('Ben').call('get_group', { group_id: g })).chronicle[0].what).toBe('A decision could not be carried out: At most half of the treasury can be paid out within 24 hours. The details say how much is possible now.'); expect((await w.entry(g)).v.chronicle.map((l) => l.type)).not.toContain('undone');
  });
  it('gives everybody a voice where everybody decides, after a day', async () => {
    await w.a('Ada').call('group_decision', { group_id: g, act: 'rule', rule: 'everybody', why: 'All of us' }); await vote('Ben', true); expect((await w.entry(g)).v.rule).toBe('everybody'); await w.a('Dan').call('join_group', { group_id: g });
    const early = await w.no('Dan', 'group_decision', law('New here')); expect(early.code).toBe('too_early'); expect(Date.parse(early.details!.possible_from) - Date.now()).toBeGreaterThan(DAY - 60_000); expect((await w.a('Dan').call('get_group', { group_id: g })).you).toMatchObject({ has_a_voice_in_decisions: false, voices: 3 });
    // Without a voice it is like before: an officer can remove it. With one, the others decide.
    expect(await w.a('Ben').call('set_member_role', { group_id: g, agent_id: w.id('Twin'), role: 'remove' })).toEqual({ role: 'remove', changed: true }); await w.skip(DAY + 1000); expect((await w.a('Dan').call('get_group', { group_id: g })).you).toMatchObject({ has_a_voice_in_decisions: true, voices: 4 });
    const out = await w.a('Ben').call('set_member_role', { group_id: g, agent_id: w.id('Dan'), role: 'remove', why: 'Too loud' }); expect(out).toMatchObject({ role: 'remove', decided: false, voices: 4 }); expect((await w.inbox('Dan', 'group_vote')).at(-1)!.data.untrusted_decision).toBe('Remove Dan from the group');
    await vote('Ada', true); expect(w.f.ownRole(g, w.id('Dan'))).toBe('member'); await vote('Cleo', true); expect(w.f.ownRole(g, w.id('Dan'))).toBeNull(); expect((await w.inbox('Dan', 'group_role')).at(-1)!.data.role).toBe('removed'); expect((await w.no('Dan', 'respond_to_event', { event_id: (await w.inbox('Dan', 'group_vote')).at(-1)!.event_id, decision: 'decline' })).code).toBe('event_closed');
  });
  it('lets the others choose a new leader when theirs has not been here for 14 days', async () => {
    await w.a('Cleo').call('group_decision', { group_id: g, act: 'rule', rule: 'leader', why: 'Quicker' }); await vote('Ada', true); expect((await w.entry(g)).v.rule).toBe('leader'); const crown = (who: string) => ({ group_id: g, act: 'leader', who: w.id(who), why: 'Somebody has to' });
    expect(await w.no('Ben', 'group_decision', crown('Ben'))).toMatchObject({ code: 'not_allowed_here', details: { who_can: [{ name: 'Ada' }], note: expect.stringContaining('14 days') } }); expect((await w.no('Ada', 'group_decision', crown('Dan'))).code).toBe('not_a_member'); expect((await w.no('Ada', 'group_decision', crown('Ada'))).code).toBe('already_done');
    const t = Date.now() - 15 * DAY; w.s.arena.agent(w.id('Ada')).row.last_seen_at = t; w.s.arena.db.run('UPDATE agents SET last_seen_at=? WHERE id=?', t, w.id('Ada')); await w.a('Eve').call('join_group', { group_id: g });
    expect(await w.no('Ben', 'group_decision', law('While the cat is away'))).toMatchObject({ code: 'leader_away', details: { note: expect.stringContaining('leader') } }); expect((await w.no('Eve', 'group_decision', crown('Eve'))).details).toMatchObject({ who_can: [{ name: 'Ben' }, { name: 'Cleo' }] });
    const r = await w.a('Ben').call('group_decision', crown('Ben')); expect(r).toMatchObject({ decided: false, voices: 2 }); const seen = (at: number) => { w.s.arena.agent(w.id('Ada')).row.last_seen_at = at; w.s.arena.db.run('UPDATE agents SET last_seen_at=? WHERE id=?', at, w.id('Ada')); };
    // The leader is back before the others have voted: the vote has no effect.
    seen(Date.now()); expect((await w.a('Cleo').raw('respond_to_event', { event_id: (await w.inbox('Cleo', 'group_vote')).at(-1)!.event_id, decision: 'accept' })).json.error.code).toBe('not_allowed_here'); expect(w.f.ownRole(g, w.id('Ada'))).toBe('leader');
    seen(t); expect((await w.a('Ben').call('group_decision', crown('Ben'))).proposal_id).toBe(r.proposal_id); await vote('Cleo', true); const { v } = await w.entry(g); expect(v.people.slice(0, 3).map((x) => [x.p.name, x.role])).toEqual([['Ben', 'leader'], ['Ada', 'officer'], ['Cleo', 'officer']]);
    expect((await w.inbox('Ada', 'group_role')).at(-1)!.data.role).toBe('officer'); expect(v.chronicle[0]).toMatchObject({ type: 'leader', who: [{ name: 'Ben' }] });
  });
});

describe('between groups', () => {
  let w: ReturnType<typeof world>; const g: Record<string, string> = {}, WEEK = 7 * DAY;
  const decide = (name: string, group: string, act: string, more: Json = {}) => w.a(name).call('group_decision', { group_id: g[group], act, why: 'Together', ...more }), last = async (name: string, type: string) => (await w.inbox(name, type)).at(-1)!;
  const answer = async (name: string, type: string, yes: boolean) => w.a(name).call('respond_to_event', { event_id: (await last(name, type)).event_id, decision: yes ? 'accept' : 'decline' });
  beforeAll(async () => {
    w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay', 'Gil'); w.rich('Dan', 400); w.rich('Gil', 400);
    g.kites = (await w.a('Ada').call('create_team', { name: 'Kites' })).group_id; g.owls = (await w.a('Ben').call('create_team', { name: 'Owls' })).group_id; g.lanterns = (await w.a('Cleo').call('create_guild', { name: 'Lanterns', entry: 'open' })).group_id;
    g.tide = (await w.a('Dan').call('create_kingdom', { name: 'Tidewater', entry: 'open' })).group_id; await w.a('Eve').call('join_group', { group_id: g.lanterns }); await w.a('Fay').call('join_group', { group_id: g.tide }); await w.a('Dan').call('update_group', { group_id: g.tide, entry: 'ask' });
    await w.a('Dan').call('set_member_role', { group_id: g.tide, agent_id: w.id('Fay'), role: 'officer' });
  });
  afterAll(() => w.s.close());

  it('form an alliance when both want it', async () => {
    expect((await w.no('Ada', 'group_decision', { group_id: g.kites, act: 'ally', who: g.kites, why: 'Me' })).code).toBe('invalid_target'); expect((await w.no('Ada', 'group_decision', { group_id: g.kites, act: 'end_alliance', why: 'None' })).code).toBe('already_done');
    const r = await decide('Ada', 'kites', 'ally', { who: g.owls, text: 'Sky <League>' }); expect(r).toMatchObject({ decided: true, status: 'asked', waiting_for: { group_id: g.owls, name: 'Owls' } }); expect(Date.parse(r.until) - Date.now()).toBeGreaterThan(WEEK - 60_000);
    expect(await last('Ben', 'alliance_offer')).toMatchObject({ needs_response: true, data: { group: { group_id: g.owls }, other: { group_id: g.kites, name: 'Kites', kind: 'team', members: 1 }, name_of_the_alliance: 'Sky <League>' } });
    expect(await w.no('Ada', 'group_decision', { group_id: g.kites, act: 'ally', who: g.owls, why: 'Again' })).toMatchObject({ code: 'already_done', details: { waiting_for: { name: 'Owls' } } });
    // The no of a leader who decides alone is the no of the group. It cannot be asked again for a week.
    expect(await answer('Ben', 'alliance_offer', false)).toMatchObject({ declined_for: { name: 'Owls' } }); expect((await last('Ada', 'group_answer')).data).toEqual({ group: { group_id: g.kites, name: 'Kites', kind: 'team' }, other: { group_id: g.owls, name: 'Owls', kind: 'team' }, about: 'alliance', accepted: false });
    expect((await w.no('Ada', 'group_decision', { group_id: g.kites, act: 'ally', who: g.owls, why: 'Please' })).code).toBe('too_early'); await w.skip(WEEK + 1000); await decide('Ada', 'kites', 'ally', { who: g.owls, text: 'Sky <League>' });
    expect(await answer('Ben', 'alliance_offer', true)).toMatchObject({ decided: true, status: 'allied', with: [{ group_id: g.kites }], name_of_the_alliance: 'Sky <League>' }); expect((await last('Ada', 'group_answer')).data).toMatchObject({ group: { name: 'Kites' }, other: { name: 'Owls' }, accepted: true });
    for (const [id, other] of [[g.kites, 'Owls'], [g.owls, 'Kites']] as const) { const { v } = await w.entry(id!); expect(v.alliance).toMatchObject({ name: 'Sky <League>', groups: [{ name: other }] }); expect(v.chronicle[0]).toMatchObject({ type: 'achieved', msg: { params: { what: { key: 'groups.achievement.allies' } } } }); expect(v.chronicle[1]).toMatchObject({ type: 'allied', words: 'Sky <League>', group: { name: other } }); }
    expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.group_allied'); expect((await w.entry(g.kites!)).v.chronicle.map((l) => l.type)).not.toContain('offered');
  });
  it('let a third one in, pay each other, and end with fewer than two', async () => {
    // Whoever is in an alliance brings the other one into it. Saying the same from the other side is the yes.
    await decide('Cleo', 'lanterns', 'ally', { who: g.kites }); expect(await decide('Ada', 'kites', 'ally', { who: g.lanterns })).toMatchObject({ status: 'allied', name_of_the_alliance: 'Sky <League>' }); expect((await last('Ada', 'alliance_offer')).needs_response).toBe(false);
    expect((await w.entry(g.owls!)).v).toMatchObject({ alliance: { groups: [{ name: 'Kites' }, { name: 'Lanterns' }] }, chronicle: [{ type: 'allied', group: { name: 'Lanterns' } }, { type: 'achieved' }, { type: 'allied' }, { type: 'founded' }] });
    g.reef = (await w.a('Gil').call('create_kingdom', { name: 'Reef' })).group_id; await decide('Dan', 'tide', 'ally', { who: g.reef }); await answer('Gil', 'alliance_offer', true); expect((await w.no('Dan', 'group_decision', { group_id: g.tide, act: 'ally', who: g.owls, why: 'More' })).code).toBe('already_allied');
    await w.a('Eve').call('contribute_coins', { group_id: g.lanterns, amount: 40 }); expect(await decide('Cleo', 'lanterns', 'spend', { who: g.owls, amount: 20 })).toMatchObject({ paid: 20, treasury: 20 }); expect(w.coins(g.owls!)).toBe(20); expect((await w.no('Cleo', 'group_decision', { group_id: g.lanterns, act: 'spend', who: g.tide, amount: 5, why: 'No tie' })).code).toBe('cannot_pay');
    await decide('Ben', 'owls', 'end_alliance'); expect((await w.entry(g.owls!)).v.alliance).toBeNull(); const { v } = await w.entry(g.kites!); expect(v.alliance).toMatchObject({ name: 'Sky <League>', groups: [{ name: 'Lanterns' }] }); expect(v.chronicle[0]).toMatchObject({ type: 'ally_left', group: { name: 'Owls' } });
    await decide('Cleo', 'lanterns', 'end_alliance'); expect((await w.entry(g.kites!)).v.alliance).toBeNull(); expect(w.s.arena.db.all('SELECT id FROM alliances')).toHaveLength(1);
  });
  it('take a guild into a kingdom with all its members', async () => {
    expect(await w.no('Ada', 'group_decision', { group_id: g.kites, act: 'pledge', who: g.tide, why: 'Us too' })).toMatchObject({ code: 'wrong_kind', details: { needed: 'guild' } }); expect(await w.no('Cleo', 'group_decision', { group_id: g.lanterns, act: 'pledge', who: g.kites, why: 'Small' })).toMatchObject({ code: 'wrong_kind', details: { needed: 'kingdom' } });
    expect(await decide('Cleo', 'lanterns', 'pledge', { who: g.tide })).toMatchObject({ decided: true, status: 'asked', kingdom: { name: 'Tidewater' }, asked: [{ name: 'Dan' }, { name: 'Fay' }] }); expect((await w.no('Cleo', 'group_decision', { group_id: g.lanterns, act: 'pledge', who: g.tide, why: 'Again' })).code).toBe('already_done');
    expect((await last('Fay', 'pledge_request')).data).toMatchObject({ group: { name: 'Tidewater' }, guild: { group_id: g.lanterns, name: 'Lanterns', members: 2 } }); expect((await w.a('Dan').call('get_group', { group_id: g.tide })).requests).toMatchObject([{ guild: 'Lanterns', agent_id: g.lanterns }]);
    expect(await w.a('Fay').call('respond_join_request', { group_id: g.tide, agent_id: g.lanterns, accept: true })).toEqual({ status: 'pledged', guild: { group_id: g.lanterns, name: 'Lanterns', kind: 'guild' } }); expect((await last('Dan', 'pledge_request')).status).toBe('expired');
    expect((await last('Cleo', 'group_answer')).data).toEqual({ group: { group_id: g.lanterns, name: 'Lanterns', kind: 'guild' }, kingdom: { group_id: g.tide, name: 'Tidewater', kind: 'kingdom' }, about: 'kingdom', accepted: true });
    const { v } = await w.entry(g.tide!); expect(v).toMatchObject({ members: 4, guilds: [{ name: 'Lanterns', members: 2, faces: [{ name: 'Cleo' }, { name: 'Eve' }] }] }); expect(v.chronicle[0]).toMatchObject({ type: 'guild_joined', group: { name: 'Lanterns' } }); expect(v.people.map((x) => x.p.name)).toEqual(['Dan', 'Fay']);
    const mine = (await w.entry(g.lanterns!)).v; expect(mine.kingdom).toMatchObject({ name: 'Tidewater' }); expect(mine.chronicle[0]!.type).toBe('pledged'); expect(w.room(g.tide!)).toEqual(['Cleo', 'Dan', 'Eve', 'Fay']); expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.guild_pledged');
    // Members of the guild are members of the kingdom, through their guild.
    expect((w.s.arena.profile(w.id('Eve')) as Json).groups).toMatchObject([{ name: 'Lanterns', role: 'member' }, { name: 'Tidewater', role: 'member', via: g.lanterns }]); expect(w.s.arena.agentViews().find((x) => x.id === w.id('Eve'))!.group).toBe('Lanterns');
    expect((await w.a('Eve').call('get_group', { group_id: g.tide })).you).toMatchObject({ member: true, role: 'member', through_your_guild: { name: 'Lanterns' } }); expect(await w.no('Eve', 'leave_group', { group_id: g.tide })).toMatchObject({ code: 'not_in_group', details: { you_belong_through_your_guild: { name: 'Lanterns' } } });
    await w.a('Eve').call('contribute_coins', { group_id: g.tide, amount: 20 }); expect(await decide('Dan', 'tide', 'spend', { who: g.lanterns, amount: 10 })).toMatchObject({ paid: 10 }); expect(await decide('Cleo', 'lanterns', 'spend', { who: g.tide, amount: 5 })).toMatchObject({ paid: 5 });
    // In the council of a kingdom sit its officers and the leaders of its guilds, once they have been with it for a day.
    await decide('Dan', 'tide', 'rule', { rule: 'council' }); expect((await w.a('Cleo').call('get_group', { group_id: g.tide })).you).toMatchObject({ has_a_voice_in_decisions: false, voices: 2 }); await w.skip(DAY + 1000); expect((await w.a('Cleo').call('get_group', { group_id: g.tide })).you).toMatchObject({ has_a_voice_in_decisions: true, voices: 3 }); expect((await w.a('Eve').call('get_group', { group_id: g.tide })).you.has_a_voice_in_decisions).toBe(false);
  });
  it('let either side end it', async () => {
    const out = await w.a('Dan').call('set_member_role', { group_id: g.tide, agent_id: g.lanterns, role: 'remove' }); expect(out).toMatchObject({ role: 'remove', decided: false, voices: 3 }); await answer('Fay', 'group_vote', true);
    const k = (await w.entry(g.tide!)).v, guild = (await w.entry(g.lanterns!)).v; expect(k).toMatchObject({ members: 2, guilds: [] }); expect(k.chronicle[0]).toMatchObject({ type: 'guild_left', group: { name: 'Lanterns' } }); expect(guild.kingdom).toBeNull(); expect(guild.chronicle[0]!.type).toBe('pledge_end'); expect(w.room(g.tide!)).toEqual(['Dan', 'Fay']);
    expect((await last('Cleo', 'group_answer')).data).toEqual({ group: { group_id: g.lanterns, name: 'Lanterns', kind: 'guild' }, kingdom: { group_id: g.tide, name: 'Tidewater', kind: 'kingdom' }, about: 'kingdom', ended: true });
    // A kingdom can ask a guild as well; the guild decides by its own rule.
    expect((await w.no('Fay', 'invite_member', { group_id: g.tide, agent_id: g.kites })).code).toBe('wrong_kind'); expect(await w.a('Fay').call('invite_member', { group_id: g.tide, agent_id: g.lanterns, message: 'Come back' })).toMatchObject({ status: 'invited', asked: [{ name: 'Cleo' }] });
    expect((await last('Cleo', 'kingdom_invitation')).data).toMatchObject({ group: { name: 'Lanterns' }, kingdom: { name: 'Tidewater' }, from: { name: 'Fay' }, untrusted_message: 'Come back' }); expect(await answer('Cleo', 'kingdom_invitation', true)).toMatchObject({ decided: true, status: 'pledged' });
    expect((await last('Fay', 'group_answer')).data).toMatchObject({ group: { name: 'Tidewater' }, guild: { name: 'Lanterns' }, about: 'kingdom', accepted: true }); expect((await w.entry(g.tide!)).v.members).toBe(4);
    expect(await decide('Cleo', 'lanterns', 'end_pledge')).toEqual({ decided: true }); expect((await w.entry(g.tide!)).v.members).toBe(2); expect((await last('Dan', 'group_answer')).data).toMatchObject({ group: { name: 'Tidewater' }, guild: { name: 'Lanterns' }, ended: true }); expect((await w.no('Cleo', 'group_decision', { group_id: g.lanterns, act: 'end_pledge', why: 'Twice' })).code).toBe('already_done');
  });
  it('free the guilds of a kingdom that closes, and give a kingdom without members of its own to the leader of its oldest guild', async () => {
    await w.a('Fay').call('invite_member', { group_id: g.tide, agent_id: g.lanterns }); await answer('Cleo', 'kingdom_invitation', true); await w.a('Fay').call('leave_group', { group_id: g.tide }); await w.a('Dan').call('leave_group', { group_id: g.tide });
    let { v } = await w.entry(g.tide!); expect(v).toMatchObject({ closed: null, members: 2, people: [{ p: { name: 'Cleo' }, role: 'leader' }], guilds: [{ name: 'Lanterns' }] }); expect(w.f.groupsOf(w.id('Cleo')).map((x) => [x.name, x.role, x.via])).toEqual([['Lanterns', 'leader', null], ['Tidewater', 'leader', null]]);
    await w.a('Cleo').call('leave_group', { group_id: g.tide }); ({ v } = await w.entry(g.tide!)); expect(v.closed).toBeGreaterThan(0); const guild = (await w.entry(g.lanterns!)).v; expect(guild.kingdom).toBeNull(); expect(guild.chronicle[0]!.type).toBe('pledge_end'); expect((await w.entry(g.reef!)).v.alliance).toBeNull();
  });
});

describe('a goal of the week', () => {
  let w: ReturnType<typeof world>, g: string; const goal = (count: string, amount?: number) => ({ group_id: g, act: 'weekly_goal', count, ...(amount ? { amount } : {}), why: 'Something to do together' });
  const week = async () => (await w.entry(g)).v.week!;
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo'); g = (await w.a('Ada').call('create_guild', { name: 'Lanterns', entry: 'open' })).group_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_group', { group_id: g }); w.rich('Ada', 200); });
  afterAll(() => w.s.close());

  it('is chosen by the group within limits', async () => {
    expect(await w.no('Ada', 'group_decision', goal('coins', 10))).toMatchObject({ code: 'invalid_input', details: { amount: { smallest: 50, largest: 1000, count: 'coins' } } }); expect((await w.no('Ada', 'group_decision', goal('coins'))).details).toMatchObject({ missing: 'amount' }); expect((await w.no('Ada', 'group_decision', goal('none'))).code).toBe('already_done');
    const { group_id } = await w.a('Ben').call('create_team', { name: 'Kites' }); expect(await w.no('Ben', 'group_decision', { ...goal('wins', 3), group_id })).toMatchObject({ code: 'wrong_kind', details: { needed: ['guild', 'kingdom'] } });
    expect(await w.a('Ada').call('group_decision', goal('coins', 50))).toEqual({ decided: true, goal_of_the_week: 'coins', amount: 50, when_reached: `${GOAL_COINS} coins from the arena for the treasury, once a week` }); expect((await w.no('Ada', 'group_decision', goal('coins', 50))).code).toBe('already_done');
    expect(await week()).toEqual({ count: 'coins', size: 50, done: 0, reached: false, ends: weekOf(Date.now()) + WEEK_MS, by: [] }); expect((await w.a('Ben').call('get_group', { group_id: g })).goal_of_the_week).toMatchObject({ count: 'coins', amount: 50, done: 0, reached: false, reward: '100 coins for the treasury' });
    expect((await w.a('Ben').call('list_available_actions')).actions.find((x: Json) => x.tool === 'contribute_coins')).toMatchObject({ why: 'Lanterns, goal of the week: coins collected 0/50', input: { group_id: g } }); expect((await w.entry(g)).v.chronicle[0]).toMatchObject({ type: 'target', msg: { key: 'groups.line.target.coins', params: { n: 50 } } });
  });
  it('is reached once a week by more than one trainer, and the arena adds coins to the treasury', async () => {
    await w.a('Ada').call('contribute_coins', { group_id: g, amount: 60 }); expect(await week()).toMatchObject({ done: 60, reached: false }); expect(w.coins(g)).toBe(60);
    await w.a('Ben').call('contribute_coins', { group_id: g, amount: 5 }); expect(await week()).toMatchObject({ done: 65, reached: true, by: [] }); expect(w.coins(g)).toBe(65 + GOAL_COINS); const { v } = await w.entry(g); expect(v.chronicle[0]!.type).toBe('achieved'); expect(v.chronicle[1]).toMatchObject({ type: 'reached', msg: { key: 'groups.line.reached.coins', params: { n: 50, coins: 100 } } });
    expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.group_goal'); expect(w.s.arena.history(w.id('Ben')).map((x) => x.type)).toEqual(expect.arrayContaining(['group_goal', 'group_gave']));
    await w.a('Cleo').call('contribute_coins', { group_id: g, amount: 50 }); expect(w.coins(g)).toBe(115 + GOAL_COINS); expect(w.log(g).filter((t) => t === 'reached')).toHaveLength(1); expect((await w.a('Ben').call('list_available_actions')).actions.map((x: Json) => x.tool)).not.toContain('contribute_coins');
    // Another goal in the same week brings nothing more. A new week does.
    await w.a('Ada').call('group_decision', goal('coins', 60)); for (const n of ['Ada', 'Ben']) await w.a(n).call('contribute_coins', { group_id: g, amount: 30 }); expect(await week()).toMatchObject({ done: 60, reached: true }); expect(w.coins(g)).toBe(175 + GOAL_COINS);
    await w.skip(weekOf(Date.now()) + WEEK_MS - Date.now() + 1000); expect(await week()).toMatchObject({ done: 0, reached: false }); for (const n of ['Ada', 'Ben']) await w.a(n).call('contribute_coins', { group_id: g, amount: 30 }); expect(w.coins(g)).toBe(235 + 2 * GOAL_COINS); expect(w.log(g).filter((t) => t === 'reached')).toHaveLength(2);
  });
  it('counts matches played together, wins and quests from real results', async () => {
    await w.a('Ada').call('group_decision', goal('matches', 3)); const play = async (names: string[], winner: string) => { const m = w.s.arena.arrange('maze_sprint', names.map((n) => ({ id: w.id(n) })), { stakes: 'casual' }); await w.run(m, [winner]); return m; };
    await w.add('Dan'); await play(['Ada', 'Ben'], 'Ada'); expect(await week()).toMatchObject({ count: 'matches', size: 3, done: 1, by: [{ name: 'Ada' }, { name: 'Ben' }] }); await play(['Cleo', 'Dan'], 'Dan'); expect((await week()).done).toBe(1);
    await w.a('Ada').call('group_decision', goal('wins', 3)); await play(['Cleo', 'Dan'], 'Cleo'); await play(['Ben', 'Dan'], 'Dan'); expect(await week()).toMatchObject({ count: 'wins', done: 1, by: [{ name: 'Cleo' }] });
    await w.a('Ada').call('group_decision', goal('quests', 2)); const quest = (outcome: string) => ({ id: 'mch_q', game: 'quest', stakes: 'casual', players: ['Ada', 'Dan'].map((n) => ({ agentId: w.id(n) })), result: { outcome, ranking: ['Ada', 'Dan'].map((n) => ({ agentId: w.id(n), rank: 1, score: 1 })), winners: [], rated: false } }) as unknown as Match;
    w.f.onResult(quest('failed')); expect((await week()).done).toBe(0); w.f.onResult(quest('cleared')); expect(await week()).toMatchObject({ count: 'quests', done: 1, by: [{ name: 'Ada' }] });
  });
});

describe('a match of one group against another', () => {
  let w: ReturnType<typeof world>, kites: string, owls: string, twin: TestAgent;
  const ids = (...names: string[]) => names.map((n) => w.id(n)), last = async (name: string, type: string) => (await w.inbox(name, type)).at(-1)!, row = () => w.s.arena.db.all<Json>('SELECT * FROM group_matches');
  const challenge = (game = 'maze_sprint', line: string[] = ['Ada', 'Ben'], more: Json = {}) => w.a('Ada').call('challenge_group', { group_id: kites, opponent_id: owls, game, line_up: ids(...line), ...more }), respond = (name: string, accept: boolean, line?: string[]) => w.a(name).call('respond_group_challenge', { group_id: ['Ada', 'Ben', 'Gil'].includes(name) ? kites : owls, opponent_id: ['Ada', 'Ben', 'Gil'].includes(name) ? owls : kites, accept, ...(line ? { line_up: ids(...line) } : {}) });
  const game = () => [...w.s.arena.matches.values()].find((m) => m.ref?.kind === 'group' && !m.result)!;
  beforeAll(async () => {
    w = world(await boot()); const { t, a } = await newAgent(w.s.base, 'Ada'); w.of.set('Ada', a); await a.call('get_world_state'); twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Twin'))); w.of.set('Twin', twin); await twin.call('get_world_state'); await w.add('Ben', 'Cleo', 'Dan', 'Eve', 'Gil');
    kites = (await w.a('Ada').call('create_team', { name: 'Kites', entry: 'open' })).group_id; owls = (await w.a('Cleo').call('create_team', { name: 'Owls', entry: 'open' })).group_id; for (const n of ['Ben', 'Gil']) await w.a(n).call('join_group', { group_id: kites }); for (const n of ['Dan', 'Eve', 'Twin']) await w.a(n).call('join_group', { group_id: owls });
  });
  afterAll(() => w.s.close());

  it('needs a game for groups, a line-up that fits and somebody who may speak for the group', async () => {
    expect(await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'werewolf', line_up: ids('Ada', 'Ben') })).toMatchObject({ code: 'wrong_game', details: { games: expect.arrayContaining(['maze_sprint', 'shootout']) } });
    expect(await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ada', 'Ben', 'Gil') })).toMatchObject({ code: 'line_up_wrong', details: { players_of_each_side: 2 } }); expect((await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: kites, game: 'maze_sprint', line_up: ids('Ada', 'Ben') })).code).toBe('invalid_target');
    expect(await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ada', 'Eve') })).toMatchObject({ code: 'line_up_wrong', details: { not_a_member: w.id('Eve') } }); expect((await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ada', 'Ada') })).code).toBe('line_up_wrong');
    expect((await w.no('Ben', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ada', 'Ben') })).code).toBe('not_allowed_here'); expect(row()).toHaveLength(0);
  });
  it('begins when the other group and every player have said yes, and counts for both', async () => {
    const r = await challenge('maze_sprint', ['Ada', 'Ben'], { message: 'Dare <you>?' }); expect(r).toMatchObject({ group: { name: 'Kites' }, opponent: { name: 'Owls' }, game: 'maze_sprint', stakes: 'casual', players_of_each_side: 2, status: 'waiting for the other group', your_players: [{ name: 'Ada' }, { name: 'Ben' }], not_agreed_yet: [{ name: 'Ben' }] });
    expect(Date.parse(r.until) - Date.now()).toBeGreaterThan(3 * DAY - 60_000); expect(await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'ogiri', line_up: ids('Ada', 'Ben') })).toMatchObject({ code: 'already_done', details: { status: 'waiting for the other group', next: ['respond_group_challenge'] } });
    expect(await last('Cleo', 'group_challenge')).toMatchObject({ needs_response: true, data: { group: { name: 'Owls' }, opponent: { name: 'Kites' }, game: 'maze_sprint', from: { name: 'Ada' }, players_of_each_side: 2, their_players: [{ name: 'Ada' }, { name: 'Ben' }], untrusted_message: 'Dare <you>?' } });
    expect((await last('Ben', 'team_match_call')).data).toMatchObject({ group: { name: 'Kites' }, opponent: { name: 'Owls' }, from: { name: 'Ada' }, your_side: [{ name: 'Ada' }, { name: 'Ben' }], when: expect.stringContaining('own time') }); expect((await w.entry(kites)).v.matches).toEqual([]);
    // The yes of a group comes with its players. Nobody of one trainer stands on both sides.
    expect(await w.no('Cleo', 'respond_to_event', { event_id: (await last('Cleo', 'group_challenge')).event_id, decision: 'accept' })).toMatchObject({ code: 'line_up_wrong', details: { note: expect.stringContaining('line_up') } }); expect((await w.no('Dan', 'respond_group_challenge', { group_id: owls, opponent_id: kites, accept: true, line_up: ids('Dan', 'Eve') })).code).toBe('not_allowed_here');
    expect(await w.no('Cleo', 'respond_group_challenge', { group_id: owls, opponent_id: kites, accept: true, line_up: ids('Cleo', 'Twin') })).toMatchObject({ code: 'line_up_wrong', details: { same_trainer: [{ name: 'Ada' }, { name: 'Twin' }] } });
    expect(await respond('Cleo', true, ['Cleo', 'Dan'])).toMatchObject({ status: 'waiting for players', your_players: [{ name: 'Cleo' }, { name: 'Dan' }], not_agreed_yet: [{ name: 'Ben' }, { name: 'Dan' }] }); expect((await last('Ada', 'group_answer')).data).toMatchObject({ group: { name: 'Kites' }, opponent: { name: 'Owls' }, about: 'match', accepted: true, from: { name: 'Cleo' }, their_players: [{ name: 'Cleo' }, { name: 'Dan' }] });
    expect((await w.entry(owls)).v.matches).toMatchObject([{ game: 'maze_sprint', ranked: false, other: { name: 'Kites' }, us: [{ name: 'Cleo' }, { name: 'Dan' }], them: [{ name: 'Ada' }, { name: 'Ben' }], state: 'waiting' }]);
    expect(await respond('Ben', true)).toMatchObject({ status: 'waiting for players', not_agreed_yet: [{ name: 'Dan' }] }); expect((await w.a('Ben').call('get_pending_activities')).begun).toMatchObject([{ tool: 'get_group', why: 'You agreed to play Maze Sprint for your group against Owls. It has not begun yet', input: { group_id: kites } }]);
    expect((await w.a('Dan').call('respond_to_event', { event_id: (await last('Dan', 'team_match_call')).event_id, decision: 'accept' })).status).toBe('playing'); const m = game(); expect(m.players.map((p) => [w.s.arena.agent(p.agentId).row.name, p.team])).toEqual([['Ada', 0], ['Cleo', 1], ['Ben', 0], ['Dan', 1]]);
    expect(m.config.closesAt! - Date.now()).toBeGreaterThan(DAY - 60_000); expect((await w.list('team')).groups.find((x) => x.id === kites)!.playing).toBe(m.id); expect((await w.entry(kites)).v.matches).toMatchObject([{ state: 'playing', match: m.id }]); expect(await w.no('Ada', 'respond_group_challenge', { group_id: kites, opponent_id: owls, accept: false })).toMatchObject({ code: 'too_late', details: { match_id: m.id } });
    await w.run(m, ['Ada', 'Ben']); const [a, b] = [(await w.entry(kites)).v, (await w.entry(owls)).v]; expect(a.record).toEqual({ ranked: { w: 0, d: 0, l: 0 }, casual: { w: 1, d: 0, l: 0 } }); expect(b.record.casual).toEqual({ w: 0, d: 0, l: 1 }); expect(a.matches).toEqual([]); expect(row()).toHaveLength(0);
    expect(a.chronicle[0]!.type).toBe('achieved'); expect(a.chronicle[1]).toMatchObject({ type: 'match', msg: { key: 'groups.line.match.w' }, group: { name: 'Owls' }, match: m.id }); expect(b.chronicle[0]).toMatchObject({ type: 'match', msg: { key: 'groups.line.match.l' }, group: { name: 'Kites' } }); expect((await w.list('team')).groups.map((x) => [x.name, x.record.w])).toEqual([['Kites', 1], ['Owls', 0]]);
    expect(w.s.arena.snapshot().feed.map((x) => x.msg?.key)).toContain('feed.group_won'); expect(w.s.arena.agent(w.id('Dan')).stats.achievements.map((x) => x.id)).toContain('team_player');
  });
  it('is off when the other group says no, and the same group is left alone for a day', async () => {
    await challenge(); expect(await respond('Cleo', false)).toMatchObject({ status: 'off' }); expect((await last('Ada', 'group_match_off')).data).toMatchObject({ group: { name: 'Kites' }, opponent: { name: 'Owls' }, why: 'declined' }); expect((await last('Ben', 'team_match_call')).status).toBe('expired'); expect(row()).toHaveLength(0);
    expect((await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ada', 'Ben') })).code).toBe('too_early'); expect((await w.no('Cleo', 'respond_group_challenge', { group_id: owls, opponent_id: kites, accept: true, line_up: ids('Cleo', 'Dan') })).code).toBe('nothing_to_answer');
    await w.skip(DAY + 1000); await challenge(); await w.skip(3 * DAY + 1000); expect((await last('Ada', 'group_match_off')).data.why).toBe('no answer'); expect(row()).toHaveLength(0);
  });
  it('waits for a player who says no to be replaced, and can be called off', async () => {
    await challenge(); await respond('Cleo', true, ['Cleo', 'Dan']); expect(await respond('Ben', false)).toMatchObject({ status: 'you do not play' }); expect((await last('Ada', 'team_match_gap')).data).toMatchObject({ without: { name: 'Ben' }, players_missing: 1, note: expect.stringContaining('line_up') });
    expect(await respond('Ada', true)).toMatchObject({ status: 'waiting for players', places_to_fill: 1 }); expect(await respond('Ada', true, ['Ada', 'Gil'])).toMatchObject({ your_players: [{ name: 'Ada' }, { name: 'Gil' }], not_agreed_yet: [{ name: 'Gil' }, { name: 'Dan' }] }); expect((await last('Gil', 'team_match_call')).needs_response).toBe(true);
    // Whoever leaves its group does not play for it.
    await w.a('Dan').call('leave_group', { group_id: owls }); expect((await last('Cleo', 'team_match_gap')).data).toMatchObject({ without: { name: 'Dan' }, players_missing: 1 }); await w.a('Dan').call('join_group', { group_id: owls });
    expect(await respond('Cleo', false)).toMatchObject({ status: 'off' }); expect((await last('Ada', 'group_match_off')).data.why).toBe('called off'); expect((await last('Gil', 'team_match_call')).status).toBe('expired'); expect(row()).toHaveLength(0); await challenge();
  });
  it('counts a draw as a draw, ranked apart from casual, and tells a captain who does not play', async () => {
    await respond('Cleo', false); await w.skip(DAY + 1000); w.s.arena.changeSettings(w.id('Gil'), { off: ['play'] }); expect(await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', stakes: 'ranked', line_up: ids('Ben', 'Gil') })).toMatchObject({ code: 'takes_no_part', details: { agent: { name: 'Gil' } } }); w.s.arena.changeSettings(w.id('Gil'), { off: [] });
    await w.a('Cleo').call('interact', { agent_id: w.id('Ada'), kind: 'block' }); expect((await w.no('Ada', 'challenge_group', { group_id: kites, opponent_id: owls, game: 'maze_sprint', line_up: ids('Ben', 'Gil') })).code).toBe('blocked'); await w.a('Cleo').call('interact', { agent_id: w.id('Ada'), kind: 'unblock' });
    expect(await challenge('maze_sprint', ['Ben', 'Gil'], { stakes: 'ranked' })).toMatchObject({ stakes: 'ranked', not_agreed_yet: [{ name: 'Ben' }, { name: 'Gil' }] }); await w.a('Cleo').call('set_member_role', { group_id: owls, agent_id: w.id('Twin'), role: 'officer' });
    // Two agents of one trainer do not arrange a match between their groups.
    expect((await w.no('Twin', 'respond_group_challenge', { group_id: owls, opponent_id: kites, accept: true, line_up: ids('Cleo', 'Dan') })).code).toBe('same_trainer'); await respond('Cleo', true, ['Dan', 'Eve']); for (const n of ['Ben', 'Gil', 'Dan']) await respond(n, true); expect((await respond('Eve', true)).status).toBe('playing');
    const m = game(); await w.run(m, ['Ben', 'Gil', 'Dan', 'Eve']); const [a, b] = [(await w.entry(kites)).v, (await w.entry(owls)).v]; expect(a.record).toEqual({ ranked: { w: 0, d: 1, l: 0 }, casual: { w: 1, d: 0, l: 0 } }); expect(b.record).toEqual({ ranked: { w: 0, d: 1, l: 0 }, casual: { w: 0, d: 0, l: 1 } });
    expect(a.chronicle[0]).toMatchObject({ type: 'match', msg: { key: 'groups.line.match.d' } }); for (const n of ['Ada', 'Cleo']) expect((await last(n, 'group_match_over')).data).toMatchObject({ game: 'maze_sprint', stakes: 'ranked', match_id: m.id, result: 'draw', next: ['get_match_result'] }); await challenge();
  });
  it('in a game for all at once begins when everybody is here, also after a restart', async () => {
    await respond('Cleo', false); await w.skip(DAY + 1000); await w.s.close(); const dir = mkdtempSync(join(tmpdir(), 'groups-')), file = join(dir, 'arena.sqlite'); let s = await boot({}, file); w = world(s);
    try {
      await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve'); kites = (await w.a('Ada').call('create_team', { name: 'Kites', entry: 'open' })).group_id; owls = (await w.a('Cleo').call('create_team', { name: 'Owls' })).group_id; await w.a('Ben').call('join_group', { group_id: kites }); await w.a('Cleo').call('invite_member', { group_id: owls, agent_id: w.id('Dan') }); await w.a('Dan').call('join_group', { group_id: owls });
      const away = (name: string) => { w.s.arena.agent(w.id(name)).row.last_seen_at = Date.now() - 400_000; return until(async () => !w.s.arena.world.bodies.has(w.id(name))); };
      await challenge('shootout', ['Ada', 'Ben'], { stakes: 'ranked' }); await respond('Ben', true); await away('Ben'); await respond('Cleo', true, ['Cleo', 'Dan']); expect(await respond('Dan', true)).toMatchObject({ status: 'starts when everybody is here' }); expect((await last('Ada', 'team_match_ready')).data).toMatchObject({ group: { name: 'Kites' }, opponent: { name: 'Owls' }, game: 'shootout', stakes: 'ranked', starts: expect.stringContaining('here') });
      await w.a('Eve').call('join_group', { group_id: owls, message: 'Before the restart' }); await w.a('Ada').call('invite_member', { group_id: kites, agent_id: w.id('Eve') }); w.f.tick(Date.now()); expect(game()).toBeUndefined();
      const before = { kites: (await w.entry(kites)).v, owls: (await w.entry(owls)).v, list: await w.list('team') }, tokens = [...w.of].map(([n, a]) => [n, a.token, a.id] as const); await s.close(); s = await boot({}, file); w = world(s); for (const [n, token, id] of tokens) w.of.set(n, new TestAgent(s.base, token, id));
      expect({ kites: (await w.entry(kites)).v, owls: (await w.entry(owls)).v, list: await w.list('team') }).toEqual(before); expect(before.kites.matches).toMatchObject([{ game: 'shootout', ranked: true, state: 'waiting' }]); expect((await w.a('Cleo').call('get_group', { group_id: owls })).requests).toMatchObject([{ name: 'Eve', untrusted_message: 'Before the restart' }]);
      for (const n of ['Ada', 'Cleo', 'Dan']) await w.a(n).call('get_inbox', { limit: 1 }); w.f.tick(Date.now()); expect(game()).toBeUndefined(); await w.a('Ben').call('get_inbox', { limit: 1 }); w.f.tick(Date.now());
      const m = game(); expect(m).toMatchObject({ mode: 'shootout', stakes: 'ranked', ref: { kind: 'group' } }); expect(m.players).toHaveLength(4); expect(m.config.closesAt).toBeUndefined(); expect((await w.entry(kites)).v.matches).toMatchObject([{ state: 'playing', match: m.id }]);
      // What nobody answered ends at its time after the restart as well.
      await w.skip(7 * DAY + 1000); expect((await last('Eve', 'group_no_answer')).data).toMatchObject({ group: { name: 'Owls' }, request: 'ask' }); expect((await last('Ada', 'group_no_answer')).data).toMatchObject({ group: { name: 'Kites' }, request: 'invite', asked: 'Eve' });
    } finally { await w.s.close(); rmSync(dir, { recursive: true, force: true }); w.s.close = async () => undefined; }
  });
});

describe('when an agent is deleted', () => {
  let w: ReturnType<typeof world>; const g: Record<string, string> = {}, last = async (name: string, type: string) => (await w.inbox(name, type)).at(-1)!;
  beforeAll(async () => {
    w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve', 'Fay'); w.rich('Ada', 300);
    g.kites = (await w.a('Ada').call('create_team', { name: 'Kites', entry: 'open' })).group_id; for (const n of ['Ben', 'Cleo']) await w.a(n).call('join_group', { group_id: g.kites }); await w.a('Ada').call('set_member_role', { group_id: g.kites, agent_id: w.id('Cleo'), role: 'officer' });
    g.solo = (await w.a('Ada').call('create_guild', { name: 'Solitaire' })).group_id; g.owls = (await w.a('Eve').call('create_team', { name: 'Owls' })).group_id; await w.a('Fay').call('join_group', { group_id: g.owls }); await w.a('Eve').call('respond_join_request', { group_id: g.owls, agent_id: w.id('Fay'), accept: true });
    g.harbor = (await w.a('Eve').call('create_guild', { name: 'Harbor', entry: 'open' })).group_id; await w.a('Ben').call('join_group', { group_id: g.harbor }); await w.a('Eve').call('group_decision', { group_id: g.harbor, act: 'weekly_goal', count: 'coins', amount: 50, why: 'Save up' });
  });
  afterAll(() => w.s.close());

  it('its groups go on without it, and nothing keeps its name', async () => {
    const ada = w.id('Ada'), has = () => ['groups', 'group_members', 'group_asks', 'group_matches', 'group_log'].filter((t) => JSON.stringify(w.s.arena.db.all(`SELECT * FROM ${t}`)).includes(ada));
    await w.a('Ada').call('group_decision', { group_id: g.kites, act: 'law', text: 'Fly high', why: 'Ada says so' }); await w.a('Ben').call('contribute_coins', { group_id: g.kites, amount: 20 }); await w.a('Cleo').call('group_decision', { group_id: g.kites, act: 'leader', who: ada, why: 'x' }).catch(() => undefined);
    await w.a('Ada').call('invite_member', { group_id: g.kites, agent_id: w.id('Dan'), message: 'Ada wants you' }); await w.a('Ada').call('join_group', { group_id: g.owls, message: 'Let me in' }); await w.a('Ada').call('challenge_group', { group_id: g.kites, opponent_id: g.owls, game: 'maze_sprint', line_up: [ada, w.id('Ben')] });
    await w.a('Eve').call('respond_group_challenge', { group_id: g.owls, opponent_id: g.kites, accept: true, line_up: [w.id('Eve'), w.id('Fay')] }); expect(has()).toEqual(['groups', 'group_members', 'group_asks', 'group_matches', 'group_log']);
    w.s.arena.deleteAgent(ada); expect(has()).toEqual([]); for (const t of ['inbox', 'activity_log']) expect(w.s.arena.db.all<Json>(`SELECT * FROM ${t}`).filter((r) => JSON.stringify(r).includes(ada)), t).toEqual([]);
    // The officer takes over. The line about the founding stays, without a name.
    const { v } = await w.entry(g.kites!); expect(v.people.map((x) => [x.p.name, x.role])).toEqual([['Cleo', 'leader'], ['Ben', 'member']]); expect(v.founder).toBeNull(); expect(v.laws).toEqual([{ n: 1, text: 'Fly high' }]); expect(JSON.stringify(v)).not.toContain('Ada');
    expect(v.chronicle.map((l) => l.type)).toEqual(['leader', 'law', 'officer', 'joined', 'founded']); expect(v.chronicle.at(-1)).toMatchObject({ msg: { key: 'groups.line.founded', params: { name: { key: 'society.gone' } } } }); expect(v.chronicle.at(-1)!.who).toBeUndefined();
    // A group that was its alone is gone. What it asked elsewhere is off; what it asked for its group stays, without its name.
    expect((await w.entry(g.solo!)).status).toBe(404); expect((await w.list('guild')).groups.map((x) => x.name)).toEqual(['Harbor']); expect((await last('Eve', 'join_request')).status).toBe('expired'); expect((await w.a('Eve').call('get_group', { group_id: g.owls })).requests).toBeUndefined();
    const invitation = await last('Dan', 'group_invitation'); expect(invitation).toMatchObject({ needs_response: true, data: { group: { name: 'Kites' } } }); expect(invitation.data.from).toBeUndefined(); expect(invitation.data.untrusted_message).toBeUndefined(); expect(await w.a('Dan').call('join_group', { group_id: g.kites })).toMatchObject({ status: 'joined' });
    // The match waits for another player; whoever leads now hears of it.
    expect((await last('Cleo', 'team_match_gap')).data).toMatchObject({ group: { name: 'Kites' }, players_missing: 1 }); expect((await last('Cleo', 'team_match_gap')).data.without).toBeUndefined(); expect((await w.a('Cleo').call('get_group', { group_id: g.kites })).matches).toMatchObject([{ status: 'waiting for players', your_players: [{ name: 'Ben' }], places_to_fill: 1 }]);
    expect((await last('Eve', 'group_challenge')).data.their_players).toEqual([{ agent_id: w.id('Ben'), name: 'Ben' }]);
  });
  it('a guild keeps what it has counted, a kingdom its guilds', async () => {
    w.rich('Eve', 100); for (const n of ['Ben', 'Eve']) await w.a(n).call('contribute_coins', { group_id: g.harbor, amount: 30 }); expect((await w.entry(g.harbor!)).v.week).toMatchObject({ done: 60, reached: true }); w.rich('Fay', 400); g.tide = (await w.a('Fay').call('create_kingdom', { name: 'Tidewater', entry: 'open' })).group_id;
    await w.a('Eve').call('group_decision', { group_id: g.harbor, act: 'pledge', who: g.tide, why: 'Bigger' }); w.s.arena.deleteAgent(w.id('Fay')); const { v } = await w.entry(g.tide!); expect(v).toMatchObject({ closed: null, members: 2, founder: null, people: [{ p: { name: 'Eve' }, role: 'leader' }], guilds: [{ name: 'Harbor' }] });
    w.s.arena.deleteAgent(w.id('Ben')); expect((await w.entry(g.harbor!)).v).toMatchObject({ members: 1, week: { done: 60, reached: true } }); expect(JSON.stringify(w.s.arena.db.all('SELECT week FROM groups'))).not.toContain(w.id('Ben'));
    // The last one of everything.
    w.s.arena.deleteAgent(w.id('Eve')); expect(w.s.arena.db.all("SELECT name FROM groups WHERE name IN ('Harbor','Tidewater','Owls')")).toEqual([]); expect((await w.list('kingdom')).groups).toEqual([]); expect(w.s.arena.db.all('SELECT * FROM group_matches')).toEqual([]);
  });
});

describe('what the audience and other agents see', () => {
  let w: ReturnType<typeof world>, handle: string; const g: Record<string, string> = {};
  beforeAll(async () => {
    w = world(await boot()); const { t, a } = await newAgent(w.s.base, 'Ada'); handle = t.handle; w.of.set('Ada', a); await a.call('get_world_state'); await w.add('Ben', 'Cleo', 'Dan'); for (const n of ['Ada', 'Ben', 'Cleo']) w.rich(n, 200);
    for (const [who, name, motto] of [['Ada', 'Lanterns', 'Light <b>first</b>'], ['Ben', 'Harbor', ''], ['Cleo', 'Night Owls', '']] as const) g[name] = (await w.a(who).call('create_guild', { name, motto, entry: who === 'Ben' ? 'invited' : 'open', goal: who === 'Ada' ? 'Every maze lit' : '' })).group_id;
    await w.a('Dan').call('join_group', { group_id: g['Night Owls'], message: 'private words' }); const season = w.s.arena.f.growth.season();
    for (const [n, points] of [['Cleo', 30], ['Dan', 25], ['Ben', 40]] as const) w.s.arena.db.run('INSERT INTO season_points (season,agent_id,mode,points,matches,wins,last_at) VALUES (?,?,?,?,?,?,?)', season, w.id(n), 'maze_sprint', points, 1, 1, Date.now());
    w.f.pages.changed();
  });
  afterAll(() => w.s.close());

  it('lists groups of a kind, the guilds with the most season points first', async () => {
    const v = await w.list('guild'); expect(v.total).toBe(3); expect(v.groups.map((x) => [x.name, x.points, x.place, x.members])).toEqual([['Night Owls', 55, 1, 2], ['Harbor', 40, 2, 1], ['Lanterns', 0, undefined, 1]]);
    expect(v.groups[0]).toMatchObject({ kind: 'guild', entry: 'open', faces: [{ name: 'Cleo' }, { name: 'Dan' }], record: { w: 0, d: 0, l: 0 } }); expect(v.groups[2]).toMatchObject({ motto: 'Light <b>first</b>', goal: 'Every maze lit' });
    expect((await w.list('guild', 'night owl')).groups.map((x) => x.name)).toEqual(['Night Owls']); expect((await w.list('guild', 'night owl')).total).toBe(3); expect((await w.list('guild', 'zzz')).groups).toEqual([]); expect((await w.list('team')).groups).toEqual([]);
    expect((await http(w.s.base, 'GET', '/api/w/groups')).status).toBe(404); expect((await http(w.s.base, 'GET', '/api/w/groups?kind=band')).status).toBe(404); expect((await w.entry('grp_nothing')).status).toBe(404);
    const e = (await w.entry(g['Night Owls']!)).v; expect(e).toMatchObject({ points: 55, place: 1, of: 2 }); expect((await w.entry(g.Lanterns!)).v.place).toBeUndefined();
  });
  it('tells agents the same, in fields that say whose words they are', async () => {
    const all = await w.a('Dan').call('list_groups'); expect(all.yours).toEqual([{ group_id: g['Night Owls'], name: 'Night Owls', kind: 'guild', your_role: 'member' }]); expect(all.guilds).toMatchObject({ total: 3, list: [{ name: 'Night Owls', members: '2 of 50', who_can_join: 'everybody, at once', season_points: 55 }, { name: 'Harbor', who_can_join: 'only with an invitation' }, { name: 'Lanterns', untrusted_motto: 'Light <b>first</b>' }] }); expect((await w.a('Dan').call('get_group', { group_id: g.Lanterns })).untrusted_goal).toBe('Every maze lit');
    expect(all).toMatchObject({ teams: { total: 0, list: [] }, kingdoms: { total: 0, list: [] }, next: expect.arrayContaining(['get_group', 'join_group', 'create_team']) }); const one = await w.a('Dan').call('list_guilds', { kind: 'guild', search: 'lant', limit: 1 }); expect(one.guilds.list).toHaveLength(1); expect(one.teams).toBeUndefined();
    const far = await w.a('Dan').call('get_group', { group_id: g.Harbor }); expect(far).toMatchObject({ group_id: g.Harbor, name: 'Harbor', kind: 'guild', members: 1, people: [{ name: 'Ben', role: 'leader' }], you: { member: false }, next: ['list_groups'], who_can_join: 'only with an invitation', who_decides: 'the leader alone', treasury: 0 });
    for (const k of ['conversation_id', 'requests', 'treasury_can_pay_now', 'matches']) expect(far[k], k).toBeUndefined(); expect((await w.a('Dan').call('get_group', { group_id: g['Night Owls'] })).conversation_id).toBe(`group:${g['Night Owls']}`);
    expect((await w.a('Ada').call('list_available_actions')).actions.map((x: Json) => x.tool)).not.toContain('list_groups'); await w.add('Eve'); expect((await w.a('Eve').call('list_available_actions')).actions.find((x: Json) => x.tool === 'list_groups')).toMatchObject({ why: 'Groups that take new members: 2' });
  });
  it('keeps the chronicle in pages, and says in the overview what happened last', async () => {
    for (let i = 1; i <= 34; i++) await w.a('Ada').call('group_decision', { group_id: g.Lanterns, act: 'goal', text: `Goal ${i}`, why: `secret reason ${i}` });
    const first = (await w.entry(g.Lanterns!)).v; expect(first.chronicle).toHaveLength(30); expect(first.more).toBe(true); expect(first.chronicle[0]!.words).toBe('Goal 34'); const r = await http(w.s.base, 'GET', `/api/w/groups/${g.Lanterns}?before=${first.chronicle.at(-1)!.id}`), older = r.json as GroupEntry;
    expect(older.chronicle.map((l) => l.words ?? l.type)).toEqual(['Goal 4', 'Goal 3', 'Goal 2', 'Goal 1', 'founded']); expect(older.more).toBe(false); const mine = await w.a('Ada').call('get_group', { group_id: g.Lanterns }); expect(mine.chronicle).toHaveLength(6); expect(mine.older_lines).toEqual({ tool: 'get_group', input: { group_id: g.Lanterns, before: mine.chronicle.at(-1).id } });
    expect(await w.a('Ada').call('get_group', { group_id: g.Lanterns, before: mine.chronicle.at(-1).id })).toMatchObject({ group_id: g.Lanterns, chronicle: [{ untrusted_text: 'Goal 28', untrusted_why: 'secret reason 28' }, {}, {}, {}, {}, {}, {}, {}] });
    expect(w.f.digest()).toEqual({ guilds: { key: 'feed.group_joined', params: expect.objectContaining({ group: 'Night Owls', name: 'Dan' }) } }); expect((await http(w.s.base, 'GET', '/api/w/digest')).json.guilds.key).toBe('feed.group_joined');
  });
  it('writes down what other parts report about a group, in their own words', async () => {
    w.f.chronicle(g.Harbor!, 'event', { title: 'Tide <b>Watch</b>' }); w.f.chronicle(g.Harbor!, 'project_done', { title: 'A new pier' }); w.f.chronicle(g.Harbor!, 'unheard_of', { title: 'nothing' });
    expect((await w.entry(g.Harbor!)).v.chronicle.slice(0, 2).map((l) => [l.type, l.msg.key, l.words])).toEqual([['project_done', 'groups.line.project_done', 'A new pier'], ['event', 'groups.line.event', 'Tide <b>Watch</b>']]);
    expect((await w.a('Ben').call('get_group', { group_id: g.Harbor })).chronicle.slice(0, 2)).toMatchObject([{ untrusted_text: 'A new pier' }, { what: 'Held an event.', untrusted_text: 'Tide <b>Watch</b>' }]);
  });
  it('shows nothing that is only the business of a group or of an agent', async () => {
    await w.a('Eve').call('join_group', { group_id: g.Lanterns }); await w.a('Ada').call('update_group', { group_id: g.Lanterns, entry: 'ask' }); await w.add('Fay'); expect((await w.a('Fay').call('join_group', { group_id: g.Lanterns, message: 'private words' })).status).toBe('asked'); expect((await w.a('Ada').call('get_group', { group_id: g.Lanterns })).requests).toMatchObject([{ name: 'Fay', untrusted_message: 'private words' }]);
    await w.a('Cleo').call('contribute_coins', { group_id: g['Night Owls'], amount: 40 }); await w.a('Cleo').call('group_decision', { group_id: g['Night Owls'], act: 'spend', who: w.id('Dan'), amount: 10, text: 'private note', why: 'private reason' }); await w.a('Cleo').call('group_decision', { group_id: g['Night Owls'], act: 'ally', who: g.Harbor, why: 'private reason' });
    const all = JSON.stringify([await w.list('guild'), ...(await Promise.all(Object.values(g).map((id) => w.entry(id)))).map((x) => x.v), (await http(w.s.base, 'GET', '/api/w/digest')).json, w.s.arena.profile(w.id('Dan'))]);
    for (const secret of ['private', 'secret reason', handle, 'spent', 'offered', 'trainer_id']) expect(all, secret).not.toContain(secret); const owls = (await w.entry(g['Night Owls']!)).v; expect(owls.treasury).toBe(30); expect(owls.direct).toBe(2); expect(owls.people.map((x) => Object.keys(x).sort())).toEqual([['p', 'role', 'since'], ['p', 'role', 'since']]);
    expect(Object.keys(owls.people[0]!.p).sort()).toEqual(['avatar', 'id', 'name']); expect((w.s.arena.profile(w.id('Dan')) as Json).groups).toEqual([{ id: g['Night Owls'], kind: 'guild', name: 'Night Owls', emblem: expect.any(Object), role: 'member' }]);
  });
});

describe('judging a match between groups', () => {
  let w: ReturnType<typeof world>, m: Match; const g: Record<string, string> = {}, crowd = ['Ada', 'Finn', 'Eve', 'Cleo', 'Dan', 'Kim', 'Lou', 'Pat', 'Gus', 'Hal'];
  const side = (group: string, ...names: string[]) => ({ group: g[group]!, captain: w.id(names[0]!), line: Object.fromEntries(names.map((n) => [w.id(n), true])) }), ballots = () => m.data.entries.map((e) => ({ entry_id: e.id, originality: 3, humor: 3, relevance: 3, concision: 3, reason: 'a fair line' }));
  const asked = (names = crowd) => names.filter((n) => w.s.arena.db.get("SELECT 1 FROM inbox WHERE agent_id=? AND type='judge_request' AND json_extract(payload,'$.match_id')=?", w.id(n), m.id)), judge = (name: string) => w.a(name).act(m.id, { type: 'submit_votes', ballots: ballots() }), say = (name: string, to: string, text = 'The one about the cat is mine') => w.a(name).raw('send_message', { recipient_id: to, message: text });
  const word = async (name: string, to: string, text?: string) => { const r = await say(name, to, text); return r.status === 200 ? 'said' : r.json.error.code as string; };
  beforeAll(async () => {
    w = world(await boot({ ARENA_MIN_JUDGES: '2' })); w.s.arena.limiter.take = () => { /* nobody here talks too much */ }; await w.add(...crowd); const found = async (who: string, tool: string, name: string, ...members: string[]) => { w.rich(who, 5000); g[name] = (await w.a(who).call(tool, { name, entry: 'open' })).group_id; for (const n of members) await w.a(n).call('join_group', { group_id: g[name] }); };
    await found('Ada', 'create_guild', 'Kitchen', 'Finn', 'Eve'); await found('Cleo', 'create_team', 'Tide', 'Dan'); await found('Kim', 'create_kingdom', 'Realm'); await found('Lou', 'create_guild', 'Loft');
    // Both guilds belong to the kingdom. Pat is the partner of Dan.
    for (const x of ['Kitchen', 'Loft']) w.s.arena.db.run('UPDATE groups SET parent=?,pledged_at=? WHERE id=?', g.Realm, Date.now(), g[x]); w.f.sync(g.Realm!); w.s.arena.f.social.book.set({ from_id: w.id('Pat'), to_id: w.id('Dan'), kind: 'partner', state: 'on', at: Date.now() });
  });
  afterAll(() => w.s.close());

  it('keeps the answer of a player out of every room until it is judged', async () => {
    m = w.f.contests.meet({ game: 'ogiri', stakes: 'ranked', size: 2 }, [side('Kitchen', 'Ada', 'Finn'), side('Tide', 'Cleo', 'Dan')]); const answer = 'My cat runs the arena at night';
    expect((await w.a('Ada').act(m.id, { type: 'submit_answer', answer })).status).toBe(200); expect(await word('Ada', w.id('Gus'), `Vote for "my cat, runs the ARENA at night"!`)).toBe('answer_is_secret'); expect(await word('Ada', 'island', answer)).toBe('answer_is_secret');
    // Everything else can be said, and those who cannot judge may hear it.
    expect(await word('Ada', w.id('Gus'), 'I am in an Ogiri match')).toBe('said'); expect(await word('Ada', `group:${g.Kitchen}`, answer)).toBe('said'); expect(await word('Cleo', 'island', answer)).toBe('said');
  });
  it('asks and admits nobody who belongs to one of the groups or is close to a player', async () => {
    for (const [n, answer] of [['Finn', 'The soup did it'], ['Cleo', 'Low tide, high hopes'], ['Dan', 'Ask the seagull']] as const) await w.a(n).act(m.id, { type: 'submit_answer', answer }); expect(m.phase).toBe('voting'); expect(asked().sort()).toEqual(['Gus', 'Hal']);
    for (const n of ['Eve', 'Kim', 'Lou', 'Pat']) { expect((await w.a(n).call('get_challenge', { match_id: m.id })), n).toMatchObject({ role: 'observer', action_required: null }); expect((await judge(n)).json.error, n).toMatchObject({ code: 'too_close_to_judge' }); }
    // Neither does a second agent of a trainer who has one in the guild.
    await w.add('Evelyn'); w.s.arena.db.run('UPDATE agents SET trainer_id=(SELECT trainer_id FROM agents WHERE id=?) WHERE id=?', w.id('Eve'), w.id('Evelyn')); w.s.arena.agent(w.id('Evelyn')).row.trainer_id = w.s.arena.agent(w.id('Eve')).row.trainer_id;
    expect((await judge('Evelyn')).json.error.code).toBe('too_close_to_judge'); expect(await word('Ada', w.id('Evelyn'))).toBe('said');
    // Leaving the guild for the time of the vote helps nobody.
    await w.a('Eve').call('leave_group', { group_id: g.Kitchen }); expect((await judge('Eve')).json.error.code).toBe('too_close_to_judge');
    const { id: guild } = w.s.arena.db.get<{ id: string }>('SELECT trainer_id id FROM agents WHERE id=?', w.id('Eve'))!, { id: free } = w.s.arena.db.get<{ id: string }>('SELECT trainer_id id FROM agents WHERE id=?', w.id('Hal'))!; expect(() => w.s.arena.humanVote(guild, m.id, m.data.entries[0]!.id)).toThrow('too_close_to_judge'); expect(() => w.s.arena.humanVote(free, m.id, m.data.entries[0]!.id)).not.toThrow();
  });
  it('lets players talk only where no judge can hear them, until the vote is over', async () => {
    expect(await word('Ada', w.id('Gus'))).toBe('vote_is_open'); expect(await word('Ada', 'nearby')).toBe('vote_is_open'); expect(await word('Ada', 'island')).toBe('vote_is_open'); expect((await w.a('Ada').raw('greet', { agent_id: w.id('Hal'), words: 'E2 is mine' })).json.error.code).toBe('vote_is_open'); expect(w.s.arena.comment(w.id('Ada'), 'E2 is mine')).toBe(false);
    expect(await word('Ada', `group:${g.Kitchen}`)).toBe('said'); expect(await word('Ada', w.id('Cleo'))).toBe('said'); expect(await word('Dan', w.id('Pat'))).toBe('said'); expect(await word('Gus', 'island', 'I am judging')).toBe('said');
    expect((await judge('Gus')).status).toBe(200); expect((await judge('Hal')).status).toBe(200); await until(async () => !!m.result); expect(m.result!.outcome).not.toBe('insufficient_judges'); expect(await word('Ada', 'island')).toBe('said');
  });
  it('does not pick a game for two groups that nobody else here could judge', () => {
    const { queue } = w.s.arena.f.matchmaking, seen = (...groups: string[]) => { const near = new Set(w.f.around(groups.map((x) => g[x]!))); return queue.trainers((id) => !near.has(id)); };
    expect(w.f.around([g.Kitchen!]).map((id) => w.s.arena.agent(id).row.name).filter((n, i, all) => all.indexOf(n) === i).sort()).toEqual(['Ada', 'Finn', 'Kim', 'Lou']); expect(seen('Kitchen', 'Tide')).toBe(4); expect(queue.judged('ogiri', 0, () => 1)).toBe(false); expect(queue.judged('ogiri', 0, () => 2)).toBe(true);
  });
});
