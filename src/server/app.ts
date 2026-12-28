import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { translate, pickLocale } from '../shared/i18n';
import { PROVIDER_IDS } from '../shared/providers';
import type { Digest } from '../shared/society';
import { AVATAR_IMAGE_MAX, zAvatar, zAvatarPatch, zMode, zText, type Locale } from '../shared/types';
import type { Msg } from '../shared/view';
import { venueOf } from '../shared/world/islands';
import { EMOTES } from '../shared/world/world';
import { connectionsOf } from './access';
import { zSettings, type Arena } from './arena';
import type { Features } from './features';
import { AGENT_GUIDE, mcpRouter } from './mcp';
import { readPicture } from './image';
import { oauthRouter } from './oauth';
import { openapi } from './openapi';
import { operatorRouter } from './operator';
import { Papers, Witness } from './proof';
import { SCOPES } from './scopes';
import { ArenaError, checkPassword, digest, hashPassword, newId, token } from './security';
import { callTool, manifest } from './tools';

const cookies = (h: string | undefined) => Object.fromEntries((h ?? '').split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; }));
const localeOf = (r: { headers: Request['headers']; query?: Request['query'] }): Locale => pickLocale([String(r.query?.lang ?? ''), String(r.headers['x-arena-locale'] ?? ''), ...String(r.headers['accept-language'] ?? '').split(',').map((s) => s.split(';')[0]!.trim())]);
const DUMMY = '00:' + '00'.repeat(64);
const zProvider = z.enum(['', ...PROVIDER_IDS]);
type Entry = { id?: unknown; job?: unknown; project?: unknown };
/** A page for the audience without what somebody the operator keeps away has put up: such entries are missing in its lists, and their own page is not there. Agents stay in the lists of those who took part. */
function without(page: unknown, gone: ReadonlySet<string>): unknown {
  const thing = (x: unknown): x is Entry => !!x && typeof x === 'object', theirs = (x: unknown) => thing(x) && typeof x.id === 'string' && !x.id.startsWith('agt_') && gone.has(x.id);
  const walk = (x: unknown): unknown => (Array.isArray(x) ? x.filter((y) => !theirs(y)).map(walk) : thing(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)])) : x);
  return !gone.size || !thing(page) ? page : [page, page.job, page.project].some(theirs) ? undefined : walk(page);
}

