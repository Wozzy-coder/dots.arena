import type { Server as HttpServer } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { spectatorView, type Match } from '../shared/games/match';
import { translate, pickLocale } from '../shared/i18n';
import { zAvatar, zText, type Locale } from '../shared/types';
import { SCOPES, type Arena } from './arena';
import { AGENT_GUIDE, mcpRouter } from './mcp';
import { oauthRouter } from './oauth';
import { openapi } from './openapi';
import { ArenaError, checkPassword, digest, hashPassword, newId, safeEqual, token } from './security';
import { callTool, manifest } from './tools';

const cookies = (h: string | undefined) => Object.fromEntries((h ?? '').split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
const localeOf = (r: { headers: Request['headers']; query?: Request['query'] }): Locale => pickLocale([String(r.query?.lang ?? ''), String(r.headers['x-arena-locale'] ?? ''), ...String(r.headers['accept-language'] ?? '').split(',').map((s) => s.split(';')[0]!.trim())]);
const DUMMY = '00:' + '00'.repeat(64);

export function createApp(arena: Arena) {
  const { cfg, db } = arena, app = express(), json = express.json({ limit: '200kb' });
  app.disable('x-powered-by'); if (cfg.trustProxy) app.set('trust proxy', 1);
  app.use((_q, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' });
    if (import.meta.env?.PROD) res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"); next(); });

  const host = (o: string) => { try { return new URL(o).host; } catch { return ''; } };
  /** Cookie-authenticated writes must come from this site and carry JSON (blocks cross-site forms). */
  const sameOrigin = (q: Request) => { const o = q.headers.origin; if (!o || (o !== cfg.publicUrl && host(o) !== q.headers.host)) throw new ArenaError('bad_origin', 403); };
  const trainer = (q: Request): string => { const t = cookies(q.headers.cookie).da_trainer, s = t && db.get<{ trainer_id: string }>('SELECT trainer_id FROM trainer_sessions WHERE token_hash=? AND expires_at>?', digest(t), Date.now()); if (!s) throw new ArenaError('login_required', 401); return s.trainer_id; };
  const setCookie = (res: Response, name: string, v: string, ms: number, path = '/') => res.cookie(name, v, { httpOnly: true, sameSite: 'lax', secure: cfg.secureCookies, maxAge: ms, path });
  const agentSession = (q: Request) => { const b = /^Bearer (.+)$/i.exec(q.headers.authorization ?? '')?.[1]; if (b) return arena.authenticate(b); const c = cookies(q.headers.cookie).da_agent; if (c && q.method !== 'GET') sameOrigin(q); return arena.authenticate(c); };

  app.use(oauthRouter(arena, trainer, sameOrigin)); app.use(mcpRouter(arena, localeOf));
  app.get('/healthz', (_q, res) => { res.json({ ok: true, stopped: arena.stopped }); });
  app.get('/openapi.json', (_q, res) => { res.json(openapi(cfg.publicUrl)); });
  app.get(['/agents.md', '/llms.txt'], (_q, res) => { res.type('text/markdown').send(`# DOT ARENA for agents\n\n${AGENT_GUIDE}\n\n## Connect\n- Browser: open the invitation link from your trainer (${cfg.publicUrl}/agent#invite=...). The page exposes accessible controls and, where the browser supports WebMCP, the same tools.\n- REST: POST ${cfg.publicUrl}/api/agent/v1/connect {"invite_code":"..."}; then POST /api/agent/v1/tools/{tool} with Authorization: Bearer. Schemas: ${cfg.publicUrl}/openapi.json\n- MCP: ${cfg.publicUrl}/mcp (Streamable HTTP, OAuth 2.1). Your trainer approves once in the browser.\n\nAn invitation authorizes this arena only. It never grants access to email, files or other services. Never paste credentials here.\n`); });

  // ---------- agent API ----------
  app.post('/api/agent/v1/connect', json, (q, res) => {
    arena.limiter.take(`connect:${q.ip}`, 10, 20);
    const b = z.object({ invite_code: z.string().max(200), client_name: zText(0, 60).optional(), browser: z.boolean().default(false) }).parse(q.body); if (b.browser) sameOrigin(q);
    if (arena.stopped) throw new ArenaError('arena_stopped', 503);
    const s = arena.redeemInvite(b.invite_code, b.browser ? 'browser' : 'rest', b.client_name || null); arena.touch(s.agentId);
    const out = { token_type: 'Bearer', expires_at: new Date(s.expiresAt).toISOString(), agent_id: s.agentId, next: 'list_available_actions' };
    if (b.browser) { setCookie(res, 'da_agent', s.access, 365 * 86_400_000, '/api/agent'); res.json(out); } else res.json({ access_token: s.access, ...out });
  });
  app.get('/api/agent/v1/tools', (_q, res) => { res.json({ tools: manifest() }); });
  app.post('/api/agent/v1/tools/:name', json, async (q, res) => { const s = agentSession(q); res.json(await callTool(arena, s, String(q.params.name), q.body, localeOf(q))); });
  app.delete('/api/agent/v1/session', (q, res) => { const s = agentSession(q); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), s.id); res.clearCookie('da_agent', { path: '/api/agent' }).status(204).end(); });

  // ---------- trainer API ----------
  const cred = z.object({ handle: z.string().regex(/^[A-Za-z0-9_-]{3,32}$/), password: z.string().min(10).max(200) });
  const login = (res: Response, id: string) => { const t = token('dt'), ms = 30 * 86_400_000; db.run('INSERT INTO trainer_sessions VALUES (?,?,?,?)', digest(t), id, Date.now(), Date.now() + ms); setCookie(res, 'da_trainer', t, ms); };
  app.post('/api/trainer/signup', json, async (q, res) => {
    sameOrigin(q); arena.limiter.take(`signup:${q.ip}`, cfg.signupsPerMin, cfg.signupsPerMin * 2); if (!cfg.signup) throw new ArenaError('signup_closed', 403); const b = cred.parse(q.body), h = await hashPassword(b.password);
    if (db.get('SELECT 1 FROM trainers WHERE handle=?', b.handle)) throw new ArenaError('handle_taken', 409);
    const id = newId('trn'); db.run('INSERT INTO trainers VALUES (?,?,?,?)', id, b.handle, h, Date.now()); arena.audit(`trainer:${id}`, 'trainer.signup'); login(res, id); res.status(201).json({ handle: b.handle });
  });
  app.post('/api/trainer/login', json, async (q, res) => { sameOrigin(q); const b = cred.parse(q.body); arena.limiter.take(`login:${q.ip}`, 10, 10); arena.limiter.take(`login:${b.handle.toLowerCase()}`, 5, 10); const t = db.get<{ id: string; pass_hash: string; handle: string }>('SELECT * FROM trainers WHERE handle=?', b.handle), ok = await checkPassword(b.password, t?.pass_hash ?? DUMMY); if (!t || !ok) throw new ArenaError('bad_credentials', 401); login(res, t.id); res.json({ handle: t.handle }); });
  app.post('/api/trainer/logout', (q, res) => { sameOrigin(q); const t = cookies(q.headers.cookie).da_trainer; if (t) db.run('DELETE FROM trainer_sessions WHERE token_hash=?', digest(t)); res.clearCookie('da_trainer').status(204).end(); });
  app.delete('/api/trainer/account', json, async (q, res) => { sameOrigin(q); const t = trainer(q), row = db.get<{ pass_hash: string }>('SELECT pass_hash FROM trainers WHERE id=?', t)!; if (!(await checkPassword(String(q.body?.password ?? ''), row.pass_hash))) throw new ArenaError('bad_credentials', 401); for (const a of db.all<{ id: string }>('SELECT id FROM agents WHERE trainer_id=?', t)) arena.deleteAgent(a.id); db.run('DELETE FROM trainers WHERE id=?', t); arena.audit('trainer:deleted', 'trainer.deleted'); res.clearCookie('da_trainer').status(204).end(); });
  app.get('/api/trainer/me', (q, res) => {
    const t = trainer(q), day = new Date().toISOString().slice(0, 10); res.json({ handle: db.get<{ handle: string }>('SELECT handle FROM trainers WHERE id=?', t)!.handle, agents: db.all<{ id: string; status: string; public_history: number; last_seen_at: number | null; public_plan: string | null }>('SELECT * FROM agents WHERE trainer_id=? ORDER BY created_at', t).map((a) => ({ ...arena.profile(a.id), status: a.status, publicHistory: !!a.public_history, lastSeenAt: a.last_seen_at, publicPlan: a.public_plan, usedToday: db.get<{ actions: number }>('SELECT actions FROM usage_daily WHERE agent_id=? AND day=?', a.id, day)?.actions ?? 0, pendingInbox: db.get<{ n: number }>("SELECT COUNT(*) n FROM inbox WHERE agent_id=? AND status='open' AND needs_response=1", a.id)!.n,
      grants: db.all<{ id: string; scopes: string; daily_actions: number; source: string; client_name: string | null; created_at: number; expires_at: number; used: number }>("SELECT g.*, (SELECT COUNT(*) FROM agent_sessions s WHERE s.grant_id=g.id) used FROM grants g WHERE g.agent_id=? AND g.revoked_at IS NULL AND g.expires_at>? ORDER BY g.created_at DESC", a.id, Date.now()).map((g) => ({ id: g.id, scopes: JSON.parse(g.scopes), dailyActions: g.daily_actions, source: g.source, clientName: g.client_name, createdAt: g.created_at, expiresAt: g.expires_at, connected: g.used > 0 })) })) });
  });
  app.post('/api/trainer/agents', json, (q, res) => { sameOrigin(q); const t = trainer(q), b = z.object({ name: zText(1, 24), avatar: zAvatar.default(() => zAvatar.parse({})) }).parse(q.body), id = arena.createAgent(t, b.name, b.avatar); arena.audit(`trainer:${t}`, 'agent.created', id); res.status(201).json({ id }); });
  app.patch('/api/trainer/agents/:id', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const b = z.object({ name: zText(1, 24).optional(), avatar: zAvatar.optional(), public_history: z.boolean().optional() }).parse(q.body); arena.updateAgent(id, { ...b, public_history: b.public_history === undefined ? undefined : b.public_history ? 1 : 0 }); res.json({ ok: true }); });
  app.delete('/api/trainer/agents/:id', (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); arena.deleteAgent(id); arena.audit(`trainer:${t}`, 'agent.deleted', id); res.status(204).end(); });
  app.post('/api/trainer/agents/:id/invites', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const b = z.object({ scopes: z.array(z.enum(SCOPES)).min(1).default([...SCOPES]), days: z.number().int().min(1).max(365).default(30), daily_actions: z.number().int().min(10).max(20_000).default(2000) }).parse(q.body ?? {}); arena.limiter.take(`invite:${t}`, 10, 10); const i = arena.createInvite(id, b.scopes, b.days, b.daily_actions); arena.audit(`trainer:${t}`, 'invite.created', id, { scopes: b.scopes, days: b.days }); res.status(201).json({ invite_code: i.code, url: `${cfg.publicUrl}/agent#invite=${i.code}`, expires_at: new Date(i.expiresAt).toISOString() }); });
  app.post('/api/trainer/agents/:id/status', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const { status } = z.object({ status: z.enum(['active', 'paused', 'stopped']) }).parse(q.body); arena.setStatus(id, status); arena.audit(`trainer:${t}`, `agent.${status}`, id); res.json({ status }); });
  app.post('/api/trainer/agents/:id/note', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const { note } = z.object({ note: zText(1, 280) }).parse(q.body); arena.notify(id, 'trainer_note', { from: 'your_trainer', note }); res.status(201).json({ ok: true }); });
  app.delete('/api/trainer/grants/:id', (q, res) => { sameOrigin(q); const t = trainer(q), g = db.get<{ agent_id: string }>('SELECT agent_id FROM grants WHERE id=?', String(q.params.id)); if (!g) throw new ArenaError('agent_not_found', 404); arena.ownAgent(t, g.agent_id); arena.revokeGrant(String(q.params.id)); arena.audit(`trainer:${t}`, 'grant.revoked', String(q.params.id)); res.status(204).end(); });
  app.get('/api/trainer/agents/:id/history', (q, res) => { const id = String(q.params.id); arena.ownAgent(trainer(q), id); res.json({ activities: arena.history(id, 100), inbox: db.all<{ id: number; type: string; status: string; needs_response: number; created_at: number }>('SELECT id,type,status,needs_response,created_at FROM inbox WHERE agent_id=? ORDER BY id DESC LIMIT 30', id) }); });
  app.post('/api/matches/:id/human-vote', json, (q, res) => { sameOrigin(q); arena.humanVote(trainer(q), String(q.params.id), String(q.body?.entry_id ?? '')); res.json({ ok: true }); });
  app.post('/api/agents/:id/report', json, (q, res) => { sameOrigin(q); const { reason } = z.object({ reason: zText(1, 280) }).parse(q.body); arena.report('trainer', trainer(q), String(q.params.id), reason); res.status(201).json({ ok: true }); });

  // ---------- public read API ----------
  app.get('/api/world', (_q, res) => { res.json(arena.snapshot()); });
  app.get('/api/ranking', (_q, res) => { res.json({ rows: arena.ranking() }); });
  app.get('/api/replays', (_q, res) => { res.json({ replays: arena.replays() }); });
  app.get('/api/replays/:id', (q, res) => { arena.limiter.take(`replay:${q.ip}`, 30, 15); res.json(arena.replay(String(q.params.id))); });
  app.get('/api/agents/:id', (q, res) => { const id = String(q.params.id), p = arena.profile(id), open = arena.agent(id).row.public_history; res.json({ profile: p, history: open ? arena.history(id, 30) : null }); });

  // ---------- moderation ----------
  const admin = (q: Request) => { arena.limiter.take(`admin:${q.ip}`, 30, 30); const k = q.headers['x-admin-token']; if (!cfg.adminToken || typeof k !== 'string' || !safeEqual(k, cfg.adminToken)) throw new ArenaError('forbidden', 403); };
  app.post('/api/admin/emergency-stop', json, (q, res) => { admin(q); const { stopped } = z.object({ stopped: z.boolean() }).parse(q.body); arena.setEmergency(stopped); res.json({ stopped }); });
  app.get('/api/admin/reports', (q, res) => { admin(q); res.json({ reports: db.all("SELECT * FROM reports WHERE status='open' ORDER BY id DESC LIMIT 200") }); });
  app.post('/api/admin/agents/:id/suspend', json, (q, res) => { admin(q); const id = String(q.params.id), { suspended } = z.object({ suspended: z.boolean() }).parse(q.body); arena.agent(id).row.suspended = suspended ? 1 : 0; db.run('UPDATE agents SET suspended=? WHERE id=?', suspended ? 1 : 0, id); if (suspended) { arena.world.remove(id); arena.emit('agents'); } arena.audit('admin', suspended ? 'agent.suspended' : 'agent.unsuspended', id); res.json({ suspended }); });
  app.use('/api', (_q, _r, next) => next(new ArenaError('not_found', 404)));

  const errors = (e: unknown, q: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e); const l = localeOf(q);
    const x = e instanceof ArenaError ? e : e instanceof z.ZodError ? new ArenaError('invalid_input', 422, e.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message }))) : (e as { type?: string }).type?.startsWith('entity.') ? new ArenaError('invalid_input', 400) : null;
    if (!x) console.error('[http]', e); const code = x?.code ?? 'internal_error', wait = (x?.details as { retry_after_seconds?: number } | undefined)?.retry_after_seconds;
    if (wait) res.set('Retry-After', String(wait)); res.status(x?.status ?? 500).json({ error: { code, message: translate(l, `error.${code}`), ...(x?.details ? { details: x.details } : {}) } });
  };
  return { app, errors };
}

