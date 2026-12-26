import type { SpectatorMatch } from '../../shared/games/match';
import { COURSES, traceAt } from '../../shared/games/race';
import type { Mode } from '../../shared/types';
import { trackPoint } from '../../shared/world/map';

/** One venue shows one match. `t` = ms since the broadcast started; Infinity once it is over. */
export interface Display { match: SpectatorMatch; t: number; replay: boolean }
export interface Replay { match: SpectatorMatch; t: number; playing: boolean; verified: boolean; length: number }
export const COUNTDOWN_MS = 3000;

const weight = (m: SpectatorMatch) => ({ showcase: 6, running: 5, voting: 5, pending_judges: 2, design: 4, answering: 4, building: 4, finished: 3, lobby: 1, void: 0 })[m.phase];
export const RESULT_READ_MS = 30_000;
export function pickMatch(matches: SpectatorMatch[], mode: Mode, clock: number, focus?: string | null): SpectatorMatch | null {
  const c = matches.filter((m) => m.mode === mode), f = c.find((m) => m.id === focus), over = (m: SpectatorMatch) => m.phase === 'finished' || m.phase === 'void';
  // Stay on the chosen match. Once it is over, leave time to read the result before following the next one.
  if (f && !(over(f) && clock - (f.finishedAt ?? 0) > RESULT_READ_MS && c.some((m) => !over(m) && m.phase !== 'lobby'))) return f;
  return c.map((m) => ({ m, w: m.phase === 'finished' && clock - (m.finishedAt ?? 0) > 60_000 ? 0.5 : weight(m) })).sort((a, b) => b.w - a.w || b.m.createdAt - a.m.createdAt)[0]?.m ?? null;
}
/** Other matches of the same game that are under way or have just ended. */
export const alsoOn = (matches: SpectatorMatch[], shown: SpectatorMatch, clock: number) => matches.filter((m) => m.mode === shown.mode && m.id !== shown.id && m.phase !== 'lobby' && m.phase !== 'void' && (m.phase !== 'finished' || clock - (m.finishedAt ?? 0) < 60_000)).slice(0, 4);
export const liveTime = (m: SpectatorMatch, clock: number) => (m.phase === 'showcase' ? clock - m.phaseStartedAt : m.phase === 'finished' ? Infinity : 0);
export const replayLength = (m: SpectatorMatch) => m.race ? m.race.run.durationMs + COUNTDOWN_MS + 3500 : m.boards ? Math.max(1, ...m.boards.flatMap((b) => b.runs.map((r) => r.path.length))) * m.showcaseStepMs + 1500 : 1;

export interface Runner { agentId: string; lane: number; dist: number; speed: number; rank: number; finished: boolean; x: number; z: number; heading: number; stumbling: boolean }
export const courseOf = (id: string) => COURSES.find((c) => c.id === id)!;
export function raceState(m: SpectatorMatch, t: number): Runner[] {
  const { run, lanes } = m.race!, course = courseOf(run.courseId), ms = Math.max(0, Math.min(t - COUNTDOWN_MS, run.durationMs + 20_000)), n = lanes.length;
  const at = (i: number, x: number) => { const f = run.finishMs[i]; const d = traceAt(run.traces[i]!, run.traceStepMs, Math.max(0, x)); return f != null && x > f ? course.length + 22 * (1 - Math.exp(-(x - f) / 1500)) * (1 - ((run.ranks[i] ?? 1) - 1) * 0.12) : d; };
  const list = lanes.map((l, i) => { const dist = at(i, ms), lane = n === 1 ? 2.5 : 0.1 + (i * 4.8) / (n - 1), f = run.finishMs[i]; return { agentId: l.agentId, lane, dist, speed: Math.max(0, (at(i, ms + 60) - at(i, ms - 60)) / 0.12), rank: 0, finished: f != null && ms >= f, ...trackPoint(dist / course.lapLength, lane), stumbling: run.events.some((e) => e.type === 'stumble' && e.entry === i && ms >= e.t * 1000 && ms < e.t * 1000 + 1100) }; });
  const order = list.map((r, i) => ({ r, k: r.finished ? 1e9 - run.finishMs[i]! : r.dist })).sort((a, b) => b.k - a.k); order.forEach((o, i) => { o.r.rank = i && o.k === order[i - 1]!.k ? order[i - 1]!.r.rank : i + 1; }); return list;
}
/** Cell position along a recorded path; fractional so that movement is smooth. */
export function pathAt(path: { x: number; y: number }[], step: number) { const i = Math.max(0, Math.min(path.length - 1, Math.floor(step))), a = path[i]!, b = path[Math.min(path.length - 1, i + 1)]!, k = step >= path.length - 1 ? 0 : step - i; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, i, dx: b.x - a.x, dy: b.y - a.y }; }
export function displaysOf(matches: SpectatorMatch[], clock: number, replay: Replay | null, focus: string | null): Record<Mode, Display | null> {
  const one = (mode: Mode): Display | null => { if (replay?.match.mode === mode) return { match: replay.match, t: replay.t, replay: true }; const m = pickMatch(matches, mode, clock, focus); return m ? { match: m, t: liveTime(m, clock), replay: false } : null; };
  return { creation_race: one('creation_race'), ogiri: one('ogiri'), maze_sprint: one('maze_sprint'), maze_swap: one('maze_swap') };
}
