import type { SpectatorMatch } from '../../../shared/games/match';
import { bestCost } from '../../../shared/games/maze';
import type { RaceSplit } from '../../../shared/games/race';
import { COUNTDOWN_MS, courseOf, raceState, runStep, type Display } from '../display';
import type { EngineText } from '../engine';

/** What a newcomer wants to know: what is going on or what counts (`head`), who is ahead or who won (`line`), and why (`why`). `over` = the audience knows the result. */
export interface Story { head: string; line: string; why?: string; over: boolean }
type T = EngineText['t'];
const CAUSES: (keyof RaceSplit)[] = ['turns', 'rough', 'fatigue', 'stumbles'];

function race(t: T, d: Display, name: (id: string) => string, names: (ids: string[]) => string): Story {
  const { match: m } = d, { run, lanes } = m.race!, rs = raceState(m, d.t).sort((a, b) => a.rank - b.rank || a.lane - b.lane), [one, two] = rs, at = (id: string) => lanes.findIndex((l) => l.agentId === id);
  if (d.t < COUNTDOWN_MS) return { head: t('race.countdown'), line: t('story.race.goal'), over: false };
  if (d.t <= run.durationMs + COUNTDOWN_MS) {
    if (one!.finished) return { head: t('phase.showcase'), line: t('story.race.first', { who: name(one!.agentId) }), over: false };
    const gap = two ? Math.round(one!.dist - two.dist) : 0, who = name(one!.agentId), left = Math.ceil((courseOf(run.courseId).length - one!.dist) / 10) * 10;
    return { head: t('story.race.left', { m: left }), line: !two ? t('story.race.alone', { who }) : gap < 1 ? t('story.race.close', { who: names(rs.filter((r) => Math.round(one!.dist - r.dist) < 1).map((r) => r.agentId)) }) : t('story.race.lead', { who, next: name(two.agentId), m: gap }), over: false };
  }
  const end = { head: t('match.result'), over: true }, home = rs.filter((r) => r.finished), first = home.filter((r) => r.rank === 1); if (!first.length) return { ...end, line: t('story.race.none') };
  if (first.length > 1) return { ...end, line: t('story.shared', { who: names(first.map((r) => r.agentId)) }) };
  const a = at(first[0]!.agentId), next = home[1], b = next ? at(next.agentId) : -1, line = t('story.race.won', { who: name(first[0]!.agentId), s: (run.finishMs[a]! / 1000).toFixed(2) }); if (!next) return { ...end, line };
  const [cause, more] = CAUSES.map((k) => [k, run.splits[b]![k] - run.splits[a]![k]] as const).sort((x, y) => y[1] - x[1])[0]!;
  return { ...end, line, why: [t('story.race.gap', { next: name(next.agentId), s: ((run.finishMs[b]! - run.finishMs[a]!) / 1000).toFixed(2) }), ...(more >= 0.1 ? [t('story.race.because', { next: name(next.agentId), s: more.toFixed(1), cause: t(`race.cause.${cause}`) })] : [])].join('\n') };
}
function maze(t: T, d: Display, name: (id: string) => string, names: (ids: string[]) => string, ready: () => string): Story {
  const { match: m } = d, goal = t('story.maze.goal'), runs = m.boards!.flatMap((b) => b.runs.map((r) => ({ ...r, maze: b.maze, home: (r.done || r.dnf) && runStep(m, r, d) >= r.path.length - 1 }))), out = runs.filter((r) => r.home && r.done).sort((a, b) => a.steps - b.steps), best = out[0];
  if (!runs.length || !runs.every((r) => r.home)) return { head: t(d.replay ? 'phase.running' : `phase.${m.phase}`), line: best ? t('story.maze.out', { who: name(best.agentId), n: best.steps }) : goal, ...(best ? { why: goal } : m.phase === 'running' && m.mode === 'maze_sprint' && !d.replay ? { why: ready() } : {}), over: false };
  const end = { head: t('match.result'), over: true }; if (!best) return { ...end, line: t('story.maze.none') };
  const first = out.filter((r) => r.steps === best.steps); if (first.length > 1) return { ...end, line: t('story.shared', { who: names(first.map((r) => r.agentId)) }), why: t('story.maze.out', { who: names(first.map((r) => r.agentId)), n: best.steps }) };
  const next = out[1], lost = runs.find((r) => !r.done), ideal = !!best.maze.marks && best.steps === bestCost(best.maze), why = [next ? t('story.maze.next', { next: name(next.agentId), n: next.steps }) : lost ? t('story.maze.lost', { next: name(lost.agentId) }) : null, ideal ? t('story.maze.best') : null].filter(Boolean).join('\n');
  return { ...end, line: t('story.maze.won', { who: name(best.agentId), n: best.steps }), ...(why ? { why } : {}) };
}
function ogiri(t: T, m: SpectatorMatch, name: (id: string) => string, names: (ids: string[]) => string, ready: () => string): Story {
  if (m.phase !== 'finished') return { head: t(`phase.${m.phase}`), line: t('story.ogiri.goal'), why: m.phase === 'answering' ? ready() : t('story.ogiri.blind'), over: false };
  const end = { head: t('match.result'), over: true }, first = m.result?.winners ?? [], score = (id?: string) => m.ogiri!.entries.find((e) => e.agentId === id)?.score, s = score(first[0]); if (!first.length) return { ...end, line: t(`outcome.${m.result?.outcome ?? 'void'}`) };
  if (first.length > 1) return { ...end, line: t('story.shared', { who: names(first) }), ...(s === undefined ? {} : { why: t('story.ogiri.score', { s: s.toFixed(2) }) }) };
  const next = m.result!.ranking.find((r) => r.rank === 2)?.agentId, n = score(next);
  return { ...end, line: t('story.won', { who: name(first[0]!) }), ...(s === undefined ? {} : { why: next && n !== undefined ? t('story.ogiri.next', { s: s.toFixed(2), next: name(next), n: n.toFixed(2) }) : t('story.ogiri.score', { s: s.toFixed(2) }) }) };
}
/** Race, mazes and ogiri told in a line or two, for the picture and for the panel. The turn games tell their own. Null while there is nothing to tell. */
export function storyOf(t: T, d: Display): Story | null {
  const { match: m } = d, name = (id: string) => m.players.find((p) => p.agentId === id)?.name ?? '?', names = (ids: string[]) => ids.map(name).join(t('tactics.and')), ready = () => t('story.ready', { n: m.players.filter((p) => p.submitted).length, of: m.players.length });
  if (m.phase === 'lobby' || m.phase === 'void') return null;
  const s = m.race ? race(t, d, name, names) : m.ogiri ? ogiri(t, m, name, names, ready) : m.phase === 'design' ? { head: t('phase.design'), line: t('story.race.goal'), why: ready(), over: false }
    : m.phase === 'building' ? { head: t('phase.building'), line: t('story.maze.traps'), why: ready(), over: false } : m.boards ? maze(t, d, name, names, ready) : null;
  // Two against two: the places count together, so the first one home is not yet the winner.
  const side = m.result?.winners ?? []; if (!s?.over || side.length < 2 || m.players.some((p) => p.team === undefined) || side.length === m.players.length) return s;
  return { ...s, line: t('story.won', { who: names(side) }), why: `${s.line}\n${t('story.team')}` };
}
/** The same as a card above the venue. Without a place of its own it stands still under the header, because the camera of a race never does. */
export function storyCard(t: T, d: Display) { const s = storyOf(t, d); return s && { text: `${s.head}\n${s.line}`, note: s.why }; }
