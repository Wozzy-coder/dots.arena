import { expect, it } from 'vitest';
import { review } from '../../src/server/coach';
import { partnerMove, PARTNERS, partnerSeat } from '../../src/server/partner';
import { replayLength } from '../../src/client/scene/display';
import { challengeFor, createMatch, isOver, join, leave, needs, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match } from '../../src/shared/games/match';
import { tactics, type Fighter, type Rules, type TacticsShow, type TacticsState } from '../../src/shared/games/tactics';
import { square, type Goods, type Item } from '../../src/shared/games/tactics-beat';
import { hasKey, translate } from '../../src/shared/i18n';
import { createRng } from '../../src/shared/rng';
import { plan, tacticsPolicy, tasteOf } from '../../src/shared/sim/policies/tactics';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { ORDERS, zAction, type Dir, type GameAction, type Locale, type Mode, type Order, type OrderKind } from '../../src/shared/types';

export const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], LOCALES: Locale[] = ['en', 'ja'], text = (x: unknown) => JSON.stringify(x);
/** "shoot N, guard, wait" */
export const orders = (line: string): Order[] => line.split(',').map((x) => { const [what, dir] = x.trim().split(' '); return { do: what as OrderKind, ...(dir ? { dir: dir as Dir } : {}) }; });
export const act = (line: string): GameAction => ({ type: 'battle_orders', orders: orders(line) });

/** A board drawn by hand: # pillar, 1 to 8 fighters, h e s things to pick up. Everything else is as at the start of a match. */
export function drawn(rules: Rules, rows: string[], o: { hp?: number[]; en?: number[]; team?: number[]; round?: number } = {}) {
  const cells = rows.flatMap((r, y) => r.split(' ').map((k, x) => ({ k, x, y }))), who = cells.filter((c) => /[1-8]/.test(c.k)).sort((a, b) => Number(a.k) - Number(b.k)), goods: Record<string, Goods> = { h: 'health', e: 'energy', s: 'shield' };
  const game = tactics(rules), s = game.setup('drawn', who.map((_, i) => ({ id: IDS[i]!, name: IDS[i]!.toUpperCase(), ...(o.team ? { team: o.team[i]! } : {}) })), {});
  s.ground = { size: rows.length, walls: cells.map((c) => (c.k === '#' ? '1' : '0')).join('') }; s.items = cells.flatMap((c): Item[] => (goods[c.k] ? [{ x: c.x, y: c.y, kind: goods[c.k]! }] : [])); s.laid = [...s.items]; s.round = o.round ?? 1;
  who.forEach((c, i) => Object.assign(s.fighters[i]!, { x: c.x, y: c.y, hp: o.hp?.[i] ?? rules.health, en: o.en?.[i] ?? rules.energy }));
  /** Everybody hands in a line of orders (null = nothing), then the round is resolved. */
  const go = (...lines: (string | null)[]) => { lines.forEach((l, i) => { if (l !== null) expect(game.act(s, IDS[i]!, act(l)), `${IDS[i]}: ${l}`).toMatchObject({ ok: true }); }); game.step(s, s.round * 60_000, []); return s; };
  return { game, s, go, at: (i: number) => square(s.fighters[i]!.x, s.fighters[i]!.y), beats: () => s.frames.filter((f) => f.round === s.round - 1), f: (i: number): Fighter => s.fighters[i]! };
}

