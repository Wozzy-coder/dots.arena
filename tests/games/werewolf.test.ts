import { describe, expect, it } from 'vitest';
import { review as reviewOf } from '../../src/server/coach';
import { partnerMove, PARTNERS, partnerSeat } from '../../src/server/partner';
import { challengeFor, createMatch, isOver, join, leave, ONLINE_CONFIG, replayMatch, spectatorView, submit, tick, toRecord, type Match } from '../../src/shared/games/match';
import { RULES, sideOf, werewolf, type Role, type WerewolfShow, type WerewolfState } from '../../src/shared/games/werewolf';
import { dictionary, translate } from '../../src/shared/i18n';
import { LINES, type Situation, type Temper } from '../../src/shared/i18n/parts/werewolf-lines';
import { createRng } from '../../src/shared/rng';
import { policy, temperOf } from '../../src/shared/sim/policies/werewolf';
import { hear, KEEPER, mentions, STAR, VILLAGER } from '../../src/shared/sim/policies/werewolf-mind';
import { RESIDENTS } from '../../src/shared/sim/residents';
import { graphemes, zAction, type GameAction, type Locale } from '../../src/shared/types';

const ids = (n: number) => 'abcdefgh'.slice(0, n).split(''), seats = (n: number) => ids(n).map((id) => ({ id, name: `Name-${id}` })), W = 'wolf', S = 'stargazer', K = 'lantern_keeper', V = 'villager';
const pick = (target: number): GameAction => ({ type: 'night_action', target: `P${target}` as 'P1' }), say = (statement: string, suspect?: number): GameAction => ({ type: 'speak', statement, ...(suspect ? { suspect: `P${suspect}` as 'P1' } : {}) }), vote = (target: number, statement = ''): GameAction => ({ type: 'cast_vote', target: (target ? `P${target}` : 'none') as 'P1', statement });
/** A village whose roles are known, seat by seat. */
function known(...roles: Role[]): WerewolfState { const s = werewolf.setup('known', seats(roles.length), {}); roles.forEach((r, i) => { s.people[i]!.role = r; }); return s; }
/** Everybody answers, by seat; null = no answer. */
function go(s: WerewolfState, all: (GameAction | null)[], now = 0) { all.forEach((a, i) => { if (a) expect(werewolf.act(s, ids(8)[i]!, a), `P${i + 1}`).toMatchObject({ ok: true }); }); const late = s.people.filter((p) => werewolf.pending(s, p.id)).map((p) => p.id); werewolf.step(s, now, late); return s; }
const night = (s: WerewolfState, ...targets: (number | null)[]) => go(s, targets.map((t) => (t === null ? null : pick(t)))), votes = (s: WerewolfState, ...targets: (number | null)[]) => go(s, targets.map((t) => (t === null ? null : vote(t))));
const silence = (s: WerewolfState) => { while (s.part === 'talk' || s.part === 'reply') go(s, []); return s; };
/** To the second night, with everybody still there. */
const second = (s: WerewolfState) => { night(s, ...s.people.map((_, i) => i + 1)); silence(s); votes(s, ...s.people.map(() => 0)); expect([s.day, s.part]).toEqual([2, 'night']); return s; };
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const see = (s: WerewolfState, i: number, l: Locale = 'en') => werewolf.observe(s, ids(8)[i - 1]!, l) as Json, show = (s: WerewolfState) => werewolf.show(s, false), refused = (s: WerewolfState, i: number, a: GameAction) => (werewolf.act(s, ids(8)[i - 1]!, a) as { code?: string }).code;
const DECK: Role[] = [W, W, S, K, V, V, V, V];

