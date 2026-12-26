import { describe, expect, it } from 'vitest';
import { bracketOrder, decide, firstRound, forfeit, groupSizes, knockoutPlaces, knockoutRounds, leagueRounds, leagueSchedule, nextRound, pointsOf, seeding, shareOut, splitPurse, standings, winnerOf, type Ending, type Meeting, type Showing } from '../src/shared/bracket';
import { TOURNAMENT_COINS } from '../src/shared/economy';
import { createRng } from '../src/shared/rng';

const range = (n: number) => Array.from({ length: n }, (_, i) => i), ALL = range(15).map((i) => i + 2), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
const duel = (a = 0, b = 1, games = 1): Meeting => ({ sides: [a, b], games: range(games).map((i) => `m${i}`) }), did = (place: number | null): Showing => ({ acted: true, place }), GONE: Showing = { acted: false, place: null };
/** Plays a whole knockout; `play` decides every meeting of two. */
function knockout(n: number, play: (m: Meeting, round: number) => Ending) {
  const rounds: Meeting[][] = [firstRound(n)];
  for (let r = 0; ; r++) { rounds[r] = rounds[r]!.map((m) => (m.how ? m : { ...m, ...play(m, r) })); if (rounds[r]!.length === 1) return rounds; rounds.push(nextRound(rounds[r]!)); }
}
const better = (m: Meeting): Ending => ({ how: 'played', places: m.sides.map((s) => (s === Math.min(...m.sides) ? 1 : 2)) });

describe('seeding', () => {
  it('puts the best rating first, and those without one last in the order of entry', () => { expect(seeding([1000, null, 1200, null, 1100])).toEqual([2, 4, 0, 1, 3]); expect(seeding([null, null])).toEqual([0, 1]); expect(seeding([900, 900, 950])).toEqual([2, 0, 1]); expect(seeding([])).toEqual([]); });
  it('keeps the best two apart until the final', () => {
    expect(bracketOrder(2)).toEqual([0, 1]); expect(bracketOrder(4)).toEqual([0, 3, 1, 2]); expect(bracketOrder(8)).toEqual([0, 7, 3, 4, 1, 6, 2, 5]);
    for (const size of [2, 4, 8, 16]) { const o = bracketOrder(size); expect([...o].sort((a, b) => a - b)).toEqual(range(size)); expect(o.indexOf(0) < size / 2).toBe(true); expect(o.indexOf(1) >= size / 2).toBe(true); for (let i = 0; i < size; i += 2) expect(o[i]! + o[i + 1]!).toBe(size - 1); }
  });
});

describe('knockout', () => {
  it('needs as many rounds as it takes to halve the field', () => { expect(ALL.map(knockoutRounds)).toEqual([1, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4]); });
  it.each(ALL)('with %i entrants: everybody has exactly one place in the first round, and only the best have a bye', (n) => {
    const first = firstRound(n), size = 2 ** knockoutRounds(n), byes = first.filter((m) => m.how === 'bye'); expect(first).toHaveLength(size / 2); expect(first.flatMap((m) => m.sides).sort((a, b) => a - b)).toEqual(range(n));
    expect(byes.map((m) => m.sides[0]!).sort((a, b) => a - b)).toEqual(range(size - n)); for (const m of byes) expect(winnerOf(m)).toBe(m.sides[0]);
  });
  it.each(ALL)('with %i entrants: when the better one always wins, everybody ends up where the seeds say', (n) => {
    const rounds = knockout(n, better), place = knockoutPlaces(n, rounds); expect(rounds).toHaveLength(knockoutRounds(n)); expect(rounds.flat().filter((m) => m.how === 'played')).toHaveLength(n - 1);
    expect(place).toEqual(range(n).map((s) => (s === 0 ? 1 : 2 ** Math.floor(Math.log2(s)) + 1))); expect(rounds.at(-1)![0]!.sides).toEqual([0, 1]);
  });
  it.each(ALL)('with %i entrants: any results lead to one winner, and nobody plays on after a defeat', (n) => {
    for (const seed of range(12)) {
      const rng = createRng(`knockout/${n}/${seed}`), rounds = knockout(n, (m) => { const w = rng.int(2); return { how: rng.next() < 0.3 ? 'default' : 'played', places: m.sides.map((_, i) => (i === w ? 1 : 2)) }; }), place = knockoutPlaces(n, rounds);
      expect(place.filter((p) => p === 1)).toHaveLength(1); expect(place.filter((p) => p === 2)).toHaveLength(1); expect(place.filter((p) => p === 3)).toHaveLength(n > 3 ? 2 : n - 2);
      const out = new Set<number>(); for (const ms of rounds) { for (const m of ms) for (const s of m.sides) expect(out.has(s)).toBe(false); for (const m of ms) for (const s of m.sides) if (s !== winnerOf(m)) out.add(s); } expect(out.size).toBe(n - 1);
    }
  });
  it('goes on when nobody comes to a match: the next opponent has nobody to play against', () => {
    const rounds = knockout(8, (m, r) => (r === 0 && m.sides.includes(3) ? forfeit([false, false]) : better(m))); expect(rounds[1]![0]).toMatchObject({ sides: [0], how: 'bye' }); expect(rounds[2]![0]!.sides).toEqual([0, 1]); expect(knockoutPlaces(8, rounds)).toEqual([1, 2, 3, 5, 5, 5, 5, 5]);
  });
  it('has no champion when nobody comes to the final, or at all', () => {
    const final = knockout(4, (m, r) => (r === 1 ? forfeit([false, false]) : better(m))); expect(knockoutPlaces(4, final)).toEqual([2, 2, 3, 3]); expect(winnerOf(final[1]![0]!)).toBeNull();
    for (const n of ALL) { const none = knockout(n, () => forfeit([false, false])), place = knockoutPlaces(n, none), size = 2 ** knockoutRounds(n); expect(none).toHaveLength(knockoutRounds(n)); if (size === n) { expect(none.at(-1)![0]).toMatchObject({ sides: n === 2 ? [0, 1] : [], how: 'empty' }); expect(place).not.toContain(1); } }
  });
});

