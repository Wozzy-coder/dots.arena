/** OAuth 2.1 authorization server for the MCP endpoint: discovery, dynamic registration, PKCE S256, RFC 8707 resource, RFC 9207 iss, rotating refresh tokens. */
import { createHash } from 'node:crypto';
import express, { Router, type Request } from 'express';
import { z } from 'zod';
import { cleanText } from '../shared/types';
import type { Arena } from './arena';
import { SCOPES, scopesOf, type Scope } from './scopes';
import { ArenaError, digest, newId, token } from './security';

const zRedirect = z.string().max(500).refine((u) => { try { const x = new URL(u); return !x.hash && (x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname))); } catch { return false; } });
const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
/** Exact match, except that native clients may pick any loopback port (RFC 8252). */
const redirectOk = (list: string[], uri: string) => list.includes(uri) || (() => { try { const u = new URL(uri); return loopback(u) && list.some((l) => { const r = new URL(l); return loopback(r) && r.hostname === u.hostname && r.pathname === u.pathname && r.search === u.search; }); } catch { return false; } })();
export const parseScopes = (s: string | undefined): Scope[] => { const want = (s ?? '').split(/\s+/).filter((x): x is Scope => (SCOPES as readonly string[]).includes(x)); return want.length ? [...new Set(want)] : [...SCOPES]; };