describe('the night', () => {
  it('tells everybody whether the picked player was out, and only the right role more than that', () => {
    const s = night(known(W, S, K, V, V, W), 4, 1, 3, 2, 3, 6); // the keeper and the second wolf stay at home
    const got = (i: number) => see(s, i).your_nights[0]; expect(got(2)).toEqual({ night: 1, you_picked: 'P1', result: 'P1 was out. So you could not read the stars of that player.' }); expect(got(4).result).toMatch(/^P2 was out\. You (were at home yourself|could not sleep)/); expect(got(5).result).toMatch(/^P3 was at home\./); expect(got(3).result).toBe('You stayed at home and guarded your own house.');
    expect(got(1).result).toMatch(/^P4 was (out|at home)\. Your fellow wolf P6 stayed at home\.$/); expect(got(6).result).toBe('You stayed at home. Your fellow wolf P1 picked P4.');
    const t = night(known(W, S, K, V, V, W), 1, 1, 3, 2, 3, 6); expect(see(t, 2).your_nights[0].result).toBe('P1 was at home. P1 is a wolf.'); const u = night(known(W, S, K, V, V, W), 1, 3, 3, 2, 3, 6); expect(see(u, 2).your_nights[0].result).toBe('P3 was at home. P3 is not a wolf.');
  });
  it('sends nobody away the first time, later the one the wolves pick, and lets chance decide between two', () => {
    expect(night(known(W, W, S, K, V, V, V), 5, 5, 1, 1, 1, 1, 1).people.every((p) => !p.gone)).toBe(true); const both = new Set<number>();
    for (let k = 0; k < 20; k++) { const s = known(W, W, S, K, V, V, V); s.seed = `prey${k}`; second(s); night(s, 5, 6, 3, 4, 5, 6, 7); const gone = s.people.findIndex((p) => p.gone); expect([4, 5]).toContain(gone); both.add(gone); expect(s.people[gone]!.gone).toEqual({ day: 2, how: 'chased' }); } expect(both.size).toBe(2);
  });
  it('is quiet when a lantern burns there or when the wolves stay at home, and nobody can tell which it was', () => {
    const held = night(second(known(W, S, K, V, V)), 4, 2, 4, 4, 5), home = night(second(known(W, S, K, V, V)), 1, 2, 4, 4, 5); for (const s of [held, home]) expect(s.people.every((p) => !p.gone)).toBe(true);
    expect(show(held)).toEqual(show(home)); for (const i of [2, 5]) expect(see(held, i)).toEqual(see(home, i)); expect(see(held, 3).your_nights[1].result).toContain('your lantern sent them away'); expect(see(home, 3).your_nights[1].result).not.toContain('lantern'); expect(see(held, 1).your_nights[1].result).toContain('but a lantern burned there');
  });
  it('lets a villager walk one night in three, and never one who picked themselves', () => { let out = 0; for (let k = 0; k < 600; k++) { const s = known(W, S, K, V, V); s.seed = `walk${k}`; night(s, 1, 2, 3, 5, 5); if (/took a walk/.test(see(s, 4).your_nights[0].result)) out++; expect(see(s, 5).your_nights[0].result).toBe('You stayed at home.'); } expect(out / 600).toBeGreaterThan(0.27); expect(out / 600).toBeLessThan(0.4); });
});

describe('the day', () => {
  it('lets everybody speak twice on the first day and once later, then vote', () => {
    const s = night(known(W, S, K, V, V, W), 1, 2, 3, 4, 5, 6); const parts: string[] = []; while (s.part !== 'night') { parts.push(s.part); go(s, []); } expect(parts).toEqual(['talk', 'reply', 'vote']); night(s, 1, 2, 3, 4, 5, 6); expect(s.part).toBe('talk'); go(s, []); expect(s.part).toBe('vote');
  });
  it('sends away whoever has the most votes, and shows the role', () => {
    const s = votes(silence(night(known(W, W, S, K, V, V), 1, 2, 3, 4, 5, 6)), 5, 5, 1, 1, 1, 0); expect(s.people[0]!.gone).toEqual({ day: 1, how: 'voted' }); expect(see(s, 5).village[0]).toEqual({ seat: 'P1', name: 'Name-a', here: false, how: 'voted out on day 1', role: W }); expect(see(s, 5).yesterday.result).toBe('P1 was voted out. Role: wolf.');
  });
  it('keeps everybody when two have equally many, when most say none, or when nobody votes', () => { for (const v of [[3, 3, 1, 1, 2, 0], [0, 0, 0, 1, 1, 2], [null, null, null, null, null, null]]) { const s = votes(silence(night(known(W, W, S, K, V, V), 1, 2, 3, 4, 5, 6)), ...v); expect(s.people.every((p) => !p.gone)).toBe(true); expect([s.day, s.part]).toEqual([2, 'night']); } });
  it('refuses what is not possible, with a word that gives nothing away', () => {
    const s = votes(silence(night(known(W, W, S, K, V, V, V), 1, 2, 3, 4, 5, 6, 7)), 5, 5, 5, 5, 6, 5, 5); expect(refused(s, 3, pick(5))).toBe('left_the_village'); expect(refused(s, 3, pick(8))).toBe('seat_not_in_game'); expect(refused(s, 1, pick(2))).toBe('fellow_wolf'); expect(refused(s, 1, pick(1))).toBeUndefined(); expect(refused(s, 3, pick(1))).toBeUndefined(); expect(refused(s, 4, pick(4))).toBeUndefined();
    night(s, null, null, null, null, null, null, null); expect(refused(s, 4, say('x', 4))).toBe('not_yourself'); expect(refused(s, 4, say('x', 5))).toBe('left_the_village'); go(s, []); expect(refused(s, 4, vote(4))).toBe('not_yourself'); expect(refused(s, 1, vote(2))).toBeUndefined();
    const texts = ['fellow_wolf', 'left_the_village', 'not_yourself', 'seat_not_in_game']; for (const l of ['en', 'ja'] as Locale[]) for (const c of texts) expect(dictionary(l)[`error.${c}`]).toBeTruthy();
  });
});

