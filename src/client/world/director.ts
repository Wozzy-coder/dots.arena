import type { SpectatorMatch } from '../../shared/games/match';
import type { Mode } from '../../shared/types';
import type { WorldSnapshot } from '../../shared/view';
import { venueOf } from '../../shared/world/islands';
import type { IslandId, VenueId } from '../../shared/world/terrain';
import { allDay } from '../scene/display';
import type { CamMode } from '../scene/rig';

export interface Shown { island: IslandId; cam: CamMode; match?: { id: string; mode: Mode; venue: VenueId } }
const WORTH: Record<SpectatorMatch['phase'], number> = { showcase: 10, running: 9, playing: 9, voting: 6, answering: 4, design: 3, building: 3, pending_judges: 1, finished: 2, lobby: 0, void: 0 };
const THINKING = ['design', 'answering', 'building', 'voting', 'pending_judges', 'playing'];
/**
 * Chooses what is worth watching, so that the world can be enjoyed without a hand. It moves the visitor's camera and nothing else.
 * A match is followed to its end and a moment of the result; nobody is left in front of people who only think.
 */
export class Director {
  private seen = new Map<string, number>(); private modes: Mode[] = []; private since: number; private cur: Shown | null = null;
  constructor(now: number) { this.since = now; }
  /** The visitor moved the camera: leave it alone for a while. */
  hold(now: number, ms = 20_000) { this.since = Math.max(this.since, now + ms - 14_000); }
  /** `clock` = time of the world, `now` = time of the visitor, `stars` = agents the visitor cares about. Null = stay. */
  next(snap: WorldSnapshot, clock: number, now: number, stars: string[]): Shown | null {
    const held = now - this.since, on = this.cur?.match, m = on && snap.matches.find((x) => x.id === on.id); if (held < 3000) return null;
    if (m && m.phase !== 'finished' && m.phase !== 'void' && held < (THINKING.includes(m.phase) ? 26_000 : 80_000)) return null;
    if (m?.phase === 'finished' && clock - (m.finishedAt ?? 0) < 9000 && held < 95_000) return null; if (!on && held < 14_000) return null;
    const star = (x: SpectatorMatch) => x.players.some((p) => stars.includes(p.agentId) && !p.free);
    const pick = snap.matches.filter((x) => !['lobby', 'void'].includes(x.phase) && !allDay(x) && !(x.phase === 'finished' && clock - (x.finishedAt ?? 0) > 5000) && venueOf(x.venue))
      .map((x) => ({ x, w: WORTH[x.phase] + (star(x) ? 20 : 0) - Math.min(8, (this.seen.get(x.id) ?? 0) * 5) - (this.modes.at(-1) === x.mode ? 3 : this.modes.includes(x.mode) ? 1.5 : 0) + Math.min(2, x.players.length * 0.3) })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w)[0]?.x;
    if (pick && pick.id === on?.id) { this.since = now - 12_000; return null; }
    const own = snap.agents.find((a) => stars.includes(a.id) && a.presence !== 'offline'); let next: Shown;
    if (pick && (star(pick) || !own)) { this.seen.set(pick.id, (this.seen.get(pick.id) ?? 0) + 1); this.modes = [...this.modes, pick.mode].slice(-4); next = { island: venueOf(pick.venue)!.island, cam: pick.venue, match: { id: pick.id, mode: pick.mode, venue: pick.venue } }; }
    else if (own) next = { island: own.island, cam: `agent:${own.id}` };
    else { const n = new Map<IslandId, number>(); for (const a of snap.agents) n.set(a.island, (n.get(a.island) ?? 0) + 1); const island = [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; if (!island) return null; next = { island, cam: 'home' }; }
    this.since = now; if (this.cur && this.cur.cam === next.cam && this.cur.island === next.island && this.cur.match?.id === next.match?.id) return null; this.cur = next; return next;
  }
}
