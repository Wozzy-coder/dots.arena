import type { Arena } from './arena';
import { scopesOf } from './scopes';

interface Open { id: string; scopes: string; scopes_version: number; daily_actions: number; source: string; client_name: string | null; created_at: number; expires_at: number; connected_at: number | null; until: number | null; alive: number }
interface Last { source: string; client_name: string | null; expires_at: number; revoked_at: number | null; ended_why: string | null; seen: number | null; gone: number | null }
const DAY = 86_400_000;
/**
 * What a trainer is told about the ways in to an agent: the permissions that count, and how the last one ended when nothing is connected any more.
 * `why` it ended: revoked, stopped, left, reused, expired (its date), idle (the operator's limit for clients that do not call), or null when it ended before this was written down.
 */
export function connectionsOf({ db, cfg }: Arena, agentId: string) {
  const now = Date.now(), since = now - Math.min(cfg.sessionMs, now);
  // `until`: how long an invitation can be opened, or a program can fetch what was approved for it. `alive`: whether somebody can still come in with what it was given. An invitation nobody has opened in time is only shown until there is something newer.
  const open = db.all<Open>(`SELECT g.*, COALESCE((SELECT MAX(i.expires_at) FROM invites i WHERE i.grant_id=g.id), (SELECT MAX(c.expires_at) FROM oauth_codes c WHERE c.grant_id=g.id)) until,
    EXISTS (SELECT 1 FROM agent_sessions s WHERE s.grant_id=g.id AND s.revoked_at IS NULL AND (s.refresh_hash IS NOT NULL OR (s.expires_at>? AND s.last_used_at>?))) alive
    FROM grants g WHERE g.agent_id=? AND g.revoked_at IS NULL AND g.expires_at>? ORDER BY g.created_at DESC`, now, since, agentId, now).filter((g, i) => (g.connected_at !== null ? g.alive : (g.until ?? 0) > now || (g.source !== 'oauth' && !i)));
  const last = open.some((g) => g.connected_at !== null) ? undefined : db.get<Last>(`SELECT g.*, (SELECT MAX(s.last_used_at) FROM agent_sessions s WHERE s.grant_id=g.id AND s.revoked_at IS NULL) seen, (SELECT MAX(s.revoked_at) FROM agent_sessions s WHERE s.grant_id=g.id) gone
    FROM grants g WHERE g.agent_id=? AND g.connected_at IS NOT NULL ORDER BY MIN(g.expires_at, COALESCE(g.revoked_at, g.expires_at)) DESC LIMIT 1`, agentId);
  const how = (g: Last): [number, string | null] => (g.revoked_at ? [g.revoked_at, g.ended_why] : g.expires_at <= now ? [g.expires_at, 'expired'] : g.seen !== null ? [Math.min(now, g.seen + cfg.sessionMs), 'idle'] : [g.gone ?? now, 'left']);
  return {
    grants: open.map((g) => ({ id: g.id, scopes: scopesOf(g.scopes, g.scopes_version), dailyActions: Math.min(g.daily_actions, cfg.maxDailyActions), source: g.source, clientName: g.client_name, createdAt: g.created_at, expiresAt: g.expires_at, connected: g.connected_at !== null, ...(g.connected_at === null ? { inviteExpiresAt: g.until ?? g.created_at + DAY } : {}) })),
    ended: last ? { at: how(last)[0], why: how(last)[1], source: last.source, clientName: last.client_name } : null,
  };
}