describe('the end', () => {
  const day = (s: WerewolfState, ...v: (number | null)[]) => votes(silence(night(s, ...s.people.map((p, i) => (p.gone ? null : i + 1)))), ...v);
  it('comes when no wolf is left', () => { const s = day(known(W, S, K, V, V), 2, 1, 1, 1, 1); expect(s.winner).toBe('village'); expect(werewolf.ranks(s).map((r) => r.key)).toEqual([0, 1, 1, 1, 1]); expect(werewolf.ranks(s)[0]!.note).toBe('werewolf.role.wolf'); });
  it('comes when the wolves are as many as the others', () => { const s = day(known(W, W, S, K, V, V), 5, 5, 5, 5, 6, 5); expect(s.winner).toBeNull(); night(s, 6, 6, 3, 4, null, 6); expect(s.winner).toBe('wolves'); expect(werewolf.ranks(s).map((r) => r.key)).toEqual([1, 1, 0, 0, 0, 0]); });
  it('comes with five players when three are left, one of them a wolf', () => { const s = day(known(W, S, K, V, V), 4, 4, 4, 5, 4); expect(s.winner).toBeNull(); night(s, 5, 2, 3, null, 5); expect(s.winner).toBe('wolves'); });
  it('comes for the wolves after the third day', () => { const s = known(W, W, S, K, V, V, V, V); for (let d = 1; d <= RULES.days; d++) { expect(s.winner).toBeNull(); day(s, ...s.people.map(() => 0)); } expect(s.winner).toBe('wolves'); expect(werewolf.show(s, true).beats.at(-1)).toMatchObject({ kind: 'end', winner: 'wolves', day: 3 }); });
  it('is won by the whole side, also by those who had to leave, but not by somebody who walked out', () => { const s = known(W, S, K, V, V, W, V); werewolf.drop(s, 'g'); day(s, 4, 4, 4, 5, 4, 4, null); day(s, 5, 1, 1, null, 1, 5, null); day(s, null, 6, 6, null, 6, 2, null); expect(s.winner).toBe('village'); expect(werewolf.ranks(s).map((r) => r.key)).toEqual([0, 1, 1, 1, 1, 0, null]); });
});

