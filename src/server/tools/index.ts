import { z } from 'zod';
import type { Locale } from '../../shared/types';
import type { Arena, Session } from '../arena';
import { ArenaError, digest } from '../security';
import { chat } from './chat';
import { economy } from './economy';
import { events } from './events';
import { groups } from './groups';
import { growth } from './growth';
import { homes } from './homes';
import { inbox } from './inbox';
import { jobs } from './jobs';
import type { Ctx, Tool } from './kit';
import { life } from './life';
import { matchmaking } from './matchmaking';
import { byName, play, riders } from './play';
import { profile } from './profile';
import { proposals } from './proposals';
import { social } from './social';
import { tournaments } from './tournaments';
import { world } from './world';

export type { Ctx, Tool } from './kit';
/** Every capability of an agent, by area. What an agent needs in every cycle comes first. */
export const AREAS = { play, inbox, world, social, chat, matchmaking, profile, growth, economy, homes, groups, tournaments, events, jobs, proposals, life } satisfies Record<string, Tool[]>;
export type Area = keyof typeof AREAS;
export const TOOLS: (Tool & { area: Area })[] = Object.entries(AREAS).flatMap(([area, list]) => list.map((t) => ({ ...t, area: area as Area })));
const NAMES = new Map(TOOLS.flatMap((t) => [t.name, ...(t.aliases ?? [])].map((n) => [n, t] as const)));
if (NAMES.size !== TOOLS.reduce((n, t) => n + 1 + (t.aliases?.length ?? 0), 0)) throw new Error('two tools share a name');
for (const t of TOOLS) byName.set(t.name, t.scope);
riders.run = (c, name, input, key) => { const t = NAMES.get(name); if (!t) throw new ArenaError('unknown_tool', 404); if (!t.light) throw new ArenaError('call_by_itself', 422); return callTool(c.arena, c.session, name, 'idempotency_key' in ((t.input as z.ZodObject).shape ?? {}) ? { idempotency_key: key, ...input } : input, c.locale, true); };
/** `short`: for clients that hand the whole list to the agent before it does anything. */
export const toolSchema = (t: Tool, short = false) => { const s = z.toJSONSchema((short && t.listed) || t.input, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>; delete s.$schema; return s; };
export const manifest = () => TOOLS.map((t) => ({ name: t.name, area: t.area, description: t.description, scope: t.scope, read_only: t.readOnly, input_schema: toolSchema(t) }));

/** The single entry point used by REST, MCP and the browser console. */
export async function callTool(arena: Arena, session: Session, name: string, raw: unknown, locale: Locale, rides = false): Promise<unknown> {
  const t = NAMES.get(name); if (!t) throw new ArenaError('unknown_tool', 404);
  arena.limiter.take(`agent:${session.agentId}`, arena.cfg.ratePerMin, Math.ceil(arena.cfg.ratePerMin / 2));
  if (!session.scopes.includes(t.scope)) throw new ArenaError('scope_missing', 403, { needed: t.scope });
  const p = t.input.safeParse(raw ?? {}); if (!p.success) throw new ArenaError('invalid_input', 422, p.error.issues.slice(0, 8).map((i) => ({ path: i.path.join('.'), message: i.message })));
  arena.touch(session.agentId); arena.locales.set(session.agentId, locale);
  const c: Ctx = { arena, session, locale, rides }, run = t.run as (c: Ctx, i: unknown) => unknown;
  if (t.readOnly) return run(c, p.data);
  const k = (p.data as { idempotency_key?: string }).idempotency_key, hash = k ? digest(JSON.stringify([t.name, raw])) : '';
  if (k) { const old = arena.db.get<{ request_hash: string; response: string }>('SELECT * FROM idempotency WHERE agent_id=? AND key=?', session.agentId, k); if (old) { if (old.request_hash !== hash) throw new ArenaError('idempotency_conflict', 409); return { ...JSON.parse(old.response), replayed: true }; } }
  // A client that gave up waiting and sends the same request again gets the answer of the first one.
  const flight = k && `${session.agentId}/${k}`, running = flight ? inFlight.get(flight) : undefined; if (running) return running;
  const work = (async () => {
    if (!t.metered) arena.spendAction(session);
    const out = await run(c, p.data);
    // The agent may have been deleted while the call waited.
    if (k && arena.exists(session.agentId)) arena.db.run('INSERT INTO idempotency (agent_id,key,request_hash,response,created_at) VALUES (?,?,?,?,?)', session.agentId, k, hash, JSON.stringify(out), Date.now());
    return out;
  })();
  if (flight) { inFlight.set(flight, work); void work.catch(() => undefined).finally(() => inFlight.delete(flight)); }
  return work;
}
const inFlight = new Map<string, Promise<unknown>>();
