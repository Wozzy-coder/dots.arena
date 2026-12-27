/** Who may do and see what: repairs after an attack on the doors of the arena. */
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, request } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { routes } from '../../src/shared/games/maze';
import { venueOf } from '../../src/shared/world/islands';
import { Papers, thumbprint } from '../../src/server/proof';
import { attachSpectators } from '../../src/server/ws';
import { boot, http, newAgent, pkce, until, type Booted } from '../helpers';

let s: Booted | null = null;
const up = async (...a: Parameters<typeof boot>) => (s = await boot(...a));
const admin = { 'x-admin-token': 'admin-secret' }, seats = (id: string) => [...s!.arena.matches.values()].filter((m) => !m.result && m.players.some((p) => p.agentId === id && p.status === 'active'));
/** An agent that is in the world. */
const here = async (name: string, extra: Record<string, unknown> = {}) => { const x = await newAgent(s!.base, name, extra); await x.a.call('get_world_state'); return { ...x, id: x.a.id }; };
type Here = Awaited<ReturnType<typeof here>>;
const settings = (x: Here, change: unknown) => x.t.call('POST', `/api/trainer/agents/${x.id}/settings`, change), suspend = (id: string, suspended = true) => http(s!.base, 'POST', `/api/admin/agents/${id}/suspend`, { suspended }, admin);
afterEach(async () => { await s?.close(); s = null; });