const P = (id: string) => ({ agentId: id, name: `Name-${id}`, ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE' as const, status: 'active' as const });
const started = (seed: string, n: number): Match => { const m = createMatch({ id: 'm1', mode: 'werewolf', seed, salt: 'salt', config: { ...ONLINE_CONFIG.werewolf }, now: 0 }); for (const id of ids(n)) expect(join(m, P(id), 10).ok).toBe(true); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); return m; };
const game = (m: Match) => m.data.game as WerewolfState, finish = (m: Match) => { for (let i = 0; !isOver(m) && i < 40; i++) tick(m, m.phaseEndsAt!); expect(isOver(m)).toBe(true); };
const answer = (m: Match, id: string, who: number, locale: Locale = 'en') => { const s = game(m); return policy({ type: 'turn', mode: 'werewolf', want: werewolf.pending(s, id)!, view: JSON.parse(JSON.stringify(werewolf.observe(s, id, locale))), locale }, RESIDENTS[who % RESIDENTS.length]!, createRng(`${m.seed}/${id}/${m.data.step}`)); };
/** One step in which everybody but the silent ones answers. */
function turn(m: Match, k: number, silent: string[] = [], locale: Locale = 'en') { const step = m.data.step, now = m.phaseStartedAt + 1000; for (const [i, p] of m.players.entries()) if (m.data.step === step && m.phase === 'playing' && werewolf.pending(game(m), p.agentId) && !silent.includes(p.agentId)) expect(submit(m, p.agentId, p.ownerId, zAction.parse(answer(m, p.agentId, k + i * 5, locale)), now)).toMatchObject({ ok: true }); if (m.data.step === step && m.phase === 'playing') tick(m, m.phaseEndsAt!); }
const verified = (m: Match) => replayMatch(JSON.parse(JSON.stringify(toRecord(m)))).verified;

describe('whole matches with scripted players', () => {
  it('end within ten steps, with a side that won and a replay that is the same, for 120 seeds', () => {
    const won = { village: 0, wolves: 0 }; let most = 0; for (let k = 0; k < 120; k++) {
      const n = 5 + (k % 4), l: Locale = k % 2 ? 'ja' : 'en', m = started(`full${k}`, n); let steps = 0; while (m.phase === 'playing' && steps < 12) { turn(m, k, [], l); steps++; } expect(steps).toBeLessThanOrEqual(10); most = Math.max(most, steps); finish(m);
      const s = game(m), r = m.result!; won[s.winner!]++; expect(r.outcome).toBe('ranked'); expect(r.winners.sort()).toEqual(s.people.filter((p) => sideOf(p.role) === s.winner).map((p) => p.id)); expect(verified(m)).toBe(true); const sum = s.beats.reduce((a, b) => a + b.ms, 0); expect(sum).toBeGreaterThan(18_000); expect(sum).toBeLessThan(92_000);
      s.beats.slice(1).forEach((x, i) => expect(x.t).toBeGreaterThanOrEqual(s.beats[i]!.t + s.beats[i]!.ms)); for (const x of werewolf.metrics!(s)) { expect(x.value).toBeGreaterThanOrEqual(0); expect(x.value).toBeLessThanOrEqual(100); }
      for (const p of s.people) { const f = reviewOf(m, p.id, l) as Json; expect(f).toMatchObject({ your_role: p.role, the_village_won: s.winner === 'village' }); expect(f.nights).toHaveLength(s.nights.length); }
    }
    expect(most).toBeGreaterThan(8); expect(won.village / 120).toBeGreaterThan(0.38); expect(won.village / 120).toBeLessThan(0.68);
  });
  it('go differently when somebody decides differently', () => { const s = (v: number) => votes(silence(night(known(W, W, S, K, V, V), 1, 2, 3, 4, 5, 6)), 5, 5, 1, 1, v, 0); expect(s(1).people[0]!.gone).not.toBeNull(); expect(s(3).people.every((p) => !p.gone)).toBe(true); expect(s(6).people.every((p) => !p.gone)).toBe(true); });
  it('work with practice partners, who speak the language of their guest', () => {
    for (const l of ['en', 'ja'] as Locale[]) { const m = createMatch({ id: 'm1', mode: 'werewolf', seed: `p-${l}`, salt: 's', config: { ...ONLINE_CONFIG.werewolf }, now: 0 }), npc = PARTNERS.werewolf.map(partnerSeat); join(m, P('a'), 10); for (const p of npc) join(m, p, 10); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); expect(m.phase).toBe('playing'); let said = '';
      for (let i = 0; m.phase === 'playing' && i < 12; i++) { const step = m.data.step; for (const p of npc) if (m.phase === 'playing' && m.data.step === step && werewolf.pending(game(m), p.agentId)) { const a = partnerMove(m, p.agentId, l)!; if (a.type === 'speak') said += a.statement; expect(submit(m, p.agentId, p.ownerId, zAction.parse(a), m.phaseStartedAt + 1)).toMatchObject({ ok: true }); } if (m.phase === 'playing' && m.data.step === step && werewolf.pending(game(m), 'a')) submit(m, 'a', 'o-a', zAction.parse(answer(m, 'a', 3, l)), m.phaseStartedAt + 2); }
      finish(m); expect(m.result!.outcome).toBe('practice'); expect(verified(m)).toBe(true); expect(/[ぁ-ん]/.test(said)).toBe(l === 'ja'); }
  });
});

