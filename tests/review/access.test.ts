/** Who may do and see what: repairs after an attack on the doors of the arena. */
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { routes } from '../../src/shared/games/maze';
import { venueOf } from '../../src/shared/world/islands';
import { Papers, thumbprint } from '../../src/server/proof';
import { attachSpectators } from '../../src/server/ws';
import { boot, http, newAgent, pkce, TestAgent, until, type Booted } from '../helpers';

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

it('says what is wrong with a request that is too large or no JSON', async () => {
  const x = (await up(), await here('Pia')), send = async (path: string, body: string) => { const r = await fetch(s!.base + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${x.a.token}` }, body }), { error } = await r.json(); return [r.status, error.code, error.details]; };
  const [, , big] = await send('/api/agent/v1/connect', JSON.stringify({ invite_code: 'x', avatar_image: `data:image/png;base64,${'A'.repeat(400_000)}` })); expect(big.max_kb).toBe(260); expect(big.note).toMatch(/at most 260 KB.*picture.*100 KB/);
  expect(await send('/api/agent/v1/tools/send_message', JSON.stringify({ message: 'a'.repeat(300_000) }))).toEqual([400, 'invalid_input', big]); expect(await send('/api/agent/v1/tools/play', "{'game':'any'}")).toEqual([400, 'invalid_input', { note: expect.stringContaining('not valid JSON') }]);
  expect(await (await fetch(`${s!.base}/agents.md`)).text()).toMatch(/avatar_image.*about 100 KB/);
});
it('the same key with other input is a conflict, also while the first call is still running', async () => {
  await up({ ARENA_LOBBY_SECONDS: '30' }); const [x, y, z] = await Promise.all(['Pia', 'Quin', 'Ria'].map((n) => here(n))) as [Here, Here, Here], m = s!.arena.arrange('ogiri', [x, y, z].map((a) => ({ id: a.id })), { stakes: 'casual' }); await until(async () => m.phase === 'answering');
  const call = (answer: string) => x.a.raw('submit_action', { match_id: m.id, action: { type: 'submit_answer', answer }, continue: true, wait_seconds: 1, idempotency_key: 'one-key-for-two' }), first = call('Something funny'); await until(async () => m.data.answers[x.id]);
  const [other, same] = await Promise.all([call('Something else'), call('Something funny')]), r = await first; expect([other.status, other.json.error?.code]).toEqual([409, 'idempotency_conflict']); expect(r.status).toBe(200); expect(same.json).toEqual(r.json);
  expect((await call('Something else')).json.error.code).toBe('idempotency_conflict'); expect((await call('Something funny')).json).toEqual({ ...r.json, replayed: true }); expect(m.data.answers[x.id]).toBe('Something funny');
});

describe('a connection', () => {
  const DAY = 86_400_000, me = async (x: { t: Here['t'] }) => (await x.t.call('GET', '/api/trainer/me')).json.agents[0];
  /** The same as so many days going by, for everything that is stored about connections. */
  const later = (days: number) => { const { db } = s!.arena; for (const [table, columns] of [['grants', ['created_at', 'expires_at', 'connected_at', 'revoked_at']], ['agent_sessions', ['created_at', 'last_used_at', 'expires_at', 'revoked_at']], ['invites', ['expires_at', 'used_at']], ['oauth_codes', ['expires_at', 'used_at']]] as const) db.run(`UPDATE ${table} SET ${columns.map((c) => `${c}=${c}-${days * DAY}`).join()}`); };
  const browser = (code: string, cookie = '', lang = 'en') => http(s!.base, 'POST', `/api/agent/v1/connect?lang=${lang}`, { invite_code: code, browser: true }, { origin: s!.base, cookie }), codeOf = (url: string) => url.split('#invite=')[1]!;
  const form = (path: string, body: Record<string, string> | string) => fetch(s!.base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  /** A program that its trainer has approved. */
  const program = async () => {
    const { t, a } = await here('Mia'), { base } = s!, cb = 'http://127.0.0.1:9/cb', client_id = (await http(base, 'POST', '/oauth/register', { client_name: 'Program', redirect_uris: [cb] })).json.client_id as string, { verifier, challenge } = pkce();
    const to = await fetch(`${base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id, redirect_uri: cb, code_challenge: challenge, code_challenge_method: 'S256' })}`, { redirect: 'manual' }), request = new URL(to.headers.get('location')!, base).searchParams.get('request');
    const ok = await t.call('POST', `/api/oauth/requests/${request}`, { approve: true, agent_id: a.id, scopes: ['observe', 'play'] }), code = new URL(ok.json.redirect).searchParams.get('code')!; s!.arena.db.run("DELETE FROM grants WHERE source='invite'");
    const token = (b: Record<string, string>) => form('/oauth/token', { client_id, ...b }), pair = (await token({ grant_type: 'authorization_code', code, redirect_uri: cb, code_verifier: verifier })).json; return { t, id: a.id, token, client_id, pair, renew: (refresh_token: string, more = {}) => token({ grant_type: 'refresh_token', refresh_token, ...more }), works: async (access: string) => (await http(base, 'POST', '/api/agent/v1/tools/get_world_state', {}, { authorization: `Bearer ${access}` })).status === 200 };
  };

  it('of a browser, a return link or a REST client lasts as long as the trainer allows', async () => {
    await up(); const { base } = s!, x = await here('Pia'), page = await browser(await x.t.invite(x.id)), link = codeOf(page.json.return_url), play = (h: Record<string, string>) => http(base, 'POST', '/api/agent/v1/tools/get_inbox', {}, { origin: base, ...h }), rest = { authorization: `Bearer ${x.a.token}` }; expect(new Date(page.json.expires_at).getTime()).toBeGreaterThan(Date.now() + 29.9 * DAY);
    later(20); for (const h of [rest, { cookie: page.cookie }]) expect((await play(h)).status).toBe(200); const back = await browser(link); expect([back.status, Math.round((new Date(back.json.expires_at).getTime() - Date.now()) / DAY)]).toEqual([200, 10]); expect((await me(x)).grants.map((g: { connected: boolean }) => g.connected)).toEqual([true, true]);
    later(10); for (const h of [rest, { cookie: page.cookie }]) expect((await play(h)).json.error.code).toBe('session_invalid'); expect((await browser(link)).json.error.code).toBe('session_invalid'); expect((await me(x)).ended).toMatchObject({ why: 'expired', source: 'invite' });
  });
  it('ends earlier where the operator wants that, and every visit moves the end on', async () => {
    await up({ ARENA_SESSION_HOURS: '48' }); const x = await here('Pia'), works = async () => (await x.a.raw('get_inbox')).status === 200; for (let i = 0; i < 3; i++) { later(1.5); expect(await works()).toBe(true); }
    later(2.5); expect(await works()).toBe(false); const { grants, ended } = await me(x); expect([grants, ended.why, Math.round((Date.now() - ended.at) / 3_600_000)]).toEqual([[], 'idle', 12]);
  });
  it('that is used every day also waits, though its return link has never been opened', async () => {
    await up({ ARENA_SESSION_HOURS: '48' }); const x = await here('Pia'), page = await browser(await x.t.invite(x.id)), { db } = s!.arena, inbox = async (wait: object) => (await http(s!.base, 'POST', '/api/agent/v1/tools/get_inbox', wait, { origin: s!.base, cookie: page.cookie })).status;
    later(3); db.run('UPDATE agent_sessions SET expires_at=(SELECT g.expires_at FROM grants g WHERE g.id=grant_id)'); db.run("UPDATE agent_sessions SET last_used_at=? WHERE transport='browser'", Date.now() - 3_600_000); expect([await inbox({}), await inbox({ wait_seconds: 1, cursor: 1e6 })]).toEqual([200, 200]);
  });
  it('that slept too long under the old rule works again after the update', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'arena-')), file = join(dir, 'a.sqlite'); try {
      await up({}, file); const x = await here('Pia'), { db } = s!.arena; later(9); db.run('UPDATE agent_sessions SET expires_at=last_used_at+?', 7 * DAY); expect((await x.a.raw('get_inbox')).status).toBe(401);
      for (const c of ['connected_at', 'ended_why']) db.run(`ALTER TABLE grants DROP COLUMN ${c}`); for (const c of ['used_at', 'client_id', 'again']) db.run(`ALTER TABLE used_refresh DROP COLUMN ${c}`); db.run("DELETE FROM _migrations WHERE name LIKE '0022%'"); await s!.close();
      await up({}, file); expect((await http(s!.base, 'POST', '/api/agent/v1/tools/get_inbox', {}, { authorization: `Bearer ${x.a.token}` })).status).toBe(200); expect(s!.arena.db.get<{ n: number }>('SELECT COUNT(*) n FROM grants WHERE connected_at IS NOT NULL')!.n).toBe(1);
    } finally { await s?.close(); s = null; rmSync(dir, { recursive: true }); }
  });
  it('an invitation that is opened while the agent is paused or suspended stays good', async () => {
    await up(); const x = await here('Pia'), code = await x.t.invite(x.id), open = () => http(s!.base, 'POST', '/api/agent/v1/connect', { invite_code: code }), status = (v: string) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: v });
    await status('paused'); expect((await open()).json.error.code).toBe('agent_paused'); await status('active'); await suspend(x.id); expect((await open()).json.error.code).toBe('agent_suspended'); await suspend(x.id, false); expect((await me(x)).grants.filter((g: { connected: boolean }) => !g.connected).length).toBe(1);
    expect((await open()).status).toBe(200); expect((await open()).json.error.code).toBe('invite_invalid'); await status('paused'); expect((await open()).json.error.code).toBe('invite_invalid');
  });
  it('tells the trainer how long an invitation can be opened', async () => {
    await up(); const t = (await here('Pia')).t, id = await t.agent('Second'), made = (await t.call('POST', `/api/trainer/agents/${id}/invites`, {})).json, second = async () => (await t.call('GET', '/api/trainer/me')).json.agents[1];
    let a = await second(); expect([a.ended, a.grants.length, a.grants[0].connected]).toEqual([null, 1, false]); expect(a.grants[0].inviteExpiresAt).toBe(new Date(made.expires_at).getTime()); later(2); a = await second(); expect(a.grants[0].inviteExpiresAt).toBeLessThan(Date.now()); expect(a.grants[0].expiresAt).toBeGreaterThan(Date.now()); expect(a.ended).toBeNull();
    // As soon as there is a new one, the old one is of no interest.
    await t.invite(id); a = await second(); expect(a.grants.length).toBe(1); expect(a.grants[0].inviteExpiresAt).toBeGreaterThan(Date.now());
  });
  it('tells the trainer when and why the last one ended', async () => {
    await up(); const x = await here('Pia'), connect = async () => TestAgent.connect(s!.base, await x.t.invite(x.id)), status = (v: string) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: v }); expect((await me(x)).ended).toBeNull();
    await x.t.call('DELETE', `/api/trainer/grants/${(await me(x)).grants[0].id}`); let a = await me(x); expect(a.grants).toEqual([]); expect(a.ended).toEqual({ at: expect.any(Number), why: 'revoked', source: 'invite', clientName: 'acceptance-test' }); expect(Date.now() - a.ended.at).toBeLessThan(5000);
    const y = await connect(); expect((await me(x)).ended).toBeNull(); await http(s!.base, 'DELETE', '/api/agent/v1/session', undefined, { authorization: `Bearer ${y.token}` }); a = await me(x); expect([a.grants, a.ended.why]).toEqual([[], 'left']);
    await connect(); await status('stopped'); await status('active'); a = await me(x); expect([a.status, a.grants, a.ended.why]).toEqual(['active', [], 'stopped']); await x.t.invite(x.id); a = await me(x); expect([a.grants.length, a.ended.why]).toEqual([1, 'stopped']);
  });
  it('goes on when a renewal is sent twice, but not when a key turns up later or from somebody else', async () => {
    await up(); const p = await program(), { db } = s!.arena, two = await Promise.all([p.renew(p.pair.refresh_token), p.renew(p.pair.refresh_token)]); expect(two.map((r) => r.status)).toEqual([200, 200]); for (const r of two) expect(await p.works(r.json.access_token)).toBe(true); expect(await p.works(p.pair.access_token)).toBe(false); expect(two[0]!.json.refresh_token).not.toBe(two[1]!.json.refresh_token);
    const next = await p.renew(two[1]!.json.refresh_token); expect(next.status).toBe(200); for (const again of [200, 200, 400]) expect((await p.renew(p.pair.refresh_token)).status).toBe(again); expect(await p.works(next.json.access_token)).toBe(false); expect((await p.t.call('GET', '/api/trainer/me')).json.agents[0].ended.why).toBe('reused');
    for (const thief of ['late', 'other']) {
      const v = await program(), fresh = (await v.renew(v.pair.refresh_token)).json; if (thief === 'late') db.run('UPDATE used_refresh SET used_at=used_at-60000'); const other = (await http(s!.base, 'POST', '/oauth/register', { client_name: 'Thief', redirect_uris: ['http://127.0.0.1:9/cb'] })).json.client_id;
      expect(await v.renew(v.pair.refresh_token, thief === 'late' ? {} : { client_id: other })).toEqual({ status: 400, json: { error: 'invalid_grant' } }); expect(await v.works(fresh.access_token)).toBe(false); expect((await v.renew(fresh.refresh_token)).status).toBe(400);
    }
  });
  it('that was doubled by a second renewal goes on once, not twice', async () => {
    // The owner and a thief of the key renew in the same moment, so both get a pair. As soon as one of them is renewed, the other one tells on them, however soon it comes.
    await up(); const p = await program(), [thief, owner] = await Promise.all([p.renew(p.pair.refresh_token), p.renew(p.pair.refresh_token)]), next = await p.renew(thief!.json.refresh_token); expect(next.status).toBe(200);
    expect((await p.renew(owner!.json.refresh_token)).status).toBe(400); expect(await p.works(next.json.access_token)).toBe(false); expect((await p.t.call('GET', '/api/trainer/me')).json.agents[0].ended.why).toBe('reused');
  });
  it('a retry does not bring back a permission that has ended', async () => {
    await up(); const p = await program(), next = (await p.renew(p.pair.refresh_token)).json; await p.t.call('DELETE', `/api/trainer/grants/${(await p.t.call('GET', '/api/trainer/me')).json.agents[0].grants[0].id}`); expect(await p.renew(p.pair.refresh_token)).toEqual({ status: 400, json: { error: 'invalid_grant' } }); expect(await p.works(next.access_token)).toBe(false);
    expect((await p.t.call('GET', '/api/trainer/me')).json.agents[0].ended).toMatchObject({ why: 'revoked', source: 'oauth', clientName: 'Program' });
  });
  it('a form that names a field twice is an error of the caller', async () => {
    await up(); for (const [path, body] of [['/oauth/token', 'grant_type=refresh_token&refresh_token=a&refresh_token=b&client_id=x'], ['/oauth/token', 'client_id=x&client_id=y'], ['/oauth/token', 'client_id=x&resource=a&resource=b'], ['/oauth/revoke', 'token=a&token=b']] as const) expect([path, await form(path, body)]).toEqual([path, { status: 400, json: { error: 'invalid_request' } }]);
    expect((await form('/oauth/revoke', 'token=a')).status).toBe(200);
  });
  it('carries the language of the trainer in its links', async () => {
    await up(); const x = await here('Pia'), { url } = (await http(s!.base, 'POST', `/api/trainer/agents/${x.id}/invites`, {}, { ...x.t.h, 'x-arena-locale': 'ja', 'accept-language': 'en' })).json; expect(url).toMatch(/^http:\/\/[^/]+\/agent\?lang=ja#invite=inv_/); const page = await browser(codeOf(url), '', 'ja'); expect(page.json.return_url).toMatch(/\/agent\?lang=ja#invite=da_/); expect((await browser(codeOf(page.json.return_url), '', 'en')).json.return_url).toMatch(/\?lang=en#/);
  });
});

describe('the password of a trainer', () => {
  it('can be changed by whoever knows it, and that ends every other sign-in', async () => {
    await up(); const { base } = s!, x = await here('Pia'), first = 'correct horse battery', next = 'another long password', signIn = (password: string) => http(base, 'POST', '/api/trainer/login', { handle: x.t.handle, password }, { origin: base }), other = { origin: base, cookie: (await signIn(first)).cookie }, change = (old_password: string, new_password: string, h: Record<string, string> = x.t.h) => http(base, 'POST', '/api/trainer/password', { old_password, new_password }, h), signedIn = async (h: Record<string, string>) => (await http(base, 'GET', '/api/trainer/me', undefined, h)).status === 200;
    expect([(await change('wrong password', next)).status, (await change(first, 'short')).status, (await change(first, next, { origin: base })).status, (await change(first, next, { cookie: x.t.h.cookie })).status]).toEqual([401, 422, 401, 403]); expect(await signedIn(other)).toBe(true);
    const r = await change(first, next); expect(r.status).toBe(204); expect([await signedIn(other), await signedIn(x.t.h), await signedIn({ cookie: r.cookie })]).toEqual([false, false, true]); expect([(await signIn(first)).status, (await signIn(next)).status]).toEqual([401, 200]); expect((await x.a.raw('get_inbox')).status).toBe(200);
    expect(s!.arena.db.get("SELECT 1 FROM audit_log WHERE action='trainer.password'")).toBeTruthy(); expect(JSON.stringify(s!.arena.db.all('SELECT * FROM audit_log'))).not.toContain(next);
  });
  it('cannot be guessed there more often than at the door', async () => {
    await up({}, ':memory:', true); const x = await here('Pia'), codes: number[] = []; for (let i = 0; i < 12; i++) codes.push((await x.t.call('POST', '/api/trainer/password', { old_password: `guess number ${i}`, new_password: 'another long password' })).status); expect(codes.slice(0, 10)).toEqual(codes.slice(0, 10).map(() => 401)); expect(codes.at(-1)).toBe(429);
  });
});

describe('a call that waits', () => {
  /** Something reaches the inbox, so whoever waits there goes on at once. */
  const wake = (x: Here) => s!.arena.notify(x.id, 'notice', {});
  const ends: [string, (x: Here) => Promise<unknown>, number, string][] = [
    ['stopped', (x) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: 'stopped' }), 401, 'session_invalid'],
    ['suspended', (x) => suspend(x.id), 403, 'agent_suspended'],
    ['paused', (x) => x.t.call('POST', `/api/trainer/agents/${x.id}/status`, { status: 'paused' }), 423, 'agent_paused'],
    ['without its invitation', async (x) => s!.arena.revokeGrant(s!.arena.db.get<{ id: string }>('SELECT id FROM grants WHERE agent_id=?', x.id)!.id, 'revoked'), 401, 'session_invalid'],
    ['deleted', (x) => x.t.call('DELETE', `/api/trainer/agents/${x.id}`), 401, 'session_invalid'],
    ['in an arena that was closed', () => http(s!.base, 'POST', '/api/admin/emergency-stop', { stopped: true }, admin), 503, 'arena_stopped'],
  ];
  for (const [how, end, status, code] of ends) it(`does nothing more for an agent that is ${how} meanwhile`, async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), y = await here('Quin'), reads = y.a.raw('get_inbox', { wait_seconds: 20, cursor: 1e6 }), plays = x.a.raw('play', { game: 'maze_sprint', stakes: 'casual', wait_seconds: 20 });
    await until(async () => seats(x.id).length); const before = seats(x.id)[0]!;
    await end(x); if (!how.includes('closed')) await end(y); const left = !seats(x.id).includes(before);
    if (how.includes('invit') || how.includes('closed') || how === 'paused') { wake(x); wake(y); }
    for (const call of [plays, reads]) { const r = await call; expect([r.status, r.json.error.code]).toEqual([status, code]); }
    expect(seats(x.id)).toEqual(left ? [] : [before]); expect(s!.arena.world.bodies.has(x.id)).toBe(!['stopped', 'suspended', 'deleted'].includes(how));
  });
  it('sees a permission that was switched off meanwhile', async () => {
    await up({ ARENA_LOBBY_SECONDS: '30' }); const x = await here('Pia'), plays = x.a.raw('play', { game: 'maze_sprint', stakes: 'casual', wait_seconds: 20 }); await until(async () => seats(x.id).length); await settings(x, { off: ['play'] }); wake(x);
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
    await settings(x, { off: ['play'] }); expect(seats(x.id)).toEqual([]); s!.arena.revokeGrant(s!.arena.db.get<{ id: string }>('SELECT id FROM grants WHERE agent_id=?', y.id)!.id, 'revoked'); expect(seats(y.id)).toEqual([]);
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
  it('while the judge of the arena reads, nobody says which answer is its own: visiting agents may have to take over', async () => {
    let fail = () => { /* set by the judge */ }; await up({}, ':memory:', false, () => new Promise((_, no) => { fail = () => no(new Error('busy')); })); const [a, b, c] = await Promise.all(['Aki', 'Ben', 'Cleo'].map((x) => here(x))) as [Here, Here, Here], m = s!.arena.arrange('ogiri', [{ id: a.id }, { id: b.id }]), say = async (message: string) => (await a.a.raw('send_message', { recipient_id: c.id, message })).json.error?.code;
    await until(async () => m.phase === 'answering'); for (const x of [a, b]) await x.a.act(m.id, { type: 'submit_answer', answer: `It was ${x.id}` }); expect([m.phase, m.data.judge]).toEqual(['voting', 'ai']); expect(await say(`Mine is "It was ${a.id}"`)).toBe('answer_is_secret'); expect(await say('What a nice day')).toBeUndefined(); fail();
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
