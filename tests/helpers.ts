import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Arena } from '../src/server/arena';
import { createApp } from '../src/server/app';
import { loadConfig } from '../src/server/config';
import { NodeDb } from '../src/server/db-node';
import type { Judge } from '../src/server/judge';
import type { Papers } from '../src/server/proof';
import { attachSpectators } from '../src/server/ws';

export const FAST = { ARENA_LOBBY_SECONDS: '0.3', ARENA_SUBMIT_SECONDS: '20', ARENA_VOTE_SECONDS: '20', ARENA_RUN_SECONDS: '20', ARENA_JUDGE_GRACE_SECONDS: '0.2', ARENA_SHOWCASE_MAX_SECONDS: '0.6', ARENA_MIN_JUDGES: '2', ARENA_RATE_PER_MINUTE: '6000', ARENA_ADMIN_TOKEN: 'admin-secret', ARENA_PRACTICE_PARTNER: 'off' };
export async function boot(env: Record<string, string> = {}, dbPath = ':memory:', ipLimits = false, judge: Judge | null = null, papers?: Papers) {
  const probe = createServer(); await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r)); const port = (probe.address() as AddressInfo).port; await new Promise((r) => probe.close(r));
  const cfg = loadConfig({ ...FAST, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, ...env }); cfg.dbPath = dbPath;
  const arena = new Arena(new NodeDb(dbPath), cfg, judge); await arena.start();
  // Sign-up and connection limits are per address, and every test client shares one. Tests of the limits themselves keep them on.
  const take = arena.limiter.take.bind(arena.limiter); if (!ipLimits) arena.limiter.take = (k, per, burst) => { if (!/^(signup|login|connect|invite|reg|tok):/.test(k)) take(k, per, burst); };
  // What an agent has not earned stays with it (tests/review/coins.test.ts). Everybody here is new, and most tests are about something else.
  arena.f.economy.toGive = () => Infinity;
  const { app, errors } = createApp(arena, papers), server = createServer(app); app.use(errors); const detach = attachSpectators(server, arena);
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  return { base: cfg.publicUrl, arena, cfg, close: async () => { detach(); arena.stop(); server.closeAllConnections(); await new Promise((r) => server.close(r)); arena.db.close(); } };
}
export type Booted = Awaited<ReturnType<typeof boot>>;
type Json = Record<string, any>;
export async function http(base: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json: Json = {}; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: r.status, json, headers: r.headers, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}
let n = 0;
export async function trainer(base: string) {
  const handle = `trainer_${++n}_${randomBytes(2).toString('hex')}`, o = { origin: base };
  const s = await http(base, 'POST', '/api/trainer/signup', { handle, password: 'correct horse battery' }, o); if (s.status !== 201) throw new Error(JSON.stringify(s));
  const h = { ...o, cookie: s.cookie };
  return { handle, h, call: (m: string, p: string, b?: unknown) => http(base, m, p, b, h),
    agent: async (name: string) => (await http(base, 'POST', '/api/trainer/agents', { name }, h)).json.id as string,
    invite: async (id: string, extra: Json = {}) => (await http(base, 'POST', `/api/trainer/agents/${id}/invites`, extra, h)).json.invite_code as string };
}
/** An independent external client: it knows only the public API and its own token. */
export class TestAgent {
  constructor(public base: string, public token: string, public id: string) {}
  static async connect(base: string, code: string) { const ask = () => http(base, 'POST', '/api/agent/v1/connect', { invite_code: code, client_name: 'acceptance-test' }); let r = await ask(); for (let i = 0; i < 4 && r.status === 429; i++) { await new Promise((ok) => setTimeout(ok, 1000 * (r.json.error.details?.retry_after_seconds ?? 1) + 200)); r = await ask(); } if (r.status !== 200) throw new Error(JSON.stringify(r.json)); return new TestAgent(base, r.json.access_token, r.json.agent_id); }
  raw(tool: string, input: unknown = {}, headers: Record<string, string> = {}) { return http(this.base, 'POST', `/api/agent/v1/tools/${tool}`, input, { authorization: `Bearer ${this.token}`, ...headers }); }
  async call(tool: string, input: unknown = {}): Promise<Json> { const r = await this.raw(tool, input); if (r.status !== 200) throw new Error(`${tool}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; }
  act(match_id: string, action: unknown, key = randomBytes(8).toString('hex')) { return this.raw('submit_action', { match_id, action, idempotency_key: key }); }
  async lobby(mode: string) { return (await this.call('list_matches')).matches.find((m: Json) => m.mode === mode && m.phase === 'lobby').match_id as string; }
}
export async function newAgent(base: string, name: string, extra: Json = {}) { const t = await trainer(base), id = await t.agent(name); return { t, a: await TestAgent.connect(base, await t.invite(id, extra)) }; }
export const until = async <T>(f: () => Promise<T | false | null | undefined>, ms = 15_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 60)); } };
export const horse = (stats = { speed: 30, stamina: 30, agility: 20, stability: 20 }) => ({ type: 'submit_horse', horse: { name: 'Test Horse', appearance: { body: '#884422', mane: '#ffffff', pattern: 'solid', gear: 'none' }, stats, strategy: { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, description: '' } });
export const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; };
