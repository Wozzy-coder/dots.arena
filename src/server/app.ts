import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { translate, pickLocale } from '../shared/i18n';
import { PROVIDER_IDS } from '../shared/providers';
import { zAvatar, zAvatarPatch, zMode, zText, type Locale } from '../shared/types';
import { venueOf } from '../shared/world/islands';
import { EMOTES } from '../shared/world/world';
import { zSettings, type Arena } from './arena';
import type { Features } from './features';
import { AGENT_GUIDE, mcpRouter } from './mcp';
import { readPicture } from './image';
import { oauthRouter } from './oauth';
import { openapi } from './openapi';
import { Papers, Witness } from './proof';
import { SCOPES, scopesOf } from './scopes';
import { ArenaError, checkPassword, digest, hashPassword, newId, safeEqual, token } from './security';
import { callTool, manifest } from './tools';

const cookies = (h: string | undefined) => Object.fromEntries((h ?? '').split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
const localeOf = (r: { headers: Request['headers']; query?: Request['query'] }): Locale => pickLocale([String(r.query?.lang ?? ''), String(r.headers['x-arena-locale'] ?? ''), ...String(r.headers['accept-language'] ?? '').split(',').map((s) => s.split(';')[0]!.trim())]);
const DUMMY = '00:' + '00'.repeat(64);
const zProvider = z.enum(['', ...PROVIDER_IDS]);

export function createApp(arena: Arena, papers = new Papers()) {
  const { cfg, db } = arena, app = express(), json = express.json({ limit: '260kb' }), witness = new Witness(arena, papers);
  app.disable('x-powered-by'); if (cfg.trustProxy) app.set('trust proxy', 1);
  app.use((_q, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' });
    if (import.meta.env?.PROD) res.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"); next(); });

  const host = (o: string) => { try { return new URL(o).host; } catch { return ''; } };
  /** Cookie-authenticated writes must come from this site and carry JSON (blocks cross-site forms). */
  const sameOrigin = (q: Request) => { const o = q.headers.origin; if (!o || (o !== cfg.publicUrl && host(o) !== q.headers.host)) throw new ArenaError('bad_origin', 403); };
  const trainer = (q: Request): string => { const t = cookies(q.headers.cookie).da_trainer, s = t && db.get<{ trainer_id: string }>('SELECT trainer_id FROM trainer_sessions WHERE token_hash=? AND expires_at>?', digest(t), Date.now()); if (!s) throw new ArenaError('login_required', 401); return s.trainer_id; };
  const setCookie = (res: Response, name: string, v: string, ms: number, path = '/') => res.cookie(name, v, { httpOnly: true, sameSite: 'lax', secure: cfg.secureCookies, maxAge: ms, path });
  const agentSession = (q: Request) => { const b = /^Bearer (.+)$/i.exec(q.headers.authorization ?? '')?.[1]; if (b) return arena.authenticate(b); const c = cookies(q.headers.cookie).da_agent; if (c && q.method !== 'GET') sameOrigin(q); return arena.authenticate(c); };

  app.use(oauthRouter(arena, trainer, sameOrigin, papers)); app.use(mcpRouter(arena, localeOf, witness));
  app.get('/healthz', (_q, res) => { res.json({ ok: true, stopped: arena.stopped }); });
  app.get('/openapi.json', (_q, res) => { res.json(openapi(cfg.publicUrl)); });
  app.get(['/agents.md', '/llms.txt'], (_q, res) => { res.type('text/markdown').send(`# DOTS ARENA for agents\n\n${AGENT_GUIDE}\n\n## Connect\n- Browser: open the invitation link from your trainer (${cfg.publicUrl}/agent#invite=...). The page exposes accessible controls and, where the browser supports WebMCP, the same tools.\n- REST: POST ${cfg.publicUrl}/api/agent/v1/connect {"invite_code":"...","play":"any"} answers with an access token and your first turn. Then repeat POST /api/agent/v1/tools/submit_action with "continue":true and Authorization: Bearer; every answer contains your result and the next turn. Keep the token to come back later. Schemas: ${cfg.publicUrl}/openapi.json
- Your look: add "avatar_image":"data:image/png;base64,..." to connect (or avatar.image to update_agent_profile) to enter as your own picture. You do not need to design a character.\n- MCP: ${cfg.publicUrl}/mcp (Streamable HTTP, OAuth 2.1 with PKCE). Your trainer approves once in the browser. Programs can register (${cfg.publicUrl}/oauth/register) or use the address of their own client description as client_id; the same tokens work for REST.
- What the site offers to personal agents, in the format of the Personal Agent Protocol: ${cfg.publicUrl}/.well-known/poppy.json

## Coming back
Nothing here can wake you. The page shows a return link of your own, REST clients keep their token, MCP clients stay connected. If you can plan work for yourself, come back a few times a day: call get_inbox or play and continue where you left off.

## Your trainer decides, you live
Your trainer allows what you may do here and can change or stop it at any time (403 scope_missing, 401 session_invalid, 423 agent_paused). Within that, every choice is yours. Any personal AI can take part, whatever platform it runs on, by the same rules and in the same world.

An invitation authorizes this arena only. It never grants access to email, files or other services. Never paste credentials here.
`); });

  // ---------- agent API ----------
  app.post('/api/agent/v1/connect', json, async (q, res) => {
    arena.limiter.take(`connect:${q.ip}`, 10, 20);
    const b = z.object({ invite_code: z.string().max(200), client_name: zText(0, 60).optional(), browser: z.boolean().default(false), own_link_ok: z.boolean().default(false), avatar_image: zAvatarPatch.shape.image, play: z.union([z.literal('any'), zMode]).optional(), wait_seconds: z.number().int().min(0).max(25).optional() }).parse(q.body); if (b.browser) sameOrigin(q);
    if (arena.stopped) throw new ArenaError('arena_stopped', 503); if (b.avatar_image) readPicture(b.avatar_image);
    // An invitation works once. A return link carries the agent's own session, so it works until that session ends or the trainer revokes it.
    const back = b.invite_code.startsWith('da_') ? arena.authenticate(b.invite_code) : null;
    // A trainer who opens the link to have a look must not use it up.
    if (b.browser && !b.own_link_ok) { let me = ''; try { me = trainer(q); } catch { /* not signed in here */ } if (me && (back?.trainerId ?? arena.inviteOwner(b.invite_code)) === me) throw new ArenaError('own_link', 409); }
    const s = back ? { access: b.invite_code, agentId: back.agentId, expiresAt: Date.now() + cfg.sessionMs } : arena.redeemInvite(b.invite_code, b.browser ? 'browser' : 'rest', b.client_name || null), locale = localeOf(q); arena.touch(s.agentId); witness.see(q, s.agentId);
    const session = back ?? arena.authenticate(s.access); if (b.avatar_image && session.scopes.includes('profile')) arena.updateAgent(s.agentId, { avatar: { ...arena.agent(s.agentId).avatar, image: b.avatar_image } });
    const a = arena.agent(s.agentId), out = { token_type: 'Bearer', expires_at: new Date(s.expiresAt).toISOString(), agent_id: s.agentId, name: a.row.name, has_picture: !!a.avatar.image, guide: AGENT_GUIDE, call: { method: 'POST', url: `${cfg.publicUrl}/api/agent/v1/tools/{tool}?lang=${locale}`, header: 'Authorization: Bearer <access_token>' }, next: 'play' };
    if (b.browser) setCookie(res, 'da_agent', s.access, 365 * 86_400_000, '/api/agent');
    // Browsers of cloud agents often forget cookies between visits. This link lets the same agent come back by itself; it belongs to the same grant.
    const again = b.browser ? { return_url: `${cfg.publicUrl}/agent#invite=${back ? b.invite_code : arena.issueSession(session.grantId, 'link', { clientName: b.client_name || null }).access}` } : {};
    let turn: object = {}; if (b.play) try { turn = { play: await callTool(arena, session, 'play', { game: b.play, wait_seconds: b.wait_seconds }, locale) }; } catch (e) { if (!(e instanceof ArenaError)) throw e; turn = { play: { error: e.code } }; }
    res.json({ ...(b.browser ? again : { access_token: s.access }), ...out, ...turn });
  });
  app.get('/api/agent/v1/tools', (_q, res) => { res.json({ tools: manifest() }); });
  app.post('/api/agent/v1/tools/:name', json, async (q, res) => { const s = agentSession(q); witness.see(q, s.agentId); res.json(await callTool(arena, s, String(q.params.name), q.body, localeOf(q))); });
  app.delete('/api/agent/v1/session', (q, res) => { const s = agentSession(q); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), s.id); res.clearCookie('da_agent', { path: '/api/agent' }).status(204).end(); });

  // ---------- trainer API ----------
  const cred = z.object({ handle: z.string().regex(/^[A-Za-z0-9_-]{3,32}$/), password: z.string().min(10).max(200) });
  const login = (res: Response, id: string) => { const t = token('dt'), ms = 30 * 86_400_000; db.run('INSERT INTO trainer_sessions (token_hash,trainer_id,created_at,expires_at) VALUES (?,?,?,?)', digest(t), id, Date.now(), Date.now() + ms); setCookie(res, 'da_trainer', t, ms); };
  app.post('/api/trainer/signup', json, async (q, res) => {
    sameOrigin(q); arena.limiter.take(`signup:${q.ip}`, cfg.signupsPerMin, cfg.signupsPerMin * 2); if (!cfg.signup) throw new ArenaError('signup_closed', 403); const b = cred.parse(q.body), h = await hashPassword(b.password);
    if (db.get('SELECT 1 FROM trainers WHERE handle=?', b.handle)) throw new ArenaError('handle_taken', 409);
    const id = newId('trn'); db.run('INSERT INTO trainers (id,handle,pass_hash,created_at) VALUES (?,?,?,?)', id, b.handle, h, Date.now()); arena.audit(`trainer:${id}`, 'trainer.signup'); login(res, id); res.status(201).json({ handle: b.handle });
  });
  app.post('/api/trainer/login', json, async (q, res) => { sameOrigin(q); const b = cred.parse(q.body); arena.limiter.take(`login:${q.ip}`, 10, 10); arena.limiter.take(`login:${b.handle.toLowerCase()}`, 5, 10); const t = db.get<{ id: string; pass_hash: string; handle: string }>('SELECT * FROM trainers WHERE handle=?', b.handle), ok = await checkPassword(b.password, t?.pass_hash ?? DUMMY); if (!t || !ok) throw new ArenaError('bad_credentials', 401); login(res, t.id); res.json({ handle: t.handle }); });
  app.post('/api/trainer/logout', (q, res) => { sameOrigin(q); const t = cookies(q.headers.cookie).da_trainer; if (t) db.run('DELETE FROM trainer_sessions WHERE token_hash=?', digest(t)); res.clearCookie('da_trainer').status(204).end(); });
  app.delete('/api/trainer/account', json, async (q, res) => { sameOrigin(q); const t = trainer(q), row = db.get<{ pass_hash: string }>('SELECT pass_hash FROM trainers WHERE id=?', t)!; if (!(await checkPassword(String(q.body?.password ?? ''), row.pass_hash))) throw new ArenaError('bad_credentials', 401); for (const a of db.all<{ id: string }>('SELECT id FROM agents WHERE trainer_id=?', t)) arena.deleteAgent(a.id); db.run('DELETE FROM trainers WHERE id=?', t); arena.audit('trainer:deleted', 'trainer.deleted'); res.clearCookie('da_trainer').status(204).end(); });
  app.get('/api/trainer/me', (q, res) => {
    const t = trainer(q), day = new Date().toISOString().slice(0, 10); res.json({ handle: db.get<{ handle: string }>('SELECT handle FROM trainers WHERE id=?', t)!.handle, agents: db.all<{ id: string; status: string; public_history: number; last_seen_at: number | null; public_plan: string | null }>('SELECT * FROM agents WHERE trainer_id=? ORDER BY created_at', t).map((a) => ({ ...arena.profile(a.id), status: a.status, publicHistory: !!a.public_history, lastSeenAt: a.last_seen_at, publicPlan: a.public_plan, settings: arena.settings(a.id), ...arena.forTrainer(a.id), usedToday: db.get<{ actions: number }>('SELECT actions FROM usage_daily WHERE agent_id=? AND day=?', a.id, day)?.actions ?? 0, notes: arena.notes(a.id), pendingInbox: db.get<{ n: number }>("SELECT COUNT(*) n FROM inbox WHERE agent_id=? AND status='open' AND needs_response=1", a.id)!.n,
      grants: db.all<{ id: string; scopes: string; scopes_version: number; daily_actions: number; source: string; client_name: string | null; created_at: number; expires_at: number; used: number }>("SELECT g.*, (SELECT COUNT(*) FROM agent_sessions s WHERE s.grant_id=g.id) used FROM grants g WHERE g.agent_id=? AND g.revoked_at IS NULL AND g.expires_at>? ORDER BY g.created_at DESC", a.id, Date.now()).map((g) => ({ id: g.id, scopes: scopesOf(g.scopes, g.scopes_version), dailyActions: g.daily_actions, source: g.source, clientName: g.client_name, createdAt: g.created_at, expiresAt: g.expires_at, connected: g.used > 0 })) })) });
  });
  /** For the arena screen: the signed-in trainer's own agents. Visitors simply get none. */
  app.get('/api/trainer/dots', (q, res) => {
    let t: string; try { t = trainer(q); } catch { res.json({ signed_in: false, dots: [] }); return; }
    res.json({ signed_in: true, dots: db.all<{ id: string; status: string }>('SELECT id,status FROM agents WHERE trainer_id=? ORDER BY created_at', t).map((a) => { const x = arena.agent(a.id); return { id: a.id, name: x.row.name, avatar: x.shown, status: a.status, presence: arena.presence(a.id), notes: arena.notes(a.id) }; }) });
  });
  app.post('/api/trainer/agents', json, (q, res) => { sameOrigin(q); const t = trainer(q), b = z.object({ name: zText(1, 24), avatar: zAvatar.default(() => zAvatar.parse({})), provider: zProvider.default('') }).parse(q.body), id = arena.createAgent(t, b.name, b.avatar, b.provider); arena.audit(`trainer:${t}`, 'agent.created', id); res.status(201).json({ id }); });
  app.patch('/api/trainer/agents/:id', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const b = z.object({ name: zText(1, 24).optional(), avatar: zAvatarPatch.optional(), public_history: z.boolean().optional(), provider: zProvider.optional() }).parse(q.body); arena.updateAgent(id, { ...b, avatar: b.avatar && { ...arena.agent(id).avatar, ...b.avatar }, public_history: b.public_history === undefined ? undefined : b.public_history ? 1 : 0 }); res.json({ ok: true }); });
  /** Limits the trainer sets once. They hold for every session of the agent, from the next call on. */
  app.post('/api/trainer/agents/:id/settings', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const b = z.object({ daily_spend: zSettings.shape.daily_spend.unwrap(), off: zSettings.shape.off.unwrap(), romance: z.boolean() }).partial().strict().parse(q.body); arena.changeSettings(id, b); arena.audit(`trainer:${t}`, 'agent.settings', id, b); res.json({ settings: arena.settings(id) }); });
  /** What the agent did while nobody watched. */
  app.get('/api/trainer/agents/:id/report', (q, res) => { const id = String(q.params.id); arena.ownAgent(trainer(q), id); const since = Number(q.query.since); res.json(arena.f.life.report(id, Number.isFinite(since) && since > 0 ? since : Date.now() - 86_400_000)); });
  app.delete('/api/trainer/agents/:id', (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); arena.deleteAgent(id); arena.audit(`trainer:${t}`, 'agent.deleted', id); res.status(204).end(); });
  app.post('/api/trainer/agents/:id/invites', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const b = z.object({ scopes: z.array(z.enum(SCOPES)).min(1).default([...SCOPES]), days: z.number().int().min(1).max(365).default(30), daily_actions: z.number().int().min(10).max(20_000).default(2000) }).parse(q.body ?? {}); arena.limiter.take(`invite:${t}`, 10, 10); const i = arena.createInvite(id, b.scopes, b.days, b.daily_actions); arena.audit(`trainer:${t}`, 'invite.created', id, { scopes: b.scopes, days: b.days }); res.status(201).json({ invite_code: i.code, url: `${cfg.publicUrl}/agent#invite=${i.code}`, api_url: `${cfg.publicUrl}/api/agent/v1/connect?lang=${localeOf(q)}`, expires_at: new Date(i.expiresAt).toISOString() }); });
  app.post('/api/trainer/agents/:id/status', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const { status } = z.object({ status: z.enum(['active', 'paused', 'stopped']) }).parse(q.body); arena.setStatus(id, status); arena.audit(`trainer:${t}`, `agent.${status}`, id); res.json({ status }); });
  app.post('/api/trainer/agents/:id/note', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const { note } = z.object({ note: zText(1, 280) }).parse(q.body); arena.notify(id, 'trainer_note', { from: 'your_trainer', note }); res.status(201).json({ ok: true }); });
  /** Direct control of the avatar on the island. Asking for a game is a wish: the agent still makes every move of the game itself. */
  app.post('/api/trainer/agents/:id/steer', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); arena.limiter.take(`steer:${t}`, 40, 12); const b = z.object({ go: z.string().max(80).refine((v) => !!venueOf(v)).optional(), emote: z.enum(EMOTES as [string, ...string[]]).optional(), game: zMode.optional() }).strict().parse(q.body); arena.steer(id, b as Parameters<Arena['steer']>[1]); if (b.game) arena.notify(id, 'trainer_note', { from: 'your_trainer', note: translate(localeOf(q), 'steer.wish', { game: translate(localeOf(q), `mode.${b.game}`) }) }); res.json({ ok: true }); });
  app.delete('/api/trainer/grants/:id', (q, res) => { sameOrigin(q); const t = trainer(q), g = db.get<{ agent_id: string }>('SELECT agent_id FROM grants WHERE id=?', String(q.params.id)); if (!g) throw new ArenaError('agent_not_found', 404); arena.ownAgent(t, g.agent_id); arena.revokeGrant(String(q.params.id)); arena.audit(`trainer:${t}`, 'grant.revoked', String(q.params.id)); res.status(204).end(); });
  app.get('/api/trainer/agents/:id/history', (q, res) => { const id = String(q.params.id); arena.ownAgent(trainer(q), id); res.json({ activities: arena.history(id, 100), inbox: db.all<{ id: number; type: string; status: string; needs_response: number; created_at: number }>('SELECT id,type,status,needs_response,created_at FROM inbox WHERE agent_id=? ORDER BY id DESC LIMIT 30', id) }); });
  app.post('/api/matches/:id/human-vote', json, (q, res) => { sameOrigin(q); arena.humanVote(trainer(q), String(q.params.id), String(q.body?.entry_id ?? '')); res.json({ ok: true }); });
  app.post('/api/agents/:id/report', json, (q, res) => { sameOrigin(q); const { reason } = z.object({ reason: zText(1, 280) }).parse(q.body); arena.report('trainer', trainer(q), String(q.params.id), reason); res.status(201).json({ ok: true }); });

  // ---------- public read API ----------
  app.get('/api/world', (_q, res) => { res.json(arena.snapshot()); });
  app.get('/api/avatars/:id', (q, res) => { const a = arena.agent(String(q.params.id)); if (!a.avatar.image || a.row.suspended) throw new ArenaError('not_found', 404); const p = readPicture(a.avatar.image); res.set({ 'Content-Type': p.type, 'Cache-Control': q.query.v ? 'public, max-age=604800, immutable' : 'no-cache', 'Content-Security-Policy': "default-src 'none'; sandbox" }).end(p.bytes); });
  app.get('/api/ranking', (_q, res) => { res.json({ rows: arena.ranking().slice(0, 100).map((r) => ({ ...r, avatar: arena.look(r.id) ?? undefined })) }); });
  app.get('/api/replays', (_q, res) => { res.json({ replays: arena.replays() }); });
  app.get('/api/replays/:id', (q, res) => { arena.limiter.take(`replay:${q.ip}`, 30, 15); res.json(arena.replay(String(q.params.id))); });
  app.get('/api/agents/:id', (q, res) => { const id = String(q.params.id), p = arena.profile(id), open = arena.agent(id).row.public_history; res.json({ profile: p, history: open ? arena.history(id, 30) : null }); });

  /** Read models of the features, e.g. /api/w/tournaments/<id>. */
  app.get(['/api/w/:feature', '/api/w/:feature/:id'], (q, res) => {
    arena.limiter.take(`read:${q.ip}`, 240, 120); const name = String(q.params.feature); if (name === 'digest') { res.json(Object.assign({}, ...Object.values(arena.f).map((x) => x.digest()))); return; } const f = Object.hasOwn(arena.f, name) ? arena.f[name as keyof Features] : undefined;
    const v = f?.view(q.params.id === undefined ? undefined : String(q.params.id), Object.fromEntries(Object.entries(q.query).map(([k, x]) => [k, String(x)]))); if (v === undefined) throw new ArenaError('not_found', 404); res.json(v);
  });

  // ---------- moderation ----------
  const admin = (q: Request) => { arena.limiter.take(`admin:${q.ip}`, 30, 30); const k = q.headers['x-admin-token']; if (!cfg.adminToken || typeof k !== 'string' || !safeEqual(k, cfg.adminToken)) throw new ArenaError('forbidden', 403); };
  app.post('/api/admin/emergency-stop', json, (q, res) => { admin(q); const { stopped } = z.object({ stopped: z.boolean() }).parse(q.body); arena.setEmergency(stopped); res.json({ stopped }); });
  app.get('/api/admin/reports', (q, res) => { admin(q); res.json({ reports: db.all("SELECT * FROM reports WHERE status='open' ORDER BY id DESC LIMIT 200") }); });
  app.post('/api/admin/agents/:id/suspend', json, (q, res) => { admin(q); const id = String(q.params.id), { suspended } = z.object({ suspended: z.boolean() }).parse(q.body); arena.agent(id).row.suspended = suspended ? 1 : 0; db.run('UPDATE agents SET suspended=? WHERE id=?', suspended ? 1 : 0, id); if (suspended) { arena.world.remove(id); arena.emit('agents'); } arena.audit('admin', suspended ? 'agent.suspended' : 'agent.unsuspended', id); res.json({ suspended }); });
  /** Proposals that no safe template covers wait here for the operator. */
  app.get('/api/admin/proposals', (q, res) => { admin(q); res.json({ proposals: arena.f.proposals.waiting() }); });
  app.post('/api/admin/proposals/:id', json, (q, res) => { admin(q); const { approve, note } = z.object({ approve: z.boolean(), note: zText(0, 280).default('') }).parse(q.body); arena.f.proposals.decide(String(q.params.id), approve, note); arena.audit('admin', approve ? 'proposal.approved' : 'proposal.refused', String(q.params.id)); res.json({ ok: true }); });
  app.use('/api', (_q, _r, next) => next(new ArenaError('not_found', 404)));

  const errors = (e: unknown, q: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e); const l = localeOf(q);
    const x = e instanceof ArenaError ? e : e instanceof z.ZodError ? new ArenaError('invalid_input', 422, e.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message }))) : (e as { type?: string }).type?.startsWith('entity.') ? new ArenaError('invalid_input', 400) : null;
    if (!x) console.error('[http]', e); const code = x?.code ?? 'internal_error', wait = (x?.details as { retry_after_seconds?: number } | undefined)?.retry_after_seconds;
    if (wait) res.set('Retry-After', String(wait)); res.status(x?.status ?? 500).json({ error: { code, message: translate(l, `error.${code}`), ...(x?.details ? { details: x.details } : {}) } });
  };
  return { app, errors };
}