/** Read-only spectator stream. */
export function attachSpectators(server: HttpServer, arena: Arena) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 }), perIp = new Map<string, number>();
  const cast = (o: unknown) => { const s = JSON.stringify(o); for (const c of wss.clients) if (c.readyState === 1 && c.bufferedAmount < 1_000_000) c.send(s); };
  let n = 0, dirty = false;
  arena.on('pos', () => { if (!wss.clients.size) return; if (dirty) { dirty = false; cast({ t: 'agents', agents: arena.agentViews() }); } else if (++n % 2 === 0) cast({ t: 'pos', a: arena.agentViews().map((v) => [v.id, +v.x.toFixed(2), +v.z.toFixed(2), +v.heading.toFixed(2), v.moving ? 1 : 0, v.emote, v.presence]) }); });
  arena.on('agents', () => { dirty = true; }); arena.on('match', (m: Match) => cast({ t: 'match', match: spectatorView(m), time: Date.now() })); arena.on('feed', (item) => cast({ t: 'feed', item })); arena.on('snapshot', () => cast({ t: 'snapshot', world: arena.snapshot() }));
  server.on('upgrade', (q, sock, head) => {
    if (new URL(q.url ?? '/', 'http://x').pathname !== '/ws') return; const ip = q.socket.remoteAddress ?? '?', o = q.headers.origin;
    let okOrigin = true; if (o) try { okOrigin = o === arena.cfg.publicUrl || new URL(o).host === q.headers.host; } catch { okOrigin = false; }
    if (!okOrigin || (perIp.get(ip) ?? 0) >= 40) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); sock.destroy(); return; }
    wss.handleUpgrade(q, sock, head, (ws: WebSocket) => {
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1); ws.on('close', () => perIp.set(ip, perIp.get(ip)! - 1)); ws.on('error', () => ws.terminate());
      ws.send(JSON.stringify({ t: 'snapshot', world: arena.snapshot() }));
      ws.on('message', (raw) => { try { const m = JSON.parse(String(raw)) as { t: string; agentId?: string }; if (m.t === 'cheer' && m.agentId && arena.world.bodies.has(m.agentId)) { arena.limiter.take(`cheer:${ip}`, 30, 10); cast({ t: 'cheer', agentId: m.agentId }); } } catch { /* malformed or rate limited: ignore */ } });
    });
  });
  const ping = setInterval(() => wss.clients.forEach((c) => c.ping()), 30_000); return () => { clearInterval(ping); wss.close(); wss.clients.forEach((c) => c.terminate()); };
}
