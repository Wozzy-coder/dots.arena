import { START, terrainOf, venueOf } from './islands';
import type { IslandId, Vec, VenueId } from './terrain';

export type Emote = 'wave' | 'cheer' | 'dance' | 'laugh' | 'think' | 'bow' | 'surprised';
export const EMOTES: Emote[] = ['wave', 'cheer', 'dance', 'laugh', 'think', 'bow', 'surprised'];
export interface Body {
  id: string; island: IslandId; x: number; z: number; heading: number; speed: number; path: Vec[];
  venue: VenueId | null; slot: number; emote: Emote | null; emoteUntil: number; faceAt: Vec | null; stuck: number;
}
export const WALK_SPEED = 6, BODY_R = 0.62;

/** Authoritative movement on all islands, slot reservation and separation. Shared by the local simulation and the server. */
export class World {
  bodies = new Map<string, Body>();
  time = 0;
  add(id: string, at: Vec, island: IslandId = START): Body {
    const p = terrainOf(island).nearestWalkable(at);
    const b: Body = { id, island, x: p.x, z: p.z, heading: 0, speed: 0, path: [], venue: null, slot: -1, emote: null, emoteUntil: 0, faceAt: null, stuck: 0 };
    this.bodies.set(id, b); return b;
  }
  remove(id: string) { this.bodies.delete(id); }
  /** Puts a body on another island, at its port or at `at`. Standing still there: whoever sent it decides where it walks next. */
  transfer(id: string, island: IslandId, at?: Vec): boolean {
    const b = this.bodies.get(id); if (!b || b.island === island) return false;
    const t = terrainOf(island), port = venueOf(t.def.port) ?? venueOf(island)!, busy = [...this.bodies.values()].filter((o) => o.island === island), free = [port.entry, ...port.spots].find((p) => !busy.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < BODY_R * 2)) ?? port.entry, p = t.nearestWalkable(at ?? free);
    Object.assign(b, { island, x: p.x, z: p.z, path: [], venue: null, slot: -1, faceAt: null, stuck: 0, speed: 0 }); return true;
  }
  private freeSlot(b: Body, venue: VenueId, kind: 'spots' | 'players'): number {
    const list = venueOf(venue)![kind], base = kind === 'players' ? 1000 : 0;
    const taken = new Set([...this.bodies.values()].filter((o) => o !== b && o.venue === venue).map((o) => o.slot));
    let best = -1, bd = Infinity;
    list.forEach((p, i) => { if (taken.has(base + i)) return; const d = Math.hypot(p.x - b.x, p.z - b.z) * (kind === 'spots' ? 0.3 : 0) + i; if (d < bd) { bd = d; best = base + i; } });
    return best;
  }
  /** Reserves a distinct standing spot so crowds never converge on one point. A venue on another island is reached through that island's port. */
  goToVenue(id: string, venue: VenueId, kind: 'spots' | 'players' = 'spots'): boolean {
    const b = this.bodies.get(id), v = venueOf(venue); if (!b || !v) return false;
    if (b.island !== v.island) this.transfer(id, v.island, v.kind === 'port' ? undefined : v.entry);
    if (b.venue === venue && b.slot >= 0 && (b.slot >= 1000) === (kind === 'players')) return true;
    const slot = this.freeSlot(b, venue, kind);
    const target = slot < 0 ? v.entry : (slot >= 1000 ? v.players[slot - 1000]! : v.spots[slot]!);
    b.venue = venue; b.slot = slot; b.faceAt = v.facing; b.path = terrainOf(b.island).findPath(b, target); b.stuck = 0;
    return true;
  }
  goTo(id: string, p: Vec): boolean {
    const b = this.bodies.get(id); if (!b) return false;
    b.venue = null; b.slot = -1; b.faceAt = null; b.path = terrainOf(b.island).findPath(b, p); b.stuck = 0; return b.path.length > 0;
  }
  face(id: string, p: Vec) { const b = this.bodies.get(id); if (b) b.faceAt = { x: p.x, z: p.z }; }
  emote(id: string, e: Emote, ms: number) { const b = this.bodies.get(id); if (b) { b.emote = e; b.emoteUntil = this.time + ms; } }
  isMoving(id: string) { return (this.bodies.get(id)?.path.length ?? 0) > 0; }

  step(dtMs: number, frozen?: (id: string) => boolean) {
    this.time += dtMs; const dt = dtMs / 1000, list = [...this.bodies.values()];
    for (const b of list) {
      if (b.emote && this.time >= b.emoteUntil) b.emote = null;
      if (frozen?.(b.id)) { b.speed = 0; continue; }
      let vx = 0, vz = 0; const w = b.path[0];
      if (w) {
        const dx = w.x - b.x, dz = w.z - b.z, d = Math.hypot(dx, dz);
        if (d < (b.path.length > 1 ? 0.5 : 0.14)) { b.path.shift(); b.stuck = 0; }
        else { const s = Math.min(WALK_SPEED, d / dt); vx = (dx / d) * s; vz = (dz / d) * s; }
      }
      for (const o of list) {
        if (o === b || o.island !== b.island || frozen?.(o.id)) continue;
        const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz) || 0.01;
        if (d < BODY_R * 2) { const k = ((BODY_R * 2 - d) / (BODY_R * 2)) * 5; const side = w ? 0.9 : 0; vx += (dx / d) * k - (dz / d) * k * side; vz += (dz / d) * k + (dx / d) * k * side; }
      }
      const nx = b.x + vx * dt, nz = b.z + vz * dt, ox = b.x, oz = b.z, t = terrainOf(b.island);
      if (t.isWalkable(nx, nz)) { b.x = nx; b.z = nz; } else if (t.isWalkable(nx, b.z)) b.x = nx; else if (t.isWalkable(b.x, nz)) b.z = nz;
      const moved = Math.hypot(b.x - ox, b.z - oz); b.speed = moved / dt;
      if (b.path.length && moved < 0.05 * dt * 10) { if ((b.stuck += dtMs) > 1500) { const goal = b.path[b.path.length - 1]!; b.path = t.findPath(b, goal); b.stuck = 0; } }
      const look = w && moved > 0.01 ? Math.atan2(b.x - ox, b.z - oz) : b.faceAt ? Math.atan2(b.faceAt.x - b.x, b.faceAt.z - b.z) : null;
      if (look !== null) { let a = look - b.heading; a = Math.atan2(Math.sin(a), Math.cos(a)); b.heading += a * Math.min(1, dt * 9); }
    }
  }
}
