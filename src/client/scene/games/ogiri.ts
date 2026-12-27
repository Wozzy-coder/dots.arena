import * as THREE from 'three';
import { lingers, type Display } from '../display';
import type { EngineText } from '../engine';
import type { VenueView, ViewFrame, ViewKit } from '../view';
import { storyOf } from './story';

/** Players on a stage, side by side, and the question above them. */
export class StageView implements VenueView {
  root = new THREE.Group();
  constructor(private kit: ViewKit) {}
  update(d: Display | null, { place }: ViewFrame) {
    const m = d?.match, { venue } = this.kit; if (!m || m.phase === 'lobby' || m.phase === 'void') return;
    m.players.forEach((p, i) => {
      const s = venue.players[i % venue.players.length]!, over = m.phase === 'finished', won = over && m.result?.winners.includes(p.agentId);
      place(p.agentId, { x: s.x, y: 0.96, z: s.z, heading: Math.atan2(venue.entry.x - venue.center.x, venue.entry.z - venue.center.z), scale: 1.12, stage: true, ...(over && m.ogiri ? { says: m.ogiri.entries.find((x) => x.agentId === p.agentId)?.answer } : {}), pose: { moving: false, emote: won ? 'dance' : m.phase === 'answering' ? (p.submitted ? 'cheer' : 'think') : over ? 'laugh' : null } });
    });
  }
  /** Close to the winner, as long as somebody stands there. */
  shot({ match: m, now, replay }: Display) {
    if (m.phase !== 'finished' || (!replay && !lingers(m, now))) return null; const { center, players } = this.kit.venue, i = m.players.findIndex((p) => m.result?.winners.includes(p.agentId)), s = players[i % players.length]; if (i < 0 || !s) return null;
    return { z: center.z + (s.z - center.z) * 0.45, r: 14.5 };
  }
  card(d: Display, tx: EngineText) {
    const { center } = this.kit.venue, o = d.match.ogiri, s = o && storyOf(tx.t, d); if (!o || !s) return null; const prompt = tx.prompt(o.promptId), at = { x: center.x - 3, y: 6.7, z: center.z }, read = d.replay && d.match.phase === 'voting' ? o.entries.at(-1) : undefined;
    // A replay reads the answers out one after the other, so it can be followed without the panel.
    if (read) return { text: `${tx.t('story.ogiri.asked', { prompt })}\n${read.answer}`, note: tx.t('ogiri.anonymous', { id: read.id }), at };
    return { text: s.over ? `${tx.t('story.ogiri.asked', { prompt })}\n${s.line}` : `${tx.t('ogiri.prompt')}\n${prompt}`, note: s.over ? s.why : undefined, at };
  }
}