describe('web sockets', () => {
  /** Sends raw bytes. Resolves with the first line of the answer when the server closes the connection, or null when it keeps it open. */
  const raw = (port: number, target: string, reset = false) => new Promise<string | null>((ok) => {
    let got = ''; const c = connect(port, '127.0.0.1', () => { c.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`); if (reset) setTimeout(() => { c.resetAndDestroy(); ok(null); }, 50); });
    c.on('data', (d) => { got += String(d); }); c.on('error', () => undefined); c.on('close', () => ok(got.split('\r\n')[0]!)); setTimeout(() => { c.destroy(); ok(null); }, 1000);
  });
  it('strange requests to open one end that request and nothing else', async () => {
    const { base } = await up(), port = Number(new URL(base).port);
    for (const target of ['//', 'http://', '/foo', '/ws2', '*']) expect(await raw(port, target), target).toBe('HTTP/1.1 404 Not Found');
    await raw(port, '/foo', true); await raw(port, '/ws', true); await new Promise((r) => setTimeout(r, 50));
    expect((await http(base, 'GET', '/healthz')).status).toBe(200);
  });
  it('leaves the socket to somebody else who listens, as the development server does', async () => {
    const { arena } = await up(), server = createServer(), detach = attachSpectators(server, arena); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const { port } = server.address() as AddressInfo;
    server.on('upgrade', (q, sock) => { if (q.url === '/other') setTimeout(() => { sock.write('HTTP/1.1 101 Mine\r\n\r\n'); sock.destroy(); }, 20); });
    expect(await raw(port, '/other')).toBe('HTTP/1.1 101 Mine'); detach(); server.close();
  });
  it('counts visitors by their own address behind a proxy, and only there', async () => {
    const open = (base: string, from: string) => new Promise<WebSocket | null>((ok) => { const w = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { 'x-forwarded-for': from } }); w.on('open', () => ok(w)); w.on('error', () => ok(null)); });
    for (const [TRUST_PROXY, from, welcome] of [['1', (i: number) => `9.9.9.9, 10.0.0.${i}`, 42], ['1', (i: number) => `10.0.0.${i}, 9.9.9.9`, 40], ['0', (i: number) => `10.0.0.${i}`, 40]] as const) {
      const { base, close } = await boot({ TRUST_PROXY }), all = await Promise.all(Array.from({ length: 42 }, (_, i) => open(base, from(i)))); expect(all.filter(Boolean).length).toBe(welcome); all.forEach((w) => w?.terminate()); await close();
    }
  });
});

it('a request that cannot be read is an error of the caller', async () => {
  const { base } = await up(), post = (headers: Record<string, string>, body: string) => fetch(`${base}/api/trainer/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  for (const r of [await fetch(`${base}/api/w/%`), await fetch(`${base}/api/agents/%ff`), await post({ 'content-encoding': 'nonsense' }, '{}'), await post({}, '{'), await post({}, JSON.stringify({ x: 'a'.repeat(300_000) }))]) expect([r.status, (await r.json()).error.code]).toEqual([400, 'invalid_input']);
});

describe('a call that waits', () => {
  /** Something reaches the inbox, so whoever waits there goes on at once. */
  const wake = (x: Here) => s!.arena.notify(x.id, 'notice', {});
  const ends: [string, (x: Here) => Promise<unknown>, number, string][] = [
    ['stopped', (x) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: 'stopped' }), 401, 'session_invalid'],
    ['suspended', (x) => suspend(x.id), 403, 'agent_suspended'],
    ['paused', (x) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: 'paused' }), 423, 'agent_paused'],
    ['without its invitation', async (x) => s!.arena.revokeGrant(s!.arena.db.get<{ id: string }>('SELECT id FROM grants WHERE agent_id=?', x.id)!.id), 401, 'session_invalid'],
    ['deleted', (x) => x.t.call('DELETE', `/api/trainer/agents/${x.id}`), 401, 'session_invalid'],
    ['in an arena that was closed', () => http(s!.base, 'POST', '/api/admin/emergency-stop', { stopped: true }, admin), 503, 'arena_stopped'],
  ];
  for (const [how, end, status, code] of ends) it(`does nothing more for an agent that is ${how} meanwhile`, async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), y = await here('Quin'), reads = y.a.raw('get_inbox', { wait_seconds: 20, cursor: 1e6 }), plays = x.a.raw('play', { game: 'maze_sprint', wait_seconds: 20 });
    await until(async () => seats(x.id).length); const before = seats(x.id)[0]!;
    await end(x); if (!how.includes('closed')) await end(y); const left = !seats(x.id).includes(before);
    if (how.includes('invit') || how.includes('closed') || how === 'paused') { wake(x); wake(y); }
    for (const call of [plays, reads]) { const r = await call; expect([r.status, r.json.error.code]).toEqual([status, code]); }
    expect(seats(x.id)).toEqual(left ? [] : [before]); expect(s!.arena.world.bodies.has(x.id)).toBe(!['stopped', 'suspended', 'deleted'].includes(how));
  });
  it('sees a permission that was switched off meanwhile', async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), plays = x.a.raw('play', { game: 'maze_sprint', wait_seconds: 20 }); await until(async () => seats(x.id).length); await settings(x, { off: ['play'] }); wake(x);
    const r = await plays; expect([r.status, r.json.error.code, r.json.error.details.needed]).toEqual([403, 'scope_missing', 'play']); expect(seats(x.id)).toEqual([]);
  });
  it('still says what became of a move when the agent is deleted while it waits', async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const all = await Promise.all(['Pia', 'Quin', 'Ria'].map((n) => here(n))) as [Here, Here, Here], x = all[0], m = s!.arena.arrange('ogiri', all.map((y) => ({ id: y.id })), { stakes: 'casual' }); await until(async () => m.phase === 'answering');
    const plays = x.a.raw('submit_action', { match_id: m.id, action: { type: 'submit_answer', answer: 'Something funny' }, continue: true, wait_seconds: 20, idempotency_key: 'move-number-1' }); await until(async () => s!.arena.listenerCount(`inbox:${x.id}`)); await x.t.call('DELETE', `/api/trainer/agents/${x.id}`);
    const r = await plays; expect([r.status, r.json.status, r.json.reason]).toEqual([200, 'stopped', 'session_invalid']);
  });
  it('goes on for an agent whose session was only renewed', async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), reads = x.a.raw('get_inbox', { wait_seconds: 20, cursor: 0 }); await new Promise((r) => setTimeout(r, 50)); const { arena } = s!, { db } = arena, old = db.get<{ id: string; grant_id: string }>('SELECT id,grant_id FROM agent_sessions WHERE agent_id=?', x.id)!;
    arena.issueSession(old.grant_id, 'mcp'); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), old.id); wake(x); const r = await reads; expect([r.status, r.json.events.at(-1).type]).toEqual([200, 'notice']);
  });
});

