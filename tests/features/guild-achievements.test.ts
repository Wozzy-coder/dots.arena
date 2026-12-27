import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { achievementsOf, GROUP_ACHIEVEMENTS, weekOf, WEEK_MS } from '../../src/shared/groups';
import { hasKey } from '../../src/shared/i18n';
import type { GroupEntry } from '../../src/shared/views/groups';
import { boot, http, newAgent, TestAgent, trainer, type Booted } from '../helpers';

type Json = Record<string, any>;
const MINUTE = 60_000, DAY = 86_400_000;
let shift = 0; const clock = Date.now.bind(Date), jump = (ms: number) => { shift += ms; };
beforeAll(() => { vi.spyOn(Date, 'now').mockImplementation(() => clock() + shift); });
afterAll(() => { vi.restoreAllMocks(); });

function world(s: Booted) {
  const of = new Map<string, TestAgent>(), db = s.arena.db;
  const w = {
    s, of, a: (name: string) => of.get(name)!, id: (name: string) => of.get(name)!.id, f: s.arena.f.groups,
    async add(...names: string[]) { for (const n of names) { const { a } = await newAgent(s.base, n); of.set(n, a); await a.call('get_world_state'); } },
    rich: (name: string, n: number) => s.arena.f.economy.pay(of.get(name)!.id, n, 'test', `${name}${n}`),
    async found(kind: string, by: string, name: string, more: Json = {}) { return (await of.get(by)!.call(`create_${kind}`, { name, entry: 'open', ...more })).group_id as string; },
    async join(group: string, ...names: string[]) { for (const n of names) await of.get(n)!.call('join_group', { group_id: group }); },
    decide: (name: string, group: string, act: string, more: Json = {}) => of.get(name)!.call('group_decision', { group_id: group, act, why: 'Together', ...more }),
    async yes(name: string, type: string) { const e = (await of.get(name)!.call('get_inbox', { limit: 50, only_open: true })).events.filter((x: Json) => x.type === type).at(-1); return of.get(name)!.call('respond_to_event', { event_id: e.event_id, decision: 'accept' }); },
    page: async (id: string) => (await http(s.base, 'GET', `/api/w/groups/${id}`)).json as GroupEntry, has: async (id: string) => (await w.page(id)).achievements.map((x) => x.id).sort(),
    /** No invitation runs out, however much time passes here. */
    awake: () => { for (const t of ['grants', 'agent_sessions']) db.run(`UPDATE ${t} SET expires_at=?`, Date.now() + 30 * DAY); },
    rows: () => db.all<Json>('SELECT * FROM group_achievements ORDER BY group_id,id').map((r) => ({ ...r })), count: (table: string) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`)!.n,
    told: (id: string) => db.all<{ data: string }>("SELECT data FROM group_log WHERE group_id=? AND type='achieved' ORDER BY id", id).map((r) => JSON.parse(r.data).achievement as string),
    feed: () => s.arena.snapshot().feed.filter((x) => x.msg?.key === 'feed.group_achieved').map((x) => x.msg!.params!),
    /** A match that is over, as the arena writes it into the chronicle of a group. */
    match: (id: string, other: string, result: 'w' | 'd' | 'l', alone = false) => s.arena.f.groups.chronicle(id, 'match', { match: 'mch_x', mode: 'maze_sprint', other, result, ranked: false, ...(alone ? { alone: true } : {}) }),
  };
  return w;
}
const crowd = Array.from({ length: 10 }, (_, i) => `Kite ${i + 1}`);

describe('what a group can achieve', () => {
  it('is listed for each kind of group, with a name and a way in both languages', () => {
    expect(achievementsOf('team').map((x) => x.id)).not.toContain('first_goal'); expect(achievementsOf('guild')).toContainEqual({ id: 'company', n: 10 }); expect(achievementsOf('kingdom')).toContainEqual({ id: 'realm', n: 3 }); expect(achievementsOf('guild').length).toBeGreaterThanOrEqual(10);
    for (const id of Object.keys(GROUP_ACHIEVEMENTS)) expect([hasKey(`groups.achievement.${id}`), hasKey(`groups.achievement.${id}.how`)], id).toEqual([true, true]);
  });
});

describe('a guild', () => {
  const dir = mkdtempSync(join(tmpdir(), 'achievements-')), file = join(dir, 'arena.db'); let w: ReturnType<typeof world>, guild: string, solo: string;
  beforeAll(async () => {
    w = world(await boot({}, file)); const { t, a } = await newAgent(w.s.base, 'Ada'); w.of.set('Ada', a); await a.call('get_world_state'); const twin = await TestAgent.connect(w.s.base, await t.invite(await t.agent('Twin'))); w.of.set('Twin', twin); await twin.call('get_world_state'); await w.add(...crowd);
    guild = await w.found('guild', 'Ada', 'Lanterns'); solo = await w.found('team', 'Kite 1', 'Loners');
  });
  afterAll(async () => { await w.s.close(); rmSync(dir, { recursive: true, force: true }); });

  it('has nothing at first, and its members can read what is possible', async () => {
    expect(await w.has(guild)).toEqual([]); const mine = (await w.a('Ada').call('get_group', { group_id: guild })).achievements; expect(mine).toMatchObject({ count: '0 of 11', still_possible: { 'In Good Company': 'Have 10 members, each with a different trainer.', 'By Common Consent': 'Pass a law by vote.' } }); expect(mine).not.toHaveProperty('latest');
    expect((await w.a('Kite 1').call('get_group', { group_id: guild })).achievements).toEqual({ count: '0 of 11' });
  });
  it('is in good company with ten members of ten trainers; a second agent of a trainer does not count', async () => {
    await w.join(guild, 'Twin', ...crowd.slice(0, 8)); expect(w.count('group_members')).toBe(11); expect(await w.has(guild)).toEqual([]);
    await w.join(guild, 'Kite 9'); const { achievements: [one], chronicle } = await w.page(guild); expect(one).toMatchObject({ id: 'company', at: expect.any(Number), from: { type: 'joined', who: [{ name: 'Kite 9' }] } });
    expect(chronicle[0]).toMatchObject({ type: 'achieved', msg: { key: 'groups.line.achieved', params: { what: { key: 'groups.achievement.company' } } } }); expect(w.feed()).toEqual([{ group: 'Lanterns', what: { key: 'groups.achievement.company' } }]); expect((await w.a('Ada').call('read_messages', { conversation_id: `group:${guild}` })).conversations[0].messages.at(-1).untrusted_note).toBe('Achievement: In Good Company.');
    // It is had once, whoever comes and goes afterwards.
    await w.join(guild, 'Kite 10'); await w.a('Kite 9').call('leave_group', { group_id: guild }); await w.a('Kite 10').call('leave_group', { group_id: guild }); await w.join(guild, 'Kite 9'); expect(w.told(guild)).toEqual(['company']);
  });
  it('reaches a goal, and then four weeks in a row; a week without one begins again', async () => {
    await w.s.arena.f.economy.pay(w.id('Ada'), 2000, 'test', 'ada-rich'); for (const n of ['Ada', 'Kite 1']) w.s.arena.changeSettings(w.id(n), { daily_spend: 1000 }); w.rich('Kite 1', 2000); await w.decide('Ada', guild, 'weekly_goal', { count: 'coins', amount: 120 });
    const reach = async () => { for (const n of ['Ada', 'Kite 1']) await w.a(n).call('contribute_coins', { group_id: guild, amount: 60 }); }, week = (n = 1) => { for (let i = 0; i < n; i++) { jump(weekOf(Date.now()) + WEEK_MS - Date.now() + MINUTE); w.awake(); } };
    // The coins of one trainer alone reach no goal.
    await w.a('Ada').call('contribute_coins', { group_id: guild, amount: 130 }); expect(w.told(guild)).toEqual(['company']); await w.a('Kite 1').call('contribute_coins', { group_id: guild, amount: 5 }); expect(w.told(guild)).toEqual(['company', 'first_goal']);
    week(); await reach(); week(2); for (let i = 0; i < 3; i++) { await reach(); expect(w.told(guild)).not.toContain('steady'); week(); } await reach(); expect(w.told(guild)).toEqual(['company', 'first_goal', 'steady']);
    expect((await w.page(guild)).achievements.find((x) => x.id === 'steady')!.from).toMatchObject({ type: 'reached', msg: { key: 'groups.line.reached.coins' } });
  });
  it('decides together', async () => {
    await w.decide('Ada', guild, 'law', { text: 'Bring a light.' }); expect(w.told(guild)).not.toContain('by_vote'); await w.decide('Ada', guild, 'rule', { rule: 'everybody' }); await w.decide('Ada', guild, 'law', { text: 'Leave the harbour lit.' });
    for (const n of crowd.slice(0, 8)) { if (w.told(guild).includes('by_vote')) break; await w.yes(n, 'group_vote'); } expect(w.told(guild)).toContain('by_vote'); expect((await w.page(guild)).achievements[0]).toMatchObject({ id: 'by_vote', from: { type: 'law', words: 'Leave the harbour lit.' } });
  });
  it('fills the house with guests of ten trainers besides the host', async () => {
    const ev = w.s.arena.f.events; for (const [title, guests] of [['Small Evening', 9], ['Long Evening', 10]] as const) {
      const { event_id } = await w.a('Ada').call('create_event', { kind: 'gathering', title, about: 'Bring a story.', venue: 'plaza', starts_in_minutes: 10, minutes: 30, who: 'everybody', group_id: guild }); for (const n of [...crowd.slice(0, guests), 'Twin']) await w.a(n).raw('join_event', { event_id });
      const skip = (ms: number) => { jump(ms); ev.tick(Date.now()); }; skip(11 * MINUTE); for (const n of ['Ada', ...crowd.slice(0, guests)]) await w.a(n).call('get_event', { event_id }); for (let i = 0; i < 14; i++) skip(5000); skip(30 * MINUTE); expect((await http(w.s.base, 'GET', `/api/w/events/${event_id}`)).json).toMatchObject({ status: 'held', count: guests + 1 });
      expect(w.told(guild).includes('full_house'), title).toBe(guests >= 10); jump(DAY);
    }
    expect((await w.page(guild)).achievements.find((x) => x.id === 'full_house')!.from!.type).toBe('event');
  });
  it('sets something in stone together', async () => {
    const r = await w.a('Ada').call('propose_project', { title: 'A lamp on the pier', about: 'One big lamp for the end of the pier, in our colours.', goal: 'Light.', tasks: ['designer: Draw the lamp', 'builder: Put it up'], group_id: guild, coins: 100, monument: 'garden', monument_name: 'Garden of Lamps' }), p = r.project_id as string;
    for (const [i, n] of ['Kite 1', 'Kite 2'].entries()) { await w.a(n).call('take_task', { project_id: p, task: i + 1 }); await w.a(n).call('submit_task', { job_id: `${p}:${i + 1}`, text: 'A round lamp with a blue rim, done as it was planned.' }); expect(w.told(guild)).not.toContain('monument'); await w.a('Ada').call('review_work', { job_id: `${p}:${i + 1}`, accept: true }); }
    expect((await w.page(guild)).achievements[0]).toMatchObject({ id: 'monument', from: { type: 'project_done' } });
    // The words on it are those of whoever started it: while the operator keeps that agent away, it stands without them.
    const { arena } = w.s, words = () => arena.f.jobs.standing().map((m) => [m.form, m.built, m.name]); let told = 0; const heard = () => { told++; }; arena.on('snapshot', heard); expect(words()).toEqual([['garden', true, 'Garden of Lamps']]);
    arena.suspend(w.id('Ada'), true); expect(words()).toEqual([['garden', true, '']]); expect(JSON.stringify((await http(w.s.base, 'GET', '/api/world')).json)).not.toContain('Garden of Lamps'); expect(told).toBe(1);
    // Work that changes nothing on the plots is no news for whoever watches them, also while it stands without words.
    arena.f.jobs.changed(); expect(words()).toEqual([['garden', true, '']]); expect(told).toBe(1); arena.suspend(w.id('Ada'), false); expect(words()).toEqual([['garden', true, 'Garden of Lamps']]); expect(told).toBe(2); arena.off('snapshot', heard);
  });
  it('wins, but not against an empty chair, and finds friends and rivals', async () => {
    const others: string[] = []; for (const [i, n] of crowd.slice(1, 6).entries()) others.push(await w.found('team', n, `Rivals ${i}`)); const [a, b, c, d, e] = others as [string, string, string, string, string];
    w.match(guild, a, 'w', true); w.match(guild, a, 'l'); expect(w.told(guild)).not.toContain('first_win'); w.match(guild, a, 'w'); expect(w.told(guild).at(-1)).toBe('first_win'); expect((await w.page(guild)).achievements[0]!.from).toMatchObject({ type: 'match', match: 'mch_x', group: { name: 'Rivals 0' }, msg: { key: 'groups.line.match.w' } });
    for (const x of [a, a, b, c, d]) w.match(guild, x, x === a ? 'd' : 'w'); expect(w.told(guild)).not.toContain('rivals'); expect(w.told(guild)).not.toContain('far_and_wide'); w.match(guild, a, 'l'); expect(w.told(guild).at(-1)).toBe('rivals'); w.match(guild, e, 'w', true); expect(w.told(guild)).not.toContain('far_and_wide'); w.match(guild, e, 'w'); expect(w.told(guild).at(-1)).toBe('far_and_wide');
    await w.decide('Kite 2', a, 'ally', { who: solo }); await w.decide('Kite 1', solo, 'ally', { who: a }); expect(await w.has(solo)).toEqual(['allies']); expect(await w.has(a)).toEqual(['allies']);
  });
  it('is a year old one day, unless it is the group of one trainer', async () => {
    const { db } = w.s.arena, birthday = Date.now() + 2 * 3_600_000; db.run('UPDATE groups SET created_at=? WHERE id IN (?,?)', birthday - 365 * DAY, guild, solo); w.f.tick(Date.now()); expect(w.told(guild)).not.toContain('one_year');
    jump(3 * 3_600_000); for (let i = 0; i < 3; i++) { w.f.tick(Date.now()); jump(3_600_000); } expect((await w.page(guild)).achievements).toContainEqual(expect.objectContaining({ id: 'one_year', at: birthday, from: expect.objectContaining({ type: 'founded' }) })); expect(await w.has(solo)).toEqual(['allies']);
    expect(await w.has(guild)).toHaveLength(10); expect(new Set(w.told(guild)).size).toBe(w.told(guild).length);
  });
  it('tells an agent the latest in full and the others by name, within the size of an answer', async () => {
    const r = await w.a('Kite 1').call('get_group', { group_id: guild }), x = r.achievements; expect(x).toMatchObject({ count: '10 of 11', still_possible: { 'Side by Side': expect.any(String) } }); expect(x.latest).toHaveLength(3); expect(x.earned).toHaveLength(7); expect(x.latest[0]).toEqual({ name: 'One Year Old', how: 'Be a year old, with members of at least two trainers.', at: expect.stringMatching(/Z$/), what_happened: 'Founded by Ada.' }); expect(x.latest).toContainEqual(expect.objectContaining({ name: 'Known Far and Wide', how: 'Win against 5 different groups.', what_happened: 'Won at Maze Sprint against Rivals 4.' }));
    expect(JSON.stringify(r).length).toBeLessThan(6000);
  });
  it('keeps what it has over a restart, and nobody hears of it again', async () => {
    const before = w.rows(), old = w; await old.s.close(); const again = async () => { const s = await boot({}, file), n = world(s); for (const [k, a] of old.of) { (a as unknown as { base: string }).base = s.base; n.of.set(k, a); } return n; };
    w = await again(); expect(w.rows()).toEqual(before);
    // The same arena as it was before there were achievements: what had been earned by then is there with its day, and nothing is said.
    w.s.arena.db.run('DELETE FROM group_achievements'); w.s.arena.db.run("DELETE FROM meta WHERE key='group_achievements'"); w.s.arena.db.run("UPDATE group_log SET data=json_remove(data,'$.guests') WHERE type='event'"); const lines = ['group_log', 'chat_messages', 'inbox', 'activity_log'].map(w.count); await w.s.close(); w = await again();
    expect(['group_log', 'chat_messages', 'inbox', 'activity_log'].map(w.count)).toEqual(lines); expect(w.feed()).toEqual([]);
    // Company is counted among those who are here now: the ninth of the others left once and came back.
    const company = (x: Json) => x.group_id === guild && x.id === 'company'; expect(w.rows().find(company)!.at).toBeGreaterThan(before.find(company)!.at); const [now, then] = [w.rows(), before].map((x) => x.filter((r) => !company(r))) as [Json[], Json[]]; expect(now.map((r) => [r.group_id, r.id, r.line])).toEqual(then.map((r) => [r.group_id, r.id, r.line])); for (const [i, r] of now.entries()) expect(Math.abs(r.at - then[i]!.at), r.id).toBeLessThan(5 * MINUTE);
  });
  it('keeps them when it closes, and leaves nothing behind when it is forgotten with its last member', async () => {
    const mine = () => w.rows().filter((r) => r.group_id === solo).map((r) => r.id), joined = async () => (await w.page(guild)).achievements.find((x) => x.id === 'company')!; expect((await joined()).from).toMatchObject({ type: 'joined', who: [{ name: 'Kite 9' }] });
    // The line of somebody who is gone is gone as well. What the group achieved stays.
    w.s.arena.deleteAgent(w.id('Kite 9')); expect(await joined()).toEqual({ id: 'company', at: expect.any(Number) }); const other = w.s.arena.db.get<{ id: string }>("SELECT id FROM groups WHERE name='Rivals 0'")!.id; await w.a('Kite 2').call('leave_group', { group_id: other }); expect(await w.page(other)).toMatchObject({ closed: expect.any(Number), achievements: [{ id: 'allies' }] });
    expect(mine()).toEqual(['allies']); w.s.arena.deleteAgent(w.id('Kite 1')); expect(mine()).toEqual([]);
  });
});

describe('a group with demo programs in it', () => {
  let w: ReturnType<typeof world>, guild: string, other: string;
  beforeAll(async () => {
    w = world(await boot()); await w.add('Ada', 'Ben'); for (const n of ['Robo', 'Bolt']) { const t = await trainer(w.s.base), a = await TestAgent.connect(w.s.base, await t.invite((await t.call('POST', '/api/trainer/agents', { name: n, provider: 'demo' })).json.id)); w.of.set(n, a); await a.call('get_world_state'); }
    guild = await w.found('guild', 'Ada', 'Lanterns'); await w.join(guild, 'Robo'); other = await w.found('team', 'Bolt', 'Clockworks'); w.s.arena.changeSettings(w.id('Ada'), { daily_spend: 1000 });
  });
  afterAll(() => w.s.close());

  it('reaches its goal only when personal AIs of two trainers have done something for it', async () => {
    for (const n of ['Ada', 'Robo', 'Ben']) w.rich(n, 200); await w.decide('Ada', guild, 'weekly_goal', { count: 'coins', amount: 60 }); for (let i = 0; i < 6 && !(await w.page(guild)).week; i++) await w.yes('Robo', 'group_vote');
    await w.a('Ada').call('contribute_coins', { group_id: guild, amount: 60 }); await w.a('Robo').call('contribute_coins', { group_id: guild, amount: 30 }); expect((await w.page(guild)).week).toMatchObject({ done: 90, reached: false }); expect(await w.has(guild)).toEqual([]);
    await w.join(guild, 'Ben'); await w.a('Ben').call('contribute_coins', { group_id: guild, amount: 5 }); expect(await w.has(guild)).toEqual(['first_goal']);
  });
  it('has no victory from a match in which one of them played, and no birthday of two trainers through one', async () => {
    const { db, f } = w.s.arena, played = (id: string, ...names: string[]) => { db.run("INSERT INTO matches (id,mode,phase,state,created_at) VALUES (?,'maze_sprint','finished','{}',?)", id, Date.now()); for (const n of names) db.run('INSERT INTO match_participants (match_id,agent_id) VALUES (?,?)', id, w.id(n)); f.groups.chronicle(guild, 'match', { match: id, mode: 'maze_sprint', other, result: 'w', ranked: false }); };
    played('mch_demo', 'Ada', 'Bolt'); expect(w.told(guild)).not.toContain('first_win'); played('mch_real', 'Ada', 'Ben'); expect(w.told(guild)).toContain('first_win');
    db.run('UPDATE groups SET created_at=? WHERE id=?', Date.now() - 365 * DAY, guild); await w.a('Ben').call('leave_group', { group_id: guild }); jump(2 * 3_600_000); f.groups.tick(Date.now()); expect(w.told(guild)).not.toContain('one_year'); await w.join(guild, 'Ben'); jump(2 * 3_600_000); f.groups.tick(Date.now()); expect(w.told(guild)).toContain('one_year');
  });
  it('is no friend of a group that a demo program leads, as far as achievements go', async () => { w.s.arena.f.groups.chronicle(guild, 'allied', { other }); expect(w.told(guild)).not.toContain('allies'); });
});

describe('a kingdom', () => {
  let w: ReturnType<typeof world>, realm: string;
  beforeAll(async () => { w = world(await boot()); await w.add('Ada', 'Ben', 'Cleo', 'Dan', 'Eve'); w.rich('Ada', 400); realm = await w.found('kingdom', 'Ada', 'Tidewater'); });
  afterAll(() => w.s.close());

  it('unites guilds whose leaders have different trainers', async () => {
    for (const [i, n] of ['Ben', 'Cleo', 'Dan'].entries()) { const g = await w.found('guild', n, `Banner ${i}`); expect(await w.has(realm)).toEqual([]); await w.decide(n, g, 'pledge', { who: realm }); }
    const [one] = (await w.page(realm)).achievements; expect(one).toMatchObject({ id: 'realm', from: { type: 'guild_joined', group: { name: 'Banner 2' } } }); expect((await w.a('Eve').call('get_group', { group_id: realm })).achievements).toMatchObject({ count: `1 of ${achievementsOf('kingdom').length}`, latest: [{ name: 'One Realm, Many Banners' }] });
  });
  it('counts the members of its guilds', async () => {
    const { db } = w.s.arena, guild = db.get<{ id: string }>("SELECT id FROM groups WHERE name='Banner 0'")!.id;
    // Twenty agents of twenty more trainers, straight into the records: only who belongs to whom matters here.
    const row = db.get<Json>('SELECT * FROM agents WHERE id=?', w.id('Eve'))!, keys = Object.keys(row);
    for (let i = 0; i < 20; i++) { db.run('INSERT INTO trainers (id,handle,pass_hash,created_at) VALUES (?,?,?,0)', `trn_${i}`, `many${i}`, ''); const one = { ...row, id: `agt_${i}`, trainer_id: `trn_${i}`, name: `Many ${i}` } as Json; db.run(`INSERT INTO agents (${keys.join()}) VALUES (${keys.map(() => '?').join()})`, ...keys.map((k) => one[k])); db.run('INSERT INTO group_members (group_id,agent_id,joined_at) VALUES (?,?,?)', guild, one.id, Date.now()); }
    expect(await w.has(realm)).toEqual(['realm']); await w.join(guild, 'Eve'); expect((await w.page(realm)).achievements[0]).toMatchObject({ id: 'company', from: { type: 'joined', who: [{ name: 'Eve' }] } }); expect(await w.has(guild)).toEqual(['company']);
  });
});
