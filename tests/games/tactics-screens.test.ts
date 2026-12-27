import type * as THREE from 'three';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { beatStart, lingers, replayLength, type Display } from '../../src/client/scene/display';
import type { EngineText } from '../../src/client/scene/engine';
import { view as shootout } from '../../src/client/scene/games/shootout';
import { view as royale } from '../../src/client/scene/games/royale';
import { linesOf, momentOf, outcomeOf, popOf, showOf, standing } from '../../src/client/scene/games/tactics-moment';
import type { Placement, ViewKit } from '../../src/client/scene/view';
import { formOf } from '../../src/client/pages/turns';
import { DeskContext, type Json } from '../../src/client/pages/turns/kit';
import { setLocale } from '../../src/client/store';
import { panelOf } from '../../src/client/world/games';
import { isOver, leave, replayMatch, spectatorView, tick, toRecord, type Match, type SpectatorMatch } from '../../src/shared/games/match';
import type { Frame } from '../../src/shared/games/tactics';
import { translate } from '../../src/shared/i18n';
import { createRng } from '../../src/shared/rng';
import { venueOf } from '../../src/shared/world/islands';
import { DIRS, ORDERS, zAction, type GameAction } from '../../src/shared/types';
import { act, hands, LOCALES, open, owing, playOut, shown, told } from './tactics-kit';

// The little of a browser that the settings of the page ask for.
vi.hoisted(() => { const none = () => undefined, store = new Map<string, string>(); Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }, document: { documentElement: {} }, addEventListener: none }); });
vi.mock('react', async (load) => { const r = await load<typeof import('react')>(); return { ...r, useSyncExternalStore: (on: never, now: () => unknown) => r.useSyncExternalStore(on, now, now) }; });

const MODES = ['shootout', 'battle_royale'] as const, KS = [0, 0.05, 0.3, 0.45, 0.55, 0.65, 0.8, 0.9], RAW = /undefined|NaN|tactics\.[a-z]|\{\w+\}/, name = (n: number) => `Name-${'abcdefgh'[n]}`;
/** Shoots a lot and now and then sends nothing or leaves: matches with everything that can happen. */
function wild(mode: (typeof MODES)[number], i: number): Match {
  const rng = createRng(`wild${mode}${i}`), n = mode === 'shootout' ? 2 + rng.int(3) : 3 + rng.int(6), m = open(mode, n, `wild${i}`, n === 4 && i % 2 === 0);
  while (m.phase === 'playing') { for (const id of owing(m)) { if (m.phase !== 'playing' || rng.chance(0.04)) continue; if (rng.chance(0.01)) { leave(m, id, m.phaseStartedAt + 5); continue; } for (let k = 0; k < 20; k++) { const o = [0, 1, 2].map(() => { const what = rng.pick(['shoot', 'shoot', ...ORDERS]); return { do: what, ...(['move', 'dash', 'shoot'].includes(what) ? { dir: rng.pick(DIRS) } : {}) }; }); if (hands(m, id, { type: 'battle_orders', orders: o } as GameAction).ok) break; } } if (m.phase === 'playing') tick(m, m.phaseEndsAt!); }
  while (!isOver(m)) tick(m, m.phaseEndsAt!); return m;
}
const at = (match: SpectatorMatch, i: number, k: number): Display => ({ match, t: beatStart(match, i) + ((match.game!.beats[i] as Frame).beat ? 1700 : 1400) * k, now: 0, replay: true }), end = (match: SpectatorMatch): Display => ({ match, t: replayLength(match), now: 0, replay: true });
const panel = (d: Display) => renderToStaticMarkup(createElement(panelOf(d.match.mode), { m: d.match, t: d.t, now: d.now, snap: { agents: [], matches: [] } as never, onAgent: () => undefined, ...(d.replay ? { replay: { verified: true, t: d.t, playing: true, length: replayLength(d.match) }, seek: () => undefined } : {}) }));
/** The same match, but from the next moment on nothing happens and nobody has won. */
const cut = (m: SpectatorMatch, i: number): SpectatorMatch => ({ ...m, result: null, game: { ...showOf(m)!, beats: showOf(m)!.beats.map((b, k) => (k <= i ? b : { ...b, did: b.did.map((d) => d && { do: 'wait' as const }), shots: [], fell: [], now: showOf(m)!.beats[i]!.now, centre: undefined, burnt: undefined })) } as never });

