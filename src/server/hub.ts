import { isOver, type Match } from '../shared/games/match';
import { START, venueOf } from '../shared/world/islands';
import type { Arena } from './arena';

/** One open spectator connection, whatever library carries it. */
export interface Peer { send(text: string): void; /** false while closed or far behind */ ready(): boolean }
/** Whether a peer keeps up. While a megabyte waits for it, it gets nothing more, and after 15 seconds of that it is cut off: its page connects again and starts from now. */
export function keepsUp(waiting: () => number, cut: () => void) {
  let since = 0; return () => { if (waiting() < 1_000_000) { since = 0; return true; } since ||= Date.now(); if (Date.now() - since > 15_000) cut(); return false; };
}
/**
 * Read-only spectator stream, shared by the Node server and the Cloudflare Worker. Everybody hears where a match begins, who takes part and how it
 * ends, because the map and the lists need it; every single move and the steady stream of positions only cover the island a peer is looking at.
 */
export function createHub(arena: Arena) {
  const peers = new Map<Peer, { island: string }>(), perIp = new Map<string, number>();
  const islandOf = (m: Match) => venueOf(m.venue)?.island, aired = (m: Match) => JSON.stringify({ t: 'match', match: arena.aired(m), time: Date.now() });
  /** What the peers on other islands know of a match. */
  const known = new Map<string, string>();
  /** The list of all agents grows with their number, so it comes less often then: about 25 KB a second for each peer, however many are here. */
  const pause = () => Math.min(3000, Math.max(250, arena.world.bodies.size * 20));
  const cast = (o: unknown) => { if (!peers.size) return; const s = JSON.stringify(o); for (const p of peers.keys()) if (p.ready()) p.send(s); };
  let n = 0, dirty = false, sentAt = 0;
  const positions = () => {
    const by = new Map<string, unknown[]>(); for (const { island } of peers.values()) by.set(island, []);
    for (const b of arena.world.bodies.values()) by.get(b.island)?.push([b.id, +b.x.toFixed(2), +b.z.toFixed(2), +b.heading.toFixed(2), b.speed > 0.3 ? 1 : 0, b.emote, arena.presence(b.id)]);
    const text = new Map([...by].map(([island, a]) => [island, JSON.stringify({ t: 'pos', island, a })])); for (const [p, w] of peers) if (p.ready()) p.send(text.get(w.island)!);
  };
  const on = {
    pos: () => { if (!peers.size) return; const now = Date.now(); if (dirty && now - sentAt >= pause()) { dirty = false; sentAt = now; cast({ t: 'agents', agents: arena.agentViews() }); } else if (++n % 2 === 0) positions(); },
    agents: () => { dirty = true; },     match: (m: Match) => {
      if (!peers.size) return; const text = aired(m), island = islandOf(m), now = JSON.stringify([m.phase, m.players.map((p) => [p.agentId, p.status])]), news = known.get(m.id) !== now; if (isOver(m)) known.delete(m.id); else known.set(m.id, now);
      for (const [p, w] of peers) if ((news || w.island === island) && p.ready()) p.send(text);
    },
    feed: (item: unknown) => cast({ t: 'feed', item }), snapshot: () => { known.clear(); if (peers.size) cast({ t: 'snapshot', world: arena.snapshot() }); } };
  for (const [k, f] of Object.entries(on)) arena.on(k, f);
  return {
    allowed(ip: string, origin: string | null | undefined, host: string | null | undefined) { if (origin) try { if (origin !== arena.cfg.publicUrl && new URL(origin).host !== host) return false; } catch { return false; } return (perIp.get(ip) ?? 0) < 40; },
    add(peer: Peer, ip: string) {
      const watch: { island: string } = { island: START }; peers.set(peer, watch); perIp.set(ip, (perIp.get(ip) ?? 0) + 1); peer.send(JSON.stringify({ t: 'snapshot', world: arena.snapshot() }));
      return {
        message(raw: string) {
          try {
            const m = JSON.parse(raw) as { t: string; agentId?: string; island?: string };
            if (m.t === 'watch' && typeof m.island === 'string' && m.island !== watch.island) {
              watch.island = m.island.slice(0, 80); arena.limiter.take(`watch:${ip}`, 60, 30); for (const x of arena.matches.values()) if (islandOf(x) === watch.island && x.phase !== 'lobby' && peer.ready()) peer.send(aired(x));
            }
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