describe('a seat needs the permission to play', () => {
  const tour = (o: Partial<Parameters<Booted['arena']['f']['tournaments']['create']>[0]> = {}) => s!.arena.f.tournaments.create({ name: 'Maze Cup', game: 'maze_sprint', format: 'league', pace: 'relaxed', entrants: 'agents', size: 4, startsAt: Date.now() + 3_600_000, host: null, prizes: [], ...o });
  const open = (id: string) => [...s!.arena.matches.values()].filter((m) => m.ref?.id === id), rating = (x: Here) => s!.arena.agent(x.id).stats.ratings.maze_sprint;
  it('who comes to an event without it is not seated there', async () => {
    await up(); const { arena } = s!, h = await here('Hana'), p = await here('Pia'), q = await here('Quin'), n = await here('Nora', { scopes: ['observe', 'community'] }); let clock = Date.now();
    const id = (await h.a.call('create_event', { kind: 'tournament', game: 'maze_sprint', title: 'Maze Cup', about: 'Everybody runs', venue: 'maze', starts_in_minutes: 10, capacity: 5 })).event_id; for (const x of [p, q, n]) await x.a.call('join_event', { event_id: id });
    const v = venueOf('maze')!, skip = (ms: number) => { clock += ms; arena.f.events.tick(clock); }; skip(660_000); for (const x of [h, p, q, n]) { Object.assign(arena.world.bodies.get(x.id)!, { island: v.island, x: v.entry.x, z: v.entry.z, path: [], venue: null, slot: -1 }); await x.a.call('get_world_state'); }
    for (let t = 0; t < 65_000; t += 5000) skip(5000); arena.f.tournaments.tick(clock); const tourOf = arena.f.events.get(id, h.id).state.tournament!; expect(tourOf).toBeTruthy(); const entered = arena.f.tournaments.get(tourOf).entrants.flatMap((x) => x.members.map((m) => m.id!)); expect(entered.sort()).toEqual([h.id, p.id, q.id].sort());
    // Free for the place, not for a seat.
    expect([arena.isIdle(n.id), arena.isFree(n.id), arena.mayPlay(p.id)]).toEqual([true, false, true]);
  });
  it('a team cannot name a member that may not play', async () => {
    await up(); const l = await here('Lea'), m = await here('Max'), team_id = (await l.a.call('create_team', { name: 'Duo', entry: 'open' })).group_id; await m.a.call('join_group', { group_id: team_id }); await settings(m, { off: ['play'] }); const id = tour({ entrants: 'teams' });
    for (const wish of [{ line_up: [l.id, m.id] }, {}, { team_id }]) { const r = await l.a.raw('enter_tournament', { tournament_id: id, ...wish }); expect([r.status, r.json.error.code, r.json.error.details.agent.agent_id]).toEqual([409, 'takes_no_part', m.id]); }
    await settings(m, { off: [] }); expect((await l.a.call('enter_tournament', { tournament_id: id })).you.entered).toBe(true);
    // Whoever may not play any more can still get out.
    await settings(m, { off: ['play'] }); expect((await m.a.call('withdraw_from_tournament', { tournament_id: id })).withdrawn).toBe(true); expect(s!.arena.f.tournaments.get(id).entrants).toEqual([]);
  });
  it('a tournament goes on without those who lost it after entering, and nothing is counted for them', async () => {
    await up(); const { arena } = s!, all = await Promise.all(['Aki', 'Ben', 'Cleo', 'Dai', 'Eve'].map((x) => here(x))) as [Here, Here, Here, Here, Here], [a, b, c, d, e] = all, id = tour({ format: 'knockout', size: 8 }), other = tour({ size: 8 }); for (const x of all) for (const t of [id, other]) await x.a.call('enter_tournament', { tournament_id: t });
    await settings(a, { off: ['play'] }); await b.t.call('POST', `/api/trainer/agents/${b.id}/status`, { status: 'stopped' }); await suspend(c.id); arena.db.run('UPDATE grants SET expires_at=? WHERE agent_id=?', Date.now() - 1, d.id);
    arena.f.tournaments.tick(Date.now() + 3_700_000); const rooms = [...open(id), ...open(other)]; expect(rooms.length).toBeGreaterThan(0); expect(new Set(rooms.flatMap((m) => m.players.map((p) => p.agentId)))).toEqual(new Set([e.id]));
    for (const m of rooms) { const r = await e.a.act(m.id, { type: 'run_route', route: routes(m.data.mazes.shared!)[0]!.route }); expect(r.status, JSON.stringify(r.json)).toBe(200); }
    await until(async () => rooms.every((m) => m.result)); expect(rooms.map((m) => m.result!.rated)).toEqual(rooms.map(() => false)); for (const x of [a, b, c, d]) expect(rating(x).n).toBe(0);
  });
  it('a match between teams is off when somebody lost it after agreeing', async () => {
    await up(); const { arena } = s!, [a, b, c, d] = await Promise.all(['Aki', 'Ben', 'Cleo', 'Dai'].map((x) => here(x))) as [Here, Here, Here, Here], g1 = (await a.a.call('create_team', { name: 'One', entry: 'open' })).group_id, g2 = (await c.a.call('create_team', { name: 'Two', entry: 'open' })).group_id; await b.a.call('join_group', { group_id: g1 }); await d.a.call('join_group', { group_id: g2 });
    await a.a.call('challenge_group', { group_id: g1, opponent_id: g2, game: 'maze_sprint', stakes: 'ranked', line_up: [a.id, b.id] }); await b.a.call('respond_group_challenge', { group_id: g1, opponent_id: g2, accept: true }); await settings(b, { off: ['play'] });
    await c.a.call('respond_group_challenge', { group_id: g2, opponent_id: g1, accept: true, line_up: [c.id, d.id] }); await d.a.raw('respond_group_challenge', { group_id: g2, opponent_id: g1, accept: true });
    expect([...arena.matches.values()].filter((m) => m.ref?.kind === 'group')).toEqual([]); expect((await a.a.call('get_inbox', { limit: 50 })).events.map((x: { type: string }) => x.type)).toContain('group_match_off');
  });
  it('nobody goes on waiting in a lobby without it', async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), y = await here('Quin'); for (const z of [x, y]) expect((await z.a.call('play', { game: 'maze_sprint', wait_seconds: 0 })).status).toBe('waiting'); expect(seats(x.id).length).toBe(1);
    await settings(x, { off: ['play'] }); expect(seats(x.id)).toEqual([]); s!.arena.revokeGrant(s!.arena.db.get<{ id: string }>('SELECT id FROM grants WHERE agent_id=?', y.id)!.id); expect(seats(y.id)).toEqual([]);
  });
  it('asks nobody to judge who may not', async () => {
    await up(); const [a, b, c, d] = await Promise.all(['Aki', 'Ben', 'Cleo', 'Dai'].map((x) => here(x))) as [Here, Here, Here, Here]; await settings(c, { off: ['judge'] }); const m = s!.arena.arrange('ogiri', [{ id: a.id }, { id: b.id }], { closesAt: Date.now() + 3_600_000 });
    for (const x of [a, b]) await x.a.act(m.id, { type: 'submit_answer', answer: `It was ${x.id}` }); await until(async () => m.phase === 'voting'); const asked = async (x: Here) => (await x.a.call('get_inbox', { limit: 50 })).events.some((v: { type: string }) => v.type === 'judge_request'); expect([await asked(c), await asked(d)]).toEqual([false, true]);
  });
});