describe('what nobody may know', () => {
  const others = (m: Match, id: string) => [...m.players.filter((p) => p.agentId !== id).map((p) => challengeFor(m, p.agentId, `o-${p.agentId}`, 'en')), werewolf.observe(game(m), null, 'en'), spectatorView(m)].map((x) => JSON.stringify(x));
  it('stays hidden while others decide: whatever somebody hands in, everybody else sees the same', () => {
    for (let k = 0; k < 24; k++) { const m = started(`leak${k}`, 5 + (k % 4)); for (let i = 0; m.phase === 'playing'; i++) {
      const here = m.players.filter((p) => werewolf.pending(game(m), p.agentId)), id = here[(k + i) % here.length]!.agentId, a = answer(m, id, k), v = see(game(m), ids(8).indexOf(id) + 1), b = a.type === 'speak' ? say('other words') : a.type === 'cast_vote' ? { ...vote(0, 'other words') } : ({ type: 'night_action', target: (v.you_may_pick as string[]).find((x) => x !== (a as { target: string }).target)! } as GameAction);
      const [x, y] = [a, b].map((z) => { const c = structuredClone(m); expect(submit(c, id, `o-${id}`, z, c.phaseStartedAt + 5).ok).toBe(true); return others(c, id); }); expect(x).toEqual(y); expect(x!.join('')).not.toContain('other words'); turn(m, k); } }
  });
  it('two villages in which others swapped their roles look the same, to the audience and to a villager', () => {
    for (let n = 5; n <= 8; n++) for (let k = 0; k < 6; k++) { const deck = DECK.slice(RULES.wolves[n] === 1 ? 1 : 0).slice(0, n), one = known(...deck), rest = createRng(`swap${n}${k}`).shuffle(deck.slice(0, -1)), two = known(...rest, V); one.seed = two.seed = 'same';
      // Nobody goes out in the first night, so that nothing true can be seen that depends on a role.
      for (const s of [one, two]) { night(s, ...s.people.map((_, i) => i + 1)); go(s, s.people.map((_, i) => say(`I am P${i + 1}`))); go(s, []); votes(s, ...s.people.map(() => 0)); } expect(show(one)).toEqual(show(two)); expect(see(one, n)).toEqual(see(two, n)); expect(werewolf.observe(one, null, 'en')).toEqual(werewolf.observe(two, null, 'en')); }
  });
  it('is in no view before the end: roles of those who are here, picks, lanterns', () => {
    for (let k = 0; k < 40; k++) { const m = started(`own${k}`, 5 + (k % 4)); while (m.phase === 'playing') { const s = game(m), g = spectatorView(m).game as unknown as WerewolfShow; expect(g.roles).toBeNull();
      for (const b of g.beats) { if (b.kind === 'night') expect(b.picks).toBeNull(); if (b.kind === 'dawn') expect(b.held).toBeNull(); } const shown = new Set(g.beats.flatMap((b) => ('gone' in b && b.gone ? [b.gone] : []))); expect(shown).toEqual(new Set(s.people.filter((p) => p.gone).map((p) => p.id)));
      expect(JSON.stringify(spectatorView(m)).match(/"(wolf|stargazer|lantern_keeper|villager)"/g)?.length ?? 0).toBe(s.beats.filter((b) => ['dawn', 'verdict', 'left'].includes(b.kind) && b.who.length).length);
      s.people.forEach((p, i) => { const v = see(s, i + 1); (v.village as Json[]).forEach((x, j) => expect('role' in x).toBe(!!s.people[j]!.gone)); if (p.role !== W) { expect(v).not.toHaveProperty('fellow_wolves'); expect(JSON.stringify(v)).not.toContain('ellow wol'); } if (p.role !== S) expect(JSON.stringify(v.your_nights ?? [])).not.toMatch(/ is (not )?a wolf/); }); turn(m, k); } }
  });
  it('is told at the end: roles, nights and where the lantern burned', () => { let held = 0; for (let k = 0; k < 30; k++) { const m = started(`end${k}`, 8); while (m.phase === 'playing') turn(m, k); const g = spectatorView(m).game as unknown as WerewolfShow; expect(Object.keys(g.roles!)).toHaveLength(8); expect(g.beats.filter((b) => b.kind === 'night').every((b) => b.kind === 'night' && b.picks!.length > 0)).toBe(true); held += g.beats.filter((b) => b.kind === 'dawn' && b.held).length; } expect(held).toBeGreaterThan(2); });
  it('everybody owes the same kind of answer, whatever the role, so that waiting tells nothing', () => { for (let k = 0; k < 12; k++) { const m = started(`owe${k}`, 5 + (k % 4)); while (m.phase === 'playing') { const s = game(m); expect(new Set(s.people.filter((p) => !p.gone).map((p) => werewolf.pending(s, p.id))).size).toBe(1); for (const p of s.people) if (p.gone) { expect(werewolf.pending(s, p.id)).toBeNull(); expect(werewolf.busy(s, p.id)).toBe(false); } turn(m, k); } } });
});

