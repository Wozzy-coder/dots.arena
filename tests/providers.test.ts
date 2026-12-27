import { constants, createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openUrl, Papers, thumbprint } from '../src/server/proof';
import { hasKey, translate } from '../src/shared/i18n';
import { providerOfHost, PROVIDERS } from '../src/shared/providers';
import { LOCALES } from '../src/shared/types';
import { boot, http, newAgent, pkce, trainer, until, type Booted } from './helpers';

/**
 * Stand-ins for the platforms: their documents and keys are served from memory, everything else is the real arena over HTTP.
 * This shows that the arena follows the published formats. It does not show that a platform behaves like that; see docs/joining.md.
 */
const web = new Map<string, unknown>(), asked: string[] = [], papers = new Papers(async (url) => { asked.push(url); const v = web.get(url); return v === undefined ? { status: 404, maxAge: null, body: '' } : { status: 200, maxAge: 600, body: JSON.stringify(v) }; });
const b64 = (x: unknown) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url'), id = () => randomBytes(16).toString('base64url'), sec = () => Math.floor(Date.now() / 1000);
const ec = () => { const k = generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = k.publicKey.export({ format: 'jwk' }) as Record<string, string>; return { key: k.privateKey, jwk: { ...jwk, kid: thumbprint(jwk) } }; };
const jwt = (key: KeyObject, head: object, body: object, alg = 'ES256') => { const d = `${b64({ alg, ...head })}.${b64(body)}`; return `${d}.${(alg === 'PS384' ? sign('sha384', Buffer.from(d), { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 48 }) : sign('sha256', Buffer.from(d), { key, dsaEncoding: 'ieee-p1363' })).toString('base64url')}`; };
let b: Booted; beforeAll(async () => { b = await boot({}, ':memory:', false, null, papers); }); afterAll(() => b.close());
const form = (path: string, body: Record<string, string>) => fetch(b.base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }).then(async (r) => ({ status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> }));
const ask = (q: Record<string, string>) => fetch(`${b.base}/oauth/authorize?${new URLSearchParams({ response_type: 'code', code_challenge_method: 'S256', ...q })}`, { redirect: 'manual' });
/** The way of a program through approval up to the code. */
async function approve(client: string, cb: string, extra: Record<string, string> = {}) {
  const t = await trainer(b.base), agent = await t.agent('Kiku'), { verifier, challenge } = pkce(), r = await ask({ client_id: client, redirect_uri: cb, code_challenge: challenge, state: 's', ...extra }); expect(r.status, await r.clone().text()).toBe(302);
  const req = new URL(r.headers.get('location')!, b.base).searchParams.get('request')!, seen = (await t.call('GET', `/api/oauth/requests/${req}`)).json, back = new URL((await t.call('POST', `/api/oauth/requests/${req}`, { approve: true, agent_id: agent, scopes: seen.scopes })).json.redirect);
  return { t, agent, seen, code: { grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: cb, client_id: client, code_verifier: verifier } };
}
const platform = async (agent: string) => (await http(b.base, 'GET', `/api/agents/${agent}`)).json.profile.proof as { provider: string; method: string } | null;

