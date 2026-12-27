import { describe, expect, it } from 'vitest';
import { liveTime, replayed, replayLength, type Display } from '../src/client/scene/display';
import { storyOf } from '../src/client/scene/games/story';
import type { SpectatorMatch } from '../src/shared/games/match';
import { translate } from '../src/shared/i18n';
import { LocalSimulation } from '../src/shared/sim/simulation';
import type { Mode } from '../src/shared/types';

const CLASSIC = ['creation_race', 'ogiri', 'maze_sprint', 'maze_swap'] as const, t = (k: string, p?: Parameters<typeof translate>[2]) => translate('en', k, p);
const shown = (match: SpectatorMatch, now: number): Display => ({ match, t: liveTime(match, now), now, replay: false }), nameOf = (m: SpectatorMatch, id?: string) => m.players.find((p) => p.agentId === id)?.name ?? '?';
/** Every look a visitor can have at one match of each game, from the first player to the result. */
function watch() {
  const sim = new LocalSimulation('story', 'en'), seen = new Map<Mode, Display[]>(), done = new Set<Mode>(), ids = new Map<Mode, string>();
  while (done.size < CLASSIC.length && sim.time < 1_500_000) {
    sim.step(); if (sim.time % 500) continue;
    for (const m of sim.snapshot().matches) if ((CLASSIC as readonly Mode[]).includes(m.mode) && !done.has(m.mode) && (ids.get(m.mode) ?? m.id) === m.id) {
      ids.set(m.mode, m.id); seen.set(m.mode, [...(seen.get(m.mode) ?? []), shown(structuredClone(m), sim.time)]); if (m.phase === 'finished') done.add(m.mode);
    }
  }
  return seen;
}
const seen = watch(), end = (m: Mode) => seen.get(m)!.at(-1)!;