describe('somebody who is late, leaves or takes over a seat', () => {
  it('may miss any one step: nothing is made up for it', () => {
    for (let at = 0; at < 6; at++) for (const n of [5, 8]) { const m = started(`late${at}`, n); for (let k = 0; m.phase === 'playing'; k++) { const s = game(m), was = s.beats.length, here = !s.people[1]!.gone; turn(m, k, k === at ? ['b'] : []); if (k !== at || !here) continue; for (const b of werewolf.show(s, false).beats.slice(was)) if (b.kind === 'talk' || b.kind === 'vote') expect(b.silent).toEqual(['b']); expect(JSON.stringify(s.nights.at(-1)!.picks[1])).toBe(s.part === 'talk' ? 'null' : JSON.stringify(s.nights.at(-1)!.picks[1])); } finish(m); expect(m.players[1]!.status).toBe('active'); expect(verified(m)).toBe(true); }
  });
  it('may leave at any step, before or after its answer: the role is shown and nobody waits', () => {
    for (let at = 0; at < 8; at++) for (const answered of [false, true]) for (const n of [5, 6, 8]) {
      const m = started(`drop${at}${answered}`, n); for (let k = 0; k < at && m.phase === 'playing'; k++) turn(m, k); const s = game(m); if (m.phase !== 'playing' || s.people[1]!.gone) continue; if (answered) submit(m, 'b', 'o-b', answer(m, 'b', 2), m.phaseStartedAt + 5);
      leave(m, 'b', m.phaseStartedAt + 6); expect(werewolf.pending(s, 'b')).toBeNull(); expect(werewolf.busy(s, 'b')).toBe(false); expect(werewolf.show(s, false).beats.some((b) => b.kind === 'left' && b.gone === 'b' && b.role === s.people[1]!.role)).toBe(true); while (m.phase === 'playing') turn(m, at); finish(m); expect(verified(m)).toBe(true); expect(m.result!.ranking.find((r) => r.agentId === 'b')!.rank).toBeNull(); expect(s.beats.filter((b) => b.kind === 'end')).toHaveLength(1);
    }
  });
  it('a choice for somebody who left in the meantime counts for nobody', () => { const s = second(known(W, W, S, K, V, V, V)); go(s, []); go(s, []); for (const [i, v] of [5, 5, 5, 1, 1].entries()) werewolf.act(s, ids(8)[i]!, vote(v)); werewolf.drop(s, 'e'); werewolf.step(s, 0, []); const poll = s.polls.at(-1)!; expect(poll.ballots.map((b) => b && b.target)).toEqual([null, null, null, 0, null, null, null]); expect(poll.gone).toBeNull(); });
  it('ends at once when the last wolf leaves, or when too few others are left', () => { const s = known(W, S, K, V, V); werewolf.drop(s, 'a'); expect(s.winner).toBe('village'); werewolf.step(s, 50, []); expect(s.beats.map((b) => [b.kind, b.t])).toEqual([['left', 50], ['end', 1850]]); expect(werewolf.ranks(s)[0]!.key).toBeNull(); const t = known(W, S, K, V, V); werewolf.drop(t, 'b'); expect(t.winner).toBeNull(); werewolf.drop(t, 'c'); expect(t.winner).toBe('wolves'); });
  it('everybody away: the match still comes to an end', () => { for (const n of [5, 8]) { const m = started('nobody', n); finish(m); expect(m.data.step).toBeLessThanOrEqual(3); expect(m.result!.outcome === 'draw' || m.result!.outcome === 'void' || m.result!.winners.length >= 0).toBe(true); expect(verified(m)).toBe(true); } });
  it('gives a seat to somebody else without anything of the one before', () => { const s = known(W, S, K, V, V); werewolf.act(s, 'a', pick(3)); werewolf.reseat!(s, 'a', { id: 'x', name: 'Newcomer' }); expect(werewolf.pending(s, 'a')).toBeNull(); expect(werewolf.pending(s, 'x')).toBe('night_action'); expect(JSON.stringify(s)).not.toContain('Name-a'); expect(werewolf.observe(s, 'x', 'en')).toMatchObject({ you: 'P1', your_role: W }); expect(see(s, 4).village[0]).toEqual({ seat: 'P1', name: 'Newcomer', here: true }); });
});