export const seat = (id: string) => ({ agentId: id, name: `Name-${id}`, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
/** A match of `n` strangers that has just begun. */
export function open(mode: Mode, n: number, seed = 'seed-1', teams = false): Match {
  const m = createMatch({ id: 'm1', mode, seed, salt: 'salt', config: { ...ONLINE_CONFIG[mode], maxPlayers: n }, now: 0 });
  IDS.slice(0, n).forEach((id, i) => expect(join(m, { ...seat(id), ...(teams ? { team: i % 2 } : {}) }, 10).ok).toBe(true)); expect(m.phase).toBe('playing'); return m;
}
export const state = (m: Match) => m.data.game as TacticsState, shown = (m: Match) => spectatorView(m).game as TacticsShow;
export const hands = (m: Match, id: string, a: GameAction, wait = 1000) => submit(m, id, `o-${id}`, a, m.phaseStartedAt + wait);
/** What an agent gets, as plain JSON. */
export const told = (m: Match, id: string, l: Locale = 'en') => challengeFor(m, id, `o-${id}`, l) as unknown as Record<string, any>;
/** Who still owes orders. */
export const owing = (m: Match) => m.players.map((p) => p.agentId).filter((id) => m.phase === 'playing' && told(m, id).action_required);
/** What a scripted resident would do on this seat. */
export const scripted = (m: Match, id: string, i: number, l: Locale = 'en') => tacticsPolicy({ type: 'turn', mode: m.mode as 'shootout', want: 'battle_orders', view: told(m, id, l), locale: l }, RESIDENTS[i % RESIDENTS.length]!, createRng(`${m.seed}/${id}/${m.data.step}`));
/** The same with less thought: cheap enough for many matches. */
const hasty = (m: Match, id: string, i: number, l: Locale): GameAction => ({ type: 'battle_orders', orders: plan(told(m, id, l), { ...tasteOf(RESIDENTS[i % RESIDENTS.length]!), plans: 9, futures: 2 }, createRng(`${m.seed}/${id}/${m.data.step}`)) });
export function playOut(m: Match, until = 99, l: Locale = 'en', first = 0) {
  while (m.phase === 'playing' && m.data.step! < until) for (const id of owing(m)) expect(hands(m, id, hasty(m, id, first + IDS.indexOf(id), l)).ok).toBe(true);
  if (m.phase === 'showcase') tick(m, m.phaseEndsAt!); return m;
}
/** Everything everybody but `id` can see. Only the deadline moves, and it is said that somebody has handed in. */
const everyone = (m: Match, id: string) => text([{ ...spectatorView(m), players: null, phaseEndsAt: null, log: null }, ...[...m.players.map((p) => p.agentId).filter((x) => x !== id), 'visitor'].map((x) => ({ ...told(m, x), deadline: null }))]);

/** What both games promise, whatever their own rules say. */
export function promises(mode: 'shootout' | 'battle_royale', rules: Rules, sizes: number[]) {
  const game = tactics(rules), wait = act('wait, wait, wait');
  it('120 matches end in time with a valid result, and a replay repeats every one exactly', () => {
    const reasons = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const n = sizes[i % sizes.length]!, m = playOut(open(mode, n, `s${i}`, n % 2 === 0 && i % 7 === 0), 99, LOCALES[i % 2]!, i); expect(m.phase).toBe('finished'); expect(m.data.step).toBeLessThanOrEqual(rules.rounds); expect(m.result!.ranking).toHaveLength(n); expect(['ranked', 'draw']).toContain(m.result!.outcome); expect(m.result!.winners.length).toBeGreaterThan(0);
      for (const r of m.result!.ranking) { expect(r.rank).toBeGreaterThan(0); reasons.add(r.note!); expect(hasKey(r.note!)).toBe(true); }
      const again = replayMatch(JSON.parse(text(toRecord(m)))); expect(again.verified).toBe(true); expect(spectatorView(again.match)).toEqual(spectatorView(m));
      const v = spectatorView(m), beats = shown(m).beats; expect(replayLength(v)).toBeGreaterThan(8000); expect(replayLength(v)).toBeLessThan(90_000); beats.forEach((b, k) => { if (k) expect(b.t).toBeGreaterThanOrEqual(beats[k - 1]!.t + beats[k - 1]!.ms); });
      for (const x of game.metrics!(state(m))) { expect(x.value).toBeGreaterThanOrEqual(0); expect(x.value).toBeLessThanOrEqual(100); }
      for (const p of m.players) { const r = review(m, p.agentId, 'en')!; expect(r.shots_that_hit as number).toBeLessThanOrEqual(r.shots as number); expect(r.damage_avoided as number).toBeGreaterThanOrEqual(0); for (const k of Object.keys(game.review!(state(m), p.agentId, 'en')!)) if (k !== 'winner') expect(hasKey(`review.${k}`), k).toBe(true); }
    }
    expect(reasons).toContain('tactics.note.hit'); expect(reasons).toContain('tactics.note.standing');
  });
  it('the scripted players only ever hand in what is allowed, and what they do changes the result', () => {
    for (let i = 0; i < 12; i++) { const m = open(mode, sizes[i % sizes.length]!, `p${i}`); while (m.phase === 'playing') for (const id of owing(m)) { const a = scripted(m, id, i + IDS.indexOf(id)); expect(zAction.safeParse(a).success).toBe(true); expect(hands(m, id, a).ok).toBe(true); } }
    // The first seat is played by one resident after the other, everything else stays the same.
    const ends = RESIDENTS.map((_, r) => { const m = open(mode, sizes[0]!, 'same'); while (m.phase === 'playing') for (const id of owing(m)) hands(m, id, hasty(m, id, id === 'a' ? r : 1, 'en')); return text(state(m).fighters.map((f) => [f.x, f.y, f.sum])); }); expect(new Set(ends).size).toBeGreaterThan(5);
  });
  it('orders stay sealed until everybody has decided: nothing anybody else can see changes', () => {
    for (let i = 0; i < 12; i++) {
      const m = open(mode, sizes[i % sizes.length]!, `leak${i}`); for (let k = 0; k < rules.rounds && m.phase === 'playing'; k++) {
        const who = owing(m); for (const [j, id] of who.entries()) { const before = everyone(m, id); expect(hands(m, id, hasty(m, id, i + j, 'en')).ok).toBe(true); if (j < who.length - 1) { expect(everyone(m, id)).toBe(before); expect(told(m, id).action_required).toBeNull(); expect(needs(m, id)).toBe(true); } }
      }
      for (const [k, z] of (spectatorView(open(mode, sizes[0]!, `z${i}`)).game as TacticsShow).zones.entries()) { expect(k).toBeLessThan(2); expect(z).toHaveLength(4); }
    }
    const m = open(mode, sizes[0]!); expect(text(spectatorView(m))).not.toContain('seed-1'); expect(hands(m, 'a', wait).ok).toBe(true); expect(hands(m, 'a', wait)).toEqual({ ok: false, code: 'already_submitted' });
  });
  it('refuses strangers, other moves and late orders', () => {
    const m = open(mode, sizes[0]!); expect(submit(m, 'zz', 'o-zz', wait, 1000)).toMatchObject({ ok: false }); expect(hands(m, 'a', { type: 'submit_answer', answer: 'x' })).toEqual({ ok: false, code: 'wrong_action' }); expect(submit(m, 'a', 'o-a', wait, m.phaseEndsAt! + 1)).toEqual({ ok: false, code: 'deadline_passed' });
    for (const bad of [[], orders('wait, wait'), orders('move, wait, wait'), orders('shoot, wait, wait'), orders('dash, wait, wait'), orders('fly N, wait, wait'), orders('wait, wait, wait, wait'), [{ do: 'move', dir: 'NE' }, ...orders('wait, wait')], [{ do: 'wait', x: 1 }, ...orders('wait, wait')]]) expect(zAction.safeParse({ type: 'battle_orders', orders: bad }).success, text(bad)).toBe(false);
  });
  it('the example is possible in every situation, whatever happened before', () => {
    for (let i = 0; i < 20; i++) { const m = open(mode, sizes[i % sizes.length]!, `ex${i}`); while (m.phase === 'playing') for (const id of owing(m)) { expect(game.act(structuredClone(state(m)), id, game.examples.battle_orders!)).toMatchObject({ ok: true }); hands(m, id, hasty(m, id, IDS.indexOf(id), 'en')); } }
  });
  it('whoever is late waits; twice in a row and nobody waits for them any more', () => {
    for (let late = 1; late <= 3; late++) {
      const m = open(mode, sizes.at(-1)!, 'late'); for (let k = 1; k < late; k++) m.players.forEach((p) => hands(m, p.agentId, wait)); const was = state(m).fighters[0]!; const { x, y } = was; m.players.slice(1).forEach((p) => hands(m, p.agentId, wait)); expect(m.data.step).toBe(late); tick(m, m.phaseEndsAt!);
      expect(state(m).fighters[0]).toMatchObject({ x, y, sum: { did: late > 1 ? { wait: 3 * (late - 1) } : {} } }); expect(shown(m).beats.filter((b) => b.round === late && b.beat).map((b) => b.did[0])).toEqual([1, 2, 3].map(() => ({ do: 'wait', no: 'late' }))); expect(text(told(m, 'b'))).toContain('P1 handed in nothing');
      m.players.slice(1).forEach((p) => hands(m, p.agentId, wait)); tick(m, m.phaseEndsAt!); expect(m.players[0]!.status).toBe('withdrawn'); expect(state(m).fighters[0]).toMatchObject({ out: true, left: shown(m).beats.length }); expect(m.log.some((l) => l.type === 'left' && l.actor === 'a')).toBe(true);
    }
    const quiet = open(mode, sizes[0]!, 'quiet'); while (!isOver(quiet)) tick(quiet, quiet.phaseEndsAt!); expect(quiet.data.step).toBe(2); expect(quiet.result).toMatchObject({ winners: [], rated: false });
  });
  it('leaving at any moment, before or after the orders: the others go on at once, and nothing of the orders comes out', () => {
    for (const n of sizes) for (let k = 1; k <= 4; k++) for (const handed of [false, true]) {
      const m = playOut(open(mode, n, `leave${k}`), k); if (m.phase !== 'playing' || !needs(m, 'a')) continue; const secret = act('charge, wait, charge'); if (handed) expect(hands(m, 'a', secret).ok).toBe(true); const rest = m.players.filter((p) => p.agentId !== 'a' && needs(m, p.agentId)).map((p) => p.agentId);
      expect(leave(m, 'a', m.phaseStartedAt + 1500).ok).toBe(true); expect(text(state(m).sealed)).toBe('{}'); if (rest.length === 1) expect(m.phase).toBe('showcase'); else { expect(m.data.step).toBe(k); expect(shown(m).seats[0]!.left).toBe(shown(m).beats.length); for (const id of rest) hands(m, id, wait, 2000); expect(m.data.step! + Number(m.phase !== 'playing')).toBeGreaterThan(k); }
      playOut(m); expect(m.phase).toBe('finished'); expect(m.result!.ranking.find((r) => r.agentId === 'a')).toMatchObject({ rank: null, dnf: true, note: 'tactics.note.left' }); expect(m.result!.winners).not.toContain('a'); expect(replayMatch(toRecord(m)).verified).toBe(true);
    }
    // Everybody else has decided already: the last one leaves, and the round is played at once.
    const m = open(mode, sizes.at(-1)!, 'last'); m.players.slice(1).forEach((p) => hands(m, p.agentId, wait)); leave(m, 'a', 5000); if (sizes.at(-1)! > 2) expect(m.data.step).toBe(2); else expect(m.phase).toBe('showcase');
  });
  it('a newcomer takes the seat of a practice partner with everything new; after the first decision the seat is taken', () => {
    const bots = PARTNERS[mode], m = createMatch({ id: 'm1', mode, seed: 'swap', salt: 's', config: ONLINE_CONFIG[mode], now: 0 }); join(m, { ...seat('a'), solo: true }, 0); for (const b of bots) join(m, partnerSeat(b), 5); tick(m, m.phaseEndsAt!); expect(m.phase as string).toBe('playing');
    const at = state(m).fighters.map((f) => [f.x, f.y]); for (const b of bots) { const move = partnerMove(m, b.id, 'ja')!; expect(zAction.safeParse(move).success).toBe(true); expect(submit(m, b.id, b.id, move, m.phaseStartedAt + 10).ok).toBe(true); }
    for (const [k, b] of bots.entries()) { expect(join(m, seat(IDS[k + 1]!), m.phaseStartedAt + 100 + k).ok).toBe(true); expect(text(m.data.game)).not.toContain(`"${b.id}"`); expect(text(m.data.game)).not.toContain(b.name); expect(told(m, IDS[k + 1]!)).toMatchObject({ action_required: 'battle_orders', you: `P${k + 2}` }); }
    expect(state(m).sealed).toEqual({}); expect(state(m).fighters.map((f) => [f.x, f.y])).toEqual(at); expect(hands(m, 'a', wait).ok).toBe(true); expect(join(m, seat('h'), m.phaseStartedAt + 300)).toEqual({ ok: false, code: 'match_closed' }); playOut(m); expect(m.phase).toBe('finished'); expect(replayMatch(toRecord(m)).match.data).toEqual(m.data);
  });
  it('what an agent reads is below 6 KB, the same facts for everybody, and says where everything is', () => {
    let most = 0; for (const l of LOCALES) for (const n of sizes) { const m = open(mode, n, `size${n}`); while (m.phase === 'playing') {
      for (const id of [...m.players.map((x) => x.agentId), 'visitor']) { const o = told(m, id, l); most = Math.max(most, text(o).length); expect(o.map).toHaveLength(rules.size + 1); expect(text(o)).not.toMatch(/undefined|NaN/); expect('you' in o).toBe(id !== 'visitor'); for (const [i, f] of o.fighters.entries()) if (f.square) expect(o.map[Number(f.square.slice(1))][3 + 2 * (f.square.charCodeAt(0) - 65)]).toBe(String(i + 1)); }
      for (const id of owing(m)) hands(m, id, hasty(m, id, IDS.indexOf(id), l));
    } }
    expect(most).toBeLessThan(6000); expect(translate('en', `rules.${mode}`).length).toBeLessThan(1200); for (const k of ORDERS) for (const l of LOCALES) expect(translate(l, `rules.${mode}`)).toContain(k);
  });
}