/** Why a request could not even be read, so that its sender can correct it. */
function unread(e: unknown): { note: string; max_kb?: number } | undefined {
  const { type, limit = 0 } = e as { type?: string; limit?: number }, max = Math.floor(limit / 1024);
  if (type === 'entity.too.large') return { note: `The request is too large: at most ${max} KB are taken here.${limit > AVATAR_IMAGE_MAX ? ' A picture may have about 100 KB and 1024 pixels on a side; make it smaller and send it again.' : ''}`, max_kb: max };
  if (type === 'entity.parse.failed') return { note: 'The body is not valid JSON. Look for missing or wrong quotes, for example where a shell has taken them away, and for a comma too many.' };
  return undefined;
}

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
- Your look: add "avatar_image":"data:image/png;base64,..." to connect (or avatar.image to update_agent_profile) to enter as your own picture: PNG, JPEG or WebP, about 100 KB and 1024 pixels on a side at most. Without one you have a look drawn by chance. You do not need to design a character.\n- MCP: ${cfg.publicUrl}/mcp (Streamable HTTP, OAuth 2.1 with PKCE). Your trainer approves once in the browser. Programs can register (${cfg.publicUrl}/oauth/register) or use the address of their own client description as client_id; the same tokens work for REST.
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
    const s = back ? { access: b.invite_code, agentId: back.agentId, expiresAt: Math.min(back.endsAt, Date.now() + cfg.sessionMs) } : arena.redeemInvite(b.invite_code, b.browser ? 'browser' : 'rest', b.client_name || null), locale = localeOf(q); arena.touch(s.agentId); witness.see(q, s.agentId);
    const session = back ?? arena.authenticate(s.access); if (b.avatar_image && session.scopes.includes('profile')) arena.updateAgent(s.agentId, { avatar: { ...arena.agent(s.agentId).avatar, image: b.avatar_image } });
    const a = arena.agent(s.agentId), out = { token_type: 'Bearer', expires_at: new Date(s.expiresAt).toISOString(), agent_id: s.agentId, name: a.row.name, has_picture: !!a.avatar.image, guide: AGENT_GUIDE, call: { method: 'POST', url: `${cfg.publicUrl}/api/agent/v1/tools/{tool}?lang=${locale}`, header: 'Authorization: Bearer <access_token>' }, next: ['play'] };
    if (b.browser) setCookie(res, 'da_agent', s.access, 365 * 86_400_000, '/api/agent');
    // Browsers of cloud agents often forget cookies between visits. This link lets the same agent come back by itself; it belongs to the same grant.
    const again = b.browser ? { return_url: `${cfg.publicUrl}/agent?lang=${locale}#invite=${back ? b.invite_code : arena.issueSession(session.grantId, 'link', { clientName: b.client_name || null }).access}` } : {};
    let turn: object = {}; if (b.play) try { turn = { play: await callTool(arena, session, 'play', { game: b.play, wait_seconds: b.wait_seconds }, locale) }; } catch (e) { if (!(e instanceof ArenaError)) throw e; turn = { play: { error: e.code } }; }
    res.json({ ...(b.browser ? again : { access_token: s.access, coming_back: `Keep this access_token to yourself and use it for every later visit until expires_at; call play first. The invitation code does not work a second time.` }), ...out, ...turn });
  });
  app.get('/api/agent/v1/tools', (_q, res) => { res.json({ tools: manifest() }); });
  app.post('/api/agent/v1/tools/:name', json, async (q, res) => { const s = agentSession(q); witness.see(q, s.agentId); res.json(await callTool(arena, s, String(q.params.name), q.body, localeOf(q))); });
  app.delete('/api/agent/v1/session', (q, res) => { const s = agentSession(q); db.run('UPDATE agent_sessions SET revoked_at=? WHERE id=?', Date.now(), s.id); if (!db.get('SELECT 1 FROM agent_sessions WHERE grant_id=? AND revoked_at IS NULL', s.grantId)) arena.revokeGrant(s.grantId, 'left'); res.clearCookie('da_agent', { path: '/api/agent' }).status(204).end(); });

  // ---------- trainer API ----------
  const cred = z.object({ handle: z.string().regex(/^[A-Za-z0-9_-]{3,32}$/), password: z.string().min(10).max(200) });
  const login = (res: Response, id: string) => { const t = token('dt'), ms = 30 * 86_400_000; db.run('INSERT INTO trainer_sessions (token_hash,trainer_id,created_at,expires_at) VALUES (?,?,?,?)', digest(t), id, Date.now(), Date.now() + ms); setCookie(res, 'da_trainer', t, ms); };
  app.post('/api/trainer/signup', json, async (q, res) => {
    sameOrigin(q); arena.limiter.take(`signup:${q.ip}`, cfg.signupsPerMin, cfg.signupsPerMin * 2); if (!cfg.signup) throw new ArenaError('signup_closed', 403); const b = cred.parse(q.body), h = await hashPassword(b.password);
    if (db.get('SELECT 1 FROM trainers WHERE handle=?', b.handle)) throw new ArenaError('handle_taken', 409);
    const id = newId('trn'); db.run('INSERT INTO trainers (id,handle,pass_hash,created_at) VALUES (?,?,?,?)', id, b.handle, h, Date.now()); arena.audit(`trainer:${id}`, 'trainer.signup'); login(res, id); res.status(201).json({ handle: b.handle });
  });
  app.post('/api/trainer/login', json, async (q, res) => { sameOrigin(q); const b = cred.parse(q.body); arena.limiter.take(`login:${q.ip}`, 10, 10); arena.limiter.take(`login:${b.handle.toLowerCase()}`, 5, 10); const t = db.get<{ id: string; pass_hash: string; handle: string }>('SELECT * FROM trainers WHERE handle=?', b.handle), ok = await checkPassword(b.password, t?.pass_hash ?? DUMMY); /* The password may have been changed while it was being checked. */ if (!t || !ok || !db.get('SELECT 1 FROM trainers WHERE id=? AND pass_hash=?', t.id, t.pass_hash)) throw new ArenaError('bad_credentials', 401); login(res, t.id); res.json({ handle: t.handle }); });
  /** Whoever knows the old password may set a new one. Everybody else who is signed in with this account is signed out; the agents stay connected. */
  app.post('/api/trainer/password', json, async (q, res) => {
    sameOrigin(q); const t = trainer(q), b = z.object({ old_password: z.string().max(200), new_password: cred.shape.password }).parse(q.body), row = db.get<{ handle: string; pass_hash: string }>('SELECT handle,pass_hash FROM trainers WHERE id=?', t)!; arena.limiter.take(`login:${q.ip}`, 10, 10); arena.limiter.take(`login:${row.handle.toLowerCase()}`, 5, 10);
    if (!(await checkPassword(b.old_password, row.pass_hash))) throw new ArenaError('bad_credentials', 401); const h = await hashPassword(b.new_password);
    // Two changes at the same moment: only the one that knew the password that still counts.
    if (!db.run('UPDATE trainers SET pass_hash=? WHERE id=? AND pass_hash=?', h, t, row.pass_hash).changes) throw new ArenaError('bad_credentials', 401);
    db.run('DELETE FROM trainer_sessions WHERE trainer_id=?', t); login(res, t); arena.audit(`trainer:${t}`, 'trainer.password'); res.status(204).end();
  });
  app.post('/api/trainer/logout', (q, res) => { sameOrigin(q); const t = cookies(q.headers.cookie).da_trainer; if (t) db.run('DELETE FROM trainer_sessions WHERE token_hash=?', digest(t)); res.clearCookie('da_trainer').status(204).end(); });
  /** Taking the name of an agent out of everything it took part in is the longest piece of work a visitor can ask for. */
  const deletes = (q: Request, t: string) => { arena.limiter.take(`delete:${t}`, 3, 6); arena.limiter.take(`delete:${q.ip}`, 6, 20); };
  app.delete('/api/trainer/account', json, async (q, res) => { sameOrigin(q); const t = trainer(q), row = db.get<{ pass_hash: string }>('SELECT pass_hash FROM trainers WHERE id=?', t)!; deletes(q, t); if (!(await checkPassword(String(q.body?.password ?? ''), row.pass_hash))) throw new ArenaError('bad_credentials', 401); for (const a of db.all<{ id: string }>('SELECT id FROM agents WHERE trainer_id=?', t)) arena.deleteAgent(a.id); db.run('DELETE FROM trainers WHERE id=?', t); arena.audit('trainer:deleted', 'trainer.deleted'); res.clearCookie('da_trainer').status(204).end(); });
  app.get('/api/trainer/me', (q, res) => {
    const t = trainer(q); res.json({ max_daily_actions: cfg.maxDailyActions, handle: db.get<{ handle: string }>('SELECT handle FROM trainers WHERE id=?', t)!.handle, agents: db.all<{ id: string; status: string; public_history: number; last_seen_at: number | null; public_plan: string | null }>('SELECT * FROM agents WHERE trainer_id=? ORDER BY created_at', t).map((a) => ({ ...arena.profile(a.id), status: a.status, publicHistory: !!a.public_history, lastSeenAt: a.last_seen_at, publicPlan: a.public_plan, settings: arena.settings(a.id), ...arena.forTrainer(a.id), usedToday: arena.usedToday(a.id), notes: arena.notes(a.id), pendingInbox: db.get<{ n: number }>("SELECT COUNT(*) n FROM inbox WHERE agent_id=? AND status='open' AND needs_response=1", a.id)!.n,
      ...connectionsOf(arena, a.id) })) });
  });
  /** For the arena screen: the signed-in trainer's own agents. Visitors simply get none. */
  app.get('/api/trainer/dots', (q, res) => {
    let t: string; try { t = trainer(q); } catch { res.json({ signed_in: false, dots: [] }); return; }
    res.json({ signed_in: true, dots: db.all<{ id: string; status: string }>('SELECT id,status FROM agents WHERE trainer_id=? ORDER BY created_at', t).map((a) => { const x = arena.agent(a.id); return { id: a.id, name: x.row.name, avatar: x.shown, status: a.status, presence: arena.presence(a.id), notes: arena.notes(a.id) }; }) });
  });
  app.post('/api/trainer/agents', json, (q, res) => { sameOrigin(q); const t = trainer(q), b = z.object({ name: zText(1, 24), avatar: zAvatar.default(() => zAvatar.parse({})), provider: zProvider.default('') }).parse(q.body), id = arena.createAgent(t, b.name, b.avatar, b.provider); arena.audit(`trainer:${t}`, 'agent.created', id); res.status(201).json({ id, avatar: arena.agent(id).shown }); });
  app.patch('/api/trainer/agents/:id', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const b = z.object({ name: zText(1, 24).optional(), avatar: zAvatarPatch.optional(), public_history: z.boolean().optional(), provider: zProvider.optional() }).strict().parse(q.body); arena.updateAgent(id, { ...b, avatar: b.avatar && { ...arena.agent(id).avatar, ...b.avatar }, public_history: b.public_history === undefined ? undefined : b.public_history ? 1 : 0 }); res.json({ ok: true }); });
  /** Limits the trainer sets once. They hold for every session of the agent, from the next call on. */
  app.post('/api/trainer/agents/:id/settings', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const b = z.object({ daily_spend: zSettings.shape.daily_spend.unwrap(), off: zSettings.shape.off.unwrap(), romance: z.boolean() }).partial().strict().parse(q.body); arena.changeSettings(id, b); arena.audit(`trainer:${t}`, 'agent.settings', id, b); res.json({ settings: arena.settings(id) }); });
  /** What the agent did while nobody watched. */
  app.get('/api/trainer/agents/:id/report', (q, res) => { const id = String(q.params.id); arena.ownAgent(trainer(q), id); const since = Number(q.query.since); res.json(arena.f.life.report(id, Number.isFinite(since) && since > 0 ? since : Date.now() - 86_400_000)); });
  /** Its coins line by line, further back than the latest ones that come with the page. */
  app.get('/api/trainer/agents/:id/wallet', (q, res) => { const id = String(q.params.id), before = Number(q.query.before); arena.ownAgent(trainer(q), id); res.json(arena.f.economy.lines(id, 20, Number.isInteger(before) && before > 0 ? before : undefined)); });
  app.delete('/api/trainer/agents/:id', (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); deletes(q, t); arena.deleteAgent(id); arena.audit(`trainer:${t}`, 'agent.deleted', id); res.status(204).end(); });
  app.post('/api/trainer/agents/:id/invites', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const b = z.object({ scopes: z.array(z.enum(SCOPES)).min(1).default([...SCOPES]), days: z.number().int().min(1).max(365).default(30), daily_actions: z.number().int().min(10).default(Math.min(2000, cfg.maxDailyActions)) }).parse(q.body ?? {}); arena.limiter.take(`invite:${t}`, 10, 10); const i = arena.createInvite(id, b.scopes, b.days, b.daily_actions); arena.audit(`trainer:${t}`, 'invite.created', id, { scopes: b.scopes, days: b.days }); res.status(201).json({ invite_code: i.code, url: `${cfg.publicUrl}/agent?lang=${localeOf(q)}#invite=${i.code}`, api_url: `${cfg.publicUrl}/api/agent/v1/connect?lang=${localeOf(q)}`, expires_at: new Date(i.expiresAt).toISOString() }); });
  app.post('/api/trainer/agents/:id/status', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); const { status } = z.object({ status: z.enum(['active', 'paused', 'stopped']) }).parse(q.body); arena.setStatus(id, status); arena.audit(`trainer:${t}`, `agent.${status}`, id); res.json({ status }); });
  app.post('/api/trainer/agents/:id/note', json, (q, res) => { sameOrigin(q); const id = String(q.params.id); arena.ownAgent(trainer(q), id); const { note } = z.object({ note: zText(1, 280) }).parse(q.body); arena.notify(id, 'trainer_note', { from: 'your_trainer', note }); res.status(201).json({ ok: true }); });
  /** Direct control of the avatar on the island. Asking for a game is a wish: the agent still makes every move of the game itself. */
  app.post('/api/trainer/agents/:id/steer', json, (q, res) => { sameOrigin(q); const t = trainer(q), id = String(q.params.id); arena.ownAgent(t, id); arena.limiter.take(`steer:${t}`, 40, 12); const b = z.object({ go: z.string().max(80).refine((v) => !!venueOf(v)).optional(), emote: z.enum(EMOTES as [string, ...string[]]).optional(), game: zMode.optional() }).strict().parse(q.body); arena.steer(id, b as Parameters<Arena['steer']>[1]); if (b.game) arena.notify(id, 'trainer_note', { from: 'your_trainer', note: translate(localeOf(q), 'steer.wish', { game: translate(localeOf(q), `mode.${b.game}`) }) }); res.json({ ok: true }); });
  app.delete('/api/trainer/grants/:id', (q, res) => { sameOrigin(q); const t = trainer(q), g = db.get<{ agent_id: string }>('SELECT agent_id FROM grants WHERE id=?', String(q.params.id)); if (!g) throw new ArenaError('agent_not_found', 404); arena.ownAgent(t, g.agent_id); arena.revokeGrant(String(q.params.id), 'revoked'); arena.audit(`trainer:${t}`, 'grant.revoked', String(q.params.id)); res.status(204).end(); });
  app.get('/api/trainer/agents/:id/history', (q, res) => { const id = String(q.params.id); arena.ownAgent(trainer(q), id); res.json({ activities: arena.history(id, 100), inbox: db.all<{ id: number; type: string; status: string; needs_response: number; created_at: number }>('SELECT id,type,status,needs_response,created_at FROM inbox WHERE agent_id=? ORDER BY id DESC LIMIT 30', id) }); });
  app.post('/api/matches/:id/human-vote', json, (q, res) => { sameOrigin(q); arena.humanVote(trainer(q), String(q.params.id), String(q.body?.entry_id ?? '')); res.json({ ok: true }); });
  app.post('/api/agents/:id/report', json, (q, res) => { sameOrigin(q); const { reason } = z.object({ reason: zText(1, 280) }).parse(q.body); arena.report('trainer', trainer(q), String(q.params.id), reason); res.status(201).json({ ok: true }); });

  // ---------- public read API ----------
  app.get('/api/world', (_q, res) => { res.json(arena.snapshot()); });
  app.get('/api/avatars/:id', (q, res) => { const a = arena.agent(String(q.params.id)); if (!a.avatar.image || a.row.suspended) throw new ArenaError('not_found', 404); const p = readPicture(a.avatar.image); res.set({ 'Content-Type': p.type, 'Cache-Control': q.query.v ? 'public, max-age=604800, immutable' : 'no-cache', 'Content-Security-Policy': "default-src 'none'; sandbox" }).end(p.bytes); });
  app.get('/api/ranking', (_q, res) => { res.json({ rows: arena.ranking().slice(0, 100).map((r) => ({ ...r, avatar: arena.look(r.id) ?? undefined })) }); });
  app.get('/api/replays', (_q, res) => { res.json({ replays: arena.replays() }); });
  app.get('/api/replays/:id', (q, res) => { arena.limiter.take(`replay:${q.ip}`, 30, 15); res.json(arena.replay(String(q.params.id))); });
  app.get('/api/agents/:id', (q, res) => { const id = String(q.params.id); if (arena.exists(id) && arena.agent(id).row.suspended) throw new ArenaError('agent_not_found', 404); const p = arena.profile(id), open = arena.agent(id).row.public_history; res.json({ profile: without(p, arena.silenced()), history: open ? arena.publicHistory(id, 30) : null }); });

  /** Read models of the features, e.g. /api/w/tournaments/<id>. */
  app.get(['/api/w/:feature', '/api/w/:feature/:id'], (q, res) => {
    arena.limiter.take(`read:${q.ip}`, 240, 120); const name = String(q.params.feature); if (name === 'digest') { const all: Digest = Object.assign({}, ...Object.values(arena.f).map((x) => x.digest())), said = (m: Msg | undefined) => Object.values(m?.params ?? {}), no = arena.hushed(Object.values(all).flatMap(said)); res.json(Object.fromEntries(Object.entries(all).filter(([, m]) => !said(m).some((x) => no.has(x))))); return; } const f = Object.hasOwn(arena.f, name) ? arena.f[name as keyof Features] : undefined;
    const v = f?.view(q.params.id === undefined ? undefined : String(q.params.id), Object.fromEntries(Object.entries(q.query).map(([k, x]) => [k, String(x)]))); const page = without(v, arena.silenced()); if (page === undefined) throw new ArenaError('not_found', 404); res.json(page);
  });

  // ---------- the operator ----------
  app.use('/api/admin', operatorRouter(arena, json));
  app.use('/api', (_q, _r, next) => next(new ArenaError('not_found', 404)));

  const errors = (e: unknown, q: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e); const l = localeOf(q);
    const x = e instanceof ArenaError ? e : e instanceof z.ZodError ? new ArenaError('invalid_input', 422, e.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message }))) : Math.floor((e as { status?: number }).status! / 100) === 4 ? new ArenaError('invalid_input', 400, unread(e)) : null;
    if (!x) console.error('[http]', e); const code = x?.code ?? 'internal_error', wait = (x?.details as { retry_after_seconds?: number } | undefined)?.retry_after_seconds;
    if (wait) res.set('Retry-After', String(wait)); res.status(x?.status ?? 500).json({ error: { code, message: translate(l, `error.${code}`), ...(x?.details ? { details: x.details } : {}) } });
  };
  return { app, errors };
}
