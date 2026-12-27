import type { SpectatorMatch } from '../../shared/games/match';
import { COURSES, traceAt } from '../../shared/games/race';
import type { Avatar, Mode } from '../../shared/types';
import { TRACK } from '../../shared/world/land/central';
import { trackPoint, type Track, type VenueId } from '../../shared/world/terrain';
import { venueOf } from '../../shared/world/islands';

/** One venue shows one match. `t` = ms of the broadcast; Infinity once it is over. `now` = the match's own clock. */
export interface Display { match: SpectatorMatch; t: number; now: number; replay: boolean }
export interface Replay { match: SpectatorMatch; looks?: Record<string, Avatar>; t: number; playing: boolean; verified: boolean; length: number }
export const COUNTDOWN_MS = 3000;
/** How long the players stay on their places after the end. A story that is told in moments ends with its last moment, not with the result: judges can be faster than the broadcast. */
export const lingers = (m: SpectatorMatch, clock: number) => m.phase !== 'finished' || clock - toldAt(m) <= (m.mode === 'ogiri' || m.mode === 'debate' ? 12_000 : 4000);
/** When the audience has got to know the result. */
export const toldAt = (m: SpectatorMatch) => Math.max(m.finishedAt ?? 0, m.game?.beats.at(-1)?.t ?? 0);

/** The game each agent is needed in right now. In any other game it is only a likeness that finishes the show. */
export function engagedIn(matches: SpectatorMatch[]) { const r = new Map<string, string>(); for (const m of matches) if (m.phase !== 'finished' && m.phase !== 'void') for (const p of m.players) if (p.status === 'active' && !p.free) r.set(p.agentId, m.id); return r; }
/** Open for hours, and every agent plays when it has time: there is hardly anything to see before it closes. From then on it is a match like any other. */
export const allDay = (m: SpectatorMatch) => !!m.window && ['design', 'answering', 'building', 'running', 'playing'].includes(m.phase);
/** Being played at this moment. */
export const onAir = (m: SpectatorMatch) => !['lobby', 'finished', 'void'].includes(m.phase) && !allDay(m);
const weight = (m: SpectatorMatch) => (allDay(m) ? 1.5 : { showcase: 6, running: 5, playing: 5, voting: 5, pending_judges: 2, design: 4, answering: 4, building: 4, finished: 3, lobby: 1, void: 0 }[m.phase]);
export const RESULT_READ_MS = 30_000;
/** The most interesting one: what is played now comes before what is open all day. `focus` = the chosen match, `star` = the agent the visitor cares about: its games are shown before those of others. */
function best(c: SpectatorMatch[], clock: number, focus?: string | null, star?: string | null): SpectatorMatch | null {
  const f = c.find((m) => m.id === focus), over = (m: SpectatorMatch) => m.phase === 'finished' || m.phase === 'void';
  // Stay on the chosen match. Once it is over, leave time to read the result before following the next one.
  if (f && !(over(f) && clock - (f.finishedAt ?? 0) > RESULT_READ_MS && c.some(onAir))) return f;
  const old = (m: SpectatorMatch, ms: number) => m.phase === 'finished' && clock - (m.finishedAt ?? 0) > ms, starring = (m: SpectatorMatch) => !!star && !['lobby', 'void'].includes(m.phase) && !allDay(m) && !old(m, 10_000) && m.players.some((p) => p.agentId === star);
  return c.map((m) => ({ m, w: (old(m, 60_000) ? 0.5 : weight(m)) + (starring(m) ? 10 : 0) })).sort((a, b) => b.w - a.w || b.m.createdAt - a.m.createdAt)[0]?.m ?? null;
}
export const pickMatch = (matches: SpectatorMatch[], mode: Mode, clock: number, focus?: string | null, star?: string | null) => best(matches.filter((m) => m.mode === mode), clock, focus, star);
export const pickAt = (matches: SpectatorMatch[], venue: VenueId, clock: number, focus?: string | null, star?: string | null) => best(matches.filter((m) => m.venue === venue), clock, focus, star);
/** Something that is on right now, on whatever island. */
export const pickOnAir = (matches: SpectatorMatch[], clock: number, star?: string | null) => best(matches.filter(onAir), clock, null, star);
/** Other matches of the same game that are under way or have just ended. */
export const alsoOn = (matches: SpectatorMatch[], shown: SpectatorMatch, clock: number) => matches.filter((m) => m.mode === shown.mode && m.id !== shown.id && m.phase !== 'lobby' && m.phase !== 'void' && (m.phase !== 'finished' || clock - (m.finishedAt ?? 0) < 60_000)).slice(0, 4);
/** Broadcast position. Races run a little faster than real time after the countdown, so nobody waits for a decided result. */
export function liveTime(m: SpectatorMatch, clock: number) { if (m.phase !== 'showcase') return m.phase === 'finished' ? Infinity : 0; const t = clock - m.phaseStartedAt; return m.race && t > COUNTDOWN_MS ? COUNTDOWN_MS + (t - COUNTDOWN_MS) * (m.showcaseRate || 1) : t; }
type BoardRun = NonNullable<SpectatorMatch['boards']>[number]['runs'][number];
/** How far along its recorded path a runner is, in steps. In the swap, routes are walked live from the moment they arrive; the sprint and replays start everybody together. */
export function runStep(m: SpectatorMatch, r: BoardRun, d: Pick<Display, 't' | 'now' | 'replay'>): number {
  const end = r.path.length - 1; if (!r.legs || d.replay) return m.phase === 'running' || d.t === Infinity ? end : Math.min(end, d.t / m.showcaseStepMs); if (m.phase === 'finished') return end;
  let at = 0; r.legs.forEach((l, k) => { if (d.now >= l.t) at = Math.min(r.legs![k + 1]?.i ?? end, l.i + (d.now - l.t) / m.showcaseStepMs); }); return at;
}
/** Which beat of a turn game is on, and how far it is (`k` 0..1). Live a beat starts when it happened; a replay plays them one after the other. */
export function beatOf(d: Pick<Display, 'match' | 't' | 'now' | 'replay'>): { i: number; at: number; k: number } | null {
  const b = d.match.game?.beats; if (!b?.length) return null; const on = (i: number, at: number) => ({ i, at: Math.min(at, b[i]!.ms), k: Math.min(1, at / Math.max(1, b[i]!.ms)) });
  if (d.replay && d.t !== Infinity) { let t = Math.max(0, d.t); for (let i = 0; i < b.length; i++) { if (t < b[i]!.ms || i === b.length - 1) return on(i, t); t -= b[i]!.ms; } }
  let i = b.length - 1; while (i > 0 && b[i]!.t > d.now) i--; return on(i, Math.max(0, d.now - b[i]!.t));
}
/** The start of a beat within a replay, to jump to it. */
export const beatStart = (m: SpectatorMatch, i: number) => (m.game?.beats ?? []).slice(0, i).reduce((s, x) => s + x.ms, 0);
/** Time to read one answer of a replay. */
const ANSWER_MS = 4000;
export const replayLength = (m: SpectatorMatch) => m.game ? Math.max(1, m.game.beats.reduce((s, x) => s + x.ms, 2500)) : m.race ? m.race.run.durationMs + COUNTDOWN_MS + 3500 : m.boards ? Math.max(1, ...m.boards.flatMap((b) => b.runs.map((r) => r.path.length))) * m.showcaseStepMs + 1500 : m.ogiri?.entries.length ? (m.ogiri.entries.length + 1) * ANSWER_MS : 1;
/** A replay as far as it has come. Ogiri is told the way it was: one answer after the other with nobody's name on it, and then the result. Every other game tells itself by `t`. */
export function replayed({ match: m, t }: Pick<Replay, 'match' | 't'>): SpectatorMatch {
  const o = m.ogiri, n = Math.floor(t / ANSWER_MS) + 1; if (!o || m.phase !== 'finished' || n > o.entries.length) return m;
  return { ...m, phase: 'voting', result: null, ogiri: { ...o, votes: undefined, entries: o.entries.slice(0, n).map(({ id, answer }) => ({ id, answer })) } };
}

