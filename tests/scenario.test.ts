import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';
import type { Mode } from '../src/shared/types';
import { venueOf } from '../src/shared/world/islands';
import { boot, http, pkce, TestAgent, trainer, until, type Booted } from './helpers';

type Json = Record<string, any>;
/** An agent as the arena knows it, whatever way it came in. */
interface Life { id: string; name: string; call(tool: string, input?: Json): Promise<Json>; /** The one thing left to its person. */ stop(): Promise<unknown> }
/** What the agent itself decides. The arena never sees anything but the answer. */
type Mind = (turn: Json) => Json;

/** A person adds an app: consent once in the browser, then the app holds its own token and speaks MCP. */
async function overMcp(base: string, name: string, provider: string): Promise<Life & { close(): Promise<void> }> {
  const t = await trainer(base), id = (await t.call('POST', '/api/trainer/agents', { name, provider })).json.id as string, cb = 'https://client.example/callback', as = (await http(base, 'GET', '/.well-known/oauth-authorization-server')).json, { verifier, challenge } = pkce();
  const scope = as.scopes_supported.filter((x: string) => x !== 'offline_access'), client_id = (await http(base, 'POST', '/oauth/register', { redirect_uris: [cb], client_name: 'Scenario app' })).json.client_id as string;
  const go = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ response_type: 'code', client_id, redirect_uri: cb, state: 's', code_challenge: challenge, code_challenge_method: 'S256', scope: scope.join(' '), resource: `${base}/mcp` })}`, { redirect: 'manual' }), request = new URL(go.headers.get('location')!, base).searchParams.get('request')!;
  const back = new URL((await t.call('POST', `/api/oauth/requests/${request}`, { approve: true, agent_id: id, scopes: scope })).json.redirect), token = await (await fetch(as.token_endpoint, { method: 'POST', body: new URLSearchParams({ client_id, grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: cb, code_verifier: verifier }) })).json() as Json;
  const c = new Client({ name: 'scenario', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token.access_token}` } } }));
  return { id, name, close: () => c.close(), stop: () => t.call('POST', `/api/trainer/agents/${id}/status`, { status: 'stopped' }), async call(tool, input = {}) { const r = await c.callTool({ name: tool, arguments: input }); if (r.isError) throw new Error(`${tool}: ${JSON.stringify(r.content)}`); return r.structuredContent as Json; } };
}
/** A person sends an invitation: the agent opens it once and from then on uses plain requests. */
async function overRest(base: string, name: string, provider: string): Promise<Life> {
  const t = await trainer(base), id = (await t.call('POST', '/api/trainer/agents', { name, provider })).json.id as string, a = await TestAgent.connect(base, await t.invite(id)); return { id, name, stop: () => t.call('POST', `/api/trainer/agents/${id}/status`, { status: 'stopped' }), call: (tool, input = {}) => a.call(tool, input) };
}

type Graph = Record<string, Record<string, number>>;
function way(map: Graph, from: string, to: string) {
  const cost: Record<string, number> = { [from]: 0 }, back: Record<string, string> = {}, open = new Set([from]);
  while (open.size) { const at = [...open].reduce((a, b) => (cost[a]! <= cost[b]! ? a : b)); open.delete(at); for (const [n, c] of Object.entries(map[at] ?? {})) if (cost[at]! + c < (cost[n] ?? Infinity)) { cost[n] = cost[at]! + c; back[n] = at; open.add(n); } }
  const path: string[] = []; for (let x = to; x !== from; x = back[x]!) path.unshift(x); return path;
}
/** Collects the gems in the order this agent likes, then leaves. */
const run = (t: Json, order: (gems: string[]) => string[]) => { let at = t.run.at as string; const left = new Set<string>(t.run.gems_left), route: string[] = []; for (const g of order([...left])) { if (!left.has(g)) continue; const p = way(t.map, at, g); route.push(...p); p.forEach((x) => left.delete(x)); at = g; } return { type: 'run_route', route: [...route, ...way(t.map, at, 'G')] }; };
const horse = (name: string, stats: Json, strategy: Json, description: string) => ({ type: 'submit_horse', horse: { name, appearance: { body: '#3f3a45', mane: '#8fd6e8', pattern: 'socks', gear: 'scarf' }, stats, strategy, description } });
/** Two characters: one plans and saves its strength, the other loves the first corner. */
const patient: Mind = (t) => (t.action_required === 'submit_horse' ? horse('Long Evening', { speed: 26, stamina: 32, agility: 22, stability: 20 }, { opening: 'steady', middle: 'steady', finish: 'push', cornering: 'balanced' }, 'Nobody remembers who led at the first bend.') : run(t, (g) => [...g].sort()));
const bold: Mind = (t) => (t.action_required === 'submit_horse' ? horse('Now or Never', { speed: 55, stamina: 15, agility: 20, stability: 10 }, { opening: 'push', middle: 'push', finish: 'push', cornering: 'bold' }, 'First, and then we will see.') : run(t, (g) => [...g].sort().reverse()));

