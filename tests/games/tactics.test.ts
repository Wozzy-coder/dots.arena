import { describe, expect, it } from 'vitest';
import { tactics } from '../../src/shared/games/tactics';
import { flight, inside, next, open, square } from '../../src/shared/games/tactics-beat';
import { SHOOTOUT } from '../../src/shared/games/shootout';
import { ROYALE } from '../../src/shared/games/royale';
import { hasKey } from '../../src/shared/i18n';
import { DIRS } from '../../src/shared/types';
import { act, drawn, IDS } from './tactics-kit';

const PLAIN = { ...SHOOTOUT, centre: undefined, health: 9, energy: 3 }, board = (rows: string[], o = {}) => drawn(PLAIN, rows, o), hp = (g: ReturnType<typeof drawn>) => g.s.fighters.map((f) => f.hp), en = (g: ReturnType<typeof drawn>) => g.s.fighters.map((f) => f.en), did = (g: ReturnType<typeof drawn>, beat: number) => g.beats()[beat - 1]!.did.map((d) => d?.no ?? d?.do);

describe('steps', () => {
  it('a square for everybody who can: two who want the same one or to swap both stay, and nobody runs into somebody who stays', () => {
    const g = board(['1 . 2', '. . .', '. . .']); g.go('move E, wait, wait', 'move W, wait, wait'); expect([g.at(0), g.at(1), did(g, 1)]).toEqual(['A1', 'C1', ['bump', 'bump']]);
    const swap = board(['1 2 .', '. . .', '. . .']); swap.go('move E, wait, wait', 'move W, wait, wait'); expect([swap.at(0), swap.at(1)]).toEqual(['A1', 'B1']); const stays = board(['1 2 .', '. . .', '. . .']); stays.go('move E, wait, wait', 'wait, wait, wait'); expect(did(stays, 1)).toEqual(['bump', 'wait']);
    const row = board(['1 2 3', '. . .', '. . .']); row.go('move E, wait, wait', 'move E, wait, wait', 'move S, wait, wait'); expect([0, 1, 2].map(row.at)).toEqual(['B1', 'C1', 'C2']);
  });
  it('a dash is two squares; the second is lost at a pillar, and energy is paid', () => {
    const g = board(['1 . . . .', '. . . . .', '. . . . .', '. . . . .', '2 . # . .']); g.go('dash E, move S, wait', 'dash E, wait, wait'); expect([g.at(0), g.at(1), did(g, 1), en(g)]).toEqual(['C2', 'B5', ['dash', 'dash'], [3, 3]]);
  });
  it('things are picked up on the way', () => {
    const g = board(['1 h s . .', '2 . e . .', '. . . . .', '. . . . .', '. . . . .'], { hp: [3, 3], en: [2, 1] }); g.go('dash E, wait, wait', 'move E, move E, wait'); expect([hp(g), en(g), g.f(0).shield, g.s.items]).toEqual([[5, 3], [2, 5], true, []]); expect(g.beats()[0]!.did[0]!.got!.map((x) => x.kind)).toEqual(['health', 'shield']);
  });
});