describe('the line that tells a newcomer about a race, a maze or an ogiri match', () => {
  it('is there from the first phase to the last, in words and never as a key', () => {
    for (const mode of CLASSIC) for (const d of seen.get(mode)!) {
      const s = storyOf(t, d); if (d.match.phase === 'lobby' || d.match.phase === 'void') { expect(s).toBeNull(); continue; }
      expect(s, `${mode} ${d.match.phase}`).not.toBeNull(); for (const x of [s!.head, s!.line, s!.why ?? '-']) { expect(x).not.toMatch(/\b(?:story|phase|race|outcome)\.\w|\{\w+\}|undefined|NaN/); expect(x).not.toBe(''); }
    }
  });
  it('names exactly the winners of the result once it is told', () => {
    for (const mode of CLASSIC) {
      const d = end(mode), s = storyOf(t, d)!, m = d.match; expect(m.phase).toBe('finished'); expect(s.over).toBe(true);
      for (const w of m.result!.winners) expect(s.line, mode).toContain(nameOf(m, w)); if (m.result!.winners.length === 1) for (const p of m.players.filter((x) => !m.result!.winners.includes(x.agentId))) expect(s.line, mode).not.toContain(p.name);
    }
  });
  it('does not give the result away before the audience has seen it', () => {
    for (const mode of CLASSIC) { const told = seen.get(mode)!.map((d) => storyOf(t, d)?.over ?? false); expect(told[0]).toBe(false); expect(told.indexOf(true)).toBeGreaterThan(3); expect(told.lastIndexOf(false)).toBeLessThan(told.indexOf(true)); }
    // While the jury reads, nobody is named: the answers are anonymous until the end.
    for (const d of seen.get('ogiri')!.filter((x) => ['answering', 'voting', 'pending_judges'].includes(x.match.phase))) { const s = storyOf(t, d)!; for (const p of d.match.players) expect(`${s.head} ${s.line} ${s.why}`).not.toContain(p.name); }
    // A replay carries the result from its first moment.
    for (const mode of ['creation_race', 'maze_sprint', 'maze_swap'] as const) { const m = end(mode).match, at = (ms: number) => storyOf(t, { match: m, t: ms, now: 0, replay: true })!; expect(at(0).over, mode).toBe(false); expect(at(replayLength(m) / 4).over, mode).toBe(false); expect(at(replayLength(m)).over, mode).toBe(true); }
  });
  it('replays an ogiri match answer by answer, and names nobody before the result', () => {
    const m = end('ogiri').match, all = m.ogiri!.entries, length = replayLength(m), at = (ms: number) => { const match = replayed({ match: m, t: ms }); return { match, story: storyOf(t, { match, t: ms, now: 0, replay: true })! }; }; expect(all.length).toBeGreaterThan(1); expect(length).toBeGreaterThan(8000); expect(length).toBeLessThan(60_000);
    const steps = Array.from({ length: 40 }, (_, i) => at((length * i) / 40)), said = steps.map((s) => s.match.ogiri!.entries.length); expect(said[0]).toBe(1); expect([...said].sort((a, b) => a - b)).toEqual(said); expect(new Set(said).size).toBe(all.length);
    for (const s of steps.filter((x) => !x.story.over)) { const told = JSON.stringify([s.match.result, s.match.ogiri]) + s.story.line; for (const p of m.players) expect(told).not.toContain(p.agentId); expect(told).not.toMatch(/score|human|ballots/); } expect(steps.map((s) => s.story.over).lastIndexOf(false)).toBe(steps.findIndex((s) => s.story.over) - 1);
    expect(at(length).match).toBe(m); expect(replayed({ match: end('maze_swap').match, t: 0 })).toBe(end('maze_swap').match); expect(replayLength({ ...m, ogiri: { ...m.ogiri!, entries: [] } })).toBe(1);
  });
  it('says who leads a race and by how much', () => {
    const lines = seen.get('creation_race')!.filter((d) => d.match.phase === 'showcase').map((d) => storyOf(t, d)!); expect(lines[0]!.line).toBe(t('story.race.goal')); expect(lines.some((s) => /leads, \d+ m ahead of /.test(s.line) && /^\d+ m to go$/.test(s.head))).toBe(true);
  });
  it('knows a tie, a race nobody finishes and a match without a verdict', () => {
    const d = end('creation_race'), m = structuredClone(d.match), run = m.race!.run; run.finishMs = run.finishMs.map(() => null); expect(storyOf(t, { ...d, match: m })!.line).toBe(t('story.race.none'));
    const sprint = structuredClone(end('maze_sprint').match), runs = sprint.boards!.flatMap((b) => b.runs); runs.forEach((r) => { r.done = true; r.dnf = false; r.steps = 61; }); const tie = storyOf(t, { ...end('maze_sprint'), match: sprint })!; expect(tie.line).toContain(' and '); expect(tie.line).toContain('share first place');
    runs.forEach((r) => { r.done = false; r.dnf = true; }); expect(storyOf(t, { ...end('maze_sprint'), match: sprint })!.line).toBe(t('story.maze.none'));
    const jury = structuredClone(end('ogiri').match); jury.result = { outcome: 'insufficient_judges', ranking: [], winners: [], rated: false }; expect(storyOf(t, { ...end('ogiri'), match: jury })!.line).toBe(t('outcome.insufficient_judges'));
  });
  it('credits the side and not only the fastest in a team match', () => {
    const d = end('creation_race'), m = structuredClone(d.match), [a, b] = m.players; m.players = [a!, b!, { ...a!, agentId: 'c', name: 'Cleo' }, { ...b!, agentId: 'd', name: 'Dora' }].map((p, i) => ({ ...p, team: i % 2 }));
    m.result = { ...m.result!, winners: [b!.agentId, 'd'] }; const s = storyOf(t, { ...d, match: m })!; expect(s.line).toBe(t('story.won', { who: `${b!.name} and Dora` })); expect(s.why).toContain(t('story.team')); expect(s.why).toMatch(/wins in|share first/);
  });
});