export interface Runner { agentId: string; lane: number; dist: number; speed: number; rank: number; finished: boolean; x: number; z: number; heading: number; ahead: number; stumbling: boolean }
const trackOf = (m: SpectatorMatch): Track => { const g = venueOf(m.venue)?.ground; return g?.kind === 'track' ? g : TRACK; };
export const courseOf = (id: string) => COURSES.find((c) => c.id === id)!;
export function raceState(m: SpectatorMatch, t: number): Runner[] {
  const { run, lanes } = m.race!, track = trackOf(m), course = courseOf(run.courseId), ms = Math.max(0, Math.min(t - COUNTDOWN_MS, run.durationMs + 20_000)), n = lanes.length;
  const at = (i: number, x: number) => { const f = run.finishMs[i]; const d = traceAt(run.traces[i]!, run.traceStepMs, Math.max(0, x)); return f != null && x > f ? course.length + 22 * (1 - Math.exp(-(x - f) / 1500)) * (1 - ((run.ranks[i] ?? 1) - 1) * 0.12) : d; };
  const list = lanes.map((l, i) => { const dist = at(i, ms), lane = n === 1 ? 2.5 : 0.1 + (i * 4.8) / (n - 1), f = run.finishMs[i]; const p = trackPoint(track, dist / course.lapLength, lane), q = trackPoint(track, dist / course.lapLength + 0.03, lane); return { agentId: l.agentId, lane, dist, speed: Math.max(0, (at(i, ms + 60) - at(i, ms - 60)) / 0.12), rank: 0, finished: f != null && ms >= f, ...p, ahead: Math.atan2(q.x - p.x, q.z - p.z), stumbling: run.events.some((e) => e.type === 'stumble' && e.entry === i && ms >= e.t * 1000 && ms < e.t * 1000 + 1100) }; });
  const order = list.map((r, i) => ({ r, k: r.finished ? 1e9 - run.finishMs[i]! : r.dist })).sort((a, b) => b.k - a.k); order.forEach((o, i) => { o.r.rank = i && o.k === order[i - 1]!.k ? order[i - 1]!.r.rank : i + 1; }); return list;
}
/** Cell position along a recorded path; fractional so that movement is smooth. A warp is jumped, not walked. */
export function pathAt(path: { x: number; y: number }[], step: number) { const i = Math.max(0, Math.min(path.length - 1, Math.floor(step))), a = path[i]!, b = path[Math.min(path.length - 1, i + 1)]!, jump = Math.abs(b.x - a.x) + Math.abs(b.y - a.y) > 1, f = step >= path.length - 1 ? 0 : step - i, k = jump ? Math.round(f) : f; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, i, dx: jump ? 0 : b.x - a.x, dy: jump ? 0 : b.y - a.y }; }
/** What each of these venues shows. */
export function displaysOf(venues: readonly VenueId[], matches: SpectatorMatch[], clock: number, replay: Replay | null, focus: string | null, star: string | null): Map<VenueId, Display> {
  const out = new Map<VenueId, Display>();
  for (const v of venues) { if (replay?.match.venue === v) { out.set(v, { match: replayed(replay), t: replay.t, now: clock, replay: true }); continue; } const m = pickAt(matches, v, clock, focus, star); if (m) out.set(v, { match: m, t: liveTime(m, clock), now: clock, replay: false }); }
  return out;
}