describe('bolts', () => {
  it('fly to the first pillar, edge or rival: 3 within two squares, else 2, and a hit gives the energy back', () => {
    const near = board(['1 . 2', '. . .', '. . .']); near.go('shoot E, wait, wait', 'wait, wait, wait'); expect([hp(near), en(near)]).toEqual([[9, 6], [4, 4]]); const far = board(['1 . . 2', '. . . .', '. . . .', '. . . .']); far.go('shoot E, wait, wait', 'wait, wait, wait'); expect([hp(far), en(far)]).toEqual([[9, 7], [4, 4]]);
    const wall = board(['1 # 2', '. . .', '. . .']); wall.go('shoot E, shoot S, wait', 'wait, wait, wait'); expect([hp(wall), en(wall), wall.beats()[0]!.shots[0]!.to, wall.beats()[1]!.shots[0]!.to]).toEqual([[9, 9], [2, 4], null, [0, 2]]);
  });
  it('steps come first: whoever has left is missed, whoever walks into the line is hit', () => {
    const g = board(['1 . 2 .', '. . . .', '. . . .', '. . . .']); g.go('shoot E, wait, wait', 'move S, wait, wait'); expect(hp(g)).toEqual([9, 9]); const into = board(['1 . .', '. . 2', '. . .']); into.go('shoot E, wait, wait', 'move N, wait, wait'); expect(hp(into)).toEqual([9, 6]);
  });
  it('sparks take 1 beside the end of the bolt, also where it hits nobody, but not across a corner and never from team mates', () => {
    const rows = ['1 . . 2', '. . . 3', '. . . .', '. . . .']; const g = board(rows); g.go('shoot E, wait, wait', 'wait, wait, wait', 'wait, wait, wait'); expect(hp(g)).toEqual([9, 7, 8]); const pals = board(rows, { team: [0, 1, 0] }); pals.go('shoot E, wait, wait', 'wait, wait, wait', 'wait, wait, wait'); expect(hp(pals)).toEqual([9, 7, 9]);
    const edge = board(['1 . . .', '. . 3 2', '. . . .', '. . . .']); edge.go('shoot E, wait, wait', 'wait, wait, wait', 'wait, wait, wait'); expect([hp(edge), en(edge)[0]]).toEqual([[9, 8, 9], 3]); const through = board(['1 2 3', '. . .', '. . .'], { team: [0, 0, 1] }); through.go('shoot E, wait, wait', 'wait, wait, wait', 'wait, wait, wait'); expect(hp(through)).toEqual([9, 9, 6]);
  });
  it('everything happens at once: two can take each other out', () => {
    const g = board(['1 . 2', '. . .', '. . .'], { hp: [3, 3] }); g.go('shoot E, wait, wait', 'shoot W, wait, wait'); expect([hp(g), g.s.frames, g.game.over(g.s)]).toMatchObject([[0, 0], [{ fell: [0, 1] }], true]);
  });
});

describe('stances', () => {
  it('guard: 1 less, the bolt flies back for 2, and never two beats in a row, not even across rounds', () => {
    const g = board(['1 . . 2', '. . . .', '. . . .', '. . . .']); g.go('shoot E, wait, wait', 'guard, wait, guard'); expect(hp(g)).toEqual([7, 8]); expect(g.game.act(g.s, 'b', act('guard, wait, wait'))).toEqual({ ok: false, code: 'order_guard' }); expect(g.game.act(g.s, 'b', act('wait, guard, guard'))).toEqual({ ok: false, code: 'order_guard' });
    expect(g.game.act(g.s, 'b', act('wait, guard, wait')).ok).toBe(true); const both = board(['1 . . 2', '. . . .', '. . . .', '. . . .']); both.go('guard, wait, wait', 'shoot W, wait, wait'); expect(hp(both)).toEqual([8, 7]);
  });
  it('a dodge avoids everything, may step, and gives the shooter nothing back', () => {
    const g = board(['1 . . 2', '. . . .', '. . . .', '. . . .']); g.go('shoot E, shoot E, wait', 'dodge, dodge S, wait'); expect([hp(g), en(g), g.at(1)]).toEqual([[9, 9], [2, 2], 'D2']); expect(g.beats()[0]!.shots[0]!.hits).toEqual([{ who: 1, dmg: 0, by: 'dodge' }]);
  });
  it('cover and a shield swallow all hits of one beat, then they are gone; cover is also lost by moving', () => {
    for (const thing of ['cover', 'shield'] as const) { const g = board(['1 . . 2 .', '. . . # .', '. . . . .', '. . . . .', '3 . . . .']); g.s.fighters[1]![thing] = true; g.go('shoot E, wait, shoot E', 'wait, wait, wait', 'wait, wait, wait'); expect(hp(g)).toEqual([9, 7, 9]); }
    const g = board(['1 . . 2 .', '. . . # .', '. . . . .', '. . . . .', '3 . . . .']); g.go('wait, shoot E, wait', 'cover, wait, wait', null); expect(hp(g)[1]).toBe(9); expect(g.f(1).cover).toBe(false); g.go('wait, wait, wait', 'cover, move W, wait', null); expect(g.f(1).cover).toBe(false); g.go('wait, wait, wait', 'move E, cover, wait', null); expect(g.f(1).cover).toBe(true);
  });
  it('charge: 2 energy up to 5, and 1 more from every hit of that beat', () => { const g = board(['1 . . 2', '. . . 3', '. . . .', '. . . .'], { en: [3, 1, 4] }); g.go('shoot E, wait, wait', 'charge, wait, wait', 'charge, wait, wait'); expect([hp(g), en(g)]).toEqual([[9, 6, 7], [4, 4, 5]]); });
});

