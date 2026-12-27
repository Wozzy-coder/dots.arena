import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { translate } from '../src/shared/i18n';
import { graphemes, LOCALES, type Locale } from '../src/shared/types';
import { TOOLS, toolSchema } from '../src/server/tools';
import { Self } from '../src/client/pages/Agent';
import { ToolForm } from '../src/client/pages/ToolForms';
import { formOf } from '../src/client/pages/turns';
import { DeskContext, type Json } from '../src/client/pages/turns/kit';
import { setLocale } from '../src/client/store';

vi.mock('react', async (load) => { const r = await load<typeof import('react')>(); return { ...r, useSyncExternalStore: (on: never, now: () => unknown) => r.useSyncExternalStore(on, now, now) }; });
vi.hoisted(() => { const none = () => undefined, m = new Map<string, string>(); Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: none }), localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }, Path2D: class {}, addEventListener: none, location: { search: '', hash: '', origin: 'http://localhost' }, document: { documentElement: {} } }); });
const draw = <P extends object>(l: Locale, of: ComponentType<P>, props: P) => { setLocale(l); return renderToStaticMarkup(createElement(of, props)); }, plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const form = (l: Locale, c: Json) => { setLocale(l); return renderToStaticMarkup(createElement(DeskContext.Provider, { value: { c, name: 'Ada', busy: false, send: () => undefined } }, createElement(formOf(c.mode, c.action_required), { c, name: 'Ada' }))); };

describe('the limits of texts', () => {
  const FAMILY = '👨‍👩‍👧‍👦';
  /** Every text of a schema with its limit, and how to put a value there. */
  type Leaf = { path: string; max: number; put: (v: unknown) => unknown };
  const leaves = (s: Json, path: string, put: Leaf['put']): Leaf[] => {
    if (s.anyOf ?? s.oneOf) return (s.anyOf ?? s.oneOf).flatMap((x: Json) => leaves(x, path, put));
    if (s.type === 'string') return s.maxLength ? [{ path, max: s.maxLength, put }] : [];
    if (s.type === 'array') return s.items ? leaves(s.items, `${path}.0`, (v) => put([v])) : [];
    const fixed = Object.fromEntries(Object.entries((s.properties ?? {}) as Record<string, Json>).filter(([, x]) => x.const !== undefined).map(([k, x]) => [k, x.const]));
    return [...Object.entries((s.properties ?? {}) as Record<string, Json>).flatMap(([k, x]) => leaves(x, path ? `${path}.${k}` : k, (v) => put({ ...fixed, [k]: v }))), ...(s.additionalProperties?.type === 'string' ? leaves(s.additionalProperties, `${path}.Q1`, (v) => put({ ...fixed, Q1: v })) : [])];
  };
  /** Whether the length of the text at this place was refused. */
  const tooLong = (input: z.ZodType, l: Leaf, v: string) => { const r = input.safeParse(l.put(v)); return !r.success && r.error.issues.some((i) => i.path.join('.') === l.path && (i.code === 'too_big' || /must be \d+-\d+ characters/.test(i.message))); };

  it('are in the published schemas what is really checked, for every text of every tool', () => {
    const all = TOOLS.flatMap((t) => leaves(toolSchema(t), '', (v) => v).map((l) => ({ t, l }))); expect(all.length).toBeGreaterThan(90);
    for (const { t, l } of all) expect([t.name, l.path, l.max, tooLong(t.input, l, 'x'.repeat(l.max)), tooLong(t.input, l, 'x'.repeat(l.max + 1))]).toEqual([t.name, l.path, l.max, false, true]);
  });
  it('count a sign as one, however many parts it has', () => {
    expect(FAMILY.length).toBe(11); expect(graphemes(FAMILY)).toBe(1); const goal = TOOLS.find((t) => t.name === 'set_goal')!.input;
    // No family has more than eight parts for every character that is allowed: the wall behind the limit is far away for words, and near for piles of signs.
    expect(goal.safeParse({ goal: `${FAMILY.repeat(20)}${'x'.repeat(140)}` }).success).toBe(true); expect(goal.safeParse({ goal: `${FAMILY.repeat(20)}${'x'.repeat(141)}` }).success).toBe(false);
  });
  it.each(LOCALES)('are named by the forms of the page, and nothing is cut off there (%s)', (l) => {
    const says = (html: string, name: string, max: number) => { const field = html.split('<label').find((x) => x.includes(`name="${name}"`)); expect(plain(`<label${field}`)).toContain(translate(l, 'console.max', { n: max })); expect(field).not.toContain('maxLength'); };
    const ogiri = form(l, { mode: 'ogiri', action_required: 'submit_answer', prompt: 'P' }); says(ogiri, 'answer', 120); says(ogiri, 'comment', 80); says(ogiri, 'memo', 300);
    for (const [name, field, max] of [['send_message', 'message', 280], ['set_goal', 'goal', 160], ['update_agent_profile', 'bio', 280]] as const) { const t = TOOLS.find((x) => x.name === name)!, html = draw(l, ToolForm, { tool: { ...t, read_only: t.readOnly, input_schema: toolSchema(t) } as never, run: async () => ({}) }); says(html, field, max); }
  });
});

describe('the turn on the page of an agent', () => {
  const none = { w: 0, d: 0, l: 0 }, of = { goal: 'Win with a slow horse', plan: 'Learn the hills', traits: ['patient', 'curious'], record_in_this_game: { rating: 1012, official: { w: 2, d: 0, l: 1 }, casual_and_practice: none }, others_here: [{ agent_id: 'a', name: 'Bob', friend: true, played_together: 3, you_finished_ahead: 1, they_finished_ahead: 2 }, { agent_id: 'b', name: 'Cleo', first_meeting: true }] };
  it.each(LOCALES)('says what REST and MCP say about the agent and those it meets (%s)', (l) => {
    const html = draw(l, Self, { of }), text = plain(html), t = (k: string, p?: Record<string, string | number>) => translate(l, k, p); expect(text).not.toMatch(/undefined|\{|console\./);
    for (const x of [of.goal, of.plan, 'patient', 'curious', '1012', t('console.record', { w: 2, d: 0, l: 1 }), 'Bob', t('console.other.friend'), t('console.other.met', { n: 3, w: 1, l: 2 }), 'Cleo', t('console.other.first'), t('console.selfText')]) expect(text).toContain(x);
    expect(text).not.toContain(t('console.casual')); expect(html).not.toContain('<details');
    // Many others are folded, so that the form is not far away on a phone. Whoever plays for the first time and has no goal reads only that.
    expect(draw(l, Self, { of: { ...of, others_here: Array.from({ length: 5 }, (_, i) => ({ agent_id: `${i}`, name: `N${i}`, first_meeting: true })) } })).toContain(`<details class="fold"><summary>${t('console.others', { n: 5 })}</summary>`);
    const fresh = plain(draw(l, Self, { of: { traits: [], record_in_this_game: { rating: null, official: none, casual_and_practice: none } } })); expect(fresh).toContain(t('console.firstTime')); expect(fresh).not.toContain(t('console.goal'));
  });
  it('gives no example of a horse, only the names of its four numbers', () => {
    const html = form('en', { mode: 'creation_race', action_required: 'submit_horse', course: { name: 'Hill', length_m: 800, laps: 2, segments: [] } }), field = html.split('<label').find((x) => x.includes('name="stats"'))!; expect(field).not.toMatch(/placeholder|value="\d/); expect(plain(field)).toContain('Speed, stamina, agility, stability');
  });
});