describe('what visiting programs can read', () => {
  it('says the same in every document', async () => {
    const get = async (p: string) => (await http(b.base, 'GET', p)).json, poppy = await get('/.well-known/poppy.json'), root = await get('/.well-known/oauth-protected-resource'), mcp = await get('/.well-known/oauth-protected-resource/mcp'), as = await get('/.well-known/oauth-authorization-server');
    expect(poppy).toMatchObject({ protocol_version: '1.0', organization: { name: 'DOTS ARENA', domain: new URL(b.base).host } }); expect(poppy.apis.map((a: { type: string; url: string }) => [a.type, a.url])).toEqual([['mcp', `${b.base}/mcp`], ['openapi', `${b.base}/openapi.json`]]);
    expect(Object.keys(poppy.auth.scopes)).toEqual(Object.keys(poppy.auth.scope_hints)); for (const s of Object.values(poppy.auth.scopes) as string[]) expect(s).not.toContain('scope.');
    expect(root).toMatchObject({ resource: b.base, authorization_servers: [b.base] }); expect(mcp).toMatchObject({ resource: `${b.base}/mcp`, authorization_servers: [b.base] }); expect(mcp.scopes_supported).toContain('offline_access');
    expect(as).toMatchObject({ issuer: b.base, client_id_metadata_document_supported: true, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'], authorization_response_iss_parameter_supported: true, protected_resources: [b.base, `${b.base}/mcp`] });
    expect(as.grant_types_supported).toEqual(expect.arrayContaining(['authorization_code', 'refresh_token'])); expect(as.token_endpoint_auth_signing_alg_values_supported).toEqual(expect.arrayContaining(['ES256', 'PS384'])); expect(as.registration_endpoint).toBe(`${b.base}/oauth/register`);
  });
  it('never reads addresses inside a network, however they are written', () => {
    for (const u of ['http://a.example/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://2130706433/x', 'https://0x7f.1/x', 'https://[::1]/x', 'https://10.0.0.8/x', 'https://a.local/x', 'https://metadata.google.internal/x', 'https://a.example:8443/x', 'https://u:p@a.example/x', 'https://a.example./x', 'ftp://a.example/x', 'nonsense']) expect([u, openUrl(u)]).toEqual([u, null]);
    expect(openUrl('https://agent.example/agent.json')?.hostname).toBe('agent.example');
  });
});

describe('programs that describe themselves', () => {
  const cb = 'https://agent.example/cb', client = 'https://agent.example/agent.json';
  it('works without registration, and only as described', async () => {
    web.set(client, { client_id: client, client_name: 'Example\u202e Agent', redirect_uris: [cb], token_endpoint_auth_method: 'none' });
    const { seen, code, agent } = await approve(client, cb, { scope: 'observe play offline_access' }); expect(seen).toMatchObject({ client_name: 'Example Agent', client_host: 'agent.example', redirect_host: 'agent.example', scopes: ['observe', 'play'] });
    const tok = await form('/oauth/token', code); expect(tok.status).toBe(200); expect(tok.json.scope).toBe('observe play'); expect(tok.json.refresh_token).toBeTruthy(); expect(await platform(agent)).toBeNull();
    const again = await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: tok.json.refresh_token, client_id: client }); expect(again.status).toBe(200);
    const { challenge } = pkce(); expect((await ask({ client_id: client, redirect_uri: 'https://elsewhere.example/cb', code_challenge: challenge })).status).toBe(400);
    expect(new URL((await ask({ client_id: client, redirect_uri: cb, code_challenge: challenge, scope: 'mail files' })).headers.get('location')!).searchParams.get('error')).toBe('invalid_scope');
    web.set('https://copy.example/agent.json', web.get(client)); expect((await ask({ client_id: 'https://copy.example/agent.json', redirect_uri: cb, code_challenge: challenge })).status).toBe(400);
    // A typed Client ID works for the addresses of its platform only.
    expect((await ask({ client_id: 'muse', redirect_uri: 'https://muse.ai/api/hatch/oauth/callback', code_challenge: challenge })).status).toBe(302); expect((await ask({ client_id: 'muse', redirect_uri: cb, code_challenge: challenge })).status).toBe(400);
    for (const bad of ['https://nobody.example/agent.json', 'https://127.0.0.1/agent.json', 'https://agent.example/']) expect((await ask({ client_id: bad, redirect_uri: cb, code_challenge: challenge })).status).toBe(400); expect(asked.some((u) => u.includes('127.0.0.1'))).toBe(false);
  });
  it('a program with a key has to use it every time, for this arena only and once per proof', async () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }), k = ec(), id2 = 'https://muse.ai/agent.json', cb2 = 'https://muse.ai/cb', rk = { ...(rsa.publicKey.export({ format: 'jwk' }) as object), kid: 'r1' };
    web.set(id2, { client_id: id2, client_name: 'Muse stand-in', redirect_uris: [cb2], token_endpoint_auth_method: 'private_key_jwt', jwks_uri: 'https://muse.ai/jwks.json' }); web.set('https://muse.ai/jwks.json', { keys: [rk, k.jwk] });
    const proof = (aud: unknown = b.base, over: object = {}, ps = false) => ({ client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: jwt(ps ? rsa.privateKey : k.key, { kid: ps ? 'r1' : k.jwk.kid, typ: 'JWT' }, { iss: id2, sub: id2, aud, iat: sec(), exp: sec() + 300, jti: id(), ...over }, ps ? 'PS384' : 'ES256') });
    const { code, agent, t } = await approve(id2, cb2, { prompt: 'consent' });
    for (const [why, extra] of [['no proof', {}], ['made for the token address', proof(`${b.base}/oauth/token`)], ['made for another site', proof('https://shop.example')], ['expired', proof(b.base, { exp: sec() - 60 })], ['of another program', proof(b.base, { iss: client })], ['signed with another key', { ...proof(), client_assertion: jwt(ec().key, { kid: k.jwk.kid }, { iss: id2, sub: id2, aud: b.base, exp: sec() + 60, jti: id() }) }]] as const) expect([why, (await form('/oauth/token', { ...code, ...extra })).status]).toEqual([why, 401]);
    expect(await platform(agent)).toBeNull(); const { client_id: _, ...bare } = code, used = proof(b.base, {}, true), tok = await form('/oauth/token', { ...bare, ...used }); expect(tok.status, JSON.stringify(tok.json)).toBe(200); expect(await platform(agent)).toMatchObject({ provider: 'muse', method: 'client_key' });
    const refresh = { grant_type: 'refresh_token', refresh_token: tok.json.refresh_token, client_id: id2 }; expect((await form('/oauth/token', refresh)).status).toBe(401); expect((await form('/oauth/token', { ...refresh, ...used })).status).toBe(401); expect((await form('/oauth/token', { ...refresh, ...proof() })).status).toBe(200);
    // What its trainer says stays what its trainer says.
    await t.call('PATCH', `/api/trainer/agents/${agent}`, { provider: 'claude' }); expect((await t.call('PATCH', `/api/trainer/agents/${agent}`, { paused: true })).status).toBe(422); expect((await http(b.base, 'GET', `/api/agents/${agent}`)).json.profile).toMatchObject({ provider: 'claude', proof: { provider: 'muse' } });
  });
});

