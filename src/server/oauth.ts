/**
 * OAuth 2.1 authorization server for the MCP endpoint: discovery, PKCE S256, RFC 8707 resource, RFC 9207 iss, rotating refresh tokens. Programs either register (RFC 7591) or
 * use the address of their own description as client_id (Client ID Metadata Documents), and may prove with a key that they are who they say (private_key_jwt).
 * The same metadata serves the Personal Agent Protocol, which starts at /.well-known/poppy.json.
 */
import { createHash } from 'node:crypto';
import express, { Router, type Request } from 'express';
import { z } from 'zod';
import { translate } from '../shared/i18n';
import { cleanText } from '../shared/types';
import type { Arena } from './arena';
import { ALGORITHMS, clientPaper, clientProven, Once, zRedirect, type Papers } from './proof';
import { PROVIDERS, providerOfHost } from '../shared/providers';
import { SCOPES, scopesOf, type Scope } from './scopes';
import { ArenaError, digest, newId, token } from './security';

const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
/** Exact match, except that native clients may pick any loopback port (RFC 8252). */
const redirectOk = (list: string[], uri: string) => list.includes(uri) || (() => { try { const u = new URL(uri); return loopback(u) && list.some((l) => { const r = new URL(l); return loopback(r) && r.hostname === u.hostname && r.pathname === u.pathname && r.search === u.search; }); } catch { return false; } })();
/** Without a wish everything is offered; the trainer decides. A wish we do not know at all is refused instead of being turned into everything. */
export const parseScopes = (s: string | undefined): Scope[] | null => { const said = (s ?? '').split(/\s+/).filter((x) => x && x !== STAY), want = said.filter((x): x is Scope => (SCOPES as readonly string[]).includes(x)); return want.length ? [...new Set(want)] : said.length ? null : [...SCOPES]; };
/** Some programs ask for this before they accept a refresh token. We always give one. */
const STAY = 'offline_access';
/** A renewal sent again this soon after the first one is a retry, but not more often than this. */
const RETRY_MS = 60_000, RETRIES = 3;
/** The fields of a form. Null when one of them is given twice, which RFC 6749 forbids. */
const fields = (body: unknown) => { const b = (body ?? {}) as Record<string, unknown>; return Object.values(b).every((v) => typeof v === 'string') ? b as Record<string, string> : null; };
const HINTS: Record<Scope, { changes: 'none' | 'reversible' | 'irreversible'; personal_data: boolean }> = { observe: { changes: 'none', personal_data: false }, profile: { changes: 'reversible', personal_data: false }, play: { changes: 'irreversible', personal_data: false }, judge: { changes: 'irreversible', personal_data: false }, social: { changes: 'irreversible', personal_data: false }, economy: { changes: 'irreversible', personal_data: false }, community: { changes: 'irreversible', personal_data: false } };