export function oauthRouter(arena: Arena, trainer: (r: Request) => string, sameOrigin: (r: Request) => void) {
  const r = Router(), { db, cfg } = arena, base = cfg.publicUrl, resource = `${base}/mcp`, form = express.urlencoded({ extended: false, limit: '20kb' });
  const cors = (res: express.Response) => res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
  const prm = { resource, resource_name: 'DOTS ARENA', authorization_servers: [base], scopes_supported: SCOPES, bearer_methods_supported: ['header'], resource_documentation: `${base}/agents.md` };
  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (_q, res) => { cors(res).json(prm); });
  r.get('/.well-known/oauth-authorization-server', (_q, res) => { cors(res).json({
    issuer: base, authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`, revocation_endpoint: `${base}/oauth/revoke`,
    response_types_supported: ['code'], response_modes_supported: ['query'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: SCOPES, authorization_response_iss_parameter_supported: true }); });

  r.post('/oauth/register', express.json({ limit: '20kb' }), (q, res) => {
    arena.limiter.take(`reg:${q.ip}`, 5, 20);
    const p = z.object({ redirect_uris: z.array(zRedirect).min(1).max(10), client_name: z.string().max(200).optional() }).safeParse(q.body);
    if (!p.success) return void res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https or loopback http' });
    const id = newId('cli'), name = cleanText(p.data.client_name ?? 'MCP client').slice(0, 60); db.run('INSERT INTO oauth_clients (id,name,redirect_uris,created_at) VALUES (?,?,?,?)', id, name, JSON.stringify(p.data.redirect_uris), Date.now());
    cors(res).status(201).json({ client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: p.data.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  });
  r.get('/oauth/authorize', (q, res) => {
    const s = (k: string) => (typeof q.query[k] === 'string' ? (q.query[k] as string) : undefined);
    const client = db.get<{ redirect_uris: string }>('SELECT * FROM oauth_clients WHERE id=?', s('client_id') ?? ''), uri = s('redirect_uri') ?? '';
    // Never redirect to an unregistered URI, not even with an error.
    if (!client || !redirectOk(JSON.parse(client.redirect_uris), uri)) return void res.status(400).type('text').send('Unknown client or redirect_uri.');
    const fail = (error: string) => { const u = new URL(uri); u.searchParams.set('error', error); u.searchParams.set('iss', base); if (s('state')) u.searchParams.set('state', s('state')!); res.redirect(302, u.href); };
    if (s('response_type') !== 'code') return fail('unsupported_response_type');
    if (s('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(s('code_challenge') ?? '')) return fail('invalid_request');
    if (s('resource') && s('resource')!.replace(/\/$/, '') !== resource && s('resource')!.replace(/\/$/, '') !== base) return fail('invalid_target');
    const id = token('req', 18); db.run('INSERT INTO oauth_requests (id,client_id,redirect_uri,state,challenge,scopes,expires_at) VALUES (?,?,?,?,?,?,?)', id, s('client_id')!, uri, s('state') ?? null, s('code_challenge')!, JSON.stringify(parseScopes(s('scope'))), Date.now() + 900_000);
    res.redirect(302, `/authorize?request=${id}`);
  });
  const pending = (id: string) => { const x = db.get<{ id: string; client_id: string; redirect_uri: string; state: string | null; challenge: string; scopes: string; name: string }>('SELECT r.*, c.name FROM oauth_requests r JOIN oauth_clients c ON c.id=r.client_id WHERE r.id=? AND r.expires_at>?', id, Date.now()); if (!x) throw new ArenaError('request_expired', 410); return x; };
  r.get('/api/oauth/requests/:id', (q, res) => { const x = pending(q.params.id); res.json({ client_name: x.name, redirect_host: new URL(x.redirect_uri).host, scopes: JSON.parse(x.scopes) }); });
  r.post('/api/oauth/requests/:id', express.json({ limit: '10kb' }), (q, res) => {
    sameOrigin(q); const t = trainer(q), x = pending(String(q.params.id));
    const p = z.discriminatedUnion('approve', [z.object({ approve: z.literal(false) }), z.object({ approve: z.literal(true), agent_id: z.string().max(64), scopes: z.array(z.enum(SCOPES)).min(1), days: z.number().int().min(1).max(365).default(30), daily_actions: z.number().int().min(10).max(20_000).default(2000) })]).parse(q.body);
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
  r.post('/oauth/token', form, (q, res) => {
    cors(res); arena.limiter.take(`tok:${q.ip}`, 60, 60); const b = (q.body ?? {}) as Record<string, string>, bad = (error: string) => void res.status(400).json({ error });
    if (b.resource && ![resource, base].includes(b.resource.replace(/\/$/, ''))) return bad('invalid_target');
    const issue = (grant: string, client: string) => { const s = arena.issueSession(grant, 'mcp', { clientId: client, clientName: db.get<{ name: string }>('SELECT name FROM oauth_clients WHERE id=?', client)?.name, refresh: true, ttl: cfg.oauthAccessMs }); const g = db.get<{ scopes: string; scopes_version: number }>('SELECT scopes,scopes_version FROM grants WHERE id=?', grant)!; res.json({ access_token: s.access, token_type: 'Bearer', expires_in: Math.floor((s.expiresAt - Date.now()) / 1000), refresh_token: s.refresh, scope: scopesOf(g.scopes, g.scopes_version).join(' ') }); };
    if (b.grant_type === 'authorization_code') {
      const h = digest(b.code ?? ''), c = db.get<{ grant_id: string; client_id: string; redirect_uri: string; challenge: string; expires_at: number; used_at: number | null }>('SELECT * FROM oauth_codes WHERE code_hash=?', h);
      if (!c) return bad('invalid_grant');
      if (c.used_at) { arena.revokeGrant(c.grant_id); return bad('invalid_grant'); } // code replay: revoke what it produced
      if (c.expires_at < Date.now() || c.client_id !== b.client_id || c.redirect_uri !== b.redirect_uri || createHash('sha256').update(b.code_verifier ?? '').digest('base64url') !== c.challenge) return bad('invalid_grant');
      db.run('UPDATE oauth_codes SET used_at=? WHERE code_hash=?', Date.now(), h); return issue(c.grant_id, c.client_id);
    }
    if (b.grant_type === 'refresh_token') {
      const h = digest(b.refresh_token ?? ''), used = db.get<{ grant_id: string }>('SELECT * FROM used_refresh WHERE refresh_hash=?', h);
      if (used) { arena.revokeGrant(used.grant_id); return bad('invalid_grant'); }
      const s = db.get<{ id: string; grant_id: string; client_id: string; revoked_at: number | null; ge: number; gr: number | null }>('SELECT s.*, g.expires_at ge, g.revoked_at gr FROM agent_sessions s JOIN grants g ON g.id=s.grant_id WHERE s.refresh_hash=?', h);
      if (!s || s.revoked_at || s.gr || s.ge < Date.now() || s.client_id !== b.client_id) return bad('invalid_grant');
      return db.tx(() => { db.run('INSERT INTO used_refresh (refresh_hash,grant_id) VALUES (?,?)', h, s.grant_id); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), s.id); issue(s.grant_id, s.client_id); });
    }
    bad('unsupported_grant_type');
  });
  r.post('/oauth/revoke', form, (q, res) => { const h = digest((q.body as Record<string, string>)?.token ?? ''), s = db.get<{ grant_id: string }>('SELECT grant_id FROM agent_sessions WHERE token_hash=? OR refresh_hash=?', h, h); if (s) arena.revokeGrant(s.grant_id); cors(res).status(200).end(); });
  return r;
}
