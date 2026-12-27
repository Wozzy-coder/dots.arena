import * as THREE from 'three';
import { TRACK } from '../../../shared/world/land/central';
import type { Track } from '../../../shared/world/terrain';
import { HorseModel } from '../avatars';
import { COUNTDOWN_MS, courseOf, lingers, raceState, type Display, type Runner } from '../display';
import type { EngineText } from '../engine';
import type { Shot } from '../rig';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { storyCard } from './story';

/** Creation Race: the recorded run of every horse, on whatever oval the venue has. */
export class RaceView implements VenueView {
  root = new THREE.Group(); private id = ''; private horses: HorseModel[] = []; private runners: Runner[] = []; private dust = 0; private still = false; private track: Track;
  constructor(private kit: ViewKit) { const g = kit.venue.ground; this.track = g?.kind === 'track' ? g : TRACK; }
  update(d: Display | null, { dt, still, place, far = false }: ViewFrame) {
    const { fx } = this.kit; this.still = still;
    const m = d?.match.race ? d.match : null, id = m ? `${m.id}${d!.replay}` : '';
    if (id !== this.id) { this.id = id; this.horses.forEach((h) => h.dispose()); this.horses = m ? m.race!.lanes.map((l) => { const h = new HorseModel(l.horse); this.root.add(h.root); return h; }) : []; }
    if (!m) { this.runners = []; return; }
    this.runners = raceState(m, d!.t); this.dust += dt; const puff = this.dust > 0.09 && !still; if (puff) this.dust = 0;
    this.runners.forEach((r, i) => {
      const h = this.horses[i]!; h.root.position.set(r.x, 0.06, r.z); h.root.rotation.y = r.heading; h.root.rotation.x = r.stumbling && !still ? Math.sin(performance.now() * 0.02) * 0.16 : 0; h.update(dt, r.speed, still); h.thin(far);
      if (puff && r.speed > 5) fx.emit(r.x - Math.sin(r.heading) * 1.1, 0.2, r.z - Math.cos(r.heading) * 1.1, { color: r.stumbling ? '#c98d63' : '#f4dcc2', v: 0.7, up: 0.9, life: 0.6, size: 0.16, g: 1 });
      const won = m.result?.winners.includes(r.agentId) && d!.t > m.race!.run.durationMs + COUNTDOWN_MS;
      place(r.agentId, { x: r.x, y: 0, z: r.z, heading: r.heading, scale: 1, pose: { moving: false, emote: null, seated: true, mood: won ? 'win' : null }, saddle: h.saddle, eyes: 1.65 });
    });
  }
  card(d: Display, tx: EngineText) { return storyCard(tx.t, d); }
  facing(id: string) { const r = this.runners.find((x) => x.agentId === id); return r ? { body: r.heading, ahead: r.ahead } : null; }
  /** Follows the leaders from the outside of the track, and goes ahead to the line for the finish. Whoever leads stays in the picture; on a narrow screen it is further away for that. */
  shot(d: Display, wide = 1.6): Partial<Shot> | null {
    if (!this.runners.length || this.still || !d.match.race || (!d.replay && !lingers(d.match, d.now))) return null;
    const { track: k } = this, { solids } = this.kit, rs = [...this.runners].sort((a, b) => a.rank - b.rank), t = d.t - COUNTDOWN_MS, c = courseOf(d.match.race.run.courseId), head = rs.slice(0, 3), lead = rs[0]!; let x = head.reduce((s, r) => s + r.x, 0) / head.length, z = head.reduce((s, r) => s + r.z, 0) / head.length; const spread = Math.max(...head.map((r) => Math.hypot(r.x - x, r.z - z)));
    const o = Math.atan2(-Math.cos(lead.heading), Math.sin(lead.heading)), slim = Math.max(1, Math.min(1.7, 1.25 / wide)), near = Math.max(16, 13 + spread * 2.2, Math.min(34, (spread * 2 + 5) / (0.611 * wide)));
    if (t < 0) return { x, y: 1.6, z, theta: o + ([0.75, 0.45, 1.05, 0.2, -0.3, -0.6].find((q) => solids.clear({ x, y: 1.6, z }, o + q, 1.24, 15)) ?? 0.75), phi: 1.24, r: 15 * slim };
    const keep = (r: number) => { const off = Math.hypot(lead.x - x, lead.z - z), back = off - Math.max(0, 0.3 * r * wide - 3); if (back > 0) { x += ((lead.x - x) * back) / off; z += ((lead.z - z) * back) / off; } };
    if (c.length - lead.dist < 45 || d.t === Infinity) { x = k.cx - k.straight / 2 + 2; z = z * 0.2 + (k.cz + k.r) * 0.8; keep(19 * slim); return { x, y: 1.8, z, theta: o + 0.55, phi: 1.2, r: 19 * slim }; }
    keep(near); return { x, y: 1.4, z, theta: o + Math.sin(t / 5200) * 0.45, phi: 1.13, r: near };
  }
  dispose() { this.horses.forEach((h) => h.dispose()); }
}

