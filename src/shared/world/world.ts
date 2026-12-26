import { findPath, isWalkable, nearestWalkable, VENUES, type Vec, type VenueId } from './map';

export type Emote = 'wave' | 'cheer' | 'dance' | 'laugh' | 'think' | 'bow' | 'surprised';
export const EMOTES: Emote[] = ['wave', 'cheer', 'dance', 'laugh', 'think', 'bow', 'surprised'];
export interface Body {
  id: string; x: number; z: number; heading: number; speed: number; path: Vec[];
  venue: VenueId | null; slot: number; emote: Emote | null; emoteUntil: number; faceAt: Vec | null; stuck: number;
}
export const WALK_SPEED = 3.4, BODY_R = 0.62;

/** Authoritative movement, slot reservation and separation. Shared by the local simulation and the server. */
export class World {
  bodies = new Map<string, Body>();
  time = 0;
  add(id: string, at: Vec): Body {
    const p = nearestWalkable(at);
    const b: Body = { id, x: p.x, z: p.z, heading: 0, speed: 0, path: [], venue: null, slot: -1, emote: null, emoteUntil: 0, faceAt: null, stuck: 0 };
    this.bodies.set(id, b); return b;
  }
  remove(id: string) { this.bodies.delete(id); }
  private freeSlot(b: Body, venue: VenueId, kind: 'spots' | 'players'): number {
    const list = VENUES[venue][kind], base = kind === 'players' ? 1000 : 0;
    const taken = new Set([...this.bodies.values()].filter((o) => o !== b && o.venue === venue).map((o) => o.slot));
    let best = -1, bd = Infinity;
    list.forEach((p, i) => { if (taken.has(base + i)) return; const d = Math.hypot(p.x - b.x, p.z - b.z) * (kind === 'spots' ? 0.3 : 0) + i; if (d < bd) { bd = d; best = base + i; } });
    return best;
  }
  /** Reserves a distinct standing spot so crowds never converge on one point. */
  goToVenue(id: string, venue: VenueId, kind: 'spots' | 'players' = 'spots'): boolean {
    const b = this.bodies.get(id); if (!b) return false;
    if (b.venue === venue && b.slot >= 0 && (b.slot >= 1000) === (kind === 'players')) return true;
    const slot = this.freeSlot(b, venue, kind);
    const v = VENUES[venue], target = slot < 0 ? v.entry : (slot >= 1000 ? v.players[slot - 1000]! : v.spots[slot]!);
    b.venue = venue; b.slot = slot; b.faceAt = v.facing; b.path = findPath(b, target); b.stuck = 0;
    return true;
  }
  goTo(id: string, p: Vec): boolean {
    const b = this.bodies.get(id); if (!b) return false;
    b.venue = null; b.slot = -1; b.faceAt = null; b.path = findPath(b, p); b.stuck = 0; return b.path.length > 0;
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
        if (o === b || frozen?.(o.id)) continue;
        const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz) || 0.01;
        if (d < BODY_R * 2) { const k = ((BODY_R * 2 - d) / (BODY_R * 2)) * 5; const side = w ? 0.9 : 0; vx += (dx / d) * k - (dz / d) * k * side; vz += (dz / d) * k + (dx / d) * k * side; }
      }
      const nx = b.x + vx * dt, nz = b.z + vz * dt, ox = b.x, oz = b.z;
      if (isWalkable(nx, nz)) { b.x = nx; b.z = nz; } else if (isWalkable(nx, b.z)) b.x = nx; else if (isWalkable(b.x, nz)) b.z = nz;
      const moved = Math.hypot(b.x - ox, b.z - oz); b.speed = moved / dt;
      if (w && moved < 0.05 * dt * 10) { if ((b.stuck += dtMs) > 1500) { const goal = b.path[b.path.length - 1]!; b.path = findPath(b, goal); b.stuck = 0; } }
      const look = w && moved > 0.01 ? Math.atan2(b.x - ox, b.z - oz) : b.faceAt ? Math.atan2(b.faceAt.x - b.x, b.faceAt.z - b.z) : null;
      if (look !== null) { let a = look - b.heading; a = Math.atan2(Math.sin(a), Math.cos(a)); b.heading += a * Math.min(1, dt * 9); }
    }
  }
}
