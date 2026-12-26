import { spectatorView, type Match } from '../shared/games/match';
import { START } from '../shared/world/islands';
import type { Arena } from './arena';

/** One open spectator connection, whatever library carries it. */
export interface Peer { send(text: string): void; /** false while closed or far behind */ ready(): boolean }
/**
 * Read-only spectator stream, shared by the Node server and the Cloudflare Worker. Everybody hears what happens anywhere, because the map and
 * the lists need it; the steady stream of positions only covers the island a peer is looking at.
 */
export function createHub(arena: Arena) {
  const peers = new Map<Peer, { island: string }>(), perIp = new Map<string, number>();
  const cast = (o: unknown) => { if (!peers.size) return; const s = JSON.stringify(o); for (const p of peers.keys()) if (p.ready()) p.send(s); };
  let n = 0, dirty = false, sentAt = 0;
  const positions = () => {
    const by = new Map<string, unknown[]>(); for (const { island } of peers.values()) by.set(island, []);
    for (const b of arena.world.bodies.values()) by.get(b.island)?.push([b.id, +b.x.toFixed(2), +b.z.toFixed(2), +b.heading.toFixed(2), b.speed > 0.3 ? 1 : 0, b.emote, arena.presence(b.id)]);
    const text = new Map([...by].map(([island, a]) => [island, JSON.stringify({ t: 'pos', island, a })])); for (const [p, w] of peers) if (p.ready()) p.send(text.get(w.island)!);
  };
  const on = {
    pos: () => { if (!peers.size) return; const now = Date.now(); if (dirty && now - sentAt >= 250) { dirty = false; sentAt = now; cast({ t: 'agents', agents: arena.agentViews() }); } else if (++n % 2 === 0) positions(); },
    agents: () => { dirty = true; }, match: (m: Match) => { if (peers.size) cast({ t: 'match', match: spectatorView(m), time: Date.now() }); }, feed: (item: unknown) => cast({ t: 'feed', item }), snapshot: () => { if (peers.size) cast({ t: 'snapshot', world: arena.snapshot() }); } };
  for (const [k, f] of Object.entries(on)) arena.on(k, f);
  return {
    allowed(ip: string, origin: string | null | undefined, host: string | null | undefined) { if (origin) try { if (origin !== arena.cfg.publicUrl && new URL(origin).host !== host) return false; } catch { return false; } return (perIp.get(ip) ?? 0) < 40; },
    add(peer: Peer, ip: string) {
      const watch: { island: string } = { island: START }; peers.set(peer, watch); perIp.set(ip, (perIp.get(ip) ?? 0) + 1); peer.send(JSON.stringify({ t: 'snapshot', world: arena.snapshot() }));
      return {
        message(raw: string) {
          try {
            const m = JSON.parse(raw) as { t: string; agentId?: string; island?: string };
            if (m.t === 'watch' && typeof m.island === 'string') watch.island = m.island.slice(0, 80);
            if (m.t === 'cheer' && m.agentId && arena.world.bodies.has(m.agentId)) { arena.limiter.take(`cheer:${ip}`, 30, 10); cast({ t: 'cheer', agentId: m.agentId }); }
          } catch { /* malformed or rate limited: ignore */ }
        },
        close() { if (!peers.delete(peer)) return; const k = (perIp.get(ip) ?? 1) - 1; if (k > 0) perIp.set(ip, k); else perIp.delete(ip); },
      };
    },
    stop() { for (const [k, f] of Object.entries(on)) arena.off(k, f); peers.clear(); },
  };
}
export type Hub = ReturnType<typeof createHub>;