describe('a match of a knockout', () => {
  const d = (a: Showing, b: Showing, games = 1, sides: [number, number] = [2, 5]) => decide(duel(...sides, games), [a, b], 'knockout');
  it('is won on the field', () => { expect(d(did(1), did(2))).toEqual({ how: 'played', places: [1, 2] }); expect(d(did(2), did(1))).toEqual({ how: 'played', places: [2, 1] }); expect(d(did(null), did(1))).toEqual({ how: 'played', places: [null, 1] }); expect(d(did(2), did(null))).toEqual({ how: 'played', places: [1, null] }); });
  it('is won by default when the other made no move', () => { expect(d(did(1), GONE)).toEqual({ how: 'default', places: [1, null] }); expect(d(GONE, did(null))).toEqual({ how: 'default', places: [null, 1] }); expect(d({ acted: false, place: 1 }, did(2))).toEqual({ how: 'default', places: [null, 1] }); });
  it('has no winner when nobody made a move', () => { expect(d(GONE, GONE)).toEqual({ how: 'empty', places: [null, null] }); expect(d(GONE, GONE, 2)).toEqual({ how: 'empty', places: [null, null] }); });
  it('is played again once after a draw, and then the better seed goes on', () => {
    for (const draw of [[did(1), did(1)], [did(null), did(null)]] as const) { expect(d(...draw)).toBeNull(); expect(d(...draw, 2)).toEqual({ how: 'seed', places: [1, 2] }); expect(d(...draw, 2, [6, 1])).toEqual({ how: 'seed', places: [2, 1] }); }
    expect(d(did(2), did(1), 2)).toEqual({ how: 'played', places: [2, 1] }); expect(d(did(1), GONE, 2)).toEqual({ how: 'default', places: [1, null] });
  });
});