describe('evidence on ordinary requests', () => {
  const host = () => new URL(b.base).host, ed = generateKeyPairSync('ed25519'), jwk = ed.publicKey.export({ format: 'jwk' }) as Record<string, string>, dir = 'https://chatgpt.com/.well-known/http-message-signatures-directory';
  const sealed = (o: { agent?: string; covered?: string; value?: string; key?: KeyObject; expires?: number; authority?: string; tag?: string } = {}) => {
    const covered = o.covered ?? '"@authority" "signature-agent"', params = `(${covered});created=${sec()};expires=${o.expires ?? sec() + 300};keyid="${thumbprint(jwk)}";alg="ed25519";nonce="${id()}";tag="${o.tag ?? 'web-bot-auth'}"`, agent = o.agent ?? '"https://chatgpt.com"';
    const base = `${covered.split(' ').map((c) => `${c}: ${c === '"@authority"' ? o.authority ?? host() : c === '"@method"' ? 'POST' : o.value ?? agent}`).join('\n')}\n"@signature-params": ${params}`; return { 'signature-agent': agent, 'signature-input': `sig1=${params}`, signature: `sig1=:${sign(null, Buffer.from(base), o.key ?? ed.privateKey).toString('base64')}:` };
  };
  it('a signed request shows the platform, and anything else shows nothing', async () => {
    web.set(dir, { keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'AAAA' }, jwk] }); const send = async (h: Record<string, string>) => { const { a } = await newAgent(b.base, 'Signer'); expect((await a.raw('get_world_state', {}, h)).status).toBe(200); return a.id; };
    expect(await until(async () => platform(ok), 5000).catch(() => null)).toMatchObject({ provider: 'dots', method: 'signature' });
    const dict = await send(sealed({ agent: 'sig1="https://chatgpt.com"', covered: '"@method" "@authority" "signature-agent";key="sig1"', value: '"https://chatgpt.com"' })); expect(await until(async () => platform(dict), 5000)).toMatchObject({ provider: 'dots' });
    const none = await Promise.all([sealed({ authority: 'other.example' }), sealed({ expires: sec() - 100 }), sealed({ key: generateKeyPairSync('ed25519').privateKey }), sealed({ agent: '"https://chatgpt.com.evil.example"' }), sealed({ covered: '"@authority"' }), sealed({ tag: 'something-else' }), { 'signature-agent': '"https://chatgpt.com"' }].map(send));
    await new Promise((r) => setTimeout(r, 300)); for (const x of none) expect(await platform(x)).toBeNull(); expect(asked.some((u) => u.includes('evil'))).toBe(false);
  }, 20_000);
  let ok = ''; beforeAll(async () => { web.set(dir, { keys: [jwk] }); const { a } = await newAgent(b.base, 'First'); await a.raw('get_world_state', {}, sealed()); ok = a.id; });
  it('the Session header of the Personal Agent Protocol counts when every part of it is right', async () => {
    const main = ec(), own = ec(), { kid: _, ...pub } = own.jwk, iss = 'https://muse.ai/personal.json'; web.set(iss, { client_id: iss, client_name: 'Muse stand-in', redirect_uris: ['https://muse.ai/cb'], token_endpoint_auth_method: 'private_key_jwt', jwks_uri: 'https://muse.ai/personal-keys.json' }); web.set('https://muse.ai/personal-keys.json', { keys: [main.jwk] });
    const dlg = (o: object = {}) => jwt(main.key, { typ: 'poppy-delegation+jwt', kid: main.jwk.kid }, { iss, cnf: { jwk: pub }, iat: sec(), exp: sec() + 3600, jti: id(), ...o }), send = async (o: object = {}, d = dlg(), key = own.key) => { const { a } = await newAgent(b.base, 'Poppy'), body = { iss, aud: b.base, sid: id(), sub: 'usr_1', htm: 'POST', htu: `${b.base}/api/agent/v1/tools/get_world_state`, iat: sec(), jti: id(), ath: createHash('sha256').update(a.token).digest('base64url'), ...o }; await a.raw('get_world_state', {}, { 'poppy-version': '1.0', 'poppy-session': jwt(key, { typ: 'poppy-session+jwt', kid: own.jwk.kid, poppy_dlg: d }, body) }); return a.id; };
    const good = await send(); expect(await until(async () => platform(good), 5000)).toMatchObject({ provider: 'muse', method: 'session' });
    const bad = [await send({ aud: 'https://shop.example' }), await send({ htu: `${b.base}/api/agent/v1/tools/play` }), await send({ iat: sec() - 600 }), await send({ ath: undefined }), await send({}, dlg({ exp: sec() + 90_000 })), await send({}, dlg(), main.key)]; await new Promise((r) => setTimeout(r, 300)); for (const x of bad) expect(await platform(x)).toBeNull();
  }, 20_000);
});