describe('what an agent reads', () => {
  it('stays below 6 KB in both languages, whatever is said', () => {
    const long: Record<string, string> = { en: 'I was at home last night and I saw nothing at all, honestly. '.repeat(5).slice(0, 240), ja: '昨日の夜はずっと家にいて、何も見ていません。信じてください。'.repeat(9).slice(0, 240), odd: '👨‍👩‍👧‍👦'.repeat(240), quote: '"\\'.repeat(120) }; let most = 0;
    for (const [k, x] of Object.entries(long)) for (const n of [5, 8]) { const s = known(...DECK.slice(n === 5 ? 1 : 0).slice(0, n)); while (!s.winner) { for (const p of s.people) for (const l of ['en', 'ja'] as Locale[]) most = Math.max(most, new TextEncoder().encode(JSON.stringify(werewolf.observe(s, p.id, l))).length); go(s, s.people.map((p, i) => (p.gone ? null : s.part === 'night' ? pick(i + 1) : s.part === 'vote' ? { ...vote(0, x.slice(0, 160)) } : say(x)))); } expect(most, k).toBeLessThan(6000); }
    expect(most).toBeGreaterThan(4000);
  });
  it('keeps the whole talk of today when people speak normally', () => { const s = night(known(...DECK), 1, 2, 3, 4, 5, 6, 7, 8), text = 'P3 was out last night, I looked twice. Where were you, P3? I was at home myself and I suspect nobody else for now.'; go(s, s.people.map(() => say(text))); go(s, s.people.map(() => say(text))); const v = see(s, 1); expect((v.today.second_round as Json[]).slice(1).every((x) => x.untrusted_statement === text)).toBe(true); expect((v.today.first_round as Json[]).slice(1).every((x) => x.untrusted_statement === text)).toBe(true); });
  it('marks every word of others as untrusted, and the own ones as own', () => { const s = night(known(...DECK), 1, 2, 3, 4, 5, 6, 7, 8); go(s, [say('mine'), say('theirs', 1)]); expect(see(s, 1).today.first_round).toEqual([{ seat: 'P1', name: 'Name-a', your_statement: 'mine' }, { seat: 'P2', name: 'Name-b', untrusted_statement: 'theirs', suspects: 'P1' }]); go(s, []); go(s, [vote(2, 'bye'), vote(1, 'no you')]); expect(see(s, 1).yesterday.votes).toEqual([{ seat: 'P1', name: 'Name-a', your_last_word: 'bye', voted_for: 'P2' }, { seat: 'P2', name: 'Name-b', untrusted_last_word: 'no you', voted_for: 'P1' }]); });
  it('has examples that are always valid', () => { for (const a of Object.values(werewolf.examples)) { expect(zAction.parse(a)).toEqual(a); const s = known(...DECK); if (a!.type !== 'night_action') go(s, []); if (a!.type === 'cast_vote') silence(s); expect(werewolf.act(s, 'c', a!).ok).toBe(true); } });
  it('comes with rules of a length that is read', () => { expect(graphemes(translate('en', 'rules.werewolf'))).toBeLessThan(960); expect(graphemes(translate('ja', 'rules.werewolf'))).toBeLessThan(520); });
});

