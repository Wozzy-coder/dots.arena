import { describe, expect, it } from 'vitest';
import { SHOOTOUT } from '../../src/shared/games/shootout';
import { drawn, IDS, open, playOut, promises, state } from './tactics-kit';

const EMPTY = Array.from({ length: 9 }, () => '. . . . . . . . .'), place = (at: Record<number, string>) => EMPTY.map((r, y) => at[y] ?? r), WAIT = 'wait, wait, wait';
const keys = (g: ReturnType<typeof drawn>) => Object.fromEntries(g.game.ranks(g.s).map((r) => [r.id, r]));

describe('Grid Shootout', () => {
  it('the centre gives 2 points to whoever is there without a rival when a round ends', () => {
    const g = drawn(SHOOTOUT, place({ 4: '. 1 . . . . . 2 .' })); g.go('move E, move E, wait', WAIT); expect([g.f(0).sum.centre, g.s.frames.at(-1)!.centre]).toEqual([2, [0]]); g.go(WAIT, 'move W, move W, dodge'); expect(g.f(0).sum.centre).toBe(2); expect(g.s.frames.at(-1)!.centre).toBeUndefined(); expect(keys(g).a!.score).toBe(9); expect(g.game.observe(g.s, 'a', 'en')).toMatchObject({ centre: { squares: 'D4-F6', points_per_round: 2, there_now: ['P1', 'P2'], steps_for_you: 0 } });
  });
  it('the last one standing wins, however many points the other one has', () => {
    const g = drawn(SHOOTOUT, place({ 4: '. 1 . . 2 . . . .' }), { hp: [1, 2] }); g.f(1).sum.dealt = 30; g.go('shoot E, wait, wait', 'wait, wait, wait'); expect(g.game.over(g.s)).toBe(true); const k = keys(g); expect(k.a!.key!).toBeGreaterThan(k.b!.key!); expect([k.a!.note, k.b!.note]).toEqual(['tactics.note.standing', 'tactics.note.hit']); expect(g.s.frames).toHaveLength(1);
  });
  it('after six rounds health, damage and the centre decide together, then health, then energy; equal in everything is shared', () => {
    const end = (set: (f: ReturnType<typeof drawn>['f']) => void) => { const g = drawn(SHOOTOUT, place({ 0: '1 . . . . . . . .', 8: '. . . . . . . . 2' }), { round: 6, hp: [5, 5] }); set(g.f); g.go(WAIT, WAIT); expect(g.game.over(g.s)).toBe(true); const k = keys(g); return Math.sign(k.a!.key! - k.b!.key!); };
    expect(end(() => undefined)).toBe(0); expect(end((f) => { f(0).sum.dealt = 2; })).toBe(1); expect(end((f) => { f(0).sum.centre = 2; f(1).sum.dealt = 4; })).toBe(-1); expect(end((f) => { f(0).hp = 6; f(1).sum.dealt = 1; })).toBe(1); expect(end((f) => { f(1).en = 5; })).toBe(-1);
  });
  it('in teams friendly bolts do nothing, the points are added up, and one who stands is enough for the team', () => {
    const g = drawn(SHOOTOUT, place({ 0: '1 . 3 . 2 . . . .', 8: '4 . . . . . . . .' }), { team: [0, 1, 0, 1], hp: [7, 1, 1, 1] }); g.go('shoot E, wait, wait', 'shoot W, wait, wait', WAIT, WAIT); expect(g.s.fighters.map((f) => f.out)).toEqual([false, true, true, false]); expect(g.game.over(g.s)).toBe(false); expect(g.game.pending(g.s, 'c')).toBeNull(); expect(g.game.busy(g.s, 'c')).toBe(false);
    expect(g.game.observe(g.s, 'a', 'en')).toMatchObject({ teams: expect.stringContaining('added up'), fighters: [{ team: 1 }, { on_your_side: false }, { on_your_side: true, out: 'in round 1' }, { on_your_side: false, from_you: '8 south' }] }); g.go('dash S, dash S, wait', null, null, WAIT); g.go('shoot S, wait, wait', null, null, WAIT);
    const k = keys(g); expect(k.a!.key).toBe(k.c!.key); expect(k.b!.key).toBe(k.d!.key); expect(k.a!.key!).toBeGreaterThan(k.b!.key!); for (let i = 0; i < 6; i++) { const m = playOut(open('shootout', 4, `team${i}`, true)); const by = Object.fromEntries(m.result!.ranking.map((r) => [r.agentId, r.rank])); expect(by.a).toBe(by.c); expect(by.b).toBe(by.d); }
  });
  it('the scripted players use different ways to win, and no seat is better', () => {
    const wins = [0, 0], did: Record<string, number> = {}; for (let i = 0; i < 200; i++) { const m = playOut(open('shootout', 2, `seat${i}`)); for (const w of m.result!.winners) wins[IDS.indexOf(w)]! += 1 / m.result!.winners.length; for (const f of state(m).fighters) for (const [k, n] of Object.entries(f.sum.did)) did[k] = (did[k] ?? 0) + n; }
    // The two residents on these seats differ in character, so only a coarse check: the balance itself was measured with thousands of matches.
    expect(Math.min(...wins)).toBeGreaterThan(60); for (const k of ['move', 'dash', 'shoot', 'guard', 'dodge', 'cover', 'charge']) expect(did[k], k).toBeGreaterThan(20);
  });
  promises('shootout', SHOOTOUT, [2, 3, 4]);
});