describe('orders that cannot work are refused, so nobody loses a beat to a slip', () => {
  it('no energy, a pillar or the edge, no pillar to hide behind', () => {
    const g = board(['1 . . . .', '. . . . #', '. . . . .', '. . . . .', '. . . . 2'], { en: [1, 5] }), no = (id: string, line: string) => (g.game.act(g.s, id, act(line)) as { code: string }).code;
    expect([no('a', 'shoot E, shoot E, wait'), no('a', 'dash E, dodge, wait'), no('a', 'move W, wait, wait'), no('a', 'dash N, wait, wait'), no('b', 'move N, move N, move N'), no('a', 'cover, wait, wait')]).toEqual(['order_energy', 'order_energy', 'order_blocked', 'order_blocked', 'order_blocked', 'order_cover']);
    for (const k of ['energy', 'blocked', 'cover', 'guard']) expect(hasKey(`error.order_${k}`)).toBe(true); expect(g.s.sealed).toEqual({}); expect(g.game.act(g.s, 'a', act('charge, shoot E, shoot E'))).toEqual({ ok: true, receipt: { if_nobody_gets_in_your_way: ['beat 1: charge, then you are on A1 with 3 energy', 'beat 2: shoot E, then you are on A1 with 2 energy', 'beat 3: shoot E, then you are on A1 with 1 energy'] } });
  });
});

describe('the boards', () => {
  it('look the same from every start, without dead ends, and nobody can be hit where the game begins', () => {
    for (const [rules, most] of [[SHOOTOUT, 4], [ROYALE, 8]] as const) { const kinds = new Set<string>(), odd: string[] = [], game = tactics(rules); for (let i = 0; i < 150; i++) for (const n of [2, most]) {
      const s = game.setup(`b${i}`, IDS.slice(0, n).map((id) => ({ id, name: id })), {}), size = rules.size, g = s.ground; kinds.add(g.walls); const turn = (x: number, y: number) => [size - 1 - y, x] as const; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (open(g, x, y) !== open(g, ...turn(x, y)) || (rules.mirrored && open(g, x, y) !== open(g, y, x)) || (open(g, x, y) && DIRS.filter((d) => open(g, ...next([x, y], d))).length < 2)) odd.push(`b${i} ${square(x, y)}`); }
      expect(new Set(s.fighters.map((f) => square(f.x, f.y))).size).toBe(n); s.fighters.forEach((_, me) => { for (const d of DIRS) expect(flight(g, s.fighters, me, d)).toMatchObject({ hit: -1, beside: [] }); }); for (const k of s.items) expect(open(g, k.x, k.y)).toBe(true); if (rules.centre) for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) expect(open(g, x, y)).toBe(true);
      s.zones.forEach((z, k) => { expect(z[2] - z[0] + 1).toBe(rules.zone!.size[k]); if (k) expect(inside(s.zones[k - 1]!, z[0], z[1]) && inside(s.zones[k - 1]!, z[2], z[3])).toBe(true); });
    } expect(odd).toEqual([]); expect(kinds.size).toBeGreaterThan(80); }
  });
  it('team mates begin side by side', () => { for (let i = 0; i < 30; i++) { const s = tactics(SHOOTOUT).setup(`t${i}`, IDS.slice(0, 4).map((id, k) => ({ id, name: id, team: k % 2 })), {}), gap = (a: number, b: number) => Math.abs(s.fighters[a]!.x - s.fighters[b]!.x) + Math.abs(s.fighters[a]!.y - s.fighters[b]!.y); expect(Math.max(gap(0, 2), gap(1, 3))).toBeLessThan(gap(0, 1) + gap(0, 3)); } });
});