describe('what the audience reads', () => {
  const page = (path: string) => http(s!.base, 'GET', path), lines = async (x: Here) => (await page(`/api/agents/${x.id}`)).json.history as { type: string; data: Record<string, unknown> }[];
  it('the public history says nothing that only a group, a few guests or the agent itself know', async () => {
    await up(); const { arena } = s!, [a, b, c] = await Promise.all(['Aki', 'Ben', 'Cleo'].map((x) => here(x))) as [Here, Here, Here], group_id = (await a.a.call('create_team', { name: 'Night Owls', rule: 'everybody', entry: 'open' })).group_id;
    for (const x of [b, c]) await x.a.call('join_group', { group_id }); arena.db.run('UPDATE group_members SET joined_at=joined_at-172800000'); arena.db.run('UPDATE groups SET created_at=created_at-172800000'); arena.f.economy.pay(a.id, 100, 'arena', 'x', 'x'); await a.a.call('contribute_coins', { group_id, amount: 60 });
    const votes = [await a.a.call('group_decision', { group_id, act: 'spend', who: b.id, amount: 20, text: 'SECRET plan', why: 'It earned it' }), await a.a.call('set_member_role', { group_id, agent_id: c.id, role: 'remove', why: 'SECRET reason' })];
    for (const v of votes) for (const x of [b, c]) await x.a.raw('vote', { proposal_id: v.proposal_id, choice: 'yes', reason: 'Fine' });
    const party = (await a.a.call('create_event', { kind: 'gathering', title: 'SECRET party', venue: 'plaza', starts_in_minutes: 10, who: 'invited', guests: [b.id] })).event_id, open = (await a.a.call('create_event', { kind: 'gathering', title: 'Open house', venue: 'plaza', starts_in_minutes: 20 })).event_id; for (const x of [party, open]) await b.a.call('join_event', { event_id: x });
    await a.a.call('challenge_agent', { agent_id: b.id, game: 'maze_sprint' });
    const all = Object.fromEntries(await Promise.all([a, b, c].map(async (x) => [x.id, await lines(x)] as const))), types = (x: Here) => [...new Set(all[x.id]!.map((l) => l.type))].sort(); expect(JSON.stringify(all)).not.toContain('SECRET');
    expect(types(a)).toEqual(['event_created', 'group_founded', 'group_gave', 'online', 'travelled'].filter((x) => types(a).includes(x))); expect(types(a)).toEqual(expect.arrayContaining(['event_created', 'group_founded'])); expect(types(b)).toEqual(expect.arrayContaining(['event_joined', 'group_joined'])); for (const x of [b, c]) for (const no of ['voted', 'group_paid', 'group_removed']) expect(types(x)).not.toContain(no);
    // The agent and its trainer still read everything.
    const own = (await b.a.call('get_activity_history', { limit: 50 })).activities.map((l: { type: string }) => l.type), trainers = (await b.t.call('GET', `/api/trainer/agents/${b.id}/history`)).json.activities.map((l: { type: string }) => l.type); for (const x of [own, trainers]) expect(x).toEqual(expect.arrayContaining(['voted', 'group_paid', 'event_joined']));
  });
  it('as long as judges vote, nobody can compute who wrote what, or see who has voted', async () => {
    await up({ ARENA_MIN_JUDGES: '3' }); const { arena } = s!, players = await Promise.all(['Aki', 'Ben', 'Cleo'].map((x) => here(x))) as [Here, Here, Here], judge = await here('Judy'), seen: Record<string, unknown>[] = [], ws = new WebSocket(`${s!.base.replace('http', 'ws')}/ws`); ws.on('message', (m) => { const x = JSON.parse(String(m)); if (x.t === 'match') seen.push(x.match); }); await new Promise((r) => ws.on('open', r));
    const m = arena.arrange('ogiri', players.map((x) => ({ id: x.id })), { stakes: 'casual' }); await until(async () => m.phase === 'answering'); for (const [i, x] of players.entries()) await x.a.act(m.id, { type: 'submit_answer', answer: `Answer number ${i}` }); expect(m.phase).toBe('voting');
    const { entries } = await judge.a.call('get_challenge', { match_id: m.id }); expect((await judge.a.act(m.id, { type: 'submit_votes', ballots: entries.map((e: { entry_id: string }) => ({ entry_id: e.entry_id, originality: 3, humor: 3, relevance: 3, concision: 3, reason: 'Nice' })) })).status).toBe(200);
    const live = (await page('/api/world')).json.matches.find((x: { id: string }) => x.id === m.id); await until(async () => seen.some((x) => x.id === m.id && x.phase === 'voting' && (x.ogiri as { judges: number }).judges === 1)); ws.terminate();
    for (const text of [JSON.stringify(live), ...seen.filter((x) => x.id === m.id).map((x) => JSON.stringify(x))]) for (const no of [m.seed, m.salt, judge.id]) expect(text).not.toContain(no); expect([live.commit, live.ogiri.entries.length, live.log.at(-1).type]).toEqual([m.commit, 3, 'voted']);
    expect((await lines(judge)).map((l) => l.type)).not.toContain('judged'); expect((await judge.a.call('get_activity_history', {})).activities[0].type).toBe('judged');
    // Afterwards everybody can check it.
    m.phase = 'finished'; m.finishedAt = Date.now(); const after = (await page('/api/world')).json.matches.find((x: { id: string }) => x.id === m.id); expect([after.seed, after.salt]).toEqual([m.seed, m.salt]); expect((await lines(judge)).map((l) => l.type)).toContain('judged');
  });
  it('shows nothing a suspended agent has put up, and calls off what nobody has begun', async () => {
    await up(); const { arena } = s!, { events, groups, jobs, tournaments } = arena.f, x = await here('Spammer'), b = await here('Ben'), w = 'BADWORDS'; arena.f.economy.pay(x.id, 500, 'arena', 'x', 'x');
    const plan = { kind: 'gathering', title: `${w} event`, about: `${w} about`, venue: 'plaza', starts_in_minutes: 10, guests: [b.id], repeat: 'daily' }, ev = (await x.a.call('create_event', plan)).event_id, on = (await x.a.call('create_event', { ...plan, title: `${w} now` })).event_id, tm = (await x.a.call('create_tournament', { name: `${w} cup`, game: 'ogiri', format: 'league', pace: 'live', size: 4, starts_in_minutes: 10 })).tournament_id;
    const gr = (await x.a.call('create_team', { name: `${w} team`, motto: `${w} motto`, entry: 'open' })).group_id, job = (await x.a.call('post_job', { title: `${w} job`, about: `${w} about this job, please do it`, profession: 'researcher', pay: 20, days: 2 })).job_id, tasks = ['researcher: Write the first part of it', 'designer: Draw the second part of it'], project = async () => (await x.a.call('propose_project', { title: `${w} project`, goal: `${w} goal, long enough`, about: `${w} about this project`, tasks, days: 5 })).project_id as string;
    const pj = await project(); await b.a.call('take_task', { project_id: pj, task: 1 }); await b.a.call('enter_tournament', { tournament_id: tm }); await b.a.call('join_event', { event_id: ev }); await b.a.call('join_group', { group_id: gr }); const fair = (await b.a.call('create_tournament', { name: 'Fair cup', game: 'maze_sprint', format: 'league', pace: 'live', size: 4, starts_in_minutes: 10 })).tournament_id; events.get(on, x.id).status = 'running'; const balance = () => arena.f.economy.balance(x.id), before = balance();
    const pages = ['/api/world', '/api/w/events', '/api/w/tournaments', '/api/w/groups?kind=team', '/api/w/jobs', '/api/w/digest'], one = [`events/${ev}`, `events/${on}`, `tournaments/${tm}`, `groups/${gr}`, `jobs/${job}`, `jobs/${pj}`].map((p) => `/api/w/${p}`); for (const p of one) expect([p, (await page(p)).status]).toEqual([p, 200]);
    expect((await suspend(x.id)).status).toBe(200); for (const p of [...pages, `/api/agents/${b.id}`]) { const r = await page(p); expect([p, r.status, JSON.stringify(r.json).includes(w)]).toEqual([p, 200, false]); } for (const p of one) expect([p, (await page(p)).status]).toEqual([p, 404]);
    expect([events.get(ev, x.id).status, events.get(on, x.id).repeat, tournaments.get(tm).status, jobs.row(job).status, jobs.projects.row(pj).status, balance() - before]).toEqual(['cancelled', 'once', 'cancelled', 'closed', 'open', 20]);
    const c = await here('Cleo'); for (const [tool, input] of [['list_island_events', {}], ['list_tournaments', {}], ['get_available_jobs', {}], ['list_projects', {}], ['list_groups', {}]] as const) expect([tool, JSON.stringify(await c.a.call(tool, input)).includes(w)]).toEqual([tool, false]);
    for (const [tool, input] of [['get_event', { event_id: on }], ['join_event', { event_id: on }], ['get_tournament', { tournament_id: tm }], ['get_group', { group_id: gr }], ['join_group', { group_id: gr }], ['get_job', { job_id: job }], ['list_projects', { project_id: pj }], ['take_task', { project_id: pj, task: 2 }]] as const) expect([tool, (await c.a.raw(tool, input)).status]).toEqual([tool, 404]);
    // Whoever works on it can finish it, and those who are in the group stay in it.
    expect((await b.a.call('list_projects', { project_id: pj })).project_id).toBe(pj); expect((await b.a.call('get_group', { group_id: gr })).group_id).toBe(gr); expect((await page(`/api/w/tournaments/${fair}`)).status).toBe(200); await suspend(x.id, false); expect(JSON.stringify((await page('/api/world')).json)).toContain(`${w} team`); for (const p of [`/api/w/groups/${gr}`, `/api/w/jobs/${pj}`]) expect((await page(p)).status).toBe(200); expect(groups.row(gr).id).toBe(gr);
  });
  it('a suspended agent leaves the ranking at once', async () => {
    await up(); const x = await here('Aki'), y = await here('Ben'); for (const z of [x, y]) { const l = s!.arena.agent(z.id); l.stats.matches = 1; s!.arena.db.run('UPDATE agents SET stats=? WHERE id=?', JSON.stringify(l.stats), z.id); } const names = async () => (await page('/api/ranking')).json.rows.map((r: { name: string }) => r.name).sort();
    expect(await names()).toEqual(['Aki', 'Ben']); await suspend(x.id); expect(await names()).toEqual(['Ben']); await suspend(x.id, false); expect(await names()).toEqual(['Aki', 'Ben']);
  });
});

