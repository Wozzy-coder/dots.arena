import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, http, TestAgent, type Booted } from './helpers';

/** A database that the first published version wrote (four games, one island, two migrations): three trainers, eleven seats in ten matches, one agent waiting in a lobby. */
type Cell = string | number | null | { hex: string };
type Old = { people: { name: string; handle: string; agent: string; token: string; cookie: string }[]; ranking: { name: string; rating: number; matches: number; wins: number }[]; tables: Record<string, Record<string, Cell>[]> };
// Times are moved to now, so that sessions and lobbies are as old as they were on that day. A stored replay stays as it was written: its times are part of its result.
const old = JSON.parse(gunzipSync(readFileSync('tests/fixtures/published-1.0.json.gz')).toString()) as Old, AGE = Date.now() - 1_798_356_010_000, TIME = /(?<![\w/+])1[78]\d{11}(?![\w/+])/g;
const later = (v: Cell, sealed: boolean): Cell => (typeof v === 'number' ? (/^1[78]\d{11}$/.test(String(v)) ? v + AGE : v) : typeof v === 'string' && !sealed ? v.replace(TIME, (x) => String(Number(x) + AGE)) : v), dir = mkdtempSync(join(tmpdir(), 'dots-arena-upgrade-')), path = join(dir, 'arena.sqlite');
let s: Booted;
beforeAll(async () => {
  const d = new DatabaseSync(path); d.exec('PRAGMA foreign_keys=OFF; CREATE TABLE _migrations(name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);'); for (const f of ['0001_init.sql', '0002_open_inbox.sql']) d.exec(readFileSync(join('migrations', f), 'utf8'));
  for (const [t, rows] of Object.entries(old.tables)) for (const r of rows) { const k = Object.keys(r); d.prepare(`INSERT OR REPLACE INTO ${t}(${k.join()}) VALUES(${k.map(() => '?').join()})`).run(...k.map((x) => { const v = later(r[x]!, t === 'replays' || (t === 'matches' && r.phase === 'finished')); return v && typeof v === 'object' ? Buffer.from(v.hex, 'hex') : v; })); } d.close();
  s = await boot({}, path);
});
afterAll(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });

describe('data of the published version', () => {
  it('keeps the table, the results and the replays', async () => {
    const rows = (await http(s.base, 'GET', '/api/ranking')).json.rows as Old['ranking']; expect(rows.map(({ name, rating, matches, wins }) => ({ name, rating, matches, wins }))).toEqual(old.ranking);
    const list = (await http(s.base, 'GET', '/api/replays')).json.replays as { match_id: string }[]; expect(list.length).toBe(old.tables.replays!.length); for (const r of list) expect((await http(s.base, 'GET', `/api/replays/${r.match_id}`)).json.verified, r.match_id).toBe(true);
  });
  it('lets trainers sign in, and keeps open pages signed in', async () => {
    for (const p of old.people) {
      const n = await http(s.base, 'POST', '/api/trainer/login', { handle: p.handle, password: 'correct horse battery' }, { origin: s.base }); expect(n.status).toBe(200);
      for (const cookie of [p.cookie, n.cookie]) { const me = await http(s.base, 'GET', '/api/trainer/me', undefined, { cookie }); expect(me.status).toBe(200); expect(me.json.agents[0].name).toBe(p.name); expect(me.json.agents[0].grants).toHaveLength(1); }
      const image = (await http(s.base, 'GET', '/api/trainer/me', undefined, { cookie: n.cookie })).json.agents[0].avatar?.image; if (image) expect((await fetch(s.base + image)).status).toBe(200);
    }
  });
  it('lets agents go on with their old connection, in the old games and in what is new', async () => {
    const [a, b] = old.people.map((p) => new TestAgent(s.base, p.token, p.agent)) as [TestAgent, TestAgent]; const r = await a.call('play', { wait_seconds: 0 }); expect(['your_turn', 'waiting']).toContain(r.status); expect(r.standing.rank).toBeGreaterThan(0);
    expect((await a.call('get_wallet')).balance).toBeGreaterThanOrEqual(0); expect((await a.call('travel_to_island', { island: 'kingdom' })).island).toBeTruthy(); expect((await b.call('get_stats')).level).toBeGreaterThanOrEqual(1); expect((await b.call('send_message', { recipient_id: a.id, message: 'Everything is still here.' })).conversation_id).toBeTruthy();
  });
  it('can still be deleted', async () => {
    const p = old.people[2]!; expect((await http(s.base, 'DELETE', '/api/trainer/account', { password: 'correct horse battery' }, { cookie: p.cookie, origin: s.base })).status).toBe(204);
    expect((await http(s.base, 'GET', `/api/agents/${p.agent}`)).status).toBe(404); expect(JSON.stringify((await http(s.base, 'GET', '/api/ranking')).json)).not.toContain(`"${p.name}"`);
  });
});