describe('groups of a league', () => {
  it('are as few and as equal as possible, and somebody sits out only when the game leaves no other way', () => {
    expect(groupSizes(5, 2, 4)).toEqual({ sizes: [3, 2], rest: 0 }); expect(groupSizes(16, 2, 6)).toEqual({ sizes: [6, 5, 5], rest: 0 }); expect(groupSizes(5, 2, 2)).toEqual({ sizes: [2, 2], rest: 1 }); expect(groupSizes(9, 5, 8)).toEqual({ sizes: [8], rest: 1 }); expect(groupSizes(4, 5, 8)).toEqual({ sizes: [], rest: 4 });
    for (const [min, max] of [[2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [3, 8], [5, 8]] as const) for (let n = min; n <= 16; n++) { const { sizes, rest } = groupSizes(n, min, max); expect(sum(sizes) + rest).toBe(n); expect(Math.min(...sizes)).toBeGreaterThanOrEqual(min); expect(Math.max(...sizes)).toBeLessThanOrEqual(max); expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1); if (rest) expect([[2, 2], [5, 8]]).toContainEqual([min, max]); }
  });
  it.each(ALL)('with %i entrants in a game for two: nobody meets the same opponent twice, and byes are spread evenly', (n) => {
    const plan = leagueSchedule(n, 2, 2), met = new Set<string>(), byes = Array<number>(n).fill(0); expect(plan).toHaveLength(leagueRounds(n, 2));
    for (const ms of plan) { expect(ms.flatMap((m) => m.sides).sort((a, b) => a - b)).toEqual(range(n)); expect(ms.filter((m) => m.how === 'bye')).toHaveLength(n % 2); for (const m of ms) if (m.sides.length === 2) { const k = m.sides.join('-'); if (n > 2) expect(met.has(k), k).toBe(false); met.add(k); } else byes[m.sides[0]!]!++; }
    expect(Math.max(...byes)).toBeLessThanOrEqual(1); if (n % 2) expect(byes.lastIndexOf(0)).toBeLessThan(n - plan.length); // the lowest seeds sit out first
    if (n > 2 && n <= 6) expect(met.size).toBe((n * (n - 1)) / 2); if (n % 2 === 0) expect(plan.at(-1)![0]!.sides).toEqual([0, 1]); // the best two meet last
  });
  it('mixes everybody in larger groups, so that few meet again and again', () => {
    for (const [min, max] of [[2, 3], [2, 4], [2, 5], [2, 6], [3, 8], [5, 8]] as const) for (let n = Math.max(3, min); n <= 16; n++) {
      const plan = leagueSchedule(n, min, max), met = range(n).map(() => Array<number>(n).fill(0)), { sizes } = groupSizes(n, min, max); expect(plan).toHaveLength(3); expect(leagueSchedule(n, min, max)).toEqual(plan);
      for (const ms of plan) { expect(ms.flatMap((m) => m.sides).sort((a, b) => a - b)).toEqual(range(n)); for (const m of ms) for (const a of m.sides) for (const b of m.sides) if (a !== b) met[a]![b]!++; }
      if (sizes.length === 1) continue; expect(Math.max(...met.flat()), `${n} in groups of ${max}`).toBeLessThanOrEqual(sizes.length > 2 ? 2 : 3);
    }
    const four = leagueSchedule(16, 2, 4), met = range(16).map(() => new Set<number>()); for (const m of four.flat()) for (const a of m.sides) for (const b of m.sides) if (a !== b) met[a]!.add(b); expect(Math.min(...met.map((x) => x.size))).toBeGreaterThanOrEqual(8); // of nine possible
  });
  it('are about equally strong in the first round', () => { for (const n of [8, 12, 16]) { const avg = leagueSchedule(n, 2, 4)[0]!.map((m) => sum(m.sides) / m.sides.length); expect(Math.max(...avg) - Math.min(...avg)).toBeLessThanOrEqual(1); } });
});

describe('points', () => {
  const p = (how: Meeting['how'], ...places: (number | null)[]) => pointsOf({ sides: range(places.length), games: ['m'], how, places });
  it('go by place, and nobody gets any for a match that was not finished', () => { expect(p('played', 1, 2)).toEqual([5, 3]); expect(p('played', 2, 1, 4, 3)).toEqual([3, 5, 1, 2]); expect(p('played', 1, 2, 3, 4, 5, 6)).toEqual([5, 3, 2, 1, 1, 1]); expect(p('played', 1, null, null)).toEqual([5, 0, 0]); expect(pointsOf(duel())).toEqual([0, 0]); });
  it('of a shared place are shared', () => { expect(p('played', 1, 1)).toEqual([4, 4]); expect(p('played', 1, 1, 3)).toEqual([4, 4, 2]); expect(p('played', 1, 2, 2)).toEqual([5, 2, 2]); expect(p('shared', 1, 1, 1)).toEqual([3, 3, 3]); });
  it('by default: whoever came gets them', () => { expect(p('default', 1, null)).toEqual([5, 0]); expect(p('default', 1, 1, null)).toEqual([4, 4, 0]); expect(p('bye', 1)).toEqual([5]); expect(p('empty', null, null)).toEqual([0, 0]); });
  const d = (...show: Showing[]) => decide({ sides: range(show.length), games: ['m'] }, show, 'league');
  it('are decided at once, also after a draw or without judges', () => {
    expect(d(did(1), did(1), did(3))).toEqual({ how: 'played', places: [1, 1, 3] }); expect(d(did(null), did(null))).toEqual({ how: 'shared', places: [1, 1] }); expect(d(did(null), did(null), GONE)).toEqual({ how: 'shared', places: [1, 1, null] });
    expect(d(did(2), GONE, did(3))).toEqual({ how: 'played', places: [1, null, 2] }); expect(d(GONE, did(null), GONE)).toEqual({ how: 'default', places: [null, 1, null] }); expect(d(GONE, GONE, GONE)).toEqual({ how: 'empty', places: [null, null, null] });
  });
});