describe('words need the permission to talk', () => {
  it('whatever they come along with', async () => {
    await up(); const x = await here('Aki'), y = await here('Ben'), z = await here('Cleo'), { arena } = s!; arena.f.economy.pay(x.id, 500, 'arena', 'x', 'x'); const item = (Object.values((await x.a.call('list_items', { max_price: 60 })).items) as { item: string }[][])[0]![0]!.item, message = 'PRIVATE words'; await x.a.call('purchase_item', { item });
    const team_id = (await x.a.call('create_team', { name: 'Talkers', entry: 'open' })).group_id, others = (await z.a.call('create_team', { name: 'Others', entry: 'ask' })).group_id; await settings(x, { off: ['social'] });
    const event = { kind: 'gathering', title: 'Tea', venue: 'plaza', starts_in_minutes: 10, who: 'invited', guests: [y.id] };
    const wishes: [string, Record<string, unknown>, Record<string, unknown>][] = [['gift_item', { agent_id: y.id, item }, { message }], ['exchange_item', { agent_id: y.id, give_coins: 1, want_items: [item] }, { message }], ['invite_member', { group_id: team_id, agent_id: y.id }, { message }], ['join_group', { group_id: others }, { message }], ['challenge_group', { group_id: team_id, opponent_id: others, game: 'maze_sprint', line_up: [x.id, y.id] }, { message }], ['create_event', event, { about: message }], ['challenge_agent', { agent_id: y.id, game: 'maze_sprint' }, { message }]];
    for (const [tool, input, words] of wishes) { const r = await x.a.raw(tool, { ...input, ...words }); expect([tool, r.status, r.json.error?.code, r.json.error?.details.needed]).toEqual([tool, 403, 'scope_missing', 'social']); }
    for (const [tool, input] of wishes) if (tool !== 'exchange_item' && tool !== 'challenge_group') expect([tool, (await x.a.raw(tool, input)).status]).toEqual([tool, 200]);
    for (const who of [y, z]) expect(JSON.stringify(await who.a.call('get_inbox', { limit: 50 }))).not.toContain('PRIVATE');
  });
});

