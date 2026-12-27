import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DeskContext } from '../../src/client/pages/turns/kit';
import { forms } from '../../src/client/pages/turns/puzzles';
import { replayLength } from '../../src/client/scene/display';
import { localeCell } from '../../src/client/store';
import { Panel } from '../../src/client/world/games/puzzles';
import { Deciding } from '../../src/client/world/games/turn';
import { createMatch, isOver, join, ONLINE_CONFIG, spectatorView, submit, tick, type Match } from '../../src/shared/games/match';
import { puzzles, type PuzzlesShow, type PuzzlesState } from '../../src/shared/games/puzzles';
import { KINDS, tell } from '../../src/shared/games/puzzles-make';
import { showAnswer } from '../../src/shared/games/puzzles-words';
import { dictionary } from '../../src/shared/i18n';
import type { GameAction, Locale } from '../../src/shared/types';

// The screens read settings of a browser when they are loaded.
vi.hoisted(() => { const none = () => undefined, store = new Map<string, string>(); Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, document: { documentElement: {} }, addEventListener: none }); });
vi.mock('react', async (load) => { const r = await load<typeof import('react')>(); return { ...r, useSyncExternalStore: (on: never, now: () => unknown) => r.useSyncExternalStore(on, now, now) }; });

const LOCALES: Locale[] = ['en', 'ja'], BROKEN = /undefined|NaN|\[object|\{[a-z0-9]+\}/;
const plain = (html: string) => html.replace(/<[^>]*>/g, '|').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const open = (seed: string, config: object = {}) => createMatch({ id: 'm', mode: 'puzzles', seed, salt: 's', config: { ...ONLINE_CONFIG.puzzles, ...config }, now: 0 }), enter = (m: Match, id: string) => join(m, { agentId: id, name: id.toUpperCase(), ownerId: `o-${id}`, provenance: 'EXTERNAL_LIVE', status: 'active' }, 10);
const started = (seed: string) => { const m = open(seed); for (const id of ['a', 'b', 'c']) enter(m, id); if (m.phase === 'lobby') tick(m, m.phaseEndsAt!); return m; }, game = (m: Match) => m.data.game as PuzzlesState;
const right = (s: PuzzlesState, q: number, l: Locale) => { const p = s.puzzles[q]!; return showAnswer(KINDS[p.kind].form(p), p.key, l); }, send = (m: Match, id: string, answers: Record<string, string>, now: number) => submit(m, id, `o-${id}`, { type: 'solve_puzzles', answers, done: true } as GameAction, now);
const paint = (m: Match, replay?: number) => { const v = spectatorView(m); return plain(renderToStaticMarkup(createElement(Panel, { m: v, t: replay ?? 0, now: 500, snap: { agents: [], matches: [] } as never, onAgent: () => undefined, ...(replay === undefined ? {} : { replay: { verified: true, t: replay, playing: true, length: replayLength(v) }, seek: () => undefined }) }))); };

describe('the panel', () => {
  it('shows the puzzles while they are solved, and an answer only once it is told', () => {
    for (const l of LOCALES) {
      localeCell.set(l); const m = started(`panel-${l}`), s = game(m), keys = s.puzzles.map((_, q) => right(s, q, l)), says = (x: string) => dictionary(l)['puzzles.answer']!.replace('{x}', x), told = says(''), live = paint(m); for (const p of s.puzzles) expect(live).toContain(tell(p, l).question); expect(live).not.toMatch(BROKEN);
      send(m, 'a', Object.fromEntries(keys.map((x, q) => [`Q${q + 1}`, x])), 100); send(m, 'b', { Q4: 'A' }, 200); expect(paint(m)).not.toContain(told); send(m, 'c', {}, 300); while (!isOver(m)) tick(m, m.phaseEndsAt!);
      const { beats } = spectatorView(m).game as unknown as PuzzlesShow, at = (i: number, k: number) => paint(m, beats[i]!.t - beats[0]!.t + beats[i]!.ms * k); for (const [q, x] of keys.entries()) { const before = at(q + 1, 0.1), after = at(q + 1, 0.9); expect(before).not.toContain(told); expect(after).toContain(says(x)); expect(before + after).not.toMatch(BROKEN); }
      const over = at(6, 0.5); expect(over).toContain(dictionary(l)['puzzles.won']!.replace('{name}', 'A').replace('{n}', '15')); for (const x of keys) expect(over).toContain(x); expect(over).not.toMatch(BROKEN);
    }
  });
  it('says why nothing is to be seen while a match is open for a whole day', () => { for (const l of LOCALES) { localeCell.set(l); const m = open('day', { window: true, closesAt: 86_400_000, minPlayers: 1 }); enter(m, 'a'); expect(paint(m)).toContain(dictionary(l)['puzzles.window']); } });
  it('says of whoever has handed in for good that it has, and only where players can drop out that somebody is out', () => {
    for (const l of LOCALES) {
      localeCell.set(l); const d = dictionary(l), m = open('day', { window: true, closesAt: 86_400_000, minPlayers: 1 }); enter(m, 'a'); enter(m, 'b'); expect(paint(m)).not.toContain(d['match.submitted']); send(m, 'a', {}, 100); const html = paint(m); expect(html.split(d['match.submitted']!)).toHaveLength(2); expect(html).toContain(d['match.thinking']); expect(html).not.toContain(d['match.out']);
      const v = spectatorView(m), wolves = plain(renderToStaticMarkup(createElement(Deciding, { m: { ...v, mode: 'werewolf' }, t: 0, now: 500, snap: { agents: [], matches: [] } as never, onAgent: () => undefined }))); expect(wolves).toContain(d['match.out']); expect(wolves).not.toContain(d['match.submitted']);
    }
  });
});

describe('the form', () => {
  it('has every fact an agent gets, also after a wrong answer', () => {
    for (const l of LOCALES) {
      localeCell.set(l); const s = puzzles.setup('form', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], {}); for (const tried of [false, true]) {
        if (tried) expect(puzzles.act(s, 'a', { type: 'solve_puzzles', answers: { Q2: right(s, 1, l), Q4: '*A' }, done: false } as GameAction)).toMatchObject({ ok: true });
        const c = puzzles.observe(s, 'a', l) as { open: Record<string, string | string[]>[]; solved: Record<string, string>; your_star: string }, html = plain(renderToStaticMarkup(createElement(DeskContext.Provider, { value: { c: { ...c, mode: 'puzzles' }, name: 'A', busy: false, send: () => undefined } }, createElement(forms.solve_puzzles!, { c, name: 'A' }))));
        for (const p of c.open) for (const x of [p.title, p.story, p.question, p.answer_form, p.clues ?? [], p.your_plans ?? []].flat()) expect(html).toContain(x); expect(Object.keys(c.solved)).toEqual(tried ? ['Q2'] : []); for (const x of [...Object.values(c.solved), ...(tried ? [c.your_star] : [])]) expect(html).toContain(x); expect(html).not.toMatch(BROKEN);
      }
    }
  });
});
