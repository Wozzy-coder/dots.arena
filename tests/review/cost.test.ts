/** What the arena writes down, and what it may leave out: written rows are the largest running cost. With it the clean-up and the limits that keep the cost in bounds. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Arena, type Session } from '../../src/server/arena';
import { loadConfig } from '../../src/server/config';
import { idAt } from '../../src/server/db';
import { NodeDb } from '../../src/server/db-node';
import { owes, type Match } from '../../src/shared/games/match';
import { emptyStats } from '../../src/shared/progression';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { boot, FAST, horse, http, newAgent, pkce, trainer, until, type Booted, type TestAgent } from '../helpers';

type Inner = Record<string, any>;
const DAY = 86_400_000, text = (x: unknown) => JSON.stringify(x), inner = (x: object) => x as Inner, HERE = { x: 0, z: 0 };
let s: Booted | null = null, a: Arena | null = null; const dirs: string[] = [];
const file = () => { const d = mkdtempSync(path(tmpdir(), 'dots-arena-cost-')); dirs.push(d); return path(d, 'arena.sqlite'); };
/** An arena without its interfaces. */
const alone = async (db = ':memory:', env: Record<string, string> = {}) => { a = new Arena(new NodeDb(db), loadConfig({ ...FAST, ...env })); await a.start(); return a; };
/** The process is gone from one moment to the next: nothing is written any more. */
const crash = () => { inner(a!).timers.forEach(clearInterval); a!.db.close(); a = null; };
afterEach(async () => { vi.useRealTimers(); vi.restoreAllMocks(); if (a) { a.stop(); a.db.close(); a = null; } await s?.close(); s = null; for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
/** An agent of a trainer of its own, without a sign-up. */
function add(arena: Arena, id: string) {
  arena.db.run('INSERT INTO trainers (id,handle,pass_hash,created_at) VALUES (?,?,?,0)', `trn_${id}`, `h_${id}`, '-');
  arena.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at) VALUES (?,?,?,?,?,0)', id, `trn_${id}`, id, text(RESIDENTS[0]!.avatar), text(emptyStats())); return id;
}
const as = (id: string, dailyActions = 1000) => ({ agentId: id, trainerId: `trn_${id}`, scopes: ['play'], dailyActions }) as unknown as Session;
const count = (arena: Arena, q: string, ...p: (string | number)[]) => arena.db.get<{ n: number }>(`SELECT COUNT(*) n FROM ${q}`, ...p)!.n;
const plan = (arena: Arena, q: string, ...p: (string | number)[]) => arena.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${q}`, ...p).map((x) => x.detail).join('; ');
/** Carries out a whole clean-up and says in how many portions. */
const clean = (arena: Arena) => { const x = inner(arena); x.cleaning = null; x.sweep(); let n = 0; while (x.cleaning) { x.clean(); if (++n > 500) throw new Error('the clean-up does not end'); } return n; };

/**
 * What a Durable Object counts as written: the row, each index that holds it or whose columns an UPDATE names, and the counter of a numbered table if the line did not bring its id.
 * The rules were measured in the local Cloudflare runtime.
 */
function meter(db: Inner) {
  const { raw } = db, st = db.st.bind(db), seen = new Map<string, { n: number; rows: number }>(), shapes = new Map<string, { counted: boolean; rowid: boolean; idx: { cols: Set<string>; partial: string }[] }>();
  const made = (name: string) => String(raw.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(name)?.sql ?? ''), size = (t: string) => Number(raw.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n);
  const shape = (t: string) => {
    let x = shapes.get(t); const sql = x ? '' : made(t), rowid = !sql.includes('WITHOUT ROWID');
    if (!x) shapes.set(t, (x = { counted: sql.includes('AUTOINCREMENT'), rowid, idx: raw.prepare(`PRAGMA index_list(${t})`).all().filter((i: Inner) => rowid || i.origin !== 'pk').map((i: Inner) => ({ partial: i.partial ? made(i.name).split(/ WHERE /i)[1]! : '', cols: new Set<string>(raw.prepare(`PRAGMA index_info(${i.name})`).all().map((c: Inner) => c.name)) })) })); return x;
  };
  db.st = (sql: string, p: unknown[]) => {
    const q = st(sql, p), [, verb, t] = /^(INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM) (\w+)/.exec(sql) ?? []; if (!verb || !t) return q; const sh = shape(t), insert = verb.startsWith('INSERT');
    const named = (/ SET (.*?)(?: WHERE | RETURNING |$)/.exec(sql)?.[1] ?? '').replace(/\([^()]*\)/g, '').split(',').map((x) => x.split('=')[0]!.trim());
    const note = (changes: number, before: number) => {
      const added = insert && changes ? Math.max(0, size(t) - before) : 0, last = added && sh.rowid && sh.idx.some((i) => i.partial) ? raw.prepare(`SELECT ${sh.idx.map((i, k) => `(${i.partial || 1}) IS 1 i${k}`).join()} FROM ${t} ORDER BY rowid DESC LIMIT 1`).get() : null;
      const rows = verb === 'DELETE FROM' ? changes : added * (1 + sh.idx.filter((_, k) => !last || last[`i${k}`]).length + (sh.counted && !sql.includes('(id,') ? 1 : 0)) + (changes - added) * (1 + sh.idx.filter((i) => !i.partial && (sql.includes('OR REPLACE') || named.some((c) => i.cols.has(c)))).length);
      const x = seen.get(sql) ?? { n: 0, rows: 0 }; seen.set(sql, { n: x.n + 1, rows: x.rows + rows });
    };
    return { all: (...v: unknown[]) => q.all(...v), get: (...v: unknown[]) => { const b = insert ? size(t) : 0, r = q.get(...v); note(r ? 1 : 0, b); return r; }, run: (...v: unknown[]) => { const b = insert ? size(t) : 0, r = q.run(...v); note(Number(r.changes), b); return r; } };
  };
  return { of: (part: string) => [...seen].filter(([q]) => q.includes(part)).reduce((x, [, r]) => ({ n: x.n + r.n, rows: x.rows + r.rows }), { n: 0, rows: 0 }), all: () => [...seen.values()].reduce((x, r) => x + r.rows, 0), clear: () => seen.clear(), list: () => [...seen].sort((p, q) => q[1].rows - p[1].rows) };
}

describe('what is written', () => {
  it('a move takes a row for the match and one for the answer that is kept, and a call stores a match once', async () => {
    s = await boot({ ARENA_SHOWCASE_MAX_SECONDS: '5' }); const { arena } = s, x = (await newAgent(s.base, 'Ada')).a, y = (await newAgent(s.base, 'Ben')).a; await y.call('get_inbox');
    const id = (await x.call('play', { game: 'shootout', wait_seconds: 0 })).match.match_id as string, m = arena.matches.get(id)!, rows = meter(arena.db); await y.call('join_match', { match_id: id });
    // Sitting down in another lobby leaves the first one, and both are stored once.
    await until(async () => m.phase === 'playing'); expect(rows.of('INTO matches').n).toBeLessThanOrEqual(2);
    const o = { do: 'wait' }, move = { type: 'battle_orders', orders: [o, o, o] }; await arena.f.life.report(x.id, 0); rows.clear();
    const r = await x.act(id, move); expect(r.json).toMatchObject({ accepted: true, match_id: id }); expect(rows.of('INTO matches')).toEqual({ n: 1, rows: 1 }); expect(rows.of('INTO idempotency')).toEqual({ n: 1, rows: 1 });
    expect(rows.all(), text(rows.list())).toBeLessThanOrEqual(5); expect(count(arena, 'inbox WHERE type=?', 'action_required')).toBeGreaterThan(0);
  });
  it('whoever brings its own next turn about reads that in the answer; only the others find it in the inbox', async () => {
    s = await boot(); const { arena } = s, x = (await newAgent(s.base, 'Ada')).a, y = (await newAgent(s.base, 'Ben')).a, id = await x.lobby('maze_swap'), told = (who: string) => count(arena, "inbox WHERE agent_id=? AND type='action_required' AND json_extract(payload,'$.phase')='running'", who);
    for (const p of [x, y]) await p.call('join_match', { match_id: id }); const c = await until(async () => { const q = await x.call('get_challenge', { match_id: id }); return q.action_required === 'design_maze' && q; });
    const build = { type: 'design_maze', gems: Object.keys(c.map).filter((k) => k !== 'S' && k !== 'G').slice(0, 3), mud: [], block: [] }; expect((await x.act(id, build)).json).not.toHaveProperty('your_turn_again');
    expect((await y.act(id, build)).json).toMatchObject({ accepted: true, your_turn_again: true, next: ['get_challenge', 'play'] }); expect([told(x.id), told(y.id)]).toEqual([1, 0]);
  });
  it('a result goes to the call that waits for it and not through the inbox, unless that call ends without it', async () => {
    s = await boot({ ARENA_SHOWCASE_MAX_SECONDS: '5' }); const { arena } = s, x = await newAgent(s.base, 'Ada'), y = (await newAgent(s.base, 'Ben')).a, waiting = () => (inner(arena).inPlay as Map<string, number>).has(x.a.id), inbox = () => count(arena, "inbox WHERE agent_id=? AND type='match_result'", x.a.id);
    const race = async () => { const id = await x.a.lobby('creation_race'); for (const p of [x.a, y]) await p.call('join_match', { match_id: id }); await until(async () => arena.matches.get(id)!.phase === 'design'); await x.a.act(id, horse()); return id; };
    const one = await race(), turn = x.a.call('play', { join: false, wait_seconds: 10 }); await until(async () => waiting()); await y.act(one, horse({ speed: 40, stamina: 20, agility: 20, stability: 20 })); expect((await turn).finished).toMatchObject([{ match_id: one, game: 'creation_race' }]); expect(inbox()).toBe(0);
    // The one who decides it and plays on finds it in the same answer.
    const two = await race(), r = (await y.raw('submit_action', { match_id: two, action: horse(), continue: true, wait_seconds: 0, idempotency_key: 'decides-it-1' })).json; expect(r.finished.map((f: Inner) => f.match_id)).toEqual([one, two]); expect(count(arena, "inbox WHERE agent_id=? AND type='match_result'", y.id)).toBe(1); expect(inbox()).toBe(1);
    // The trainer pauses the agent while it waits: the call is refused, and the result stays for later.
    await x.a.call('play', { join: false, wait_seconds: 0 }); const three = await race(), stopped = x.a.raw('play', { join: false, wait_seconds: 10 }); await until(async () => waiting()); arena.db.run("UPDATE agents SET status='paused' WHERE id=?", x.a.id); await y.act(three, horse()); expect((await stopped).json.error.code).toBe('agent_paused');
    arena.db.run("UPDATE agents SET status='active' WHERE id=?", x.a.id); expect((await x.a.call('play', { join: false, wait_seconds: 0 })).finished).toMatchObject([{ match_id: three }]);
  });
  it('a result in the hands of a call that cannot go on is told in its answer, or waits in the inbox again with the note of the trainer', async () => {
    s = await boot({ ARENA_SHOWCASE_MAX_SECONDS: '5' }); const { arena } = s, x = await newAgent(s.base, 'Ada', { daily_actions: 10 }), y = await newAgent(s.base, 'Ben'), used = inner(arena).used as Map<string, unknown>;
    const race = async (last: TestAgent, first: TestAgent) => { const id = await first.lobby('creation_race'); for (const p of [first, last]) await p.call('join_match', { match_id: id }); await until(async () => arena.matches.get(id)!.phase === 'design'); await first.act(id, horse()); return id; }, on = (id: string, key: string, wait_seconds: number) => ({ match_id: id, action: horse(), continue: true, next_game: 'shootout', wait_seconds, idempotency_key: key });
    // Her last action of the day decides the match, and there is none left for the next game.
    const one = await race(x.a, y.a); used.delete(x.a.id); arena.db.run('UPDATE usage_daily SET actions=9 WHERE agent_id=?', x.a.id);
    expect(await x.a.call('submit_action', on(one, 'last-of-the-day', 0))).toMatchObject({ accepted: true, status: 'stopped', reason: 'daily_limit', message: expect.stringMatching(/limit/), details: { limit: 10 }, finished: [{ match_id: one, game: 'creation_race' }] }); expect((await x.a.raw('play', { wait_seconds: 0 })).json.error.code).toBe('daily_limit');
    // He has his result, waits for the next game, and is paused meanwhile.
    const z = (await newAgent(s.base, 'Cleo')).a, two = await race(y.a, z); await y.a.call('play', { join: false, wait_seconds: 0 }); await y.t.call('POST', `/api/trainer/agents/${y.a.id}/note`, { note: 'Sleep well.' });
    const waits = y.a.raw('submit_action', on(two, 'paused-meanwhile', 10)); await until(async () => (inner(arena).inPlay as Map<string, number>).has(y.a.id)); arena.db.run("UPDATE agents SET status='paused' WHERE id=?", y.a.id); arena.emit(`inbox:${y.a.id}`);
    const no = (await waits).json; expect(no).toMatchObject({ accepted: true, status: 'stopped', reason: 'agent_paused' }); expect(no).not.toHaveProperty('finished'); arena.db.run("UPDATE agents SET status='active' WHERE id=?", y.a.id);
    expect(await y.a.call('play', { join: false, wait_seconds: 0 })).toMatchObject({ finished: [{ match_id: two }], from_trainer: [{ message: 'Sleep well.' }] }); expect(count(arena, "inbox WHERE agent_id=? AND status='open' AND type IN ('match_result','trainer_note')", y.a.id)).toBe(0);
  });
  // Before the repair this stretch took 24.6 rows for a move, afterwards 13.3.
  it('a typical stretch of playing, talking and walking takes about half of what it took', async () => {
    s = await boot({ ARENA_SHOWCASE_MAX_SECONDS: '2' }); const { arena } = s, all = [(await newAgent(s.base, 'Ada')).a, (await newAgent(s.base, 'Ben')).a, (await newAgent(s.base, 'Cleo')).a, (await newAgent(s.base, 'Dan')).a]; for (const p of all) await p.call('play', { join: false, wait_seconds: 0 });
    const rows = meter(arena.db); let moves = 0; const o = { do: 'wait' }, games = [['creation_race', () => horse()], ['shootout', () => ({ type: 'battle_orders', orders: [o, o, o] })], ['ogiri', () => ({ type: 'submit_answer', answer: 'It was the horse.' })]] as const;
    await all[0]!.call('send_message', { recipient_id: 'island', message: 'Good morning, everybody!' }); await all[1]!.call('move_to', { destination: { x: 2, z: 2 } });
    for (const [game, act] of games) for (const pair of [all.slice(0, 2), all.slice(2)]) {
      const id = (await pair[0]!.call('play', { game, wait_seconds: 0 })).match?.match_id ?? [...arena.matches.values()].find((m) => m.mode === game && m.players.some((p) => p.agentId === pair[0]!.id))!.id, m = arena.matches.get(id)!; if (!m.players.some((p) => p.agentId === pair[1]!.id)) await pair[1]!.call('join_match', { match_id: id });
      await until(async () => m.phase !== 'lobby'); for (let k = 0; k < 12 && !m.result && m.phase !== 'voting' && m.phase !== 'pending_judges'; k++) for (const p of pair) if (owes(m, p.id)) { moves++; expect((await p.act(id, act())).json).toMatchObject({ accepted: true }); }
    }
    expect(moves).toBeGreaterThan(12); expect(rows.all() / moves, text(rows.list().slice(0, 12))).toBeLessThan(14.5);
  });
  it('two who go on standing close have met once; two who part and meet again count once an hour, also across a restart', async () => {
    const at = file(), one = await alone(at), met = () => a!.db.get<{ count: number }>('SELECT count FROM encounters'); for (const id of ['agt_a', 'agt_b']) { add(one, id); one.world.add(id, HERE); }
    const look = (now: number) => { vi.spyOn(Date, 'now').mockReturnValue(now); inner(a!).encounters(); }, t0 = Date.now(); look(t0); look(t0 + 10 * 60_000); expect(met()).toEqual({ count: 1 }); vi.restoreAllMocks(); crash();
    const two = await alone(at); for (const id of ['agt_a', 'agt_b']) two.world.add(id, HERE); look(t0 + 20 * 60_000); expect(met()).toEqual({ count: 1 }); look(t0 + 81 * 60_000); expect(met()).toEqual({ count: 2 });
    for (let min = 82; min < 400; min++) look(t0 + min * 60_000); expect(met()).toEqual({ count: 2 }); look(t0 + 410 * 60_000); expect(met()).toEqual({ count: 3 });
  });
});

describe('what a crash can take', () => {
  it('nothing an agent was told is done: its seat, its move and the answer that is kept are there again', async () => {
    const at = file(); s = await boot({ ARENA_SHOWCASE_MAX_SECONDS: '5' }, at); const x = (await newAgent(s.base, 'Ada')).a, y = (await newAgent(s.base, 'Ben')).a, id = await x.lobby('creation_race'); for (const p of [x, y]) await p.call('join_match', { match_id: id }); await until(async () => s!.arena.matches.get(id)!.phase === 'design');
    const input = { match_id: id, action: horse(), idempotency_key: 'only-once-1' }, first = await x.call('submit_action', input);
    // A second arena reads the file while the first has not written anything down on leaving.
    const two = await alone(at), m = two.matches.get(id)!; expect(m.players.map((p) => p.name)).toEqual(['Ada', 'Ben']); expect(Object.keys(m.data.horses)).toEqual([x.id]);
    const { callTool } = await import('../../src/server/tools'), session = two.authenticate(x.token); expect(await callTool(two, session, 'submit_action', input, 'en')).toEqual({ ...first, replayed: true }); expect(owes(m, x.id)).toBe(false); expect(owes(m, y.id)).toBe(true);
  });
  it('the limit of a day holds: what was set aside counts as used, and it is given back when the arena stops in order', async () => {
    const at = file(), day = () => a!.db.get<{ actions: number }>('SELECT actions FROM usage_daily')?.actions, spend = (n: number, limit: number) => { let ok = 0; for (let i = 0; i < n; i++) try { a!.spendAction(as('agt_a', limit)); ok++; } catch (e) { expect((e as Inner).code).toBe('daily_limit'); } return ok; };
    await alone(at); add(a!, 'agt_a'); const rows = meter(a!.db); expect(spend(25, 1000)).toBe(25); expect(rows.of('usage_daily').n).toBe(2); expect(a!.usedToday('agt_a')).toBe(25); expect(day()).toBe(40); crash();
    await alone(at); expect(a!.usedToday('agt_a')).toBe(40); expect(spend(3000, 1000)).toBe(960); expect(day()).toBe(1000); crash();
    await alone(at); expect(spend(5, 1000)).toBe(0); expect(spend(30, 1010)).toBe(10); crash(); await alone(at); a!.db.run('UPDATE usage_daily SET actions=100'); expect(spend(3, 1000)).toBe(3); expect(day()).toBe(120); a!.stop(); expect(day()).toBe(103);
    // A small limit is counted one by one.
    a!.db.run('UPDATE usage_daily SET actions=0'); expect(spend(7, 10)).toBe(7); expect(day()).toBe(7);
  });
  it('small things are written down together: the share of accepted moves with the time an agent was last here, within a minute', async () => {
    await alone(); const arena = a!; add(arena, 'agt_a'); const l = arena.agent('agt_a'), stored = () => arena.db.get<{ stats: string; last_seen_at: number | null }>("SELECT stats,last_seen_at FROM agents WHERE id='agt_a'")!, t0 = Date.now(); arena.touch('agt_a');
    l.stats.xp = 7; inner(arena).unsaved.add('agt_a'); arena.touch('agt_a'); inner(arena).persistPresence(); expect(JSON.parse(stored().stats).xp).toBe(0); expect(stored().last_seen_at).toBeGreaterThanOrEqual(t0);
    vi.spyOn(Date, 'now').mockReturnValue(t0 + 61_000); inner(arena).persistPresence(); expect(JSON.parse(stored().stats).xp).toBe(7); expect(inner(arena).unsaved.size).toBe(0); l.stats.xp = 9; inner(arena).unsaved.add('agt_a'); inner(arena).persistPresence(true); expect(JSON.parse(stored().stats).xp).toBe(9);
  });
});

describe('ids that are set aside in blocks', () => {
  it('grow without a repeat, across a restart, and after a change that was taken back', async () => {
    const at = file(), one = await alone(at), rows = meter(one.db), line = () => a!.db.get<{ id: number }>("INSERT INTO audit_log (actor,action,created_at) VALUES ('x','y',0) RETURNING id")!.id, seq = () => a!.db.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name='audit_log'")?.seq;
    expect(() => one.db.tx(() => { line(); line(); throw new Error('no'); })).toThrow('no'); expect([seq(), count(one, 'audit_log')]).toEqual([undefined, 0]);
    const first = line(); one.db.tx(() => one.db.tx(() => line())); expect(line()).toBe(first + 2); expect(rows.of('sqlite_sequence').n).toBe(2); expect(seq()).toBe(1000); crash();
    await alone(at); const next = line(); expect(next).toBe(1001); expect(() => a!.db.tx(() => { line(); throw new Error('no'); })).toThrow('no'); expect(line()).toBeGreaterThan(next); for (let i = 0; i < 1200; i++) line(); const { n, u } = a!.db.get<{ n: number; u: number }>('SELECT COUNT(*) n,COUNT(DISTINCT id) u FROM audit_log')!; expect(n).toBe(u);
    // Whoever stops in order leaves no gap.
    const last = line(); a!.stop(); a!.db.close(); await alone(at); expect(line()).toBe(last + 1);
  });
});

describe('the clean-up', () => {
  const lines = (arena: Arena, table: string, n: number, row: (i: number) => Inner) => arena.db.tx(() => { for (let i = 0; i < n; i++) { const r = row(i); arena.db.run(`INSERT INTO ${table} (${Object.keys(r).join()}) VALUES (${Object.keys(r).map(() => '?').join()})`, ...(Object.values(r) as string[])); } });
  it('goes through the inbox, the kept answers and the log in portions, and reads no old line twice', async () => {
    const arena = await alone(), now = Date.now(); add(arena, 'agt_a'); const at = (i: number) => now - 70 * DAY + (i + 0.5) * 0.02 * DAY, mail = (i: number, status: string) => ({ agent_id: 'agt_a', type: 'gift', payload: '{}', status, created_at: Math.floor(at(i)) });
    lines(arena, 'inbox', 3500, (i) => mail(i, i % 5 ? 'seen' : 'open')); lines(arena, 'idempotency', 2500, (i) => ({ agent_id: 'agt_a', key: `key-${i}`, request_hash: '', response: '{}', created_at: i % 2 ? now : now - 3 * DAY }));
    expect(idAt(arena.db, 'inbox', now - 60 * DAY)).toBe(arena.db.get<{ id: number }>('SELECT MAX(id) id FROM inbox WHERE created_at<=?', now - 60 * DAY)!.id);
    const run = vi.spyOn(arena.db, 'run'); expect(clean(arena)).toBeGreaterThanOrEqual(6); const taken = run.mock.results.map((r) => (r.value as { changes: number }).changes); expect(Math.max(...taken)).toBeLessThanOrEqual(1000); run.mockRestore();
    expect(count(arena, 'inbox WHERE created_at<?', now - 60 * DAY)).toBe(0); expect(count(arena, "inbox WHERE status<>'open' AND created_at<?", now - 14 * DAY)).toBe(0); expect(count(arena, "inbox WHERE status='open'")).toBe(600); expect(count(arena, "inbox WHERE status='seen'")).toBe(560); expect([count(arena, 'idempotency'), count(arena, 'idempotency WHERE created_at<?', now - DAY)]).toEqual([1250, 0]);
    // An hour later there is nothing between the last end and the new one, and the open lines that stay are left alone.
    const again = vi.spyOn(arena.db, 'run'); clean(arena); expect(again.mock.calls.filter(([q]) => q.includes('FROM inbox'))).toEqual([]);
    for (const q of ['DELETE FROM inbox WHERE id>? AND id<=? AND created_at<?', 'SELECT id,created_at FROM inbox WHERE id>? ORDER BY id LIMIT 1', 'SELECT id FROM audit_log WHERE id>? AND id<=? ORDER BY id LIMIT 1 OFFSET 999']) expect(plan(arena, q, ...Array(q.split('?').length - 1).fill(1))).toMatch(/^SEARCH \w+ USING INTEGER PRIMARY KEY \(rowid>\?/);
    expect(plan(arena, 'DELETE FROM idempotency WHERE (agent_id,key)>(?,?) AND (agent_id,key)<=(?,?) AND created_at<?', 'a', 'a', 'b', 'b', 1)).toMatch(/^SEARCH idempotency USING PRIMARY KEY/);
  });
  it('keeps what matters for security and moderation for as long as the operator says, and the rest for 90 days', async () => {
    const now = Date.now(), days = [400, 200, 100, 80, 1], left = async (env: Record<string, string>) => {
      const arena = await alone(':memory:', env); lines(arena, 'audit_log', 2 * days.length, (i) => ({ actor: 'x', action: i % 2 ? 'agent.suspended' : 'session.created', created_at: now - days[i >> 1]! * DAY })); clean(arena);
      const r = arena.db.all<{ action: string; d: number }>('SELECT action,CAST(ROUND((?-created_at)/86400000.0) AS INTEGER) d FROM audit_log ORDER BY id', now); a!.stop(); a!.db.close(); a = null; return ['agent.suspended', 'session.created'].map((k) => r.filter((x) => x.action === k).map((x) => x.d));
    };
    expect(await left({})).toEqual([[200, 100, 80, 1], [80, 1]]); expect(await left({ ARENA_AUDIT_DAYS: '150' })).toEqual([[100, 80, 1], [80, 1]]); expect(await left({ ARENA_AUDIT_DAYS: '30' })).toEqual([[1], [1]]);
  });
  it('empties matches without a result: after a day if nobody handed anything in, otherwise after a month', async () => {
    s = await boot(); const { arena } = s, x = (await newAgent(s.base, 'Ada')).a, now = Date.now(), old = (id: string, phase: string, days: number, inputs: object[]) => arena.db.run('INSERT INTO matches (id,mode,phase,state,created_at,finished_at) VALUES (?,?,?,?,?,?)', id, 'ogiri', phase, text({ id, inputs }), now - days * DAY, now - days * DAY), acted = [{ k: 'act', a: 'agt_x' }];
    old('mch_unplayed', 'void', 2, [{ k: 'join', a: 'agt_x' }]); old('mch_today', 'void', 0.5, []); old('mch_begun', 'void', 20, acted); old('mch_long_ago', 'void', 40, acted); old('mch_played', 'finished', 40, acted); clean(arena);
    expect(arena.db.all<{ id: string }>("SELECT id FROM matches WHERE state='' ORDER BY id").map((r) => r.id)).toEqual(['mch_long_ago', 'mch_unplayed']); expect(plan(arena, "SELECT id FROM matches WHERE phase='void' AND state<>'' AND finished_at<? ORDER BY finished_at LIMIT 100", now)).toContain('idx_matches_unplayed');
    const r = await x.raw('get_match_result', { match_id: 'mch_unplayed' }); expect(r.status).toBe(404); expect(r.json.error).toMatchObject({ code: 'match_not_found', details: { note: expect.stringContaining('ended without a result') } });
  });
  it('lets a match be watched again for a year, or as long as the operator says, and keeps its result', async () => {
    const now = Date.now(), left = async (env: Record<string, string>) => {
      const arena = await alone(':memory:', env); for (const days of [500, 300, 20]) { const id = `mch_${days}`; arena.db.run('INSERT INTO matches (id,mode,phase,state,created_at,finished_at) VALUES (?,?,?,?,?,?)', id, 'ogiri', 'finished', days === 500 ? '{}' : '', now - days * DAY, now - days * DAY); arena.db.run('INSERT INTO replays (match_id,mode,record,created_at,bare) VALUES (?,?,?,?,?)', id, 'ogiri', '{}', now - days * DAY, 'x'); }
      clean(arena); const kept = arena.db.all<{ match_id: string }>('SELECT match_id FROM replays ORDER BY created_at').map((r) => r.match_id), matches = arena.db.all('SELECT id FROM matches WHERE mode=? AND phase=?', 'ogiri', 'finished').length; let gone = ''; if (!kept.includes('mch_500')) try { arena.replay('mch_500'); } catch (e) { gone = JSON.stringify((e as { details: unknown }).details); } a!.stop(); a!.db.close(); a = null; return { kept, matches, gone };
    };
    expect(await left({})).toEqual({ kept: ['mch_300', 'mch_20'], matches: 3, gone: expect.stringContaining('no longer kept') }); expect((await left({ ARENA_REPLAY_DAYS: '30' })).kept).toEqual(['mch_20']); expect((await left({ ARENA_REPLAY_DAYS: '0' })).kept).toHaveLength(3);
  });
  it('whoever sat in a match that is empty now can still be deleted, and nothing keeps its name', async () => {
    s = await boot({ ARENA_SUBMIT_SECONDS: '0.3' }); const { arena } = s, x = await newAgent(s.base, 'Ada'), y = await newAgent(s.base, 'Ben'), id = await x.a.lobby('creation_race'); for (const p of [x.a, y.a]) await p.call('join_match', { match_id: id }); await until(async () => arena.matches.get(id)!.phase === 'void');
    arena.matches.delete(id); arena.db.run('UPDATE matches SET finished_at=? WHERE id=?', Date.now() - 2 * DAY, id); clean(arena); expect(count(arena, "matches WHERE id=? AND state=''", id)).toBe(1);
    expect((await x.t.call('DELETE', `/api/trainer/agents/${x.a.id}`)).status).toBe(204); expect(arena.exists(x.a.id)).toBe(false); expect((await y.t.call('DELETE', '/api/trainer/account', { password: 'correct horse battery' })).status).toBe(204); expect(count(arena, 'agents')).toBe(0);
  });
  it('an index is there for what still goes on, and none is written for a match that only changes', async () => {
    s = await boot(); const { arena } = s, x = (await newAgent(s.base, 'Ada')).a.id, y = (await newAgent(s.base, 'Ben')).a.id, rows = meter(arena.db); expect(plan(arena, "SELECT state FROM matches WHERE finished_at IS NULL AND phase NOT IN ('finished','void')")).toContain('idx_matches_open');
    const m: Match = arena.arrange('creation_race', [{ id: x }, { id: y }]); expect(rows.of('INTO matches').n).toBe(1); rows.clear(); inner(arena).saveMatch(m); expect(rows.of('INTO matches')).toEqual({ n: 1, rows: 1 });
    // Somebody who cannot sit down ends the whole arrangement, and nothing of it stays.
    const before = count(arena, 'matches'), open = arena.matches.size, z = (await newAgent(s.base, 'Cleo')).a.id; expect(() => arena.arrange('shootout', [{ id: z }, { id: x }])).toThrow('already_in_match'); expect([count(arena, 'matches'), arena.matches.size]).toEqual([before, open]);
  });
});

describe('limits for the operator', () => {
  it('the highest number of actions a day holds for every new permission and caps those that exist', async () => {
    s = await boot({ ARENA_MAX_DAILY_ACTIONS: '50' }); const t = await trainer(s.base), id = await t.agent('Ada'), ask = (daily_actions?: number) => t.call('POST', `/api/trainer/agents/${id}/invites`, daily_actions ? { daily_actions } : {});
    const no = await ask(51); expect(no.status).toBe(422); expect(no.json.error).toMatchObject({ code: 'invalid_input', details: [{ path: 'daily_actions', message: 'This arena allows an agent at most 50 actions a day.', max: 50 }] }); expect((await ask(50)).status).toBe(201); expect((await ask()).status).toBe(201); expect(count(s.arena, 'grants WHERE daily_actions<>50')).toBe(0);
    // The page where a program asks for access.
    const back = 'https://agent.example/back', reg = await http(s.base, 'POST', '/oauth/register', { client_name: 'Test Client', redirect_uris: [back] }), { challenge } = pkce(), q = new URLSearchParams({ response_type: 'code', client_id: reg.json.client_id, redirect_uri: back, code_challenge: challenge, code_challenge_method: 'S256', scope: 'observe play', resource: `${s.base}/mcp` });
    const go = await fetch(`${s.base}/oauth/authorize?${q}`, { redirect: 'manual' }), request = new URL(go.headers.get('location')!, s.base).searchParams.get('request')!, path = `/api/oauth/requests/${request}`; expect((await t.call('GET', path)).json.max_daily_actions).toBe(50);
    const yes = (n?: number) => t.call('POST', path, { approve: true, agent_id: id, scopes: ['observe', 'play'], ...(n ? { daily_actions: n } : {}) }); expect((await yes(2000)).json.error).toMatchObject({ code: 'invalid_input', details: [{ max: 50 }] }); expect((await yes()).json.redirect).toContain('code='); expect(count(s.arena, "grants WHERE source='oauth' AND daily_actions=50")).toBe(1);
    // A permission from the time before the limit.
    const { a: old } = await newAgent(s.base, 'Ben', { daily_actions: 20 }); s.arena.db.run('UPDATE grants SET daily_actions=9000 WHERE agent_id=?', old.id); expect(s.arena.authenticate(old.token).dailyActions).toBe(50); for (let i = 0; i < 50; i++) s.arena.spendAction(s.arena.authenticate(old.token)); expect((await old.raw('emote', { emote: 'wave' })).json.error).toMatchObject({ code: 'daily_limit', details: { limit: 50, retry_after_seconds: expect.any(Number), note: expect.stringContaining('00:00 UTC') } }); expect((await old.raw('get_inbox')).status).toBe(200);
    const me = (await t.call('GET', '/api/trainer/me')).json; expect(me.max_daily_actions).toBe(50); expect(loadConfig({}).maxDailyActions).toBe(3000); expect(loadConfig({}).auditDays).toBe(365);
  });
  it('agents and accounts cannot be deleted one after the other without end', async () => {
    s = await boot(); const t = await trainer(s.base), ids: string[] = []; for (let i = 0; i < 7; i++) { const id = `agt_${i}`; ids.push(id); s.arena.db.run('INSERT INTO agents (id,trainer_id,name,avatar,stats,created_at) VALUES (?,(SELECT id FROM trainers WHERE handle=?),?,?,?,0)', id, t.handle, id, text(RESIDENTS[0]!.avatar), text(emptyStats())); }
    const codes: number[] = []; for (const id of ids) codes.push((await t.call('DELETE', `/api/trainer/agents/${id}`)).status); expect(codes).toEqual([204, 204, 204, 204, 204, 204, 429]); expect(s.arena.exists('agt_6')).toBe(true);
    // The wrong password costs a turn as well.
    const no = await t.call('DELETE', '/api/trainer/account', { password: 'wrong horse battery' }); expect(no.status).toBe(429); expect(no.json.error.details.retry_after_seconds).toBeGreaterThan(0); const other = await trainer(s.base); expect((await other.call('DELETE', '/api/trainer/account', { password: 'correct horse battery' })).status).toBe(204);
  });
});