describe('the table of a league', () => {
  const played = (a: number, b: number, pa: number | null = 1, pb: number | null = 2): Meeting => ({ sides: [a, b], games: ['m'], how: 'played', places: [pa, pb] });
  const table = (n: number, rounds: Meeting[][]) => standings(n, rounds).map((r) => [r.seed, r.place, r.points, r.wins]);
  it('counts points first, and among equal points the wins', () => {
    expect(table(3, [[played(0, 1)], [played(0, 2)], [played(1, 2)]])).toEqual([[0, 1, 10, 2], [1, 2, 8, 1], [2, 3, 6, 0]]);
    // 2 has one win and a match that was not finished, 1 has a shared place and a point: five points each.
    expect(table(3, [[played(2, 0, 1, null)], [{ sides: [0, 1], games: ['m'], how: 'played', places: [1, 1] }], [{ sides: [1, 2], games: ['m'], how: 'played', places: [4, null] }]])).toEqual([[2, 1, 5, 1], [1, 2, 5, 0], [0, 3, 4, 0]]);
  });
  it('decides between two who are level by their direct meeting', () => {
    expect(table(2, [[played(1, 0)], [played(0, 1)], [played(1, 0)]])).toEqual([[1, 1, 13, 2], [0, 2, 11, 1]]);
    expect(table(4, [[played(2, 1), played(0, 3)], [played(0, 2), played(1, 3)], [played(0, 1), played(3, 2)]])).toEqual([[0, 1, 15, 3], [1, 2, 11, 1], [2, 2, 11, 1], [3, 2, 11, 1]]); // three who have beaten each other in a circle
    expect(table(4, [[played(2, 1), played(0, 3)], [played(0, 2), played(1, 3)]])).toEqual([[0, 1, 10, 2], [2, 2, 8, 1], [1, 3, 8, 1], [3, 4, 6, 0]]);
  });
  it('lets them share a place when nothing separates them', () => {
    expect(table(2, [[played(0, 1, 1, 1)]])).toEqual([[0, 1, 4, 0], [1, 1, 4, 0]]); expect(table(3, [[played(0, 1, 1, 1), { sides: [2], games: [], how: 'bye', places: [1] }]])).toEqual([[2, 1, 5, 0], [0, 2, 4, 0], [1, 2, 4, 0]]);
    expect(table(3, [[played(0, 1)], [played(1, 2)], [played(2, 0)]])).toEqual([[0, 1, 8, 1], [1, 1, 8, 1], [2, 1, 8, 1]]);
  });
  it('gives no place to whoever has left', () => { const t = standings(3, [[played(0, 1)], [played(0, 2)], [played(1, 2)]], [0]); expect(t.map((r) => [r.seed, r.place])).toEqual([[1, 1], [2, 2], [0, null]]); });
  it('is complete for every size and any results', () => {
    for (const n of ALL) for (const max of [2, 4]) { const rng = createRng(`league/${n}/${max}`), rounds = leagueSchedule(n, 2, max).map((ms) => ms.map((m): Meeting => (m.how ? m : { ...m, ...decide({ ...m, games: ['m'] }, m.sides.map(() => ({ acted: rng.next() < 0.85, place: rng.next() < 0.1 ? null : 1 + rng.int(3) })), 'league')! }))), t = standings(n, rounds);
      expect(t.map((r) => r.seed).sort((a, b) => a - b)).toEqual(range(n)); expect(t[0]!.place).toBe(1); for (let i = 1; i < n; i++) { expect(t[i]!.points).toBeLessThanOrEqual(t[i - 1]!.points); expect([t[i - 1]!.place, i + 1]).toContain(t[i]!.place); } }
  });
});

describe('prizes', () => {
  it('of a purse add up to all of it', () => { expect(splitPurse(400, 8)).toEqual([...TOURNAMENT_COINS]); expect(splitPurse(100, 8)).toEqual([51, 25, 12, 12]); expect(splitPurse(3, 4)).toEqual([3, 0, 0, 0]); expect(splitPurse(77, 2)).toEqual([77]); for (let x = 1; x < 600; x++) expect(sum(splitPurse(x, 16))).toBe(x); });
  it('go by place, and a shared place shares them', () => {
    const P = [200, 100, 50, 50]; expect(shareOut(P, [1, 2, 3, 3, 5, 5])).toEqual([200, 100, 50, 50, 0, 0]); expect(shareOut(P, [2, 1, 3])).toEqual([100, 200, 50]); expect(shareOut(P, [1, 1, 3, 4])).toEqual([150, 150, 50, 50]); expect(shareOut(P, [1, 1, 1, 4])).toEqual([116, 116, 116, 50]); expect(shareOut([90], [1, 2])).toEqual([90, 0]);
    expect(shareOut(P, [2, 2, 3, 3])).toEqual([75, 75, 25, 25]); expect(shareOut(P, [null, 1, 2, null])).toEqual([0, 200, 100, 0]); expect(shareOut(P, [])).toEqual([]);
  });
  it('never pay out more than there is', () => { for (let i = 0; i < 300; i++) { const rng = createRng(`prizes/${i}`), n = 2 + rng.int(15), total = 1 + rng.int(500), prizes = splitPurse(total, n), places = range(n).map(() => (rng.next() < 0.2 ? null : 1 + rng.int(6))); expect(sum(shareOut(prizes, places))).toBeLessThanOrEqual(total); } });
});