describe('one moment', () => {
  it('begins as the one before ended, ends as it was resolved, and health only moves towards that', () => {
    for (const mode of MODES) for (let i = 0; i < 12; i++) { const v = spectatorView(wild(mode, i)), g = showOf(v); if (!g) continue; g.beats.forEach((b, k) => {
      const from = k ? g.beats[k - 1]!.now : g.seats.map((s) => s.start), first = momentOf(at(v, k, 0))!, last = momentOf(at(v, k, 0.999))!;
      first.figures.forEach((f, n) => { if (!f.gone) expect([f.x, f.y, f.hp, f.out]).toEqual([from[n]!.x, from[n]!.y, from[n]!.hp, !!from[n]!.out]); });
      last.figures.forEach((f, n) => { if (!f.gone) expect([Math.round(f.x), Math.round(f.y), f.hp, f.en, f.pts, f.out]).toEqual([b.now[n]!.x, b.now[n]!.y, b.now[n]!.hp, b.now[n]!.en, b.now[n]!.pts, !!b.now[n]!.out]); });
    }); }
  });
  it('the places and the reason read off the last moment are those of the engine', () => {
    const why = new Set<string>(); let shared = 0; for (const mode of MODES) for (let i = 0; i < 90; i++) { const m = i % 3 ? wild(mode, i) : playOut(open(mode, 3, `place${i}`)), v = spectatorView(m); if (v.phase === 'void') continue; const x = momentOf(end(v))!, o = outcomeOf(showOf(v)!, x); expect(x.now).toBe('over'); expect(o.places).toEqual(v.players.map((p) => v.result!.ranking.find((r) => r.agentId === p.agentId)!.rank)); shared += +o.shared; if (o.why) why.add(o.why); for (const l of LOCALES) expect(standing((k, p) => translate(l, k, p), name, showOf(v)!, x)).not.toMatch(RAW); }
    expect(shared).toBeGreaterThan(0); for (const w of ['last', 'points', 'pointsEnergy', 'damage']) expect(why).toContain(w);
  });
  it('every word about it exists in both languages', () => {
    for (const l of LOCALES) { const t = (k: string, p?: Record<string, string | number>) => translate(l, k, p); for (const mode of MODES) for (let i = 0; i < 25; i++) { const v = spectatorView(wild(mode, i)), g = showOf(v); if (!g) continue; g.beats.forEach((b, k) => { for (const x of linesOf(t, name, b)) expect(x.text).not.toMatch(RAW); for (const q of KS) { const x = momentOf(at(v, k, q))!; x.figures.forEach((_, n) => expect(popOf(t, g, x, n, 2) ?? '').not.toMatch(RAW)); } }); } }
  });
});
describe('the panel', () => {
  it('can be read at every moment and never runs ahead of it', () => {
    for (const l of LOCALES) { setLocale(l); for (const mode of MODES) for (let i = 0; i < 5; i++) { const v = spectatorView(wild(mode, i)), g = showOf(v); if (!g) continue;
      for (let k = 0; k < g.beats.length - 1; k += 2) for (const q of [0.02, 0.5, 0.95]) { const html = panel(at(v, k, q)); expect(html).toContain('role="img"'); expect(html).not.toMatch(RAW); expect(html).toBe(panel({ ...at(v, k, q), match: cut(v, k) })); }
      const done = panel(end(v)); expect(done).not.toMatch(RAW); expect(done).toContain(translate(l, 'tactics.now.over')); } } setLocale('en');
  });
  it('orders are uncovered beat by beat, also when the match ends in the middle of a round', () => {
    let seen = 0; for (let i = 0; i < 60 && !seen; i++) { const m = playOut(open('shootout', 2, `short${i}`)), v = spectatorView(m), last = shown(m).beats.at(-1)!; if (last.beat !== 2) continue; seen++; const k = shown(m).beats.length - 1, locks = (html: string) => html.match(/data-sealed="true"/g)?.length ?? 0; expect([locks(panel(at(v, k - 1, 0.5))), locks(panel(at(v, k, 0.1)))]).toEqual([4, 2]); }
    expect(seen).toBe(1);
  });
  it('live it shows who has decided, but not what', () => { const m = open('shootout', 2), now = m.phaseStartedAt + 2000, before = panel({ match: spectatorView(m), t: 0, now, replay: false }); expect(hands(m, 'a', act('charge, dodge, guard')).ok).toBe(true); const after = panel({ match: spectatorView(m), t: 0, now, replay: false }); expect(after).toContain(translate('en', 'match.submitted')); expect(after.replace(/<span class="state".*?<\/span>/g, '')).toBe(before.replace(/<span class="state".*?<\/span>/g, '')); });
});
describe('the page of an agent', () => {
  it('says everything the observation says, offers every order, and what it sends is valid', () => {
    for (const l of LOCALES) { setLocale(l); for (const mode of MODES) for (const steps of [0, 1, 3]) {
      const m = playOut(open(mode, 4, `form${steps}`, steps === 1), steps, l), id = owing(m)[0]; if (!id) continue; const c = told(m, id, l) as Json, html = renderToStaticMarkup(createElement(DeskContext.Provider, { value: { c, name: 'Name-a', busy: false, send: () => undefined } }, createElement(formOf(mode, c.action_required), { c, name: 'Name-a' }))), plain = html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
      for (const f of [c.your_square, ...c.map, c.map_legend, c.teams, ...(c.last_round ?? []), ...(c.pick_ups ?? []), c.centre?.squares, c.safe_zone?.at_the_end_of_this_round.squares, ...Object.values(c.if_you_shoot_now_and_nobody_moves), ...c.fighters.flatMap((x: Json) => [x.name, x.square, x.orders_so_far])]) if (f) expect(plain).toContain(f);
      expect(html).not.toMatch(RAW); expect(html.match(/<(input|textarea|select)/g)!.length).toBe(html.match(/<label/g)!.length);
      const options = [...html.matchAll(/<option value="([^"]+)"/g)].map((x) => x[1]!); expect(new Set(options).size).toBe(21); expect(options).toHaveLength(63); for (const o of new Set(options)) { const [what, dir] = o.split(' '); expect(zAction.safeParse({ type: 'battle_orders', orders: Array(3).fill({ do: what, ...(dir ? { dir } : {}) }) }).success, o).toBe(true); } } } setLocale('en');
  });
});
describe('the picture', () => {
  it('everybody has a place, the card and the words never run ahead, the board is cleared with the players, and it stays cheap', () => {
    for (const [mode, make, place] of [['shootout', shootout, 'arena'], ['battle_royale', royale, 'zone']] as const) {
      const fx = { sparks: () => undefined, puff: () => undefined, emit: () => undefined }, tint = { wall: ['#33ffee', '#ff44aa'], floor: '#223366', trim: '#ff44aa', accent: '#ffcc22', dark: '#111133', light: '#ddccff' }, v = make({ venue: venueOf(place)!, fx, tint, solids: {} } as unknown as ViewKit), tx: EngineText = { t: (k, p) => translate('en', k, p), msg: () => '', prompt: () => '' };
      const frame = (d: Display | null, still = false) => { const on = new Map<string, Placement>(); v.update(d, { time: 1, dt: 0.1, still, place: (id, p) => on.set(id, p), tx, name: (id) => id }); return on; }, bars = () => Math.max(...v.root.children.map((x) => { const g = (x as THREE.Mesh).geometry as THREE.InstancedBufferGeometry; return g.isInstancedBufferGeometry ? g.instanceCount : -1; }));
      expect(frame(null).size).toBe(0); expect(bars()).toBe(0); let calls = 0, most = 0;
      for (let i = 0; i < 12; i++) { const m = i % 2 ? wild(mode, i) : playOut(open(mode, mode === 'shootout' ? 4 : 8, `view${i}`)), match = spectatorView(m), g = showOf(match); if (!g) continue; for (let k = 0; k < g.beats.length; k++) for (const q of KS) {
        const d = at(match, k, q), on = frame(d, i === 0), x = momentOf(d)!; expect(on.size).toBe(x.figures.filter((f) => !f.gone).length); for (const p of on.values()) for (const n of [p.x, p.y, p.z, p.heading, p.scale]) expect(Number.isFinite(n)).toBe(true); const card = v.card!(d, tx)!; expect(card.text).not.toMatch(RAW);
        if (k < g.beats.length - 1) expect(card.text).toBe(v.card!({ ...d, match: cut(match, k) }, tx)!.text); const s = v.shot!(d)!; for (const n of Object.values(s)) expect(Number.isFinite(n)).toBe(true);
        calls = 0; let triangles = 0; v.root.traverse((o) => { const e = o as THREE.InstancedMesh; if (!e.geometry || e.visible === false || e.count === 0) return; calls++; triangles += ((e.geometry.index ?? e.geometry.attributes.position!).count / 3) * (e.count ?? 1); }); most = Math.max(most, triangles); expect(calls).toBeLessThanOrEqual(12); } }
      expect(most).toBeLessThan(25_000); const m = playOut(open(mode, 3, 'late')), match = spectatorView(m), won = frame(end(match)); expect([...won].filter(([, p]) => p.says).map(([id]) => id).sort()).toEqual([...match.result!.winners].sort());
      const live = (now: number): Display => ({ match, t: Infinity, now, replay: false }), soon = Math.max(m.finishedAt!, showOf(match)!.beats.at(-1)!.t) + 3000; expect(lingers(match, soon)).toBe(true); expect(frame(live(soon)).size).toBe(3); expect(v.shot!(live(soon))).toBeTruthy(); expect(v.shot!(live(soon + 60_000))).toBeNull(); expect(v.card!(live(soon + 60_000), tx)!.text).toContain('Winner'); expect(frame(live(soon + 60_000)).size).toBe(0); expect(bars()).toBe(0); expect(replayMatch(toRecord(m)).match.data).toEqual(m.data); }
  });
});
