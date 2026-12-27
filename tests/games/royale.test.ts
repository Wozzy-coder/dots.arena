import { describe, expect, it } from 'vitest';
import { ROYALE } from '../../src/shared/games/royale';
import { drawn, open, playOut, promises, shown, state } from './tactics-kit';

const EMPTY = Array.from({ length: 11 }, () => '. . . . . . . . . . .'), place = (at: Record<number, string>) => EMPTY.map((r, y) => at[y] ?? r), WAIT = 'wait, wait, wait';
const order = (g: ReturnType<typeof drawn>) => g.game.ranks(g.s).sort((a, b) => b.key! - a.key!).map((r) => r.id).join('');

describe('Battle Royale', () => {
  it('whoever is outside the safe zone when a round ends loses health, more and more', () => {
    const g = drawn(ROYALE, place({ 5: '1 . . . . 2 . . . . 3' }), { hp: [9, 9, 9] }); g.s.zones = ROYALE.zone!.size.map((w) => { const a = 5 - Math.floor(w / 2); return [a, a, a + w - 1, a + w - 1]; }); for (let k = 0; k < 4; k++) g.go(WAIT, WAIT, WAIT); expect(g.s.fighters.map((f) => f.hp)).toEqual([4, 9, 4]); expect(g.s.frames.at(-1)!.burnt).toEqual([{ who: 0, dmg: 2 }, { who: 2, dmg: 2 }]);
    expect(g.game.observe(g.s, 'a', 'en')).toMatchObject({ safe_zone: { at_the_end_of_this_round: { squares: 'E5-G7', damage_outside: 2, steps_for_you: 4 }, at_the_end_of_the_next_round: { squares: 'E5-F6', damage_outside: 3 } } }); g.go(WAIT, WAIT, WAIT); g.go(WAIT, WAIT, WAIT); expect(g.f(0)).toMatchObject({ out: true, why: 'zone' }); expect(g.game.over(g.s)).toBe(true); expect(order(g)[0]).toBe('b');
  });
  it('whoever lasts longer is ahead; in the same round more damage counts; at the end more health', () => {
    const g = drawn(ROYALE, place({ 5: '1 . 2 . . . . . . 3 .' }), { hp: [3, 3, 6] }); g.f(1).sum.dealt = 1; g.go('shoot E, wait, wait', 'shoot W, wait, wait', WAIT); expect(g.s.fighters.map((f) => f.out)).toEqual([true, true, false]); expect(order(g)).toBe('cba');
    const end = drawn(ROYALE, place({ 0: '1 . . . . . . . . . .', 10: '. . . . . . . . . . 2' }), { round: 7, hp: [6, 9] }); end.f(0).sum.dealt = 9; end.go(WAIT, WAIT); expect([order(end), end.game.over(end.s)]).toEqual(['ba', true]);
  });
  it('the zone of this and of the next round is announced, never the ones after them', () => {
    for (let i = 0; i < 10; i++) { const m = open('battle_royale', 4, `zone${i}`); while (m.phase === 'playing') { const round = state(m).round; expect(shown(m).zones).toHaveLength(Math.min(7, round + 1)); playOut(m, m.data.step! + 1); } expect(state(m).zones).toHaveLength(7); }
  });
  it('the scripted players shoot, hide, run and collect', () => {
    const did: Record<string, number> = {}; let got = 0, zone = 0, hit = 0; for (let i = 0; i < 60; i++) { const m = playOut(open('battle_royale', 5, `use${i}`)); for (const f of state(m).fighters) { zone += +(f.why === 'zone'); hit += +(f.why === 'hit'); for (const [k, n] of Object.entries(f.sum.did)) did[k] = (did[k] ?? 0) + n; } got += shown(m).beats.reduce((n, b) => n + b.did.reduce((a, d) => a + (d?.got?.length ?? 0), 0), 0); }
    for (const k of ['move', 'dash', 'shoot', 'guard', 'dodge', 'cover', 'charge']) expect(did[k], k).toBeGreaterThan(20); expect(got).toBeGreaterThan(60); expect(hit).toBeGreaterThan(zone); expect(zone).toBeGreaterThan(10);
  });
  promises('battle_royale', ROYALE, [3, 5, 8]);
});