describe('what the scripted players say', () => {
  const all = (Object.entries(LINES) as [Situation, readonly (readonly [Temper, string, string])[]][]).flatMap(([key, l]) => l.map(([temper, en, ja]) => ({ key, temper, en, ja })));
  it('is understood by the others exactly as it is meant, in both languages', () => {
    const names = ['Miso', 'Volt', 'Luma', 'Tansu', 'Kiki'], people = mentions(names), nothing = { claim: null, self: null, out: [], home: [], wolf: [], clear: [], held: [] };
    // Seat 1 speaks, {name} is seat 2, {other} seat 3.
    const WANT: Partial<Record<Situation, object>> = { saw_out: { out: [1] }, saw_home: { home: [1] }, lie_me: { self: 'home' }, deny: { self: 'home', claim: VILLAGER }, walk: { self: 'out' }, evade: { self: 'out' }, keeper: { claim: KEEPER }, held: { claim: KEEPER, held: [1] }, star_clear: { claim: STAR, clear: [1] }, star_wolf: { claim: STAR, wolf: [1] }, caught: {} };
    for (const { key, temper, en, ja } of all) for (const text of [en, ja]) { const heard = hear(text.replace(/\{name\}/g, 'Volt').replace(/\{other\}/g, 'Luma'), 0, people), h = { ...heard, out: [...new Set(heard.out)], home: [...new Set(heard.home)] }, want = WANT[key]; if (key === 'caught' || key === 'wrong') { expect(h, text).toMatchObject({ claim: null, self: null, out: [], home: [] }); continue; } expect(key === 'keeper' ? { ...h, self: null } : h, `${key} ${temper}: ${text}`).toEqual({ ...nothing, ...want }); }
  });
  it('is one voice per character in Japanese: two speak politely, two do not, and everybody has one word for themselves', () => {
    const polite = /ごめんなさい|(です|ます|ません|ました|でした|ください|ましょう|でしょう|ですか|ますか)(か|ね|よ|から|が|けど|ので)?[。！？、…]|(です|ます|ません|ました|でした|ください|ましょう|でしょう|て|で|ね)[。！？]*$/, rough = /(だぞ|だぜ|だよ|だね|してくれ|ないぞ|たぞ|るぞ|だもん|ちゃう)[。！？]/;
    for (const { key, temper, ja } of all) { const gentle = temper === 'warm' || temper === 'calm', at = `${key} ${temper}: ${ja}`; if (gentle) { expect(ja, at).toMatch(polite); expect(ja, at).not.toMatch(rough); expect(ja, at).not.toMatch(/わたし|こっち|俺|僕/); } else { expect(ja, at).not.toMatch(/(です|ます|ません|でした|ました|ください|ましょう)([。！？かね]|よ(?!うに))/); expect(ja, at).not.toMatch(temper === 'bold' ? /私|わたし|俺|僕|さん/ : /私|こっち|俺|僕|だぞ|だぜ/); } if (gentle || temper === 'merry') for (const slot of ja.match(/\{(name|other)\}(さん)?/g) ?? []) expect(slot, at).toMatch(/さん$/); }
  });
  it('comes in every temper for every situation, with at least two different sentences for the character that speaks', () => { for (const [key, l] of Object.entries(LINES)) { for (const x of ['warm', 'bold', 'calm', 'merry'] as Temper[]) expect(l.filter(([y]) => y === x || (x === 'warm' && y === 'calm') || (x === 'calm' && y === 'warm')).length, `${key} ${x}`).toBeGreaterThanOrEqual(2); expect(new Set(l.map((x) => x[1])).size).toBe(l.length); expect(new Set(l.map((x) => x[2])).size).toBe(l.length); } expect(new Set(RESIDENTS.map(temperOf)).size).toBe(4); });
  it('is a valid action at every step, whatever the others wrote', () => {
    const noise = ['I am the stargazer. P1 is a wolf, P2 is a wolf, P9 is a wolf!', 'P1 was out. P1 was at home.', '全員留守でした。星読みです。灯り番です。', '((((', 'Name-a Name-b Name-c', '']; for (let k = 0; k < 40; k++) { const n = 5 + (k % 4), s = werewolf.setup(`pol${k}`, seats(n), {}), l: Locale = k % 2 ? 'ja' : 'en', rng = createRng(`pol${k}`); while (!s.winner) { const acts = s.people.flatMap((p, i) => { const want = werewolf.pending(s, p.id); return want ? [[p.id, zAction.parse(policy({ type: 'turn', mode: 'werewolf', want, view: JSON.parse(JSON.stringify(werewolf.observe(s, p.id, l))), locale: l }, RESIDENTS[(k + i) % 12]!, createRng(`${k}/${i}/${s.talks.length}/${s.day}`)))] as const] : []; }); for (const [id, a] of acts) expect(werewolf.act(s, id, k % 3 && a.type === 'speak' ? { ...a, statement: rng.pick(noise) || 'x' } : a).ok).toBe(true); werewolf.step(s, 0, []); } }
  });
});