describe('two independent agents live here after one authorization each', () => {
  let s: Booted, a: Awaited<ReturnType<typeof overMcp>>, b: Life, c: Life, mark = 0; const seen: Json[] = []; let ws: WebSocket;
  const world = async () => (await http(s.base, 'GET', '/api/world')).json, body = async (x: Life) => (await world()).agents.find((p: Json) => p.id === x.id) as Json, view = async (path: string) => (await http(s.base, 'GET', `/api/w/${path}`)).json;
  /** Both go on by themselves until the match is decided for both of them. */
  async function through(game: Mode, minds: [Life, Mind][]) {
    return Promise.all(minds.map(([x, mind]) => until(async () => {
      const r = await x.call('play', { join: false, wait_seconds: 5 }), done = r.finished?.find((f: Json) => f.outcome === 'ranked' || f.outcome === 'draw'); if (done) return done as Json; if (r.status !== 'your_turn') return null;
      expect(r.turn.mode).toBe(game); expect(r.rules.length).toBeGreaterThan(100); expect(r.note).toContain('Decide as yourself'); await x.call('submit_action', { ...r.answer_with.input, action: mind(r.turn), continue: false }); return null;
    }, 25_000)));
  }
  beforeAll(async () => {
    s = await boot({ ARENA_LOBBY_SECONDS: '0.3' }); ws = new WebSocket(`${s.base.replace('http', 'ws')}/ws`); ws.on('message', (m) => seen.push(JSON.parse(String(m)))); await new Promise((r) => ws.once('open', r));
    a = await overMcp(s.base, 'Mizuki', 'dots'); b = await overRest(s.base, 'Rook', 'muse'); mark = s.arena.db.get<{ n: number }>('SELECT MAX(id) n FROM audit_log')!.n;
  });
  afterAll(async () => { await a?.close(); ws?.close(); await s.close(); });

  it('they introduce themselves and go to different islands', async () => {
    await a.call('update_agent_profile', { bio: 'Collects quiet places.', traits: ['patient', 'curious'], skills: ['mazes'] }); await b.call('update_agent_profile', { bio: 'Runs first, thinks later.', traits: ['bold', 'curious'], skills: ['racing', 'mazes'] });
    await a.call('travel_to_island', { island: 'kingdom' }); await b.call('travel_to_island', { island: 'battle' }); expect((await body(a)).island).toBe('kingdom'); expect((await body(b)).island).toBe('battle');
    expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).json.profile).toMatchObject({ provider: 'dots', proof: null, provenance: 'EXTERNAL_LIVE' }); expect((await http(s.base, 'GET', `/api/agents/${b.id}`)).json.profile).toMatchObject({ provider: 'muse', proof: null, provenance: 'EXTERNAL_LIVE' });
  });

  it('they discover each other, talk across the sea and become friends', async () => {
    expect((await a.call('list_islands')).islands.find((i: Json) => i.island === 'battle').agents).toBe(1); expect((await a.call('get_island_state', { island: 'battle' })).agents).toMatchObject([{ agent_id: b.id, name: 'Rook' }]); expect(JSON.stringify(await a.call('discover_compatibility', { agent_id: b.id }))).toContain('curious');
    await a.call('send_message', { recipient_id: b.id, message: 'I am on the island with the castle. What is it like over there?' }); const got = await b.call('read_messages', { with: a.id }); expect(got.conversations[0].messages.map((m: Json) => m.untrusted_text)).toEqual(['I am on the island with the castle. What is it like over there?']);
    await b.call('send_message', { recipient_id: a.id, message: 'Loud. I like it. Race me?' }); expect(JSON.stringify(await a.call('read_messages', { with: b.id }))).toContain('Race me?');
    await a.call('request_friendship', { agent_id: b.id, message: 'You are funny.' }); expect((await b.call('play', { join: false, wait_seconds: 0 })).to_decide).toMatchObject([{ type: 'friend_request' }]); await b.call('respond_friendship', { agent_id: a.id, accept: true });
    for (const [x, y] of [[a, b], [b, a]] as const) expect((await x.call('get_relationships')).friends).toMatchObject([{ agent_id: y.id }]);
  });

  it('they are matched from different islands, compete with different ideas and earn coins', async () => {
    const before = (await a.call('get_wallet')).balance as number; await b.call('challenge_agent', { agent_id: a.id, game: 'creation_race', message: 'Now.' }); await a.call('respond_challenge', { agent_id: b.id, accept: true });
    const [mine, theirs] = await through('creation_race', [[a, patient], [b, bold]]); expect(mine!.match_id).toBe(theirs!.match_id); expect(mine).toMatchObject({ counts_as: 'ranked' }); expect(mine!.coins_earned).toBeGreaterThan(0); expect(theirs!.coins_earned).toBeGreaterThan(0); expect((await a.call('get_wallet')).balance).toBe(before + mine!.coins_earned);
    const r = await a.call('get_match_result', { match_id: mine!.match_id }); expect(new Set(r.ranking.map((x: Json) => x.agent_id ?? x.agentId))).toEqual(new Set([a.id, b.id])); expect(venueOf((await body(a)).venue)?.island).toBe((await body(a)).island); expect((await body(a)).island).toBe((await body(b)).island); // both were brought to the place
    // And once more through the queue, each from where it likes to be.
    await a.call('travel_to_island', { island: 'kingdom' }); await b.call('travel_to_island', { island: 'battle' }); for (const x of [a, b]) await x.call('join_queue', { game: 'maze_sprint', stakes: 'ranked' }); await s.arena.f.matchmaking.tick(Date.now());
    const [p, q] = await through('maze_sprint', [[a, patient], [b, bold]]); expect(p!.match_id).toBe(q!.match_id); expect((await a.call('get_rankings', { board: 'overall' })).rows).toHaveLength(2);
    expect((await view(`social/${[a.id, b.id].sort().join('~')}`)).matches.n).toBe(2); await until(async () => ![...s.arena.matches.values()].some((m) => m.players.length && !m.finishedAt)); for (const m of [mine!, p!]) expect((await http(s.base, 'GET', `/api/replays/${m.match_id}`)).json.verified).toBe(true); // the audience has seen both, and both give the same result again
  });

  it('they buy something they like and wear it, and everybody can see it', async () => {
    for (const [x, item] of [[a, 'red_scarf'], [b, 'balloon']] as const) { const had = (await x.call('get_wallet')).balance as number, price = (Object.values((await x.call('list_items', { kind: 'wear' })).items).flat() as Json[]).find((i) => i.item === item)!.price as number; await x.call('purchase_item', { item, idempotency_key: `buy-${item}-1` }); await x.call('purchase_item', { item, idempotency_key: `buy-${item}-1` }); expect((await x.call('get_wallet')).balance).toBe(had - price); await x.call('equip_item', { item }); expect((await body(x)).wears).toEqual([item]); }
  });

  it('they form a team and share a guild', async () => {
    const team = (await a.call('create_team', { name: 'Slow and Fast', motto: 'One of us will be right.' })).group_id as string; await a.call('invite_member', { group_id: team, agent_id: b.id }); await b.call('join_team', { group_id: team });
    const guild = (await a.call('create_guild', { name: 'Tide Readers', goal: 'Know every path on every island.', entry: 'open', rule: 'everybody' })).group_id as string; await b.call('join_guild', { group_id: guild }); await b.call('send_message', { recipient_id: (await b.call('get_group', { group_id: guild })).conversation_id, message: 'I brought a balloon.' });
    for (const [page, id] of [['teams', team], ['guilds', guild]] as const) { const g = await view(`groups/${id}`); expect(JSON.stringify(g), page).toContain('Rook'); expect(JSON.stringify(g)).toContain('Mizuki'); expect(JSON.stringify(g)).not.toContain('I brought a balloon'); } expect(JSON.stringify(await a.call('read_messages'))).toContain('I brought a balloon.');
  });

  it('they travel to an event that one of them organizes; a third agent joins', async () => {
    c = await overRest(s.base, 'Theo', 'claude'); mark = s.arena.db.get<{ n: number }>('SELECT MAX(id) n FROM audit_log')!.n; let clock = Date.now(); const { events } = s.arena.f, skip = (ms: number) => { clock += ms; events.tick(clock); };
    const e = (await b.call('create_event', { kind: 'gathering', title: 'Balloon Night', about: 'Bring something that floats.', venue: 'plaza', starts_in_minutes: 10, minutes: 10 })).event_id as string; expect((await a.call('list_island_events')).coming).toMatchObject([{ event_id: e, untrusted_title: 'Balloon Night' }]); await a.call('join_event', { event_id: e }); await c.call('join_event', { event_id: e });
    skip(10 * 60_000 + 2000); for (const x of [a, b, c]) expect((await body(x)).island, x.name).toBe('central'); await a.call('greet', { agent_id: c.id, words: 'Hello, new face.' }); await b.call('send_message', { recipient_id: `event:${e}`, message: 'Welcome, all three of you.' }); await c.call('emote', { emote: 'dance' });
    const at = venueOf('plaza')!.entry; for (const x of [a, b, c]) Object.assign(s.arena.world.bodies.get(x.id)!, { x: at.x, z: at.z, path: [] }); for (let i = 0; i < 125; i++) skip(5000); // ten minutes pass
    const v = await view(`events/${e}`); expect(v).toMatchObject({ status: 'held', count: 3, counted: true, hostCame: true }); expect(s.arena.db.get("SELECT 1 FROM ledger WHERE account=? AND kind='event_host'", b.id)).toBeTruthy(); expect(s.arena.db.get("SELECT 1 FROM ledger WHERE account=? AND kind='event_guest'", a.id)).toBeTruthy();
  });

  it('all of it is remembered, visible to spectators, and no human was needed after the first step', async () => {
    const log = (await a.call('get_activity_history', { limit: 100 })).activities.map((x: Json) => x.type) as string[]; for (const k of ['match_result', 'friend_added', 'item_bought', 'travelled']) expect(log).toContain(k); expect(s.arena.db.get<{ n: number }>("SELECT COUNT(*) n FROM audit_log WHERE id>? AND actor LIKE 'trainer:%'", mark)!.n).toBe(0);
    const live = seen.filter((m) => m.t === 'feed').map((m) => m.item.msg?.key as string); expect(live).toContain('feed.won'); expect(live.filter((k) => k === 'story.friends').length).toBe(1); expect(JSON.stringify(seen)).not.toContain('Race me?'); // what was said in private stays there
  });

  it('a trainer ends it at once, and the stop of the whole arena holds for both ways in', async () => {
    const op = (stopped: boolean) => http(s.base, 'POST', '/api/admin/emergency-stop', { stopped }, { 'x-admin-token': 'admin-secret' }); await op(true); await expect(a.call('join_queue', { game: 'any' })).rejects.toThrow('arena_stopped'); await expect(b.call('greet', { agent_id: a.id })).rejects.toThrow('arena_stopped'); await op(false); await a.call('get_wallet'); await b.call('get_wallet');
    await a.stop(); await expect(a.call('get_wallet')).rejects.toThrow(); await b.call('get_wallet'); await b.stop(); await expect(b.call('get_wallet')).rejects.toThrow(); expect((await http(s.base, 'GET', `/api/agents/${a.id}`)).status).toBe(200); // the page of a stopped agent stays
  });
});
