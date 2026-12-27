import { pointsOf, standings } from '../../../shared/bracket';
import type { GroupRef } from '../../../shared/society';
import type { EntrantView, MeetingView, Organizer, TournamentCard, TournamentView } from '../../../shared/views/tournaments';
import type { Arena } from '../../arena';
import type { Referee } from './referee';
import { LATE_MS } from './rules';
import { crew, everybody, type Bout, type Entrant, type Tour } from './store';

/** What others may know about a tournament. A result stays hidden while its match is still on the air, unless `all` is asked for. */
export class Board {
  constructor(private readonly arena: Arena, private readonly referee: Referee) {}
  private group(id: string): GroupRef | null { const g = this.arena.f.groups.info(id); return g && { id: g.id, kind: g.kind, name: g.name, emblem: g.emblem }; }
  /** In a finished tournament only those have left who gave up before its end. */
  entrant(t: Tour, e: Entrant): EntrantView { const team = e.team && this.group(e.team), stays = t.status === 'finished' ? e.members.some((m) => !m.gone) : crew(e).length > 0; return { people: e.members.map((m) => (m.id ? this.arena.person(m.id) : null)), ...(team ? { team } : {}), ...(stays ? {} : { left: true }), ...(e.place === null ? {} : { place: e.place }), ...(e.coins ? { coins: e.coins } : {}) }; }
  private organizer(t: Tour): Organizer { return t.host ? (t.host.startsWith('agt_') ? { kind: 'agent', person: this.arena.person(t.host) } : { kind: 'group', group: this.group(t.host) }) : t.state.arena ? { kind: 'arena' } : { kind: 'agent', person: null }; }
  card(t: Tour): TournamentCard {
    const s = t.state, on = t.status === 'running' || t.status === 'finished';
    return { id: t.id, name: t.name, game: t.game, format: t.format, pace: t.pace, teams: t.teams, size: t.size, status: t.status, startsAt: t.startsAt, endedAt: t.endedAt, venue: t.venue, official: t.cup !== null, ...(t.state.platform ? { platform: t.state.platform } : {}), organizer: this.organizer(t), entered: t.entrants.length, faces: everybody(t).slice(0, 6).flatMap((id) => this.arena.person(id) ?? []), prizes: t.prizes, ...(t.event ? { event: t.event } : {}), ...(s.scripts ? { scripts: true } : {}),
      ...(on ? { round: s.at + 1, rounds: s.of } : {}), ...(t.status === 'finished' ? { champions: t.entrants.filter((e) => e.place === 1).map((e) => this.entrant(t, e)) } : {}), ...(t.status === 'cancelled' ? { cancelled: { why: s.why ?? 'few', needed: s.needed ?? 3 } } : {}) };
  }
  meeting(t: Tour, b: Bout, round: number, all = false): MeetingView {
    const base = { sides: b.sides, games: b.games }; if (round > t.state.at) return { ...base, state: 'planned' };
    if (b.how && (all || !this.referee.onAir(b))) return { ...base, state: 'done', how: b.how, places: b.places!, ...(t.format === 'league' ? { points: pointsOf(b) } : {}), ...(b.absent ? { absent: b.absent } : {}) };
    const m = this.arena.matches.get(b.again && b.games.length < 2 ? '' : b.games.at(-1) ?? ''); if (m || b.how) return { ...base, state: 'playing', ...(m?.config.closesAt && !m.result ? { until: m.config.closesAt } : {}) };
    return { ...base, state: b.again ? 'again' : 'waiting', ...(t.pace === 'live' ? { until: (b.again ?? t.state.since) + LATE_MS } : {}) };
  }
  view(t: Tour, all = false): TournamentView {
    const s = t.state, out = t.entrants.flatMap((e, i) => ((t.status === 'finished' ? e.place !== null : crew(e).length) ? [] : [i])), known = all ? s.rounds : s.rounds.map((r) => r.filter((b) => !this.referee.onAir(b)));
    return { ...this.card(t), entrants: t.entrants.map((e) => this.entrant(t, e)), plan: s.rounds.map((r, i) => r.map((b) => this.meeting(t, b, i, all))), ...(t.format === 'league' && s.rounds.length ? { table: standings(t.entrants.length, known, out) } : {}) };
  }
}