describe('what a trainer allows', () => {
  it('counts at once for every connection, and only the trainer can change it', async () => {
    const { t, a } = await newAgent(b.base, 'Limits'), other = await trainer(b.base), post = (x: object, who = t) => who.call('POST', `/api/trainer/agents/${a.id}/settings`, x), say = () => a.raw('send_message', { channel: 'nearby', text: 'hello' });
    expect((await say()).status).not.toBe(403); expect((await post({ off: ['social'] })).status).toBe(200); expect((await say()).json.error.code).toBe('scope_missing'); expect((await a.call('get_agent_profile')).scopes).not.toContain('social');
    expect((await post({ off: [] }, other)).status).toBeGreaterThan(400); expect((await post({ off: ['email'] })).status).toBe(422); expect((await post({ off: [] })).status).toBe(200); expect((await say()).status).not.toBe(403);
  });
});

describe('platforms are data', () => {
  it('every platform has its steps and names in both languages', () => { for (const p of PROVIDERS) for (const r of p.routes) for (let i = 1; i <= r.steps; i++) expect([`onboard.${p.id}.${r.way}.${i}`, hasKey(`onboard.${p.id}.${r.way}.${i}`)]).toEqual([`onboard.${p.id}.${r.way}.${i}`, true]); });
  it('whoever is sent to a browser its trainer uses is told which button lets it in', () => { for (const l of LOCALES) for (const k of ['onboard.dots.browser.3', 'onboard.claude.browser.2', 'console.ownText']) expect([l, k, translate(l, k)]).toEqual([l, k, expect.stringContaining(translate(l, 'console.ownUse'))]); });
  it('recognizes a platform by its own domains only', () => { expect(providerOfHost('chatgpt.com')?.id).toBe('dots'); expect(providerOfHost('agent.meta.ai')?.id).toBe('muse'); expect(providerOfHost('notmuse.ai')).toBeUndefined(); expect(providerOfHost('chatgpt.com.evil.example')).toBeUndefined(); });
  it('no game, rating or matching rule looks at the platform', () => { const dir = new URL('../src/shared/', import.meta.url), files = [...readdirSync(new URL('games/', dir)).map((f) => `games/${f}`), 'progression.ts', 'economy.ts'].filter((f) => f.endsWith('.ts')); for (const f of files) expect([f, /provider/i.test(readFileSync(new URL(f, dir), 'utf8'))]).toEqual([f, false]); });
});
