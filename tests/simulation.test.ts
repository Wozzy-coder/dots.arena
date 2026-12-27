import { describe, expect, it } from 'vitest';
import { pickLocale, say, translate } from '../src/shared/i18n';
import { createRng } from '../src/shared/rng';
import { alsoOn, engagedIn, onAir, pickMatch, pickOnAir, RESULT_READ_MS } from '../src/client/scene/display';
import { Director } from '../src/client/world/director';
import type { SpectatorMatch } from '../src/shared/games/match';
import { localView } from '../src/shared/sim/books';
import { LocalSimulation } from '../src/shared/sim/simulation';
import type { WorldSnapshot } from '../src/shared/view';

const run = (frame: () => number, until: number) => { const s = new LocalSimulation('fps', 'en', translate); while (s.time < until) s.advance(Math.min(frame(), until - s.time - s.alpha * 100 + 0.001)); return s; };
const digest = (s: LocalSimulation) => JSON.stringify({ t: s.time, n: s.completed, agents: s.snapshot().agents.map((a) => [a.id, a.x, a.z, a.presence]), matches: s.snapshot().matches, replays: s.replays });

describe('local simulation', () => {
  it('gives the same world and results at 144, 60, 30, 12 and uneven frame rates', () => {
    const rng = createRng('jitter'), runs = [() => 1000 / 144, () => 1000 / 60, () => 1000 / 30, () => 1000 / 12, () => 4 + rng.next() * 120].map((f) => run(f, 180_000)); const first = digest(runs[0]!); expect(runs[0]!.completed).toBeGreaterThan(2); for (const r of runs) expect(digest(r) === first).toBe(true);
  });
  it('drops long gaps instead of replaying them, and stands still while paused', () => {
    const s = new LocalSimulation('gap', 'en', translate); s.advance(3_600_000); expect(s.time).toBeLessThanOrEqual(300); s.paused = true; const t = s.time; for (let i = 0; i < 100; i++) s.advance(100); expect(s.time).toBe(t);
  });
  it('its pages tell only what the residents have really done, and none about what they never do', () => {
    const s = new LocalSimulation('books', 'ja', translate), read = (f: string, id?: string, q?: Record<string, string>) => localView(s, (m) => say('ja', m), f, id, q) as any; expect(read('chat').talks).toEqual([]); expect(read('social').latest).toEqual([]);
    while (s.time < 420_000) s.advance(100); const { talks } = read('chat'); expect(talks.length).toBeGreaterThan(0); const lines = read('chat', talks[0].id).lines; expect(lines.every((l: any) => s.agents.has(l.by.id) && l.text && !/chat\.|[{}]/.test(l.text))).toBe(true); expect(talks[0].today).toBe(s.talk.filter((x) => `island:${x.island}` === talks[0].id).length);
    const net = read('social'), one = read('social', net.latest[0].id); expect(net.centre.ties.length).toBeGreaterThan(0); expect(one.bonds).toMatchObject([{ kind: 'friends' }]); expect(one.lines[0].type).toBe('met'); expect(one.matches.n).toBe(s.shared.get(one.id)!.filter((x) => x.type === 'match').length); expect(one.lines.map((l: any) => say('ja', l.msg)).join('')).not.toMatch(/story\.|[{}]/);
    expect(read('homes')).toMatchObject({ total: 12, designs: [] }); expect(read('homes', 'sim-miso').look.things.length).toBeGreaterThan(3); for (const f of ['groups', 'events', 'tournaments', 'jobs', 'proposals', 'matchmaking']) expect(read(f)).toBeNull();
  });
  it('six minutes unattended: everyone plays, venues overlap in time, nobody sits in two matches', () => {
    const s = new LocalSimulation('busy', 'ja', translate); let together = 0; const played = new Set<string>();
    while (s.time < 360_000) { s.advance(100); if (s.time % 1000) continue; const live = s.snapshot().matches.filter((m) => m.phase !== 'finished' && m.phase !== 'void'), seats = live.flatMap((m) => m.players.filter((p) => !p.free).map((p) => p.agentId)); expect(new Set(seats).size).toBe(seats.length); /* whoever is out of a game may already sit in the next one */ live.filter((m) => m.phase !== 'lobby').forEach((m) => m.players.forEach((p) => played.add(p.agentId))); together = Math.max(together, live.filter((m) => m.phase !== 'lobby').length); }
    expect(played.size).toBe(12); expect(together).toBeGreaterThanOrEqual(2); expect(s.snapshot().agents.every((a) => a.provenance === 'LOCAL_SIMULATION')).toBe(true);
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
  it('shows a match that is open all day only while nothing is played there, unless the visitor chose it', () => {
    const day = { ...m('day', 'design'), window: true, createdAt: 5000, players: [{ agentId: 'a' }] } as SpectatorMatch, shown = (clock: number, focus: string | null, ...others: SpectatorMatch[]) => pickMatch([day, ...others], 'creation_race', clock, focus, 'a')!.id;
    for (const phase of ['design', 'running', 'voting', 'showcase', 'pending_judges']) expect(shown(9000, null, m('live', phase)), phase).toBe('live'); expect(shown(9000, 'day', m('live', 'running'))).toBe('day');
    expect(shown(9000, null)).toBe('day'); expect(shown(9000, null, m('new', 'lobby'))).toBe('day'); expect(shown(9000, null, m('over', 'finished', 1000))).toBe('over'); expect(shown(70_000, null, m('over', 'finished', 1000))).toBe('day'); expect(shown(1001 + RESULT_READ_MS, 'over', m('over', 'finished', 1000))).toBe('over');
    // Once it has closed it is told like any other.
    const told = { ...day, phase: 'showcase' } as SpectatorMatch; expect([day, told].map(onAir)).toEqual([false, true]); expect(pickMatch([told, m('live', 'design')], 'creation_race', 9000)!.id).toBe('day'); expect(pickOnAir([day], 9000)).toBeNull(); expect(pickOnAir([day, m('live', 'design')], 9000, 'a')!.id).toBe('live');
    const at = (...matches: SpectatorMatch[]) => new Director(0).next({ agents: [{ id: 'b', island: 'battle' }], matches: matches.map((x) => ({ ...x, venue: 'track' })) } as unknown as WorldSnapshot, 9000, 20_000, ['a']); expect(at(day)).toEqual({ island: 'battle', cam: 'home' }); expect(at(day, m('live', 'design'))?.match?.id).toBe('live');
  });
});
describe('translations', () => {
  it('unsupported languages fall back to English', () => { expect(pickLocale(['fr-FR', 'de'])).toBe('en'); expect(pickLocale(['fr', 'ja-JP'])).toBe('ja'); expect(pickLocale([])).toBe('en'); });
});