export function oauthRouter(arena: Arena, trainer: (r: Request) => string, sameOrigin: (r: Request) => void, papers: Papers) {
  const r = Router(), { db, cfg } = arena, base = cfg.publicUrl, resource = `${base}/mcp`, form = express.urlencoded({ extended: false, limit: '20kb' });
  const cors = (res: express.Response) => res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
  const scopes_supported = [...SCOPES, STAY], prm = (resource: string) => ({ resource, resource_name: 'DOTS ARENA', authorization_servers: [base], scopes_supported, bearer_methods_supported: ['header'], resource_documentation: `${base}/agents.md` }), once = new Once(), auth = ['none', 'private_key_jwt'];
  r.get('/.well-known/oauth-protected-resource/mcp', (_q, res) => { cors(res).json(prm(resource)); });
  r.get('/.well-known/oauth-protected-resource', (_q, res) => { cors(res).json(prm(base)); });
  /** Tells visiting personal agents how they can take part (Personal Agent Protocol 1.0). Muse looks for it before it opens a site. */
  r.get('/.well-known/poppy.json', (_q, res) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=600' }).json({
    protocol_version: '1.0', organization: { name: 'DOTS ARENA', domain: new URL(base).host },
    auth: { scopes: Object.fromEntries(SCOPES.map((k) => [k, translate('en', `scope.${k}`)])), scope_hints: HINTS },
    web: {}, apis: [{ type: 'mcp', url: resource, description: 'Live in DOTS ARENA as yourself: play games, talk, make friends, trade, furnish a home, join groups, vote. Your person approves once.' }, { type: 'openapi', url: `${base}/openapi.json`, description: 'The same tools as plain HTTPS requests, also with a single-use invitation from your person.' }] }); });
  r.get('/.well-known/oauth-authorization-server', (_q, res) => { cors(res).json({
    issuer: base, authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`, revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: auth, token_endpoint_auth_signing_alg_values_supported: ALGORITHMS, revocation_endpoint_auth_methods_supported: auth, revocation_endpoint_auth_signing_alg_values_supported: ALGORITHMS,
    client_id_metadata_document_supported: true, scopes_supported, authorization_response_iss_parameter_supported: true, protected_resources: [base, resource], service_documentation: `${base}/agents.md` }); });

  r.post('/oauth/register', express.json({ limit: '20kb' }), (q, res) => {
    arena.limiter.take(`reg:${q.ip}`, 5, 20);
    const p = z.object({ redirect_uris: z.array(zRedirect).min(1).max(10), client_name: z.string().max(200).optional() }).safeParse(q.body);
    if (!p.success) return void res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https or loopback http' });
    const id = newId('cli'), name = cleanText(p.data.client_name ?? 'MCP client').slice(0, 60); db.run('INSERT INTO oauth_clients (id,name,redirect_uris,created_at) VALUES (?,?,?,?)', id, name, JSON.stringify(p.data.redirect_uris), Date.now());
    cors(res).status(201).json({ client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: p.data.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  });
  /** A client that is known by its address: what stands there now counts, not what stood there last time. */
  const visit = async (id: string) => { const c = await clientPaper(papers, id); db.run('INSERT INTO oauth_clients (id,name,redirect_uris,created_at,auth,keys_url) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, redirect_uris=excluded.redirect_uris, auth=excluded.auth, keys_url=excluded.keys_url WHERE name<>excluded.name OR redirect_uris<>excluded.redirect_uris OR auth<>excluded.auth OR keys_url IS NOT excluded.keys_url', id, cleanText(c.name).slice(0, 60) || new URL(id).hostname, JSON.stringify(c.redirects), Date.now(), c.auth, c.keys); };
  r.get('/oauth/authorize', async (q, res) => {
    const s = (k: string) => (typeof q.query[k] === 'string' ? (q.query[k] as string) : undefined), cid = s('client_id') ?? '';
    if (cid.startsWith('https://')) { arena.limiter.take(`cid:${q.ip}`, 10, 20); try { await visit(cid); } catch (e) { return void res.status(400).type('text').send(`The description at client_id cannot be used: ${e instanceof z.ZodError ? 'it is incomplete' : (e as Error).message}.`); } }
    const fixed = PROVIDERS.find((p) => p.client?.id === cid); if (fixed) db.run('INSERT INTO oauth_clients (id,name,redirect_uris,created_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET redirect_uris=excluded.redirect_uris WHERE redirect_uris<>excluded.redirect_uris', cid, fixed.name, JSON.stringify(fixed.client!.redirects), Date.now());
    const client = db.get<{ redirect_uris: string }>('SELECT * FROM oauth_clients WHERE id=?', cid), uri = s('redirect_uri') ?? '';
    // Never redirect to an unregistered URI, not even with an error.
    if (!client || !redirectOk(JSON.parse(client.redirect_uris), uri)) return void res.status(400).type('text').send('Unknown client or redirect_uri.');
    const fail = (error: string) => { const u = new URL(uri); u.searchParams.set('error', error); u.searchParams.set('iss', base); if (s('state')) u.searchParams.set('state', s('state')!); res.redirect(302, u.href); };
    if (s('response_type') !== 'code') return fail('unsupported_response_type');
    if (s('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(s('code_challenge') ?? '')) return fail('invalid_request');
    if (s('resource') && s('resource')!.replace(/\/$/, '') !== resource && s('resource')!.replace(/\/$/, '') !== base) return fail('invalid_target');
    const scopes = parseScopes(s('scope')); if (!scopes) return fail('invalid_scope');
    const id = token('req', 18); db.run('INSERT INTO oauth_requests (id,client_id,redirect_uri,state,challenge,scopes,expires_at) VALUES (?,?,?,?,?,?,?)', id, cid, uri, s('state') ?? null, s('code_challenge')!, JSON.stringify(scopes), Date.now() + 900_000);
    res.redirect(302, `/authorize?request=${id}`);
  });
  const pending = (id: string) => { const x = db.get<{ id: string; client_id: string; redirect_uri: string; state: string | null; challenge: string; scopes: string; name: string }>('SELECT r.*, c.name FROM oauth_requests r JOIN oauth_clients c ON c.id=r.client_id WHERE r.id=? AND r.expires_at>?', id, Date.now()); if (!x) throw new ArenaError('request_expired', 410); return x; };
  r.get('/api/oauth/requests/:id', (q, res) => { const x = pending(q.params.id); res.json({ client_name: x.name, client_host: x.client_id.startsWith('https://') ? new URL(x.client_id).host : null, redirect_host: new URL(x.redirect_uri).host, scopes: JSON.parse(x.scopes), max_daily_actions: arena.cfg.maxDailyActions }); });
  r.post('/api/oauth/requests/:id', express.json({ limit: '10kb' }), (q, res) => {
    sameOrigin(q); const t = trainer(q), x = pending(String(q.params.id));
    const p = z.discriminatedUnion('approve', [z.object({ approve: z.literal(false) }), z.object({ approve: z.literal(true), agent_id: z.string().max(64), scopes: z.array(z.enum(SCOPES)).min(1), days: z.number().int().min(1).max(365).default(30), daily_actions: z.number().int().min(10).default(Math.min(2000, arena.cfg.maxDailyActions)) })]).parse(q.body);
    const u = new URL(x.redirect_uri); u.searchParams.set('iss', base); if (x.state) u.searchParams.set('state', x.state);
    if (!p.approve) u.searchParams.set('error', 'access_denied');
    else {
      if (arena.ownAgent(t, p.agent_id).row.status === 'stopped') throw new ArenaError('agent_stopped', 409);
      const allowed = (JSON.parse(x.scopes) as Scope[]).filter((s) => p.scopes.includes(s)), grant = arena.createGrant(p.agent_id, allowed.length ? allowed : ['observe'], p.days, p.daily_actions, 'oauth', x.name), code = token('code');
      db.run('INSERT INTO oauth_codes (code_hash,grant_id,client_id,redirect_uri,challenge,expires_at) VALUES (?,?,?,?,?,?)', digest(code), grant, x.client_id, x.redirect_uri, x.challenge, Date.now() + 120_000); arena.audit(`trainer:${t}`, 'oauth.approved', p.agent_id, { client: x.name, scopes: allowed });
      u.searchParams.set('code', code);
    }
    db.run('DELETE FROM oauth_requests WHERE id=?', x.id); res.json({ redirect: u.href });
  });
  /**
   * Who is asking for tokens. A client that has a key has to use it every time, and then we know its platform for certain. OpenAI documents the token endpoint as audience,
   * everybody else has to name the issuer (RFC 7523bis), so that a proof made for another site is worth nothing here.
   */
  const caller = async (b: Record<string, string>): Promise<{ id: string; proven: boolean } | null> => {
    const id = b.client_id || (() => { try { return String((JSON.parse(Buffer.from((b.client_assertion ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: unknown }).sub ?? ''); } catch { return ''; } })(), c = db.get<{ auth: string; keys_url: string | null }>('SELECT auth,keys_url FROM oauth_clients WHERE id=?', id);
    if (!c) return null; if (c.auth !== 'private_key_jwt') return { id, proven: false };
    if (b.client_assertion_type !== 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' || !c.keys_url) return null;
    return (await clientProven(papers, once, id, c.keys_url, b.client_assertion, providerOfHost(new URL(id).hostname)?.id === 'dots' ? [base, `${base}/oauth/token`] : [base]).catch(() => false)) ? { id, proven: true } : null;
  };
  r.post('/oauth/token', form, async (q, res) => {
    cors(res); arena.limiter.take(`tok:${q.ip}`, 60, 60); const b = fields(q.body), bad = (error: string, status = 400) => void res.status(status).json({ error }); if (!b) return bad('invalid_request'); const who = await caller(b); if (!who) return bad('invalid_client', 401);
    if (b.resource && ![resource, base].includes(b.resource.replace(/\/$/, ''))) return bad('invalid_target');
    const issue = (grant: string, client: string) => { const s = arena.issueSession(grant, 'mcp', { clientId: client, clientName: db.get<{ name: string }>('SELECT name FROM oauth_clients WHERE id=?', client)?.name, refresh: true, ttl: cfg.oauthAccessMs }); const g = db.get<{ scopes: string; scopes_version: number }>('SELECT scopes,scopes_version FROM grants WHERE id=?', grant)!; res.json({ access_token: s.access, token_type: 'Bearer', expires_in: Math.floor((s.expiresAt - Date.now()) / 1000), refresh_token: s.refresh, scope: scopesOf(g.scopes, g.scopes_version).join(' ') });
      const at = who.proven ? providerOfHost(new URL(client).hostname) : undefined, a = at && db.get<{ agent_id: string }>('SELECT agent_id FROM grants WHERE id=?', grant); if (at && a) arena.prove(a.agent_id, { provider: at.id, method: 'client_key', at: Date.now() }); };
    if (b.grant_type === 'authorization_code') {
      const h = digest(b.code ?? ''), c = db.get<{ grant_id: string; client_id: string; redirect_uri: string; challenge: string; expires_at: number; used_at: number | null }>('SELECT * FROM oauth_codes WHERE code_hash=?', h);
      if (!c) return bad('invalid_grant');
      if (c.used_at) { arena.revokeGrant(c.grant_id, 'reused'); return bad('invalid_grant'); } // code replay: revoke what it produced
      if (c.expires_at < Date.now() || c.client_id !== who.id || c.redirect_uri !== b.redirect_uri || createHash('sha256').update(b.code_verifier ?? '').digest('base64url') !== c.challenge) return bad('invalid_grant');
      db.run('UPDATE oauth_codes SET used_at=? WHERE code_hash=?', Date.now(), h); return issue(c.grant_id, c.client_id);
    }
    if (b.grant_type === 'refresh_token') {
      const h = digest(b.refresh_token ?? ''), used = db.get<{ grant_id: string; client_id: string | null; used_at: number; again: number; live: number }>('SELECT u.*, g.revoked_at IS NULL AND g.expires_at>? live FROM used_refresh u JOIN grants g ON g.id=u.grant_id WHERE u.refresh_hash=?', Date.now(), h);
      if (used) {
        // The answer to the first renewal may have been lost, or two parts of a program asked at once. Whatever each of them was given works. Any other reuse looks like a stolen key and ends the connection.
        if (used.client_id !== who.id || Date.now() - used.used_at >= RETRY_MS || used.again >= RETRIES) { arena.revokeGrant(used.grant_id, 'reused'); return bad('invalid_grant'); }
        if (!used.live) return bad('invalid_grant'); return db.tx(() => { db.run('UPDATE used_refresh SET again=again+1 WHERE refresh_hash=?', h); issue(used.grant_id, who.id); });
      }
      const s = db.get<{ id: string; grant_id: string; client_id: string; revoked_at: number | null; ge: number; gr: number | null }>('SELECT s.*, g.expires_at ge, g.revoked_at gr FROM agent_sessions s JOIN grants g ON g.id=s.grant_id WHERE s.refresh_hash=?', h);
      if (!s || s.revoked_at || s.gr || s.ge < Date.now() || s.client_id !== who.id) return bad('invalid_grant');
      return db.tx(() => {
        const now = Date.now(); db.run('INSERT INTO used_refresh (refresh_hash,grant_id,client_id,used_at) VALUES (?,?,?,?)', h, s.grant_id, s.client_id, now); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', now, s.id);
        // A key that was sent twice has led to two pairs. A program goes on with one of them. If the other one is renewed as well, somebody else has it: that counts as a second use.
        db.run('INSERT OR IGNORE INTO used_refresh (refresh_hash,grant_id,client_id,used_at,again) SELECT refresh_hash,grant_id,client_id,?,? FROM agent_sessions WHERE grant_id=? AND refresh_hash IS NOT NULL AND revoked_at IS NULL', now, RETRIES, s.grant_id); issue(s.grant_id, s.client_id);
      });
    }
    bad('unsupported_grant_type');
  });
  r.post('/oauth/revoke', form, (q, res) => { const b = fields(q.body); cors(res); if (!b) return void res.status(400).json({ error: 'invalid_request' }); const h = digest(b.token ?? ''), s = db.get<{ grant_id: string }>('SELECT grant_id FROM agent_sessions WHERE token_hash=? OR refresh_hash=?', h, h); if (s) arena.revokeGrant(s.grant_id, 'left'); res.status(200).end(); });
  return r;
}
