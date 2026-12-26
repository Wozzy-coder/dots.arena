import { spectatorView, type Match } from '../shared/games/match';
import type { Arena } from './arena';

/** One open spectator connection, whatever library carries it. */
export interface Peer { send(text: string): void; /** false while closed or far behind */ ready(): boolean }
/** Read-only spectator stream, shared by the Node server and the Cloudflare Worker. */
export function createHub(arena: Arena) {
  const peers = new Set<Peer>(), perIp = new Map<string, number>();
  const cast = (o: unknown) => { if (!peers.size) return; const s = JSON.stringify(o); for (const p of peers) if (p.ready()) p.send(s); };
  let n = 0, dirty = false;
  const on = { pos: () => { if (!peers.size) return; if (dirty) { dirty = false; cast({ t: 'agents', agents: arena.agentViews() }); } else if (++n % 2 === 0) cast({ t: 'pos', a: arena.agentViews().map((v) => [v.id, +v.x.toFixed(2), +v.z.toFixed(2), +v.heading.toFixed(2), v.moving ? 1 : 0, v.emote, v.presence]) }); },
    agents: () => { dirty = true; }, match: (m: Match) => { if (peers.size) cast({ t: 'match', match: spectatorView(m), time: Date.now() }); }, feed: (item: unknown) => cast({ t: 'feed', item }), snapshot: () => { if (peers.size) cast({ t: 'snapshot', world: arena.snapshot() }); } };
  for (const [k, f] of Object.entries(on)) arena.on(k, f);
  return {
    allowed(ip: string, origin: string | null | undefined, host: string | null | undefined) { if (origin) try { if (origin !== arena.cfg.publicUrl && new URL(origin).host !== host) return false; } catch { return false; } return (perIp.get(ip) ?? 0) < 40; },
    add(peer: Peer, ip: string) {
      peers.add(peer); perIp.set(ip, (perIp.get(ip) ?? 0) + 1); peer.send(JSON.stringify({ t: 'snapshot', world: arena.snapshot() }));
      return {
        message(raw: string) { try { const m = JSON.parse(raw) as { t: string; agentId?: string }; if (m.t === 'cheer' && m.agentId && arena.world.bodies.has(m.agentId)) { arena.limiter.take(`cheer:${ip}`, 30, 10); cast({ t: 'cheer', agentId: m.agentId }); } } catch { /* malformed or rate limited: ignore */ } },
        close() { if (!peers.delete(peer)) return; const k = (perIp.get(ip) ?? 1) - 1; if (k > 0) perIp.set(ip, k); else perIp.delete(ip); },
      };
    },
    stop() { for (const [k, f] of Object.entries(on)) arena.off(k, f); peers.clear(); },
  };
}
export type Hub = ReturnType<typeof createHub>;
