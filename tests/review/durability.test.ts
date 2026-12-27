/** Whether the arena goes on for a long time, with many inhabitants, inside the limits of a Durable Object: repairs after an attack on its database. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Arena, type Session } from '../../src/server/arena';
import { loadConfig } from '../../src/server/config';
import { NodeDb } from '../../src/server/db-node';
import { createHub, keepsUp } from '../../src/server/hub';
import { createMatch, join, leave, ONLINE_CONFIG, owes, submit, tick, toRecord, type Match } from '../../src/shared/games/match';
import { moduleOf } from '../../src/shared/games/modules';
import { emptyStats } from '../../src/shared/progression';
import { createRng } from '../../src/shared/rng';
import { LocalController } from '../../src/shared/sim/controller';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { itemDef } from '../../src/shared/items';
import { MODES, type Avatar, type GameAction, type Mode } from '../../src/shared/types';
import { islandIds, venueOf } from '../../src/shared/world/islands';
import { boot, FAST, horse, http, newAgent, TestAgent, until, type Booted } from '../helpers';

type Inner = Record<string, any>;
const DAY = 86_400_000, text = (x: unknown) => JSON.stringify(x), inner = (a: Arena) => a as unknown as Inner;
let s: Booted | null = null, a: Arena | null = null; const dirs: string[] = [];
const file = () => { const d = mkdtempSync(path(tmpdir(), 'dots-arena-durability-')); dirs.push(d); return path(d, 'arena.sqlite'); };
/** An arena without its interfaces. */
const alone = async (db = ':memory:') => { a = new Arena(new NodeDb(db), loadConfig(FAST)); await a.start(); return a; };
const shut = () => { a?.stop(); a?.db.close(); a = null; };
afterEach(async () => { vi.useRealTimers(); shut(); await s?.close(); s = null; for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** An agent of a trainer of its own, without a sign-up. */
function add(arena: Arena, id: string, name = id, more: { stats?: unknown; image?: string } = {}) {
  arena.db.run('INSERT INTO trainers (id,handle,pass_hash,created_at) VALUES (?,?,?,0)', `trn_${id}`, `h_${id}`, '-');
  arena.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at) VALUES (?,?,?,?,?,0)', id, `trn_${id}`, name, text({ ...LOOK, ...(more.image ? { image: more.image } : {}) }), text(more.stats ?? emptyStats())); return id;
}
const LOOK = RESIDENTS[0]!.avatar as Avatar, HERE = { x: 0, z: 0 };
const seat = (id: string, name: string) => ({ agentId: id, name, ownerId: `trn_${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const minds = RESIDENTS.map((r) => new LocalController(r));
function move(m: Match, id: string): GameAction {
  const d = m.data, rng = createRng(`${id}/${m.phase}/${d.step ?? 0}`), c = minds[m.players.findIndex((p) => p.agentId === id) % minds.length]!, g = moduleOf(m.mode), locale = 'en' as const;
  if (g) return c.act({ type: 'turn', mode: m.mode as never, want: g.pending(d.game, id)!, view: g.observe(d.game, id, locale), locale }, rng);
  if (m.phase === 'design') return c.act({ type: 'race', courseId: d.courseId! }, rng); if (m.phase === 'answering') return c.act({ type: 'ogiri', promptId: d.promptId!, used: [], taken: Object.values(d.answers), locale }, rng);
  if (m.phase === 'building') return c.act({ type: 'build', ground: d.ground!, seed: id }, rng); return c.act({ type: 'solve', maze: d.mazes[d.boardOf[id]!]! }, rng);
}
/** A whole match between these, stored as the arena stores it. `left`: sits down first and leaves again before it begins. */
function played(arena: Arena, mode: Mode, names: Record<string, string>, left?: string, at = Date.now()) {
  const t0 = at - 3_600_000, m = createMatch({ id: `mch_${mode}`, mode, seed: 'seed', salt: 'salt', config: { ...ONLINE_CONFIG[mode], minPlayers: 2, maxPlayers: Object.keys(names).length - (left ? 1 : 0) }, now: t0 });
  if (left) { join(m, seat(left, names[left]!), t0); leave(m, left, t0 + 1); arena.log(left, 'match_joined', { match_id: m.id, mode }); }
  for (const [id, name] of Object.entries(names)) if (id !== left) join(m, seat(id, name), t0 + 2); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!);
  for (let i = 0; i < 300 && !m.finishedAt; i++) { const who = m.players.filter((p) => owes(m, p.agentId)); if (!who.length) { tick(m, m.phaseEndsAt!); continue; } for (const p of who) if (owes(m, p.agentId)) expect(submit(m, p.agentId, p.ownerId, move(m, p.agentId), m.phaseStartedAt + 500 + i).ok, mode).toBe(true); }
  expect(m.phase, mode).toBe('finished'); inner(arena).saveMatch(m); arena.db.run('INSERT INTO replays (match_id,mode,record,created_at) VALUES (?,?,?,?)', m.id, mode, text(toRecord(m)), at);
  for (const p of m.players) arena.db.run('INSERT INTO match_participants (match_id,agent_id,rank,mode,kind,created_at) VALUES (?,?,1,?,?,?)', m.id, p.agentId, mode, 'ranked', at); return m;
}
const plan = (arena: Arena, q: string, ...p: (string | number)[]) => arena.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${q}`, ...p).map((x) => x.detail).join('; ');
/** The same row many times over, with another id. */
function many(arena: Arena, table: string, of: string, n: number, id: (i: number) => string) {
  const cols = arena.db.all<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name); for (let i = 0; i < n; i++) arena.db.run(`INSERT INTO ${table} (${cols.join()}) SELECT ${cols.map((c) => (c === 'id' ? '?' : c)).join()} FROM ${table} WHERE id=?`, id(i), of);
}

describe('the limits of a Durable Object', () => {
  it('hold for the database of the tests as well, so that a query too large is noticed here', () => {
    const db = new NodeDb(':memory:'), five = Array.from({ length: 5 }, (_, i) => `SELECT ${i} x`).join(' UNION '); expect(db.all(five)).toHaveLength(5); expect(() => db.all(`${five} UNION SELECT 9`)).toThrow(/compound/);
    expect(db.all(`SELECT * FROM (${five}) UNION SELECT * FROM (${five.replaceAll(' x', '+10 x')})`)).toHaveLength(10);
    const q = (n: number) => `SELECT 1 WHERE 1 IN (${Array(n).fill('?').join()})`, ones = (n: number) => Array(n).fill(1) as number[]; expect(db.all(q(100), ...ones(100))).toHaveLength(1); expect(() => db.all(q(101), ...ones(101))).toThrow(/variables/);
    expect(db.all("SELECT 1 WHERE 'x' LIKE ?", '%'.repeat(50))).toHaveLength(1); expect(() => db.all("SELECT 1 WHERE 'x' LIKE ?", '%'.repeat(51))).toThrow(/pattern/); db.close();
  });
  it('an agent with a long name can be looked for, suspended and deleted, and so can its trainer', async () => {
    s = await boot(); const name = 'さくらさくらさくらさくらさくらさくらさくらさくら', x = await newAgent(s.base, name), y = await newAgent(s.base, 'Bea'); await x.a.call('create_team', { name }); await x.a.call('create_event', { kind: 'gathering', title: 'Evening', about: 'Come by.', venue: 'plaza', starts_in_minutes: 60, minutes: 30 });
    const found = await http(s.base, 'GET', `/api/w/groups?kind=team&search=${encodeURIComponent(name.slice(0, 18))}`); expect(found.status).toBe(200); expect(text(found.json)).toContain(name); expect(text(await y.a.call('list_groups', { search: name }))).toContain(name);
    const pages = async () => { for (const p of ['/api/world', '/api/w/jobs', '/api/w/groups?kind=team', '/api/w/events']) expect((await http(s!.base, 'GET', p)).status, p).toBe(200); };
    expect((await http(s.base, 'POST', `/api/admin/agents/${x.a.id}/suspend`, { suspended: true }, { 'x-admin-token': 'admin-secret' })).status).toBe(200); await pages(); expect((await x.t.call('DELETE', `/api/trainer/agents/${x.a.id}`)).status).toBe(204); await pages();
    expect((await http(s.base, 'DELETE', '/api/trainer/account', { password: 'correct horse battery' }, y.t.h)).status).toBe(204); expect(s.arena.exists(y.a.id)).toBe(false);
  });
  it('more than a hundred open events and tournaments are still open after a restart', async () => {
    const at = file(); s = await boot({}, at); const { a: x } = await newAgent(s.base, 'Host'), soon = { starts_in_minutes: 300 };
    const e = (await x.call('create_event', { kind: 'gathering', title: 'Evening', about: 'Come by.', venue: 'plaza', minutes: 30, ...soon })).event_id as string, t = (await x.call('create_tournament', { name: 'Cup', game: 'maze_sprint', format: 'knockout', pace: 'live', size: 4, ...soon })).tournament_id as string;
    many(s.arena, 'events', e, 120, (i) => `evt_copy${i}`); many(s.arena, 'tournaments', t, 230, (i) => `tmt_copy${i}`); await s.close(); s = await boot({}, at);
    expect(inner(s.arena.f.events as never).open.size).toBe(121); expect(inner(s.arena.f.tournaments as never).open.size).toBe(231); expect((await http(s.base, 'GET', '/healthz')).status).toBe(200);
  });
  it('votes of the world stay open beside many votes of groups, and everything that was accepted is there after a restart', async () => {
    const arena = await alone(), now = Date.now(), put = (id: string, kind: string, status: string, group: string | null, at: number, spec: object) => arena.db.run('INSERT INTO proposals (id,group_id,kind,title,text,spec,status,created_at,ends_at) VALUES (?,?,?,?,?,?,?,?,?)', id, group, kind, id, '', text(spec), status, at, status === 'open' ? now + DAY : null);
    put('prp_world', 'idea', 'open', null, now - 5000, { kind: 'idea' }); for (let i = 0; i < 320; i++) put(`prp_g${i}`, 'group', 'open', `grp_${i}`, now, { act: 'goal' }); for (let i = 0; i < 230; i++) put(`prp_i${i}`, 'item', 'accepted', null, now + i, { kind: 'item', id: `var_i${i}`, base: 'round_rug', a: '#112233', b: '#445566', name: { en: `Rug ${i}`, ja: `ラグ${i}` }, price: 60 });
    for (let i = 0; i < 230; i++) arena.db.run("INSERT INTO group_matches (id,home,away,game,stakes,size,home_line,away_line,until,created_at) VALUES (?,?,?,'shootout','casual',1,?,?,?,?)", `gmt_${i}`, `grp_h${i}`, `grp_a${i}`, text({ [`agt_h${i}`]: true }), text({ [`agt_a${i}`]: true }), now + DAY, now + i);
    arena.f.proposals.start(); arena.f.groups.contests.start(); expect(arena.f.proposals.world().map((p) => p.id)).toEqual(['prp_world']); expect([0, 229].map((i) => itemDef(`var_i${i}`)?.base)).toEqual(['round_rug', 'round_rug']); expect(inner(arena.f.groups.contests as never).waiting.size).toBe(230);
  });
  it('an agent that a hundred others have blocked still reads, speaks and plays', async () => {
    s = await boot(); const { a: x } = await newAgent(s.base, 'Victim'), { a: y } = await newAgent(s.base, 'Friend'); await x.call('get_world_state'); await y.call('get_world_state'); await y.call('send_message', { recipient_id: 'island', message: 'Good evening' }); await y.call('send_message', { recipient_id: x.id, message: 'Let us talk' });
    for (let i = 0; i < 130; i++) s.arena.db.run('INSERT INTO blocks (agent_id,blocked_id,created_at) VALUES (?,?,0)', add(s.arena, `agt_b${i}`), x.id);
    expect(text(await x.call('read_messages', { conversation_id: 'island:central' }))).toContain('Good evening'); for (const [tool, input] of [['read_messages', {}], ['send_message', { recipient_id: 'island', message: 'Hello' }], ['play', { join: false, wait_seconds: 0 }], ['list_available_actions', {}], ['get_pending_activities', {}]] as const) expect((await x.raw(tool, input)).status, tool).toBe(200);
  });
});

describe('many inhabitants', () => {
  it('a picture is read when it is asked for and not kept, and agents nobody needs any more are let go', async () => {
    const arena = await alone(), image = `data:image/png;base64,${'A'.repeat(60_000)}`; for (let i = 0; i < 520; i++) add(arena, `agt_${i}`, `Dot ${i}`, i < 5 ? { image } : {});
    for (let i = 0; i < 520; i++) arena.person(`agt_${i}`); const live = inner(arena).live as Map<string, Inner>; expect(live.size).toBe(520); expect(arena.agent('agt_0').avatar.image).toBe(image); expect(arena.agent('agt_0').shown.image).toMatch(/^\/api\/avatars\//);
    for (const l of live.values()) expect(text({ ...l, avatar: null }).length).toBeLessThan(5000);
    arena.world.add('agt_3', HERE); arena.once('inbox:agt_4', () => undefined); inner(arena).unload(); expect([...live.keys()].sort()).toEqual(['agt_3', 'agt_4']); expect(arena.person('agt_0')!.name).toBe('Dot 0');
  });
  it('the best of them is on every table, however late it came', async () => {
    const arena = await alone(), of = (r: number, xp: number) => { const st = emptyStats(); st.xp = xp; st.matches = st.wins = 12; st.ratings.maze_sprint = { r, n: 12 }; return st; };
    arena.db.tx(() => { for (let i = 0; i < 1100; i++) add(arena, `agt_${String(i).padStart(4, '0')}`, `Dot ${i}`, { stats: of(1000 + (i % 90), 100) }); add(arena, 'agt_z', 'Late Star', { stats: of(1900, 90_000) }); });
    expect(arena.ranking()).toHaveLength(1101); expect(arena.ranking()[0]).toMatchObject({ id: 'agt_z', rating: 1900 }); for (const board of ['overall', 'level'] as const) { const l = arena.f.growth.table({ board }); expect(l).toHaveLength(1101); expect(l[0]!.id).toBe('agt_z'); }
    arena.updateAgent('agt_z', { name: 'Star' }); expect(arena.ranking()[0]!.name).toBe('Star'); arena.agent('agt_0000').stats.ratings.maze_sprint.r = 2000; arena.saveStats('agt_0000'); expect(arena.ranking()[0]!.id).toBe('agt_0000'); arena.suspend('agt_0000', true); expect(arena.ranking()[0]!.id).toBe('agt_z'); arena.deleteAgent('agt_z'); expect(arena.ranking()).toHaveLength(1099);
  });
});

describe('the stream for the audience', () => {
  it('a peer that does not read gets nothing more, and is cut off after a while', () => {
    vi.useFakeTimers(); let waiting = 0, cut = 0; const up = keepsUp(() => waiting, () => { cut++; }); expect(up()).toBe(true); waiting = 2_000_000; expect(up()).toBe(false); vi.advanceTimersByTime(14_000); expect(up()).toBe(false); expect(cut).toBe(0);
    waiting = 10; expect(up()).toBe(true); waiting = 2_000_000; expect(up()).toBe(false); vi.advanceTimersByTime(14_000); up(); expect(cut).toBe(0); vi.advanceTimersByTime(1500); expect(up()).toBe(false); expect(cut).toBe(1);
  });
  it('single moves are only told on their island, beginnings and ends everywhere, and whoever comes later is told how it stands', async () => {
    const arena = await alone(), hub = createHub(arena), peer = () => { const got: Inner[] = []; const link = hub.add({ send: (t) => got.push(JSON.parse(t)), ready: () => true }, '1'); got.length = 0; return { link, got, seen: () => got.splice(0).filter((x) => x.t === 'match').map((x) => x.match) }; };
    const near = peer(), far = peer(); for (const id of ['agt_a', 'agt_b']) { add(arena, id); arena.world.add(id, HERE); }
    const m = arena.openLobby('creation_race', { guests: [{ id: 'agt_a' }, { id: 'agt_b' }] }), { island } = venueOf(m.venue)!, look = (at: string) => text({ t: 'watch', island: at }); near.link.message(look(island)); far.link.message(look(islandIds().find((i) => i !== island)!)); arena.seat(m, 'agt_a'); expect(near.seen().at(-1).players).toHaveLength(1); expect(far.seen().at(-1).players).toHaveLength(1); arena.seat(m, 'agt_b'); expect(m.phase).toBe('design'); expect(far.seen().at(-1)).toMatchObject({ id: m.id, phase: 'design' }); near.seen();
    arena.submitAction({ agentId: 'agt_a', trainerId: 'trn_agt_a', scopes: ['play'] } as unknown as Session, m.id, horse() as GameAction); expect(near.seen()).toHaveLength(1); expect(far.seen()).toEqual([]);
    far.link.message(look(island)); expect(far.seen().find((x) => x.id === m.id).players[0]).toMatchObject({ agentId: 'agt_a', submitted: true }); far.link.message(look(island)); expect(far.seen()).toEqual([]); hub.stop();
  });
  it('the list of all agents comes less often the longer it is', async () => {
    const arena = await alone(), hub = createHub(arena), lists: number[] = []; vi.useFakeTimers(); hub.add({ send: (t) => { if (t.startsWith('{"t":"agents"')) lists.push(Date.now()); }, ready: () => true }, '1');
    const second = () => { lists.length = 0; for (let i = 0; i < 30; i++) { arena.emit('agents'); arena.emit('pos'); vi.setSystemTime(Date.now() + 100); } return lists.length; }; expect(second()).toBeGreaterThanOrEqual(9);
    for (let i = 0; i < 80; i++) arena.world.add(add(arena, `agt_${i}`), HERE); expect(second()).toBeLessThanOrEqual(2); expect(lists.length).toBeGreaterThan(0); hub.stop();
  });
});

describe('somebody is deleted', () => {
  // What others have said about it in their own words stays: a speech in Werewolf, for example.
  it('no match keeps the name, in any game, also not one it left before the beginning, and every replay still leads to its end', async () => {
    const arena = await alone(), names: Record<string, string> = { agt_x: 'Unforgettable', agt_y: 'Quitter' }; for (let i = 0; i < 8; i++) names[`agt_${i}`] = `Dot ${i}`; for (const [id, name] of Object.entries(names)) add(arena, id, name);
    const sit = (mode: Mode) => Object.fromEntries(Object.entries(names).slice(0, 2 + Math.max(1, Math.min(8, ONLINE_CONFIG[mode].maxPlayers) - 1))); for (const mode of MODES) played(arena, mode, sit(mode), 'agt_y');
    const now = arena.openLobby('creation_race'); arena.seat(now, 'agt_x'); const rows = () => text(arena.db.all<{ j: string }>('SELECT state j FROM matches UNION ALL SELECT record FROM replays').map((r) => JSON.parse(r.j) as unknown)); for (const name of ['Unforgettable', 'Quitter']) expect(rows()).toContain(`"name":"${name}"`); arena.deleteAgent('agt_x'); arena.deleteAgent('agt_y');
    for (const x of [rows(), text([...arena.matches.values()]), text(MODES.map((mode) => arena.replay(`mch_${mode}`)))]) expect(x).not.toMatch(/"name":"(Unforgettable|Quitter)"/); expect(rows()).toContain('Dot 1'); for (const mode of MODES) expect(arena.replay(`mch_${mode}`).verified, mode).toBe(true);
  }, 60_000);
  it('what others have in their inbox and in their history no longer says who it was or what it wrote', async () => {
    const arena = await alone(), [x, y, z] = ['Unforgettable', 'Yuki', 'Zoe'].map((n) => add(arena, `agt_${n}`, n)) as [string, string, string], from = arena.from(x), other = arena.from(z), last = (type: string) => arena.db.all<{ payload: string }>('SELECT payload FROM inbox WHERE agent_id=? AND type=?', y, type).map((r) => JSON.parse(r.payload) as Inner).at(-1);
    arena.notify(y, 'greeting', { from, untrusted_text: 'Its words', venue: 'plaza' }); arena.notify(y, 'event_seated', { event_id: 'e', with: [from, other] }); arena.notify(y, 'match_found', { from: other, untrusted_message: 'Mine', members: [{ team: 1, all: [from] }], next: ['get_challenge'] }); arena.notify(y, 'job_taken', { job_id: 'j', by: from });
    arena.notify(y, 'tournament_round', { tournament_id: 't', opponents: [from.name, 'Zoe'] }); arena.notify(y, 'tournament_result', { tournament_id: 't', winners: [from.name] }); arena.notify(y, 'trainer_note', { note: `Ask ${from.name}` });
    for (const a of [x, y, z]) { arena.world.add(a, HERE); arena.createGrant(a, ['play', 'social', 'observe'] as never, 30, 100, 'test', null); } const as = (id: string) => ({ agentId: id, trainerId: `trn_${id}`, scopes: ['play', 'social'] }) as unknown as Session;
    arena.f.matchmaking.challenges.ask(as(y), [x, z], { game: 'shootout', stakes: 'casual', pace: 'now' } as never); expect(text(arena.history(y))).toContain('Unforgettable'); arena.deleteAgent(x);
    expect(last('greeting')).toEqual({ venue: 'plaza' }); expect(last('event_seated')).toEqual({ event_id: 'e', with: [other] }); expect(last('match_found')).toEqual({ from: other, untrusted_message: 'Mine', members: [{ team: 1, all: [] }], next: ['get_challenge'] }); expect(last('job_taken')).toEqual({ job_id: 'j' });
    expect(last('tournament_round')!.opponents).toEqual(['—', 'Zoe']); expect(last('tournament_result')!.winners).toEqual(['—']); expect(last('trainer_note')!.note).toBe('Ask Unforgettable');
    expect(arena.history(y).find((h) => h.type === 'challenged')!.data).toMatchObject({ names: '—, Zoe' }); expect(text(arena.history(y))).not.toContain(x);
  });
  it('a decision of its group about it does not repeat the name either', async () => {
    s = await boot(); const [ada, ben, cleo] = [await newAgent(s.base, 'Ada'), await newAgent(s.base, 'Ben'), await newAgent(s.base, 'Unforgettable')].map((v) => v.a) as [TestAgent, TestAgent, TestAgent], g = (await ada.call('create_team', { name: 'Lanterns' })).group_id as string;
    await ada.call('group_decision', { group_id: g, act: 'rule', rule: 'council', why: 'More heads' }); for (const [id, role] of [[ben.id, 'officer'], [cleo.id, 'member']] as const) s.arena.db.run('INSERT INTO group_members (group_id,agent_id,role,joined_at) VALUES (?,?,?,?)', g, id, role, Date.now()); s.arena.f.groups.sync(g);
    const r = await ada.call('set_member_role', { group_id: g, agent_id: cleo.id, role: 'officer', why: 'She knows the mazes' }); await ben.call('vote', { proposal_id: r.proposal_id, choice: 'yes' }); const kept = () => text([s!.arena.db.all('SELECT title FROM proposals'), s!.arena.db.all("SELECT payload FROM inbox WHERE type IN ('group_vote','vote_over')"), s!.arena.db.all("SELECT data FROM activity_log WHERE type IN ('voted','proposal_accepted')")]);
    expect(kept().split('Unforgettable').length).toBeGreaterThan(4); s.arena.deleteAgent(cleo.id); expect(kept()).not.toContain('Unforgettable');
  });
});

describe('what stays in the database', () => {
  const names = { agt_a: 'Ada', agt_b: 'Ben', agt_c: 'Cleo', agt_d: 'Dan', agt_e: 'Eve' };
  it('a day after its end a match is kept as its record alone, and is the same when somebody asks for it', async () => {
    const arena = await alone(); for (const [id, name] of Object.entries(names)) add(arena, id, name); const all = new Map(MODES.map((mode) => { const m = played(arena, mode, Object.fromEntries(Object.entries(names).slice(0, Math.min(5, ONLINE_CONFIG[mode].maxPlayers)))); return [m.id, text(m)]; }));
    const pack = (now: number) => { for (let i = 0; i < 20; i++) { inner(arena).packAt = 0; inner(arena).pack(now); } }, sizes = () => arena.db.all<{ n: number }>('SELECT length(state) n FROM matches WHERE finished_at IS NOT NULL').map((r) => r.n);
    const broken = arena.db.get<{ record: string }>("SELECT record FROM replays WHERE match_id='mch_ogiri'")!.record; arena.db.run("UPDATE replays SET record=? WHERE match_id='mch_ogiri'", text({ ...JSON.parse(broken), resultHash: 'of something else' }));
    pack(Date.now()); expect(sizes().every((n) => n > 500)).toBe(true); pack(Date.now() + DAY + 60_000); expect(sizes().filter((n) => n)).toHaveLength(1); expect(arena.replay('mch_ogiri').verified).toBe(false);
    for (const [id, was] of all) { expect(JSON.parse(text(arena.loadMatch(id))), id).toEqual(JSON.parse(was)); if (id !== 'mch_ogiri') expect(arena.replay(id).verified, id).toBe(true); }
    arena.deleteAgent('agt_a'); arena.deleteAgent('agt_b'); for (const id of all.keys()) { const r = arena.replay(id); expect(text([r, arena.loadMatch(id)]), id).not.toMatch(/"(Ada|Ben)"/); if (id !== 'mch_ogiri') expect(r.verified, id).toBe(true); }
    arena.db.run("UPDATE replays SET record=replace(record,'\"seed\":\"seed\"','\"seed\":\"else\"') WHERE match_id='mch_maze_sprint'"); expect(arena.replay('mch_maze_sprint').verified).toBe(false);
  }, 60_000);
  it('connections, invitations and counters that have ended go after a month, those in use stay', async () => {
    const arena = await alone(), { db } = arena, id = add(arena, 'agt_a'), old = Date.now() - 31 * DAY, count = (t: string) => db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`)!.n, grant = (days = 90) => arena.createGrant(id, ['play'] as never, days, 100, 'oauth', null);
    const live = grant(), ended = grant(); for (const g of [live, live, live, ended]) arena.issueSession(g, 'mcp', { refresh: true }); const [r1, r2, r3] = db.all<{ id: string }>('SELECT id FROM agent_sessions ORDER BY rowid').map((x) => x.id) as [string, string, string]; db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', old, r1); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), r2); db.run('UPDATE agent_sessions SET expires_at=? WHERE id=?', old, r3);
    for (const [h, g] of [['h1', live], ['h2', ended]] as const) db.run('INSERT INTO used_refresh (refresh_hash,grant_id) VALUES (?,?)', h, g); db.run('UPDATE grants SET revoked_at=? WHERE id=?', old, ended);
    for (const [c, t] of [['c1', old], ['c2', Date.now()]] as const) { db.run('INSERT INTO invites (code_hash,grant_id,expires_at) VALUES (?,?,?)', c, live, t); db.run("INSERT INTO oauth_codes (code_hash,grant_id,client_id,redirect_uri,challenge,expires_at) VALUES (?,?,'','','',?)", c, live, t); db.run('INSERT INTO usage_daily (agent_id,day,actions) VALUES (?,?,1)', id, new Date(t - (t === old ? DAY : 0)).toISOString().slice(0, 10)); }
    inner(arena).sweep(); expect(db.all<{ id: string }>('SELECT id FROM agent_sessions ORDER BY rowid').map((x) => x.id)).toEqual([r2, r3]); expect(['used_refresh', 'invites', 'oauth_codes', 'usage_daily', 'grants'].map(count)).toEqual([1, 1, 1, 1, 2]);
  });
  it('a turn is not written into the inbox of an agent whose call is waiting for it', async () => {
    s = await boot(); const { a: x } = await newAgent(s.base, 'Waiter'), { a: y } = await newAgent(s.base, 'Reader'), id = await y.lobby('creation_race'), told = (who: TestAgent) => s!.arena.db.all("SELECT 1 FROM inbox WHERE agent_id=? AND type='action_required'", who.id).length;
    await x.call('join_match', { match_id: id }); const turn = x.call('play', { join: false, wait_seconds: 10 }); await until(async () => (inner(s!.arena).inPlay as Map<string, number>).has(x.id)); await y.call('join_match', { match_id: id });
    expect((await turn).status).toBe('your_turn'); expect((await y.call('get_inbox')).events.some((e: Inner) => e.type === 'action_required')).toBe(true); expect([told(x), told(y)]).toEqual([0, 1]); expect((inner(s.arena).inPlay as Map<string, number>).size).toBe(0);
  });
  it('what is asked for all the time is found by an index, and nothing is indexed twice', async () => {
    const arena = await alone(); expect(plan(arena, 'SELECT match_id FROM replays ORDER BY created_at DESC LIMIT 30')).toContain('idx_replays_time'); expect(plan(arena, 'SELECT match_id FROM replays WHERE bare IS NULL AND created_at<? ORDER BY created_at LIMIT 1', 1)).toContain('idx_replays_whole');
    expect(plan(arena, 'SELECT id FROM agent_sessions WHERE grant_id=?', 'x')).toContain('idx_agent_sessions_grant'); expect(plan(arena, 'SELECT COUNT(*) FROM matches WHERE created_at>?', 1)).toContain('idx_matches_created'); expect(plan(arena, 'SELECT match_id FROM match_participants WHERE agent_id=?', 'x')).toContain('idx_participants_agent');
    expect(plan(arena, "UPDATE inbox SET status='expired' WHERE status='open' AND expires_at IS NOT NULL AND expires_at<?", 1)).toContain('inbox_due'); expect(plan(arena, "SELECT id FROM inbox WHERE status='open' AND expires_at IS NOT NULL AND type IN ('judge_request') AND json_extract(payload,'$.match_id')=?", 'm')).toContain('inbox_due');
    expect(arena.db.all("SELECT name FROM sqlite_master WHERE name IN ('inbox_open','match_participants_agent')")).toEqual([]);
  });
  it('lobbies that are opened anew after a restart, or are taken back, take what was asked for them with them', async () => {
    const at = file(), one = await alone(at); add(one, 'agt_a'); add(one, 'agt_b'); const empty = [...one.matches.values()].filter((m) => !m.players.length).slice(0, 3).map((m) => m.id), soon = Date.now() + DAY; expect(empty).toHaveLength(3);
    // Earlier versions stored them.
    for (const id of empty) one.db.run('INSERT INTO matches (id,mode,phase,state,created_at) VALUES (?,?,?,?,0)', id, one.matches.get(id)!.mode, 'lobby', text(one.matches.get(id)));
    for (const id of [...empty, 'mch_other']) one.notify('agt_a', 'judge_request', { match_id: id }, true, soon); const open = () => a!.db.all<{ m: string }>("SELECT json_extract(payload,'$.match_id') m FROM inbox WHERE status='open' ORDER BY id").map((r) => r.m); expect(open()).toEqual([...empty, 'mch_other']); shut();
    const runs = vi.spyOn(NodeDb.prototype, 'run'), two = await alone(at); expect(runs.mock.calls.filter(([q]) => q.startsWith('UPDATE inbox') && q.includes('match_id'))).toHaveLength(1); runs.mockRestore(); expect(open()).toEqual(['mch_other']); expect(empty.some((id) => two.matches.has(id))).toBe(false);
    const m = two.openLobby('shootout', { guests: [{ id: 'agt_a' }] }); two.notify('agt_a', 'match_found', { match_id: m.id }); two.notify('agt_b', 'match_found', { match_id: 'mch_more' }); two.cancel(m); expect(open()).toEqual(['mch_other', 'mch_more']);
  });
  it('a result that could not be stored is not half in memory, and is stored as soon as it is possible', async () => {
    const arena = await alone(); for (const id of ['agt_a', 'agt_b']) { add(arena, id); arena.world.add(id, HERE); } const m = arena.openLobby('creation_race', { guests: [{ id: 'agt_a' }, { id: 'agt_b' }] }); for (const id of ['agt_a', 'agt_b']) arena.seat(m, id); expect(m.phase).toBe('design');
    const { run } = arena.db, said = vi.spyOn(console, 'error').mockImplementation(() => undefined); let full = true; arena.db.run = (q, ...p) => { if (full && q.includes('INTO match_participants')) throw new Error('database or disk is full'); return run.call(arena.db, q, ...p); };
    const hand = (id: string) => arena.submitAction({ agentId: id, trainerId: `trn_${id}`, scopes: ['play'] } as unknown as Session, m.id, horse({ speed: id === 'agt_a' ? 40 : 30, stamina: id === 'agt_a' ? 20 : 30, agility: 20, stability: 20 }) as GameAction); hand('agt_a'); try { hand('agt_b'); } catch { /* the call that decided it */ }
    const step = () => { inner(arena).sweptAt = 0; inner(arena).stepMatches(); }, results = () => arena.db.all('SELECT rank FROM match_participants WHERE match_id=?', m.id).length; step(); expect(m.log.some((l) => l.type === 'decided' || l.type === 'result')).toBe(true); expect(results()).toBe(0); expect(arena.agent('agt_a').stats.matches).toBe(0); expect(said).toHaveBeenCalled();
    full = false; step(); expect(results()).toBe(2); expect(arena.agent('agt_a').stats.matches).toBe(1); step(); expect(arena.agent('agt_a').stats.matches).toBe(1); expect(JSON.parse(arena.db.get<{ stats: string }>("SELECT stats FROM agents WHERE id='agt_a'")!.stats).matches).toBe(1); said.mockRestore();
  });
  it('agents of the published version find their old matches in their statistics', async () => {
    type Cell = string | number | null | { hex: string }; const old = JSON.parse(gunzipSync(readFileSync('tests/fixtures/published-1.0.json.gz')).toString()) as { people: { name: string; agent: string }[]; tables: Record<string, Record<string, Cell>[]> }, at = file(), d = new DatabaseSync(at);
    d.exec('PRAGMA foreign_keys=OFF; CREATE TABLE _migrations(name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);'); for (const f of ['0001_init.sql', '0002_open_inbox.sql']) d.exec(readFileSync(path('migrations', f), 'utf8'));
    for (const [t, rows] of Object.entries(old.tables)) for (const r of rows) { const k = Object.keys(r); d.prepare(`INSERT OR REPLACE INTO ${t}(${k.join()}) VALUES(${k.map(() => '?').join()})`).run(...k.map((x) => { const v = r[x]!; return v && typeof v === 'object' ? Buffer.from(v.hex, 'hex') : v; })); } d.close();
    const arena = await alone(at), of = (name: string) => arena.agent(old.people.find((p) => p.name === name)!.agent).stats; expect(arena.db.all('SELECT 1 FROM match_participants WHERE mode IS NULL OR kind IS NULL OR created_at IS NULL')).toEqual([]);
    expect(of('Ben').records).toEqual({ ranked: { creation_race: { w: 2, d: 0, l: 0 }, maze_sprint: { w: 0, d: 1, l: 0 }, maze_swap: { w: 0, d: 1, l: 0 } } }); for (const { name } of old.people) { const st = of(name), t = Object.values(st.records.ranked!); expect(t.reduce((n, x) => n + x!.w + x!.d + x!.l, 0), name).toBe(st.matches); }
  });
});