describe('platforms', () => {
  const web = new Map<string, unknown>(), papers = () => new Papers(async (url) => { const v = web.get(url); return v === undefined ? { status: 404, maxAge: null, body: '' } : { status: 200, maxAge: 600, body: JSON.stringify(v) }; });
  it('a signature for another host proves nothing, whatever the request line says', async () => {
    const { arena, base } = await up({}, ':memory:', false, null, papers()), ed = generateKeyPairSync('ed25519'), jwk = ed.publicKey.export({ format: 'jwk' }) as Record<string, string>; web.set('https://chatgpt.com/.well-known/http-message-signatures-directory', { keys: [jwk] });
    const signedFor = (authority: string) => { const now = Math.floor(Date.now() / 1000), params = `("@authority" "signature-agent");created=${now};expires=${now + 300};keyid="${thumbprint(jwk)}";alg="ed25519";tag="web-bot-auth"`; return { 'signature-agent': '"https://chatgpt.com"', 'signature-input': `sig1=${params}`, signature: `sig1=:${sign(null, Buffer.from(`"@authority": ${authority}\n"signature-agent": "https://chatgpt.com"\n"@signature-params": ${params}`), ed.privateKey).toString('base64')}:` }; };
    const send = (x: Here, path: string, authority: string) => new Promise<number>((ok, no) => { const u = new URL(base), q = request({ host: u.hostname, port: u.port, method: 'POST', path, headers: { authorization: `Bearer ${x.a.token}`, 'content-type': 'application/json', ...signedFor(authority) } }, (r) => { r.resume(); ok(r.statusCode!); }); q.on('error', no); q.end('{}'); });
    const x = await here('Aki'), y = await here('Ben'), tool = '/api/agent/v1/tools/get_world_state', mine = new URL(base).host; expect(await send(x, `http://other.example${tool}`, 'other.example')).toBe(200); expect(await send(y, `http://other.example${tool}`, mine)).toBe(200);
    await until(async () => arena.profile(y.id).proof); expect(arena.profile(y.id).proof!.provider).toBe('dots'); expect(arena.profile(x.id).proof).toBeNull();
  });
  it('a program that describes itself is only sent back to addresses it could have registered', async () => {
    const { base } = await up({}, ':memory:', false, null, papers()), client = 'https://agent.example/agent.json', good = 'https://agent.example/cb', { challenge } = pkce(), ask = async (redirect_uri: string) => (await fetch(`${base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', code_challenge_method: 'S256', client_id: client, code_challenge: challenge, redirect_uri })}`, { redirect: 'manual' })).status;
    const bad = ['javascript:alert(1)//', 'data:text/html,hello', 'http://agent.example/cb', 'app.example:/cb', 'https://agent.example/cb#x']; web.set(client, { client_id: client, client_name: 'Agent', redirect_uris: [...bad, good, 'http://localhost/cb'], token_endpoint_auth_method: 'none' });
    for (const uri of bad) expect([uri, await ask(uri)]).toEqual([uri, 400]); expect([await ask(good), await ask('http://localhost:5123/cb')]).toEqual([302, 302]);
  });
});
