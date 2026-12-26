import * as THREE from 'three';
import type { Venue } from '../../../shared/world/terrain';
import type { Display } from '../display';
import type { VenueView, ViewFrame, ViewKit } from '../view';

/** Where the players of a venue stand while a turn game is shown, facing its middle. */
export function seatsOf(v: Venue, n: number) {
  const list = v.ground?.kind === 'stage' || !v.players.length ? Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, r = Math.max(2.2, Math.min(v.radius * 0.45, 1.2 + n * 0.5)); return { x: v.center.x + Math.cos(a) * r, z: v.center.z + Math.sin(a) * r }; }) : v.players;
  return Array.from({ length: n }, (_, i) => { const p = list[i % list.length]!; return { ...p, y: v.ground?.kind === 'stage' ? 0.96 : 0, heading: Math.atan2(v.center.x - p.x, v.center.z - p.z) }; });
}
/** For a turn game without its own picture: everybody at their place, showing who is thinking and who has decided. */
export class TurnView implements VenueView {
  root = new THREE.Group();
  constructor(private kit: ViewKit) {}
  update(d: Display | null, { place }: ViewFrame) {
    const m = d?.match; if (!m || m.phase === 'lobby' || m.phase === 'void') return; const seats = seatsOf(this.kit.venue, m.players.length), over = m.phase === 'finished';
    m.players.forEach((p, i) => { const s = seats[i]!, won = m.result?.winners.includes(p.agentId); place(p.agentId, { ...s, scale: 1, stage: true, pose: { moving: false, emote: over ? (won ? 'dance' : null) : p.free || p.submitted ? null : 'think' } }); });
  }
}
