import { describe, expect, it } from 'vitest';
import { en } from '../src/shared/i18n/en';
import { ja } from '../src/shared/i18n/ja';
import { pickLocale, translate } from '../src/shared/i18n';
import { createRng } from '../src/shared/rng';
import { alsoOn, engagedIn, pickMatch, RESULT_READ_MS } from '../src/client/scene/display';
import type { SpectatorMatch } from '../src/shared/games/match';
import { LocalSimulation } from '../src/shared/sim/simulation';

const run = (frame: () => number, until: number) => { const s = new LocalSimulation('fps', 'en', translate); while (s.time < until) s.advance(Math.min(frame(), until - s.time - s.alpha * 100 + 0.001)); return s; };
const digest = (s: LocalSimulation) => JSON.stringify({ t: s.time, n: s.completed, agents: s.snapshot().agents.map((a) => [a.id, a.x, a.z, a.presence]), matches: s.snapshot().matches, replays: s.replays });

describe('local simulation', () => {
  it('gives the same world and results at 144, 60, 30, 12 and uneven frame rates', () => {
    const rng = createRng('jitter'), runs = [() => 1000 / 144, () => 1000 / 60, () => 1000 / 30, () => 1000 / 12, () => 4 + rng.next() * 120].map((f) => run(f, 180_000)); const first = digest(runs[0]!); expect(runs[0]!.completed).toBeGreaterThan(2); for (const r of runs) expect(digest(r) === first).toBe(true);
  });
  it('drops long gaps instead of replaying them, and stands still while paused', () => {
    const s = new LocalSimulation('gap', 'en', translate); s.advance(3_600_000); expect(s.time).toBeLessThanOrEqual(300); s.paused = true; const t = s.time; for (let i = 0; i < 100; i++) s.advance(100); expect(s.time).toBe(t);
  });
  it('six minutes unattended: everyone plays, venues overlap in time, nobody sits in two matches', () => {
    const s = new LocalSimulation('busy', 'ja', translate); let together = 0; const played = new Set<string>();
    while (s.time < 360_000) { s.advance(100); if (s.time % 1000) continue; const live = s.snapshot().matches.filter((m) => m.phase !== 'finished' && m.phase !== 'void'), seats = live.flatMap((m) => m.players.map((p) => p.agentId)); expect(new Set(seats).size).toBe(seats.length); live.filter((m) => m.phase !== 'lobby').forEach((m) => m.players.forEach((p) => played.add(p.agentId))); together = Math.max(together, live.filter((m) => m.phase !== 'lobby').length); }
    expect(played.size).toBe(8); expect(together).toBeGreaterThanOrEqual(2); expect(s.snapshot().agents.every((a) => a.provenance === 'LOCAL_SIMULATION')).toBe(true);
  });
});
describe('what a spectator is shown', () => {
  const m = (id: string, phase: string, finishedAt?: number) => ({ id, mode: 'creation_race', phase, createdAt: 0, finishedAt, players: [] }) as unknown as SpectatorMatch;
  it('keeps a finished result long enough to read, then follows the next match; others stay reachable', () => {
    const list = [m('a', 'finished', 1000), m('b', 'design'), m('c', 'lobby')]; expect(pickMatch(list, 'creation_race', 2000, 'a')!.id).toBe('a'); expect(alsoOn(list, list[0]!, 2000).map((x) => x.id)).toEqual(['b']);
    expect(pickMatch(list, 'creation_race', 1001 + RESULT_READ_MS, 'a')!.id).toBe('b'); expect(alsoOn(list, list[1]!, 20_000).map((x) => x.id)).toEqual(['a']); expect(pickMatch([list[0]!, list[2]!], 'creation_race', 50_000, 'a')!.id).toBe('a');
  });
  it('puts the games of the agent the visitor cares about first, and knows where everybody is needed', () => {
    const p = (agentId: string, free = false) => ({ agentId, status: 'active', ...(free ? { free } : {}) }), g = (id: string, phase: string, ...players: ReturnType<typeof p>[]) => ({ ...m(id, phase, phase === 'finished' ? 1000 : undefined), players }) as SpectatorMatch;
    const list = [g('x', 'showcase', p('c', true), p('d', true)), g('y', 'design', p('a', true), p('b')), g('z', 'answering', p('a')), g('w', 'finished', p('b'))];
    expect(pickMatch(list, 'creation_race', 2000)!.id).toBe('x'); expect(pickMatch(list.slice(0, 2), 'creation_race', 2000, null, 'a')!.id).toBe('y'); expect(pickMatch([list[0]!, list[3]!], 'creation_race', 20_000, null, 'b')!.id).toBe('x');
    expect(Object.fromEntries(engagedIn(list))).toEqual({ a: 'z', b: 'y' });
  });
});
describe('translations', () => {
  it('Japanese and English have the same keys and placeholders, and no empty text', () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(); expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) { expect(slots(ja[k]), k).toBe(slots(en[k])); expect(ja[k].trim(), k).not.toBe(''); }
  });
  it('unsupported languages fall back to English', () => { expect(pickLocale(['fr-FR', 'de'])).toBe('en'); expect(pickLocale(['fr', 'ja-JP'])).toBe('ja'); expect(pickLocale([])).toBe('en'); });
});
